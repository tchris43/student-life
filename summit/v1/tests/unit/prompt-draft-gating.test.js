// CONTRACT TEST — the dev-draft opt-in gate (2026-08-05, Taylor).
//
// THE INVARIANT, in one sentence:
//   A saved dev draft must run ONLY for the browser that opted in
//   (the summit_draft_optin cookie). Every other browser — learners, testers,
//   Scott — gets the published prompts/<agent>.md until someone publishes.
//
// WHY THIS FILE EXISTS: on 2026-08-03 five probe-pipeline prompts (agent_prober,
// agent_gapfinder, agent_pretest, agent_scorer, agent_decomposer) shipped unpublished
// drafts to REAL learners. They resolved through a `loadActivePrompt(agent)` helper
// that took no request and checked no cookie, so any saved draft was global. The bug
// was silent (no publish step, no signal) and only surfaced by reading transcripts.
//
// This is the SURFACE test, not one test per consumer: it pins draft-vs-published
// resolution itself, so a future edit that adds a sixth un-gated call site or flips a
// default fails here rather than in production.
//
// HONEST FLOOR (same as the blast-radius pass it came from): this covers agents that
// resolve through loadActivePromptFor / getDraftPromptForAgent. It CANNOT catch a
// prompt loaded by an implicitly-coupled path — e.g. lib/probe-chat.js reads
// prompts/*.md directly via its own loadPrompt(), so drafts never apply there at all.
// That is the safe direction, but it is outside this test's reach.
//
// Run: node --test tests/unit/prompt-draft-gating.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const db = require('../../db.js');
// readDevDraft only consults the in-memory draft cache when db.isEnabled(). A truthy
// mock client flips that on without any network. Cleared in the final test.
db.__setMockClient({});

const server = require('../../server.js');
const { loadActivePromptFor, browserOptedIntoDrafts, resolveProberPrompt, VALID_AGENTS, __seedDraftForTest } = server;

// Unmistakable draft text — if this string ever reaches a non-opted-in caller,
// unpublished pedagogy reached a learner.
const DRAFT = '### UNPUBLISHED DRAFT — MUST NEVER REACH A LEARNER ###';

const PROMPTS_DIR = path.join(__dirname, '..', '..', 'prompts');
const hasPublishedFile = (agent) => fs.existsSync(path.join(PROMPTS_DIR, `${agent}.md`));

// The five that were broken. Named explicitly so a rename/removal fails loudly here.
const PROBE_PIPELINE_AGENTS = [
  'agent_prober',
  'agent_gapfinder',
  'agent_pretest',
  'agent_scorer',
  'agent_decomposer',
];

function withDraft(agent, fn) {
  __seedDraftForTest(agent, DRAFT);
  try { return fn(); } finally { __seedDraftForTest(agent, null); }
}

// ---------------------------------------------------------------------------
// The invariant, over EVERY agent — not just the five that were broken.
// ---------------------------------------------------------------------------

test('a saved draft NEVER reaches a non-opted-in caller, for any agent', () => {
  let checked = 0;
  for (const agent of VALID_AGENTS) {
    if (!hasPublishedFile(agent)) continue; // no published file → nothing to fall back to
    withDraft(agent, () => {
      const served = loadActivePromptFor(false, agent);
      assert.notEqual(served, DRAFT, `${agent}: draft served to a non-opted-in caller`);
    });
    checked += 1;
  }
  assert.ok(checked >= PROBE_PIPELINE_AGENTS.length, 'sanity: the loop actually ran');
  // Counter-example: fails the moment any agent resolves through an un-gated loader
  // (the deleted loadActivePrompt), or if `optedIn` is ever defaulted to true.
});

test('an opted-in caller DOES get the draft — the gate is not just off', () => {
  for (const agent of PROBE_PIPELINE_AGENTS) {
    withDraft(agent, () => {
      assert.equal(loadActivePromptFor(true, agent), DRAFT, `${agent}: opt-in did not serve the draft`);
    });
  }
  // Counter-example: fails if someone "fixes" the bug by hard-disabling drafts —
  // which would silently break Scott's whole prompt-iteration workflow.
});

test('with no draft saved, both opted-in and not get the published file', () => {
  for (const agent of PROBE_PIPELINE_AGENTS) {
    const live = fs.readFileSync(path.join(PROMPTS_DIR, `${agent}.md`), 'utf8');
    assert.equal(loadActivePromptFor(false, agent), live, `${agent}: published mismatch (no opt-in)`);
    assert.equal(loadActivePromptFor(true, agent), live, `${agent}: published mismatch (opted in)`);
  }
  // Counter-example: fails if the fallback path stops reading livePromptPath.
});

// ---------------------------------------------------------------------------
// The five probe agents specifically — the gate only applies to VALID_AGENTS,
// so membership IS part of the contract.
// ---------------------------------------------------------------------------

test('every probe-pipeline agent is in VALID_AGENTS, so the gate covers it', () => {
  for (const agent of PROBE_PIPELINE_AGENTS) {
    assert.ok(VALID_AGENTS.has(agent), `${agent} missing from VALID_AGENTS`);
  }
  // Counter-example: drop one from the set and its draft becomes unreachable through
  // the gated path — the admin editor would silently save into a dead slot.
});

// ---------------------------------------------------------------------------
// resolveProberPrompt's DEFAULT loader — the exact line that regressed.
// ---------------------------------------------------------------------------

test('resolveProberPrompt with no injected loader is published-only', () => {
  __seedDraftForTest('agent_prober', DRAFT);
  __seedDraftForTest('agent_gapfinder', DRAFT);
  __seedDraftForTest('agent_pretest', DRAFT);
  try {
    for (const mode of [undefined, 'gapfinder', 'pretest', 'sneaky']) {
      assert.notEqual(resolveProberPrompt(mode), DRAFT, `mode=${mode} served the draft`);
    }
  } finally {
    for (const a of ['agent_prober', 'agent_gapfinder', 'agent_pretest']) __seedDraftForTest(a, null);
  }
  // Counter-example: this is the ACTUAL regression — restore the old default
  // `load = loadActivePrompt` and all four assertions fail. Verified red 2026-08-05.
});

test('a cookie-gated loader threads the opt-in through resolveProberPrompt', () => {
  withDraft('agent_prober', () => {
    const optedIn = (agent) => loadActivePromptFor(true, agent);
    const anonymous = (agent) => loadActivePromptFor(false, agent);
    assert.equal(resolveProberPrompt(undefined, optedIn), DRAFT, 'opted-in browser should get the Prober draft');
    assert.notEqual(resolveProberPrompt(undefined, anonymous), DRAFT, 'anonymous browser must not');
  });
  // Counter-example: fails if resolveProberPrompt stops using the loader it is HANDED
  // (e.g. hardcodes its own). This test builds both loaders itself, so it can NOT see
  // whether the real wiring reads the cookie — that is pinned against buildProberDeps
  // and the Scorer deps in tests/contracts/probe-wiring-draft-gating.test.js.
});

// ---------------------------------------------------------------------------
// The cookie read itself — the input to every gate above.
// ---------------------------------------------------------------------------

test('browserOptedIntoDrafts: only an exact summit_draft_optin=1 opts in', () => {
  const req = (cookie) => ({ headers: cookie === null ? {} : { cookie } });
  assert.equal(browserOptedIntoDrafts(req(null)), false, 'no cookie header');
  assert.equal(browserOptedIntoDrafts(req('')), false, 'empty cookie header');
  assert.equal(browserOptedIntoDrafts(req('other=1')), false, 'unrelated cookie');
  assert.equal(browserOptedIntoDrafts(req('summit_draft_optin_x=1')), false, 'prefix must not match');
  assert.equal(browserOptedIntoDrafts(req('summit_draft_optin=0')), false, 'explicit opt-out');
  assert.equal(browserOptedIntoDrafts(req('summit_draft_optin=1')), true, 'bare opt-in');
  assert.equal(browserOptedIntoDrafts(req('a=1; summit_draft_optin=1; b=2')), true, 'mid-string opt-in');
  // Counter-example: fails if the anchored regex is loosened to a substring test —
  // an unrelated cookie name would then opt a learner's browser into drafts.
});

test('teardown: mock DB client released, draft cache left empty', () => {
  db.__setMockClient(null); // reverts to lazy init; may re-enable from env, which is fine
  for (const agent of PROBE_PIPELINE_AGENTS) {
    assert.equal(loadActivePromptFor(true, agent), fs.readFileSync(path.join(PROMPTS_DIR, `${agent}.md`), 'utf8'),
      `${agent}: a seeded test draft leaked past the end of the suite`);
  }
  // Counter-example: fails if any withDraft()/finally is dropped and DRAFT survives
  // in the module-level cache — which would poison later tests in the same process.
});
