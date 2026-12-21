import { Buffer } from 'node:buffer'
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

const C_ESCAPES: Record<string, number> = {
  a: 7,
  b: 8,
  t: 9,
  n: 10,
  v: 11,
  f: 12,
  r: 13,
  '"': 34,
  '\\': 92,
}

/** Decode git's core.quotePath C-style path encoding, including octal UTF-8 bytes. */
function unquoteGitPath(raw: string): string {
  if (raw.length < 2 || !raw.startsWith('"') || !raw.endsWith('"')) return raw
  const body = raw.slice(1, -1)
  const bytes: number[] = []
  const pushText = (text: string) => {
    for (const byte of Buffer.from(text, 'utf8')) bytes.push(byte)
  }
  for (let i = 0; i < body.length; ) {
    const ch = body[i]
    if (ch !== '\\') {
      const codePoint = body.codePointAt(i)!
      const text = String.fromCodePoint(codePoint)
      pushText(text)
      i += text.length
      continue
    }
    i++
    if (i >= body.length) {
      bytes.push(0x5c)
      break
    }
    const next = body[i]
    if (/[0-7]/.test(next)) {
      let octal = next
      i++
      for (let k = 0; k < 2 && i < body.length && /[0-7]/.test(body[i]); k++, i++) {
        octal += body[i]
      }
      bytes.push(parseInt(octal, 8) & 0xff)
      continue
    }
    if (next in C_ESCAPES) {
      bytes.push(C_ESCAPES[next])
      i++
      continue
    }
    pushText(next)
    i++
  }
  return Buffer.from(bytes).toString('utf8')
}

function pathFromHeader(line: string): string | null {
  const raw = (line.slice(4).split('\t')[0] ?? '').trim()
  if (raw === '/dev/null') return null
  return unquoteGitPath(raw).replace(/^[ab]\//, '')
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
  let inHunk = false

  const flush = () => {
    if (block && (block.removed.length || block.added.length) && path && isLearnable(path)) {
      blocks.push({ ...block, path })
    }
    block = null
  }

  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (line.startsWith('diff --git ')) {
      flush()
      path = null
      inHunk = false
      continue
    }
    if (!inHunk && line.startsWith('+++ ')) {
      flush()
      path = pathFromHeader(line)
      continue
    }
    if (line.startsWith('@@')) {
      flush()
      inHunk = true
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
