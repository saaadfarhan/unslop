# unslop

[![GitHub Release](https://img.shields.io/github/v/release/saaadfarhan/unslop)](https://github.com/saaadfarhan/unslop/releases)

Source: [github.com/saaadfarhan/unslop](https://github.com/saaadfarhan/unslop)

**Turn a bug-fix commit into a deterministic lint rule with an agent-readable error message.**

Every rule must survive four oracles. The fixed tree is the negative corpus, so a lazy
pattern that also matches legitimate code never reaches disk:

<img src="./examples/oracles.png" width="760" alt="The four-oracle diagram: candidate setTimeout($$$ARGS, $ARG2) fails oracle 3 on a legitimate debounce; tightened setTimeout($$$ARGS, 0) passes all four and is saved.">

Oracle ③ is the one that matters: the repo is a free negative corpus. A broad
`setTimeout($$$ARGS)` is rejected by a legitimate debounce elsewhere, forcing the
synthesiser to keep the `0`. If the same anti-pattern is still present at HEAD,
`unslop` refuses to save the rule at all.

Every agent mistake that survives review is a missing constraint. `unslop` mines those
constraints out of your own git history:

```
unslop learn <commit-sha>
```

It reads the commit, isolates the anti-pattern that the fix removed, synthesises an
[ast-grep](https://ast-grep.github.io/) rule for that exact shape, and **refuses to save
the rule until it is proven** against the buggy revision, the fixed revision, the rest of
the repo, and generated fixtures.

```console
$ unslop learn 2993044

🔍 Analyzing commit 2993044 ("fix: remove setTimeout race when focusing the modal")
· src/components/Modal.tsx:13  -4 +1  call_expression
· Loading Tsx corpus at HEAD… 12 files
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

<img src="./examples/relational.gif" width="620" alt="unslop: a flat pattern loses to HEAD, then relational synthesis lands on a scoped rule">

A fix removes a top-level `setState` inside `useEffect`. The flat ladder's candidates
either hit the legitimate async effect still at HEAD or overfit the statement order, so
the v0.2 relational ladder takes over: un-scoped `has` is rejected by
`fetch(...).then(r => setData(r))`, and the scoped rule wins. The async effect is saved as
a good fixture; `check --at HEAD^` exits `1`, `check` exits `0`.

Recorded from [`examples/relational.tape`](./examples/relational.tape) against the
generated relational demo repo. To re-record it, install `vhs` and `ttyd`
(`brew install vhs ttyd` on macOS, `pacman -S vhs ttyd` on Arch), then:

```bash
pnpm demo:relational:record   # writes examples/relational.gif
pnpm demo:relational:x        # writes examples/relational-x.mp4 (same tape, for X)
pnpm demo:relational          # run the same story without recording
```

Long annotations are condensed by [`examples/relational-fmt.sh`](./examples/relational-fmt.sh)
so they fit the 60-column portrait; the unrecorded walkthrough shows the raw output.

The original v0.1 walkthrough — learn two rules from two commits, then catch a
reintroduced bug — is still at [`examples/demo.gif`](./examples/demo.gif), recorded from
[`examples/demo.tape`](./examples/demo.tape) with `pnpm demo:record`.

For social feeds the image is already recorded 4:5 portrait at 1200×1500 with 30 px type,
so it stays readable at X's ~600 px render width. The older v0.1 social cut remains at
`examples/x-demo.mp4` (`pnpm demo:x`); upload MP4s directly to X — it re-encodes GIFs to
video anyway, so a GIF is both blurrier and larger.

## Quickstart

Requires Node **>= 22.18** (runs TypeScript directly, no build step) and **pnpm**
(pinned in `package.json`; run `corepack enable` once if you don't have it).

```bash
pnpm install
pnpm test         # 29 tests, incl. relational fallback and the CLI exit contract
./unslop --help   # launcher that finds a local Node if `node` is not on PATH
pnpm demo         # v0.1 story: three commits, two rules, a reintroduced bug
pnpm demo:relational  # v0.2 story: the flat ladder fails, the scoped rule lands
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
pnpm add -g --allow-build=@ast-grep/cli https://github.com/saaadfarhan/unslop/releases/download/v0.3.2/unslop-0.3.2.tgz
```

### Agent skill

```bash
# Install the unslop skill (Claude Code, Cursor, Codex, Antigravity, etc.)
npx skills add saaadfarhan/unslop
# Or from a local clone: cp -r /path/to/unslop/skills/unslop ~/.agents/skills/unslop
```

## Features

### Commands

| Command | What it does |
|---|---|
| `unslop learn [ref]` | Learn one rule from a commit diff (default `HEAD`), verify it, write `.unslop/` |
| `unslop explain [ref]` | Same pipeline; print the YAML and write nothing. `--verbose` shows rejected candidates |
| `unslop check` | Run every learned rule through real `ast-grep`; exit `1` on findings |
| `unslop check --at <ref>` | Run the rules against an older revision in a temp worktree; same exit contract |
| `unslop list` | List learned rules with pattern, source commit, and commit subject |

### Flags

| Flag | Effect |
|---|---|
| `--repo <dir>` | Operate on another repository (default: cwd) |
| `--id <slug>` | Override the generated rule id |
| `--why "<text>"` | Override the rationale; otherwise the commit body is used |
| `--max-blocks <n>` | How many diff sites to try (default 6) |
| `--verbose` | Print each rejected pattern and the counterexample |
| `--dry-run` | Compute and print the rule, save nothing |

### Learning pipeline

- Parses the unified diff and keeps **source changes only**; ignores tests, specs,
  stories, snapshots, fixtures, lockfiles, changelogs, generated output,
  `node_modules`, `dist`, `build`, `vendor`, `.next`, and `.git`.
- Ignores hunks longer than 80 removed lines.
- Picks self-contained AST nodes (calls, JSX, statements, declarations), best first.
- Uses a **deterministic abstraction ladder** — masks payload subtrees but never the
  callee; broader candidates are rejected until the saved pattern keeps the literal that
  identifies the bug (e.g. the `0` in `setTimeout(..., 0)`).
- When the removed node is a callback-taking hook or call, falls through to a
  **relational ladder**: `all` with a shared dependency binding, `has` containment,
  `not: inside` nested-callback scoping, then a literal-witness rung. The same four
  oracles prune each rung, so Oracle 3 counterexamples decide the shape.
- Counterexample-guided: each candidate is checked against the bug, the fix, and the
  repository before it is widened further.
- Supports **TS, TSX/JSX, JS, CSS, HTML**.
- One rule per commit; the first verifiable site wins. `--max-blocks` controls how many
  sites are attempted.

### The four oracles

A rule is saved only if all four pass:

1. **Matches the removed code** in the buggy parent.
2. **Does not match the added code** — the fix itself must stay quiet.
3. **Zero hits at HEAD** — the repo is the negative corpus, so a broad pattern is
   rejected by legitimate code elsewhere. The corpus is read from the `HEAD` tree, not
   the working tree. If it was incomplete (more than 2000 matching files, files over
   256 KiB, unreadable blobs, or parse failures), warnings are printed and the saved
   rule is marked low-confidence.
4. **The emitted YAML passes real `ast-grep`** over 2 bad + 2 good fixtures, including
   identifier-renamed variants and a structural variant with a benign sibling inside the
   callback. A pattern that only works when the bad call is the sole statement is
   rejected here.

If the raw removed code still exists at `HEAD`, `unslop` refuses and points at the
offending location. If every flat and relational candidate is rejected by the corpus,
it refuses rather than save a rule that is guaranteed to be noisy.

### What gets written

```text
.unslop/
  sgconfig.yml
  rules/<id>.yml                 # portable ast-grep YAML
  fixtures/<id>/
    bad-1.* bad-2.*              # must fire
    good-1.* good-2.*            # must stay quiet
    README.md                    # commit/file/pattern provenance
  learned.json                   # ledger used by `list`
```

The rule message is agent-facing: what is banned, why (commit body or `--why`), the
**approved replacement** lifted from the fix diff, and a `note:` with the full SHA, hit
count before the fix, and a `git show` reproduction command. No `fix:` field is emitted,
and no source files are edited.

### Composition and CI

- Rules compound: every `learn` adds to `.unslop/`, and `check` runs the whole set.
- `check` and `check --at` exit non-zero on findings, so they work in CI, pre-commit, or
  an agent loop.
- The emitted YAML runs without unslop:

  ```bash
  pnpm exec ast-grep scan --config .unslop/sgconfig.yml
  ```

### Runtime

- Node **>= 22.18**. The source CLI runs directly in Node; packed releases ship compiled JavaScript.
- ast-grep ships as a dependency (`@ast-grep/cli` + `@ast-grep/napi`).
- Install with `pnpm link --global` from a clone, or install the release tarball globally.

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
4. **Relational fallback.** If the removed node is a hook or callback-taking call and
   every flat pattern loses to a counterexample or a structural fixture, build a rule
   tree instead of a string. The rungs are fixed: couple the setter argument to the
   dependency array (`all` + shared `$DEP`), require containment (`has`), exempt nested
   callbacks (`not: inside`), then keep the witness callee literal. The four oracles are
   unchanged; Oracle 3's counterexamples prune the generic rungs.
5. **Refuse rather than overfit.** If the only surviving pattern is the exact code with
   cosmetic wildcards — which happens when the same anti-pattern is still present
   elsewhere at HEAD — `unslop` fails with the offending location instead of saving a
   rule that is guaranteed to be useless or noisy.

The LLM-shaped hole is the prose, not the pattern. `--why "..."` lets a human or agent
supply the rationale; without it the commit body is used. `deriveId()` generates the
kebab-case id deterministically (`--id` overrides it).

Design notes and the reasoning behind each choice: [`DESIGN.md`](./DESIGN.md).

## Limits (honest ones)

- **Relational rules are still structural, not semantic.** The v0.2 ladder covers
  callback-taking calls and hooks: `all` + shared `$DEP` for prop→state coupling, `has`
  for containment, `not: inside` to exempt nested callbacks, and a literal-witness rung.
  It does not model data flow, aliasing, imports, or definitions in other functions, and
  plain blocks/loops only work when they are themselves callback arguments.
- **The setter convention is a heuristic.** `$SETTER` matches `^set[A-Z]`, which also
  matches `setInterval`/`setTimeout`. A legitimate top-level `setInterval` in an effect
  can reject every generic rung; the literal-witness rung is the deterministic fallback,
  at the cost of naming the specific setter.
- **The corpus only knows the current tree.** A rule can be broad in theory
  (`JSON.parse(…)` would be) and still pass if the repo has no other instance today.
  Oracle 3 is precision against reality, not against hypotheticals. When the corpus is
  truncated or has parse failures, the rule is saved as low-confidence
  (`severity: warning` and a warning in the ledger and message) rather than silently
  treated as fully verified.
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
bin/unslop.ts         CLI source; `pnpm build` emits the packaged `dist/` executable
src/diff.ts           unified-diff parser + source filtering
src/git.ts            commit metadata, file-at-revision, worktrees
src/nodes.ts          AST helpers: node selection, deterministic renaming
src/patterns.ts       the abstraction ladder (candidate synthesis)
src/relational.ts     rule-tree synthesis: coupled/contained/scoped/literal candidates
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
examples/oracles.tape VHS script that renders examples/oracles.png
examples/x-demo.tape  VHS script for the 4:5 social cut (x-demo.mp4)
examples/fixtures/    deliberately bad file the demo reintroduces
docs/ci.md            CI, pre-commit, and review guidance
```
