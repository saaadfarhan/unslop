import { Lang } from '@ast-grep/napi'

export interface ChangeBlock {
  path: string
  removed: string[]
  added: string[]
  /** 1-based line in the parent file where `removed` starts. */
  oldStart: number
  /** 1-based line in the fixed file where `added` starts. */
  newStart: number
}

const LANG_BY_EXT: Record<string, Lang> = {
  '.ts': Lang.TypeScript,
  '.mts': Lang.TypeScript,
  '.cts': Lang.TypeScript,
  '.tsx': Lang.Tsx,
  '.js': Lang.JavaScript,
  '.jsx': Lang.Tsx,
  '.mjs': Lang.JavaScript,
  '.cjs': Lang.JavaScript,
  '.css': Lang.Css,
  '.html': Lang.Html,
}

const IGNORE = [
  /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.next|\.git)\//,
  /\.(d\.ts|min\.(js|css)|snap)$/,
  /(^|\/)(__snapshots__|fixtures?|e2e)\//,
  /\.(test|spec|stories)\.[cm]?[jt]sx?$/,
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/,
  /(^|\/)CHANGELOG/i,
]

export function langFor(path: string): Lang | null {
  const dot = path.lastIndexOf('.')
  if (dot < 0) return null
  return LANG_BY_EXT[path.slice(dot).toLowerCase()] ?? null
}

export function isLearnable(path: string): boolean {
  return langFor(path) !== null && !IGNORE.some((re) => re.test(path))
}

function pathFromHeader(line: string): string | null {
  const raw = line.slice(4).trim().split('\t')[0] ?? ''
  if (raw === '/dev/null') return null
  return raw.replace(/^[ab]\//, '')
}

/**
 * Parse a unified diff into maximal runs of removed/added lines.
 * Each run is one "candidate site" for rule learning.
 */
export function parseDiff(text: string): ChangeBlock[] {
  const blocks: ChangeBlock[] = []
  let path: string | null = null
  let oldLine = 0
  let newLine = 0
  let block: ChangeBlock | null = null

  const flush = () => {
    if (block && (block.removed.length || block.added.length) && path && isLearnable(path)) {
      blocks.push({ ...block, path })
    }
    block = null
  }

  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      flush()
      path = null
      continue
    }
    if (line.startsWith('+++ ')) {
      path = pathFromHeader(line)
      continue
    }
    if (line.startsWith('@@')) {
      flush()
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
      if (m) {
        oldLine = Number(m[1])
        newLine = Number(m[2])
      }
      continue
    }
    if (!path) continue

    if (line.startsWith('+')) {
      block ??= { path, removed: [], added: [], oldStart: oldLine, newStart: newLine }
      block.added.push(line.slice(1))
      newLine++
    } else if (line.startsWith('-')) {
      block ??= { path, removed: [], added: [], oldStart: oldLine, newStart: newLine }
      block.removed.push(line.slice(1))
      oldLine++
    } else if (line.startsWith(' ')) {
      flush()
      oldLine++
      newLine++
    } else {
      flush()
    }
  }
  flush()
  return blocks
}
