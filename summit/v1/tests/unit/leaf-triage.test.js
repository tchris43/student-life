// Tests for lib/leaf-triage.js — the standing keep/reject pass (#285).
//
// The property that matters most here is the FAILURE DIRECTION. A surplus leaf
// costs a learner one drill they did not need; a missing leaf costs them material
// they will never see again. Every failure path below is asserted to keep leaves,
// because the expensive mistake is silent and one-directional.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  applyVerdicts, isLeafKept, renderUnitForTriage, extractVerdicts,
  triageDecomposition, isEnabled, triageMode, TOOL_NAME,
} = require('../../lib/leaf-triage.js');

const UNIT = {
  unit_id: 'u1',
  canonical_branch: { label: 'reversal of reputation', canonical_text: 'the proud are brought low' },
  derivation_path: ['step one', 'step two'],
  leaves: [
    { leaf_key: 'lf_a', label: 'a symbol of flesh in 31:3', canonical_text: 'Egypt', kind: 'recall' },
    { leaf_key: 'lf_b', label: 'the king who chose God', canonical_text: 'Hezekiah', kind: 'recall' },
    { leaf_key: 'lf_c', label: 'the figure in the aside', canonical_text: 'a passing example', kind: 'recall' },
  ],
};

const env = (patch, fn) => {
  const saved = { ...process.env };
  Object.assign(process.env, patch);
  try { return fn(); } finally {
    for (const k of Object.keys(patch)) delete process.env[k];
    Object.assign(process.env, saved);
  }
};

// --- applyVerdicts ------------------------------------------------------------

test('applies keep/reject onto the right leaves', () => {
  const r = applyVerdicts(UNIT, [
    { leaf_key: 'lf_a', verdict: 'keep' },
    { leaf_key: 'lf_c', verdict: 'reject', reason: 'extraneous-example-figure' },
  ], 'T');
  assert.strictEqual(r.kept, 1);
  assert.strictEqual(r.rejected, 1);
  assert.strictEqual(r.untriaged, 1);
  const byKey = Object.fromEntries(r.unit.leaves.map((l) => [l.leaf_key, l]));
  assert.strictEqual(byKey.lf_a.triage.status, 'keep');
  assert.strictEqual(byKey.lf_c.triage.status, 'reject');
  assert.strictEqual(byKey.lf_c.triage.reason, 'extraneous-example-figure');
  assert.strictEqual(byKey.lf_b.triage, undefined, 'an unjudged leaf is left untouched');
});

test('does NOT mutate the input unit', () => {
  // Counter-example: mutating leaf objects in place — the caller stores finalUnits
  // on a triage failure, and in-place edits would leak a half-applied triage.
  const before = JSON.stringify(UNIT);
  applyVerdicts(UNIT, [{ leaf_key: 'lf_a', verdict: 'reject', reason: 'not-necessary' }], 'T');
  assert.strictEqual(JSON.stringify(UNIT), before);
});

test('a verdict for a leaf that does not exist is dropped, not minted', () => {
  // Counter-example: keying the write off the verdict list instead of the leaf
  // list — a hallucinated leaf_key would then create a phantom leaf.
  const r = applyVerdicts(UNIT, [{ leaf_key: 'lf_HALLUCINATED', verdict: 'reject', reason: 'derivable' }], 'T');
  assert.strictEqual(r.unit.leaves.length, 3);
  assert.strictEqual(r.unknownKeys, 1);
  assert.strictEqual(r.rejected, 0);
});

test('a junk verdict value is ignored, leaving the leaf a candidate', () => {
  const r = applyVerdicts(UNIT, [{ leaf_key: 'lf_a', verdict: 'maybe' }], 'T');
  assert.strictEqual(r.unit.leaves[0].triage, undefined);
  assert.strictEqual(r.untriaged, 3);
});

test('a partial verdict set leaves the rest as candidates', () => {
  // A judge that returns 1 of 3 verdicts must lose nothing.
  const r = applyVerdicts(UNIT, [{ leaf_key: 'lf_a', verdict: 'keep' }], 'T');
  assert.strictEqual(r.untriaged, 2);
  assert.ok(r.unit.leaves.every((l) => isLeafKept(l, 'auto')), 'all three still populate the bank');
});

// --- isLeafKept: THE failure direction --------------------------------------------

test('only an explicit reject is excluded — everything else is kept (FAIL-OPEN)', () => {
  // This is the single most load-bearing assertion in the file. Counter-example:
  // writing `return status === 'keep'`, which silently empties a learner's word
  // bank the first time triage is disabled, errors, or has not run yet.
  assert.strictEqual(isLeafKept({ leaf_key: 'x' }, 'auto'), true, 'no triage field -> kept');
  assert.strictEqual(isLeafKept({ triage: { status: 'candidate' } }, 'auto'), true, 'candidate -> kept');
  assert.strictEqual(isLeafKept({ triage: { status: 'keep' } }, 'auto'), true);
  assert.strictEqual(isLeafKept({ triage: null }, 'auto'), true, 'null triage -> kept');
  assert.strictEqual(isLeafKept({ triage: { status: 'garbage' } }, 'auto'), true, 'junk status -> kept');
  assert.strictEqual(isLeafKept({ triage: { status: 'reject' } }, 'auto'), false, 'only this one drops');
});

test('flag mode records verdicts but applies none', () => {
  // Scott: "can start flag, move to auto once the criteria prove out."
  assert.strictEqual(isLeafKept({ triage: { status: 'reject' } }, 'flag'), true);
});

test('triageMode defaults to auto (Scott\'s stated lean) and flag is opt-in', () => {
  assert.strictEqual(triageMode(), 'auto');
  env({ LEAF_TRIAGE_MODE: 'flag' }, () => assert.strictEqual(triageMode(), 'flag'));
  env({ LEAF_TRIAGE_MODE: 'nonsense' }, () => assert.strictEqual(triageMode(), 'auto'));
});

// --- the flag -----------------------------------------------------------------------

test('the feature is OFF unless explicitly enabled', () => {
  assert.strictEqual(isEnabled(), false);
  // Both spellings work (lib/feature-flags.js). This assertion was originally
  // '1'-only and FAILED when the shared flag reader landed — which is the test
  // doing its job: the contract genuinely changed, so the expectation moved with it.
  env({ LEAF_TRIAGE_ENABLED: '1' }, () => assert.strictEqual(isEnabled(), true));
  env({ LEAF_TRIAGE_ENABLED: 'true' }, () => assert.strictEqual(isEnabled(), true));
  env({ LEAF_TRIAGE_ENABLED: '0' }, () => assert.strictEqual(isEnabled(), false));
  env({ LEAF_TRIAGE_ENABLED: '' }, () => assert.strictEqual(isEnabled(), false, 'blank is not on'));
});

// --- triageDecomposition: every failure path keeps the leaves -------------------------

test('disabled -> returns the input units untouched, never calls the model', async () => {
  let called = false;
  const r = await triageDecomposition(
    { callModelWithTool: () => { called = true; } },
    { projectId: 'p', units: [UNIT], logger: quiet() },
  );
  assert.strictEqual(r.ran, false);
  assert.strictEqual(r.reason, 'disabled');
  assert.strictEqual(r.units[0], UNIT);
  assert.strictEqual(called, false);
});

test('a missing judge prompt is a no-op, not a failure', async () => {
  // The whole reason this backend can ship before Scott writes the prompt.
  // Counter-example: throwing, or defaulting every leaf to reject.
  const r = await env({ LEAF_TRIAGE_ENABLED: '1' }, () => triageDecomposition(
    { callModelWithTool: async () => { throw new Error('should not be called'); } },
    { projectId: 'p', units: [UNIT], logger: quiet() },
  ));
  assert.strictEqual(r.ran, false);
  assert.strictEqual(r.reason, 'no_prompt');
  assert.ok(r.units[0].leaves.every((l) => isLeafKept(l, 'auto')));
});

test('a model throw keeps that unit\'s leaves (fail-open, per unit)', async () => {
  const r = await withPrompt(async () => env({ LEAF_TRIAGE_ENABLED: '1' }, () => triageDecomposition(
    { callModelWithTool: async () => { throw new Error('boom'); } },
    { projectId: 'p', units: [UNIT], logger: quiet() },
  )));
  assert.strictEqual(r.stats.failedUnits, 1);
  assert.ok(r.units[0].leaves.every((l) => isLeafKept(l, 'auto')), 'nothing dropped on a call failure');
});

test('a response with no tool_use keeps that unit\'s leaves', async () => {
  const r = await withPrompt(async () => env({ LEAF_TRIAGE_ENABLED: '1' }, () => triageDecomposition(
    { callModelWithTool: async () => ({ content: [{ type: 'text', text: 'sure thing' }] }) },
    { projectId: 'p', units: [UNIT], logger: quiet() },
  )));
  assert.strictEqual(r.stats.failedUnits, 1);
  assert.ok(r.units[0].leaves.every((l) => isLeafKept(l, 'auto')));
});

test('the happy path applies verdicts and reports stats', async () => {
  const r = await withPrompt(async () => env({ LEAF_TRIAGE_ENABLED: '1' }, () => triageDecomposition(
    {
      callModelWithTool: async () => ({
        content: [{
          type: 'tool_use',
          name: TOOL_NAME,
          input: {
            verdicts: [
              { leaf_key: 'lf_a', verdict: 'keep' },
              { leaf_key: 'lf_b', verdict: 'keep' },
              { leaf_key: 'lf_c', verdict: 'reject', reason: 'extraneous-example-figure' },
            ],
          },
        }],
      }),
    },
    { projectId: 'p', units: [UNIT], logger: quiet() },
  )));
  assert.strictEqual(r.ran, true);
  assert.strictEqual(r.stats.kept, 2);
  assert.strictEqual(r.stats.rejected, 1);
  const kept = r.units[0].leaves.filter((l) => isLeafKept(l, 'auto'));
  assert.deepStrictEqual(kept.map((l) => l.leaf_key), ['lf_a', 'lf_b']);
});

test('a unit with no leaves is skipped without a model call', async () => {
  let calls = 0;
  const r = await withPrompt(async () => env({ LEAF_TRIAGE_ENABLED: '1' }, () => triageDecomposition(
    { callModelWithTool: async () => { calls += 1; return { content: [] }; } },
    { projectId: 'p', units: [{ unit_id: 'empty', leaves: [] }], logger: quiet() },
  )));
  assert.strictEqual(calls, 0);
  assert.strictEqual(r.stats.units, 0);
});

// --- the judge's input -----------------------------------------------------------------

test('the unit render carries the principle, the path and every candidate', () => {
  const text = renderUnitForTriage(UNIT);
  for (const key of ['lf_a', 'lf_b', 'lf_c']) assert.ok(text.includes(key), `${key} present`);
  assert.ok(text.includes('reversal of reputation'), 'the principle is present');
  assert.ok(text.includes('step one'), 'the derivation path is present');
});

test('the render does not leak other units', () => {
  // Necessity is judged against THIS principle. Counter-example: passing the whole
  // carve, which would let the judge reject on an unauthored cross-unit criterion.
  const text = renderUnitForTriage(UNIT);
  assert.ok(!text.includes('u2'));
});

test('extractVerdicts ignores a tool block with the wrong name', () => {
  assert.strictEqual(extractVerdicts({ content: [{ type: 'tool_use', name: 'other', input: { verdicts: [] } }] }), null);
});

// --- helpers ----------------------------------------------------------------------------

function quiet() {
  return { log() {}, warn() {}, error() {} };
}

// Writes a throwaway judge prompt so the model-path tests can run, then removes it.
// The file is Scott's to author for real; this is a stand-in for reaching the call.
async function withPrompt(fn) {
  const fs = require('node:fs');
  const path = require('node:path');
  const p = path.join(__dirname, '..', '..', 'prompts', 'agent_leaf_triage.md');
  const existed = fs.existsSync(p);
  if (!existed) fs.writeFileSync(p, '# test stand-in — not Scott\'s prompt\n');
  try {
    // The module caches nothing but its "already warned" flag, so no re-require needed.
    return await fn();
  } finally {
    if (!existed) fs.unlinkSync(p);
  }
}
