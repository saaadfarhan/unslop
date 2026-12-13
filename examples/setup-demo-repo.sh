#!/usr/bin/env bash
# Rebuild the demo repository at .unslop-demo from the fixed template in
# examples/demo-repo/ plus the reverse of the two fix patches.
#
# The template is always in the *fixed* state. To reconstruct history we apply
# the patches backwards (fixed -> bad), commit that as the initial state, then
# replay them forwards. If the template and the patches ever drift apart this
# script fails loudly instead of producing a bogus history.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/examples/demo-repo"
DST="$ROOT/.unslop-demo"
PATCHES="$ROOT/examples/patches"

commit() {
  git -C "$DST" add -A
  git -C "$DST" -c user.name='unslop demo' -c user.email='demo@unslop.local' commit -q -F -
}

rm -rf "$DST"
mkdir -p "$DST"
cp -R "$SRC/." "$DST/"
rm -rf "$DST/.git" "$DST/.unslop"

git -C "$DST" init -q -b main
git -C "$DST" apply -R "$PATCHES/0002-remove-settimeout.patch"
git -C "$DST" apply -R "$PATCHES/0001-json-clone.patch"

commit <<'MSG'
feat: add settings modal and draft helpers
MSG

git -C "$DST" apply "$PATCHES/0001-json-clone.patch"
commit <<'MSG'
fix: avoid JSON round-trip when cloning drafts

JSON.parse(JSON.stringify(x)) silently drops Dates, Maps and undefined
fields, and is much slower than structuredClone.
MSG

git -C "$DST" apply "$PATCHES/0002-remove-settimeout.patch"
commit <<'MSG'
fix: remove setTimeout race when focusing the modal

A zero-delay timer runs in a later macrotask, after React's commit phase,
so focus could be stolen back by an unrelated re-render.
MSG

echo "demo repo ready at ${DST#"$ROOT"/} ($(git -C "$DST" rev-list --count HEAD) commits)"
