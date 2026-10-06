// CONTRACT TEST — the professor is out of the student's privacy decision (2026-08-27).
//
// WHAT CHANGED. A professor used to pick a "student score privacy" level on the
// create-probe form, which became probe_materials.report_mode and acted as a ceiling
// over every student's own choice. Two problems with that, one legal and one felt:
//
//   * A professor setting a sharing level on students' behalf is ONE OF THE FOUR
//     THINGS that would push the pilot into the institution's formal FERPA and
//     security review (notes/legal/08_Reynolds_Pilot_Understanding_draft.md §2).
//     The pilot's whole posture is "the student is the one disclosing their own
//     information." A professor-set level contradicts that sentence.
//   * The professor himself read it as wrong: "I can also choose the privacy, but
//     that is weird because I thought my students had to choose that."
//
// THE FIX IS A PIN, NOT A REFACTOR. Every professor-created material is created at
// the TOP of the ladder, so the material ceiling can never bind, and the student's
// own stored level is the only thing that decides what the professor sees. The
// column, and shapeProfReport's Math.min against it, are deliberately untouched —
// tier 3 may need them, and removing a privacy cap is not a cheap change.
//
// THE INVARIANT THIS FILE EXISTS FOR. Raising a material's ceiling must NEVER
// retroactively widen what an ALREADY-MINTED session exposes. disclosed_mode is
// write-once at probe start for exactly this reason: a student who began while the
// material disclosed less consented to less. The pin raises ceilings, so it is
// precisely the operation that invariant guards against.
//
// LIVE-DATA CHECK, 2026-08-27, before any change was made:
//   * All 25 professor-created materials (project_id IS NULL) were ALREADY
//     named_gaps. Not one professor had chosen a lower rung, so the pin changes no
//     existing row and no existing session.
//   * Every report_mode='none' material (7) has a project_id — they are LEARNER-OWN
//     project probes with no professor audience. Their mint stays 'none'; the pin is
//     scoped to POST /api/probe/v2/configure and does not reach them.
//   * Session locks: 63 named_gaps (share level null), 22 named_gaps (shared at
//     named_gaps), 14 'none'. ZERO sessions are locked at 'completion' or
//     'aggregate_gaps', so no session sits anywhere the pin could move it. The 14
//     locked at 'none' belong to the learner-project materials and stay invisible —
//     pinned by the first shapeProfReport test below.
//
// COUNTER-EXAMPLES (each injected, run, observed RED, then reverted — run log in the
// commit message):
//   1. server.js: restore `const { ..., reportMode, ... } = req.body || {}` so the
//      form's value is trusted again -> 2 red / 8 green, exactly the two /configure
//      tests. Every ladder test stays green: the pin isolated from the ladder.
//   2. lib/probe-v2.js: write PROF_MATERIAL_REPORT_MODE as the literal
//      'aggregate_gaps' instead of deriving the top of REPORT_MODE_ORDER -> 1 red /
//      9 green, the top-of-ladder test alone. Note the /configure tests DO NOT fail
//      here — they assert against the constant, so they follow it wherever it goes.
//      That is why the derived-top assertion has to exist separately: it is the only
//      thing standing between the pin and a silently-lowered ceiling.
//   3. lib/probe-v2.js shapeProfReport: delete the `disclosedMode === none` early
//      return -> 2 red / 8 green, both locked-at-none tests. THIS IS THE WRITE-ONCE
//      INVARIANT ITSELF, and it is the regression the pin would cause if that guard
//      were ever removed: 14 live sessions would appear in a professor's roster
//      having been told nothing would.
//
// Run: node --test tests/unit/probe-prof-picker-removed.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const probeV2 = require('../../lib/probe-v2.js');
const { REPORT_MODE_ORDER, PROF_MATERIAL_REPORT_MODE, DISCLOSURE_NOTICE, shapeProfReport } = probeV2;

const db = require('../../db.js');
const { app } = require('../../server.js');

// HERMETIC GUARD — same reasoning as probe-start-resume-contract.test.js: clearing
// the credentials makes db.js's lazy getClient() return null, so any db call nobody
// stubbed takes its no-database branch instead of reaching the live project.
const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const KEYS = ['isEnabled', 'createProbeMaterial', 'savePayload', 'setPayloadStatus'];
const ORIGINAL = {};
for (const k of KEYS) ORIGINAL[k] = db[k];
function restoreDb() { Object.assign(db, ORIGINAL); }

let server;
let baseUrl;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = 'http://localhost:' + server.address().port; r(); }); });
});
test.after(() => {
  restoreDb();
  if (REAL_DB_ENV.url) process.env.SUPABASE_URL = REAL_DB_ENV.url;
  if (REAL_DB_ENV.key) process.env.SUPABASE_SERVICE_KEY = REAL_DB_ENV.key;
  return new Promise((r) => server.close(r));
});

// ── THE PIN ─────────────────────────────────────────────────────────────────
test('PROF_MATERIAL_REPORT_MODE is the TOP of the ladder, derived not typed', () => {
  const top = Object.keys(REPORT_MODE_ORDER)
    .reduce((a, b) => (REPORT_MODE_ORDER[b] > REPORT_MODE_ORDER[a] ? b : a));
  assert.equal(PROF_MATERIAL_REPORT_MODE, top);
  // The point of deriving it: a rung added ABOVE named_gaps must move the pin with
  // it, or the ceiling silently starts binding again one rung down.
  for (const mode of Object.keys(REPORT_MODE_ORDER)) {
    assert.ok(
      REPORT_MODE_ORDER[PROF_MATERIAL_REPORT_MODE] >= REPORT_MODE_ORDER[mode],
      mode + ' outranks the pin — the material ceiling would bind again',
    );
  }
});

// A tiny stand-in for the create path. /configure fires runDecomposeJob without
// awaiting it; with no credentials that job takes db.js's no-database branch and its
// .catch swallows the rest, so nothing here reaches the live project.
function installFakeCreate() {
  const created = [];
  db.isEnabled = () => true;
  db.createProbeMaterial = async (args) => { created.push(args); return 'mat-1'; };
  db.savePayload = async () => {};
  db.setPayloadStatus = async () => {};
  return created;
}

function configure(body, userId = 'prof1') {
  return fetch(baseUrl + '/api/probe/v2/configure', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify(body),
  });
}

test('a professor creating a probe gets the pinned mode, whatever the form said', async (t) => {
  t.after(restoreDb);
  const created = installFakeCreate();

  const res = await configure({ title: 'CS111 lecture 3', sourceMaterial: 'Depth-first search visits a node, then its children.' });
  assert.equal(res.status, 202, await res.text());
  assert.equal(created.length, 1);
  assert.equal(created[0].reportMode, PROF_MATERIAL_REPORT_MODE);
});

// THE ONE THAT MATTERS: a client that still sends a level — a stale cached page, a
// hand-rolled request, a professor's old bookmarked form — must not get it. The
// picker being gone from the HTML is cosmetic; this is the part that is enforced.
test('a client-supplied reportMode is IGNORED, not honoured and not rejected', async (t) => {
  t.after(restoreDb);
  const created = installFakeCreate();

  for (const attempted of ['none', 'completion', 'aggregate_gaps', 'nonsense']) {
    created.length = 0;
    const res = await configure({ title: 't', sourceMaterial: 'A queue removes the oldest item first.', reportMode: attempted });
    assert.equal(res.status, 202, 'sending ' + attempted + ' must not 400 — it is ignored, not invalid');
    assert.equal(
      created[0].reportMode, PROF_MATERIAL_REPORT_MODE,
      'a client that sent ' + attempted + ' still gets the pin — the professor cannot set a level for his students',
    );
  }
});

// ── THE WRITE-ONCE INVARIANT, UNDER THE PIN ─────────────────────────────────
// shapeProfReport is the only place the material's level and the session's lock meet.
// These read it at the pinned ceiling, which is the state every professor material is
// now in — so they describe production, not a hypothetical.
const LABELS = { p1: 'Recursion', p2: 'Base case' };
const sess = (over = {}) => ({
  sessionId: 's1', name: 'Alex', completion: 'complete', phase: 'probe_v2_report',
  disclosedMode: 'named_gaps',
  principleGaps: [{ principle_id: 'p1', score: 80 }], ...over,
});

// AUTO-REPORT (2026-09-01) DELETED THE FOUR LADDER TESTS THAT STOOD HERE. They
// asserted that a told-nothing session stayed invisible, that a later opt-in could
// not lift it, that silence meant completion-only, and that the anonymous middle
// rung survived the pin. None of those behaviours exists: shapeProfReport has no
// per-session ceiling left, and there is no rung to choose.
//
// WHAT THE PIN MEANS NOW, and why it is still worth a test: it is the reason a
// professor-created material lands somewhere the shares-anything check passes. It is
// no longer a CEILING over anybody -- if it ever reads as one again, the constant
// -visibility contract in probe-v2-prof-report.test.js is what catches it.
test('the pinned mode reports its sessions in full, with no session-level cap', () => {
  const r = shapeProfReport({
    reportMode: PROF_MATERIAL_REPORT_MODE,
    sessions: [
      sess({ sessionId: 'a', name: 'Alex' }),
      // Both fields that USED to suppress a session, at their most restrictive.
      sess({ sessionId: 'b', name: 'Bo', disclosedMode: 'none', studentShareLevel: 'completion' }),
    ],
    principleLabels: LABELS,
  });
  assert.deepEqual(r.roster.map((x) => x.name).sort(), ['Alex', 'Bo']);
  assert.deepEqual(r.students.map((x) => x.name).sort(), ['Alex', 'Bo'],
    'the pin is a mint value, not a ceiling — nothing on the session reduces it');
  // Both count as completers. The class chart itself waits for 5 (ruling #81), so
  // the count is read off the withheld marker.
  assert.equal(r.aggregateWithheld.have, 2);
});

// ── THE NOTICE ──────────────────────────────────────────────────────────────
// The other half of the change: with the professor out of it there is nothing left to
// vary the pre-begin notice on, so it is ONE string stating the floor.
test('the disclosure notice is one string — every mode above none is the SAME sentence', () => {
  const above = ['completion', 'aggregate_gaps', 'named_gaps'];
  for (const m of above) {
    assert.equal(probeV2.DISCLOSURE_NOTICES[m], DISCLOSURE_NOTICE, m + ' must not have its own copy');
  }
  assert.equal(probeV2.DISCLOSURE_NOTICES.none, null, 'a probe that shares nothing still says nothing');
  assert.equal(new Set(above.map((m) => probeV2.DISCLOSURE_NOTICES[m])).size, 1);
});

// The notice is rendered from probe.html's own markup, because the start screen paints
// before any request that could carry the sentence. Two copies of a privacy sentence
// drift, and the one that drifts is the one nobody is reading — so pin them equal.
test('probe.html renders the ruled notice character for character', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../public/probe.html'), 'utf8');
  const m = html.match(/id="startDisclosure"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(m, 'the pre-begin notice element must exist — it is what the learner is told');
  assert.equal(m[1].trim(), DISCLOSURE_NOTICE);
});

// It is shown BEFORE the Begin click. What it discloses (the professor sees the
// student's name and their completion) is irreversible the moment the scan starts, so
// a notice placed after Begin is placed after the only moment it could matter.
test('the notice sits on the start screen, above Begin, and not as a persistent banner', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../public/probe.html'), 'utf8');
  const start = html.indexOf('id="startScreen"');
  const notice = html.indexOf('id="startDisclosure"');
  const begin = html.indexOf('id="beginBtn"');
  assert.ok(start > -1 && notice > start, 'the notice must live inside the start screen');
  assert.ok(notice < begin, 'and above the Begin button, not below it');
  // The NAME CHOICE (2026-08-27) sits between them: the notice says what crosses, the
  // choice decides which name crosses, and Begin is the irreversible act. Any other
  // order asks for the decision before explaining it, or after taking it.
  const nameRow = html.indexOf('id="ncNameRow"');
  assert.ok(nameRow > notice && nameRow < begin,
    'the required name field must sit between the notice and Begin');
  assert.ok(!/id="ncAnon"/.test(html),
    'the anonymous route is gone -- auto-report removed the only alternative to naming yourself');
  assert.ok(
    !/id="disclosureNotice"/.test(html),
    'the persistent in-chat banner is gone — a longer banner through the scan was the regression',
  );
});
