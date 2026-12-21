import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLearnable, langFor, parseDiff } from '../src/diff.ts'

const DIFF = `diff --git a/src/modal.tsx b/src/modal.tsx
index 1111111..2222222 100644
--- a/src/modal.tsx
+++ b/src/modal.tsx
@@ -8,6 +8,4 @@ export function Modal() {
   const ref = useRef(null)
   useEffect(() => {
-    setTimeout(() => {
-      ref.current?.focus()
-    }, 0)
+    ref.current?.focus()
   }, [])
 }
diff --git a/src/modal.test.tsx b/src/modal.test.tsx
--- a/src/modal.test.tsx
+++ b/src/modal.test.tsx
@@ -1,2 +1,2 @@
-test('old', () => {})
+test('new', () => {})
`

test('parseDiff extracts one learnable block per change run', () => {
  const blocks = parseDiff(DIFF)
  assert.equal(blocks.length, 1, 'test files are ignored')
  const [block] = blocks
  assert.equal(block.path, 'src/modal.tsx')
  assert.equal(block.oldStart, 10)
  assert.equal(block.newStart, 10)
  assert.equal(block.removed.length, 3)
  assert.deepEqual(block.added, ['    ref.current?.focus()'])
  assert.equal(block.removed[0].trim(), 'setTimeout(() => {')
})

test('parseDiff ignores lockfiles and generated code', () => {
  assert.equal(isLearnable('pnpm-lock.yaml'), false)
  assert.equal(isLearnable('node_modules/react/index.js'), false)
  assert.equal(isLearnable('src/thing.d.ts'), false)
  assert.equal(isLearnable('src/Button.tsx'), true)
})

test('langFor maps extensions to ast-grep languages', () => {
  assert.equal(langFor('a.tsx'), 'Tsx')
  assert.equal(langFor('a.ts'), 'TypeScript')
  assert.equal(langFor('a.mjs'), 'JavaScript')
  assert.equal(langFor('a.rb'), null)
})

test('parseDiff normalizes CRLF line endings and multiline hunk headers', () => {
  const crlf = DIFF.replace(/\n/g, '\r\n')
  const blocks = parseDiff(crlf)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].path, 'src/modal.tsx')
  assert.equal(blocks[0].removed.length, 3)
  assert.equal(blocks[0].removed[0].trim(), 'setTimeout(() => {')
  assert.equal(blocks[0].added[0].trim(), 'ref.current?.focus()')
})

test('parseDiff unquotes core.quotePath file headers', () => {
  const diff = [
    'diff --git "a/src/caf\\303\\251.ts" "b/src/caf\\303\\251.ts"',
    '--- "a/src/caf\\303\\251.ts"',
    '+++ "b/src/caf\\303\\251.ts"',
    '@@ -1234,2 +567,2 @@',
    '-const old = 1',
    '+const next = 2',
    '',
  ].join('\n')
  const blocks = parseDiff(diff)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].path, 'src/café.ts')
  assert.equal(blocks[0].oldStart, 1234)
  assert.equal(blocks[0].newStart, 567)
})

test('parseDiff treats +++ lines inside hunks as added content', () => {
  const diff = [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,2 +1,2 @@',
    '-const old = 1',
    '+++ payload',
    '',
  ].join('\n')
  const blocks = parseDiff(diff)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].path, 'src/a.ts')
  assert.deepEqual(blocks[0].removed, ['const old = 1'])
  assert.deepEqual(blocks[0].added, ['++ payload'])
})
