#!/bin/bash
# Run both tiers of tests. Always runs BOTH regardless of which tier fails —
# a deploy gate needs the full picture. Final exit code is non-zero if either
# tier had any failures.

set -u
FAIL=0

echo "========================================"
echo "  SERVER TIER"
echo "========================================"
bash tests/regression.sh || FAIL=1

echo ""
echo "========================================"
echo "  CLIENT UNIT TIER"
echo "========================================"
node --test tests/unit/should-auto-continue.test.js || FAIL=1

echo ""
if [ "$FAIL" -eq 0 ]; then
  echo "ALL TIERS PASSED."
else
  echo "ONE OR MORE TIERS HAD FAILURES — see output above."
fi

exit $FAIL
