// Tests for lib/scoped-recarve.js — the Architect's gap flag -> Decomposer (#288 item 4).
//
// Two guarantees carry this feature, and both are the silent-and-expensive kind:
//   1. NEVER FABRICATED — material not in the source comes back out_of_scope.
//   2. BOUNDED — attempts are capped and an unmet flag is RETURNED, not dropped.
// Everything below defends one of those, or the graft validation that keeps a bad
// node from being persisted into a decomposition that can no longer compile.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  graftUnit, requestScopedRecarve, renderFlagRequest, isEnabled, TOOL_NAME, MAX_ATTEMPTS,
} = require('../../lib/scoped-recarve.js');

const DECOMP = [
  { unit_id: 'u1', label: 'one', depends_on: [], leaves: [{ leaf_key: 'lf_a' }] },
  { unit_id: 'u2', label: 'two', depends_on: ['u1'], leaves: [{ leaf_key: 'lf_b' }] },
];
const NEW_UNIT = {
  unit_id: 'u3',
  label: 'three',
  depends_on: ['u1'],
  canonical_branch: { label: 'three', canonical_text: 'the kernel' },
  leaves: [{ leaf_key: 'lf_c', label: 'cue c', canonical_text: 'answer c' }],
};

const env = (patch, fn) => {
  const saved = { ...process.env };
  Object.assign(process.env, patch);
  try { return fn(); } finally {
    for (const k of Object.keys(patch)) delete process.env[k];
    Object.assign(process.env, saved);
  }
};
const quiet = () => ({ log() {}, warn() {}, error() {} });

// --- graftUnit: the happy path --------------------------------------------------

test('a clean unit is appended and its links carried', () => {
  const r = graftUnit(DECOMP, [], NEW_UNIT, [{ from_unit_id: 'u3', to_unit_id: 'u1', statement: 'builds on' }]);
  assert.strictEqual(r.ok, true, r.reason);
  assert.deepStrictEqual(r.decomposition.map((u) => u.unit_id), ['u1', 'u2', 'u3']);
  assert.strictEqual(r.links.length, 1);
});

test('the graft does not mutate the input decomposition', () => {
  // Counter-example: pushing onto the array in place — the caller persists the
  // return value, and an in-place push would apply even on a later rejection.
  const before = JSON.stringify(DECOMP);
  graftUnit(DECOMP, [], NEW_UNIT);
  assert.strictEqual(JSON.stringify(DECOMP), before);
});

// --- graftUnit: every rejection leaves the ORIGINAL intact -------------------------

test('a unit_id collision is rejected', () => {
  const r = graftUnit(DECOMP, [], { ...NEW_UNIT, unit_id: 'u2' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'unit_id_collision');
  assert.strictEqual(r.decomposition.length, 2, 'original returned untouched');
});

test('a leaf_key colliding with an existing LEAF is rejected', () => {
  const r = graftUnit(DECOMP, [], { ...NEW_UNIT, leaves: [{ leaf_key: 'lf_b' }] });
  assert.strictEqual(r.reason, 'leaf_key_collision');
});

test('a leaf_key colliding with a UNIT_ID is rejected', () => {
  // unit_ids and leaf_keys share one namespace; a collision is already rejected at
  // master-write time, so allowing it here would persist a decomposition that can
  // never be promoted — broken later, with no obvious cause.
  const r = graftUnit(DECOMP, [], { ...NEW_UNIT, leaves: [{ leaf_key: 'u1' }] });
  assert.strictEqual(r.reason, 'leaf_key_collision');
});

test('two identical leaf_keys WITHIN the new unit are rejected', () => {
  // Counter-example: checking only against the existing set, which would let a
  // unit carry a duplicate key that collides with itself.
  const r = graftUnit(DECOMP, [], { ...NEW_UNIT, leaves: [{ leaf_key: 'lf_x' }, { leaf_key: 'lf_x' }] });
  assert.strictEqual(r.reason, 'leaf_key_collision');
});

test('a dangling depends_on is rejected', () => {
  // The expensive one: it validates, persists, and then breaks the Architect's
  // sequencing on every later session with nothing pointing at the cause.
  const r = graftUnit(DECOMP, [], { ...NEW_UNIT, depends_on: ['u_NOPE'] });
  assert.strictEqual(r.reason, 'dangling_dependency');
});

test('a link to an unknown endpoint is rejected', () => {
  const r = graftUnit(DECOMP, [], NEW_UNIT, [{ from_unit_id: 'u3', to_unit_id: 'u_NOPE', statement: 's' }]);
  assert.strictEqual(r.reason, 'link_endpoint_unknown');
});

test('a self-referencing link is rejected', () => {
  const r = graftUnit(DECOMP, [], NEW_UNIT, [{ from_unit_id: 'u3', to_unit_id: 'u3', statement: 's' }]);
  assert.strictEqual(r.reason, 'link_self_reference');
});

test('a link FROM the new unit TO an existing one is allowed', () => {
  // The normal case — the new node must count as a valid endpoint.
  const r = graftUnit(DECOMP, [], NEW_UNIT, [{ from_unit_id: 'u3', to_unit_id: 'u2', statement: 's' }]);
  assert.strictEqual(r.ok, true, r.reason);
});

test('a missing unit_id is rejected', () => {
  assert.strictEqual(graftUnit(DECOMP, [], {}).reason, 'no_unit_id');
  assert.strictEqual(graftUnit(DECOMP, [], null).reason, 'no_unit_id');
});

// --- guarantee 1: never fabricated -------------------------------------------------

test('out_of_scope grafts NOTHING and does not retry', async () => {
  // The failure that would be invisible to everyone and fatal to the claim: a
  // learner asks for something the source does not teach, and gets a plausible
  // invention. Counter-example: treating out_of_scope as retryable, which is how
  // you re-ask until the model relents.
  let calls = 0;
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => requestScopedRecarve(
    {
      callModelWithTool: async () => {
        calls += 1;
        return { content: [{ type: 'tool_use', name: TOOL_NAME, input: { status: 'out_of_scope', out_of_scope_note: 'this passage never covers it' } }] };
      },
    },
    { projectId: 'p', flag: { missing: 'something absent' }, decomposition: DECOMP, logger: quiet() },
  )));
  assert.strictEqual(r.met, false);
  assert.strictEqual(r.status, 'out_of_scope');
  assert.strictEqual(calls, 1, 'terminal — asking again cannot make the material appear');
  assert.strictEqual(r.decomposition.length, 2, 'nothing grafted');
  assert.strictEqual(r.note, 'this passage never covers it');
});

// --- guarantee 2: bounded, and never silently dropped ---------------------------------

test('attempts are capped and the flag comes back UNMET', async () => {
  // Counter-example: looping until success, or returning met:true on exhaustion —
  // either way the learner's correction disappears without a trace.
  let calls = 0;
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => requestScopedRecarve(
    { callModelWithTool: async () => { calls += 1; throw new Error('boom'); } },
    { projectId: 'p', flag: 'a gap', decomposition: DECOMP, logger: quiet() },
  )));
  assert.strictEqual(r.met, false);
  assert.strictEqual(r.status, 'unmet');
  assert.strictEqual(calls, MAX_ATTEMPTS);
  assert.strictEqual(r.attempts, MAX_ATTEMPTS);
  assert.strictEqual(r.decomposition.length, 2, 'nothing grafted on an unmet flag');
});

test('attempts already spent are carried in, not restarted', async () => {
  // The loop (#288 item 3) owns the durable count. Counter-example: ignoring the
  // passed-in attempts, which would give every re-entry a fresh full budget and
  // make the cap unbounded across a conversation.
  let calls = 0;
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => requestScopedRecarve(
    { callModelWithTool: async () => { calls += 1; throw new Error('boom'); } },
    { projectId: 'p', flag: 'a gap', decomposition: DECOMP, attempts: MAX_ATTEMPTS - 1, logger: quiet() },
  )));
  assert.strictEqual(calls, 1, 'only the remaining attempt was spent');
  assert.strictEqual(r.attempts, MAX_ATTEMPTS);
});

test('an already-exhausted flag makes no call at all', async () => {
  let calls = 0;
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => requestScopedRecarve(
    { callModelWithTool: async () => { calls += 1; return {}; } },
    { projectId: 'p', flag: 'a gap', decomposition: DECOMP, attempts: MAX_ATTEMPTS, logger: quiet() },
  )));
  assert.strictEqual(calls, 0);
  assert.strictEqual(r.status, 'unmet');
});

test('a bad graft IS retried, and a later good one succeeds', async () => {
  // Unlike out_of_scope, a colliding key is worth another try — the next attempt
  // sees the same existing-node list and can pick a free key.
  let calls = 0;
  const r = await withPrompt(() => env({ SCOPED_RECARVE_ENABLED: '1' }, () => requestScopedRecarve(
    {
      callModelWithTool: async () => {
        calls += 1;
        const unit = calls === 1 ? { ...NEW_UNIT, unit_id: 'u2' } : NEW_UNIT;  // collide, then not
        return { content: [{ type: 'tool_use', name: TOOL_NAME, input: { status: 'ok', unit } }] };
      },
    },
    { projectId: 'p', flag: 'a gap', decomposition: DECOMP, logger: quiet() },
  )));
  assert.strictEqual(calls, 2);
  assert.strictEqual(r.met, true);
  assert.strictEqual(r.unitId, 'u3');
  assert.deepStrictEqual(r.decomposition.map((u) => u.unit_id), ['u1', 'u2', 'u3']);
});

// --- the off / missing-prompt paths ------------------------------------------------

test('disabled makes no call and changes nothing', async () => {
  let called = false;
  const r = await requestScopedRecarve(
    { callModelWithTool: () => { called = true; } },
    { projectId: 'p', flag: 'a gap', decomposition: DECOMP, logger: quiet() },
  );
  assert.strictEqual(called, false);
  assert.strictEqual(r.status, 'disabled');
  assert.strictEqual(r.decomposition, DECOMP);
});

test('a missing scoped-recall addendum returns unmet, never a graft', async () => {
  // Scott's addendum is gated on his desktop. Until it lands every flag must come
  // back unmet — not silently met, and not crashing the design conversation.
  const r = await env({ SCOPED_RECARVE_ENABLED: '1' }, () => requestScopedRecarve(
    { callModelWithTool: async () => { throw new Error('should not be called'); } },
    { projectId: 'p', flag: 'a gap', decomposition: DECOMP, logger: quiet() },
  ));
  assert.strictEqual(r.status, 'unmet');
  assert.strictEqual(r.reason, 'no_prompt');
});

test('an empty flag is refused before any call', async () => {
  const r = await env({ SCOPED_RECARVE_ENABLED: '1' }, () => requestScopedRecarve(
    { callModelWithTool: async () => { throw new Error('should not be called'); } },
    { projectId: 'p', flag: { why: 'no missing field' }, decomposition: DECOMP, logger: quiet() },
  ));
  assert.strictEqual(r.reason, 'empty_flag');
});

test('the feature is OFF unless enabled', () => {
  assert.strictEqual(isEnabled(), false);
  env({ SCOPED_RECARVE_ENABLED: 'true' }, () => assert.strictEqual(isEnabled(), true));
});

// --- the request the Decomposer sees -------------------------------------------------

test('the request names the gap and lists the existing nodes', () => {
  const text = renderFlagRequest({ missing: 'the thing about X', why: 'learner asked' }, DECOMP);
  assert.ok(text.includes('the thing about X'));
  assert.ok(text.includes('u1') && text.includes('u2'), 'existing nodes are listed so deps can resolve');
  assert.ok(/out_of_scope/.test(text), 'the out-of-scope instruction is in the request itself');
});

test('a bare string flag works as well as the object form', () => {
  assert.ok(renderFlagRequest('just a string gap', DECOMP).includes('just a string gap'));
});

// --- helper ---------------------------------------------------------------------------

// Stand-in for Scott's addendum so the model-path tests can reach the call.
async function withPrompt(fn) {
  const fs = require('node:fs');
  const path = require('node:path');
  const p = path.join(__dirname, '..', '..', 'prompts', 'agent_master_decomposer_scoped_recall.md');
  const existed = fs.existsSync(p);
  if (!existed) fs.writeFileSync(p, '# test stand-in — not Scott\'s addendum\n');
  try {
    return await fn();
  } finally {
    if (!existed) fs.unlinkSync(p);
  }
}
