import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { commitAll, makeRepo, write } from './helpers.ts'

const BIN = fileURLToPath(new URL('../bin/unslop.ts', import.meta.url))

const BAD = `import { useEffect, useRef } from 'react'

export function Modal({ open }: { open: boolean }) {
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setTimeout(() => {
      ref.current?.focus()
    }, 0)
  }, [open])

  return <input ref={ref} />
}
`

const FIXED = BAD.replace(
  `    setTimeout(() => {
      ref.current?.focus()
    }, 0)`,
  '    if (open) ref.current?.focus()',
)

const DECOY = `export function useDebounced(fn: () => void) {
  return setTimeout(fn, 500)
}
`

function run(repo: string, ...args: string[]) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd: repo, encoding: 'utf8' })
}

test('check --at uses the same exit contract as check', () => {
  const repo = makeRepo({ 'src/Modal.tsx': BAD, 'src/useDebounced.ts': DECOY })
  write(repo, { 'src/Modal.tsx': FIXED })
  commitAll(repo, 'fix: remove setTimeout race when focusing')

  const learned = run(repo, 'learn', 'HEAD')
  assert.equal(learned.status, 0, learned.stderr || learned.stdout)

  const clean = run(repo, 'check')
  assert.equal(clean.status, 0, clean.stdout)
  assert.match(clean.stdout, /0 finding\(s\)/)

  const older = run(repo, 'check', '--at', 'HEAD^')
  assert.equal(older.status, 1, older.stdout)
  assert.match(older.stdout, /1 finding\(s\)/)
  assert.match(older.stdout, /no-set-timeout-zero/)

  const olderClean = run(repo, 'check', '--at', 'HEAD')
  assert.equal(olderClean.status, 0, olderClean.stdout)
  assert.match(olderClean.stdout, /0 finding\(s\)/)
})
