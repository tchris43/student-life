#!/bin/bash
# Summit — live Anthropic verification (Test K).
# Verifies that a ~600k-char conversation is actually processed by Anthropic
# without hitting the real token window. If this fails, the server's char cap
# needs to be lowered (chars/4 underestimates tokens for this content shape).
#
# WARNING: hits the real Anthropic API. Costs ~$0.10–$0.50 per run.
# NOT in the deploy gate. Run manually when SERVER_CAP_CHARS changes, or
# when pilot sessions start showing token-limit errors we can't explain.

set -u

if [ "${ALLOW_LIVE_TESTS:-}" != "1" ]; then
  echo "SKIP: Live tests require ALLOW_LIVE_TESTS=1"
  echo "  This test hits the real Anthropic API and costs real money."
  echo "  Run: ALLOW_LIVE_TESTS=1 bash tests/live_verify.sh"
  exit 0
fi

SERVER="${SERVER:-http://localhost:3000}"

if ! curl -s -f "$SERVER/" > /dev/null 2>&1; then
  echo "ERROR: server not reachable at $SERVER"
  echo "  Start the server WITHOUT mock mode:  npm start"
  echo "  (unset TEST_MOCK_ANTHROPIC if it is set)"
  exit 2
fi

# Target ~460k chars of messages — leaves headroom for the server's system
# prompt (~22k chars) so the combined total stays under the 500k server cap
# and the request actually reaches Anthropic instead of bouncing off our cap.
echo "Building ~460k-char plain-English conversation..."
# AUDIT: Large payload won't fit in the curl command-line on Windows — route
# it through a temp file via --data @file, same pattern as regression.sh Test B.
PAYLOAD_FILE=$(mktemp)
node -e "
  // Plain English ~= chars/4 for tokens. Realistic Summit content shape.
  const sentence = 'The learner worked through the material and asked follow-up questions about the concept. ';
  const chunk = sentence.repeat(75);
  const messages = [];
  let totalChars = 0;
  let i = 0;
  while (totalChars < 460000) {
    const role = i % 2 === 0 ? 'user' : 'assistant';
    messages.push({role, content: chunk});
    totalChars += chunk.length;
    i++;
  }
  if (messages[messages.length - 1].role !== 'user') {
    messages.push({role: 'user', content: 'Please continue.'});
  }
  process.stdout.write(JSON.stringify({messages, sessionId: 'test-live'}));
" > "$PAYLOAD_FILE"

echo "Sending to Anthropic via /api/chat (may take 10-30 seconds)..."
RESPONSE=$(curl -s -X POST "$SERVER/api/chat" \
  -H "Content-Type: application/json" \
  --data "@$PAYLOAD_FILE")
rm -f "$PAYLOAD_FILE"

if echo "$RESPONSE" | grep -q '"type":"done"'; then
  echo ""
  echo "PASS: ~460k-char conversation (near the 500k cap) processed successfully."
  echo "  Formula holds: server char cap is safely below Anthropic's token window."
  exit 0
elif echo "$RESPONSE" | grep -q "cap)"; then
  # AUDIT: The "cap)" substring is unique to OUR server's rejection message
  # ("... > 500000 cap). Please start..."). Anthropic's token errors don't
  # use this phrasing, so this disambiguates our-cap vs Anthropic-cap.
  echo ""
  echo "INCONCLUSIVE: Our server cap rejected the payload before it reached Anthropic."
  echo "  This means the test built a payload bigger than the server accepts."
  echo "  Adjust the target char count down in this script, or raise SERVER_CAP_CHARS."
  echo "  Response: $(echo "$RESPONSE" | head -c 400)"
  exit 2
elif echo "$RESPONSE" | grep -qEi "(token|context|prompt is too long)"; then
  echo ""
  echo "FAIL: Anthropic rejected the conversation for size."
  echo "  SERVER_CAP_CHARS is TOO HIGH for this content shape."
  echo "  Recommend lowering SERVER_CAP_CHARS in server.js (try 400k, then 300k)."
  echo "  Response: $(echo "$RESPONSE" | head -c 400)"
  exit 1
else
  echo ""
  echo "FAIL: unexpected response."
  echo "  Response: $(echo "$RESPONSE" | head -c 400)"
  exit 1
fi
