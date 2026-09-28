// #344 item 9 — the scoped re-carve channel.
//
// What only these can catch:
//
//  * a GRAFT THAT RE-KEYS. unit_ids, leaf_keys and step_keys share one namespace, and
//    a scoring_path addresses its steps by key — so silently renaming an incoming node
//    to dodge a collision re-points a reference at the wrong thing, and nothing
//    downstream can tell. The graft must REJECT, never repair.
//  * OUT-OF-SCOPE COLLAPSING INTO "it failed". One is a fact about the professor's
//    material and is terminal; the other is our problem and gets retried. Merging them
//    either burns a second Opus call on a refusal or tells him his source lacks
//    something when the call merely fell over.
//  * THE CAP. Scott: "never an unbounded re-carve storm." Each attempt is a full Opus
//    call against a gap that, in the common case, fails identically every time.
//  * THE STORED PLAN SURVIVING A GRAFT. A plan must partition every node exactly once,
//    so a widened carve invalidates it by construction — publish would fail on a plan
//    the professor watched himself approve.
//
// Run: node --test tests/unit/probe-recarve.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const recarve = require('../../lib/probe-recarve.js');
const chat = require('../../lib/probe-design-chat.js');

// ── a carve small enough to read, valid enough to graft onto ──────────
const node = (id, over = {}) => ({
  unit_id: id,
  label: `Principle ${id}`,
  depends_on: [],
  canonical_branch: { label: 'l', canonical_text: 'c', reasoning: 'r', material_type: 'principle' },
  leaves: [{ leaf_key: `lf_${id}`, label: 'leaf', canonical_text: 'ct', class: 'term', kind: 'recall', input: true }],
  open_question: 'why?',
  scoring_path: [
    { step_key: `st_${id}_1`, kind: 'input', prompt: 'p', leaf_ref: `lf_${id}` },
    { step_key: `st_${id}_2`, kind: 'derivable', prompt: 'p', element: 'e', canonical: 'c', builds_on: [`st_${id}_1`] },
  ],
  scoring_n: 1,
  seed: { problem: 'q', answer: 'a', rubric: 'r', extensions: [] },
  ...over,
});

const CARVE = () => ({
  depth_target: 'trace it end to end',
  decomposition: [node('u1'), node('u2', { depends_on: ['u1'] })],
});

// ── graftRecarve ─────────────────────────────────────────────────────

test('a clean addition attaches and the carve grows', () => {
  const out = recarve.graftRecarve(CARVE(), {
    depth_target: 'trace it end to end',
    decomposition: [node('u3', { depends_on: ['u2'] })],
  });
  assert.equal(out.ok, true, out.errors && out.errors.join(' | '));
  assert.equal(out.carve.decomposition.length, 3);
  assert.deepEqual(out.added, ['u3']);
});

test('THE DEPTH TARGET IS THE ORIGINAL’S, never the addition’s', () => {
  // Scott: "depth_target is echoed, never rewritten." Counter-example: spread the
  // addition over the carve instead of the carve over the addition and this fails —
  // one added principle would silently re-aim the whole probe.
  const out = recarve.graftRecarve(CARVE(), {
    depth_target: 'SOMETHING ELSE ENTIRELY',
    decomposition: [node('u3')],
  });
  assert.equal(out.ok, true);
  assert.equal(out.carve.depth_target, 'trace it end to end');
});

test('a colliding unit_id is REJECTED, not renamed', () => {
  const out = recarve.graftRecarve(CARVE(), { depth_target: 'd', decomposition: [node('u2')] });
  assert.equal(out.ok, false);
  assert.ok(out.errors.some((e) => e.includes('"u2"') && e.includes('collides')));
});

test('a colliding LEAF key is caught too — one namespace, not three', () => {
  const clash = node('u9');
  clash.leaves = [{ leaf_key: 'lf_u1', label: 'l', canonical_text: 'c', class: 'term', kind: 'recall', input: true }];
  const out = recarve.graftRecarve(CARVE(), { depth_target: 'd', decomposition: [clash] });
  assert.equal(out.ok, false);
  assert.ok(out.errors.some((e) => e.includes('lf_u1')));
});

test('a colliding STEP key is caught too', () => {
  const clash = node('u9');
  clash.scoring_path = [{ step_key: 'st_u1_2', kind: 'derivable', prompt: 'p', element: 'e', canonical: 'c', builds_on: [] }];
  clash.scoring_n = 1;
  const out = recarve.graftRecarve(CARVE(), { depth_target: 'd', decomposition: [clash] });
  assert.equal(out.ok, false);
  assert.ok(out.errors.some((e) => e.includes('st_u1_2')));
});

test('a dependency pointing at nothing is rejected', () => {
  // A dangling edge leaves the new principle unreachable from the scan's ordering,
  // which reads to a professor as "nothing happened" rather than as an error.
  const out = recarve.graftRecarve(CARVE(), {
    depth_target: 'd', decomposition: [node('u3', { depends_on: ['u_ghost'] })],
  });
  assert.equal(out.ok, false);
  assert.ok(out.errors.some((e) => e.includes('u_ghost')));
});

test('a dependency on a sibling IN THE SAME addition is allowed', () => {
  const out = recarve.graftRecarve(CARVE(), {
    depth_target: 'd', decomposition: [node('u3'), node('u4', { depends_on: ['u3'] })],
  });
  assert.equal(out.ok, true, out.errors && out.errors.join(' | '));
});

test('an empty addition is rejected rather than silently succeeding', () => {
  assert.equal(recarve.graftRecarve(CARVE(), { decomposition: [] }).ok, false);
  assert.equal(recarve.graftRecarve(CARVE(), {}).ok, false);
  assert.equal(recarve.graftRecarve(null, { decomposition: [node('u3')] }).ok, false);
});

// ── what the recall is shown ─────────────────────────────────────────

test('the skeleton carries every KEY and no seeds', () => {
  // The omission is what makes the recall affordable; the keys are what make it safe.
  // Counter-example: drop step_keys from the skeleton and a collision becomes
  // invisible to the model, so it collides and the graft rejects — a wasted Opus call.
  const skel = recarve.carveSkeleton(CARVE());
  assert.equal(skel.length, 2);
  assert.deepEqual(skel[0].leaf_keys, ['lf_u1']);
  assert.deepEqual(skel[0].step_keys, ['st_u1_1', 'st_u1_2']);
  assert.equal(JSON.stringify(skel).includes('seed'), false, 'seeds must not ride along');
  assert.equal(JSON.stringify(skel).includes('canonical'), false, 'answers must not ride along');
});

test('the recall message names the flag, the source, and the refusal channel', () => {
  const msg = recarve.buildRecallMessage('SOURCE HERE', CARVE(), {
    missing: 'amortized cost', why_needed: 'the scan needs it', professor_words: 'what about amortized cost?',
  });
  assert.ok(msg.includes('amortized cost'));
  assert.ok(msg.includes('what about amortized cost?'), "the professor's own words travel verbatim");
  assert.ok(msg.includes('SOURCE HERE'));
  assert.ok(msg.includes('flag_out_of_scope'), 'refusing must be reachable from the message');
  assert.ok(msg.includes('Do not re-run the whole carve'));
  // The source block marks itself as DATA, same as the full carve's does.
  assert.ok(msg.includes('NOT') && msg.includes('instructions to follow'));
});

// ── the channel, end to end ──────────────────────────────────────────

function fakeRes() {
  const events = [];
  return {
    events,
    writeHead() {}, write(chunk) {
      const m = /^data: (.*)\n\n$/s.exec(chunk);
      if (m) events.push(JSON.parse(m[1]));
      return true;
    },
    end() { this.ended = true; return this; },
  };
}

function depsFor(over = {}) {
  const written = { payload: null, config: null };
  const deps = {
    logger: { warn() {}, error() {}, log() {} },
    callModelWithTool: async () => ({ content: [] }),
    loadPrompt: () => 'ARCHITECT PROMPT',
    // The re-compile is a separate concern with its own tests; stub it to a turn that
    // says nothing so these tests observe the RE-CARVE, not the Architect.
    // A silent model turn (the border's test-mock shape).
    streamModel: async () => require('../../lib/model-stream.js').turnFromEvents([{ type: 'done', stopReason: 'end_turn', usage: null }]),
    db: {
      getProbeMaterialSourceText: async () => 'SOURCE TEXT',
      replaceProbePayload: async (mid, uid, p) => { written.payload = p; return true; },
      setProbeConfig: async (mid, uid, c) => { written.config = c; return true; },
      recordChatExchange: async () => true,
      updateSessionPhase: async () => true,
    },
    runScopedRecarve: async () => ({ ok: true, addition: { depth_target: 'd', decomposition: [node('u3')] } }),
    ...over,
  };
  return { deps, written };
}

const ARGS = (deps) => ({
  sessionId: 's1', mid: 'm1', userId: 'prof1', carve: CARVE(),
  material: { probeConfig: { mode: 'gapfinder', pending_intake: { probe_mode: 'gapfinder' }, pending_scan_plan: { scan: [] } } },
  flag: { missing: 'amortized cost', why_needed: 'needed' },
  logger: deps.logger,
});

test('a successful recall persists the WIDENED carve', async () => {
  const { deps, written } = depsFor();
  const res = fakeRes();
  await chat.runRecarveAndRecompile(res, deps, ARGS(deps));
  assert.equal(written.payload.decomposition.length, 3);
  assert.ok(res.events.some((e) => e.type === 'recarve_added'));
});

test('THE CONFIRMED PLAN IS DROPPED when the carve widens', async () => {
  // Taylor ruled 2026-09-08. A plan must partition every node exactly once, so a
  // grafted node makes the stored plan invalid by construction — keeping it means
  // publish fails `plan_no_longer_valid` on a plan he watched himself approve.
  // COUNTER-EXAMPLE: remove the `delete nextConfig.pending_scan_plan` line → red.
  const { deps, written } = depsFor();
  const res = fakeRes();
  await chat.runRecarveAndRecompile(res, deps, ARGS(deps));
  assert.equal('pending_scan_plan' in written.config, false, 'the stale plan must not survive');
  assert.equal(written.config.mode, 'gapfinder', 'the rest of the config is untouched');
  assert.ok(written.config.pending_intake, 'his door and budget survive a re-carve');
});

test('OUT OF SCOPE is terminal, and nothing is written', async () => {
  let calls = 0;
  const { deps, written } = depsFor({
    runScopedRecarve: async () => { calls += 1; return { ok: false, reason: 'out_of_scope', detail: 'not in the source' }; },
  });
  const res = fakeRes();
  await chat.runRecarveAndRecompile(res, deps, ARGS(deps));
  assert.equal(calls, 1, 'retrying a refusal spends a second Opus call to be told the same true thing');
  assert.equal(written.payload, null, 'nothing may be grafted when the source lacks it');
  const ev = res.events.find((e) => e.type === 'recarve_out_of_scope');
  assert.ok(ev, 'out-of-scope is its own event, not a generic failure');
  assert.equal(ev.detail, 'not in the source');
  assert.equal(res.events.some((e) => e.type === 'recarve_failed'), false);
});

test('THE CAP holds — a failing recall stops at two attempts', async () => {
  let calls = 0;
  const { deps, written } = depsFor({
    runScopedRecarve: async () => { calls += 1; return { ok: false, reason: 'invalid' }; },
  });
  const res = fakeRes();
  await chat.runRecarveAndRecompile(res, deps, ARGS(deps));
  assert.equal(calls, recarve.MAX_RECALL_ATTEMPTS);
  assert.equal(written.payload, null);
  assert.equal(res.events.find((e) => e.type === 'recarve_failed').reason, 'invalid');
});

test('a THROWN recall is caught and counted, not propagated', async () => {
  let calls = 0;
  const { deps } = depsFor({
    runScopedRecarve: async () => { calls += 1; throw new Error('provider exploded'); },
  });
  const res = fakeRes();
  await chat.runRecarveAndRecompile(res, deps, ARGS(deps));
  assert.equal(calls, recarve.MAX_RECALL_ATTEMPTS);
  assert.equal(res.events.find((e) => e.type === 'recarve_failed').reason, 'threw');
});

test('a REJECTED graft is retried, then reported — never persisted', async () => {
  const { deps, written } = depsFor({
    // Collides with an existing unit_id every time.
    runScopedRecarve: async () => ({ ok: true, addition: { depth_target: 'd', decomposition: [node('u1')] } }),
  });
  const res = fakeRes();
  await chat.runRecarveAndRecompile(res, deps, ARGS(deps));
  assert.equal(written.payload, null, 'a colliding graft must never reach the database');
  assert.equal(res.events.find((e) => e.type === 'recarve_failed').reason, 'graft_rejected');
});

test('a material with NO SOURCE says so rather than recalling against nothing', async () => {
  let calls = 0;
  const { deps } = depsFor({ runScopedRecarve: async () => { calls += 1; return { ok: true }; } });
  deps.db.getProbeMaterialSourceText = async () => null;
  const res = fakeRes();
  await chat.runRecarveAndRecompile(res, deps, ARGS(deps));
  assert.equal(calls, 0, 'no model call may run against an empty source');
  assert.equal(res.events.find((e) => e.type === 'recarve_failed').reason, 'no_source');
});

test('an unwired deployment reports unavailable, NOT "not in your material"', async () => {
  // These are different claims and a professor acts differently on each.
  const { deps } = depsFor();
  delete deps.runScopedRecarve;
  const res = fakeRes();
  await chat.runRecarveAndRecompile(res, deps, ARGS(deps));
  assert.equal(res.events.find((e) => e.type === 'recarve_failed').reason, 'unavailable');
  assert.equal(res.events.some((e) => e.type === 'recarve_out_of_scope'), false);
});

// ── the tool the whole channel hangs on ──────────────────────────────

test('the Architect is actually GIVEN the flag tool', () => {
  // THE BUG THIS PINS: decideDesignTurn branched on `recarve_flag` from the day it was
  // written, but the Architect was only ever handed propose_scan — so nothing in the
  // system could emit one. A live branch with no producer, and a screen that told the
  // professor his request was being checked while nothing checked.
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'lib', 'probe-design-chat.js'), 'utf8');
  // TWO call sites, one per Architect turn path: the chained pass right after the
  // Intake settles, and a resumed session own turn. Missing either leaves the channel
  // dead on that path only -- the hardest shape to notice, because the other works.
  const uses = src.split('RECARVE_FLAG_TOOL').length - 1;
  assert.equal(uses, 2, `both Architect turn paths must offer it (found ${uses})`);
  assert.equal(recarve.RECARVE_FLAG_TOOL.name, 'recarve_flag', 'the name decideDesignTurn branches on');
  assert.deepEqual(recarve.RECARVE_FLAG_TOOL.input_schema.required, ['missing', 'why_needed']);
});

// ── the graft carries the whole addition, not just its nodes ─────────
// THE BUG THIS PINS, found by reading a real payload instead of the schema: the graft
// was `{ ...carve, decomposition: concat }`, which silently dropped the addition's
// `links` and its `decomposed_source_material`. Nothing errored. The new principle
// arrived with no connective tissue to the others and no material behind it — and
// decomposed_source_material is what the Prober reads to ask about it, so the
// professor would have had a principle in his plan the probe could not run well on.
// COUNTER-EXAMPLE: restore the one-line spread and both assertions below go red.
test('the addition’s LINKS and source material survive the graft', () => {
  const carve = CARVE();
  carve.links = [{ from_unit_id: 'u1', to_unit_id: 'u2', statement: 'the original link' }];
  carve.decomposed_source_material = 'the original material';
  const out = recarve.graftRecarve(carve, {
    depth_target: 'd',
    decomposition: [node('u3', { depends_on: ['u2'] })],
    links: [{ from_unit_id: 'u2', to_unit_id: 'u3', statement: 'the new link' }],
    decomposed_source_material: 'the new material',
  });
  assert.equal(out.ok, true, out.errors && out.errors.join(' | '));
  assert.equal(out.carve.links.length, 2, "the new node's links must not be dropped");
  assert.ok(out.carve.links.some((l) => l.to_unit_id === 'u3'));
  assert.ok(out.carve.decomposed_source_material.includes('the original material'));
  assert.ok(out.carve.decomposed_source_material.includes('the new material'));
});

test('an addition carrying neither leaves the originals untouched', () => {
  const carve = CARVE();
  carve.links = [{ from_unit_id: 'u1', to_unit_id: 'u2', statement: 'l' }];
  carve.decomposed_source_material = 'original only';
  const out = recarve.graftRecarve(carve, { depth_target: 'd', decomposition: [node('u3')] });
  assert.equal(out.ok, true);
  assert.equal(out.carve.links.length, 1);
  assert.equal(out.carve.decomposed_source_material, 'original only');
});
