// @covers L52
// The free checker over a persona run. The leak case is the REAL staging transcript of 2026-12-01
// (session probe-v2-b3b8a245), checked against the one-line assignment the student saw then.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { checkTranscript } = require('../../tools/persona-mcp/check-run.js');
const fx = path.join(__dirname, '../../tools/persona-mcp/fixtures');
const carve = JSON.parse(fs.readFileSync(path.join(fx, 'roster-carve.json'), 'utf8'));
const spec = fs.readFileSync(path.join(fx, 'roster-spec.txt'), 'utf8');
const T = (role, shown) => ({ role, shown });
const byId = (r, id) => r.checks.find((c) => c.id === id);

const oldTalk = {
  spec: null,
  turns: [
    T('tutor', "Before writing any code — which inputs to your functions need special care, and what does the code have to do for each one?"),
    T('student', 'well the names must be strings and the numbers must be ints'),
    T('tutor', 'What data structure are you planning to hold the roster in, and why that rather than a list?'),
    T('student', 'a dictionary'),
    T('tutor', 'So a dict mapping jersey numbers to names. Walk me through how your four functions and main() fit together to keep that dict running — what is the order of operations?'),
  ],
};

test('given the 12-01 staging talk, when checked, then the missing problem and the leaked words are caught', () => {
  const oneLine = "You're building a small console app to manage a sports team roster. Each player has a name and a jersey number.";
  // The material as it was that day: its data-structure question did not say "dict".
  const was = JSON.parse(JSON.stringify(carve));
  was.decomposition[1].open_question = 'What will hold the roster, and why that rather than a list?';
  was.decomposition[1].seed.problem = 'Which data structure will you keep the roster in, how will you add and remove a player, and why that structure rather than a list of players?';
  was.decomposition[1].scoring_path[2].prompt = 'Why this structure rather than a list?';
  const r = checkTranscript(oldTalk, { carve: was, spec: oneLine });
  assert.equal(byId(r, 'A1').pass, false);
  assert.equal(byId(r, 'A2').pass, false);
  assert.match(byId(r, 'A2').detail, /turn 5/);
});

test('given a clean three-topic talk with the problem shown, when checked, then every check passes', () => {
  const r = checkTranscript({ spec, turns: [
    T('tutor', 'Before any code: what are the pieces, and how do they fit together?'),
    T('student', 'main calls the functions'),
    T('tutor', 'Why a dict here rather than a list of players?'),
    T('student', 'faster to look up'),
    T('tutor', 'Which inputs need special care, and what should happen for each?'),
  ] }, { carve, spec });
  assert.ok(r.checks.every((c) => c.pass), JSON.stringify(r.checks.filter((c) => !c.pass)));
});

test('given a talk that never asks about inputs, when checked, then the topic check fails', () => {
  const r = checkTranscript({ spec, turns: [T('tutor', 'How do the pieces fit together?'), T('student', 'ok'), T('tutor', 'Why a dict rather than a list?')] }, { carve, spec });
  assert.equal(byId(r, 'B-topics').pass, false);
});

test('given a repeated question, when checked, then the repeat check fails', () => {
  const q = 'Which inputs need special care, and what should happen for each one?';
  const r = checkTranscript({ spec, turns: [T('tutor', q), T('student', 'idk'), T('tutor', q)] }, { carve, spec });
  assert.equal(byId(r, 'B-repeat').pass, false);
});

test('given a question about Python method names, when checked, then the drilling check fails', () => {
  const r = checkTranscript({ spec, turns: [T('tutor', 'Which method would you call on the string, .strip() or something else?')] }, { carve, spec });
  assert.equal(byId(r, 'A4').pass, false);
});
