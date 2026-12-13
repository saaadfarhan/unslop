import { parse, type Edit, type Lang, type SgNode } from '@ast-grep/napi'

export function kindOf(node: SgNode): string {
  return String(node.kind())
}

export function walk(node: SgNode, fn: (node: SgNode, depth: number) => void, depth = 0): void {
  fn(node, depth)
  for (const child of node.children()) walk(child, fn, depth + 1)
}

function span(node: SgNode): number {
  const r = node.range()
  return r.end.index - r.start.index
}

const UNUSEFUL = new Set([
  'program',
  'comment',
  'string',
  'template_string',
  'string_fragment',
  'identifier',
  'property_identifier',
  'number',
  'type_identifier',
])

export function isExpressive(node: SgNode): boolean {
  const k = kindOf(node)
  if (UNUSEFUL.has(k)) return false
  return (
    k.endsWith('expression') ||
    k.endsWith('statement') ||
    k.endsWith('declaration') ||
    k.endsWith('clause') ||
    k === 'function_declaration' ||
    k === 'arrow_function'
  )
}

/**
 * The smallest AST node that fully contains the given 1-based line range.
 * This is the node we treat as "the anti-pattern" (or "the fix").
 */
export function smallestCovering(root: SgNode, startLine: number, endLine: number): SgNode | null {
  const s = startLine - 1
  const e = endLine - 1
  let best: SgNode | null = null
  walk(root, (node) => {
    const r = node.range()
    if (r.start.line > s || r.end.line < e) return
    if (kindOf(node) === 'program') return
    if (!best || span(node) < span(best)) best = node
  })
  return best
}

/** Find the smallest expressive ancestor-or-self able to carry a rule pattern. */
export function asPatternNode(node: SgNode | null): SgNode | null {
  let cur = node
  while (cur && !isExpressive(cur)) cur = cur.parent()
  return cur
}

export function parseSafe(lang: Lang, source: string) {
  try {
    return parse(lang, source).root()
  } catch {
    return null
  }
}

/** Rename identifiers in `source` deterministically, for fixture diversity. */
export function renameIdentifiers(lang: Lang, source: string, suffix = 'Copy', keep: Set<string> = new Set()): string {
  const root = parseSafe(lang, source)
  if (!root) return source
  const edits: Edit[] = []
  walk(root, (n) => {
    if (!n.isNamedLeaf()) return
    const k = kindOf(n)
    if (k !== 'identifier' && k !== 'shorthand_property_identifier' && k !== 'shorthand_property_identifier_pattern') return
    if (keep.has(n.text())) return
    edits.push(n.replace(`${n.text()}${suffix}`))
  })
  return edits.length ? root.commitEdits(edits) : source
}

/** Remove a node from its source text (used when the fix is a pure deletion). */
export function withoutNode(source: string, node: SgNode): string {
  const base = node.getRoot().root().range().start.index
  const start = node.range().start.index - base
  const end = node.range().end.index - base
  const before = source.slice(0, start)
  const after = source.slice(end)
  const trimmed = before.endsWith('\n') ? before : before
  return `${trimmed}${after}`.replace(/\n{3,}/g, '\n\n')
}
