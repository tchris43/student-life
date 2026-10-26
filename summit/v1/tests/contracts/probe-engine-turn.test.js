// @covers L27 L22
//
// CONTRACT — the probe engine's SECOND answer: "run this turn of the scan with the
// material's mode."
//
// WHAT THE BORDER IS. Every learner message in a probe rides /api/chat and is handed
// to the probe turn handler (today lib/probe-v2.js handleProbeV2Chat; after refactor
// step 2 the probe engine, which asks the material's MODE to build the model input
// and to read the model's signals). This file pins what goes IN to the model and
// what comes OUT to the learner and the database — never how the code is arranged —
// so it holds on both sides of the move (Design B, rulings #111/#115).
//
// WHY IT IS SILENT-EXPENSIVE. The questioner must never hold the answer key: if a
// seed answer, an extension answer, a scoring-path canonical step or (for the
// Gap-Finder) the rubric reaches the model, it leads the learner and nothing errors.
// And a turn that misreads "the scan is over" either never scores or scores twice.
//
// WHAT EACH TEST PINS, in plain words:
//   * the gates answer as JSON before any stream opens (400/401/404/409)
//   * THE ANSWER FIREWALL — the model input never carries seed.answer,
//     extensions[].answer, scoring_path[].canonical or leaves[].canonical_text, in
//     any mode; the Gap-Finder additionally never gets the rubric; bridge_value
//     never crosses. Checked through the real server wiring (buildProberDeps), so
//     the new-shape carve conversion is inside the pin.
//   * the mode: the material's stored mode wins over the browser's; a corrupt stored
//     mode falls to the base Prober, never to the browser's value
//   * the closing-problem notice is appended to the prompt only when one is armed
//   * the per-principle counter line is appended when there is scan state, and the
//     model's signals update that state after the turn
//   * the end signal: scoring fires ONCE (or the closing problem is posed instead);
//     no signal -> nothing fires
//   * the transcript row is labelled with the mode that actually ran
//   * structured input (CM-06b): the editor and a button signal reach the mode as
//     `input`, never as a chat turn; a value the mode can't read is a 400 before the
//     stream opens; a page that sends neither changes nothing
//   * the two retries: a reply that hands over content is regenerated ONCE and the
//     second reply is what lands; a blank reply is retried ONCE, and a still-blank
//     one saves the failed-turn marker, never an empty assistant row
//
// HONEST FLOOR. The stream itself is faked here (the real-SDK stream is pinned by
// tests/contracts/stream-consumers-probe.test.js). Whether the model USES what it is
// handed well is prompt behavior, not pinned.
//
// Run: node --test tests/contracts/probe-engine-turn.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const server = require('../../server.js');
const probeV2 = require('../../lib/probe-v2.js');
const { TURN_FAILED_MARKER } = require('../../lib/generation-failures.js');

const SID = 'probe-v2-contract-turn-0001';

// Secret strings: if any of these appears ANYWHERE in what the model is sent, the
// firewall leaked.
const SECRETS = ['SECRET_SEED_ANSWER', 'SECRET_EXT_ANSWER', 'SECRET_PATH_ANSWER', 'SECRET_LEAF_ANSWER', 'SECRET_BRIDGE'];
const RUBRIC = 'RUBRIC_STEERING_TEXT';

const OLD_SHAPE = () => ({
  principle_hierarchy: [
    { id: 'p1', label: 'Base case', depends_on: [], kind: 'conceptual', bridge_value: 'SECRET_BRIDGE' },
    { id: 'p2', label: 'Recursion', depends_on: ['p1'], kind: 'conceptual' },
  ],
  seeds: [{
    problem: 'Seed problem one.', answer: 'SECRET_SEED_ANSWER', rubric: RUBRIC,
    extensions: [{ condition: 'n=0', answer: 'SECRET_EXT_ANSWER', rubric: RUBRIC }],
  }],
  depth_target: 'trace it',
});
const NEW_SHAPE = () => ({
  depth_target: 'Hand-trace a short program.',
  decomposition: [{
    unit_id: 'u1', label: 'Sequences', depends_on: [],
    scoring_path: [{ prompt: 'what does range give', canonical: 'SECRET_PATH_ANSWER' }],
    leaves: [{ leaf_key: 'u1_leaf', label: 'range args', canonical_text: 'SECRET_LEAF_ANSWER' }],
    seed: { problem: 'NEW SEED: what prints?', answer: 'SECRET_SEED_ANSWER', rubric: RUBRIC,
      extensions: [{ condition: 'c', answer: 'SECRET_EXT_ANSWER', rubric: RUBRIC }] },
  }],
});

function harness({
  phase = 'probe_v2_active', owner = 'u1', configMode, clientMode, payload = OLD_SHAPE(),
  result = { fullResponse: 'What would you check first?', toolDetected: false, toolInputParsed: null },
  results, closeArmed, poseTransfer, probeState = null, classify = null, viaServerWiring = false, extraBody = {},
} = {}) {
  const rec = { model: [], streamTokensArgs: [], persisted: [], triggered: [], prompts: [], saved: [], classified: [] };
  const sseRes = {
    sse: [], statusCode: null, ended: false,
    writeHead(c) { this.statusCode = c; },
    write(chunk) { const m = /^data: (.*)\n\n$/s.exec(chunk); if (m) this.sse.push(JSON.parse(m[1])); },
    end() { this.ended = true; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
  let getPayload = async () => payload;
  if (viaServerWiring) {
    // The real server wiring: db.getProbePayload -> legacy view -> the handler.
    db.getProbePayload = async () => ({ payload, config: configMode !== undefined ? { mode: configMode } : null });
    getPayload = server.buildProberDeps({ headers: {}, body: {} }).getPayload;
  }
  const deps = {
    isValidSessionId: (id) => typeof id === 'string' && id.startsWith('probe-v2-'),
    getSessionMeta: async () => ({ userId: owner, phase, materialId: 'm1' }),
    getPayload,
    getProbeConfig: async () => (configMode !== undefined ? { mode: configMode } : null),
    loadProberPrompt: (mode) => { rec.prompts.push(mode); return `PROMPT(${mode || 'base'})`; },
    streamModel: async (sys, messages, opts) => { rec.model.push({ sys, messages, opts }); return { turn: rec.model.length }; },
    // `results` scripts one reply per model call (first try, then the retry);
    // the last entry repeats if the engine asks for more.
    streamTokens: async (...args) => {
      rec.streamTokensArgs.push(args);
      const next = results ? results[Math.min(rec.streamTokensArgs.length - 1, results.length - 1)] : result;
      return { ...next };
    },
    persist: async (row) => { rec.persisted.push(row); },
    runScoringTrigger: async (sd, args) => { rec.triggered.push(args); return { scored: true }; },
    scoringDeps: { marker: 'scoring-deps' },
    newEndId: () => 'end-1',
    getProbeState: async () => probeState,
    saveProbeState: async (sid, s) => { rec.saved.push(s); },
    callModelWithTool: async (sys, msgs) => {
      rec.classified.push(msgs);
      return classify ? { content: [{ type: 'tool_use', name: 'probe_meta', input: classify }] } : { content: [] };
    },
  };
  if (closeArmed !== undefined) deps.isCloseArmed = async () => closeArmed;
  if (poseTransfer) deps.poseTransfer = poseTransfer;
  const req = { user_id: 'u1', headers: {}, body: { sessionId: SID, messages: [{ role: 'user', content: 'Begin.' }], ...(clientMode !== undefined ? { probeMode: clientMode } : {}), ...extraBody } };
  return { deps, rec, req, res: sseRes };
}

async function runTurn(opts) {
  const h = harness(opts);
  const errs = console.error; const warns = console.warn;
  console.error = () => {}; console.warn = () => {};
  try { await probeV2.handleProbeV2Chat(h.req, h.res, h.deps); }
  finally { console.error = errs; console.warn = warns; }
  // the counter update is fire-and-forget after the turn; let it land.
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
  return h;
}

const modelInputText = (h) => JSON.stringify(h.rec.model.map((c) => ({ sys: c.sys, messages: c.messages })));

// ── gates ────────────────────────────────────────────────────────────────────

test('gates answer as JSON before any stream opens', async () => {
  const cases = [
    [{ body: { sessionId: SID } }, 400],
    [{ body: { sessionId: 'nope', messages: [] } }, 400],
    [{ user_id: null }, 401],
  ];
  for (const [patch, code] of cases) {
    const h = harness();
    Object.assign(h.req, patch.user_id === null ? { user_id: null } : {});
    if (patch.body) h.req.body = patch.body;
    await probeV2.handleProbeV2Chat(h.req, h.res, h.deps);
    assert.equal(h.res.statusCode, code);
    assert.equal(h.rec.model.length, 0);
  }
  const other = await runTurn({ owner: 'someone-else' });
  assert.equal(other.res.statusCode, 404, 'another student session reads as not found');
  const done = await runTurn({ phase: 'probe_v2_report' });
  assert.equal(done.res.statusCode, 409);
  assert.equal(done.rec.model.length, 0);
  // COUNTER-EXAMPLE: open the stream before the owner check and a cross-user turn
  // costs a model call and streams into another student's session.
});

// ── THE ANSWER FIREWALL ───────────────────────────────────────────────────────

for (const configMode of ['gapfinder', 'pretest', null]) {
  for (const shape of ['old', 'new']) {
    test(`firewall: no answer-key content reaches the model (mode=${configMode || 'base'}, ${shape}-shape carve)`, async (t) => {
      const saved = db.getProbePayload;
      t.after(() => { db.getProbePayload = saved; });
      const h = await runTurn({ configMode, payload: shape === 'old' ? OLD_SHAPE() : NEW_SHAPE(), viaServerWiring: true });
      const text = modelInputText(h);
      for (const s of SECRETS) assert.ok(!text.includes(s), `${s} leaked to the questioner`);
      assert.ok(text.includes(shape === 'old' ? 'Seed problem one.' : 'NEW SEED: what prints?'), 'the seed problem itself does reach it');
      if (configMode === 'gapfinder') assert.ok(!text.includes(RUBRIC), 'the Gap-Finder never gets the rubric');
      else assert.ok(text.includes(RUBRIC), 'the deep Prober / Pre-Test keep the rubric');
      // COUNTER-EXAMPLE: forward `answer` in sealProberPayload's seed allowlist, or skip
      // payloadForProber in the wiring, and SECRET_* appears in the model input.
    });
  }
}

// ── the mode ─────────────────────────────────────────────────────────────────

test('mode: the material stored mode wins over the browser; corrupt -> base; none stored -> browser', async () => {
  assert.equal((await runTurn({ configMode: 'gapfinder', clientMode: 'pretest' })).rec.prompts[0], 'gapfinder');
  assert.equal((await runTurn({ configMode: 'pretest', clientMode: 'gapfinder' })).rec.prompts[0], 'pretest');
  assert.equal((await runTurn({ configMode: 'bogus', clientMode: 'gapfinder' })).rec.prompts[0], null,
    'a corrupt stored mode degrades to the base Prober, never to the browser value');
  assert.equal((await runTurn({ clientMode: 'gapfinder' })).rec.prompts[0], 'gapfinder');
  assert.equal((await runTurn({})).rec.prompts[0], undefined);
  // COUNTER-EXAMPLE: prefer req.body.probeMode and a learner picks their own pedagogy
  // on a material whose creator chose another.
});

test('mode: the Gap-Finder alone runs the supplied-content guard; the persisted row carries the mode that ran', async () => {
  const g = await runTurn({ configMode: 'gapfinder' });
  assert.equal(g.rec.streamTokensArgs[0][4], true);
  assert.equal(g.rec.persisted[0].probeMode, 'gapfinder');
  const p = await runTurn({ configMode: 'pretest' });
  assert.equal(p.rec.streamTokensArgs[0][4], false);
  assert.equal(p.rec.persisted[0].probeMode, 'pretest');
  // the model is offered exactly one tool: the end signal.
  assert.deepEqual(g.rec.model[0].opts.tools.map((x) => x.name), ['end_probe']);
  // COUNTER-EXAMPLE: run the guard for every mode and the deep Prober's legitimate
  // references to the scenario get regenerated.
});

test('closing-problem notice: appended to the prompt only when a closing problem is armed', async () => {
  const armed = await runTurn({ configMode: 'gapfinder', closeArmed: true });
  assert.ok(armed.rec.model[0].sys.endsWith(probeV2.CLOSING_PROBLEM_NOTICE));
  assert.ok(armed.rec.model[0].sys.startsWith('PROMPT(gapfinder)'));
  const notArmed = await runTurn({ configMode: 'gapfinder', closeArmed: false });
  assert.equal(notArmed.rec.model[0].sys, 'PROMPT(gapfinder)');
  const noDep = await runTurn({ configMode: 'gapfinder' });
  assert.equal(noDep.rec.model[0].sys, 'PROMPT(gapfinder)');
  // COUNTER-EXAMPLE: always append it and a material with no closing problem tells
  // the learner one is coming.
});

// ── scan state in, signals out ────────────────────────────────────────────────

test('scan state: the counter line rides the turn, and the signals update the state after it', async () => {
  const h = await runTurn({
    probeState: { principle_id: 'p1', probes: 1, established: ['the base case stops it'] },
    classify: { principle_id: 'p1', probe_type: 'reasoning', established: ['it recurses on n-1'] },
  });
  const last = h.rec.model[0].messages[h.rec.model[0].messages.length - 1];
  assert.equal(last.role, 'user');
  assert.ok(last.content.startsWith('[SCAN STATE] You have already asked 1 question(s) about principle p1.'));
  assert.equal(h.rec.saved.length, 1);
  assert.equal(h.rec.saved[0].principle_id, 'p1');
  assert.equal(h.rec.saved[0].probes, 2);
  assert.deepEqual(h.rec.saved[0].established, ['the base case stops it', 'it recurses on n-1']);
  // A move to a NEW principle resets the count; an unknown id is ignored.
  const moved = await runTurn({ probeState: { principle_id: 'p1', probes: 2, established: [] }, classify: { principle_id: 'p2', probe_type: 'new_aspect', established: [] } });
  assert.equal(moved.rec.saved[0].principle_id, 'p2');
  assert.equal(moved.rec.saved[0].probes, 1);
  const junk = await runTurn({ probeState: { principle_id: 'p1', probes: 1, established: [] }, classify: { principle_id: 'P99', probe_type: 'neither', established: [] } });
  assert.equal(junk.rec.saved[0].principle_id, 'p1', 'a hallucinated id reads as "same principle"');
  assert.equal(junk.rec.saved[0].probes, 2);
  // the counter line is NOT persisted — the transcript holds only the learner turn.
  assert.deepEqual(h.rec.persisted[0].messages, [{ role: 'user', content: 'Begin.' }]);
  // COUNTER-EXAMPLE: accept an unknown principle id and a stable junk id pins the
  // count climbing on one phantom principle for the rest of the scan.
});

// ── the end signal ───────────────────────────────────────────────────────────

test('end signal: the client switches to scoring and scoring fires exactly once', async () => {
  const h = await runTurn({ result: { fullResponse: "That's everything I need.", toolDetected: true, toolInputParsed: {} } });
  assert.ok(h.res.sse.some((e) => e.type === 'phase_transition' && e.to === 'scoring'));
  assert.equal(h.rec.triggered.length, 1);
  assert.deepEqual(h.rec.triggered[0], { sessionId: SID, userId: 'u1', endId: 'end-1' });
  assert.equal(h.res.sse[h.res.sse.length - 1].type, 'done');
  // COUNTER-EXAMPLE: trigger on the client's say-so (or twice: once here and once
  // from a finish click) and a scan is scored on half a transcript or billed twice.
});

test('end signal with a closing problem armed: the problem is posed and scoring waits', async () => {
  const h = await runTurn({
    result: { fullResponse: "That's everything I need.", toolDetected: true, toolInputParsed: {} },
    poseTransfer: async () => ({ problem: 'Closing problem text' }),
  });
  assert.ok(h.res.sse.some((e) => e.type === 'transfer_problem' && e.problem === 'Closing problem text'));
  assert.ok(!h.res.sse.some((e) => e.type === 'phase_transition'));
  assert.equal(h.rec.triggered.length, 0);
  // and a pose that comes back empty falls through to scoring, as before.
  const none = await runTurn({
    result: { fullResponse: 'Done.', toolDetected: true, toolInputParsed: {} },
    poseTransfer: async () => null,
  });
  assert.equal(none.rec.triggered.length, 1);
});

test('no end signal: nothing is scored; the turn is persisted and the stream closes', async () => {
  const h = await runTurn({});
  assert.equal(h.rec.triggered.length, 0);
  assert.equal(h.rec.persisted.length, 1);
  assert.equal(h.rec.persisted[0].fullResponse, 'What would you check first?');
  assert.deepEqual(h.res.sse.map((e) => e.type), ['done']);
});

// ── the two retries ───────────────────────────────────────────────────────────

const LEAKED = (text) => ({ fullResponse: '', toolDetected: false, toolInputParsed: null, suppliedTurn: { matched: 'the technique is', discarded: text } });
const CLEAN = (text) => ({ fullResponse: text, toolDetected: false, toolInputParsed: null, suppliedTurn: null });

test('supplied content: a leaking reply is regenerated ONCE and the second reply is the one sent', async () => {
  const h = await runTurn({ configMode: 'gapfinder', results: [LEAKED('The technique is recursion.'), CLEAN('What happens when n is 0?')] });
  assert.equal(h.rec.model.length, 2, 'exactly one retry');
  // the retry sees what it said and is told why it is being asked again.
  const retryMsgs = h.rec.model[1].messages;
  assert.deepEqual(retryMsgs[retryMsgs.length - 2], { role: 'assistant', content: 'The technique is recursion.' });
  assert.equal(retryMsgs[retryMsgs.length - 1].role, 'user');
  // the retry runs UNGATED, so it can always emit something.
  assert.equal(h.rec.streamTokensArgs[1][4], false);
  assert.equal(h.rec.persisted.length, 1);
  assert.equal(h.rec.persisted[0].fullResponse, 'What happens when n is 0?');
  // A retry that leaks again is still sent: a bad turn beats a dead one.
  const twice = await runTurn({ configMode: 'gapfinder', results: [LEAKED('The technique is recursion.'), CLEAN('The material says it is recursion.')] });
  assert.equal(twice.rec.model.length, 2, 'no second retry');
  assert.equal(twice.rec.persisted[0].fullResponse, 'The material says it is recursion.');
  // COUNTER-EXAMPLE: drop the retry and the learner gets a blank turn where the leak
  // was held back; loop it and one stubborn leak burns calls with no ceiling.
});

test('empty reply: retried ONCE; still empty saves the failed-turn marker, never a blank row', async () => {
  const fixed = await runTurn({ results: [CLEAN(''), CLEAN('Where would you start?')] });
  assert.equal(fixed.rec.model.length, 2, 'exactly one retry');
  assert.equal(fixed.rec.persisted.length, 1);
  assert.equal(fixed.rec.persisted[0].fullResponse, 'Where would you start?');
  const dead = await runTurn({ results: [CLEAN(''), CLEAN('   ')] });
  assert.equal(dead.rec.model.length, 2, 'no second retry');
  assert.ok(dead.rec.persisted.every((r) => String(r.fullResponse).trim()), 'no blank assistant row');
  assert.equal(dead.rec.persisted.length, 1);
  assert.equal(dead.rec.persisted[0].fullResponse, TURN_FAILED_MARKER);
  // A silent close (end signal, no prose) is NOT empty: no retry.
  const close = await runTurn({ results: [{ fullResponse: '', toolDetected: true, toolInputParsed: {} }] });
  assert.equal(close.rec.model.length, 1);
  // COUNTER-EXAMPLE: drop the retry and every blank model reply is a dead pane; retry a
  // silent close and the model re-opens a scan it just ended.
});

// ── structured input (CM-06b, rulings #149-#151) ──────────────────────────────

const gapfinder = require('../../lib/probe/modes/gapfinder/index.js');

// Records what the mode is handed, then runs the real Gap-Finder turn.
function spyOnMode(t) {
  const seen = { takeTurn: [], parseInput: [] };
  const realTake = gapfinder.takeTurn;
  const realParse = gapfinder.parseInput;
  gapfinder.takeTurn = (doors, args) => { seen.takeTurn.push(args); return realTake(doors, args); };
  if (realParse) gapfinder.parseInput = (body) => { seen.parseInput.push(body); return realParse(body); };
  t.after(() => { gapfinder.takeTurn = realTake; gapfinder.parseInput = realParse; });
  return seen;
}

test('given a body with editor text, when a turn runs, then the mode receives it as input.editor', async (t) => {
  const seen = spyOnMode(t);
  const h = await runTurn({ extraBody: { editor: 'def f(n): return n' } });
  assert.equal(seen.takeTurn.length, 1);
  assert.equal(seen.takeTurn[0].input && seen.takeTurn[0].input.editor, 'def f(n): return n');
  // parseInput is handed the body, never the request: no user id rides along.
  assert.equal(seen.parseInput.length, 1);
  assert.ok(!('user_id' in seen.parseInput[0]));
  assert.equal(h.rec.persisted.length, 1);
  // COUNTER-EXAMPLE: read only messages/sessionId/probeMode from the body (today) and
  // the editor never reaches the mode.
});

test('given signal=end, when a turn runs, then the mode receives the signal, not a typed word', async (t) => {
  const seen = spyOnMode(t);
  await runTurn({ extraBody: { signal: 'end' } });
  assert.equal(seen.takeTurn[0].input && seen.takeTurn[0].input.signal, 'end');
  assert.deepEqual(seen.takeTurn[0].history, [{ role: 'user', content: 'Begin.' }],
    'the history is what the page sent: no "end" turn is added');
  // COUNTER-EXAMPLE: turn the button into a chat message ("end") and the model reads a
  // press as something the learner typed.
});

test('given a page that sends neither, when a turn runs, then the mode gets an empty input and the model input is unchanged', async (t) => {
  const seen = spyOnMode(t);
  const plain = await runTurn({ configMode: 'gapfinder' });
  assert.deepEqual(seen.takeTurn[0].input, { editor: null, signal: null });
  const withBoth = await runTurn({ configMode: 'gapfinder', extraBody: { editor: 'x = 1', signal: 'end' } });
  assert.equal(modelInputText(withBoth), modelInputText(plain), 'Gap-Finder ignores the new fields');
  assert.deepEqual(withBoth.rec.persisted, plain.rec.persisted);
  // COUNTER-EXAMPLE: have Gap-Finder append the editor to the model messages and its
  // output moves for every page that starts sending it.
});

test('given a value the mode cannot read, when a turn runs, then it is a 400 before any stream opens', async (t) => {
  spyOnMode(t);
  for (const [extraBody, error] of [
    [{ signal: 'next_idea' }, 'unknown_signal'],
    [{ signal: 7 }, 'unknown_signal'],
    [{ editor: { code: 'x' } }, 'invalid_editor'],
  ]) {
    const h = await runTurn({ extraBody });
    assert.equal(h.res.statusCode, 400, JSON.stringify(extraBody));
    assert.deepEqual(h.res.body, { error });
    assert.equal(h.res.sse.length, 0, 'no stream frame was written');
    assert.equal(h.rec.model.length, 0, 'no model call');
    assert.equal(h.rec.persisted.length, 0);
  }
  // COUNTER-EXAMPLE: validate inside the mode's turn, after the stream opens, and a bad
  // press costs a model call and arrives as an error frame instead of a 400.
});
