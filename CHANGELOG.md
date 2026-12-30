# Changelog

All notable changes to this project are documented here. This project follows
[Semantic Versioning](https://semver.org/) and releases are published from `v*` tags.

## [0.3.2] - 2026-12-30

### Fixed

- `learn` and `check` failing to find ast-grep after a global install.

### Changed

- The package smoke test now installs globally.

## [0.3.1] - 2026-12-30

### Added

- CI and release smoke test for installing the packed CLI and learning a rule.

### Changed

- Release tarballs now ship compiled JavaScript from `dist/` instead of running TypeScript source directly.
- Updated install guidance for the `v0.3.1` tarball and pnpm's native build approval.

### Fixed

- Installed CLI crashing with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`.
- Docs and the agent skill telling users to run the unrelated `unslop` package from npm.

### Known issues

- `learn` and `check` can fail to find ast-grep after a global install. Use 0.3.2.

## [0.3.0] - 2026-12-21

### Added

- Low-confidence rule handling: when the negative corpus is incomplete (more than 2000
  matching files, files over 256 KiB, unreadable blobs, or parse failures), `unslop`
  prints corpus warnings, records them in `.unslop/learned.json` and the rule `note:`,
  marks the rule `confidence: low`, and emits `severity: warning` instead of `error`.
- `UNSLOP_AST_GREP_BIN` environment override for the ast-grep executable.
- Four-oracle diagram (`examples/oracles.png`) on the README, generated from
  `examples/oracles.tape` / `examples/oracles-diagram.sh` via `pnpm oracles:record`.
- Agent skill docs under `skills/unslop/`.

### Fixed

- `unslop check` and `check --at` no longer report a false clean result when ast-grep
  fails to spawn, exits non-zero, or emits malformed output; scanner errors surface with
  stderr detail.
- Corpus loading now reads learnable files from the pinned `HEAD` tree in batched git
  calls, ignoring uncommitted working-tree changes, and only includes parseable files.
- `parseDiff` now handles CRLF diffs, git-quoted non-ASCII paths, and `+++` lines that
  are added content inside a hunk.
- Removed hunks longer than 80 lines are diagnosed instead of silently dropped.
- Pattern masking only abstracts call-free value/structural nodes, preventing
  over-broad patterns.
- HTML fixtures are saved with the same `.html` extension used during verification.
- `verifyEmittedRule` recognizes scanner failures instead of reporting a fixture
  mismatch.

### Changed

- CI and release workflows use GitHub Actions.
- Expanded coverage to 29 tests, including scanner failures, corpus truncation, git
  batching, multi-rule isolation, quoted/CRLF diffs, and HTML fixtures.

## [0.2.1] - 2026-12-14

### Changed

- Re-recorded `examples/relational.gif` as a 4:5 portrait with 30 px type and condensed
  annotations, so it stays legible at X's ~600 px render width. Adds
  `examples/relational-fmt.sh`, a matching `examples/relational-x.mp4`, and the
  `pnpm demo:relational:x` script.

## [0.2.0] - 2026-12-14

### Added

- Relational rule synthesis for callback-taking hooks and calls. When every flat
  pattern is rejected, `unslop` searches a fixed ladder of `ast-grep` rule trees:
  coupled dependency binding (`all` + shared `$DEP`), containment (`has`), nested-callback
  scoping (`not: inside`), and a literal-witness fallback. Verification still uses the
  same four oracles and emits portable YAML.
- Oracle 4 now inserts a benign sibling into the identifier-renamed bad fixture, so a
  flat pattern that only matches when the anti-pattern is the sole statement is rejected.
- A 14-second relational demo (`examples/relational.gif`), generated from
  `examples/relational.tape` and `pnpm demo:relational`.

### Fixed

- `unslop check --at <ref>` now exits `1` when it finds violations, matching the contract
  of `unslop check`. Previously the preview path always exited `0`.

### Changed

- README leads with the four-oracle diagram and consolidates commands, flags, oracles,
  and artifacts into a `## Features` section.
- Limits now describe what relational synthesis does and does not model, instead of
  deferring all relational rules to v2.

## [0.1.0] - 2026-12-14

First release.

### Added

- `unslop learn [ref]` — parse a fix commit, isolate the removed anti-pattern, synthesise an
  ast-grep rule, and save it only after verification.
- Deterministic pattern synthesis via an abstraction ladder: payload subtrees become
  metavariables, while call structure and callee chains stay literal.
- Four verification oracles: the rule must match the bug, ignore the fix, stay quiet on the
  working-tree corpus, and load correctly in the real `ast-grep` CLI.
- Agent-first error messages: banned shape, rationale from `--why` or the commit body, and
  the exact replacement taken from the fix diff.
- `unslop check` (with `--at <ref>`), `unslop list`, and `unslop explain` with
  `--verbose` rejected-candidate traces.
- Plain ast-grep YAML output (`sgconfig.yml` + `rules/`) usable without `unslop` installed.
- Demo repository generated from two fix patches, including a decoy debounce that rejects
  over-broad patterns.
- 10 `node:test` cases, README, DESIGN, CI guide, and contributor notes.

### Known limits

- Syntactic shapes only; relational rules (`all` / `has` / `inside`) are not synthesised.
- The negative corpus is the current tree, so precision is against reality, not
  hypothetical code.
- No `fix:` auto-rewrite is emitted; the replacement is carried in the message.

[0.3.1]: https://github.com/saaadfarhan/unslop/releases/tag/v0.3.1
[0.3.0]: https://github.com/saaadfarhan/unslop/releases/tag/v0.3.0
[0.2.1]: https://github.com/saaadfarhan/unslop/releases/tag/v0.2.1
[0.2.0]: https://github.com/saaadfarhan/unslop/releases/tag/v0.2.0
[0.1.0]: https://github.com/saaadfarhan/unslop/releases/tag/v0.1.0
