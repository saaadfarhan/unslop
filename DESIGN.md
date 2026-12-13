# Design notes

## The problem with the obvious design

The pitch is: `git diff` → LLM → lint rule. The weak link is the model. Asking for a
valid GritQL/Semgrep/ast-grep pattern means asking for (a) valid syntax in a niche DSL,
(b) the right metavariable scope, and (c) a rule that generalises without swallowing
unrelated code. Models are decent at (a), unreliable at (b), and blind at (c) — they
cannot see the repository they are about to make noisy.

The verifier exists to catch that, but if the verifier is the only defence, every failure
costs a round trip and the loop is only as good as its prompt. Meanwhile the verifier
itself is a perfect oracle: it knows the bug, the fix, and the whole codebase.

So invert the loop. **Use the verifier as the search objective, not as a post-hoc check.**

## Deterministic synthesis

### 1. Site selection

A commit is not one diff. `unslop` parses each hunk into maximal runs of removed/added
lines, drops test files, lockfiles, generated and vendored paths, then looks *inside* the
removed range for self-contained nodes:

- `call_expression` / `new_expression` — highest score;
- JSX elements/attributes;
- statements (unwrapped to their expression when possible);
- declarations.

A hunk that removes a guard and a timer yields both as candidates; verification decides
which one is the rule. This matters: the guard (`if (!open) return`) is incidental churn,
the `setTimeout` is the bug.

### 2. The abstraction ladder

Start from the literal text of the bad node. Generate *sites* (subtrees that can become
metavariables), ordered:

1. arguments of the outermost call — callbacks, objects, arrays are payload;
2. every other subtree that is payload, largest first.

Two rules keep the pattern honest:

- **Structure is preserved.** A subtree that only wraps another call is not abstracted.
  That is why `JSON.parse(JSON.stringify(x))` becomes `JSON.parse(JSON.stringify($V))`
  and not `JSON.parse($X)` — the nested call is the anti-pattern, not noise.
- **Callees are identity.** `setTimeout` / `JSON.parse` never become metavariables, at
  any depth. `inputRef.current?.focus()` keeps its method chain for the same reason.

Then, greedily: propose the next abstraction, render the pattern, verify. Accept on
success; otherwise record the rejection and move on.

### 3. Why greedy is sound here

Abstracting a subtree replaces it with a wildcard: it can only *add* matches, never
remove them. The predicates are monotone in the same direction:

- "matches the bug" — true before, stays true;
- "does not match the fix" — once false, stays false;
- "no hits in the repo" — once false, stays false.

So the accepted sequence is a monotonically widening generalisation, and the first
rejection of a branch means every further widening of that branch is also rejected. No
backtracking is needed, and the result is the most general pattern that survives all
oracles — which is exactly "as general as this repository allows."

Metavariable tokens are used at most once, so there are no accidental equality
constraints. (ast-grep treats a repeated `$X` as "same text", which would be wrong here.)

### 4. The four oracles

| Oracle | Implementation | Failure means |
|---|---|---|
| catches the bug | `badNode.matches(pattern)` + hit count in the parent file | the abstraction went too far |
| ignores the fix | `goodNode.matches(pattern)` | the rule would flag the approved code |
| quiet on the repo | `findAll` over every tracked file of that language in the working tree | too broad |
| engine agrees | emit YAML, load it through `ast-grep scan` in a throwaway config, run over 2 bad + 2 good fixtures | the model of the pattern differs from the engine |

The fixture set is not decorative: the second bad fixture renames identifiers (except
callees) so a pattern that memorised `inputRef` fails. That is what stops an
`setTimeout($V1 => { inputRef.current?.focus() }, $ARG2)` "rule" from being saved.

### 5. Refusing

If the only pattern that matches the bug is overfitted, and the reason is that the same
anti-pattern still exists elsewhere at HEAD, the CLI says so and points at the location:

```
error: cannot generalise: the anti-pattern still exists at HEAD (src/Retry.tsx:2).
       Fix the remaining instance(s) first.
```

That is the correct answer. A rule learned while the repo is inconsistent is either too
narrow to matter or too broad to keep. Refusal is a feature of the loop, not an error.

## Messages are prompt fragments

`message` is written for a model reading a failing `check`, not for a human skimming a
PR. It contains, in order:

1. the banned shape, with metavariables rendered as `…` (ast-grep interpolates `$VARS`
   into messages, which would otherwise dump the matched source text);
2. the reason, taken from `--why` or the commit body;
3. the commit that proved it, and the exact replacement from that commit.

Keeping the replacement *from the diff* rather than generated is what makes it
trustworthy: it is code that already exists in the repo, in a commit a human wrote.

## Alternatives considered

- **Biome / GritQL.** Patterns read like code, which is attractive. The blocker was
  verification ergonomics: this design needs to run candidates in-process thousands of
  times while searching. `@ast-grep/napi` gives `parse`/`findAll` in Node with no
  subprocess, and the emitted YAML is still checked by the real CLI. The same architecture
  would work with semgrep (`--test` has built-in fixture annotations) at the cost of a
  Python/binary dependency and slower candidate loops.
- **TS compiler API / ts-morph.** Strong typing, but no pattern DSL. We would be writing
  matchers by hand, which is the thing this tool exists to avoid.
- **Rules as natural-language assertions checked by an LLM at review time.** Non-
  deterministic, non-blocking, and it burns context on every run. A lint rule is a
  compiled form of a review comment; that is the whole point.

## Roadmap that the current design leaves open

1. **Relational patterns.** Emit `all: [{pattern}, {inside}, {has}]` for shapes like
   "useEffect whose entire body is `setState(...)`". The ladder already knows which
   subtree was the bug; the missing piece is a template library for effect-shaped rules.
2. **Repo-wide positive corpus.** Run the candidate over the parent tree (not just the
   touched file) to learn rules from big refactors, and to score coverage.
3. **Rule regression mode.** `unslop check --ledger` re-runs every learned rule against
   the commit it came from; if a refactor stops it firing, the rule has rotted.
4. **LLM prose, constrained.** Keep pattern synthesis deterministic; let a model write
   the `--why` sentence and choose a human id, then validate that the id is a slug and
   the message contains no metavariables.
5. **Fix suggestions.** ast-grep has a `fix:` field. Emitting it from the added hunk is
   possible for mechanical substitutions; it is deliberately out of scope until the
   safety story (partial application, imports, collisions) is real.
