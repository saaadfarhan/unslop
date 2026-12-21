import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { sgconfig, fixtureExtension } from './linter.ts'

export interface LedgerEntry {
  id: string
  pattern: string
  language: string
  file: string
  commit: string
  short: string
  subject: string
  learnedAt: string
  hitsAtParent: number
  confidence?: 'low' | 'high'
  corpusWarnings?: string[]
}

export interface Ledger {
  version: 1
  rules: LedgerEntry[]
}

export function unslopDir(repo: string): string {
  return join(repo, '.unslop')
}

export function ledgerPath(repo: string): string {
  return join(unslopDir(repo), 'learned.json')
}

export function readLedger(repo: string): Ledger {
  const path = ledgerPath(repo)
  if (!existsSync(path)) return { version: 1, rules: [] }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Ledger
    return { version: 1, rules: Array.isArray(parsed.rules) ? parsed.rules : [] }
  } catch {
    return { version: 1, rules: [] }
  }
}

export function writeLedger(repo: string, ledger: Ledger): void {
  mkdirSync(unslopDir(repo), { recursive: true })
  writeFileSync(ledgerPath(repo), `${JSON.stringify(ledger, null, 2)}\n`)
}

export function ensureConfig(repo: string): void {
  const path = join(unslopDir(repo), 'sgconfig.yml')
  mkdirSync(dirname(path), { recursive: true })
  if (!existsSync(path)) writeFileSync(path, sgconfig())
  mkdirSync(join(unslopDir(repo), 'rules'), { recursive: true })
}

export function saveRule(repo: string, id: string, yaml: string): string {
  ensureConfig(repo)
  const path = join(unslopDir(repo), 'rules', `${id}.yml`)
  writeFileSync(path, yaml)
  return path
}

export function saveFixtures(repo: string, id: string, lang: string, fixtures: { bad: string[]; good: string[] }): string {
  const ext = fixtureExtension(lang)
  const dir = join(unslopDir(repo), 'fixtures', id)
  mkdirSync(dir, { recursive: true })
  fixtures.bad.forEach((src, i) => writeFileSync(join(dir, `bad-${i + 1}${ext}`), `${src}\n`))
  fixtures.good.forEach((src, i) => writeFileSync(join(dir, `good-${i + 1}${ext}`), `${src}\n`))
  return dir
}
