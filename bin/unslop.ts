#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { resolve, relative } from 'node:path'
import { resolveCommit, withWorktree } from '../src/git.ts'
import { learn } from '../src/learn.ts'
import { configPath, scanRepo, type Finding } from '../src/linter.ts'
import { readLedger } from '../src/store.ts'
import * as ui from '../src/ui.ts'

const VALUE_FLAGS = new Set(['repo', 'id', 'why', 'at', 'max-blocks'])

interface Args {
  positional: string[]
  flags: Record<string, string | true>
}

function parseArgs(argv: string[]): Args {
  const positional: string[] = []
  const flags: Record<string, string | true> = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) {
      positional.push(arg)
      continue
    }
    const [key, inline] = arg.slice(2).split('=', 2)
    if (inline !== undefined) {
      flags[key] = inline
    } else if (VALUE_FLAGS.has(key) && argv[i + 1] && !argv[i + 1].startsWith('--')) {
      flags[key] = argv[++i]
    } else {
      flags[key] = true
    }
  }
  return { positional, flags }
}

function repoOf(flags: Args['flags']): string {
  return resolve(typeof flags.repo === 'string' ? flags.repo : process.cwd())
}

function relPath(file: string, base: string): string {
  const rel = relative(base, file)
  return rel && !rel.startsWith('..') ? rel : file
}

function printFindings(findings: Finding[], base: string): void {
  let last = ''
  for (const f of findings) {
    const where = `${relPath(f.file, base)}:${f.line}:${f.column}`
    if (where !== last) {
      console.log(`\n${ui.bold(where)}  ${ui.red('✖')} ${ui.dim(`[${f.ruleId}]`)}`)
      console.log(`  ${f.message}`)
      last = where
    }
    console.log(ui.dim(`  ${f.text}`))
  }
}

function previewRule(repo: string, ruleId: string, ref: string): void {
  try {
    const label = ref.replace(/^([0-9a-f]{7})[0-9a-f]+/, '$1')
    withWorktree(repo, ref, (dir) => {
      const findings = scanRepo(repo, dir).filter((f) => f.ruleId === ruleId)
      console.log(`\n${ui.bold(`--- Preview: ${ruleId} at ${label} (the code it was learned from) ---`)}`)
      if (!findings.length) {
        console.log(ui.dim('  no findings'))
        return
      }
      printFindings(findings, dir)
    })
  } catch (error) {
    console.log(ui.dim(`  preview unavailable: ${error instanceof Error ? error.message : error}`))
  }
}

function help(): void {
  console.log(`${ui.bold('unslop')} — turn a fix commit into a deterministic, agent-readable lint rule

${ui.bold('usage')}
  unslop learn [ref]            learn a rule from a commit diff (default: HEAD)
  unslop explain [ref]          same, but print the rule and save nothing (--verbose for rejections)
  unslop check                  run learned rules over the repo
  unslop check --at <ref>       run learned rules over an older revision
  unslop list                   list learned rules

${ui.bold('options')}
  --repo <dir>       repository to operate on (default: cwd)
  --id <slug>        override the generated rule id
  --why "<reason>"   add a human/agent explanation to the error message
  --max-blocks <n>   how many diff sites to try (default: 6)
  --verbose          show rejected candidate patterns
  --dry-run          do not write anything
`)
}

function main(): number {
  const { positional, flags } = parseArgs(process.argv.slice(2))
  const command = positional.shift() ?? 'help'
  const repo = repoOf(flags)

  if (command === 'help' || flags.help) {
    help()
    return 0
  }

  if (command === 'learn' || command === 'explain') {
    if (!existsSync(repo)) throw new Error(`no such directory: ${repo}`)
    const ref = positional[0] ?? 'HEAD'
    const result = learn({
      repo,
      ref,
      id: typeof flags.id === 'string' ? flags.id : undefined,
      why: typeof flags.why === 'string' ? flags.why : undefined,
      dryRun: command === 'explain' || Boolean(flags['dry-run']),
      verbose: Boolean(flags.verbose),
      maxBlocks: typeof flags['max-blocks'] === 'string' ? Number(flags['max-blocks']) : undefined,
    })
    if (!result.rulePath) {
      console.log(ui.dim(`\n(dry run — re-run without --dry-run / explain to save .unslop/rules/${result.id}.yml)`))
      return 0
    }
    if (!flags['no-preview']) previewRule(repo, result.id, `${resolveCommit(repo, ref)}^`)
    return 0
  }

  if (command === 'check') {
    if (!existsSync(configPath(repo))) {
      console.error(ui.red('No learned rules yet.'), 'Run `unslop learn <commit>` first.')
      return 1
    }
    if (typeof flags.at === 'string') {
      let findings: Finding[] = []
      withWorktree(repo, flags.at, (dir) => {
        findings = scanRepo(repo, dir)
        console.log(`${ui.bold('unslop check')} ${ui.dim(`@ ${flags.at}`)} — ${findings.length} finding(s)`)
        printFindings(findings, dir)
      })
      return findings.length ? 1 : 0
    }
    const findings = scanRepo(repo)
    console.log(`${ui.bold('unslop check')} — ${findings.length} finding(s)`)
    printFindings(findings, repo)
    return findings.length ? 1 : 0
  }

  if (command === 'list') {
    const ledger = readLedger(repo)
    if (!ledger.rules.length) {
      console.log(ui.dim('No learned rules yet. Run `unslop learn <commit>`.'))
      return 0
    }
    for (const rule of ledger.rules) {
      console.log(`${ui.bold(rule.id)}  ${ui.dim(`from ${rule.short} (${rule.file})`)}`)
      console.log(`  pattern: ${rule.pattern.replace(/\s+/g, ' ')}`)
      console.log(ui.dim(`  ${rule.subject}`))
    }
    return 0
  }

  console.error(`unknown command: ${command}`)
  help()
  return 1
}

try {
  process.exitCode = main()
} catch (error) {
  console.error(`\n${ui.red('error:')} ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
