// CONTRACT TEST — the learner's chosen name actually reaches the database (2026-08-27).
//
// THE BUG THIS PINS, and it is the reason this file exists rather than trusting the
// browser spec. The probe start screen now makes the learner choose how they appear
// to their professor, and `public/probe.html` sends `testerName` on every turn. None
// of that mattered: `buildProberDeps` in server.js hardcoded `testerName: null` in
// the probe-v2 persist call, so the name was thrown away one layer below the UI that
// collected it. `lib/probe-chat.js` DOES read `req.body.testerName` — but only on the
// legacy probe path; probe-v2 turns come through the deps builder.
//
// The result was a disclosure promising "your professor will see the name you give"
// on top of a payload that gave none — `tester_name` NULL on 92 of 99 live sessions,
// every roster row reading "Anonymous", and no way for a professor to award the
// completion credit the Reynolds pilot's §2.3 alternative-assignment term rests on.
// A browser test cannot see this: the request leaves the page correctly.
//
// THE OTHER HALF is sanitisation. This string is rendered in a professor's roster,
// so what reaches the column has to be a real name or nothing — never a blank that
// draws an empty cell, never an unbounded one, never a non-string.
//
// COUNTER-EXAMPLES (each injected, run, observed RED, then reverted — 2026-08-27):
//   - server.js: put `testerName: null` back in the persist deps -> 1 red / 4 green,
//     the named-turn test alone. The three cleaner tests survive (they test the
//     cleaner, not the wiring) and so does the anonymous one, which is honest rather
//     than a hole: `null` is the right answer for an anonymous learner whether the
//     wiring works or not, so only the NAMED case can detect a dropped name. That is
//     the original bug re-injected, and it is why the named assertion exists.
//   - server.js normalizeTesterName: drop the `.trim()` so whitespace survives ->
//     4 red / 1 green. Only the length-cap test survives.
//
// Run: node --test tests/unit/probe-tester-name.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const server = require('../../server.js');

// HERMETIC GUARD — same reasoning as probe-start-resume-contract.test.js.
const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const { normalizeTesterName } = server;

// buildProberDeps also builds the scoring deps, which read the draft-opt-in cookie —
// so the request stand-in needs `cookies`, not just a body. Minimal on purpose: this
// file is about one field, and a fuller fake would start asserting things it does not
// test.
const fakeReq = (body) => ({ user_id: 'u1', body, cookies: {}, headers: {} });

// ── THE CLEANER ─────────────────────────────────────────────────────────────
// Its output goes straight into a column a professor reads.
test('normalizeTesterName keeps a real name, unchanged apart from surrounding space', () => {
  assert.equal(normalizeTesterName('Alex Whitmore'), 'Alex Whitmore');
  assert.equal(normalizeTesterName('  Alex Whitmore  '), 'Alex Whitmore');
  // Names are not ASCII and are not two words. Nothing here may "clean" that away.
  assert.equal(normalizeTesterName('Nguyễn Thị Minh'), 'Nguyễn Thị Minh');
  assert.equal(normalizeTesterName("O'Brien-Vasquez"), "O'Brien-Vasquez");
});

test('whitespace and non-strings are anonymity, not a blank cell', () => {
  // '   ' would be stored, pass shapeProfReport's truthiness check, and render as an
  // empty row in the professor's table — which reads as a bug in his roster and sends
  // him looking for a student who is not missing.
  for (const junk of ['', '   ', '\n\t ', null, undefined, 42, {}, [], true]) {
    assert.equal(normalizeTesterName(junk), null, `${JSON.stringify(junk)} must become null`);
  }
});

test('an unbounded name is capped, not rejected', () => {
  // Rejecting would fail the turn over a display name; truncating keeps the scan
  // alive and keeps the professor's table readable. 60 mirrors the input's maxlength.
  const long = 'A'.repeat(500);
  assert.equal(normalizeTesterName(long).length, 60);
  assert.equal(normalizeTesterName(long), 'A'.repeat(60));
});

// ── THE WIRING ──────────────────────────────────────────────────────────────
// What the deps builder hands to persistProbeExchange is the whole defect surface:
// the UI was correct and the name still never landed.
test('a probe-v2 turn carries the learner name through to the persist call', async (t) => {
  t.after(() => {
    if (REAL_DB_ENV.url) process.env.SUPABASE_URL = REAL_DB_ENV.url;
    if (REAL_DB_ENV.key) process.env.SUPABASE_SERVICE_KEY = REAL_DB_ENV.key;
  });

  const seen = [];
  const probeChat = require('../../lib/probe-chat.js');
  const realPersist = probeChat.persistProbeExchange;
  const realProfile = db.getProfile;
  probeChat.persistProbeExchange = (_deps, args) => { seen.push(args); };
  db.getProfile = async () => ({ consentResearch: false });
  t.after(() => { probeChat.persistProbeExchange = realPersist; db.getProfile = realProfile; });

  const deps = server.buildProberDeps(fakeReq({ testerName: '  Alex Whitmore  ' }));
  await deps.persist({ sessionId: 's1', messages: [], fullResponse: 'x', systemPromptChars: 10 });

  assert.equal(seen.length, 1);
  assert.equal(seen[0].testerName, 'Alex Whitmore',
    'the name the learner chose must reach the column, trimmed — this is the line that was null');
});

test('and a learner who stayed anonymous sends nothing that could become a name', async (t) => {
  const seen = [];
  const probeChat = require('../../lib/probe-chat.js');
  const realPersist = probeChat.persistProbeExchange;
  const realProfile = db.getProfile;
  probeChat.persistProbeExchange = (_deps, args) => { seen.push(args); };
  db.getProfile = async () => ({ consentResearch: false });
  t.after(() => { probeChat.persistProbeExchange = realPersist; db.getProfile = realProfile; });

  for (const body of [{ testerName: null }, { testerName: '   ' }, {}]) {
    seen.length = 0;
    const deps = server.buildProberDeps(fakeReq(body));
    await deps.persist({ sessionId: 's1', messages: [], fullResponse: 'x', systemPromptChars: 10 });
    assert.equal(seen[0].testerName, null,
      `anonymity must travel as null, not as ${JSON.stringify(body.testerName)}`);
  }
});
