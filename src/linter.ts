import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Lang } from '@ast-grep/napi'
import type { Fixtures } from './verify.ts'

const PROJECT_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

export function astGrepBin(): string {
  const local = join(PROJECT_ROOT, 'node_modules', '.bin', 'ast-grep')
  return existsSync(local) ? local : 'ast-grep'
}

export interface Finding {
  file: string
  line: number
  column: number
  ruleId: string
  message: string
  text: string
}

function scanRaw(cwd: string, config: string, target?: string): { findings: Finding[]; code: number; stderr: string } {
  const args = ['scan', '--config', config, '--json', ...(target ? [target] : [])]
  const res = spawnSync(astGrepBin(), args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  const stderr = res.stderr ?? ''
  const out = (res.stdout ?? '').trim()
  let findings: Finding[] = []
  if (out) {
    try {
      const parsed = JSON.parse(out) as any[]
      findings = parsed.map((f) => ({
        file: f.file,
        line: (f.range?.start?.line ?? 0) + 1,
        column: (f.range?.start?.column ?? 0) + 1,
        ruleId: f.ruleId ?? 'unknown',
        message: f.message ?? '',
        text: (f.text ?? '').split('\n')[0],
      }))
    } catch {
      // ast-grep sometimes emits one JSON object per line
      findings = out
        .split('\n')
        .filter((line) => line.startsWith('{'))
        .map((line) => JSON.parse(line))
        .map((f) => ({
          file: f.file,
          line: (f.range?.start?.line ?? 0) + 1,
          column: (f.range?.start?.column ?? 0) + 1,
          ruleId: f.ruleId ?? 'unknown',
          message: f.message ?? '',
          text: (f.text ?? '').split('\n')[0],
        }))
    }
  }
  return { findings, code: res.status ?? 0, stderr }
}

export function configPath(repo: string): string {
  return join(repo, '.unslop', 'sgconfig.yml')
}

export function scanRepo(repo: string, target?: string): Finding[] {
  return scanRaw(repo, configPath(repo), target).findings
}

export function sgconfig(): string {
  return ['ruleDirs:', '  - rules', ''].join('\n')
}

const EXT: Partial<Record<Lang, string>> = {
  Tsx: '.tsx',
  TypeScript: '.ts',
  JavaScript: '.js',
  Css: '.css',
  Html: '.html',
}

/**
 * End-to-end check of the *emitted YAML*: load it with the real ast-grep CLI
 * in a throwaway config, then require every bad fixture to fire and every good
 * fixture to stay quiet. If this fails, nothing is saved.
 */
export function verifyEmittedRule(
  yaml: string,
  id: string,
  lang: Lang,
  fixtures: Fixtures,
): { ok: boolean; detail: string } {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-verify-'))
  try {
    mkdirSync(join(dir, 'rules'), { recursive: true })
    mkdirSync(join(dir, 'fixtures'), { recursive: true })
    writeFileSync(join(dir, 'sgconfig.yml'), sgconfig())
    writeFileSync(join(dir, 'rules', `${id}.yml`), yaml)
    const ext = EXT[lang] ?? '.tsx'

    const files: { path: string; expect: boolean }[] = []
    fixtures.bad.forEach((src, i) => {
      const path = join(dir, 'fixtures', `bad-${i + 1}${ext}`)
      writeFileSync(path, src + '\n')
      files.push({ path, expect: true })
    })
    fixtures.good.forEach((src, i) => {
      const path = join(dir, 'fixtures', `good-${i + 1}${ext}`)
      writeFileSync(path, src + '\n')
      files.push({ path, expect: false })
    })

    const { findings, stderr } = scanRaw(dir, join(dir, 'sgconfig.yml'), join(dir, 'fixtures'))
    if (stderr.includes('Error') && findings.length === 0) return { ok: false, detail: stderr.trim() }

    for (const file of files) {
      const hits = findings.filter((f) => f.ruleId === id && f.file.endsWith(file.path.split('/').pop()!))
      if (file.expect && hits.length === 0) return { ok: false, detail: `emitted rule missed ${file.path.split('/').pop()}` }
      if (!file.expect && hits.length > 0) return { ok: false, detail: `emitted rule false-positived on ${file.path.split('/').pop()}` }
    }
    return { ok: true, detail: `${files.length} fixtures` }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
