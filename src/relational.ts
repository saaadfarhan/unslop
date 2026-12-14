import type { Lang, SgNode } from '@ast-grep/napi'
import { kindOf, parseSafe, walk } from './nodes.ts'

/**
 * A serialisable subset of ast-grep's rule object. Keeping our own type makes
 * the YAML emitter deterministic and stops the synthesis code from depending on
 * the napi type definitions.
 */
export interface RuleNode {
  pattern?: string
  kind?: string
  regex?: string
  inside?: RelationNode
  has?: RelationNode
  all?: RuleNode[]
  any?: RuleNode[]
  not?: RuleNode
}

export interface RelationNode extends RuleNode {
  stopBy?: 'neighbor' | 'end' | RuleNode
}

export interface RuleTree {
  rule: RuleNode
  constraints?: Record<string, RuleNode>
}

export interface RelationalCandidate {
  config: RuleTree
  /** Human-readable shape for the error message and ledger. */
  display: string
  /** Stable slug base; `learn` may suffix it on collision. */
  idBase: string
  /** Which ladder rung produced this candidate. */
  kind: 'coupled' | 'container' | 'scoped' | 'literal'
  /** The setter/call witness inside the container, when there is one. */
  witness: SgNode | null
  /** Human label for `--verbose`, e.g. "useEffect(...) has setState(...)". */
  abstracted: string[]
  /** Same shape with the coupling broken, for Oracle 4's structural near-miss. */
  nearMiss?: string
}

const SETTER_RE = '^set[A-Z][A-Za-z0-9_$]*\\('

function calleeOf(call: SgNode): string | null {
  if (!kindOf(call).endsWith('call_expression')) return null
  try {
    const fn = call.field('function')
    return fn ? fn.text() : null
  } catch {
    return null
  }
}

function argsOf(call: SgNode): SgNode | null {
  try {
    return call.field('arguments')
  } catch {
    return null
  }
}

function looksLikeHook(callee: string): boolean {
  return /(^|\.)use[A-Z]/.test(callee)
}

function hasFunctionArgument(call: SgNode): boolean {
  const args = argsOf(call)
  if (!args) return false
  return args.namedChildren().some((a) => {
    const k = kindOf(a)
    return k === 'arrow_function' || k === 'function_expression' || k === 'function'
  })
}

/**
 * The node has to be able to *contain* a second anti-pattern for a relational
 * rule to mean anything. Hooks and calls that take a callback are the useful
 * cases; a plain `setTimeout(...)` keeps the v0.1 flat ladder.
 */
export function isRelationalSite(node: SgNode): boolean {
  const k = kindOf(node)
  if (!k.endsWith('call_expression') && !k.endsWith('new_expression')) return false
  const callee = calleeOf(node)
  if (!callee) return false
  if (!looksLikeHook(callee) && !hasFunctionArgument(node)) return false
  return innerCalls(node).length > 0
}

/**
 * Calls inside the container, excluding the container itself. Setter-shaped
 * calls win because they make the strongest React-flavoured rule; otherwise the
 * largest call with a plain callee is the most specific witness.
 */
function innerCalls(node: SgNode): SgNode[] {
  const out: SgNode[] = []
  walk(node, (n) => {
    if (n.id() === node.id()) return
    if (!kindOf(n).endsWith('call_expression')) return
    const callee = calleeOf(n)
    if (!callee) return
    out.push(n)
  })
  return out.sort((a, b) => witnessScore(b) - witnessScore(a) || span(b) - span(a))
}

function span(node: SgNode): number {
  const r = node.range()
  return r.end.index - r.start.index
}

function witnessScore(call: SgNode): number {
  const callee = calleeOf(call) ?? ''
  if (/^set[A-Z]/.test(lastSegment(callee))) return 3
  if (/^[A-Za-z_$][\w$]*$/.test(callee)) return 2
  return 1
}

function lastSegment(callee: string): string {
  return callee.split('.').pop() ?? callee
}

function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
}

function witnessRule(call: SgNode): RuleNode {
  const callee = calleeOf(call) ?? ''
  if (/^set[A-Z]/.test(lastSegment(callee))) {
    return { kind: 'call_expression', regex: SETTER_RE }
  }
  return { pattern: `${callee}($$$)` }
}

function displayWitness(call: SgNode): string {
  const callee = calleeOf(call) ?? 'call'
  if (/^set[A-Z]/.test(lastSegment(callee))) return 'setState(...)'
  return `${callee}(...)`
}

/** The direct callback of the outer container: arguments -> container call. */
function directCallback(outer: string): RelationNode {
  return {
    stopBy: 'neighbor',
    kind: 'arguments',
    inside: { stopBy: 'neighbor', pattern: outer },
  }
}

/**
 * A nested function/callback inside the container. This is what Oracle 3 uses
 * to reject a flat `has` rule: a legitimate `fetch().then(r => setData(r))`
 * lives in the same effect but one scope deeper.
 */
function nestedScope(outer: string): RelationNode {
  return {
    stopBy: { pattern: outer },
    kind: 'arrow_function',
    not: { inside: directCallback(outer) },
  }
}

/**
 * Bottom-up relational ladder.
 *
 *  1. coupled: bind the setter argument to the effect dependency (`[dep]`)
 *  2. container: outer hook + inner witness
 *  3. scoped: the same, but exempt witnesses inside a nested callback
 *
 * The caller verifies each in order and stops at the first one that passes all
 * four oracles, so Oracle 3 counterexamples pick the rung naturally.
 */
export function relationalCandidates(node: SgNode, lang: Lang): RelationalCandidate[] {
  if (!isRelationalSite(node)) return []
  const callee = calleeOf(node)
  if (!callee) return []
  const outer = `${callee}($$$ARGS)`
  const witnesses = innerCalls(node)
  const witness = witnesses[0]
  if (!witness) return []

  const out: RelationalCandidate[] = []
  const witnessCall = lastSegment(calleeOf(witness) ?? 'call')

  const coupled = coupledCandidate(node, callee, witness)
  if (coupled) out.push(coupled)

  const base: RelationalCandidate = {
    config: {
      rule: {
        pattern: outer,
        has: { stopBy: 'end', ...witnessRule(witness) },
      },
    },
    display: `${callee}(...) containing ${displayWitness(witness)}`,
    idBase: `no-${kebab(lastSegment(callee))}-${kebab(witnessCall)}`,
    kind: 'container',
    witness,
    abstracted: [`${callee}(...)`, displayWitness(witness)],
  }
  out.push(base)

  if (/^set[A-Z]/.test(witnessCall)) {
    out.push({
      config: {
        rule: {
          pattern: outer,
          has: {
            stopBy: 'end',
            ...witnessRule(witness),
            not: { inside: nestedScope(outer) },
          },
        },
      },
      display: `${callee}(...) with a top-level ${displayWitness(witness)}`,
      idBase: `no-${kebab(lastSegment(callee))}-${kebab(witnessCall)}`,
      kind: 'scoped',
      witness,
      abstracted: [`${callee}(...)`, displayWitness(witness), 'not nested in a callback'],
    })

    // Last resort: keep the witness callee literal. The `set[A-Z]` convention
    // also matches browser APIs like setInterval, which can appear top-level in
    // a legitimate effect and poison every generic rung.
    out.push({
      config: {
        rule: {
          pattern: outer,
          has: { stopBy: 'end', pattern: `${witnessCall}($$$)` },
        },
      },
      display: `${callee}(...) containing ${witnessCall}(...)`,
      idBase: `no-${kebab(lastSegment(callee))}-${kebab(witnessCall)}`,
      kind: 'literal',
      witness,
      abstracted: [`${callee}(...)`, `${witnessCall}(...)`],
    })
  }

  // `lang` is accepted to keep the signature parallel with the flat ladder and
  // for future language-specific witnesses; silence the unused warning.
  void lang
  return out
}

/**
 * Coupled variant: the setter argument and the dependency array must be the
 * same expression. Only built when the removed effect had exactly one
 * dependency and the witness used it, so the rule cannot be guessed.
 */
function coupledCandidate(node: SgNode, callee: string, witness: SgNode): RelationalCandidate | null {
  if (!/^set[A-Z]/.test(lastSegment(calleeOf(witness) ?? ''))) return null
  const args = argsOf(node)
  if (!args) return null
  const named = args.namedChildren()
  if (named.length < 2) return null
  const deps = named[named.length - 1]
  if (kindOf(deps) !== 'array') return null
  const depItems = deps.namedChildren()
  if (depItems.length !== 1) return null
  const dep = depItems[0].text()

  const witnessArgs = argsOf(witness)
  const firstArg = witnessArgs?.namedChildren()[0]
  if (!firstArg || firstArg.text() !== dep) return null

  // Break the binding without changing anything else: the same effect with an
  // empty dependency array must stay quiet. This is Oracle 4's structural
  // near-miss for the coupled rung.
  const text = node.text()
  const depsText = deps.text()
  const at = text.lastIndexOf(depsText)
  const nearMiss = at >= 0 ? text.slice(0, at) + '[]' + text.slice(at + depsText.length) : undefined

  return {
    config: {
      rule: {
        all: [
          { pattern: `${callee}($CB, [$DEP])` },
          { has: { stopBy: 'end', pattern: '$SETTER($DEP)' } },
        ],
      },
      constraints: { SETTER: { regex: '^set[A-Z]' } },
    },
    display: `${callee}(..., [${dep}]) containing a setter for ${dep}`,
    idBase: `no-${kebab(lastSegment(callee))}-${kebab(lastSegment(calleeOf(witness) ?? ''))}`,
    kind: 'coupled',
    witness,
    abstracted: [`${callee}(..., [${dep}])`, 'setState(dep)'],
    nearMiss,
  }
}

const KEY_ORDER = ['stopBy', 'pattern', 'kind', 'regex', 'all', 'any', 'not', 'inside', 'has']

function orderedKeys(node: RuleNode): string[] {
  const keys = Object.keys(node) as (keyof RuleNode)[]
  return keys.sort((a, b) => {
    const ia = KEY_ORDER.indexOf(a)
    const ib = KEY_ORDER.indexOf(b)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
}

function quote(value: string): string {
  return `"${value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')}"`
}

function isObject(value: unknown): value is RuleNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function emitObject(node: RuleNode, indent: number, lines: string[]): void {
  const pad = ' '.repeat(indent)
  for (const key of orderedKeys(node)) {
    const value = (node as Record<string, unknown>)[key]
    if (value === undefined) continue
    if (Array.isArray(value)) {
      lines.push(`${pad}${key}:`)
      for (const item of value) emitArrayItem(item as RuleNode, indent + 2, lines)
    } else if (isObject(value)) {
      lines.push(`${pad}${key}:`)
      emitObject(value, indent + 2, lines)
    } else {
      lines.push(`${pad}${key}: ${quote(String(value))}`)
    }
  }
}

function emitArrayItem(node: RuleNode, indent: number, lines: string[]): void {
  const pad = ' '.repeat(indent)
  const keys = orderedKeys(node)
  if (!keys.length) {
    lines.push(`${pad}- {}`)
    return
  }
  const [first, ...rest] = keys
  const firstValue = (node as Record<string, unknown>)[first]
  if (isObject(firstValue) || Array.isArray(firstValue)) {
    lines.push(`${pad}- ${first}:`)
    if (Array.isArray(firstValue)) {
      for (const item of firstValue) emitArrayItem(item as RuleNode, indent + 4, lines)
    } else {
      emitObject(firstValue, indent + 4, lines)
    }
  } else {
    lines.push(`${pad}- ${first}: ${quote(String(firstValue))}`)
  }
  for (const key of rest) {
    const value = (node as Record<string, unknown>)[key]
    if (value === undefined) continue
    if (Array.isArray(value)) {
      lines.push(`${' '.repeat(indent + 2)}${key}:`)
      for (const item of value) emitArrayItem(item as RuleNode, indent + 4, lines)
    } else if (isObject(value)) {
      lines.push(`${' '.repeat(indent + 2)}${key}:`)
      emitObject(value, indent + 4, lines)
    } else {
      lines.push(`${' '.repeat(indent + 2)}${key}: ${quote(String(value))}`)
    }
  }
}

/** Emit a `rule:` block and optional `constraints:` block, without trailing newline. */
export function serializeRuleTree(tree: RuleTree): string {
  const lines: string[] = ['rule:']
  emitObject(tree.rule, 2, lines)
  if (tree.constraints && Object.keys(tree.constraints).length) {
    lines.push('constraints:')
    for (const [name, rule] of Object.entries(tree.constraints)) {
      lines.push(`  ${name}:`)
      emitObject(rule, 4, lines)
    }
  }
  return lines.join('\n')
}

function firstBlock(node: SgNode): SgNode | null {
  if (kindOf(node) === 'statement_block') return node
  for (const child of node.children()) {
    const found = firstBlock(child)
    if (found) return found
  }
  return null
}

/**
 * Oracle 4's structural-invariance fixture: keep the same shape, add a benign
 * sibling inside the callback. This proves `has` searches the whole body rather
 * than requiring the witness to be the only statement.
 */
export function addBenignSibling(lang: Lang, source: string): string {
  const root = parseSafe(lang, source)
  if (!root) return source
  const block = firstBlock(root)
  if (!block) return source
  const text = block.text()
  if (text.includes('unslop-fixture')) return source
  const opened = text.indexOf('{')
  if (opened < 0) return source
  const replacement = `${text.slice(0, opened + 1)}\n  console.log("unslop-fixture")${text.slice(opened + 1)}`
  return root.commitEdits([block.replace(replacement)])
}
