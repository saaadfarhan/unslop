import type { SgNode } from '@ast-grep/napi'
import { kindOf, walk } from './nodes.ts'

interface Site {
  start: number
  end: number
  tokens: string[]
  label: string
}

export interface PatternResult {
  pattern: string
  tried: number
  rejected: { pattern: string; why: string }[]
  abstracted: string[]
}

function span(start: number, end: number): number {
  return end - start
}

const STRUCTURAL = new Set([
  'arrow_function',
  'function_expression',
  'function_declaration',
  'object',
  'array',
  'object_pattern',
  'array_pattern',
  'template_string',
  'jsx_element',
  'jsx_self_closing_element',
  'jsx_expression',
])

const VALUE_KINDS = new Set([
  'identifier',
  'property_identifier',
  'shorthand_property_identifier',
  'shorthand_property_identifier_pattern',
  'number',
  'string',
  'true',
  'false',
  'null',
  'undefined',
  'regex',
  'member_expression',
  'subscript_expression',
  'this',
])

function containsCall(node: SgNode): boolean {
  let found = false
  walk(node, (n) => {
    const k = kindOf(n)
    if (k.endsWith('call_expression') || k.endsWith('new_expression')) found = true
  })
  return found
}

/**
 * Can this subtree be replaced by a metavariable without erasing the bug's
 * identity? Callbacks/objects/arrays are payload, so yes. A subtree that
 * merely wraps another call (`JSON.stringify(x)` inside `JSON.parse(...)`)
 * is structure, so abstracting it whole would lose the nested anti-pattern.
 */
function maskable(node: SgNode): boolean {
  const kind = kindOf(node)
  if (STRUCTURAL.has(kind)) return true
  if (containsCall(node)) return false
  return VALUE_KINDS.has(kind)
}

/** A callee name is the anti-pattern's identity; never abstract it away. */
function insideCallee(node: SgNode): boolean {
  let cur: SgNode | null = node
  while (cur) {
    const parent: SgNode | null = cur.parent()
    if (parent) {
      const pk = kindOf(parent)
      const isCall = pk.endsWith('call_expression') || pk.endsWith('new_expression')
      if (isCall) {
        const fn = safeField(parent, 'function') ?? parent.child(0)
        if (fn && fn.id() === cur.id()) return true
      }
    }
    cur = parent
  }
  return false
}

/**
 * Build an abstraction ladder over the anti-pattern node.
 *
 * Instead of asking a model to invent an AST, take the literal bad code and
 * progressively replace payload subtrees with ast-grep metavariables, largest
 * first. Every step is verified against the original bug, the fix, and the
 * rest of the repo, so the ladder can only produce a rule that still catches
 * this bug and still ignores everything the repo does correctly.
 */
export function candidatePatterns(
  node: SgNode,
  verify: (pattern: string) => { ok: boolean; why: string },
): PatternResult {
  const base = node.text()
  const baseStart = node.range().start.index
  const rel = (index: number) => index - baseStart
  const bounds = (n: SgNode) => ({ start: rel(n.range().start.index), end: rel(n.range().end.index) })

  const nk = kindOf(node)
  const isCall = nk.endsWith('call_expression') || nk.endsWith('new_expression')
  const args = isCall ? safeField(node, 'arguments') : null

  const sites: Site[] = []
  let counter = 0

  if (args) {
    const children = args.namedChildren()
    children.forEach((arg, i) => {
      if (!maskable(arg)) return
      const { start, end } = bounds(arg)
      const tokens = i === 0 && children.length > 1 ? ['$$$ARGS', '$ARG1'] : [`$ARG${i + 1}`]
      sites.push({ start, end, tokens, label: `argument ${i + 1}` })
    })
  }

  const scope = args ?? node
  const descendants: SgNode[] = []
  const collect = (n: SgNode) => {
    for (const child of n.namedChildren()) {
      if (child.parent() === args) {
        collect(child)
        continue
      }
      if (maskable(child) && !insideCallee(child)) descendants.push(child)
      collect(child)
    }
  }
  collect(scope)

  descendants
    .filter((n) => n.isNamed() && n.text().trim().length > 0)
    .sort((a, b) => {
      const a2 = bounds(a)
      const b2 = bounds(b)
      return span(b2.start, b2.end) - span(a2.start, a2.end)
    })
    .forEach((n) => {
      const { start, end } = bounds(n)
      sites.push({ start, end, tokens: [`$V${++counter}`], label: kindOf(n) })
    })

  const accepted: Site[] = []
  const rejected: { pattern: string; why: string }[] = []
  let tried = 1
  let pattern = base

  const overlaps = (site: Site) => accepted.some((a) => site.start < a.end && site.end > a.start)

  for (const site of sites.slice(0, 32)) {
    if (overlaps(site)) continue
    for (const token of site.tokens) {
      const trial = render(base, [...accepted, { ...site, tokens: [token] }])
      if (!trial || trial === pattern) continue
      tried++
      const result = verify(trial)
      if (result.ok) {
        accepted.push({ ...site, tokens: [token] })
        pattern = trial
        break
      }
      rejected.push({ pattern: trial, why: result.why })
    }
  }

  return { pattern, tried, rejected, abstracted: accepted.map((s) => s.label) }
}

function render(base: string, sites: Site[]): string | null {
  const sorted = [...sites].sort((a, b) => a.start - b.start)
  let out = ''
  let cursor = 0
  for (const site of sorted) {
    if (site.start < cursor) return null
    out += base.slice(cursor, site.start) + site.tokens[0]
    cursor = site.end
  }
  return out + base.slice(cursor)
}

function safeField(node: SgNode, name: string): SgNode | null {
  try {
    return node.field(name)
  } catch {
    return null
  }
}
