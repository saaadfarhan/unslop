import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Lang } from '@ast-grep/napi'
import type { Fixtures } from './verify.ts'


export function astGrepBin(): string {
  const override = process.env.UNSLOP_AST_GREP_BIN
  if (override) return override
  try {
    const pkg = createRequire(import.meta.url).resolve('@ast-grep/cli/package.json')
    const bin = join(dirname(pkg), process.platform === 'win32' ? 'ast-grep.exe' : 'ast-grep')
    if (existsSync(bin)) return bin
  } catch {}
  return 'ast-grep'
}

export interface Finding {
  file: string
  line: number
  column: number
  ruleId: string
  message: string
  text: string
}

export interface ScanResult {
  findings: Finding[]
  code: number | null
  stderr: string
  error: string | null
}

function toFinding(f: any): Finding {
  if (!f || typeof f !== 'object' || typeof f.file !== 'string') {
    throw new Error('malformed ast-grep finding')
  }
  return {
    file: f.file,
    line: (f.range?.start?.line ?? 0) + 1,
    column: (f.range?.start?.column ?? 0) + 1,
    ruleId: f.ruleId ?? 'unknown',
    message: f.message ?? '',
    text: (f.text ?? '').split('\n')[0],
  }
}

function parseFindings(output: string): { findings: Finding[]; error: string | null } {
  const out = output.trim()
  if (!out) return { findings: [], error: null }
  try {
    const parsed = JSON.parse(out)
    if (!Array.isArray(parsed)) throw new Error('expected a JSON array')
    return { findings: parsed.map(toFinding), error: null }
  } catch (arrayError) {
    // ast-grep sometimes emits one JSON object per line.
    const lines = out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    if (lines.length > 0 && lines.every((line) => line.startsWith('{'))) {
      try {
        return { findings: lines.map((line) => toFinding(JSON.parse(line))), error: null }
      } catch (lineError) {
        return {
          findings: [],
          error: lineError instanceof Error ? lineError.message : String(lineError),
        }
      }
    }
    return {
      findings: [],
      error: arrayError instanceof Error ? arrayError.message : String(arrayError),
    }
  }
}

function scanRaw(cwd: string, config: string, target?: string): ScanResult {
  const args = ['scan', '--config', config, '--json', ...(target ? [target] : [])]
  const res = spawnSync(astGrepBin(), args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  const stderr = typeof res.stderr === 'string' ? res.stderr : ''
  if (res.error) {
    return {
      findings: [],
      code: res.status ?? null,
      stderr,
      error: `failed to run ast-grep: ${res.error.message}`,
    }
  }
  if (res.signal) {
    return {
      findings: [],
      code: res.status ?? null,
      stderr,
      error: `ast-grep terminated by signal ${res.signal}`,
    }
  }
  const parsed = parseFindings(res.stdout ?? '')
  if (parsed.error) {
    return {
      findings: [],
      code: res.status ?? null,
      stderr,
      error: `failed to parse ast-grep output: ${parsed.error}`,
    }
  }
  const code = res.status ?? null
  // ast-grep exits 1 when error-severity diagnostics are found; that is a valid scan.
  const findingsExit =
    code === 1 &&
    (parsed.findings.length > 0 || /Scan succeeded and found error level diagnostics/i.test(stderr))
  if (code !== 0 && !findingsExit) {
    const detail = stderr.trim() || 'no stderr output'
    return {
      findings: parsed.findings,
      code,
      stderr,
      error: `ast-grep scan failed (exit ${code ?? 'null'}): ${detail}`,
    }
  }
  return { findings: parsed.findings, code: code ?? 0, stderr, error: null }
}

export function configPath(repo: string): string {
  return join(repo, '.unslop', 'sgconfig.yml')
}

export function scanRepo(repo: string, target?: string): Finding[] {
  const result = scanRaw(repo, configPath(repo), target)
  if (result.error) throw new Error(result.error)
  return result.findings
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

export function fixtureExtension(lang: string): string {
  return EXT[lang as Lang] ?? '.ts'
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
    const ext = fixtureExtension(lang)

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

    const scan = scanRaw(dir, join(dir, 'sgconfig.yml'), join(dir, 'fixtures'))
    if (scan.error) return { ok: false, detail: scan.error }
    const findings = scan.findings
    const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p

    for (const file of files) {
      const name = baseName(file.path)
      const hits = findings.filter((f) => f.ruleId === id && baseName(f.file) === name)
      if (file.expect && hits.length === 0) return { ok: false, detail: `emitted rule missed ${name}` }
      if (!file.expect && hits.length > 0) return { ok: false, detail: `emitted rule false-positived on ${name}` }
    }
    return { ok: true, detail: `${files.length} fixtures` }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
