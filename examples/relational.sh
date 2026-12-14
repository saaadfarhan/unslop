#!/usr/bin/env bash
# The v0.2 relational story: a flat pattern loses to HEAD, the scoped rule wins,
# the legitimate async effect becomes a good fixture, and the parent still trips.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=.unslop-relational-demo

bash examples/setup-relational-demo.sh
rm -rf "$REPO/.unslop"

echo
echo "── 1. Explain the relational synthesis ───────────────────────────────"
./unslop explain HEAD --verbose --repo "$REPO" | head -n 18

echo
echo "── 2. Learn and save the rule ────────────────────────────────────────"
./unslop learn HEAD --repo "$REPO"

echo
echo "── 3. The emitted rule and the counterexample fixture ────────────────"
sed -n '/^rule:/,$p' "$REPO"/.unslop/rules/no-use-effect-set-count.yml
echo
cat "$REPO"/.unslop/fixtures/no-use-effect-set-count/good-2.tsx

echo
echo "── 4. HEAD is clean, the buggy parent exits 1 ────────────────────────"
set +e
./unslop check --at HEAD^ --repo "$REPO"
AT_STATUS=$?
./unslop check --repo "$REPO"
CLEAN_STATUS=$?
set -e
echo "parent exit=$AT_STATUS   head exit=$CLEAN_STATUS"
if [ "$AT_STATUS" -eq 0 ] || [ "$CLEAN_STATUS" -ne 0 ]; then
  echo "FAIL: expected parent=1 and head=0"
  exit 1
fi
