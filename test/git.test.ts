import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pinnedFilesAt, trackedFilesAt } from '../src/git.ts'
import { makeRepo, write } from './helpers.ts'

test('pinnedFilesAt reads committed blobs in batch and skips large or missing paths', () => {
  const repo = makeRepo({
    'src/a.ts': 'const a = 1\n',
    'src/big.ts': 'const big = 1\n',
  })
  write(repo, { 'src/a.ts': 'const dirty = 2\n' })

  assert.deepEqual(trackedFilesAt(repo, 'HEAD').sort(), ['src/a.ts', 'src/big.ts'])

  const pinned = pinnedFilesAt(repo, 'HEAD', ['src/a.ts', 'src/big.ts', 'src/missing.ts'], 12)
  assert.equal(pinned.files.get('src/a.ts'), 'const a = 1\n')
  assert.equal(pinned.files.has('src/big.ts'), false)
  assert.equal(pinned.files.has('src/missing.ts'), false)
  assert.equal(pinned.skippedLarge, 1)
  assert.equal(pinned.unreadable, 1)
})

test('pinnedFilesAt counts the malformed and remaining batch records as unreadable', () => {
  const repo = makeRepo({
    'src/a.ts': 'const a = 1\n',
    'src/b.ts': 'const b = 2\n',
    'src/c.ts': 'const c = 3\n',
  })
  const dir = mkdtempSync(join(tmpdir(), 'unslop-fake-git-'))
  try {
    const fakeGit = join(dir, 'git')
    writeFileSync(fakeGit, `#!/bin/sh\ninput=$(cat)\ncase "$3 $4" in\n  "cat-file --batch-check")\n    printf 'oid blob 13\\noid blob 13\\noid blob 13\\n'\n    ;;\n  "cat-file --batch")\n    printf 'oid blob 13\\nconst a = 1\\n\\nmalformed\\n'\n    ;;\nesac\n`)
    const chmod = spawnSync('chmod', ['+x', fakeGit])
    assert.equal(chmod.status, 0)

    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { pinnedFilesAt } from ${JSON.stringify(new URL('../src/git.ts', import.meta.url).href)}
      const result = pinnedFilesAt(${JSON.stringify(repo)}, 'HEAD', ['src/a.ts', 'src/b.ts', 'src/c.ts'], 100)
      console.log(JSON.stringify({ files: [...result.files.keys()], unreadable: result.unreadable }))
    `], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` },
    })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(JSON.parse(result.stdout.trim()), { files: ['src/a.ts'], unreadable: 2 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
