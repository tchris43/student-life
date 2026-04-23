#!/bin/bash
# Summit regression tests — server tier (A, H, B).
# Requires the server running with mock mode:
#   TEST_MOCK_ANTHROPIC=1 npm start
# Run:
#   bash tests/regression.sh
#
# Exit code = number of failing tests. Zero = deploy-gate clear.

set -u
SERVER="${SERVER:-http://localhost:3000}"
FAILED=0
PASSED=0

# ANSI colors so PASS/FAIL are visually distinct in most terminals.
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

pass() { echo -e "  ${GREEN}PASS${NC}: $1"; PASSED=$((PASSED+1)); }
fail() { echo -e "  ${RED}FAIL${NC}: $1"; [ -n "${2:-}" ] && echo "    $2"; FAILED=$((FAILED+1)); }

# Pre-check: server reachable + in mock mode
if ! curl -s -f "$SERVER/" > /dev/null 2>&1; then
  echo "ERROR: server not reachable at $SERVER"
  echo "  Run in another terminal: TEST_MOCK_ANTHROPIC=1 npm start"
  exit 2
fi
echo "Running server regression tests against $SERVER"
echo ""

# =========================================================
# Test A — Scott's bug regression: 101 short messages succeed.
# Today (before fix): server rejects at messages.length > 100 with
#   "Conversation too long. Please refresh and start a new session."
# After fix: server uses a char cap instead and accepts this payload.
# =========================================================
echo "Test A — 101 short messages (Scott's bug regression)"
PAYLOAD_A=$(node -e "
  const arr = [];
  for (let i = 0; i < 101; i++) {
    arr.push({role: i % 2 === 0 ? 'user' : 'assistant', content: 'x'});
  }
  process.stdout.write(JSON.stringify({messages: arr, sessionId: 'test-a'}));
")
RESPONSE_A=$(curl -s -X POST "$SERVER/api/chat" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD_A")

if echo "$RESPONSE_A" | grep -q "Conversation too long"; then
  fail "A: 101 short messages succeed" "server still enforces the message-count cap"
elif echo "$RESPONSE_A" | grep -q '"type":"done"'; then
  pass "A: 101 short messages succeed"
else
  fail "A: 101 short messages succeed" "unexpected response: $(echo "$RESPONSE_A" | head -c 200)"
fi

# =========================================================
# Test H — Control: normal 3-message conversation succeeds.
# Smoke test for the test infrastructure itself. If this fails,
# mock mode or SSE parsing is broken — look there before other tests.
# =========================================================
echo ""
echo "Test H — control: normal conversation"
PAYLOAD_H='{"messages":[{"role":"user","content":"hi"},{"role":"assistant","content":"hello"},{"role":"user","content":"how are you"}],"sessionId":"test-h"}'
RESPONSE_H=$(curl -s -X POST "$SERVER/api/chat" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD_H")

if echo "$RESPONSE_H" | grep -q '"type":"done"'; then
  pass "H: normal conversation succeeds"
else
  fail "H: normal conversation succeeds" "unexpected: $(echo "$RESPONSE_H" | head -c 200)"
fi

# =========================================================
# Test B — Char cap still rejects genuinely-too-long payloads.
# After the fix removes the 100-msg cap, we still need a ceiling —
# this test proves the new char-based cap actually rejects oversized
# conversations. Before the fix this will fail red (no char cap exists yet).
# =========================================================
echo ""
echo "Test B — char cap rejects oversized conversation"
# AUDIT: 800k-char payload is too long for the command line on Windows
# (curl hits "Argument list too long"). Route through a temp file instead.
PAYLOAD_B_FILE=$(mktemp)
node -e "
  const big = 'x'.repeat(800000); // > 600k server cap
  process.stdout.write(JSON.stringify({messages: [{role:'user', content: big}], sessionId:'test-b'}));
" > "$PAYLOAD_B_FILE"
RESPONSE_B=$(curl -s -X POST "$SERVER/api/chat" \
  -H "Content-Type: application/json" \
  --data "@$PAYLOAD_B_FILE")
rm -f "$PAYLOAD_B_FILE"

if echo "$RESPONSE_B" | grep -qE "(too long|cap exceeded)"; then
  pass "B: oversize conversation rejected"
else
  fail "B: oversize conversation rejected" "expected rejection, got: $(echo "$RESPONSE_B" | head -c 200)"
fi

# =========================================================
# Summary
# =========================================================
echo ""
echo "========================================"
echo "  Passed: $PASSED    Failed: $FAILED"
echo "========================================"

exit $FAILED
