import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Lang, SgNode } from '@ast-grep/napi'
import { commitInfo, diffOf, fileAt, isRepo, parentOf, resolveCommit, type CommitInfo } from './git.ts'
import { langFor, parseDiff, type ChangeBlock } from './diff.ts'
import { asPatternNode, kindOf, parseSafe, renameIdentifiers, smallestCovering, walk, withoutNode } from './nodes.ts'
import { compile, countMatches, firstHit, loadCorpus, type Fixtures, type Source } from './verify.ts'
import { candidatePatterns } from './patterns.ts'
import { buildRule, deriveId, type BuiltRule } from './rule.ts'
import { readLedger, saveFixtures, saveRule, writeLedger, type LedgerEntry } from './store.ts'
import { verifyEmittedRule } from './linter.ts'
import * as ui from './ui.ts'

export interface LearnOptions {
  repo: string
  ref: string
  id?: string
  why?: string
  dryRun?: boolean
  verbose?: boolean
  maxBlocks?: number
}

export interface LearnedRule {
  id: string
  file: string
  pattern: string
  message: string
  yaml: string
  lang: Lang
  commit: CommitInfo
  fixtures: Fixtures
  hitsAtParent: number
  candidatesTried: number
  abstracted: string[]
  rulePath: string | null
  fixtureDir: string | null
}

interface Site {
  block: ChangeBlock
  oldRoot: SgNode
  lang: Lang
  badNode: SgNode
  goodNode: SgNode | null
  fixSnippet: string | null
  score: number
}

const SKIP_KINDS = new Set(['import_statement', 'import_declaration', 'export_statement', 'comment'])

/** How likely is a node to be *the* anti-pattern rather than incidental churn? */
function nodeScore(kind: string): number {
  if (kind === 'call_expression' || kind === 'new_expression') return 5
  if (kind === 'jsx_element' || kind === 'jsx_self_closing_element' || kind === 'jsx_attribute') return 4
  if (kind.endsWith('_statement') && kind !== 'statement_block') return 2
  if (kind.endsWith('_declaration')) return 1
  return 0
}

export function learn(opts: LearnOptions): LearnedRule {
  const { repo, verbose = false } = opts
  if (!isRepo(repo)) throw new Error(`not a git repository: ${repo}`)
  const sha = resolveCommit(repo, opts.ref)
  const info = commitInfo(repo, sha)
  const parent = parentOf(info)
  if (!parent) throw new Error('cannot learn from a root commit: there is no before/after pair')

  const sites = collectSites(repo, info, parent)
  if (!sites.length) throw new Error(`no learnable source change in ${info.short} (test/lock/generated files are ignored)`)

  console.log(`${ui.bold('🔍 Analyzing commit')} ${info.short} ("${info.subject}")`)
  const shown = new Set<string>()
  for (const site of sites) {
    const line = site.badNode.range().start.line + 1
    const key = `${site.block.path}:${line}`
    if (shown.has(key) || shown.size >= 3) continue
    shown.add(key)
    console.log(
      `${ui.bullet} ${site.block.path}:${line}  ${ui.dim(
        `-${site.block.removed.length} +${site.block.added.length}`,
      )}  ${ui.dim(kindOf(site.badNode))}`,
    )
  }

  const corpusCache = new Map<Lang, Source[]>()
  const errors: Error[] = []

  for (const site of sites.slice(0, opts.maxBlocks ?? 6)) {
    try {
      return synthesize(opts, info, parent, site, corpusCache, verbose)
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      errors.push(err)
      if (verbose) console.log(ui.dim(`  skipped ${site.block.path}:${site.block.oldStart}: ${err.message}`))
    }
  }

  // Prefer the diagnosis that teaches the user something over generic misses.
  const score = (e: Error) => (e.message.includes('cannot generalise') ? 3 : e.message.includes('HEAD') ? 2 : 1)
  throw errors.sort((a, b) => score(b) - score(a))[0] ?? new Error('no candidate site produced a verifiable rule')
}

function collectSites(repo: string, info: CommitInfo, parent: string): Site[] {
  const blocks = parseDiff(diffOf(repo, info)).filter((b) => b.removed.some((l) => l.trim()) && b.removed.length <= 80)

  const sites: Site[] = []
  for (const block of blocks) {
    const lang = langFor(block.path)
    if (!lang) continue
    const oldSrc = fileAt(repo, parent, block.path)
    if (!oldSrc) continue
    const newSrc = fileAt(repo, info.sha, block.path)

    const oldRoot = parseSafe(lang, oldSrc)
    if (!oldRoot) continue

    const newRoot = newSrc ? parseSafe(lang, newSrc) : null
    let goodNode: SgNode | null = null
    if (newRoot && block.added.some((l) => l.trim())) {
      goodNode = asPatternNode(smallestCovering(newRoot, block.newStart, block.newStart + block.added.length - 1))
      if (goodNode && SKIP_KINDS.has(kindOf(goodNode))) goodNode = null
    }
    const fixSnippet = block.added.join('\n').trim() || (goodNode ? goodNode.text() : null)

    // Every self-contained node in the removed hunk is a candidate "the bug".
    // A hunk that removes both a guard and a setTimeout yields two options;
    // verification decides which one is actually the anti-pattern.
    const unimportant = new Set([...SKIP_KINDS, 'program'])
    const candidates: { node: SgNode; score: number; span: number }[] = []
    walk(oldRoot, (node) => {
      const kind = kindOf(node)
      if (unimportant.has(kind)) return
      const score = nodeScore(kind)
      if (!score) return
      const r = node.range()
      if (r.start.line < block.oldStart - 1 || r.end.line > block.oldStart + block.removed.length - 2) return
      const span = r.end.index - r.start.index
      if (span < 4) return
      candidates.push({ node, score, span })
    })

    candidates.sort((a, b) => b.score - a.score || b.span - a.span)

    const seen = new Set<string>()
    const picked: { node: SgNode; score: number; span: number }[] = []
    for (const candidate of candidates) {
      const node = unwrapExpression(candidate.node)
      const r = node.range()
      const key = `${r.start.index}:${r.end.index}`
      if (seen.has(key)) continue
      seen.add(key)
      picked.push({ ...candidate, node })
      if (picked.length === 3) break
    }
    if (!picked.length) {
      const fallback = asPatternNode(smallestCovering(oldRoot, block.oldStart, block.oldStart + block.removed.length - 1))
      if (fallback && !unimportant.has(kindOf(fallback))) picked.push({ node: fallback, score: 0, span: 0 })
    }

    for (const { node, score } of picked) {
      sites.push({ block, oldRoot, lang, badNode: node, goodNode, fixSnippet, score })
    }
  }

  // Biggest change first: most likely to carry the real behavioural fix.
  return sites.sort((a, b) => b.block.removed.length - a.block.removed.length || b.score - a.score)
}

function unwrapExpression(node: SgNode): SgNode {
  let cur = node
  while (kindOf(cur) === 'expression_statement' || kindOf(cur) === 'parenthesized_expression') {
    const inner = cur.child(0)
    if (!inner) break
    cur = inner
  }
  return cur
}

function synthesize(
  opts: LearnOptions,
  info: CommitInfo,
  parent: string,
  site: Site,
  corpusCache: Map<Lang, Source[]>,
  verbose: boolean,
): LearnedRule {
  const { repo } = opts
  const { lang, badNode, goodNode, block, oldRoot } = site

  if (!corpusCache.has(lang)) {
    process.stdout.write(`${ui.bullet} Loading ${lang} corpus from working tree… `)
    corpusCache.set(lang, loadCorpus(repo, lang))
    console.log(ui.dim(`${corpusCache.get(lang)!.length} files`))
  }
  const corpus = corpusCache.get(lang)!

  const baseCfg = compile(lang, badNode.text())
  if (!baseCfg) throw new Error('anti-pattern snippet does not compile as a pattern')
  const existing = firstHit(corpus, baseCfg)
  if (existing) {
    throw new Error(
      `the anti-pattern still exists at HEAD (${existing.path}:${existing.line}) — this commit's fix is not in the working tree`,
    )
  }

  const verify = (candidate: string): { ok: boolean; why: string } => {
    const cfg = compile(lang, candidate)
    if (!cfg) return { ok: false, why: 'invalid pattern syntax' }
    if (!badNode.matches(cfg)) return { ok: false, why: 'does not match the original bug' }
    if (goodNode && goodNode.matches(cfg)) return { ok: false, why: 'also matches the fix' }
    const hit = firstHit(corpus, cfg)
    if (hit) return { ok: false, why: `matches existing code at HEAD (${hit.path}:${hit.line})` }
    if (!countMatches(cfg, oldRoot)) return { ok: false, why: 'misses the buggy file' }
    return { ok: true, why: '' }
  }

  console.log(`${ui.bullet} Synthesizing pattern against corpus…`)
  const result = candidatePatterns(badNode, verify)
  const cfg = compile(lang, result.pattern)
  if (!cfg) throw new Error('synthesized pattern does not compile')
  const finalCheck = verify(result.pattern)
  if (!finalCheck.ok) throw new Error(`synthesized pattern is not verifiable: ${finalCheck.why}`)

  if (verbose) {
    for (const rejection of result.rejected.slice(0, 12)) {
      console.log(ui.dim(`    ✗ ${oneLine(rejection.pattern)}  →  ${rejection.why}`))
    }
  }
  console.log(
    `${ui.bullet} ${result.tried} candidate(s) tried, ${result.rejected.length} rejected by the fix or the corpus`,
  )
  console.log(`${ui.bullet} Pattern: ${ui.bold(oneLine(result.pattern))}`)

  const keep = calleeNames(result.pattern)
  const fixtures: Fixtures = {
    bad: unique([badNode.text(), renameIdentifiers(lang, badNode.text(), 'Copy', keep)]).slice(0, 2),
    good: buildGood(lang, site, keep),
  }

  const idBase = opts.id ?? deriveId(result.pattern, lang)
  const ledger = readLedger(repo)
  const id = uniqueId(idBase, result.pattern, ledger.rules)
  const hitsAtParent = countMatches(cfg, oldRoot)

  const built: BuiltRule = buildRule({
    id,
    lang,
    pattern: result.pattern,
    commit: info,
    file: block.path,
    fixSnippet: site.fixSnippet,
    why: opts.why ?? (info.body ? info.body.replace(/\s+/g, ' ') : undefined),
    hitsAtParent,
  })

  const headHit = result.rejected.find((r) => r.why.startsWith('matches existing code at HEAD'))
  for (const bad of fixtures.bad) {
    if (!countMatches(cfg, parseSafe(lang, bad)!)) {
      throw new Error(
        headHit
          ? `cannot generalise: the anti-pattern still exists at HEAD ${headHit.why.replace(
              'matches existing code at HEAD ',
              '',
            )}. Fix the remaining instance(s) first.`
          : 'cannot generalise: the only pattern that fits this diff is overfitted to the exact identifiers',
      )
    }
  }
  for (const good of fixtures.good) {
    if (countMatches(cfg, parseSafe(lang, good)!)) throw new Error('a good fixture is a false positive')
  }

  const emitted = verifyEmittedRule(built.yaml, id, lang, fixtures)
  if (!emitted.ok) throw new Error(`emitted rule failed self-check: ${emitted.detail}`)
  console.log(
    `${ui.check(
      `${fixtures.bad.length} bad fixture(s) fire, ${fixtures.good.length} good fixture(s) quiet, ` +
        `${hitsAtParent} hit(s) at ${info.short}^, 0 hits at HEAD`,
    )}`,
  )

  if (opts.dryRun) {
    console.log(`\n${ui.bold('--- Rule (dry run, not saved) ---')}\n${built.yaml}`)
    return {
      id,
      file: block.path,
      pattern: result.pattern,
      message: built.message,
      yaml: built.yaml,
      lang,
      commit: info,
      fixtures,
      hitsAtParent,
      candidatesTried: result.tried,
      abstracted: result.abstracted,
      rulePath: null,
      fixtureDir: null,
    }
  }

  const rulePath = saveRule(repo, id, built.yaml)
  const fixtureDir = saveFixtures(repo, id, lang, fixtures)
  const entry: LedgerEntry = {
    id,
    pattern: result.pattern,
    language: lang,
    file: block.path,
    commit: info.sha,
    short: info.short,
    subject: info.subject,
    learnedAt: new Date().toISOString(),
    hitsAtParent,
  }
  const without = ledger.rules.filter((r) => r.id !== id)
  writeLedger(repo, { version: 1, rules: [...without, entry] })
  writeFixtureManifest(fixtureDir, info, parent, block.path, result.pattern, hitsAtParent)

  console.log(`\n${ui.green('✅ Saved rule:')} ${rulePath.replace(`${repo}/`, '')}`)
  console.log(ui.dim(`   fixtures: ${fixtureDir.replace(`${repo}/`, '')}/`))
  console.log(ui.dim(`   commit:   git show ${info.sha} -- ${block.path}`))

  return {
    id,
    file: block.path,
    pattern: result.pattern,
    message: built.message,
    yaml: built.yaml,
    lang,
    commit: info,
    fixtures,
    hitsAtParent,
    candidatesTried: result.tried,
    abstracted: result.abstracted,
    rulePath,
    fixtureDir,
  }
}

function buildGood(lang: Lang, site: Site, keep: Set<string>): string[] {
  const base = (site.fixSnippet ?? site.goodNode?.text() ?? withoutNode(site.oldRoot.text(), site.badNode)).trim()
  if (!base) return []
  // One literal good example plus a renamed twin: the rule must generalise
  // over the fix, not memorise its identifiers.
  return unique([base, renameIdentifiers(lang, base, 'Copy', keep).trim()]).slice(0, 2)
}

function calleeNames(pattern: string): Set<string> {
  const keep = new Set<string>()
  for (const match of pattern.matchAll(/([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(/g)) {
    for (const part of match[1].split('.')) keep.add(part)
  }
  return keep
}

function unique(items: string[]): string[] {
  return [...new Set(items)]
}

function uniqueId(base: string, pattern: string, rules: LedgerEntry[]): string {
  const clash = rules.find((r) => r.id === base)
  if (!clash || clash.pattern === pattern) return base
  let n = 2
  while (rules.some((r) => r.id === `${base}-${n}`)) n++
  return `${base}-${n}`
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function writeFixtureManifest(
  dir: string,
  info: CommitInfo,
  parent: string,
  file: string,
  pattern: string,
  hits: number,
): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'README.md'),
    [
      `# Fixtures for a rule learned from ${info.short}`,
      '',
      `- commit:   ${info.sha} ("${info.subject}")`,
      `- file:     ${file}`,
      `- parent:   ${parent}`,
      `- pattern:  \`${pattern}\``,
      `- pre-fix hits: ${hits}`,
      '',
      '`bad-*` must produce findings; `good-*` must stay quiet.',
      'Run `unslop check` to exercise the rule against the whole repo.',
      '',
    ].join('\n'),
  )
}
