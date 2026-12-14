# unslop Reference & Edge Cases

## Command Quick Reference
- `unslop learn [ref] --why "<rationale>"` — Synthesize, verify against 4 oracles, write `.unslop/`
- `unslop explain [ref] --verbose` — Dry-run synthesis and print every rejected candidate + counterexample
- `unslop check` — Run all rules in `.unslop/` via `ast-grep` (exits `1` on findings)
- `unslop check --at <ref>` — Verify rules against a historical commit in a temporary worktree (exits `1` on findings)
- `unslop list` — Show learned rules, patterns, and source commits

## How Relational Synthesis Works (v0.2+)
When a removed node is a hook or callback-taking call (such as `useEffect`) and flat
patterns either overfit or collide with valid code at `HEAD`, `unslop` automatically
searches 4 relational tiers:
1. **Coupled:** Links a dependency array variable to an inner setter call (`useEffect($CB, [$DEP])` + `$SETTER($DEP)`).
2. **Contained:** Outer call `has` an inner pattern anywhere inside (`stopBy: end`).
3. **Scoped:** Same as Contained, but adds `not: { inside: { kind: arrow_function, ... } }` to exempt nested async/event callbacks (like `fetch().then(r => setData(r))`).
4. **Literal witness:** Keeps the exact inner callee name when `^set[A-Z]` collides with `setTimeout` or `setInterval`.

## Rules for Good `--why` Messages
- Write directly to the future agent that will trigger the rule.
- Always name the **approved replacement API or helper** in the repo.
- Good: `"Do not clone state via JSON.parse(JSON.stringify(x)); it drops Dates and Maps. Use structuredClone(x) instead."`
- Bad: `"Fixed bug in user store."`
