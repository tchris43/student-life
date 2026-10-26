// @covers X6
//
// CONTRACT — the probe wiring hands a learner the PUBLISHED prompt; only a browser
// carrying the summit_draft_optin=1 cookie gets an unpublished draft.
//
// WHAT THE BORDER IS. lib/probe/wiring.js builds the two probe bundles that pick a
// prompt per request: buildProberDeps(req).loadProberPrompt (the questioner, every
// variant) and buildProbeScoringDeps(req).runScorer (the Scorer's agent_scorer
// prompt). Both read the opt-in cookie off THIS request. tests/contracts/
// prompt-registry-border.test.js pins the registry itself; this file pins that the
// REAL wiring threads the cookie through, which the registry tests cannot see.
//
// WHY IT IS SILENT-EXPENSIVE. On 2026-08-03 five probe-pipeline prompts ran
// unpublished drafts for real learners, with no signal. A wiring that passes `true`
// (or forgets the request) does that again and every test of the registry stays green.
//
// HOW. Drafts are seeded into the registry's in-memory cache (__seedDraftForTest) —
// nothing is written into prompts/. The Scorer's prompt is observed by swapping the
// mode's `grade` for a spy (the wiring looks it up on the mode object at call time),
// so no model is called and no token-usage row is written.
//
// COUNTER-EXAMPLE: replace either browserOptedIntoDrafts(req) in lib/probe/wiring.js
// with `true` and the "no cookie" assertions go red (verified 2026-10-06).
//
// Run: node --test tests/contracts/probe-wiring-draft-gating.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
// The draft cache is consulted only when db.isEnabled(); a truthy mock client flips
// that on with no network. Released in test.after.
db.__setMockClient({});

const server = require('../../server.js');
const { __seedDraftForTest } = require('../../lib/prompt-registry.js');
const modes = require('../../lib/probe/modes/index.js');

const DRAFT = '### PROBE WIRING CONTRACT DRAFT — NEVER FOR A LEARNER ###';
const AGENTS = ['agent_prober', 'agent_gapfinder', 'agent_pretest', 'agent_scorer'];

const OPTED_IN = { user_id: 'u1', body: {}, headers: { cookie: 'other=1; summit_draft_optin=1' } };
const ANONYMOUS = { user_id: 'u1', body: {}, headers: { cookie: 'other=1' } };
const NO_COOKIE = { user_id: 'u1', body: {}, headers: {} };

test.before(() => { for (const a of AGENTS) __seedDraftForTest(a, `${DRAFT} (${a})`); });
test.after(() => {
  for (const a of AGENTS) __seedDraftForTest(a, null);
  db.__setMockClient(null);
});

test('questioner: the draft only with the opt-in cookie, for every variant', () => {
  for (const variant of [undefined, null, 'gapfinder', 'pretest']) {
    const label = String(variant);
    assert.ok(server.buildProberDeps(OPTED_IN).loadProberPrompt(variant).startsWith(DRAFT),
      `opted-in browser should get the draft (variant=${label})`);
    for (const req of [ANONYMOUS, NO_COOKIE]) {
      assert.ok(!server.buildProberDeps(req).loadProberPrompt(variant).includes(DRAFT),
        `a learner without the cookie got a DRAFT prompt (variant=${label})`);
    }
  }
});

test('Scorer: the agent_scorer draft only with the opt-in cookie', async (t) => {
  const mode = modes.modeFor('gapfinder');
  const realGrade = mode.grade;
  const seen = [];
  mode.grade = async (input, scorerDeps) => { seen.push(scorerDeps.systemPrompt); return { student_report: 's', prof_report: 'p', principle_gaps: [] }; };
  // Grading resolves the session's locked mode (CM-04), so the scorer needs a row.
  const realGetSessionMeta = db.getSessionMeta;
  db.getSessionMeta = async () => ({ pedagogy: 'gapfinder' });
  t.after(() => { mode.grade = realGrade; db.getSessionMeta = realGetSessionMeta; });

  const input = { transcript: [], payload: {}, sessionId: 'probe-v2-draftgate' };
  await server.buildProberDeps(OPTED_IN).scoringDeps.runScorer(input);
  await server.buildProberDeps(ANONYMOUS).scoringDeps.runScorer(input);
  await server.buildProberDeps(NO_COOKIE).scoringDeps.runScorer(input);

  assert.equal(seen.length, 3, 'the wiring must route grading through the mode');
  assert.ok(seen[0].startsWith(DRAFT), 'opted-in browser should be scored with the draft');
  assert.ok(!seen[1].includes(DRAFT), 'a learner without the cookie was scored with a DRAFT prompt');
  assert.ok(!seen[2].includes(DRAFT), 'a request with no cookie header was scored with a DRAFT prompt');
});
