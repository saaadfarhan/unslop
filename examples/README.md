# The demo repository

`demo-repo/` is a **template**: a small React + TypeScript app tracked in its *fixed*
state. The actual git repository used by the demo is generated at `.unslop-demo/`
(gitignored) by [`setup-demo-repo.sh`](./setup-demo-repo.sh), so this project never
contains an embedded git repository.

```bash
bash examples/setup-demo-repo.sh   # build .unslop-demo from the template + patches
pnpm demo                          # full walkthrough
```

Rebuilding from a template and two patches is deliberate. The patches are the same
before/after pairs `unslop` learns from, so if the template ever drifts from the
patches, setup fails instead of silently demoing a fiction.

## The three commits

| Commit | File | What the fix teaches |
|---|---|---|
| `feat: add settings modal and draft helpers` | — | the bad baseline |
| `fix: avoid JSON round-trip when cloning drafts` | `src/state/clone.ts` | `JSON.parse(JSON.stringify(x))` → `structuredClone(x)` |
| `fix: remove setTimeout race when focusing the modal` | `src/components/Modal.tsx` | `setTimeout(fn, 0)` → synchronous focus in the effect |

The commit bodies are real rationales, and they become the "why" in the generated error
messages. That is the whole point of the tool: the explanation a reviewer already wrote
is the text an agent should get on the next infraction.

`src/hooks/useDebounced.ts` is the deliberate decoy — a legitimate
`setTimeout(fn, 500)`. It exists so an over-broad rule (`setTimeout($$$ARGS)`) is rejected
by the repository itself, not by a hard-coded heuristic.

## What learning produces

```console
$ ./unslop learn HEAD --repo .unslop-demo
· Pattern: setTimeout($$$ARGS, 0)
PASS 2 bad fixture(s) fire, 2 good fixture(s) quiet, 1 hit(s) at HEAD^, 0 hits at HEAD
✅ Saved rule: .unslop/rules/no-set-timeout-zero.yml
```

```console
$ ./unslop learn HEAD^ --repo .unslop-demo
· Pattern: JSON.parse(JSON.stringify($V2))
PASS 2 bad fixture(s) fire, 2 good fixture(s) quiet, 1 hit(s) at HEAD^, 0 hits at HEAD
✅ Saved rule: .unslop/rules/no-json-parse.yml
```

Note what stayed literal: `setTimeout` and the `0`, the `JSON.parse`/`JSON.stringify`
chain. Note what became a metavariable: the callback and the cloned value. The ladder
only abstracts payload, never the API shape that identifies the bug.

## What `pnpm demo` walks through

1. Learn the JSON rule from `HEAD^`.
2. Learn the setTimeout rule from `HEAD` (rules compound; the corpus grows).
3. `unslop list` — both rules, their patterns, their source commits.
4. `unslop check` — zero findings on the fixed tree, exit 0.
5. `unslop check --at HEAD^` — the rule fires on the revision it was learned from
   (exit 1, same contract as `check`).
6. A new `Dialog.tsx` reintroduces `setTimeout(..., 0)`; `unslop check` exits 1 with the
   prescriptive message. That is the guardrail doing its job in CI or in an agent loop.

## Relational demo (v0.2)

`relational-demo/` is a second template, generated at `.unslop-relational-demo/` by
[`setup-relational-demo.sh`](./setup-relational-demo.sh). Its one fix removes a
top-level `setState` from an effect while a legitimate async effect stays at HEAD:

```tsx
useEffect(() => {
  setCount(props.count)
}, [])
```

That shape is why the flat ladder cannot win. Every candidate broad enough to generalise
hits the fetch effect; the candidate narrow enough to miss it only matches the exact
statement layout and fails the structural fixture. The relational ladder then rejects
un-scoped `has` because `fetch(...).then(r => setData(r))` still contains a setter, and
lands on the scoped rule:

```yaml
rule:
  pattern: "useEffect($$$ARGS)"
  has:
    stopBy: "end"
    kind: "call_expression"
    regex: "^set[A-Z][A-Za-z0-9_$]*\\("
    not:
      inside:
        stopBy:
          pattern: "useEffect($$$ARGS)"
        kind: "arrow_function"
        ...
```

The legitimate async effect becomes `good-2.tsx`, proving the rule stays quiet one scope
deeper.

```bash
pnpm demo:relational          # walk through it
pnpm demo:relational:record   # writes examples/relational.gif (~17 s)
```

The recording is 1200×1500 (4:5) with 30 px type, because a wide 15 px terminal is
illegible once X scales it to ~600 px. That leaves ~60 columns, so the recording pipes
`explain`, `learn`, and `check` through [`relational-fmt.sh`](./relational-fmt.sh), which
drops the diff summary and shortens annotations to fit. It never adds a line:
`pnpm demo:relational` runs the same commands unfiltered. Stages clear between steps so
each frame holds one idea.

## Recording it

[`demo.tape`](./demo.tape) is a [VHS](https://github.com/charmbracelet/vhs) script that
records the walkthrough to `demo.gif`. VHS needs `ttyd` and `ffmpeg`:

```bash
# Arch
sudo pacman -S vhs ttyd ffmpeg
# macOS
brew install vhs ttyd ffmpeg

pnpm demo:record        # from the repo root; writes examples/demo.gif
vhs examples/demo.tape  # same thing without pnpm
```

The tape hides setup and cleanup keystrokes and shows only the commands worth watching.
It runs the real CLI against `.unslop-demo/`, so re-record after changing output
formatting; a demo that doesn't match the binary is worse than no demo.

## Social cut

The relational tape also records straight to MP4, which is what X wants:

```bash
pnpm demo:relational:x   # writes examples/relational-x.mp4
```

[`x-demo.tape`](./x-demo.tape) is the v0.1 social cut (1200×1500, 54 columns, 34 px type,
one rule, ~18 seconds):

```bash
pnpm demo:x   # writes examples/x-demo.mp4
```

Post the MP4, not a GIF. X converts GIF uploads to video regardless, so the GIF path is
strictly worse: larger file, dithering, and no faststart. The tape ends on the failure
message, which is the part people need to read.

## Poking at it yourself

```bash
cd .unslop-demo
git log --oneline
git show HEAD                 # the setTimeout fix
cat .unslop/rules/*.yml       # the emitted rules
../../unslop explain HEAD --verbose   # watch candidates get rejected by the corpus
```

`--verbose` is the best way to understand the synthesiser: it prints every candidate
pattern the engine rejected and the exact file:line that proved it too broad.
