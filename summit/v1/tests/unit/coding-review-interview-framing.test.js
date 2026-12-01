// Coding review design talk — framed as interview prep, not a placement scan (Taylor approved the
// exact wording 2026-12-01 16:32 UTC; coding review only, Gap-Finder unchanged).
// @covers L50
//
// Before: the design talk opened with "diagnostic scan, 10–15 minutes, placement" and the
// report spoke of "a course designed around you" — Gap-Finder's words, wrong for a coding
// interview warm-up. Each test names the change that would make it fail.
// Run: node --test tests/unit/coding-review-interview-framing.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { modeFor, MODES } = require('../../lib/probe/modes/index.js');
const { runScorer } = require('../../lib/probe/modes/gapfinder/grading.js');

const FRAME = fs.readFileSync(path.join(__dirname, '..', '..', 'prompts', 'agent_codereview_frame.md'), 'utf8');

// Capture the system prompt a turn would send, then stop before any model call.
async function systemPromptFor(mode) {
  let seen = null;
  const doors = {
    loadPrompt: () => 'GAPFINDER PROMPT',
    isCloseArmed: null,
    streamModel: async (system) => { seen = system; throw new Error('stop here'); },
  };
  await mode.takeTurn(doors, { sessionId: 's1', requestedVariant: 'gapfinder', history: [{ role: 'user', content: 'Begin.' }], state: {}, material: { payload: { decomposition: [] }, probeConfig: { mode: 'gapfinder', pedagogy: 'codereview' } }, out: {} }).catch(() => {});
  return seen;
}

test('the approved framing block says interview prep and bans the placement words', () => {
  assert.match(FRAME, /^# THIS SESSION: CODING INTERVIEW PREP/);
  assert.match(FRAME, /interview prep tailored to the learner/);
  assert.match(FRAME, /Do not say "diagnostic", "scan", "map" or "placement", and give no time estimate\./);
});

// Counter-example: leave codereview on Gap-Finder's bare prompt (the old opener comes back).
test('a coding-review turn sends Gap-Finder\'s prompt with the interview-prep block after it', async () => {
  const sys = await systemPromptFor(modeFor('codereview'));
  assert.strictEqual(sys, 'GAPFINDER PROMPT\n\n' + FRAME);
});

// Counter-example: put the block into agent_gapfinder.md → every Gap-Finder scan changes.
test('a Gap-Finder turn is unchanged', async () => {
  const sys = await systemPromptFor(MODES.gapfinder);
  assert.strictEqual(sys, 'GAPFINDER PROMPT');
});

// Counter-example: keep telling the Scorer "GAP-FINDER (wide placement scan)" for a coding review.
test('the Scorer is told coding interview prep, not a placement scan; Gap-Finder still gets its label', async () => {
  const seen = [];
  const deps = {
    systemPrompt: 'S',
    validateReports: () => ({ valid: true }),
    callModelWithTool: async (s, messages) => { seen.push(messages[0].content); throw new Error('stop'); },
  };
  const args = { transcript: [{ role: 'user', content: 'hi' }], payload: {}, sessionId: 's1' };
  await runScorer({ ...args, probeMode: modeFor('codereview').scoringVariant({ mode: 'gapfinder', pedagogy: 'codereview' }) }, deps).catch(() => {});
  await runScorer({ ...args, probeMode: MODES.gapfinder.scoringVariant({ mode: 'gapfinder' }) }, deps).catch(() => {});
  assert.match(seen[0], /PROBE MODE: CODING INTERVIEW PREP\. A short design talk before the learner codes: interview prep tailored to them\. It is not a placement scan, and no course is built after it, so never mention a course, placement or a map\. Frame the report as feedback on how they planned: what they explained clearly, and what to think through before the next one\./);
  assert.doesNotMatch(seen[0], /GAP-FINDER/);
  assert.match(seen[1], /PROBE MODE: GAP-FINDER/);
});
