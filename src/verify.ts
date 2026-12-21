import { pattern, type Lang, type NapiConfig, type SgNode } from '@ast-grep/napi'
import { pinnedFilesAt, trackedFilesAt } from './git.ts'
import { isLearnable, langFor } from './diff.ts'
import { kindOf, parseSafe, renameIdentifiers } from './nodes.ts'

export interface Hit {
  path: string
  line: number
  column: number
  text: string
  full: string
}

const MAX_FILES = 2000
const MAX_BYTES = 256 * 1024

export function compile(lang: Lang, source: string): NapiConfig | null {
  if (!source.trim()) return null
  try {
    return pattern(lang, source)
  } catch {
    return null
  }
}

export function countMatches(cfg: NapiConfig, root: SgNode): number {
  try {
    return root.findAll(cfg).length
  } catch {
    return 0
  }
}

export interface Source {
  path: string
  root: SgNode
}

export interface Corpus {
  sources: Source[]
  warnings: string[]
}

/**
 * Every learnable file of the target language at a pinned revision. This is the
 * rule's negative corpus: the fixed tree must produce zero hits, so any
 * candidate that still matches untouched code is too broad and gets rejected.
 */
export function loadCorpus(repo: string, lang: Lang, rev = 'HEAD'): Corpus {
  const candidates = trackedFilesAt(repo, rev).filter(
    (path) => !path.startsWith('.unslop/') && isLearnable(path) && langFor(path) === lang,
  )
  const warnings: string[] = []
  if (candidates.length > MAX_FILES) {
    warnings.push(
      `corpus truncated at ${MAX_FILES} of ${candidates.length} ${lang} files (MAX_FILES=${MAX_FILES})`,
    )
  }
  const slice = candidates.slice(0, MAX_FILES)
  let read
  try {
    read = pinnedFilesAt(repo, rev, slice, MAX_BYTES)
  } catch (error) {
    warnings.push(
      `corpus read failed at ${rev}: ${error instanceof Error ? error.message : String(error)}`,
    )
    return { sources: [], warnings }
  }
  if (read.skippedLarge > 0) {
    warnings.push(
      `corpus skipped ${read.skippedLarge} ${lang} file(s) larger than ${MAX_BYTES} bytes (MAX_BYTES=${MAX_BYTES})`,
    )
  }
  if (read.unreadable > 0) {
    warnings.push(`corpus skipped ${read.unreadable} unreadable file(s) at ${rev}`)
  }
  const out: Source[] = []
  let parseFailures = 0
  for (const path of slice) {
    if (!read.files.has(path)) continue
    const root = parseSafe(lang, read.files.get(path)!)
    if (root && !containsErrorNode(root)) out.push({ path, root })
    else parseFailures++
  }
  if (parseFailures > 0) {
    warnings.push(`corpus skipped ${parseFailures} ${lang} file(s) that failed to parse at ${rev}`)
  }
  return { sources: out, warnings }
}

function containsErrorNode(root: SgNode): boolean {
  let found = false
  const visit = (node: SgNode) => {
    if (kindOf(node) === 'ERROR') found = true
    if (!found) node.children().forEach(visit)
  }
  visit(root)
  return found
}

export function findIn(sources: Source[], cfg: NapiConfig): Hit[] {
  const hits: Hit[] = []
  for (const { path, root } of sources) {
    for (const node of root.findAll(cfg)) {
      const pos = node.range().start
      hits.push({
        path,
        line: pos.line + 1,
        column: pos.column + 1,
        text: node.text().split('\n')[0].trim(),
        full: node.text(),
      })
    }
  }
  return hits
}

/** First hit only: cheap "is this pattern too broad?" probe. */
export function firstHit(sources: Source[], cfg: NapiConfig): Hit | null {
  for (const { path, root } of sources) {
    const nodes = root.findAll(cfg)
    if (nodes.length) {
      const pos = nodes[0].range().start
      return {
        path,
        line: pos.line + 1,
        column: pos.column + 1,
        text: nodes[0].text().split('\n')[0].trim(),
        full: nodes[0].text(),
      }
    }
  }
  return null
}

export interface Fixtures {
  bad: string[]
  good: string[]
}

export function buildFixtures(lang: Lang, antiPattern: string, fix: string | null): Fixtures {
  const bad = unique([antiPattern, renameIdentifiers(lang, antiPattern)])
  const goodRaw = fix ?? ''
  const good = goodRaw.trim() ? unique([goodRaw, renameIdentifiers(lang, goodRaw)]) : []
  return { bad, good }
}

function unique(items: string[]): string[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    if (!item.trim() || seen.has(item)) return false
    seen.add(item)
    return true
  })
}
