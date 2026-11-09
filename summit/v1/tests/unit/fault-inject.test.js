// FAIL_AT — the local fault switch (lib/fault-inject.js).
// Pins: it hits only the named call, stops after FAIL_TIMES, refuses a typo loudly,
// and is inert anywhere production-like.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fi = require('../../lib/fault-inject.js');

function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  fi.__resetFaults();
  try { return fn(); } finally {
    for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    fi.__resetFaults();
  }
}
const LOCAL = { NODE_ENV: undefined, RENDER: undefined, FAIL_TIMES: undefined };

test('hits only the named call, by endpoint, faultPoint or tool', () => withEnv({ ...LOCAL, FAIL_AT: 'scoring:error' }, () => {
  assert.strictEqual(fi.faultFor({ endpoint: 'misconception-match' }), null);
  assert.deepStrictEqual(fi.faultFor({ endpoint: 'probe-score' }), { call: 'scoring', mode: 'error' });
}));

test('meta matches on its tool, prober on its faultPoint', () => {
  withEnv({ ...LOCAL, FAIL_AT: 'meta:garbage' }, () => {
    assert.ok(fi.faultFor({}, [{ name: 'probe_meta' }]));
  });
  withEnv({ ...LOCAL, FAIL_AT: 'prober:timeout' }, () => {
    assert.ok(fi.faultFor({ faultPoint: 'prober' }));
  });
});

test('fails once by default, then the call recovers; FAIL_TIMES=all never recovers', () => {
  withEnv({ ...LOCAL, FAIL_AT: 'scoring:error' }, () => {
    assert.ok(fi.faultFor({ endpoint: 'probe-score' }));
    assert.strictEqual(fi.faultFor({ endpoint: 'probe-score' }), null);
  });
  withEnv({ ...LOCAL, FAIL_AT: 'scoring:error', FAIL_TIMES: 'all' }, () => {
    for (let i = 0; i < 5; i++) assert.ok(fi.faultFor({ endpoint: 'probe-score' }));
  });
});

test('a typo throws instead of silently injecting nothing', () => withEnv({ ...LOCAL, FAIL_AT: 'scorng:error' }, () => {
  assert.throws(() => fi.faultFor({ endpoint: 'probe-score' }), /not <call>:<mode>/);
}));

test('inert when production-like (NODE_ENV=production or RENDER=true)', () => {
  withEnv({ ...LOCAL, FAIL_AT: 'scoring:error', RENDER: 'true' }, () => {
    assert.strictEqual(fi.faultFor({ endpoint: 'probe-score' }), null);
  });
  withEnv({ ...LOCAL, FAIL_AT: 'scoring:error', NODE_ENV: 'production' }, () => {
    assert.strictEqual(fi.faultFor({ endpoint: 'probe-score' }), null);
  });
});

test('error mode throws a 529; garbage returns a tool call that matches no schema', async () => {
  await assert.rejects(fi.injectedMessageFault({ mode: 'error' }), (e) => e.status === 529);
  const msg = await fi.injectedMessageFault({ mode: 'garbage' }, [{ name: 'emit_reports' }]);
  assert.strictEqual(msg.content[0].name, 'emit_reports');
  assert.ok(!('student_report' in msg.content[0].input));
});
