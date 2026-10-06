// @covers P7 (seeded from risk_register.md — claim not yet confirmed by a human)
// CONTRACT TEST — the learner disclosure notice reaches the learner (2026-08-24).
//
// THE BUG THIS PINS. A student took a probe, their professor saw they had completed
// it, and the student was never told that would happen — the FERPA-adjacent item on
// the fall-pilot list. Every piece existed except the last one: DISCLOSURE_NOTICES
// held per-mode copy, POST /api/probe/v2/start returned `disclosure: {mode, notice}`,
// and public/probe.html read `.mode` and threw `.notice` away. The only consent
// surface on screen was the opt-in share ask, which returns early for 'completion'
// and 'none'. So the notice reached a learner in NO mode, including the one mode
// ('completion') that is the FLOOR — shared no matter what the learner later picks.
//
// THE SURFACE: the mode -> notice mapping, on BOTH doors into a probe.
//   * MINT — /start's `disclosure`, read by public/probe.html begin().
//   * RESUME — /result's `disclosureNotice`, read by adoptShareState(). A resumed
//     session never sees /start's disclosure, so without this half the re-opened
//     tab is exactly as silent as the bug was.
//
// THE SILENT-EXPENSIVE HALF is the resume case where the professor changed the
// material's report mode AFTER the session was minted. The notice must follow the
// SESSION's locked disclosed_mode, never the material's current report_mode —
// otherwise a learner re-opening the link is told a different story than the one
// their session actually discloses, in whichever direction the professor moved it.
// probe-start-resume-contract.test.js pins that invariant for the id and the mode;
// this pins it for the SENTENCE, which is the part a human actually reads.
//
// COUNTER-EXAMPLE (all three actually run, 2026-08-24 — see the commit message):
//   - Drop `disclosureNotice` from the `share` object in handleProbeV2Result
//     (lib/probe-v2.js) -> 8 red / 6 green: every resume/result case, none of the
//     mint cases. That is the resume half isolated from the /start half.
//   - Swap `DISCLOSURE_NOTICES[result.shareMode]` there for a hardcoded
//     `DISCLOSURE_NOTICES.completion` -> 6 red / 8 green: every resume case whose
//     mode is not completion, including the LOWERED-after-mint one. The 6 /start
//     mint cases stay green, which is what shows the resume door is being read
//     rather than the route. That is the privacy invariant isolated from the wiring.
//   - Reword DISCLOSURE_NOTICES.completion ("won't" -> "will not") -> 1 red / 13
//     green, the literal-wording test alone. A privacy sentence must not change
//     without someone ruling on it.
//
// Run: node --test tests/unit/probe-disclosure-notice.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const { DISCLOSURE_NOTICES, DISCLOSURE_NOTICE, handleProbeV2Result } = require('../../lib/probe-v2.js');

const db = require('../../db.js');
const { app } = require('../../server.js');

// HERMETIC GUARD — same reasoning as probe-start-resume-contract.test.js: clearing
// the credentials makes db.js's lazy getClient() return null, so any db call nobody
// stubbed takes its no-database branch instead of reaching the live project.
const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const KEYS = ['isEnabled', 'getProbeStartAgreements', 'getProbePayload', 'mintProbeV2Session', 'getOwnProbeSessionForMaterial'];
const ORIGINAL = {};
for (const k of KEYS) ORIGINAL[k] = db[k];
function restoreDb() { Object.assign(db, ORIGINAL); }

let server;
let baseUrl;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); });
});
test.after(() => {
  restoreDb();
  if (REAL_DB_ENV.url) process.env.SUPABASE_URL = REAL_DB_ENV.url;
  if (REAL_DB_ENV.key) process.env.SUPABASE_SERVICE_KEY = REAL_DB_ENV.key;
  return new Promise((r) => server.close(r));
});

function start(materialId, userId = 'u1') {
  return fetch(`${baseUrl}/api/probe/v2/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ materialId }),
  });
}

const ACTIVE_PHASES = ['probe_v2_active', 'probe_v2_scoring'];
function installFakeSessions({ reportMode = 'none' } = {}) {
  const rows = [];
  const state = { rows, reportMode, status: 'published' };
  db.isEnabled = () => true;
  db.getProbePayload = async () => ({ payload: { seeds: [] }, status: state.status, reportMode: state.reportMode });
  db.getProbeStartAgreements = async () => ({ terms: true, consent: true }); // ruling #94 gate: on file (pinned in probe-starts-without-consent.test.js)
  db.mintProbeV2Session = async ({ sessionId, userId, materialId, disclosedMode }) => {
    rows.push({ sessionId, userId, materialId, disclosedMode, phase: 'probe_v2_active' });
  };
  // Mirrors db.getOwnProbeSessionForMaterial: the NEWEST row decides (ruling #86) —
  // unfinished or report comes back, incomplete reads as nothing.
  db.getOwnProbeSessionForMaterial = async (userId, materialId) => {
    const newest = rows.filter((r) => r.userId === userId && r.materialId === materialId).pop();
    const hit = newest && (ACTIVE_PHASES.includes(newest.phase) || newest.phase === 'probe_v2_report') ? newest : null;
    return hit ? { sessionId: hit.sessionId, phase: hit.phase, disclosedMode: hit.disclosedMode || 'none' } : null;
  };
  return state;
}

function makeRes() {
  const res = {
    _status: null,
    _json: null,
    status(c) { res._status = c; return res; },
    json(b) { res._json = b; return res; },
  };
  return res;
}

// /result stands in for the RESUME door. `shareMode` is the session's stored
// disclosed_mode (db.js getProbeResult) — read off the SESSION row, which is exactly
// why the material's current report_mode cannot reach it.
async function result({ shareMode, phase = 'probe_v2_active' }) {
  const res = makeRes();
  await handleProbeV2Result(
    { user_id: 'u1', params: { sessionId: 's1' } },
    res,
    {
      isValidSessionId: () => true,
      getProbeResult: async () => ({ userId: 'u1', phase, studentReport: { s: 1 }, shareMode }),
    },
  );
  return res._json;
}

// ── THE MAPPING, ALL FOUR MODES ─────────────────────────────────────────────
// The table IS the contract. The bug was that no mode produced a sentence on
// screen, so "this mode has one" is worth asserting mode by mode rather than in
// aggregate — an aggregate assertion passes while one mode is silently null.
const MODES = ['none', 'completion', 'aggregate_gaps', 'named_gaps'];

test('every mode above none has a notice, and none has exactly none', () => {
  assert.deepEqual(
    Object.keys(DISCLOSURE_NOTICES).sort(), [...MODES].sort(),
    'the table must cover exactly the four report modes — an unlisted mode is an unheard learner',
  );
  assert.equal(DISCLOSURE_NOTICES.none, null,
    'a probe that shares nothing must say nothing — a notice here would be a lie');
  for (const mode of MODES.filter((m) => m !== 'none')) {
    const n = DISCLOSURE_NOTICES[mode];
    assert.equal(typeof n, 'string', `${mode} must have a notice`);
    assert.ok(n.trim().length > 20, `${mode}'s notice must be a real sentence, not a stub`);
  }
});

// The wording is Taylor's ruling (REPLACED 2026-09-01, AUTO-REPORT), pinned
// literally because a privacy sentence that drifts silently is the same class of
// failure as one that never renders.
//
// WHAT THE NEW COPY HAD TO DROP, and why each removal is correct rather than a
// shortening: the sharing ladder, the anonymous route, and "unless you choose to
// share them afterward" all described controls that no longer exist. Leaving any of
// them would make this sentence the lie -- it would offer a learner a choice the
// product will not honour. The alternate assignment came off on Taylor's ruling
// (2026-09-01); it lives in privacy policy §7.4 and pilot understanding §2.3,
// neither of which claims this screen names it.
//
// WHAT IT MUST STILL SAY: the NAME and the GAPS reach the professor on completion
// (privacy policy §7.1 promises this screen says so before the first question), and
// that it is not a grade (BYU CES SOC question 8).
test('the notice is the ruled wording, character for character', () => {
  assert.equal(
    DISCLOSURE_NOTICE,
    "Before you start: your professor will see the name you give below and the gaps this probe finds. This is not a grade."
  );
  for (const m of ['completion', 'aggregate_gaps', 'named_gaps']) {
    assert.equal(DISCLOSURE_NOTICES[m], DISCLOSURE_NOTICE,
      m + ' must not grow its own copy — one string is the contract');
  }
});

// THE LADDER IS GONE, asserted on the copy itself. These are the words that can only
// appear if someone reintroduces a choice the consent model no longer has, and the
// screen is where that regression would be visible to a learner first.
test('the notice offers no sharing choice and no anonymous route', () => {
  const n = DISCLOSURE_NOTICE.toLowerCase();
  for (const banned of ['anonymous', 'choose to share', 'sharing level', 'you can change']) {
    assert.ok(!n.includes(banned),
      `the disclosure must not contain "${banned}" — auto-report removed that choice`);
  }
});

// ── DOOR 1: MINT (/start) ───────────────────────────────────────────────────
for (const mode of MODES) {
  test(`mint under ${mode}: /start hands back the notice for that mode`, async (t) => {
    t.after(restoreDb);
    installFakeSessions({ reportMode: mode });

    const j = await (await start('m1')).json();
    assert.equal(j.resumed, false);
    if (mode === 'none') {
      assert.equal(j.disclosure, undefined, 'nothing is shared → no notice, and no empty banner');
      return;
    }
    assert.equal(j.disclosure.mode, mode);
    assert.equal(j.disclosure.notice, DISCLOSURE_NOTICES[mode],
      'the notice must be the copy for THIS mode — a mismatched sentence tells the learner the wrong story');
  });
}

// ── DOOR 2: RESUME (/result) ────────────────────────────────────────────────
for (const mode of MODES) {
  test(`resume under ${mode}: /result carries the notice for the session's locked mode`, async () => {
    const j = await result({ shareMode: mode });
    assert.equal(j.shareMode, mode);
    assert.equal(j.disclosureNotice, DISCLOSURE_NOTICES[mode] || null,
      'a resumed learner never sees /start — this response is their only way to be told');
  });
}

// A session minted before disclosed_mode existed reads back null. It must not throw,
// and it must not invent a notice for a session that discloses nothing.
test('resume on a session with no stored mode: none, and no notice', async () => {
  const j = await result({ shareMode: null });
  assert.equal(j.shareMode, 'none');
  assert.equal(j.disclosureNotice, null);
});

// ── THE SILENT-EXPENSIVE ONE ────────────────────────────────────────────────
// The professor changes the material's report mode AFTER the learner's session was
// minted. Following the material is wrong in BOTH directions, for different reasons:
//   raised  — telling a running scan it now discloses named gaps retroactively
//             widens what the learner was already scanning under.
//   lowered — telling it it discloses nothing HIDES what that session, still locked
//             to named_gaps, will in fact hand the professor.
// The notice follows the SESSION. No frontend test can catch this on its own: the
// page only ever sees one of the two modes.
test('report mode RAISED after mint: the notice still describes the session, not the material', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions({ reportMode: 'completion' });

  const minted = await (await start('m1')).json();
  assert.equal(minted.disclosure.notice, DISCLOSURE_NOTICES.completion);
  assert.equal(state.rows[0].disclosedMode, 'completion', 'locked at mint');

  state.reportMode = 'named_gaps';                    // the professor turns it up

  // /start's resume branch...
  const resumed = await (await start('m1')).json();
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.sessionId, minted.sessionId);
  assert.equal(resumed.disclosure.mode, 'completion');
  assert.equal(resumed.disclosure.notice, DISCLOSURE_NOTICES.completion,
    'PRIVACY: a scan minted under completion must not start telling the learner it shares named gaps');

  // ...and /result, which is the door public/probe.html actually re-enters through.
  const read = await result({ shareMode: state.rows[0].disclosedMode });
  assert.equal(read.disclosureNotice, DISCLOSURE_NOTICES.completion);
  // The sentence can no longer TELL the two modes apart — since 2026-08-27 every
  // mode above 'none' carries the same string, so a notEqual against named_gaps
  // here would assert nothing. What still discriminates is the MODE, asserted above
  // and pinned on the server side by probe-start-resume-contract.test.js. Said out
  // loud rather than deleted quietly: this file lost a check, and that is fine
  // because the copy stopped depending on the thing the check was watching.
  assert.equal(read.shareMode, 'completion',
    'PRIVACY: the mode follows the SESSION, whatever the professor did to the material');
});

test('report mode LOWERED after mint: the learner is still told what their session shares', async (t) => {
  t.after(restoreDb);
  const state = installFakeSessions({ reportMode: 'named_gaps' });

  const minted = await (await start('m1')).json();
  assert.equal(minted.disclosure.notice, DISCLOSURE_NOTICES.named_gaps);

  state.reportMode = 'none';                          // the professor turns it off

  const resumed = await (await start('m1')).json();
  assert.equal(resumed.resumed, true);
  assert.ok(resumed.disclosure, 'the notice must survive — this session still discloses named gaps');
  assert.equal(resumed.disclosure.notice, DISCLOSURE_NOTICES.named_gaps);

  const read = await result({ shareMode: state.rows[0].disclosedMode });
  assert.equal(read.disclosureNotice, DISCLOSURE_NOTICES.named_gaps,
    'silence here would BE the original bug: the professor still receives the gaps');
});

// ── EVERY PHASE, NOT JUST THE ACTIVE ONE ────────────────────────────────────
// Same reasoning as the shareMode test beside it in probe-v2-result-handler.test.js.
// enterResumedSession asks /result BEFORE it knows which screen the learner is
// landing on, and the in_progress branch — the one that leads into the scan — is
// reached by falling through the others, so a response that carried the notice only
// on some phases would drop it depending on where the session happened to be.
//
// NOTE, so this is not read as more than it is: today only the CHAT screen renders
// the notice (#disclosureNotice lives inside .chat-col). This asserts the response
// is complete, NOT that a finished report shows it. Whether it is owed on the result
// screen too is an open question for Taylor, not something this pins.
test('the notice rides every phase of /result', async () => {
  for (const phase of ['probe_v2_report', 'probe_v2_incomplete', 'probe_v2_scoring', 'probe_v2_active']) {
    const j = await result({ shareMode: 'named_gaps', phase });
    assert.equal(j.disclosureNotice, DISCLOSURE_NOTICES.named_gaps, `${phase} must carry the notice`);
  }
});
