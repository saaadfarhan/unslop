#!/usr/bin/env bash
# Condense unslop output for the 4:5 demo recording. The GIF is displayed at
# ~600 px wide on X, so a 15 px terminal is unreadable; the fix is 30 px type,
# which leaves ~60 columns. This formatter drops the analysis header and the
# diff summary and shortens the long annotations, keeping every claim in the
# output intact. It never invents a line: `pnpm demo:relational` runs the same
# commands without it.
#
# Usage: unslop explain HEAD --verbose | relational-fmt.sh ladder
#        unslop learn HEAD                      | relational-fmt.sh learn
#        unslop check --at HEAD^                | relational-fmt.sh check
set -euo pipefail

mode=${1:-ladder}

case "$mode" in
  ladder)
    sed -n '/^· Loading/,$p' \
      | sed -n '1,/^PASS/p' \
      | sed '$d' \
      | sed -E \
          -e 's/(✗[^→]*)→  matches existing code at HEAD \(src[^)]*\)/\1→ HEAD/' \
          -e 's/(✗[^→]*)→  does not match the original bug/\1→ no match/' \
          -e 's/  flat ladder rejected \(cannot generalise:[^)]*\); trying relational candidates/  flat ladder rejected (overfit) → relational/'
    ;;
  learn)
    grep -E '^(PASS|✅|   fixtures:|   commit:)' \
      | sed -E \
          -e 's/^PASS 2 bad fixture\(s\) fire, 2 good fixture\(s\) quiet, 1 hit\(s\) at [0-9a-f]+\^, 0 hits at HEAD$/PASS 2 bad fire, 2 good quiet, 1 at parent, 0 at HEAD/' \
          -e 's/git show [0-9a-f]+/git show <sha>/'
    ;;
  check)
    sed -E 's/^  Banned: .*/  Banned: top-level setState inside useEffect/'
    ;;
  *)
    echo "unknown mode: $mode (use ladder, learn, or check)" >&2
    exit 2
    ;;
esac
