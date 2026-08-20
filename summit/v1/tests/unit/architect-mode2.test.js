// Contract test — the Architect's post-session episode authoring (#305 step 7).
//
// This is the last link in Scott's chain: A3 close → A4 → A5 → HERE. It runs
// server-side with no learner watching and writes the episode the NEXT session
// opens from, days later. Every failure in it is delayed and invisible at the
// moment it happens — which is why the honest reporting of failure is pinned as
// hard as the happy path.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  runEpisodeAuthoring, buildMode2Messages, EPISODE_TOOL, MAX_RETRIES,
} = require('../../lib/architect-mode2.js');

const MASTER = {
  mastery_archetype: 'master',
  spine: 'a cartographer who cannot see the whole map',
  curriculum: [
    { session_index: 1, units: ['u1'] },
    { session_index: 2, units: ['u2', 'u3'] },
  ],
};

const GOOD_EPISODE = {
  session_index: 2,
  world_episode: 'the flooded archive',
  authored_contents: { archetype: 'master', pinned_path: ['a'] },
  bet_settling_beat: 'at the first flooded shelf',
  close_spec: { form: 'transfer problem', scope: 'this session', rubric: ['names the invariant'] },
  moves: [{ unit_id: 'u2', move: 'let them mis-file once' }],
};

function makeDb(over = {}) {
  const writes = [];
  return {
    writes,
    async getProjectMasterGameplan() { return MASTER; },
    async getProjectWorldState() { return { artifact_stretch: 'ch.3' }; },
    async getMostRecentScoreGaps() { return ['never settled the bet']; },
    async countClosedSessions() { return 1; },
    async setProjectNextEpisode(pid, ep) { writes.push({ pid, ep }); return { updated: true }; },
    ...over,
  };
}

const modelReturning = (input, spy) => async (prompt, messages, tool, opts) => {
  if (spy) spy.push({ prompt, messages, tool, opts });
  return { content: [{ type: 'tool_use', name: 'author_episode', input }] };
};

const DEPS = (db, model) => ({
  db, callModelWithTool: model, sessionId: 's1', draftPrompt: 'MODE 2 PROMPT',
});

// --- the happy path ---------------------------------------------------------

test('a valid episode is written for the NEXT session index', async () => {
  // Counter-example: authoring for `closedCount` instead of closedCount + 1. The
  // Architect would overwrite the episode of the session that just finished, and
  // every next session would open with no episode while episodes piled up unused.
  const db = makeDb();
  const r = await runEpisodeAuthoring('p1', DEPS(db, modelReturning(GOOD_EPISODE)));
  assert.deepStrictEqual(r, { authored: true });
  assert.strictEqual(db.writes.length, 1);
  assert.strictEqual(db.writes[0].ep.session_index, 2);
});

test('Mode 2 is given the world state, carried gaps, and the next curriculum entry', () => {
  // Scott's named inputs. Counter-example: omitting world_state — the whole point
  // of moving authoring after the session is that it reconciles against the world's
  // REAL end state rather than Agent 2's forecast.
  const msgs = buildMode2Messages({
    master: MASTER,
    worldState: { artifact_stretch: 'ch.3' },
    gaps: ['never settled the bet'],
    score: 72,
    nextSessionIndex: 2,
  });
  const body = msgs[0].content;
  assert.ok(body.includes('artifact_stretch'));
  assert.ok(body.includes('never settled the bet'));
  assert.ok(body.includes('"last_session_score": 72'));
  assert.ok(body.includes('"next_session_index": 2'));
});

test('the tool forbids nothing Scott owns but requires what Agent 3 needs', () => {
  // authored_contents stays a loose object on purpose: its inner shape is
  // per-archetype pedagogy. Counter-example: pinning it — a forced tool call that
  // fails validation writes NOTHING, so the first archetype Scott adds would
  // silently stop every project's episodes from being authored.
  const props = EPISODE_TOOL.input_schema.properties;
  assert.strictEqual(props.authored_contents.type, 'object');
  assert.ok(!props.authored_contents.required);
  for (const f of ['session_index', 'world_episode', 'bet_settling_beat', 'close_spec']) {
    assert.ok(EPISODE_TOOL.input_schema.required.includes(f), `${f} must be required`);
  }
});

// --- validation before the write --------------------------------------------

test('an episode referencing a unit outside the curriculum is NEVER written', async () => {
  // THE assertion. Nothing downstream re-checks the episode: Agent 3 reads it days
  // later as its only source for the authored world. A bad one does not fail — it
  // produces a fluent session about the wrong material.
  const db = makeDb();
  const bad = { ...GOOD_EPISODE, moves: [{ unit_id: 'u99', move: 'x' }] };
  const r = await runEpisodeAuthoring('p1', DEPS(db, modelReturning(bad)));
  assert.strictEqual(r.authored, false);
  assert.strictEqual(r.reason, 'authoring_failed');
  assert.strictEqual(db.writes.length, 0, 'nothing persisted');
});

test('a structurally invalid episode is retried, then reported failed', async () => {
  let calls = 0;
  const db = makeDb();
  const model = async () => {
    calls += 1;
    return { content: [{ type: 'tool_use', name: 'author_episode', input: { session_index: 2 } }] };
  };
  const r = await runEpisodeAuthoring('p1', DEPS(db, model));
  assert.strictEqual(r.authored, false);
  assert.strictEqual(calls, MAX_RETRIES + 1, 'retried, not given up on immediately');
});

test('a retry that succeeds after a rejection still writes', async () => {
  // Counter-example: breaking out of the loop on the first invalid candidate. The
  // model recovering on attempt 2 is the normal case a retry exists for.
  let calls = 0;
  const db = makeDb();
  const model = async () => {
    calls += 1;
    return {
      content: [{
        type: 'tool_use',
        name: 'author_episode',
        input: calls === 1 ? { session_index: 2 } : GOOD_EPISODE,
      }],
    };
  };
  const r = await runEpisodeAuthoring('p1', DEPS(db, model));
  assert.strictEqual(r.authored, true);
  assert.strictEqual(db.writes.length, 1);
});

// --- honest failure reporting -----------------------------------------------

test('a missing Mode 2 prompt SKIPS rather than falling back to the design Architect', async () => {
  // The design-time Architect has no Mode 2 and would author something shaped like
  // a curriculum proposal — failing validation on all three attempts, burning three
  // model calls per close to produce nothing.
  const db = makeDb();
  const r = await runEpisodeAuthoring('p1', {
    db, callModelWithTool: modelReturning(GOOD_EPISODE), sessionId: 's1', draftPrompt: null,
  });
  assert.strictEqual(r.authored, false);
  assert.strictEqual(r.reason, 'prompt_not_published');
  assert.strictEqual(db.writes.length, 0);
});

test('a write that does not land is reported, not assumed', async () => {
  // db.setProjectNextEpisode reports failure instead of swallowing it precisely so
  // this branch can exist: a lost episode is not a lost diagnostic, it is the next
  // session having no world.
  const db = makeDb({ async setProjectNextEpisode() { return { updated: false }; } });
  const r = await runEpisodeAuthoring('p1', DEPS(db, modelReturning(GOOD_EPISODE)));
  assert.deepStrictEqual(r, { authored: false, reason: 'write_failed' });
});

test('a project with no master gameplan is skipped', async () => {
  const db = makeDb({ async getProjectMasterGameplan() { return null; } });
  const r = await runEpisodeAuthoring('p1', DEPS(db, modelReturning(GOOD_EPISODE)));
  assert.strictEqual(r.reason, 'no_master_gameplan');
});

test('it NEVER throws, whatever fails', async () => {
  // Its caller is a fire-and-forget chain at the end of a learner's close. An
  // unhandled rejection there surfaces as a crashed background job on a session
  // the learner has already finished.
  const throwing = makeDb({
    async getProjectMasterGameplan() { throw new Error('db down'); },
  });
  await assert.doesNotReject(() => runEpisodeAuthoring('p1', DEPS(throwing, modelReturning(GOOD_EPISODE))));
  const r = await runEpisodeAuthoring('p1', DEPS(throwing, modelReturning(GOOD_EPISODE)));
  assert.strictEqual(r.authored, false);

  await assert.doesNotReject(() => runEpisodeAuthoring(null, {}));
  await assert.doesNotReject(() => runEpisodeAuthoring('p1'));
  const modelThrows = async () => { throw new Error('api down'); };
  const r2 = await runEpisodeAuthoring('p1', DEPS(makeDb(), modelThrows));
  assert.strictEqual(r2.authored, false);
});

test('the call is attributed to its own endpoint for cost tracking', async () => {
  // Mode 2 is a NEW recurring per-close model call. Unattributed, it shows up as
  // unexplained spend against no feature.
  const spy = [];
  await runEpisodeAuthoring('p1', DEPS(makeDb(), modelReturning(GOOD_EPISODE, spy)));
  assert.strictEqual(spy[0].opts.endpoint, 'architect_mode2');
  assert.deepStrictEqual(spy[0].opts.tool_choice, { type: 'tool', name: 'author_episode' });
});
