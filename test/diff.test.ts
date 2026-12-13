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
