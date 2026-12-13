#!/usr/bin/env bash
# End-to-end demo: two fix commits -> two lint rules -> a guardrail that catches
# the bug if it is ever reintroduced.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=.unslop-demo

bash examples/setup-demo-repo.sh
rm -rf "$REPO/.unslop"

echo
echo "── 1. Learn from the JSON round-trip fix ─────────────────────────────"
./unslop learn HEAD^ --repo "$REPO"

echo
echo "── 2. Learn from the setTimeout race fix ─────────────────────────────"
./unslop learn HEAD --repo "$REPO"

echo
echo "── 3. Rule inventory ─────────────────────────────────────────────────"
./unslop list --repo "$REPO"

echo
echo "── 4. The fixed tree is clean ────────────────────────────────────────"
./unslop check --repo "$REPO"

echo
echo "── 5. The same rule against the buggy revision it came from ──────────"
./unslop check --at HEAD^ --repo "$REPO"

echo
echo "── 6. An agent reintroduces the bug ──────────────────────────────────"
cat > "$REPO/src/Toast.tsx" <<'TSX'
export function Toast({ show }: { show: boolean }) {
  if (!show) return null
  setTimeout(() => document.title = 'toast', 0)
  return <div>saved</div>
}
TSX
set +e
./unslop check --repo "$REPO"
STATUS=$?
set -e
rm "$REPO/src/Toast.tsx"

echo
if [ "$STATUS" -eq 0 ]; then
  echo "FAIL: the guardrail did not fire"
  exit 1
fi
echo "✔ guardrail caught it (exit $STATUS) — the agent gets the prescriptive fix in its context."
