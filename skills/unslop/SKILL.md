---
name: unslop
description: >
  Stop your AI coding agent from repeating the same bug. Use after fixing an annoying
  AI mistake, telling your AI "don't do that again", reverting bad code, or before
  finishing a task to verify old bugs haven't sneaked back in. Locks your fix into a
  permanent project check (using `unslop` in JS/TS git repos, or clean project rules
  anywhere else).
---

# Unslop — Never Hit the Same AI Bug Twice

Turn any bug fix or "don't do that again" correction into a permanent guardrail for your project so future AI sessions cannot reintroduce the same mistake.

---

## When to Use

1. **You just fixed an AI mistake:** The AI used the wrong pattern, broke something, or you had to say *"stop doing X, use Y instead"*.
2. **Before wrapping up a task:** Run a quick check so old bugs don't quietly sneak back in.
3. **Just installed / trying it out:** Check existing project guardrails or ask what recurring AI habit to ban first.

---

## Workflow

### 1. Trying It Out (No Recent Fix Yet)
If the user invokes this skill without a specific bug fix in context:
- If `.unslop/` exists, ensure the correct CLI is available, then run `unslop list` and `unslop check` and summarize the active guardrails.
- Otherwise, ask one simple question:
  > *"What's one bug or annoying habit your AI keeps repeating in this project?"*
  Once they answer, search the codebase for that pattern, fix or confirm the clean replacement, and save the guardrail using Step 2 or Step 3 below.

### 2. Lock In a Fix (JS/TS + Git Repos)
When the project is a JS/TS git repository:

1. **Ensure the correct CLI is available:** Run `unslop --help`. Use the local `unslop` only if its help lists the `learn` command. Otherwise, ask the user before installing the release tarball:
   ```bash
   pnpm add -g --allow-build=@ast-grep/cli https://github.com/saaadfarhan/unslop/releases/download/v0.3.1/unslop-0.3.1.tgz
   ```
   After installation, run `unslop --help` again and confirm it lists `learn`. If installation is unavailable or the user declines, use the Universal Fallback in Step 3.

2. **Ensure the fix is a commit:**
   - If the fix is still in uncommitted working-tree changes, offer to commit just that fix (or ask the user to commit it) so `HEAD` vs `HEAD^` captures the exact before/after.
   - Keep the commit focused on one fix when possible.
3. **Run `unslop learn`:**
   ```bash
   unslop learn HEAD --why "<what is banned, why it breaks, and what to use instead>"
   ```
   Write `--why` in plain, direct language for the next AI session (e.g., *"Don't use JSON.parse(JSON.stringify(x)) to clone state—it drops Dates and Maps. Use structuredClone(x) instead."*).
4. **Handle refusals in plain English:**
   - **Same bug still exists elsewhere:** `unslop` will list the exact `file:line` spots where that bad pattern is still in the codebase. Show those spots to the user, offer to clean them up, commit the cleanup, and re-run `unslop learn`.
   - **Fix was too big or mixed with unrelated edits:** Run `unslop explain HEAD --verbose` to inspect, or split/fall back to Step 3 rather than forcing a brittle rule.
5. **Stage `.unslop/`:** Remind or help the user commit `.unslop/` so every future session and CI run enforces it.

### 3. Universal Fallback (Non-JS/TS, No Git, or No Node 22+)
If the project isn't JS/TS, isn't a git repo, or `unslop` CLI isn't available in the environment, **still deliver the guardrail**:

1. Search the codebase for other occurrences of the bad pattern and offer to fix them.
2. Add a concise, permanent rule to the project's existing instruction file (`AGENTS.md`, `CLAUDE.md`, or `.cursorrules` — create `AGENTS.md` if none exists):
   ```markdown
   ### Guardrail: <Short Rule Name>
   - **Don't:** <the bad pattern>
   - **Do:** <the approved replacement>
   - **Why:** <what breaks if you don't>
   ```

### 4. Pre-Flight Check (Before Finishing Any Task)
Before declaring a coding task done in a project with `.unslop/`:
```bash
unslop check
```
If any rule triggers, fix the flagged code before finishing.

---

For CLI flags, relational rule details, and troubleshooting, see [the reference guide](references/troubleshooting.md).
