import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Lang } from '@ast-grep/napi'
import { fixtureExtension, scanRepo, verifyEmittedRule } from '../src/linter.ts'
import { saveFixtures } from '../src/store.ts'
import { makeRepo } from './helpers.ts'

function withBin<T>(bin: string, fn: () => T): T {
  const previous = process.env.UNSLOP_AST_GREP_BIN
  process.env.UNSLOP_AST_GREP_BIN = bin
  try {
    return fn()
  } finally {
    if (previous === undefined) delete process.env.UNSLOP_AST_GREP_BIN
    else process.env.UNSLOP_AST_GREP_BIN = previous
  }
}

test('scanRepo throws when ast-grep cannot be spawned', () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-linter-'))
  try {
    withBin('/definitely/missing/ast-grep', () => {
      assert.throws(() => scanRepo(dir), /failed to run ast-grep/)
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('scanRepo throws on non-zero scanner errors with stderr detail', () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-linter-'))
  try {
    const fake = join(dir, 'fake-ast-grep.sh')
    writeFileSync(fake, '#!/bin/sh\necho "boom: bad config" >&2\nexit 2\n')
    chmodSync(fake, 0o755)
    withBin(fake, () => {
      assert.throws(() => scanRepo(dir), /ast-grep scan failed \(exit 2\): boom: bad config/)
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('verifyEmittedRule reports scanner failure instead of fixture mismatch', () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-linter-'))
  try {
    const fake = join(dir, 'fake-ast-grep.sh')
    writeFileSync(fake, '#!/bin/sh\necho "fatal scanner error" >&2\nexit 2\n')
    chmodSync(fake, 0o755)
    const yaml = [
      'id: test',
      'language: Tsx',
      'severity: error',
      'message: test',
      'rule:',
      '  pattern: foo($A)',
      '',
    ].join('\n')
    const result = withBin(fake, () =>
      verifyEmittedRule(yaml, 'test', Lang.Tsx, { bad: ['foo(1)'], good: ['bar(1)'] }),
    )
    assert.equal(result.ok, false)
    assert.match(result.detail, /ast-grep scan failed \(exit 2\): fatal scanner error/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Html fixtures save and verify with .html extension', () => {
  const repo = makeRepo({ 'src/index.html': '<div>ok</div>\n' })
  const fixtures = { bad: ['<script>alert(1)</script>'], good: ['<div>ok</div>'] }
  const dir = saveFixtures(repo, 'no-inline-script', 'Html', fixtures)
  assert.equal(fixtureExtension('Html'), '.html')
  assert.ok(existsSync(join(dir, 'bad-1.html')))
  assert.ok(existsSync(join(dir, 'good-1.html')))

  const yaml = [
    'id: no-inline-script',
    'language: Html',
    'severity: error',
    'message: no inline script',
    'rule:',
    '  pattern: "<script>$$$CONTENT</script>"',
    '',
  ].join('\n')
  const result = verifyEmittedRule(yaml, 'no-inline-script', Lang.Html, fixtures)
  assert.equal(result.ok, true, result.detail)
})
