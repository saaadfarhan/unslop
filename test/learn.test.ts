import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { learn } from '../src/learn.ts'
import { withWorktree } from '../src/git.ts'
import { scanRepo } from '../src/linter.ts'
import { capture, commitAll, makeRepo, write } from './helpers.ts'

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

function repoWithFix(): string {
  const repo = makeRepo({ 'src/Modal.tsx': BAD, 'src/useDebounced.ts': DECOY })
  write(repo, { 'src/Modal.tsx': FIXED })
  commitAll(repo, 'fix: remove setTimeout race when focusing')
  return repo
}

test('learns a rule, saves fixtures, and is clean on the fixed tree', () => {
  const repo = repoWithFix()
  const log = capture()
  let learned
  try {
    learned = learn({ repo, ref: 'HEAD', why: undefined })
  } finally {
    log.restore()
  }

  assert.equal(learned.id, 'no-set-timeout-zero')
  assert.equal(learned.pattern, 'setTimeout($$$ARGS, 0)')
  assert.ok(existsSync(learned.rulePath!))
  assert.match(readFileSync(learned.rulePath!, 'utf8'), /language: Tsx/)

  const fixtures = readdirSync(learned.fixtureDir!)
  assert.equal(fixtures.filter((f) => f.startsWith('bad-')).length, 2)
  assert.equal(fixtures.filter((f) => f.startsWith('good-')).length, 2)

  // The fixed working tree must be clean...
  assert.equal(scanRepo(repo).length, 0)

  // ...and the buggy parent must still trip the rule.
  withWorktree(repo, 'HEAD^', (dir) => {
    const hits = scanRepo(repo, dir)
    assert.equal(hits.filter((h) => h.ruleId === 'no-set-timeout-zero').length, 1)
  })
})

test('refuses to overfit when the anti-pattern still exists at HEAD', () => {
  const repo = repoWithFix()
  write(repo, { 'src/Retry.tsx': 'export function Retry() {\n  setTimeout(() => {}, 0)\n  return null\n}\n' })
  commitAll(repo, 'chore: add retry helper')

  const log = capture()
  try {
    assert.throws(() => learn({ repo, ref: 'HEAD^' }), /cannot generalise|still exists at HEAD/)
  } finally {
    log.restore()
  }
})

test('explain mode writes nothing', () => {
  const repo = repoWithFix()
  const log = capture()
  try {
    const learned = learn({ repo, ref: 'HEAD', dryRun: true })
    assert.equal(learned.rulePath, null)
  } finally {
    log.restore()
  }
  assert.equal(existsSync(join(repo, '.unslop')), false)
})

test('a commit without learnable source changes is rejected', () => {
  const repo = makeRepo({ 'src/Modal.tsx': BAD })
  write(repo, { 'README.md': '# docs only\n' })
  commitAll(repo, 'docs: readme')
  const log = capture()
  try {
    assert.throws(() => learn({ repo, ref: 'HEAD' }), /no learnable source change/)
  } finally {
    log.restore()
  }
})

test('oversized removed hunks are diagnosed instead of silently dropped', () => {
  const lines = Array.from({ length: 90 }, (_, i) => `const v${i} = ${i}`).join('\n')
  const repo = makeRepo({ 'src/big.ts': `${lines}\n` })
  write(repo, { 'src/big.ts': '' })
  commitAll(repo, 'refactor: delete a large block')
  const log = capture()
  try {
    assert.throws(() => learn({ repo, ref: 'HEAD' }), /no learnable source change/)
  } finally {
    log.restore()
  }
  assert.match(log.lines.join('\n'), /skipping src\/big\.ts:1 .*limit 80/)
})

test('corpus byte truncation marks the learned rule low-confidence', () => {
  const repo = makeRepo({
    'src/Modal.tsx': BAD,
    'src/useDebounced.ts': DECOY,
    'src/Huge.tsx': '// padding\n'.repeat(60000),
  })
  write(repo, { 'src/Modal.tsx': FIXED })
  commitAll(repo, 'fix: remove setTimeout race when focusing')

  const log = capture()
  let learned
  try {
    learned = learn({ repo, ref: 'HEAD' })
  } finally {
    log.restore()
  }

  assert.equal(learned.confidence, 'low')
  assert.ok(learned.corpusWarnings.some((w) => w.includes('larger than')))
  assert.match(learned.yaml, /^severity: warning$/m)
  assert.match(learned.yaml, /Confidence: low/)
  assert.match(log.lines.join('\n'), /Low-confidence rule/)

  const ledger = JSON.parse(readFileSync(join(repo, '.unslop', 'learned.json'), 'utf8'))
  const entry = ledger.rules.find((r: { id: string }) => r.id === learned.id)
  assert.equal(entry.confidence, 'low')
  assert.ok(entry.corpusWarnings.some((w: string) => w.includes('larger than')))
})

test('corpus parse failures mark the learned rule low-confidence', () => {
  const repo = makeRepo({
    'src/Modal.tsx': BAD,
    'src/useDebounced.ts': DECOY,
    'src/Invalid.tsx': 'export const x = ;',
  })
  write(repo, { 'src/Modal.tsx': FIXED })
  commitAll(repo, 'fix: remove setTimeout race when focusing')

  const log = capture()
  let learned
  try {
    learned = learn({ repo, ref: 'HEAD' })
  } finally {
    log.restore()
  }

  assert.equal(learned.confidence, 'low')
  assert.ok(learned.corpusWarnings.some((warning) => warning.includes('failed to parse')))
  assert.match(learned.yaml, /^severity: warning$/m)
  assert.match(learned.yaml, /Confidence: low/)
  assert.match(log.lines.join('\n'), /Low-confidence rule/)

  const ledger = JSON.parse(readFileSync(join(repo, '.unslop', 'learned.json'), 'utf8'))
  const entry = ledger.rules.find((r: { id: string }) => r.id === learned.id)
  assert.equal(entry.confidence, 'low')
  assert.ok(entry.corpusWarnings.some((warning: string) => warning.includes('failed to parse')))
})

test('MAX_FILES truncation marks the learned rule low-confidence', () => {
  const files = Object.fromEntries(
    Array.from({ length: 2001 }, (_, index) => [`src/file-${String(index).padStart(4, '0')}.tsx`, 'export const value = 1\n']),
  )
  files['src/Modal.tsx'] = BAD
  files['src/useDebounced.ts'] = DECOY
  const repo = makeRepo(files)
  write(repo, { 'src/Modal.tsx': FIXED })
  commitAll(repo, 'fix: remove setTimeout race when focusing')

  const log = capture()
  let learned
  try {
    learned = learn({ repo, ref: 'HEAD' })
  } finally {
    log.restore()
  }

  assert.equal(learned.confidence, 'low')
  assert.ok(learned.corpusWarnings.some((warning) => warning.includes('corpus truncated at 2000 of')))
  assert.match(learned.yaml, /^severity: warning$/m)
  assert.match(learned.yaml, /corpus truncated at 2000 of/)
  assert.match(log.lines.join('\n'), /corpus warning: corpus truncated at 2000 of/)
  assert.match(log.lines.join('\n'), /Low-confidence rule/)

  const ledger = JSON.parse(readFileSync(join(repo, '.unslop', 'learned.json'), 'utf8'))
  const entry = ledger.rules.find((r: { id: string }) => r.id === learned.id)
  assert.equal(entry.confidence, 'low')
  assert.ok(entry.corpusWarnings.some((warning: string) => warning.includes('corpus truncated at 2000 of')))
})
