// =====================================================================
// fluency-rep-idempotency.test.js — #271, one production = one rep
// =====================================================================
// THE BUG. The drill writes reps and THEN saves its bookmark. If the stream dies
// between those two writes the bookmark never advanced — and the UI invites the
// learner to resend ("Something went wrong — try sending again"). The resend
// replays the same turn from the same prior state and produces the same rep, and
// fluency_reps had no dedupe key, so it landed twice.
//
// WHY IT IS WORTH THIS MANY ASSERTIONS. Every consolidation curve, queue priority
// and provenance claim reads fluency_reps. A duplicated rep does not throw, does
// not look wrong in the row, and does not surface anywhere — it just tells the
// system the learner knows something better than they do, so the spacing schedule
// stops asking for it. Silent, and it degrades the one thing the drill is for.
//
// WHAT MADE A KEY POSSIBLE. #271 says neither candidate seam was designed, because
// it was written against the LLM drill where a replay was a fresh model call with
// nothing stable to key on. #283 replaced that with a PURE state machine carrying
// a monotonic turn — so a replay now reproduces the same turn number by
// construction. These tests pin the two halves of that: the machine must stamp the
// ENTRY turn, and the db write must collapse on it.

const test = require('node:test');
const assert = require('node:assert');
const { step, hydrate } = require('../../lib/fluency-drill-machine.js');
const db = require('../../db.js');

const QUEUE = [
  { id: 'n1', nodeKey: 'lf_a', label: 'cue A', canonicalText: 'answer a', kind: 'recall' },
  { id: 'n2', nodeKey: 'lf_b', label: 'cue B', canonicalText: 'answer b', kind: 'recall' },
];

const reps = (r) => r.effects.filter((e) => e.type === 'rep');

// Drives the machine to a state where a cue is out and the next turn is graded.
function asked() {
  return step(hydrate(null), '', QUEUE).state;
}

// ---------------------------------------------------------------------
// Half one — the machine stamps a turn a replay can reproduce
// ---------------------------------------------------------------------

// CE: fails if the rep effect stops carrying a turn. Without it the runtime has
// nothing to pass and the dedupe silently never engages — the write still
// succeeds, so nothing anywhere would go red.
test('a rep effect carries the turn it happened on', () => {
  const s = asked();
  const passed = step(s, 'answer a', QUEUE);
  const missed = step(s, 'nonsense', QUEUE);

  assert.strictEqual(reps(passed).length, 1);
  assert.strictEqual(typeof reps(passed)[0].turn, 'number');
  assert.strictEqual(reps(missed).length, 1);
  assert.strictEqual(typeof reps(missed)[0].turn, 'number');
});

// CE: fails if the turn is read AFTER state.turn is incremented, or off the
// returned state. Both are the same off-by-one and both break the key in the same
// direction: the replay would stamp a different number and the duplicate would
// sail straight through. This is the assertion the whole fix rests on.
test('the stamped turn is the ENTRY turn, not the advanced one', () => {
  const s = asked();
  const out = step(s, 'answer a', QUEUE);

  assert.strictEqual(reps(out)[0].turn, s.turn, 'rep must carry the turn the step STARTED on');
  assert.ok(out.state.turn > s.turn, 'and the state must still advance past it');
});

// CE: fails if `step` picks up hidden state or stops being pure. Purity is not a
// style preference here — it is the mechanism. A replay only reproduces the same
// rep because the same prior state and text must yield the same output.
test('replaying the same turn reproduces an identical rep, key included', () => {
  const s = asked();
  const first = step(hydrate(JSON.parse(JSON.stringify(s))), 'answer a', QUEUE);
  const replay = step(hydrate(JSON.parse(JSON.stringify(s))), 'answer a', QUEUE);

  assert.deepStrictEqual(reps(replay), reps(first));
});

// CE: fails if a branch is ever added that emits two reps for one node in a turn.
// The unique index in migration 084 would then start REJECTING legitimate reps —
// a fix turning into a data-loss bug. This is the invariant the index assumes.
test('at most one rep per node per turn — the invariant the unique index assumes', () => {
  const s = asked();
  for (const text of ['answer a', 'nonsense', '', 'not sure', 'idk']) {
    const out = step(hydrate(JSON.parse(JSON.stringify(s))), text, QUEUE);
    const seen = reps(out).map((r) => `${r.nodeId}:${r.turn}`);
    assert.strictEqual(new Set(seen).size, seen.length, `duplicate key on input "${text}"`);
    assert.ok(seen.length <= 1, `more than one rep on input "${text}"`);
  }
});

// CE: fails if a non-attempt starts writing a rep. Scott's explicit rider — a shrug
// books the reveal and the delayed pull but costs nothing. Included here because
// the dedupe work touches this exact code path.
test('a non-attempt still writes no rep at all', () => {
  const out = step(asked(), 'not sure', QUEUE);
  assert.strictEqual(reps(out).length, 0);
});

// ---------------------------------------------------------------------
// Half two — the db write collapses on that key
// ---------------------------------------------------------------------

// Thenable builder mirroring supabase-js. Records which verb was used and with
// what options, and can return the empty result an ignored duplicate produces.
function makeClient({ row = { id: 'rep1', created_at: 't0' } } = {}) {
  const captured = { verb: null, payload: null, opts: null, terminator: null };
  const builder = {
    insert(payload) { captured.verb = 'insert'; captured.payload = payload; return builder; },
    upsert(payload, opts) { captured.verb = 'upsert'; captured.payload = payload; captured.opts = opts; return builder; },
    update() { return builder; },
    select() { return builder; },
    eq() { return builder; },
    single() { captured.terminator = 'single'; return Promise.resolve({ data: row, error: null }); },
    maybeSingle() { captured.terminator = 'maybeSingle'; return Promise.resolve({ data: row, error: null }); },
    then(resolve) { resolve({ error: null }); },
  };
  return { client: { from() { return builder; } }, captured };
}

test.afterEach(() => db.__setMockClient(null));

// CE: fails if the keyed path is left as a plain insert. The replay would then hit
// the unique index and THROW — which the drill catches and logs as
// [FLUENCY-REP-FAIL], so the learner's turn would look broken on a write that
// should quietly succeed.
test('db: a rep with a turn upserts against the dedupe index and ignores duplicates', async () => {
  const { client, captured } = makeClient();
  db.__setMockClient(client);

  await db.appendFluencyRep({
    nodeId: 'n1', drillSessionId: 's1', outcome: 'pass', assistanceLevel: 'none', turnIndex: 3,
  });

  assert.strictEqual(captured.verb, 'upsert');
  assert.strictEqual(captured.payload.turn_index, 3);
  assert.strictEqual(captured.opts.onConflict, 'drill_session_id,node_id,turn_index');
  assert.strictEqual(captured.opts.ignoreDuplicates, true);
});

// CE: fails if `.single()` is kept on the keyed path. An ignored duplicate returns
// NO row, and single() turns that into an error — breaking precisely the case the
// dedupe exists to make succeed.
test('db: an ignored duplicate is a SUCCESS, not an error', async () => {
  const { client } = makeClient({ row: null });   // what an ignored upsert returns
  db.__setMockClient(client);

  const out = await db.appendFluencyRep({
    nodeId: 'n1', drillSessionId: 's1', outcome: 'pass', turnIndex: 3,
  });

  assert.strictEqual(out.duplicate, true);
  assert.strictEqual(out.repId, null);
});

// CE: fails if turn_index is written when nobody passed one. A NULL-vs-absent slip
// here would drag the other two callers into the index, where NULL drill_session_id
// rows would behave in ways nobody designed.
test('db: a caller with no turn writes a plain insert, exactly as before', async () => {
  const { client, captured } = makeClient();
  db.__setMockClient(client);

  await db.appendFluencyRep({ nodeId: 'n1', drillSessionId: 's1', outcome: 'pass' });

  assert.strictEqual(captured.verb, 'insert');
  assert.ok(!('turn_index' in captured.payload), 'turn_index must be absent, not null');
  assert.strictEqual(captured.terminator, 'single', 'the unkeyed path keeps its single()');
});

// CE: fails if turn 0 is treated as "no turn". The opening graded turn IS turn 0,
// so a falsy check here would leave the very first rep of every session un-deduped
// — and quietly, since every later rep would work fine.
test('db: turn 0 is a real turn, not a missing one', async () => {
  const { client, captured } = makeClient();
  db.__setMockClient(client);

  await db.appendFluencyRep({ nodeId: 'n1', drillSessionId: 's1', outcome: 'pass', turnIndex: 0 });

  assert.strictEqual(captured.verb, 'upsert');
  assert.strictEqual(captured.payload.turn_index, 0);
});
