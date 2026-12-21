import { execFileSync } from 'node:child_process'
import { Buffer } from 'node:buffer'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface CommitInfo {
  sha: string
  short: string
  parents: string[]
  subject: string
  body: string
}

function run(repo: string, args: string[]): string {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

export function git(repo: string, args: string[]): string {
  return run(repo, args)
}

export function gitOptional(repo: string, args: string[]): string | null {
  try {
    return run(repo, args)
  } catch {
    return null
  }
}

export function isRepo(repo: string): boolean {
  return gitOptional(repo, ['rev-parse', '--git-dir']) !== null
}

export function resolveCommit(repo: string, ref = 'HEAD'): string {
  return run(repo, ['rev-parse', '--verify', `${ref}^{commit}`]).trim()
}

export function commitInfo(repo: string, sha: string): CommitInfo {
  const raw = run(repo, ['show', '-s', '--format=%H%x00%P%x00%s%x00%b', sha])
  const [full = sha, parents = '', subject = '', ...rest] = raw.split('\u0000')
  return {
    sha: full.trim(),
    short: full.trim().slice(0, 7),
    parents: parents.trim() ? parents.trim().split(' ') : [],
    subject: subject.trim(),
    body: rest.join('\u0000').trim(),
  }
}

export function parentOf(info: CommitInfo): string | null {
  return info.parents[0] ?? null
}

export function fileAt(repo: string, rev: string, path: string): string | null {
  const out = gitOptional(repo, ['show', `${rev}:${path}`])
  return out === null ? null : out
}

export function trackedFiles(repo: string): string[] {
  return run(repo, ['ls-files', '-z']).split('\u0000').filter(Boolean)
}

export function trackedFilesAt(repo: string, rev: string): string[] {
  return run(repo, ['ls-tree', '-r', '-z', '--name-only', rev]).split('\u0000').filter(Boolean)
}

export interface PinnedFiles {
  files: Map<string, string>
  skippedLarge: number
  unreadable: number
}

/**
 * Read many files from one pinned revision with two batched git calls rather
 * than one `git show` subprocess per file. Files above `maxBytes` are not
 * fetched at all, so the byte cap also bounds memory use.
 */
export function pinnedFilesAt(
  repo: string,
  rev: string,
  paths: string[],
  maxBytes: number,
): PinnedFiles {
  const result: PinnedFiles = { files: new Map(), skippedLarge: 0, unreadable: 0 }
  const readablePaths = paths.filter((path) => !path.includes('\n') && !path.includes('\r'))
  result.unreadable += paths.length - readablePaths.length
  if (!readablePaths.length) return result

  const specs = readablePaths.map((path) => `${rev}:${path}`)
  const checked = execFileSync('git', ['-C', repo, 'cat-file', '--batch-check'], {
    input: `${specs.join('\n')}\n`,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const checkLines = checked.split('\n')
  const fetchPaths: string[] = []
  const fetchSpecs: string[] = []
  for (let i = 0; i < readablePaths.length; i++) {
    const parts = (checkLines[i] ?? '').split(' ')
    const type = parts[parts.length - 2]
    const sizeText = parts[parts.length - 1] ?? ''
    if (type !== 'blob' || !/^\d+$/.test(sizeText)) {
      result.unreadable++
      continue
    }
    if (Number(sizeText) > maxBytes) {
      result.skippedLarge++
      continue
    }
    fetchPaths.push(readablePaths[i])
    fetchSpecs.push(specs[i])
  }
  if (!fetchSpecs.length) return result

  const out = execFileSync('git', ['-C', repo, 'cat-file', '--batch'], {
    input: `${fetchSpecs.join('\n')}\n`,
    maxBuffer: 1 << 29,
    stdio: ['pipe', 'pipe', 'pipe'],
  }) as Buffer
  let offset = 0
  const readLine = (): string => {
    const newline = out.indexOf(0x0a, offset)
    const end = newline === -1 ? out.length : newline
    const line = out.subarray(offset, end).toString('utf8')
    offset = newline === -1 ? out.length : newline + 1
    return line
  }
  for (let i = 0; i < fetchPaths.length; i++) {
    const path = fetchPaths[i]
    const header = readLine()
    const parts = header.split(' ')
    const type = parts[parts.length - 2]
    const size = Number(parts[parts.length - 1] ?? '')
    if (type !== 'blob' || !Number.isFinite(size) || size < 0 || offset + size > out.length) {
      result.unreadable += fetchPaths.length - i
      break
    }
    result.files.set(path, out.subarray(offset, offset + size).toString('utf8'))
    offset += size
    if (out[offset] === 0x0a) offset++
  }
  return result
}

export function diffOf(repo: string, info: CommitInfo): string {
  const parent = parentOf(info)
  const args = parent ? ['diff', '--no-color', '--unified=3', parent, info.sha] : ['show', '--no-color', '--format=', info.sha]
  return run(repo, args)
}

/** Run `fn` with a detached worktree of `rev` checked out, then clean up. */
export function withWorktree<T>(repo: string, rev: string, fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-wt-'))
  run(repo, ['worktree', 'add', '--detach', '--quiet', dir, rev])
  try {
    return fn(dir)
  } finally {
    try {
      run(repo, ['worktree', 'remove', '--force', dir])
    } catch {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}
