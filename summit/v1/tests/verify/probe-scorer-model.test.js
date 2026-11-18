// @covers L45
//
// BATCH C5 SHIP (Taylor 2026-11-18 10:12: "Yes, ship it for now."): the PROBE Scorer runs on
// the model in PROBE_SCORER_MODEL (Opus 5 on prod). Replay 2026-11-18: Opus 5 dropped 4 of 6
// false gaps the Sonnet Scorer made and kept every real one.
//
// WHY A SEPARATE VARIABLE: SCORER_MODEL is also read by project scoring (ai-gateway.js),
// challenge grading and session review — setting it on prod would move all of them.
// WHY THE CAP MOVES WITH IT: Opus 5 thinks by default and thinking shares max_tokens; the
// replay's outputs were 4.2k–6.8k tokens, so the old 8000 would cut some reports off
// mid-tool-call -> Scorer throws -> "results delayed". Unset = byte-identical to before.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { runScorer } = require('../../lib/probe/modes/gapfinder/grading.js');

const REPORTS = { student_report: 's', prof_report: 'p', principle_gaps: [], lecture_score: 50 };

async function optionsSent(env) {
  const saved = { PROBE_SCORER_MODEL: process.env.PROBE_SCORER_MODEL, SCORER_MODEL: process.env.SCORER_MODEL };
  for (const k of Object.keys(saved)) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  let seen = null;
  try {
    await runScorer({ transcript: [], payload: {}, probeMode: 'gapfinder', sessionId: 's1' }, {
      systemPrompt: 'x',
      validateReports: null,
      callModelWithTool: async (_s, _m, tool, options) => {
        seen = options;
        return { content: [{ type: 'tool_use', name: tool.name, input: REPORTS }] };
      },
    });
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  return seen;
}

test('given no PROBE_SCORER_MODEL, the probe Scorer runs exactly as before (Sonnet, 8000)', async () => {
  // COUNTER-EXAMPLE: a change that raises the cap or the model for everyone.
  const o = await optionsSent({});
  assert.equal(o.model, 'claude-sonnet-4-6');
  assert.equal(o.max_tokens, 8000);
  const o2 = await optionsSent({ SCORER_MODEL: 'claude-x' });
  assert.equal(o2.model, 'claude-x', 'SCORER_MODEL still works when the probe variable is unset');
  assert.equal(o2.max_tokens, 8000);
});

test('given PROBE_SCORER_MODEL, the probe Scorer uses it with a 16000 cap', async () => {
  // COUNTER-EXAMPLE: today's grading.js — reads SCORER_MODEL only, cap fixed at 8000.
  const o = await optionsSent({ PROBE_SCORER_MODEL: 'claude-opus-5', SCORER_MODEL: 'claude-sonnet-4-6' });
  assert.equal(o.model, 'claude-opus-5');
  assert.equal(o.max_tokens, 16000);
});

test('the other SCORER_MODEL readers do not read PROBE_SCORER_MODEL', () => {
  // COUNTER-EXAMPLE: someone "tidies" project scoring onto the probe variable, moving it to Opus too.
  for (const f of ['lib/ai-gateway.js', 'lib/probe/modes/challenge/grade.js', 'lib/probe/session-review.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');
    assert.ok(src.includes('SCORER_MODEL'), `${f} still reads SCORER_MODEL`);
    assert.ok(!src.includes('PROBE_SCORER_MODEL'), `${f} must not read PROBE_SCORER_MODEL`);
  }
});
