# Changelog

All notable changes to this project are documented here. This project follows
[Semantic Versioning](https://semver.org/) and releases are published from `v*` tags.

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

[0.2.1]: https://github.com/saaadfarhan/unslop/releases/tag/v0.2.1
[0.2.0]: https://github.com/saaadfarhan/unslop/releases/tag/v0.2.0
[0.1.0]: https://github.com/saaadfarhan/unslop/releases/tag/v0.1.0
