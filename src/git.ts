import { execFileSync } from 'node:child_process'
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
