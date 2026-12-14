#!/usr/bin/env bash
# Rebuild the relational demo repository at .unslop-relational-demo.
#
# The template is in the fixed state. Apply the patch backwards to reconstruct
# the buggy parent, commit it, then replay the fix as HEAD.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/examples/relational-demo"
DST="$ROOT/.unslop-relational-demo"
PATCHES="$ROOT/examples/relational-patches"
PATCH="$PATCHES/0001-remove-state-mirroring.patch"

commit() {
  git -C "$DST" add -A
  git -C "$DST" -c user.name='unslop demo' -c user.email='demo@unslop.local' commit -q -F -
}

rm -rf "$DST"
mkdir -p "$DST"
cp -R "$SRC/." "$DST/"
rm -rf "$DST/.git" "$DST/.unslop"

git -C "$DST" init -q -b main
git -C "$DST" apply -R "$PATCH"

commit <<'MSG'
feat: add dashboard with a mirrored count
MSG

git -C "$DST" apply "$PATCH"
commit <<'MSG'
fix: render the count prop directly instead of mirroring it into state

A useEffect that copies props into state causes an extra render and a stale
value when the prop changes. Read the prop during render instead.
MSG

# Formatting helper for the portrait recording, kept out of the demo history.
install -m 755 "$ROOT/examples/relational-fmt.sh" "$DST/fmt"

echo "relational demo repo ready at ${DST#"$ROOT"/} ($(git -C "$DST" rev-list --count HEAD) commits)"
