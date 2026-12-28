# Contributing

## Requirements

- **Node >= 22.18.** The project runs TypeScript directly through Node's type stripping, so
  there is no build step and no bundler. Imports use explicit `.ts` extensions — keep it
  that way.
- `git` on `PATH` (the tests create throwaway repositories).

```bash
pnpm install
pnpm test         # node --test, includes an end-to-end learn
pnpm typecheck    # tsc --noEmit
pnpm demo         # generates .unslop-demo/ and walks the whole story
```

pnpm is pinned via `packageManager` in `package.json`; `corepack enable` will fetch the
right version automatically. Use `pnpm install --frozen-lockfile` in CI so the lockfile
is authoritative.

No global `node`? The `./unslop` launcher falls back to `~/node-v*/bin/node`. For the
tests themselves, put a Node binary on `PATH` or invoke it directly
(`~/node-v22.24.0-linux-x64/bin/node --test test/*.test.ts`).

## Where things live

The pipeline is a straight line; each module has one job:

```
diff.ts → nodes.ts → patterns.ts → verify.ts → rule.ts → store.ts
                          │            ↑
                          └→ relational.ts
                                       ↑
                                    learn.ts (orchestration)
```

- **`src/diff.ts`** — parse unified diffs, filter unlearnable paths.
- **`src/nodes.ts`** — AST helpers; node identity by `id()`, deterministic renaming.
- **`src/patterns.ts`** — the flat abstraction ladder. This is the heart: change it and
  expect the demo output and tests to move.
- **`src/relational.ts`** — the v0.2 rule-tree ladder (`all`/`has`/`not`/`inside`) and
  its deterministic YAML serialiser. It only runs after the flat ladder is rejected.
- **`src/verify.ts`** — compile patterns in-process, load the repo corpus, build fixtures.
- **`src/rule.ts`** — the agent-facing contract: id, message, YAML.
- **`src/learn.ts`** — site selection, ladder dispatch, and the four oracles.
- **`src/linter.ts`** — the only place that shells out to `ast-grep` (end-to-end check).

## Changing synthesis

Two invariants are load-bearing. If a change violates them, the greedy search is no longer
sound (see `DESIGN.md` for the monotonicity argument):

1. **Masking may only widen.** A candidate pattern must never match *less* than the
   literal it came from.
2. **Callees are identity.** Never abstract `setTimeout`, `JSON.parse`, or any method
   chain that names the API. Abstracting a callee turns a precise rule into a
   whole-language ban.

When adding a heuristic, add a fixture to `test/learn.test.ts` that would fail without it.
The corpus oracle is easy to accidentally weaken (for example by excluding a directory),
so prefer tests that go through `learn()` rather than unit-testing a helper in isolation.

## Adding a demo scenario

`examples/demo-repo/` is a fixed-state template; the real history is generated at
`.unslop-demo/` (gitignored). To add a commit:

1. Add the fix as a patch in `examples/patches/` (`git diff` between the bad and fixed
   states).
2. Make sure the template is in the fixed state.
3. Extend `examples/setup-demo-repo.sh` to apply the patch in order.
4. Extend `examples/demo.sh` if the scenario should be visible in the walkthrough.

`setup-demo-repo.sh` fails loudly if template and patches disagree, so the demo can never
silently drift from the code it claims to teach.

## Style

- No runtime dependencies beyond ast-grep. Prefer the Node standard library.
- Errors should teach: say what was rejected *and* the file:line that rejected it.
- Keep the CLI output stable-ish; tests assert on ids, patterns, and message fragments.

## Releasing

Releases are tag-driven; `main` pushes run CI, `v*` tag pushes publish a release.

1. Bump `version` in `package.json` and add a `CHANGELOG.md` entry.
2. Commit, then tag the commit:

   ```bash
   git tag -a v0.1.0 -m "unslop v0.1.0"
   git push --follow-tags origin main
   ```

3. `.github/workflows/release.yml` checks that the tag and `package.json` agree, runs the
   tests, packs `unslop-<version>.tgz`, and publishes a GitHub release with the tarball
   attached. The workflow uses the built-in `GITHUB_TOKEN` with `contents: write`
   permission to create releases.

A plain `git push` does **not** push tags; without `--follow-tags` (or
`git push origin v0.1.0`) no release workflow runs. If you need to fix the author or move a
tag, use `git commit --amend --reset-author` / `git tag -f` and force-push with
`--force-with-lease`.
