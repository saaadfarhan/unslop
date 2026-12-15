# Using learned rules in CI

The rule format is plain [ast-grep](https://ast-grep.github.io/) YAML, and the config is
already checked in at `.unslop/sgconfig.yml`. **CI never needs `unslop` installed** — only
the linter that executes the rules.

The division of responsibility is the important part:

| Where | Who | What |
|---|---|---|
| Developer machine / agent loop | human or agent | `unslop learn <sha>` — a judgement call: "this fix encodes a rule" |
| Review | human | review the YAML + fixtures like any other code |
| CI | deterministic | `ast-grep scan` — no synthesis, no model, no network |

Learning in CI would bake in whatever happened to be in the last commit. The commit is
the input to a decision, not the decision itself.

## Codeberg CI (Forgejo Actions)

```yaml
name: guardrails
on: [pull_request]

jobs:
  learned-rules:
    runs-on: ubuntu-latest
    steps:
      - uses: https://code.forgejo.org/actions/checkout@v4
      - uses: https://github.com/pnpm/action-setup@v4       # reads packageManager from package.json
      - uses: https://github.com/actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install --frozen-lockfile   # needs @ast-grep/cli as a devDependency
      - name: Run learned rules
        run: pnpm exec ast-grep scan --config .unslop/sgconfig.yml
```

`ast-grep scan` exits non-zero on any `error`-severity finding, so this fails the job and
the finding's `message` — pattern, rationale, approved replacement — ends up in the log
where an agent can read it.

If you would rather not add a dependency, install the binary directly:

```yaml
      - run: pnpm add -g @ast-grep/cli
      - run: ast-grep scan --config .unslop/sgconfig.yml
```

## Pre-commit hook

No framework required:

```bash
#!/usr/bin/env bash
# .git/hooks/pre-commit
set -e
if [ -f .unslop/sgconfig.yml ]; then
  pnpm exec ast-grep scan --config .unslop/sgconfig.yml --staged
fi
```

Or, with husky, the same command in `.husky/pre-commit`. Restrict it to staged files so
the hook stays fast in large repos (`--staged` means different things across ast-grep
versions; `git diff --cached --name-only -z | xargs -0 ast-grep scan -c .unslop/sgconfig.yml`
is the portable version).

## Reviewing an `.unslop/` change

A learned rule is a behaviour change for every future commit, so review it like code:

1. **The rule.** Does it describe the bug, or a coincidence? A flat rule is one pattern;
   a relational rule is an `all`/`has`/`not` tree. (Metavariables as `…` in the message
   make the shape readable at a glance.)
2. **The fixtures.** Two bad files that fire, two good files that stay quiet, including a
   renamed variant and a structural near-miss. If the "bad" fixtures look nothing like
   the real code, the pattern is overfitted.
3. **The message.** Is the replacement actually what you want people to write? The text is
   taken from the commit body, so a lazy commit message becomes a lazy guardrail.
4. **The blast radius.** The rule had zero hits at learn time. If it starts firing on
   untouched code later, the pattern was too broad — delete or tighten it.

## Keeping rules honest over time

Rules rot: a refactor moves the code and the pattern silently stops matching. Two cheap
checks:

```bash
# Exits 1 while the rule still fires (expected), 0 if it has rotted.
unslop check --at <sha>~ --repo .

# Does the rule still exist and parse?
ast-grep scan --config .unslop/sgconfig.yml --json > /dev/null
```

The ledger at `.unslop/learned.json` records the source commit for every rule, which is
enough to script this as a scheduled job.

## Wiring it into an agent loop

The error message is written for a model, so pass it through verbatim:

```
run: pnpm exec ast-grep scan --config .unslop/sgconfig.yml
on failure:
  read the `message` field of each finding
  apply the replacement it names, in the file it names
  re-run the scan until it is clean
```

An agent that can only see "lint error" will guess. An agent that sees
``Banned: `setTimeout(…, 0)`. A zero-delay timer runs after React's commit phase…
apply the same fix here: `if (open) inputRef.current?.focus()` `` will not.
