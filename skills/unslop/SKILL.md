---
name: unslop
description: >
  Turn bug-fix commits or review corrections into verified, deterministic ast-grep
  lint rules so coding agents cannot reintroduce past mistakes. Use after fixing a
  recurring agent anti-pattern, reverting bad code, receiving "never do X" review
  feedback, or before finishing a task to verify no learned rules are violated.
---

# unslop — Deterministic Guardrail Synthesis

`unslop` extracts AST patterns (flat or relational `all`/`has`/`inside` rules) from a
git commit diff, verifies them against 4 oracles (buggy parent, fix commit, current
`HEAD` as a negative corpus, and structural fixtures), and writes portable `ast-grep`
YAML into `.unslop/`.

**Core rule:** Never hand-write `.unslop/rules/*.yml` patterns. Always let `unslop`
synthesize and verify the AST rule deterministically; your job is to provide a clear
`--why` rationale and resolve any remaining `HEAD` violations if `unslop` refuses.

---

## When to Invoke

1. **After fixing a bug or anti-pattern:** You just committed a fix for a mistake an
   agent could repeat (e.g., `setTimeout(..., 0)`, `useEffect` syncing props to state,
   unsafe `JSON.parse(JSON.stringify(...))`, raw `dangerouslySetInnerHTML`).
2. **After human review feedback:** A user says *"don't use X here, use Y instead"*
   and you commit the correction.
3. **Pre-flight verification:** Before completing a coding task in a repo that has a
   `.unslop/` directory, run `unslop check` to verify your changes introduce zero
   regressions.

---

## Step-by-Step Workflow

### Step 1: Ensure the Fix Is Committed
`unslop learn` requires a commit with a parent (`HEAD` vs `HEAD^`).
- Keep the fix commit focused on **one** anti-pattern when possible.
- If a commit fixed multiple independent issues, run `unslop learn` per commit or inspect
  candidates with `unslop explain <ref> --verbose`.

### Step 2: Synthesize and Verify the Rule
Run `unslop learn` with a prescriptive `--why` message explaining:
1. **What** is banned,
2. **Why** it fails (race condition, stale render, security, perf), and
3. **What** approved codebase pattern to use instead.

```bash
# Use local binary if in repo, otherwise pnpm dlx / npx
pnpm dlx unslop learn HEAD --why "Zero-delay setTimeout runs after React commit and causes focus races. Use useLayoutEffect or direct ref focus on open instead."
```

### Step 3: Handle Refusals (The Auto-Remediation Loop)
If `unslop learn` refuses to save a rule, read its diagnostic output carefully:

- **Case A: Anti-pattern still exists elsewhere at `HEAD`**
  `unslop` prints the exact `file:line` locations where the same bad pattern still
  lives in the working tree (Oracle 3 failure).
  1. Inspect those locations to confirm they are genuine instances of the same bug.
  2. Refactor those remaining sites to use the approved pattern and commit the cleanup.
  3. Re-run `unslop learn <fix-commit> --why "..."` — now that `HEAD` is clean, Oracle 3
     passes and the rule locks in across the whole repo.

- **Case B: Only an overfitted exact-identifier pattern survived**
  Run `pnpm dlx unslop explain HEAD --verbose` to see which candidates failed and why.
  If the fix was too large (>80 removed lines) or tangled with unrelated edits, split
  the fix or skip creating a rule rather than forcing a brittle pattern.

### Step 4: Verify Across the Codebase
Confirm the full rule set passes cleanly:

```bash
pnpm dlx unslop check
```

If `.unslop/sgconfig.yml` is new, stage and commit `.unslop/` alongside the fix so CI
and other agents automatically enforce the new guardrail (`ast-grep scan --config .unslop/sgconfig.yml`).
