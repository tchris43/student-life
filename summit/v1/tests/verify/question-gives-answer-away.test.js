// @covers L52
// Coding-review design talk, walked by Taylor 2026-12-01 on the staging roster material:
//   "What data structure ... rather than a list?" was followed by "So a dict mapping jersey
//   numbers to names" before the student said it, then "your four functions and main()" and
//   "numbers are restricted to 0-99" — none of which the student had said or been shown.
// CAUSE (read from the code, not guessed): the carve's node LABELS ("The data structure: a dict from
//   jersey number to name, and why"), scoring_path PROMPTS ("What happens with a number outside 0 to
//   99?") and ELEMENTS ("the shared dict") are handed to the questioner. Only `canonical` is stripped.
// This test: the questioner's input must not hold an answer term the student was never shown.
// The student was shown only the opening line below (what the page said at the start of the talk,
// session probe-v2-b3b8a245). When the full spec is shown to the student, pass THAT text instead.
const test = require('node:test');
const assert = require('node:assert');
const carve = require('../fixtures/code-recording/roster/material-carve.json');
const { payloadForProber } = require('../../lib/probe-legacy-view.js');
const turn = require('../../lib/probe/modes/gapfinder/turn.js');

const SHOWN_TO_STUDENT = "you're building a small console app to manage a sports team roster. Each player has a name and a jersey number. Before writing any code which inputs to your functions need special care, and what does the code have to do for each one?";
const ANSWER_TERMS = ['dict', 'four functions', 'main()', '0 to 99', 'jersey number to name', 'shared'];

function proberInput() {
  const view = payloadForProber(carve, {});
  const msgs = turn.buildProberMessages(view, [{ role: 'user', content: 'Begin.' }], { mode: 'gapfinder' }, false, true, true, true);
  return JSON.stringify(msgs).toLowerCase();
}

for (const term of ANSWER_TERMS) {
  test(`given the roster material, when the questioner's input is built, then it does not hold "${term}" unless the student was shown it`, () => {
    const shown = SHOWN_TO_STUDENT.toLowerCase();
    if (shown.includes(term)) return;
    assert.ok(!proberInput().includes(term), `questioner can see "${term}" but the student was never shown it`);
  });
}
