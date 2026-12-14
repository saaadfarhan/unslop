import { pattern, type Lang, type NapiConfig, type SgNode } from '@ast-grep/napi'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { trackedFiles } from './git.ts'
import { langFor } from './diff.ts'
import { parseSafe, renameIdentifiers } from './nodes.ts'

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

/**
 * Every file of the target language in the working tree. This is the rule's
 * negative corpus: the fixed repo must produce zero hits, so any candidate
 * that still matches untouched code is too broad and gets rejected.
 */
export function loadCorpus(repo: string, lang: Lang): Source[] {
  const out: Source[] = []
  for (const path of trackedFiles(repo)) {
    if (out.length >= MAX_FILES) break
    if (path.startsWith('.unslop/')) continue
    if (langFor(path) !== lang) continue
    let text: string
    try {
      text = readFileSync(join(repo, path), 'utf8')
    } catch {
      continue
    }
    if (text.length > MAX_BYTES) continue
    const root = parseSafe(lang, text)
    if (root) out.push({ path, root })
  }
  return out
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
