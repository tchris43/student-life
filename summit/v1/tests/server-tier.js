#!/usr/bin/env node
// Server-tier regression tests — Node port of the previous regression.sh.
// Removed the bash dependency so the gate runs identically on Linux, macOS,
// and Windows without WSL/Git-Bash being healthy.
//
// Owned by run-gate.js (which spawns the mock server first).
// Exit code = number of failing tests. Zero = clean pass.

'use strict';

const SERVER = process.env.SERVER || 'http://localhost:3000';

// ANSI colors — same convention as the bash version.
const GREEN = '\x1b[0;32m';
const RED = '\x1b[0;31m';
const NC = '\x1b[0m';

let passed = 0;
let failed = 0;

function pass(name) {
  console.log(`  ${GREEN}PASS${NC}: ${name}`);
  passed++;
}

function fail(name, detail) {
  console.log(`  ${RED}FAIL${NC}: ${name}`);
  if (detail) console.log(`    ${detail}`);
  failed++;
}

async function postChat(payload) {
  const res = await fetch(`${SERVER}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  // SSE response is text/event-stream; we just read it as text and grep.
  return await res.text();
}

async function main() {
  // Pre-check: server reachable.
  // AUDIT: Any HTTP response (even 4xx) means the server is up. We're not
  // checking content here — only reachability.
  try {
    await fetch(SERVER + '/');
  } catch (err) {
    console.error(`ERROR: server not reachable at ${SERVER}`);
    console.error('  ' + err.message);
    process.exit(2);
  }

  console.log(`Running server regression tests against ${SERVER}\n`);

  // =========================================================
  // Test A — Scott's bug regression: 101 short messages succeed.
  // Before fix: server rejected at messages.length > 100.
  // After fix: server uses a char cap; this payload is well under it.
  // =========================================================
  console.log("Test A — 101 short messages (Scott's bug regression)");
  const arrA = [];
  for (let i = 0; i < 101; i++) {
    arrA.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: 'x' });
  }
  const respA = await postChat({ messages: arrA, sessionId: 'test-a' });

  if (respA.includes('Conversation too long')) {
    fail('A: 101 short messages succeed', 'server still enforces the message-count cap');
  } else if (respA.includes('"type":"done"')) {
    pass('A: 101 short messages succeed');
  } else {
    fail('A: 101 short messages succeed', `unexpected response: ${respA.slice(0, 200)}`);
  }

  // =========================================================
  // Test H — Control: normal 3-message conversation succeeds.
  // Smoke test — if this fails, mock mode or SSE is broken; look there first.
  // =========================================================
  console.log('\nTest H — control: normal conversation');
  const respH = await postChat({
    messages: [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
      { role: 'user', content: 'how are you' },
    ],
    sessionId: 'test-h',
  });

  if (respH.includes('"type":"done"')) {
    pass('H: normal conversation succeeds');
  } else {
    fail('H: normal conversation succeeds', `unexpected: ${respH.slice(0, 200)}`);
  }

  // =========================================================
  // Test B — Char cap still rejects genuinely-too-long payloads.
  // 800k chars > 500k server cap, regardless of token density.
  // =========================================================
  console.log('\nTest B — char cap rejects oversized conversation');
  // AUDIT: In bash this had to go through a temp file (Windows command-line
  // length limit). Node's fetch sends the body in-process, so the 800k string
  // is fine inline.
  const big = 'x'.repeat(800000);
  const respB = await postChat({
    messages: [{ role: 'user', content: big }],
    sessionId: 'test-b',
  });

  if (/too long|cap exceeded/.test(respB)) {
    pass('B: oversize conversation rejected');
  } else {
    fail('B: oversize conversation rejected', `expected rejection, got: ${respB.slice(0, 200)}`);
  }

  // =========================================================
  // Summary
  // =========================================================
  console.log('\n========================================');
  console.log(`  Passed: ${passed}    Failed: ${failed}`);
  console.log('========================================');

  // AUDIT: setting process.exitCode (instead of process.exit) lets the event
  // loop drain naturally before Node terminates. process.exit() on Node 24 +
  // Windows races with undici's keep-alive socket cleanup and hits a libuv
  // assertion (UV_HANDLE_CLOSING in src/win/async.c) — tests pass but the
  // subprocess exits non-zero, which then poisons the deploy gate. Letting
  // the loop drain costs ~the keep-alive idle timeout in wall time but
  // produces a clean exit code. See DEBUGGING.md > Deploy Gate.
  process.exitCode = failed;
}

main().catch((err) => {
  console.error('Server tier crashed:', err);
  process.exitCode = 2;
});
