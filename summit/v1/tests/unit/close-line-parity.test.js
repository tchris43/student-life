// Contract test: the "session closed" transcript line must be IDENTICAL in the
// server and the client.
//
// WHY THIS EXISTS. On the transfer-answer turn, the learner's answer gets two
// records of the same exchange:
//   - server.js  → db.recordChatExchange({ agent:'agent4', assistantContent: ... })
//                  This is what Agent 3 reads AFTER a reload (resume rebuilds
//                  conversationHistory from the DB).
//   - index.html → conversationHistory.push({ role:'assistant', content: ... })
//                  This is what Agent 3 reads BEFORE a reload (the live turn
//                  sends the in-memory array, not the DB).
//
// If they drift, A3 sees different conversation history depending on whether the
// learner happened to refresh — a silent, confusing, near-unreproducible bug.
//
// The bug this whole path exists to prevent (2026-08-17, session 6d64d77f): the
// client popped the learner's answer out of history entirely on this turn, so A3
// told a learner who HAD answered "I don't see your answer in our conversation."
//
// Counter-example: change the wording in either file without changing the other
// and this test fails. That is the entire point — it is a drift alarm, not a
// behavioral assertion.
//
// Run: node --test tests/unit/close-line-parity.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf-8');
const clientSrc = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf-8');

// Pull the single-quoted string literal following each marker.
function extractLiteral(src, marker) {
  const at = src.indexOf(marker);
  if (at === -1) return null;
  const lineEnd = src.indexOf('\n', at);
  const line = src.slice(at, lineEnd === -1 ? undefined : lineEnd);
  const m = line.match(/'((?:[^'\\]|\\.)*)'/);
  return m ? m[1] : null;
}

test('the close line is present in BOTH the server and the client', () => {
  const server = extractLiteral(serverSrc, 'assistantContent:');
  const client = extractLiteral(clientSrc, "content: 'Session closed");
  assert.ok(server, 'server.js: no assistantContent string literal found — did the awaiting_close persist move or get deleted?');
  assert.ok(client, 'index.html: no close-line push found — did the capstone-answer branch get removed?');
});

test('the close line is byte-identical across server and client', () => {
  const server = extractLiteral(serverSrc, 'assistantContent:');
  const client = extractLiteral(clientSrc, "content: 'Session closed");
  assert.equal(
    client,
    server,
    'The client-pushed close line drifted from the server-persisted one. A3 would '
    + 'see different history before vs after a reload. Update BOTH or neither.',
  );
});

test('the close line is prose, not a score payload', () => {
  const server = extractLiteral(serverSrc, 'assistantContent:');
  // This row is replayed as CONVERSATION CONTEXT on later turns. Pasting scoring
  // JSON in as if the tutor had said it would corrupt that context — the score
  // has its own home (the `scores` row + the SSE `score` event).
  assert.ok(!server.includes('{'), 'close line must not contain a JSON payload');
  assert.ok(server.length < 200, 'close line should stay a short human sentence');
});

test('the capstone branch is guarded by BOTH the score flag and the close-answer flag', () => {
  // Counter-example: dropping `wasCloseAnswerTurn` makes this fail — and would let
  // the end_loop incomplete_session path (which also emits `score`, on a session
  // that never had a transfer problem) push a false "your transfer answer was
  // scored" line with no matching DB row.
  assert.match(
    clientSrc,
    /else if \(scoredThisStream && wasCloseAnswerTurn\)/,
    'the capstone-answer branch must require both flags',
  );
});

test('the close-answer flag is captured BEFORE the mode is disarmed', () => {
  // exitCloseAnswerMode() clears awaitingCloseAnswer at send time, long before the
  // stream finishes. Reading it at the `done` handler would always see false.
  const capture = clientSrc.indexOf('const wasCloseAnswerTurn = awaitingCloseAnswer');
  const disarm = clientSrc.indexOf('if (awaitingCloseAnswer) exitCloseAnswerMode()');
  assert.ok(capture !== -1 && disarm !== -1, 'both the capture and the disarm must exist');
  assert.ok(
    capture < disarm,
    'wasCloseAnswerTurn must be captured before exitCloseAnswerMode() clears the flag',
  );
});
