#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

PACK_DIR="$TMP/pack"
PREFIX="$TMP/prefix"
REPO="$TMP/demo"
mkdir -p "$PACK_DIR" "$PREFIX" "$REPO"

pnpm --dir "$ROOT" pack --pack-destination "$PACK_DIR"
TARBALL="$(find "$PACK_DIR" -maxdepth 1 -name 'unslop-*.tgz' -print -quit)"
printf '{"private":true}\n' > "$PREFIX/package.json"
export PNPM_HOME="$PREFIX"
export PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
pnpm add -g --allow-build=@ast-grep/cli "$TARBALL"
BIN="$(command -v unslop)"

echo '── installed CLI help ──'
"$BIN" --help

cp -R "$ROOT/examples/demo-repo/." "$REPO/"
rm -rf "$REPO/.git" "$REPO/.unslop"
git -C "$REPO" init -q -b main
git -C "$REPO" apply -R "$ROOT/examples/patches/0002-remove-settimeout.patch"
git -C "$REPO" add -A
git -C "$REPO" -c user.name='unslop smoke' -c user.email='smoke@unslop.local' commit -q -m 'fixture: initial demo repo'
git -C "$REPO" apply "$ROOT/examples/patches/0002-remove-settimeout.patch"
git -C "$REPO" add -A
git -C "$REPO" -c user.name='unslop smoke' -c user.email='smoke@unslop.local' commit -q -m 'fix: remove setTimeout race when focusing the modal' -m 'A zero-delay timer runs after React commits, so focus can be stolen back.'

echo '── learn from installed tarball ──'
"$BIN" learn HEAD --repo "$REPO"
test -f "$REPO/.unslop/sgconfig.yml"
echo "smoke passed: $TARBALL installed and learned a rule in $REPO"
