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

const GAPS = [{ principle_id: 'p1', status: 'solid' }, { principle_id: 'p2', status: 'gap' }];

function makeScorerDeps(overrides = {}) {
  const calls = { callModelWithTool: [] };
  const deps = Object.assign(
    {
      systemPrompt: 'SCORER PROMPT',
      validateReports: () => true,
      callModelWithTool: async (sys, messages, tool, opts) => {
        calls.callModelWithTool.push({ sys, messages, tool, opts });
        return toolUseResp({ student_report: 'you hit a wall at X', prof_report: 'gap: mechanism of X', principle_gaps: GAPS });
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
  assert.deepEqual(r, { student_report: 'you hit a wall at X', prof_report: 'gap: mechanism of X', principle_gaps: GAPS });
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

test('EMIT_REPORTS_TOOL: two report strings + structured principle_gaps, additionalProperties false, no top-level allOf', () => {
  const s = EMIT_REPORTS_TOOL.input_schema;
  assert.equal(s.additionalProperties, false);
  assert.deepEqual([...s.required].sort(), ['principle_gaps', 'prof_report', 'student_report']);
  assert.equal(s.properties.student_report.type, 'string');
  assert.equal(s.properties.prof_report.type, 'string');
  assert.equal(s.properties.principle_gaps.type, 'array');
  assert.deepEqual(s.properties.principle_gaps.items.properties.status.enum, ['solid', 'gap', 'not_probed']);
  assert.ok(!('allOf' in s), 'tool_use gotcha: no top-level allOf');
});
