import { test } from 'node:test'
import assert from 'node:assert/strict'
import { learn, type LearnedRule } from '../src/learn.ts'
import { withWorktree } from '../src/git.ts'
import { scanRepo } from '../src/linter.ts'
import { capture, commitAll, makeRepo, write } from './helpers.ts'

function learnQuietly(repo: string): LearnedRule {
  const log = capture()
  try {
    return learn({ repo, ref: 'HEAD' })
  } finally {
    log.restore()
  }
}

/** Remove the first useEffect block from a fixture, mimicking a fix diff. */
function withoutFirstEffect(source: string): string {
  const start = source.indexOf('  useEffect(')
  assert.ok(start >= 0, 'fixture has an effect')
  const open = source.indexOf('{', start)
  assert.ok(open >= 0, 'fixture effect has a body')
  let depth = 0
  let i = open
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') {
      depth--
      if (depth === 0) break
    }
  }
  assert.equal(depth, 0, 'fixture effect body is balanced')
  const lineEnd = source.indexOf('\n', i)
  assert.ok(lineEnd >= 0, 'fixture effect ends on its own line')
  return source.slice(0, start) + source.slice(lineEnd + 1)
}

test('falls back to a scoped relational rule when the flat pattern is structurally overfitted', () => {
  const parent = `import { useEffect, useState } from 'react'

export function Feed() {
  const [data, setData] = useState<number | null>(null)

  useEffect(() => {
    setData(null)
  }, [])

  useEffect(() => {
    fetch('/api').then((r) => setData(r))
  }, [])

  return <div>{data}</div>
}
`
  const repo = makeRepo({ 'src/Feed.tsx': parent })
  write(repo, { 'src/Feed.tsx': withoutFirstEffect(parent) })
  commitAll(repo, 'fix: reset the feed inside the fetch effect')

  const learned = learnQuietly(repo)

  assert.match(learned.pattern, /top-level setState/)
  assert.match(learned.yaml, /has:/)
  assert.match(learned.yaml, /not:/)
  assert.match(learned.yaml, /inside:/)
  assert.ok(learned.yaml.includes('stopBy: "end"'))

  assert.equal(scanRepo(repo).length, 0)
  withWorktree(repo, 'HEAD^', (dir) => {
    const hits = scanRepo(repo, dir)
    assert.equal(hits.filter((h) => h.ruleId === learned.id).length, 1)
  })
})

test('uses a coupled relational rule when only the dependency binding separates bug from HEAD', () => {
  const parent = `import { useEffect, useState } from 'react'

export function Counter({ count }: { count: number }) {
  const [value, setValue] = useState(0)
  const [data, setData] = useState<number | null>(null)

  useEffect(() => {
    setValue(count)
  }, [count])

  useEffect(() => {
    document.title = \`\${count} items\`
  }, [count])

  useEffect(() => {
    fetch('/api').then((r) => setData(r))
  }, [])

  return <div>{value}{data}</div>
}
`
  const repo = makeRepo({ 'src/Counter.tsx': parent })
  write(repo, { 'src/Counter.tsx': withoutFirstEffect(parent) })
  commitAll(repo, 'fix: derive value without mirroring props into state')

  const learned = learnQuietly(repo)

  assert.match(learned.pattern, /setter for count/)
  assert.match(learned.yaml, /all:/)
  assert.match(learned.yaml, /constraints:/)
  assert.match(learned.yaml, /SETTER:/)
  assert.ok(learned.yaml.includes('$DEP'))
  assert.ok(
    learned.fixtures.good.some((g) => g.includes('setValue(count)') && g.includes('}, [])')),
    'coupled rule keeps an uncoupled effect as the structural near-miss',
  )

  assert.equal(scanRepo(repo).length, 0)
  withWorktree(repo, 'HEAD^', (dir) => {
    const hits = scanRepo(repo, dir)
    assert.equal(hits.filter((h) => h.ruleId === learned.id).length, 1)
  })
})

test('literal-witness rung survives setters that share the set[A-Z] convention with browser APIs', () => {
  const parent = `import { useEffect, useState } from 'react'

export function Feed() {
  const [data, setData] = useState<number | null>(null)
  const [tick, setTick] = useState(0)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    fetch('/api').then((r) => setData(r))
  }, [])

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000)
    return () => clearInterval(id)
  }, [])

  return <div>{data}{tick}{mounted}</div>
}
`
  const repo = makeRepo({ 'src/Feed.tsx': parent })
  write(repo, { 'src/Feed.tsx': withoutFirstEffect(parent) })
  commitAll(repo, 'fix: drop redundant mount effect')

  const learned = learnQuietly(repo)

  assert.match(learned.pattern, /containing setMounted/)
  assert.ok(learned.yaml.includes('pattern: "useEffect($$$ARGS)"'))
  assert.ok(learned.yaml.includes('pattern: "setMounted($$$)"'))
  assert.doesNotMatch(learned.yaml, /regex: "\^set\[A-Z\]/)

  assert.equal(scanRepo(repo).length, 0)
  withWorktree(repo, 'HEAD^', (dir) => {
    const hits = scanRepo(repo, dir)
    assert.equal(hits.filter((h) => h.ruleId === learned.id).length, 1)
  })
})
