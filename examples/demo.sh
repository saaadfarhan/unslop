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
set +e
./unslop check --at HEAD^ --repo "$REPO"
AT_STATUS=$?
set -e
if [ "$AT_STATUS" -eq 0 ]; then
  echo "FAIL: the rule did not fire on the revision it was learned from"
  exit 1
fi

echo
echo "── 6. An agent reintroduces the bug ──────────────────────────────────"
cp examples/fixtures/dialog-bad.tsx "$REPO/src/Dialog.tsx"
set +e
./unslop check --repo "$REPO"
STATUS=$?
set -e
rm "$REPO/src/Dialog.tsx"

echo
if [ "$STATUS" -eq 0 ]; then
  echo "FAIL: the guardrail did not fire"
  exit 1
fi
echo "✔ guardrail caught it (exit $STATUS) — the agent gets the prescriptive fix in its context."
