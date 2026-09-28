// #344 items 4 + 8 — the design session's wiring.
//
// The DECISIONS are tested in probe-design-turn.test.js. These test the things only
// the wiring can get wrong:
//
//  * the tool JSON must NEVER stream to the professor — "never render the JSON" is a
//    rule one layer down, and the obvious streaming loop violates it by forwarding
//    every delta;
//  * a TRUNCATED tool call arrives as unparseable JSON, not as an error, and reading
//    it as "the model chose to keep chatting" loops forever at cost;
//  * a tool-only turn has NO prose, and persisting '' re-sends an empty assistant
//    message that Anthropic rejects — the defect that permanently bricked
//    probe-v2-aff5e753;
//  * publish RE-VALIDATES, because "was valid when displayed" and "is valid now" are
//    different claims once a re-carve can have landed in between.
//
// Run: node --test tests/unit/probe-design-chat.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const chat = require('../../lib/probe-design-chat.js');
const { PHASES } = require('../../lib/probe-design-session.js');

// ── a fake SSE response ──────────────────────────────────────────────
function fakeRes() {
  const events = [];
  return {
    events,
    statusCode: null,
    headers: null,
    writeHead(code, h) { this.statusCode = code; this.headers = h; },
    write(chunk) {
      const m = /^data: (.*)\n\n$/s.exec(chunk);
      if (m) events.push(JSON.parse(m[1]));
      return true;
    },
    end() { this.ended = true; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

// A model TURN over these Anthropic events, opened through the REAL border
// (lib/model-stream.js) — consumeTurn reads turns since 2026-09-26. The helpers below
// write events without block indexes or content_block_stop, so this numbers each
// block and closes it where the next one opens (and at the end), the way Anthropic
// frames a turn. Real-SDK versions of these streams: tests/contracts/.
const { openTurn } = require('../../lib/model-stream.js');
function streamOf(parts) {
  const framed = [];
  let index = -1;
  const close = () => { if (index >= 0) framed.push({ type: 'content_block_stop', index }); };
  for (const p of parts) {
    if (p.type === 'content_block_start') { close(); index += 1; framed.push({ ...p, index }); }
    else if (p.type === 'content_block_delta') {
      if (index < 0) { index = 0; framed.push({ type: 'content_block_start', index, content_block: { type: 'text' } }); }
      framed.push({ ...p, index });
    } else framed.push(p);
  }
  close();
  const enc = new TextEncoder();
  return openTurn({
    toReadableStream: () => new ReadableStream({
      start(c) { for (const e of framed) c.enqueue(enc.encode(`${JSON.stringify(e)}
`)); c.close(); },
    }),
  });
}

const textDelta = (t) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } });
const toolStart = (name) => ({ type: 'content_block_start', content_block: { type: 'tool_use', name } });
const jsonDelta = (j) => ({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: j } });

// ── consumeTurn ──────────────────────────────────────────────────────

test('prose streams to the professor as it arrives', async () => {
  const res = fakeRes();
  const out = await chat.consumeTurn(streamOf([textDelta('How long '), textDelta('do you have?')]), res);
  assert.equal(out.prose, 'How long do you have?');
  assert.deepEqual(res.events.map((e) => e.text), ['How long ', 'do you have?']);
});

test('THE TOOL JSON NEVER REACHES THE PROFESSOR', async () => {
  // The obvious streaming loop forwards every delta, which would stream a scan plan
  // to the screen as raw JSON — the "never render the JSON" rule, violated by the
  // transport rather than by the renderer.
  const res = fakeRes();
  const out = await chat.consumeTurn(
    streamOf([toolStart('propose_scan'), jsonDelta('{"probe_mode":'), jsonDelta('"gapfinder"}')]),
    res,
  );
  assert.deepEqual(out.toolInput, { probe_mode: 'gapfinder' });
  assert.equal(res.events.length, 0, 'not one byte of tool JSON may be written to the stream');
});

test('a TRUNCATED tool call is distinguishable from no tool call', async () => {
  // Truncation arrives as unparseable JSON. Reporting it as "no tool" makes it look
  // like a model that chose to keep chatting, and the session loops at cost.
  const res = fakeRes();
  const out = await chat.consumeTurn(
    streamOf([toolStart('propose_scan'), jsonDelta('{"probe_mode":"gapfin')]),
    res,
  );
  assert.equal(out.toolInput, null);
  assert.equal(out.toolJsonSeen, true, 'the caller needs to tell truncation from silence');
});

test('a turn with neither prose nor a tool reports both empty', async () => {
  const out = await chat.consumeTurn(streamOf([]), fakeRes());
  assert.equal(out.prose, '');
  assert.equal(out.toolName, null);
  assert.equal(out.toolJsonSeen, false);
});

test('stop_reason is carried out for the truncation log', async () => {
  const out = await chat.consumeTurn(
    streamOf([textDelta('x'), { type: 'message_delta', delta: { stop_reason: 'max_tokens' } }]),
    fakeRes(),
  );
  assert.equal(out.stopReason, 'max_tokens');
});

// ── the Architect's context ──────────────────────────────────────────

test('the Architect gets the carve and what Intake settled, and is told not to re-derive', () => {
  const ctx = chat.buildArchitectContext(
    { decomposition: [{ unit_id: 'u1', label: 'Hashing' }] },
    { designSettled: { probe_mode: 'gapfinder', minutes_estimate: 15 } },
  );
  assert.ok(ctx.includes('Hashing'));
  assert.ok(ctx.includes('gapfinder'));
  assert.ok(/never to re-derive/i.test(ctx), "Scott's ownership zones, stated to the model");
  assert.ok(/do not re-open it/i.test(ctx));
});

test('with nothing settled the Architect section is omitted, not left empty', () => {
  const ctx = chat.buildArchitectContext({ decomposition: [] }, null);
  assert.equal(ctx.includes('WHAT THE PROFESSOR SETTLED'), false);
});

// ── the intake tool ──────────────────────────────────────────────────

test('intake_complete settles exactly two things, and notes', () => {
  const s = chat.INTAKE_COMPLETE_TOOL.input_schema;
  assert.deepEqual(s.required, ['probe_mode', 'coverage', 'minutes_estimate']);
  assert.deepEqual(s.properties.probe_mode.enum, ['gapfinder', 'pretest', 'prober']);
  // "we have not covered condition variables yet" is the third drop ground and it
  // arrives through this field or not at all.
  assert.ok(s.properties.notes, 'what the professor volunteered has to survive the handoff');
});

test('the phase maps agree with each other', () => {
  for (const phase of [PHASES.INTAKE, PHASES.ARCHITECT]) {
    assert.ok(chat.AGENT_BY_PHASE[phase], `no agent label for ${phase}`);
    assert.ok(chat.PROMPT_BY_PHASE[phase], `no prompt for ${phase}`);
  }
  assert.equal(chat.AGENT_BY_PHASE[PHASES.CLOSED], undefined, 'a closed session has no speaker');
});

// ── the handler ──────────────────────────────────────────────────────

function baseDeps(over = {}) {
  return {
    isValidSessionId: () => true,
    loadPrompt: () => 'SYSTEM PROMPT',
    logger: { warn() {}, error() {}, log() {} },
    db: {
      getSessionMeta: async () => null,
      mintProbeDesignSession: async () => true,
      updateSessionPhase: async () => true,
      recordChatExchange: async () => true,
      getProbeMaterialConfig: async () => ({
        payload: { decomposition: [], depth_target: 'd' }, status: 'ready', probeConfig: {}, title: 'M',
      }),
      setProbeConfig: async () => true,
      publishProbeMaterial: async () => true,
      // The scoped re-carve reads the source through its OWN narrow db call rather
      // than off the material -- getProbeMaterialConfig returns hasSourceText, a
      // boolean, because its result is what the /payload endpoint ships to a browser.
      getProbeMaterialSourceText: async () => 'SOURCE TEXT',
      replaceProbePayload: async () => true,
    },
    streamModel: async () => streamOf([textDelta('How long do you have?')]),
    ...over,
  };
}
const REQ = (body = {}) => ({ user_id: 'prof1', body: { sessionId: 's1', materialId: 'm1', ...body } });

test('an unauthenticated caller is refused before anything opens', async () => {
  const res = fakeRes();
  await chat.handleProbeDesignChat({ user_id: null, body: {} }, res, baseDeps());
  assert.equal(res.statusCode, 401);
});

test('a session in someone else\'s phase is a 409, not a silent no-op', async () => {
  // A client that routed here by mistake has to find out.
  const deps = baseDeps({ db: { ...baseDeps().db, getSessionMeta: async () => ({ phase: 'probe_v2_active', materialId: 'm1' }) } });
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ(), res, deps);
  assert.equal(res.statusCode, 409);
});

test('an unpublished prompt is reported plainly, not streamed as an empty turn', async () => {
  const deps = baseDeps({ loadPrompt: () => null });
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ(), res, deps);
  const err = res.events.find((e) => e.type === 'error');
  assert.equal(err.error, 'prompt_not_published');
  assert.equal(err.agent, 'agent_probe_intake');
});

test('the first turn mints the session with a PHASE and a MATERIAL', async () => {
  // Both fields are what make the row findable again. insertSessionStub accepts
  // NEITHER and silently drops them, so the session landed with the table's default
  // phase and the dispatch — which routes on phase — never recognised it. The
  // professor's second turn fell through to a path with no project and Anthropic
  // answered "messages: at least one message is required" from three layers away.
  //
  // The old version of this test asserted the same two fields on insertSessionStub
  // and passed, because the mock accepted anything. A mock will agree with any
  // signature you invent; that is the whole failure mode.
  let minted = null;
  const deps = baseDeps();
  deps.db.mintProbeDesignSession = async (a) => { minted = a; return true; };
  await chat.handleProbeDesignChat(REQ(), fakeRes(), deps);
  assert.equal(minted.phase, PHASES.INTAKE);
  assert.equal(minted.materialId, 'm1');
});

test('the mint call matches db.mintProbeDesignSession real signature', async () => {
  // Pinned against db.js itself, not a remembered string — the same guard the persist
  // needed after userMessage/assistantMessage silently wrote NULLs.
  let minted = null;
  const deps = baseDeps();
  deps.db.mintProbeDesignSession = async (a) => { minted = a; return true; };
  await chat.handleProbeDesignChat(REQ(), fakeRes(), deps);
  const dbSource = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'db.js'), 'utf8');
  const sig = dbSource.slice(dbSource.indexOf('async function mintProbeDesignSession({'));
  const fields = sig.slice(0, sig.indexOf('}'));
  for (const key of Object.keys(minted)) {
    assert.ok(fields.includes(key), `mintProbeDesignSession does not accept "${key}" — it would be dropped`);
  }
});

test('intake_complete advances the phase and says so on the wire', async () => {
  const deps = baseDeps({
    streamModel: async () => streamOf([toolStart('intake_complete'), jsonDelta('{"probe_mode":"gapfinder","coverage":"load_bearing","minutes_estimate":15}')]),
  });
  let movedTo = null;
  deps.db.updateSessionPhase = async ({ phase }) => { movedTo = phase; return true; };
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ(), res, deps);
  assert.equal(movedTo, PHASES.ARCHITECT);
  assert.ok(res.events.some((e) => e.type === 'phase' && e.phase === PHASES.ARCHITECT));
});

test('a TOOL-ONLY turn never persists an empty assistant message', async () => {
  // Storing '' re-sends an empty assistant message on the next turn, which Anthropic
  // rejects — the defect that bricked probe-v2-aff5e753 permanently.
  // Collect ALL writes: settling the Intake now chains straight into an Architect
  // pass, so this turn persists twice and asserting on "the last one" would silently
  // start testing the Architect instead.
  const recorded = [];
  const deps = baseDeps({
    streamModel: async () => streamOf([toolStart('intake_complete'), jsonDelta('{"probe_mode":"gapfinder","coverage":"load_bearing","minutes_estimate":15}')]),
  });
  deps.db.recordChatExchange = async (a) => { recorded.push(a); return true; };
  await chat.handleProbeDesignChat(REQ({ messages: [{ role: 'user', content: '15 minutes' }] }), fakeRes(), deps);
  const intake = recorded.find((r) => r.agent === 'probe_intake');
  assert.ok(intake, 'the Intake turn must be written down');
  assert.ok(intake.assistantContent.trim().length > 0);
  for (const r of recorded) {
    assert.ok(r.assistantContent.trim().length > 0, `${r.agent} persisted an empty assistant message`);
  }
});

test('the persist uses the field names db._writeExchange actually reads', async () => {
  // THIS TEST EXISTS BECAUSE THE ONE ABOVE PASSED WHILE PRODUCTION WAS BROKEN.
  // It asserted `assistantMessage`, which is what the handler was WRONGLY sending —
  // so a test and a bug agreed with each other. The real contract is
  // userContent/assistantContent, and sending the wrong names wrote NULL into a NOT
  // NULL column. recordChatExchange is fire-and-forget, so the only trace was one
  // [PERSIST-FAILURE] line: the whole design session would have run with no
  // transcript and nothing on screen saying so.
  //
  // Pinned against db's own signature rather than a remembered string.
  let recorded = null;
  const deps = baseDeps();
  deps.db.recordChatExchange = async (a) => { recorded = a; return true; };
  await chat.handleProbeDesignChat(REQ({ messages: [{ role: 'user', content: 'hi' }] }), fakeRes(), deps);

  const dbSource = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'db.js'), 'utf8');
  const sig = dbSource.slice(dbSource.indexOf('async function _writeExchange({'));
  const fields = sig.slice(0, sig.indexOf('}'));
  for (const key of Object.keys(recorded)) {
    assert.ok(fields.includes(key), `db._writeExchange does not read "${key}" — it would be dropped silently`);
  }
  assert.ok(fields.includes('userContent') && fields.includes('assistantContent'));
});

test('a truncated tool call surfaces as truncation, not as more conversation', async () => {
  const deps = baseDeps({
    streamModel: async () => streamOf([toolStart('intake_complete'), jsonDelta('{"probe_mode":"gapfin')]),
  });
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ(), res, deps);
  assert.ok(res.events.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
});

test('a confirmation on a session with no stored plan refuses rather than publishing', async () => {
  let published = false;
  const deps = baseDeps({
    db: {
      ...baseDeps().db,
      getSessionMeta: async () => ({ phase: PHASES.ARCHITECT, materialId: 'm1' }),
      publishProbeMaterial: async () => { published = true; return true; },
    },
  });
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ({ reply: 'yes' }), res, deps);
  assert.equal(published, false);
  assert.ok(res.events.some((e) => e.type === 'error' && e.error === 'no_plan_to_publish'));
});

test('PUBLISH RE-VALIDATES — a plan that has gone stale is refused', async () => {
  // It was valid when displayed. A re-carve since then can have removed the units it
  // names, and publishing on the strength of the earlier check would ship a probe
  // that opens on nothing.
  let published = false;
  const stalePlan = {
    scope: 's', probe_mode: 'gapfinder',
    budget: { coverage: 'load_bearing', minutes_estimate: 10, principles_in_scan: 3 },
    scan: [{ unit_id: 'gone1', order: 1, leverage: 9 }, { unit_id: 'gone2', order: 2, leverage: 5 }, { unit_id: 'gone3', order: 3, leverage: 1 }],
    completion: { model: 'single-scan' },
  };
  const deps = baseDeps({
    db: {
      ...baseDeps().db,
      getSessionMeta: async () => ({ phase: PHASES.ARCHITECT, materialId: 'm1' }),
      getProbeMaterialConfig: async () => ({
        payload: { decomposition: [{ unit_id: 'u1', label: 'x' }], depth_target: 'd' },
        status: 'ready',
        probeConfig: { pending_scan_plan: stalePlan },
      }),
      publishProbeMaterial: async () => { published = true; return true; },
    },
  });
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ({ reply: 'yes' }), res, deps);
  assert.equal(published, false, 'a stale plan must never publish');
  assert.ok(res.events.some((e) => e.type === 'error' && e.error === 'plan_no_longer_valid'));
});

test('a correction does NOT publish — it runs another Architect pass', async () => {
  let published = false;
  const deps = baseDeps({
    db: {
      ...baseDeps().db,
      getSessionMeta: async () => ({ phase: PHASES.ARCHITECT, materialId: 'm1' }),
      publishProbeMaterial: async () => { published = true; return true; },
    },
  });
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ({ reply: 'drop the last one, I have not taught it' }), res, deps);
  assert.equal(published, false);
});

test('a handler throw becomes a clean SSE error, never an unhandled rejection', async () => {
  const deps = baseDeps({ streamModel: async () => { throw new Error('provider down'); } });
  const res = fakeRes();
  await assert.doesNotReject(() => chat.handleProbeDesignChat(REQ(), res, deps));
  assert.ok(res.events.some((e) => e.type === 'error' && e.error === 'handler_failed'));
});

// ── the gap the mocks hid ────────────────────────────────────────────
// publishFromSession reads probeConfig.pending_scan_plan, and for a while NOTHING in
// the system wrote it — every confirmation would have answered "no plan to publish".
// The unit tests passed anyway, because the database was a mock that never had to
// carry state between two requests. These are the assertions that would have caught
// it: the confirm arrives on a LATER request, so the plan has to outlive this one.

const VALID_CARVE = {
  depth_target: 'd',
  decomposition: ['u1', 'u2', 'u3'].map((id) => ({
    unit_id: id, label: 'P ' + id, depends_on: [], open_question: 'q', scoring_n: 1,
    scoring_path: [{ step_key: id + '_s', kind: 'derivable', element: 'e', prompt: 'p', canonical: 'c', builds_on: [] }],
    leaves: [], seed: { problem: 'x', answer: 'a', rubric: 'r', extensions: [] },
  })),
};
const VALID_PLAN = {
  scope: 's', probe_mode: 'gapfinder',
  budget: { coverage: 'every_principle', minutes_estimate: 11, principles_in_scan: 3 },
  scan: [
    { unit_id: 'u1', order: 1, leverage: 9 },
    { unit_id: 'u2', order: 2, leverage: 5 },
    { unit_id: 'u3', order: 3, leverage: 1 },
  ],
  out_of_budget_units: [], dropped_units: [], completion: { model: 'single-scan' },
};

test('a displayed plan is STASHED so a later confirm can find it', async () => {
  let written = null;
  const deps = baseDeps({
    streamModel: async () => streamOf([toolStart('propose_scan'), jsonDelta(JSON.stringify(VALID_PLAN))]),
  });
  deps.db.getSessionMeta = async () => ({ phase: PHASES.ARCHITECT, materialId: 'm1' });
  deps.db.getProbeMaterialConfig = async () => ({ payload: VALID_CARVE, status: 'ready', probeConfig: { mode: 'gapfinder' } });
  deps.db.setProbeConfig = async (_m, _u, cfg) => { written = cfg; return true; };
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ(), res, deps);
  assert.ok(written, 'the plan must be persisted, not just streamed');
  assert.deepEqual(written.pending_scan_plan.scan.map((e) => e.unit_id), ['u1', 'u2', 'u3']);
  assert.equal(written.mode, 'gapfinder', 'and the rest of the config survives');
  assert.ok(res.events.some((e) => e.type === 'plan'));
});

test('a stash that fails still shows the plan — losing the turn is worse', async () => {
  const deps = baseDeps({
    streamModel: async () => streamOf([toolStart('propose_scan'), jsonDelta(JSON.stringify(VALID_PLAN))]),
  });
  deps.db.getSessionMeta = async () => ({ phase: PHASES.ARCHITECT, materialId: 'm1' });
  deps.db.getProbeMaterialConfig = async () => ({ payload: VALID_CARVE, status: 'ready', probeConfig: {} });
  deps.db.setProbeConfig = async () => { throw new Error('db down'); };
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ(), res, deps);
  assert.ok(res.events.some((e) => e.type === 'plan'), 'the professor still sees it');
});

test('the full round trip: display, stash, confirm, publish', async () => {
  // The one that proves the two halves actually meet. Turn 1 stashes; turn 2 reads
  // the stash back out of the "database" and publishes.
  let stored = { mode: 'gapfinder' };
  let published = false;
  let closed = null;
  const deps = baseDeps({
    streamModel: async () => streamOf([toolStart('propose_scan'), jsonDelta(JSON.stringify(VALID_PLAN))]),
  });
  deps.db.getSessionMeta = async () => ({ phase: PHASES.ARCHITECT, materialId: 'm1' });
  deps.db.getProbeMaterialConfig = async () => ({ payload: VALID_CARVE, status: 'ready', probeConfig: stored });
  deps.db.setProbeConfig = async (_m, _u, cfg) => { stored = cfg; return true; };
  deps.db.publishProbeMaterial = async () => { published = true; return true; };
  deps.db.updateSessionPhase = async ({ phase }) => { closed = phase; return true; };

  await chat.handleProbeDesignChat(REQ(), fakeRes(), deps);            // turn 1: display
  const res2 = fakeRes();
  await chat.handleProbeDesignChat(REQ({ reply: 'yes' }), res2, deps); // turn 2: confirm

  assert.equal(published, true);
  assert.equal(closed, PHASES.CLOSED);
  assert.ok(res2.events.some((e) => e.type === 'published' && e.materialId === 'm1'));
  // The legacy projections landed, and `pending` is gone now that it is confirmed.
  assert.equal(stored.mode, 'gapfinder');
  assert.equal(stored.gapfinder_target_areas, 3);
  assert.equal('pending_scan_plan' in stored, false, 'a confirmed plan is not still pending');
  assert.deepEqual(stored.scan_plan.scan.map((e) => e.unit_id), ['u1', 'u2', 'u3']);
});

// ── the dispatch bug (2026-09-01) ────────────────────────────────────
// The route guard required an EXISTING session, and its own comment said "the
// session is minted by this handler's own first turn" — which the guard made
// impossible. A first turn fell past it into the project block, which has no
// projectId on a probe, and reached Anthropic with an empty message array:
// 400 "messages: at least one message is required".
//
// Every unit test passed. They all called the handler DIRECTLY, so none of them ever
// went through the dispatch that was broken. These pin the handler's half of the
// contract — that a first turn is a thing it can serve — and the counter-example is
// stated for the routing half, which only a live request exercises.

test('the handler serves a FIRST turn — there is no session to route on yet', async () => {
  // The dispatch cannot wait for a session that only this call creates.
  let minted = null;
  const deps = baseDeps();
  deps.db.getSessionMeta = async () => null;      // no session: this IS the first turn
  deps.db.mintProbeDesignSession = async (a) => { minted = a; return true; };
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ(), res, deps);
  assert.ok(minted, 'a first turn must mint its own session');
  assert.equal(minted.phase, PHASES.INTAKE);
  assert.ok(res.events.some((e) => e.type === 'delta'), 'and produce a turn, not an error');
});

test('a first turn always sends the model at least one message', async () => {
  // The exact 400 the dispatch bug produced. Asserted at the handler so a future
  // refactor that empties the context is caught here rather than by a professor.
  let sent = null;
  const deps = baseDeps({ streamModel: async (_sys, msgs) => { sent = msgs; return streamOf([textDelta('hi')]); } });
  await chat.handleProbeDesignChat(REQ(), fakeRes(), deps);
  assert.ok(Array.isArray(sent) && sent.length >= 1, 'messages: at least one message is required');
  assert.equal(sent[0].role, 'user');
  assert.ok(sent[0].content.length > 0);
});

test('a first turn with NO client messages still carries the carve context', async () => {
  // The professor has not typed anything yet — the opening context is the whole
  // message list, and it is what makes the turn legal.
  let sent = null;
  const deps = baseDeps({ streamModel: async (_sys, msgs) => { sent = msgs; return streamOf([textDelta('hi')]); } });
  await chat.handleProbeDesignChat({ user_id: 'p', body: { sessionId: 's1', materialId: 'm1' } }, fakeRes(), deps);
  assert.equal(sent.length, 1);
  assert.ok(/Principles:/.test(sent[0].content));
});

// ── the dead end (found by driving it, 2026-09-01) ───────────────────
// The professor clicked "a map of the class", the dots ran for a second, and the
// screen went quiet. No error, no server log — because nothing had FAILED. The
// handler advanced the phase, emitted `phase`, and ended the turn, and nothing spoke
// next. There is no professor input between the Intake settling and the Architect
// compiling, so he was left looking at a finished-looking conversation that needed a
// message to un-stick it.
//
// The client comment said "the Architect speaks next" — the intent, not the
// behaviour. Two comments in this feature have now described a thing the code did not
// do; both read fine.

test('settling the Intake runs the ARCHITECT in the same turn', async () => {
  let call = 0;
  const deps = baseDeps({
    streamModel: async () => {
      call += 1;
      if (call === 1) {
        return streamOf([toolStart('intake_complete'),
          jsonDelta('{"probe_mode":"gapfinder","coverage":"every_principle","minutes_estimate":11}')]);
      }
      return streamOf([toolStart('propose_scan'), jsonDelta(JSON.stringify(VALID_PLAN))]);
    },
  });
  deps.db.getProbeMaterialConfig = async () => ({ payload: VALID_CARVE, status: 'ready', probeConfig: {} });
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ(), res, deps);

  assert.equal(call, 2, 'the Architect must run without waiting for another message');
  assert.ok(res.events.some((e) => e.type === 'plan'), 'and the professor must end the turn holding a plan');
});

test("what the Intake settled reaches the Architect, not an empty context", async () => {
  let architectSaw = null;
  let call = 0;
  const deps = baseDeps({
    streamModel: async (_sys, msgs) => {
      call += 1;
      if (call === 1) {
        return streamOf([toolStart('intake_complete'),
          jsonDelta('{"probe_mode":"gapfinder","coverage":"top_structure","minutes_estimate":11,"notes":"we have not covered resizing"}')]);
      }
      architectSaw = msgs[0].content;
      return streamOf([toolStart('propose_scan'), jsonDelta(JSON.stringify(VALID_PLAN))]);
    },
  });
  deps.db.getProbeMaterialConfig = async () => ({ payload: VALID_CARVE, status: 'ready', probeConfig: {} });
  await chat.handleProbeDesignChat(REQ(), fakeRes(), deps);
  assert.ok(architectSaw.includes('top_structure'));
  // The third drop ground arrives through `notes` or not at all — an Architect that
  // never hears "we have not covered resizing" cannot mark it skipped.
  assert.ok(architectSaw.includes('we have not covered resizing'));
});

test('the settled intake is stashed so a RESUMED session still has it', async () => {
  const writes = [];
  let call = 0;
  const deps = baseDeps({
    streamModel: async () => {
      call += 1;
      if (call === 1) {
        return streamOf([toolStart('intake_complete'),
          jsonDelta('{"probe_mode":"gapfinder","coverage":"every_principle","minutes_estimate":11}')]);
      }
      return streamOf([toolStart('propose_scan'), jsonDelta(JSON.stringify(VALID_PLAN))]);
    },
  });
  deps.db.getProbeMaterialConfig = async () => ({ payload: VALID_CARVE, status: 'ready', probeConfig: {} });
  deps.db.setProbeConfig = async (_m, _u, cfg) => { writes.push(cfg); return true; };
  await chat.handleProbeDesignChat(REQ(), fakeRes(), deps);
  assert.ok(writes.some((w) => w.pending_intake && w.pending_intake.probe_mode === 'gapfinder'),
    'a closed tab must not lose the door the professor chose');
});

test('an Architect that fails after a good Intake reports it, rather than going quiet', async () => {
  // The failure shape that produced the original dead end: the turn must never end
  // with the professor holding nothing and no explanation.
  let call = 0;
  const deps = baseDeps({
    streamModel: async () => {
      call += 1;
      if (call === 1) {
        return streamOf([toolStart('intake_complete'),
          jsonDelta('{"probe_mode":"gapfinder","coverage":"every_principle","minutes_estimate":11}')]);
      }
      return streamOf([]);   // the Architect says nothing at all
    },
  });
  deps.db.getProbeMaterialConfig = async () => ({ payload: VALID_CARVE, status: 'ready', probeConfig: {} });
  const res = fakeRes();
  await chat.handleProbeDesignChat(REQ(), res, deps);
  assert.ok(res.events.some((e) => e.type === 'retry'), 'silence must surface as something');
});

// ── the guard for the bug class that kept recurring ──────────────────
// FOUR times in this feature I called a db function with a name or an argument list
// that did not exist, and nothing complained:
//
//   recordChatExchange   userMessage/assistantMessage   -> NULL into a NOT NULL column
//   insertSessionStub    phase/materialId               -> silently dropped
//   setSessionPhase      does not exist at all          -> handler_failed, mid-chain
//
// Every one passed its unit tests, because a mock answers to any name you invent. The
// database does not, and each one surfaced only when a human clicked the button.
//
// This walks the handler's source for `deps.db.<name>` and checks each against db.js's
// real exports. It is a crude test and it would have caught three of the four.

test('every db function the handler calls actually exists on db.js', () => {
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'lib', 'probe-design-chat.js'), 'utf8');
  const called = [...new Set([...src.matchAll(/deps\.db\.([A-Za-z0-9_]+)/g)].map((m) => m[1]))];
  assert.ok(called.length >= 5, `expected to find db calls, found ${called.length}`);

  const db = require('../../db.js');
  const missing = called.filter((name) => typeof db[name] !== 'function');
  assert.deepEqual(missing, [], `db.js exports no such function(s): ${missing.join(', ')}`);
});

test('the mocked db in these tests covers every function the handler calls', () => {
  // The other half of the same trap: a test mock that is MISSING a function fails
  // loudly, but one that has EXTRA functions the handler never calls hides the fact
  // that a call site was renamed. This pins the two lists together.
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'lib', 'probe-design-chat.js'), 'utf8');
  const called = [...new Set([...src.matchAll(/deps\.db\.([A-Za-z0-9_]+)/g)].map((m) => m[1]))];
  const mocked = Object.keys(baseDeps().db);
  const uncovered = called.filter((n) => !mocked.includes(n));
  assert.deepEqual(uncovered, [], `these tests never exercise: ${uncovered.join(', ')}`);
});

// ── the budget buttons are offered ONCE ──────────────────────────────
// THE BUG: they were emitted on every intake turn after the first, so a professor who
// picked "14 minutes" and was then asked a follow-up saw the same two minute-buttons
// sitting under a question they do not answer. Clicking one re-sends a budget he had
// already settled, and the model has to reconcile two answers to one question.
//
// Counter-example: delete the `!messages.some(...)` guard and the second test fails.

// baseDeps carves NOTHING, and an empty carve honestly offers an empty menu -- so
// these two need a carve with enough nodes for the tiers to differ.
const CARVED = (over = {}) => {
  const d = baseDeps(over);
  d.db.getProbeMaterialConfig = async () => ({
    payload: {
      decomposition: Array.from({ length: 8 }, (_, i) => ({ unit_id: `u${i + 1}`, label: `P${i + 1}`, leaves: [] })),
      depth_target: 'd',
    },
    status: 'ready', probeConfig: {}, title: 'M',
  });
  return d;
};

test('the budget menu is offered on a turn where nothing has answered it', async () => {
  const res = fakeRes();
  const deps = CARVED();
  await chat.handleProbeDesignChat(REQ({ messages: [{ role: 'user', content: 'a map of the class' }] }), res, deps);
  const c = res.events.find((e) => e.type === 'choices');
  assert.ok(c, 'the budget has to be offered at least once');
  assert.equal(c.kind, 'budget');
  assert.ok(c.options.length > 1, 'one option is not a choice');
  // The send string IS the contract the "already answered" test reads back.
  assert.match(c.options[0].send, /^\d+ minutes — /);
});

test('the budget menu is NOT offered again once he has answered it', async () => {
  const res = fakeRes();
  const deps = CARVED();
  await chat.handleProbeDesignChat(REQ({
    messages: [
      { role: 'user', content: 'a map of the class' },
      { role: 'assistant', content: 'How long do you have?' },
      { role: 'user', content: '14 minutes — the principles the rest of the material sits on' },
      { role: 'assistant', content: 'Which of these have you taught?' },
    ],
  }), res, deps);
  assert.equal(res.events.some((e) => e.type === 'choices'), false,
    'a settled budget must not be re-offered under a different question');
});
