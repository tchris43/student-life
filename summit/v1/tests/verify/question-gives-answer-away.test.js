// @covers L52
// Coding-review design talk, walked by Taylor 2026-12-01 on the staging roster material:
//   "What data structure ... rather than a list?" was followed by "So a dict mapping jersey
//   numbers to names" before the student said it, then "your four functions and main()" and
//   "numbers are restricted to 0-99" — none of which the student had said or been shown.
// CAUSE (read from the code, not guessed): the carve's node LABELS ("The data structure: a dict from
//   jersey number to name, and why"), scoring_path PROMPTS ("What happens with a number outside 0 to
//   99?") and ELEMENTS ("the shared dict") are handed to the questioner. Only `canonical` is stripped.
// This test: the questioner's input must not hold an answer term the student was never shown.
// The student is now shown the spec first (Taylor 2026-12-01), so a term the spec holds is not a leak;
// a term only the answer key holds (a topic label, a step's element) still must not reach the questioner.
const test = require('node:test');
const assert = require('node:assert');
const carve = require('../fixtures/code-recording/roster/material-carve.json');
const { payloadForProber } = require('../../lib/probe-legacy-view.js');
const turn = require('../../lib/probe/modes/gapfinder/turn.js');

const SPEC = "Write a small console app that keeps a sports team's roster. Each player has a name and a jersey number. The roster is a dict from jersey number (int) to player name (str). Jersey numbers are whole numbers from 0 to 99. Write four functions: add_player, remove_player, find_number and roster_lines (a list like \"7 - Ana\", sorted by number), and a main() menu that is the only place that talks to the user.";
const ANSWER_TERMS = ['talker', 'shared', 'range', 'jersey number to name'];

function proberInput() {
  const view = payloadForProber(carve, { pedagogy: 'codereview', spec: SPEC });
  const msgs = turn.buildProberMessages(view, [{ role: 'user', content: 'Begin.' }], { mode: 'gapfinder' }, false, true, true, true);
  return JSON.stringify(msgs).toLowerCase();
}

for (const term of ANSWER_TERMS) {
  test(`given the roster material, when the questioner's input is built, then it does not hold "${term}" unless the student was shown it`, () => {
    const shown = SPEC.toLowerCase();
    if (shown.includes(term)) return;
    assert.ok(!proberInput().includes(term), `questioner can see "${term}" but the student was never shown it`);
  });
}

// Checklist line 1 (Taylor 2026-12-01): the interviewer is handed the full problem, nothing missing.
test('given a coding-review material with a spec, when the questioner input is built, then it holds the whole spec', () => {
  const view = payloadForProber(carve, { pedagogy: 'codereview', spec: SPEC });
  const msgs = turn.buildProberMessages(view, [{ role: 'user', content: 'Begin.' }], { mode: 'gapfinder' }, false, true, true, true);
  const text = msgs.flatMap((m) => (Array.isArray(m.content) ? m.content.map((b) => b.text || '') : [String(m.content)])).join('\n');
  assert.ok(text.includes(JSON.stringify(SPEC).slice(1, -1)), 'the interviewer cannot see the full problem the student was given');
});
