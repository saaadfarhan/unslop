# unslop

[![GitHub release](https://img.shields.io/github/v/release/saaadfarhan/unslop?sort=semver)](https://github.com/saaadfarhan/unslop/releases)

**Turn a bug-fix commit into a deterministic lint rule with an agent-readable error message.**

Every rule must survive four oracles. The fixed tree is the negative corpus, so a lazy
pattern that also matches legitimate code never reaches disk:

```text
fix commit 2993044
  - setTimeout(() => input.focus(), 0)
  + if (open) inputRef.current?.focus()

candidate  setTimeout($$$ARGS, $ARG2)
  ├─ ① matches the removed code .................. ✔
  ├─ ② does not match the fix .................... ✔
  ├─ ③ zero hits in the working tree ............. ✘
  │    negative corpus: useDebounced.ts:8
  │      setTimeout(..., delay)  ← a legitimate debounce
  │      the pattern is too broad
  └─ ④ real ast-grep over fixtures ............... not reached

tighten    setTimeout($$$ARGS, 0)
  ├─ ① ✔    ② ✔    ③ ✔    ④ ✔
  └─ ✅ .unslop/rules/no-set-timeout-zero.yml
```

Oracle ③ is the one that matters: the repo is a free negative corpus. A broad
`setTimeout($$$ARGS)` is rejected by a legitimate debounce elsewhere, forcing the
synthesiser to keep the `0`. If the same anti-pattern is still present at HEAD,
`unslop` refuses to save the rule at all.

Every agent mistake that survives review is a missing constraint. `unslop` mines those
constraints out of your own git history:

```
pnpm dlx unslop learn <commit-sha>
```

It reads the commit, isolates the anti-pattern that the fix removed, synthesises an
[ast-grep](https://ast-grep.github.io/) rule for that exact shape, and **refuses to save
the rule until it is proven** against the buggy revision, the fixed revision, the rest of
the repo, and generated fixtures.

```console
$ pnpm dlx unslop learn 2993044

🔍 Analyzing commit 2993044 ("fix: remove setTimeout race when focusing the modal")
· src/components/Modal.tsx:13  -4 +1  call_expression
· Loading Tsx corpus from working tree… 12 files
· Synthesizing pattern against corpus…
· 4 candidate(s) tried, 2 rejected by the fix or the corpus
· Pattern: setTimeout($$$ARGS, 0)
PASS 2 bad fixture(s) fire, 2 good fixture(s) quiet, 1 hit(s) at 2993044^, 0 hits at HEAD

✅ Saved rule: .unslop/rules/no-set-timeout-zero.yml
   fixtures: .unslop/fixtures/no-set-timeout-zero/
   commit:   git show 2993044 -- src/components/Modal.tsx

--- Preview: no-set-timeout-zero at 2993044^ (the code it was learned from) ---

src/components/Modal.tsx:13:5  ✖ [no-set-timeout-zero]
  Banned: `setTimeout(…, 0)`. A zero-delay timer runs in a later macrotask, after
  React's commit phase, so focus could be stolen back by an unrelated re-render.
  Commit 2993044 removed this shape — apply the same fix here:
  `if (open) inputRef.current?.focus()`.
```

The error message is the product: it says what is banned, **why** (lifted from the fix
commit body), and the exact replacement that this codebase already chose. That is the
shape an agent can act on without extra prompting.

## Demo

![unslop: learn two rules from two fix commits, then catch a reintroduced bug](./examples/demo.gif)

Recorded from [`examples/demo.tape`](./examples/demo.tape) against the generated demo
repo. To re-record it, install `vhs` and `ttyd` (`brew install vhs ttyd` on macOS,
`pacman -S vhs ttyd` on Arch), then:

```bash
pnpm demo:record   # writes examples/demo.gif
```

For social feeds the README GIF is too dense. `pnpm demo:x` records a 4:5 portrait cut
(54 columns, 34 px type, one rule, ~18 s) to `examples/x-demo.mp4`. Upload the MP4
directly to X — it re-encodes GIFs to video anyway, so a GIF is both blurrier and larger.

## Quickstart

Requires Node **>= 22.18** (runs TypeScript directly, no build step) and **pnpm**
(pinned in `package.json`; run `corepack enable` once if you don't have it).

```bash
pnpm install
pnpm test         # 10 tests, incl. an end-to-end learn on a throwaway git repo
./unslop --help   # launcher that finds a local Node if `node` is not on PATH
pnpm demo         # full story against a generated 3-commit repo
```

In one of your own repositories:

```bash
cd /path/to/unslop && pnpm link --global   # exposes the `unslop` binary
unslop learn <sha>                         # learn a rule from a fix commit
unslop check                               # run every learned rule
unslop list                                # what has been learned, and from where
```

Or install the release tarball globally, without cloning:

```bash
pnpm add -g https://github.com/saaadfarhan/unslop/releases/download/v0.1.0/unslop-0.1.0.tgz
```

`unslop check` exits non-zero on findings, so it drops straight into CI or a pre-commit
hook. Emitted rules are plain ast-grep YAML — they work without `unslop` installed:

```bash
pnpm exec ast-grep scan --config .unslop/sgconfig.yml
```

## How the pattern is synthesised

The original sketch fed the diff to an LLM and asked for a GritQL/Semgrep pattern. This
implementation deliberately does **not** do that. Generating syntactically valid,
correctly-scoped AST patterns is the least reliable thing an LLM can do, and the
verification loop is cheap. So the pattern is searched for, deterministically:

1. **Diff → site.** Parse the unified diff; keep source files, drop tests, lockfiles and
   generated code. For each removed hunk, pick the self-contained AST nodes inside it
   (calls, JSX, statements), best first.
2. **Literals → ladder.** Take the literal bad code and progressively replace *payload*
   subtrees with ast-grep metavariables, biggest first. Callbacks, objects and arrays
   are payload; a subtree that merely wraps another call (`JSON.stringify(x)` inside
   `JSON.parse(...)`) is structure and stays literal. Callee chains are never abstracted.
3. **Each step is a counterexample-guided refinement.** Masking is monotone: it can only
   add matches. So the first candidate that matches the bug, skips the fix, and stays
   quiet on the repo is maximally general *for this repo*. Rejections are shown with
   `--verbose`, including the file:line that proved the pattern too broad.
4. **Refuse rather than overfit.** If the only surviving pattern is the exact code with
   cosmetic wildcards — which happens when the same anti-pattern is still present
   elsewhere at HEAD — `unslop` fails with the offending location instead of saving a
   rule that is guaranteed to be useless or noisy.

The LLM-shaped hole is the prose, not the pattern. `--why "..."` lets a human or agent
supply the rationale; without it the commit body is used. `deriveId()` generates the
kebab-case id deterministically (`--id` overrides it).

Design notes and the reasoning behind each choice: [`DESIGN.md`](./DESIGN.md).

## CLI

```
unslop learn [ref]           learn a rule from a commit (default: HEAD)
unslop explain [ref]         dry run + rejected-candidate trace; writes nothing
unslop check                 run learned rules over the repo (exit 1 on findings)
unslop check --at <ref>      run learned rules over an older revision
unslop list                  rules, their patterns, and their source commits
```

| flag | meaning |
|------|---------|
| `--repo <dir>` | repository to operate on (default: cwd) |
| `--id <slug>` | override the generated rule id |
| `--why "<text>"` | rationale injected into the error message |
| `--max-blocks <n>` | how many diff sites to try (default 6) |
| `--verbose` | show every rejected candidate and why it was rejected |
| `--dry-run` | compute and print the rule, save nothing |

## What gets written

```
.unslop/
  sgconfig.yml                     # ruleDirs: [rules]
  rules/no-set-timeout-zero.yml    # portable ast-grep rule
  fixtures/no-set-timeout-zero/
    bad-1.tsx  bad-2.tsx           # must fire
    good-1.tsx good-2.tsx          # must stay quiet
    README.md                      # provenance: commit, file, pre-fix hits
  learned.json                     # ledger used by `list` (and future re-verification)
```

## Limits (honest ones)

- **Syntactic shapes only.** `setTimeout(…, 0)`, `JSON.parse(JSON.stringify(x))`,
  `dangerouslySetInnerHTML` and friends are easy. "An effect whose only job is to copy
  props into state" is a *relational* rule — it needs `all`/`has`/`inside` combinators.
  Those are deliberately deferred to v2; see the
  [roadmap in DESIGN.md](./DESIGN.md#roadmap-that-the-current-design-leaves-open).
- **The corpus only knows the current tree.** A rule can be broad in theory
  (`JSON.parse(…)` would be) and still pass if the repo has no other instance today.
  Oracle 3 is precision against reality, not against hypotheticals.
- **A commit with several independent fixes** yields several candidate sites; the first
  verifiable one wins. Learn the other one from another commit.
- **Languages** follow ast-grep: TSX, TypeScript, JavaScript, CSS, HTML.
- **No auto-fix emitted.** The replacement snippet is in the message, not in
  `fix:`. Rewriting code automatically from a diff is a different (riskier) product.

## Documentation

| Document | Contents |
|---|---|
| [`DESIGN.md`](./DESIGN.md) | why synthesis is deterministic, the abstraction ladder, the oracles, alternatives considered |
| [`docs/ci.md`](./docs/ci.md) | running learned rules in CI and pre-commit, reviewing `.unslop/` changes, agent loops |
| [`examples/README.md`](./examples/README.md) | the demo repository, the patches it is built from, and what each walkthrough step proves |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | local setup, module responsibilities, the invariants synthesis depends on |
| [`CHANGELOG.md`](./CHANGELOG.md) | release notes and version history |

## Layout

```
bin/unslop.ts         CLI: learn / explain / check / list
src/diff.ts           unified-diff parser + source filtering
src/git.ts            commit metadata, file-at-revision, worktrees
src/nodes.ts          AST helpers: node selection, deterministic renaming
src/patterns.ts       the abstraction ladder (candidate synthesis)
src/verify.ts         matcher compilation, repo corpus, fixtures
src/rule.ts           id derivation, agent-first message, YAML emission
src/learn.ts          orchestration + the four oracles
src/linter.ts         ast-grep CLI wrapper + end-to-end rule check
src/store.ts          .unslop/ layout and ledger
test/                 node:test suites, incl. an end-to-end learn
examples/demo-repo/   fixed-state React template (not a git repo itself)
examples/patches/     the two fix commits, as forward patches
examples/setup-demo-repo.sh  rebuilds .unslop-demo/ from template + patches
examples/demo.sh      the whole story, including a reintroduced bug
examples/demo.tape    VHS script that records examples/demo.gif
examples/x-demo.tape  VHS script for the 4:5 social cut (x-demo.mp4)
examples/fixtures/    deliberately bad file the demo reintroduces
docs/ci.md            CI, pre-commit, and review guidance
```
