// Unit tests for runScorer — the Scorer call site (one Sonnet call that reads
// the transcript + payload and emits the two reports via the emit_reports tool).
//
// SINGLE attempt: the retry loop lives in runScoringTrigger, so runScorer makes
// one call, validates, and returns or throws. callModelWithTool is injected so
// no real Anthropic call happens here.
//
// Run: node --test tests/unit/probe-v2-scorer.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { runScorer, EMIT_REPORTS_TOOL } = require('../../lib/probe-v2.js');

function toolUseResp(input) {
  return { content: [{ type: 'tool_use', name: 'emit_reports', input }] };
}

const GAPS = [{ principle_id: 'p1', score: 80 }, { principle_id: 'p2', score: 45 }];

function makeScorerDeps(overrides = {}) {
  const calls = { callModelWithTool: [] };
  const deps = Object.assign(
    {
      systemPrompt: 'SCORER PROMPT',
      validateReports: () => true,
      callModelWithTool: async (sys, messages, tool, opts) => {
        calls.callModelWithTool.push({ sys, messages, tool, opts });
        return toolUseResp({ student_report: 'you hit a wall at X', prof_report: 'gap: mechanism of X', principle_gaps: GAPS, lecture_score: 63 });
      },
    },
    overrides,
  );
  return { deps, calls };
}

const INPUT = { transcript: [{ role: 'user', content: 'my answer' }], payload: { seeds: [{ answer: 'A' }] } };

test('runScorer returns { student_report, prof_report, principle_gaps } from the emit_reports tool_use', async () => {
  const { deps } = makeScorerDeps();
  const r = await runScorer(INPUT, deps);
  // gap_classes: null when the scorer prompt doesn't emit it (#195 item 7a — the
  // dormant default; a prompt that emits it passes [{principle_id, class}] through).
  assert.deepEqual(r, { student_report: 'you hit a wall at X', prof_report: 'gap: mechanism of X', principle_gaps: GAPS, gap_classes: null, lecture_score: 63 });
});

test('runScorer forces emit_reports on Sonnet and feeds BOTH payload + transcript', async () => {
  const { deps, calls } = makeScorerDeps();
  await runScorer(INPUT, deps);
  const call = calls.callModelWithTool[0];
  assert.equal(call.tool.name, 'emit_reports');
  assert.equal(call.opts.model, 'claude-sonnet-4-6');
  const userContent = call.messages[0].content;
  assert.ok(userContent.includes('my answer'), 'transcript must be in the Scorer input');
  assert.ok(userContent.includes('answer'), 'payload (ground truth) must be in the Scorer input');
});

test('runScorer throws when there is no tool_use block (retry handled upstream)', async () => {
  const { deps } = makeScorerDeps({ callModelWithTool: async () => ({ content: [{ type: 'text', text: 'no tool' }] }) });
  await assert.rejects(() => runScorer(INPUT, deps), /no tool_use/);
});

test('runScorer throws when output fails schema validation', async () => {
  const { deps } = makeScorerDeps({ validateReports: () => false });
  await assert.rejects(() => runScorer(INPUT, deps), /schema validation/);
});

test('EMIT_REPORTS_TOOL: two report strings + numeric principle scores + optional lecture_score, additionalProperties false, no top-level allOf', () => {
  const s = EMIT_REPORTS_TOOL.input_schema;
  assert.equal(s.additionalProperties, false);
  // lecture_score is intentionally NOT required yet — Scott's prompt doesn't emit it (todo #51).
  assert.deepEqual([...s.required].sort(), ['principle_gaps', 'prof_report', 'student_report']);
  assert.equal(s.properties.student_report.type, 'string');
  assert.equal(s.properties.prof_report.type, 'string');
  assert.equal(s.properties.principle_gaps.type, 'array');
  // per-principle is now a 0-100 SCORE (was categorical status)
  const scoreProp = s.properties.principle_gaps.items.properties.score;
  assert.equal(scoreProp.type, 'integer');
  assert.equal(scoreProp.minimum, 0);
  assert.equal(scoreProp.maximum, 100);
  assert.ok(!('status' in s.properties.principle_gaps.items.properties), 'categorical status removed');
  // lecture_score present, numeric, and OPTIONAL for now (the flip-later marker)
  assert.equal(s.properties.lecture_score.type, 'integer');
  assert.ok(!s.required.includes('lecture_score'), 'lecture_score OPTIONAL until todo #51');
  assert.ok(!('allOf' in s), 'tool_use gotcha: no top-level allOf');
});
