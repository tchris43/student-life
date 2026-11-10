// The transcript tag is the principle the classifier NAMED this turn — never the
// carried-forward counter principle (#378, ruling #178; intent-check 2026-11-09).
// Run: node --test tests/unit/probe-turn-principle-named.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const gapfinder = require('../../lib/probe/modes/gapfinder/index.js');

const payload = { principle_hierarchy: [{ id: 'p1', label: 'one' }, { id: 'p2', label: 'two' }] };
const prev = { principle_id: 'p1', probes: 1, established: [] };
const classifierSays = (input) => ({
  callModelWithTool: async (_s, _m, tool) => (input instanceof Error ? Promise.reject(input)
    : { content: [{ type: 'tool_use', name: tool.name, input }] }),
});
const run = (deps) => {
  const err = console.error; console.error = () => {};
  return gapfinder._nextScanState(deps, { sessionId: 's', payload, probeState: prev, messages: [{ role: 'user', content: 'a' }], agentTurn: 'q?' })
    .finally(() => { console.error = err; });
};

test('classifier names a real principle → the turn is tagged with it', async () => {
  const next = await run(classifierSays({ principle_id: 'p2', probe_type: 'new_aspect' }));
  assert.deepStrictEqual([next.principle_id, next.turn_principle_id], ['p2', 'p2']);
});

// Counter-example: tag with next.principle_id, which carries 'p1' forward here.
test('classifier fails → counter carries p1 forward, but the turn is NOT tagged', async () => {
  const next = await run(classifierSays(new Error('haiku down')));
  assert.deepStrictEqual([next.principle_id, next.turn_principle_id], ['p1', null]);
});

test('classifier names an id that is not a principle → not tagged', async () => {
  const next = await run(classifierSays({ principle_id: 'bogus', probe_type: 'reasoning' }));
  assert.deepStrictEqual([next.principle_id, next.turn_principle_id], ['p1', null]);
});
