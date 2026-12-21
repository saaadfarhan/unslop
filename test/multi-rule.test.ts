import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { learn, type LearnedRule } from '../src/learn.ts'
import { scanRepo } from '../src/linter.ts'
import { capture, commitAll, makeRepo, write } from './helpers.ts'

const TIMER_BAD = `import { useEffect, useRef } from 'react'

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

const TIMER_FIXED = TIMER_BAD.replace(
  `    setTimeout(() => {
      ref.current?.focus()
    }, 0)`,
  '    if (open) ref.current?.focus()',
)

const COPY_BAD = `export function copy(value: unknown) {
  return JSON.parse(JSON.stringify(value))
}
`

const COPY_FIXED = `export function copy(value: unknown) {
  return structuredClone(value)
}
`

function learnQuietly(repo: string): LearnedRule {
  const log = capture()
  try {
    return learn({ repo, ref: 'HEAD' })
  } finally {
    log.restore()
  }
}

test('multiple persisted rules scan together without cross-rule interference', () => {
  const repo = makeRepo({ 'src/Timer.tsx': TIMER_BAD, 'src/Copy.tsx': COPY_BAD })

  write(repo, { 'src/Timer.tsx': TIMER_FIXED })
  commitAll(repo, 'fix: remove zero-delay timer')
  const timerRule = learnQuietly(repo)

  write(repo, { 'src/Copy.tsx': COPY_FIXED })
  commitAll(repo, 'fix: avoid JSON round-trip clone')
  const copyRule = learnQuietly(repo)

  assert.equal(timerRule.id, 'no-set-timeout-zero')
  assert.equal(copyRule.id, 'no-json-parse')
  assert.notEqual(timerRule.id, copyRule.id)

  assert.deepEqual(readdirSync(join(repo, '.unslop', 'rules')).sort(), [
    'no-json-parse.yml',
    'no-set-timeout-zero.yml',
  ])
  assert.deepEqual(readdirSync(join(repo, '.unslop', 'fixtures')).sort(), [
    'no-json-parse',
    'no-set-timeout-zero',
  ])

  const ledger = JSON.parse(readFileSync(join(repo, '.unslop', 'learned.json'), 'utf8'))
  assert.deepEqual(
    ledger.rules.map((r: { id: string }) => r.id).sort(),
    ['no-json-parse', 'no-set-timeout-zero'],
  )

  assert.equal(scanRepo(repo).length, 0, 'fixed tree must be clean with both rules loaded')

  write(repo, { 'src/Timer.tsx': TIMER_BAD, 'src/Copy.tsx': COPY_BAD })
  const findings = scanRepo(repo)
  assert.equal(findings.length, 2, 'each reintroduced bug must fire exactly its own rule')

  const timerHits = findings.filter((f) => f.ruleId === timerRule.id)
  const copyHits = findings.filter((f) => f.ruleId === copyRule.id)
  assert.equal(timerHits.length, 1)
  assert.equal(copyHits.length, 1)
  assert.match(timerHits[0].file, /Timer\.tsx$/)
  assert.match(copyHits[0].file, /Copy\.tsx$/)
  assert.ok(!timerHits.some((f) => /Copy\.tsx$/.test(f.file)), 'timer rule must not hit Copy.tsx')
  assert.ok(!copyHits.some((f) => /Timer\.tsx$/.test(f.file)), 'copy rule must not hit Timer.tsx')
})
