// CM-15d — the walking skeleton for challenge mode. Test names: Taylor (2026-10-27).
//
// One canned interview runs through the REAL engine and the REAL policy, with three
// fakes standing in for parts later tickets swap in:
//
//   canned student lines
//        │
//        ▼
//   engine.runTurn (real) ──── ended 'clean' ───► scoreOnce (real) ──► FAKE grade
//        │                                         (≤5 exchanges → not scored)
//        ▼
//   challenge takeTurn  ◄── Taylor writes
//        ├─► decide ──► Jev (MOCK transport: scripted answers)
//        ├─► chooseAction (real, tests/unit/challenge-policy.test.js)
//        ├─► writer + tone check (real; the model behind it is a FAKE that varies its lines)
//        └─► one log row, saved in the interview state (probe_state.log, #162)
//
// These tests check the ARROWS (it ends, it is graded, one row per turn), never what
// is inside a box, so they stay green as each fake is swapped for the real part.
//
// Rulings: #141 (pedagogy picks the mode), #153 (Jev fails loud), #155 (gaps are found
// by the review, not per turn), #156 (a turn changes state at most once).
//
// AUDIT: `outcome.logRow` is a placeholder name for the row takeTurn returns. Taylor
// writes takeTurn's interface; rename here if it says otherwise.
//
// Run: node --test tests/unit/challenge-skeleton.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const engine = require('../../lib/probe/engine.js');
const modes = require('../../lib/probe/modes/index.js');
const { __setJevTransport } = require('../../lib/jev.js');

const SID = 'probe-v2-challenge-skeleton-0001';

// A fixed, hand-written problem (fresh problems are ring 3).
const PROBLEM = {
  title: 'Quiet Stretch',
  statement: 'Given readings, return the length of the longest contiguous stretch whose values sum to at most k.',
  constraints: ['1 <= n <= 100000', '0 <= nums[i] <= 10000'],
  approaches: [{ name: 'sliding window', rung: 'tight' }],
};

// Nine exchanges. Pacing (#164): a stage after Clarify takes 2 student messages, and
// Implement closes only with code in the editor.
//   1 question                  → answered, stays in clarify
//   2 approach                  → clarify → approach (started early); 1st approach message: one more question
//   3 why it works              → 2nd approach message → why & cost
//   4 cost                      → 1st why message: one more question
//   5 cost again                → 2nd → optimize skipped (the approach is tight) → tests
//   6 trace                     → 1st tests message: one more question
//   7 edge cases                → 2nd → implement
//   8 code (editor filled)      → 1st implement message: one more question
//   9 done (editor filled)      → past the last stage: close, interview ends
const SCRIPT = [
  'Can values be negative?',
  'A sliding window works since values are non-negative, so the sum only grows as I extend.',
  'When the sum goes over k I move the left end in until it fits, and keep the best length.',
  'Each index enters and leaves the window once, so O(n) time and O(1) space.',
  'Both pointers only move forward, so it stays linear for n up to 100000.',
  'Trace [1,2,1,0,3] with k=3: the windows grow to [2,1,0] and the answer is 3.',
  'Edge cases: everything too big gives 0, zeros with k=0 still count.',
  'Here is the function, it is in the editor.',
  'Done, that is my solution.',
];
const CODE = 'def longest_quiet(nums, k):\n    best = s = l = 0\n    for r, x in enumerate(nums):\n        s += x\n        while s > k:\n            s -= nums[l]; l += 1\n        best = max(best, r - l + 1)\n    return best';
const codeFor = (i) => (i >= 7 ? CODE : null);
async function play(world, n = SCRIPT.length) {
  let res;
  for (let i = 0; i < n; i += 1) res = await say(world, SCRIPT[i], { code: codeFor(i) });
  return res;
}

// ── MOCK Jev: answers every question in its own type. A line ending in '?' asks the
// interviewer something; every other line is a committed, thought-out stage answer.
function jevAnswers(questions, state) {
  const last = (state.history || []).at(-1);
  const asking = /\?\s*$/.test(String(last && last.content));
  const noul = { asks_interviewer: asking ? 0.9 : 0.1, committed: asking ? 0.1 : 0.9, mid_thought: 0.1, stuck: 0.1, slip: 0.1, thinking_aloud: 0.7 };
  const answers = {};
  for (const [name, q] of Object.entries(questions)) {
    if (q.type === 'noul') answers[name] = { type: 'noul', noul: noul[name] ?? 0.1 };
    else if (q.type === 'choice') answers[name] = { type: 'choice', choice: 'stage_answer', probabilities: {} };
    else answers[name] = { type: 'score', score: 2 };
  }
  return answers;
}

function jevUp(world) {
  return {
    retryDelayMs: 0,
    fetch: async (_url, { body }) => {
      const { questions, state } = JSON.parse(body);
      world.jevCalls += 1;
      return { ok: true, status: 200, text: async () => JSON.stringify({ answers: jevAnswers(questions, state) }) };
    },
  };
}
const jevDown = { retryDelayMs: 0, fetch: async () => { throw new Error('connect ECONNREFUSED'); } };

const OPENERS = ['Alright', 'Sure', 'Okay', 'Mm-hm', 'Go on', 'I see', 'Then', 'Now', 'So', 'Next'];

// ── The fake world: one session, its transcript, its saved state, and the FAKE grade.
function makeWorld() {
  const world = {
    phase: engine.PHASES.ACTIVE, rows: [], state: null, saves: 0, graded: 0, report: null,
    outcomes: [], jevCalls: 0, history: [], modelCalls: [],
  };
  world.scoringDeps = {
    countExchanges: async () => world.rows.length,
    // Same lookup as lib/probe/wiring.js: the mode's own minimum (#163).
    incompleteAtOrBelow: async () => modes.modeFor('challenge').incompleteAtOrBelow,
    setIncomplete: async () => { world.phase = 'probe_v2_incomplete'; },
    getPayload: async () => PROBLEM,
    beginScoring: async () => {
      if (world.phase !== engine.PHASES.ACTIVE) return false;
      world.phase = 'probe_v2_scoring';
      return true;
    },
    getTranscript: async () => world.rows,
    runScorer: async () => { world.graded += 1; return { student_report: 'FAKE GRADE', prof_report: 'FAKE GRADE', principle_gaps: [], lecture_score: null }; },
    markResultsDelayed: async () => {},
    persistReports: async (_sid, report) => { world.report = report; world.phase = 'probe_v2_report'; },
  };
  world.deps = {
    isValidSessionId: (id) => typeof id === 'string' && id.startsWith('probe-v2-'),
    // Stamped `challenge` directly: the skeleton doesn't need CM-04's mint path.
    getSessionMeta: async () => ({ userId: 'u1', phase: world.phase, materialId: 'm1', pedagogy: 'challenge' }),
    getPayload: async () => PROBLEM,
    getProbeConfig: async () => null,
    loadProberPrompt: () => 'UNUSED',
    // FAKE model for the writer: a different opener each call, so the tone check's
    // repeat rule never fires and the canned interview stays one line per turn.
    streamModel: async (system, messages) => {
      world.modelCalls.push({ system, prompt: messages[0].content });
      const line = `${OPENERS[world.modelCalls.length % OPENERS.length]}, walk me through the next part of your thinking.`;
      let sent = false;
      return { read: async () => { if (sent) return null; sent = true; return { type: 'text', text: line }; } };
    },
    streamTokens: async () => { throw new Error('the skeleton never calls the model'); },
    persist: async (row) => { world.rows.push(row); },
    runScoringTrigger: engine.scoreOnce,
    scoringDeps: world.scoringDeps,
    newEndId: () => 'end-1',
    getProbeState: async () => world.state,
    saveProbeState: async (_sid, s) => { world.saves += 1; world.state = s; },
    // Same contract as db.claimProbeTurn / releaseProbeTurn (migration 113).
    claimTurn: async (_sid, id) => { if (world.lastTurnId === id) return false; world.lastTurnId = id; return true; },
    releaseTurn: async (_sid, id) => { if (world.lastTurnId === id) world.lastTurnId = null; },
  };
  return world;
}

function sseRes() {
  return {
    sse: [], statusCode: null,
    writeHead(c) { this.statusCode = c; },
    write(chunk) { const m = /^data: (.*)\n\n$/s.exec(chunk); if (m) this.sse.push(JSON.parse(m[1])); },
    end() {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

// Records every outcome the challenge mode returns, so the test can read the log row
// that rides back with each turn. The engine reads modes.modeFor at call time.
function spyOnChallenge(t, world) {
  const real = modes.modeFor;
  modes.modeFor = (pedagogy) => {
    const mode = real(pedagogy);
    return {
      ...mode,
      takeTurn: async (...args) => { const o = await mode.takeTurn(...args); world.outcomes.push(o); return o; },
    };
  };
  t.after(() => { modes.modeFor = real; });
}

async function settle() { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); }

// One learner message, sent the way the page sends it: the whole history, latest last.
async function say(world, text, { resend = false, code = null, turnId } = {}) {
  if (!resend) world.history.push({ role: 'user', content: text });
  const res = sseRes();
  const quiet = [console.error, console.warn, console.log];
  console.error = console.warn = console.log = () => {};
  try {
    await engine.runTurn({ user_id: 'u1', headers: {}, body: { sessionId: SID, messages: world.history.map((m) => ({ ...m })), editor: code, ...(turnId ? { turnId } : {}) } }, res, world.deps);
  } finally { [console.error, console.warn, console.log] = quiet; }
  await settle();
  const last = world.rows.at(-1);
  if (!resend && last && last.messages.length === world.history.length) world.history.push({ role: 'assistant', content: last.fullResponse });
  return res;
}

async function finish(world) {
  const res = sseRes();
  const quiet = console.error; console.error = () => {};
  try { await engine.finish({ user_id: 'u1', body: { sessionId: SID } }, res, world.deps); }
  finally { console.error = quiet; }
  return res;
}

function setup(t, transport) {
  const world = makeWorld();
  const key = process.env.TYPESAFE_API_KEY;
  process.env.TYPESAFE_API_KEY = 'test-key';
  __setJevTransport(transport === 'down' ? jevDown : jevUp(world));
  spyOnChallenge(t, world);
  t.after(() => { __setJevTransport(null); if (key === undefined) delete process.env.TYPESAFE_API_KEY; else process.env.TYPESAFE_API_KEY = key; });
  return world;
}

const isChallenge = () => assert.ok(modes.MODES.challenge, 'challenge is registered in MODES');

// ── the skeleton ─────────────────────────────────────────────────────────────

test('given the canned 9-turn interview, when it runs to the end, then it ends, a grade is saved, and every turn has one log row', async (t) => {
  isChallenge();
  const world = setup(t, 'up');
  let lastRes;
  lastRes = await play(world);

  assert.ok(lastRes.sse.some((e) => e.type === 'phase_transition' && e.to === 'scoring'), 'the last turn ends the interview');
  assert.equal(world.graded, 1, 'the grade ran once');
  assert.equal(world.report && world.report.student, 'FAKE GRADE', 'and was saved');
  assert.equal(world.outcomes.length, SCRIPT.length, 'one turn per line');
  for (const [i, o] of world.outcomes.entries()) {
    assert.ok(o.logRow && typeof o.logRow === 'object', `turn ${i + 1} returns one log row`);
  }
  assert.equal(world.state.log.length, SCRIPT.length, 'the saved state keeps one row per turn (#162)');
  assert.deepEqual(world.state.log.map((r) => r.at), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  // COUNTER-EXAMPLE: have takeTurn never return ended 'clean' (or end a stage early)
  // and the phase_transition / grade assertions go red.
});

// ── takeTurn's weird cases ──────────────────────────────────────────────────

test('given Jev is down, when the student sends a turn, then the turn fails loud: no reply, no log row, state unchanged so a retry works', async (t) => {
  isChallenge();
  const world = setup(t, 'down');
  const res = await say(world, SCRIPT[1]);

  assert.ok(res.sse.some((e) => e.type === 'error'), 'the student sees an error, not a stand-in reply');
  assert.equal(world.outcomes.length, 0, 'no turn came back, so no log row');
  assert.equal(world.saves, 0, 'state was not touched');

  __setJevTransport(jevUp(world));
  await say(world, SCRIPT[1], { resend: true });
  assert.equal(world.outcomes.length, 1, 'the retry runs the turn');
  // COUNTER-EXAMPLE: catch JevUnavailableError inside takeTurn and fall back to a
  // default decision, and the error / outcomes assertions go red (#153).
});

// Ruling #172 (Taylor 2026-11-03) replaced #163's "graded from 3 messages": someone
// may solve it in one shot, so ONE message is enough to be graded; zero is not.
test('given the student solves it in one message, when the interview ends, then it is graded (#172)', async (t) => {
  isChallenge();
  const world = setup(t, 'up');
  await say(world, 'Sliding window: grow right, shrink left while the sum is over k, keep the best length. Code is in the editor.', { code: CODE });
  const res = await finish(world);

  assert.equal(res.body && res.body.scored, true);
  assert.equal(world.graded, 1, 'the grader ran');
  // COUNTER-EXAMPLE: challenge's incompleteAtOrBelow at 1 or more (it was 2) marks a
  // one-message interview incomplete and the grader never runs.
});

test('given the student sends nothing, when the interview ends, then it is not scored (#172)', async (t) => {
  isChallenge();
  const world = setup(t, 'up');
  const res = await finish(world);

  assert.equal(res.body && res.body.scored, false);
  assert.equal(world.graded, 0, 'the grader never ran');
  assert.equal(world.phase, 'probe_v2_incomplete');
  // COUNTER-EXAMPLE: set challenge's incompleteAtOrBelow below 0 and an empty
  // interview is graded.
});

test('given the student ends the interview after 3 messages, when it ends, then it is still graded (#163)', async (t) => {
  const world = setup(t, 'up');
  await play(world, 3);
  const res = await finish(world);
  assert.equal(res.body && res.body.scored, true);
  assert.equal(world.graded, 1);
  // COUNTER-EXAMPLE: drop incompleteAtOrBelow from the challenge mode and the engine's
  // default (more than 5) marks this interview incomplete.
});

test('given the saved state is missing mid-interview, when the student sends a turn, then it fails loud instead of restarting at Clarify', async (t) => {
  const world = setup(t, 'up');
  await say(world, SCRIPT[0]);
  await say(world, SCRIPT[1]);
  const real = world.deps.getProbeState;
  world.deps.getProbeState = async () => { throw new Error('read blip'); };
  const res = await say(world, SCRIPT[2]);
  assert.ok(res.sse.some((e) => e.type === 'error'), 'the student sees an error');
  assert.equal(world.outcomes.length, 2, 'no turn ran on a fresh state');
  assert.equal(world.state.stage, 1, 'the real state (approach) was not overwritten');

  world.deps.getProbeState = real;
  await say(world, SCRIPT[2], { resend: true });
  assert.equal(world.outcomes.length, 3, 'the resend runs the turn from the real stage');
  assert.equal(world.outcomes[2].logRow.stage, 'approach', 'judged in the stage it was really in');
  // COUNTER-EXAMPLE: drop the state-missing guard in takeTurn and the third turn runs
  // from Clarify, then saves stage 0 over the real stage 2.
});

test('given the same message is sent twice, when the second arrives, then it is ignored: one log row, the stage moves once (#158)', async (t) => {
  const world = setup(t, 'up');
  await say(world, SCRIPT[1], { turnId: 'turn-0001-aaaa' });
  const stateAfterFirst = JSON.stringify(world.state);
  const res = await say(world, SCRIPT[1], { resend: true, turnId: 'turn-0001-aaaa' });

  assert.equal(res.statusCode, 409);
  assert.equal(world.outcomes.length, 1, 'the duplicate did not run a turn');
  assert.equal(JSON.stringify(world.state), stateAfterFirst, 'the stage moved once');
  // COUNTER-EXAMPLE: drop the claim in engine.runTurn and the second copy runs a turn.
});

test('given a turn that failed, when the student resends it with the same id, then it runs (#156)', async (t) => {
  const world = setup(t, 'down');
  await say(world, SCRIPT[1], { turnId: 'turn-0002-bbbb' });
  assert.equal(world.lastTurnId, null, 'the failed turn gave its claim back');
  __setJevTransport(jevUp(world));
  await say(world, SCRIPT[1], { resend: true, turnId: 'turn-0002-bbbb' });
  assert.equal(world.outcomes.length, 1);
  // COUNTER-EXAMPLE: drop the release in the catch and the resend is refused as a duplicate.
});

test('given the interview has ended, when another message arrives, then it is rejected: no new turn, no log row', async (t) => {
  isChallenge();
  const world = setup(t, 'up');
  await play(world);
  const turns = world.outcomes.length;
  const rows = world.rows.length;

  const res = await say(world, 'Wait, one more thing.');
  assert.equal(res.statusCode, 409);
  assert.equal(world.outcomes.length, turns, 'no new turn');
  assert.equal(world.rows.length, rows, 'nothing written');
  // COUNTER-EXAMPLE: drop the engine's phase gate and a turn runs on a graded session.

  // The phase can stay active after the close (a posed closing problem). The mode
  // still refuses: an ended interview takes no more turns.
  world.phase = engine.PHASES.ACTIVE;
  const again = await say(world, 'Wait, one more thing.', { resend: true });
  assert.ok(again.sse.some((e) => e.type === 'error'), 'the mode refuses a turn after the close');
  assert.equal(world.outcomes.length, turns, 'still no new turn');
  // COUNTER-EXAMPLE: delete the `if (iv.over) throw` in takeTurn and a seventh turn runs.
});

// ── #378 / ruling #178: the prober row remembers its principle ────────────────
// The engine tags the turn's ASSISTANT row once the mode's next state names a
// principle. Challenge state names none, so a wrapper adds one here.
function tagWorld(t, principleId) {
  const world = setup(t, 'up');
  world.tags = [];
  let id = 100;
  world.deps.persist = async (row) => {
    world.rows.push(row);
    id += 2;
    return { written: Promise.resolve({ userMessageId: id - 1, assistantMessageId: id }) };
  };
  world.deps.tagTurnPrinciple = async (messageId, p) => { world.tags.push([messageId, p]); return true; };
  if (principleId) {
    const spied = modes.modeFor;
    modes.modeFor = (pedagogy) => {
      const mode = spied(pedagogy);
      return {
        ...mode,
        takeTurn: async (...args) => {
          const o = await mode.takeTurn(...args);
          const next = o.nextState;
          return { ...o, nextState: async () => ({ ...(await next()), principle_id: 'carried-forward', turn_principle_id: principleId }) };
        },
      };
    };
    t.after(() => { modes.modeFor = spied; });
  }
  return world;
}

test('given the mode state names a principle, when a turn ends, then the PROBER row is tagged with it (#378)', async (t) => {
  const world = tagWorld(t, 'u1');
  await say(world, SCRIPT[0]);
  assert.deepEqual(world.tags, [[102, 'u1']], 'the assistant row id, not the learner row');
  // COUNTER-EXAMPLE: tag ids.userMessageId, or drop the tag call from engine.runTurn.
});

test('given the mode state names no principle, when a turn ends, then nothing is tagged', async (t) => {
  const world = tagWorld(t, null);
  await say(world, SCRIPT[0]);
  assert.deepEqual(world.tags, []);
  assert.equal(world.saves, 1, 'the state save still happened');
});
