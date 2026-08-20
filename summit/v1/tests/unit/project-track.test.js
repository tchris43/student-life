// Contract test — the project-vs-standalone discriminator (#305).
//
// WHY THIS IS A CONTRACT TEST AND NOT ORDINARY COVERAGE. isProjectTrackSession is
// about to have four consumers that MUST agree: session routing (skip A1/A2), the
// A4 branch (judge only), the A5 branch (write memory + world_state), and the
// Architect Mode 2 trigger. If any one of them disagrees with the others, the
// result is a session where Agent 1 was skipped but A4 still wrote memory — so A5
// never wrote it either, and the learner's continuity memory is silently missing.
// No error, no failing test, nothing visible until a later session opens without
// the learner's history. This file pins the answer so a future edit to the helper
// cannot quietly change it under those four.
//
// THE INVARIANT: every uncertain or unusual input answers FALSE (standalone).
// False is the safe answer — it routes to the untouched path. True cuts two agents
// out of a live session.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { isProjectTrackSession } = require('../../lib/project-track.js');

// A db stub. `master` is what getProjectMasterGameplan resolves to; pass an Error
// instance to make it reject instead.
function stubDb(master, { enabled = true } = {}) {
  return {
    isEnabled: () => enabled,
    getProjectMasterGameplan: async () => {
      if (master instanceof Error) throw master;
      return master;
    },
  };
}

const MASTER = { scope: 'anything', curriculum: [] };

// --- the positive case: exactly one shape is a project session ---------------

test('a project session with a committed master gameplan IS the project track', async () => {
  // Counter-example: an implementation that returns false whenever it cannot
  // confirm the gameplan's SHAPE would fail here — the discriminator is presence,
  // not validity. Validity is checked at write time, not at routing time.
  const result = await isProjectTrackSession(
    { projectId: 'p1' }, { db: stubDb(MASTER) },
  );
  assert.strictEqual(result, true);
});

// --- the negative cases: everything else -------------------------------------

test('a project whose master gameplan has not been committed is standalone', async () => {
  // Session 1 of a new project: the intake chain still has to run to PRODUCE the
  // master. Cutting A1/A2 here would mean nothing ever authors the gameplan.
  const result = await isProjectTrackSession(
    { projectId: 'p1' }, { db: stubDb(null) },
  );
  assert.strictEqual(result, false);
});

test('a session with no project is standalone', async () => {
  const result = await isProjectTrackSession({}, { db: stubDb(MASTER) });
  assert.strictEqual(result, false);
});

test('no session metadata at all is standalone', async () => {
  // First-use / null-state case. Counter-example: reading `.projectId` off an
  // undefined sessionMeta without the guard would throw here rather than answer.
  assert.strictEqual(await isProjectTrackSession(undefined, { db: stubDb(MASTER) }), false);
  assert.strictEqual(await isProjectTrackSession(null, { db: stubDb(MASTER) }), false);
});

test('standalone-in-project is standalone EVEN WITH a master gameplan', async () => {
  // THE subtle one, and the reason this is not `!!master`. A learner inside a
  // project can declare a topic outside its curriculum; server.js flags that and
  // deliberately runs a full standalone intake. Such a session HAS a gameplan.
  // Counter-example: simplifying the helper to `return !!master` — which reads as
  // obviously correct and matches Scott's one-line description of the test — would
  // open an authored episode about material the learner explicitly stepped away
  // from, in a session that looks completely normal.
  const result = await isProjectTrackSession(
    { projectId: 'p1', bypassProjectCurriculum: true }, { db: stubDb(MASTER) },
  );
  assert.strictEqual(result, false);
});

test('the free-taste and demo variants are standalone', async () => {
  for (const tasteVariant of ['demo', 'why_summit']) {
    const result = await isProjectTrackSession(
      { tasteVariant, projectId: 'p1' }, { db: stubDb(MASTER) },
    );
    assert.strictEqual(result, false, `${tasteVariant} must be standalone`);
  }
});

// --- degradation: an uncertain answer is never `true` -------------------------

test('a database error degrades to standalone, not to project', async () => {
  // Counter-example: a `catch` that rethrows, or one that returns the last known
  // value. Either would let a transient DB blip cut Agent 1 and Agent 2 out of a
  // real session, which is unrecoverable for that session — the learner never gets
  // an intake and Agent 3 opens against a gameplan nobody could load.
  const result = await isProjectTrackSession(
    { projectId: 'p1' }, { db: stubDb(new Error('connection reset')) },
  );
  assert.strictEqual(result, false);
});

test('a disabled or missing database is standalone', async () => {
  assert.strictEqual(
    await isProjectTrackSession({ projectId: 'p1' }, { db: stubDb(MASTER, { enabled: false }) }),
    false,
  );
  assert.strictEqual(await isProjectTrackSession({ projectId: 'p1' }, {}), false);
  assert.strictEqual(await isProjectTrackSession({ projectId: 'p1' }), false);
});
