// #344 items 4 + 8 — the design session's decision layer.
//
// THREE REFUSALS, and each is a real failure this would otherwise have:
//
//  1. NEVER PUBLISH AN INVALID PLAN. An invalid scan publishes a probe that opens on
//     nothing, and a professor reading the rendered version cannot tell.
//  2. NEVER ADVANCE ON AN EMPTY TURN. Advancing strands him in a phase whose
//     conversation already ended, staring at nothing — the #176 empty-turn defect in
//     a new place.
//  3. NEVER LET A CORRECTION AUTHOR MATERIAL. Scott is explicit: a professor naming a
//     principle the carve never held is a re-carve FLAG to the Decomposer, capped,
//     and out-of-scope comes back as out-of-scope. The Architect may not invent it.
//
// AND ONE BIAS, stated on purpose: anything that is not an unambiguous confirmation
// is read as a correction. Publishing is irreversible for a class, so the failure to
// prefer is "asked again", never "published something he was still thinking about".
//
// Run: node --test tests/unit/probe-design-turn.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { decideDesignTurn, classifyProfessorReply } = require('../../lib/probe-design-turn.js');
const { PHASES } = require('../../lib/probe-design-session.js');

const NODE = (id) => ({
  unit_id: id, label: 'P ' + id, depends_on: [], open_question: 'q', scoring_n: 1,
  scoring_path: [{ step_key: id + '_s', kind: 'derivable', element: 'e', prompt: 'p', canonical: 'c', builds_on: [] }],
  leaves: [], seed: { problem: 'x', answer: 'a', rubric: 'r', extensions: [] },
});
const CARVE = { decomposition: ['p1', 'p2', 'p3'].map(NODE) };

const GOOD_PLAN = () => ({
  scope: 's',
  probe_mode: 'gapfinder',
  budget: { coverage: 'every_principle', minutes_estimate: 11, principles_in_scan: 3 },
  scan: [
    { unit_id: 'p1', order: 1, leverage: 9 },
    { unit_id: 'p2', order: 2, leverage: 5 },
    { unit_id: 'p3', order: 3, leverage: 2 },
  ],
  out_of_budget_units: [],
  dropped_units: [],
  completion: { model: 'single-scan' },
});

// ── intake ───────────────────────────────────────────────────────────

test('the Intake talking keeps the session where it is', () => {
  const r = decideDesignTurn({ phase: PHASES.INTAKE, prose: 'How long do you want this to take?' });
  assert.equal(r.action, 'ask');
  assert.equal(r.nextPhase, PHASES.INTAKE);
});

test('intake_complete advances to the Architect', () => {
  const r = decideDesignTurn({ phase: PHASES.INTAKE, toolName: 'intake_complete', toolInput: { probe_mode: 'gapfinder' } });
  assert.equal(r.action, 'advance');
  assert.equal(r.nextPhase, PHASES.ARCHITECT);
});

test('AN EMPTY INTAKE TURN DOES NOT ADVANCE', () => {
  // No tool, no prose. Advancing here strands the professor in a phase whose
  // conversation already ended, with an empty screen and no way forward.
  const r = decideDesignTurn({ phase: PHASES.INTAKE, prose: '   ' });
  assert.equal(r.action, 'retry');
  assert.equal(r.nextPhase, PHASES.INTAKE);
});

// ── architect: the plan ──────────────────────────────────────────────

test('a VALID plan is displayed and the session waits', () => {
  const r = decideDesignTurn({ phase: PHASES.ARCHITECT, toolName: 'propose_scan', toolInput: GOOD_PLAN(), carve: CARVE });
  assert.equal(r.action, 'display');
  assert.equal(r.nextPhase, PHASES.ARCHITECT, 'displaying is not advancing — he has not answered yet');
  assert.equal(r.plan.probe_mode, 'gapfinder');
});

test('AN INVALID PLAN IS NEVER DISPLAYED AND NEVER PUBLISHED', () => {
  // The refusal that matters most: an invalid scan publishes a probe that opens on
  // nothing, and the rendered version reads perfectly fine.
  const bad = GOOD_PLAN();
  bad.scan[0].unit_id = 'ghost';
  const r = decideDesignTurn({ phase: PHASES.ARCHITECT, toolName: 'propose_scan', toolInput: bad, carve: CARVE });
  assert.equal(r.action, 'retry');
  assert.ok(r.errors.some((e) => /ghost/.test(e)));
  assert.equal(r.plan, undefined, 'an invalid plan must not travel');
});

test('a plan is re-validated on EVERY pass, not just the first', () => {
  const first = decideDesignTurn({ phase: PHASES.ARCHITECT, toolName: 'propose_scan', toolInput: GOOD_PLAN(), carve: CARVE });
  assert.equal(first.action, 'display');
  const worse = GOOD_PLAN();
  worse.budget.principles_in_scan = 99;
  const second = decideDesignTurn({ phase: PHASES.ARCHITECT, toolName: 'propose_scan', toolInput: worse, carve: CARVE });
  assert.equal(second.action, 'retry', 'a second pass gets the same scrutiny as the first');
});

test('an empty architect turn does not advance either', () => {
  const r = decideDesignTurn({ phase: PHASES.ARCHITECT, prose: '' });
  assert.equal(r.action, 'retry');
});

// ── architect: the professor answers ─────────────────────────────────

test('a clear yes publishes and closes', () => {
  const r = decideDesignTurn({ phase: PHASES.ARCHITECT, reply: 'yes' });
  assert.equal(r.action, 'publish');
  assert.equal(r.nextPhase, PHASES.CLOSED);
});

test('a correction goes back to the Architect, it does not publish', () => {
  const r = decideDesignTurn({ phase: PHASES.ARCHITECT, reply: 'drop the last one, I have not taught it' });
  assert.equal(r.action, 'ask');
  assert.equal(r.nextPhase, PHASES.ARCHITECT);
});

test('ANYTHING AMBIGUOUS IS A CORRECTION, NOT A CONFIRMATION', () => {
  // The stated bias. Publishing is irreversible for a class, so the failure to
  // prefer is "asked again", never "published while he was still thinking".
  for (const reply of [
    'yes but drop the last one',
    'looks good except the ordering',
    'yes?',
    'I think so',
    'sure, though can we swap 2 and 3',
    'publish after you fix the second one',
  ]) {
    assert.equal(decideDesignTurn({ phase: PHASES.ARCHITECT, reply }).action, 'ask', `"${reply}" must not publish`);
  }
});

test('the plain confirmations do publish', () => {
  for (const reply of ['yes', 'Yes.', 'confirm', 'looks good', 'ship it', 'publish it', 'do it', 'perfect!']) {
    assert.equal(decideDesignTurn({ phase: PHASES.ARCHITECT, reply }).action, 'publish', `"${reply}" should publish`);
  }
});

test('an empty reply is not an answer', () => {
  assert.equal(decideDesignTurn({ phase: PHASES.ARCHITECT, reply: '   ' }).action, 'noop');
});

test('the professor speaking beats a tool call in the same turn', () => {
  // His confirmation is the event. Reading the turn as a fresh Architect pass would
  // lose it and re-display the plan he just approved.
  const r = decideDesignTurn({
    phase: PHASES.ARCHITECT, reply: 'yes', toolName: 'propose_scan', toolInput: GOOD_PLAN(), carve: CARVE,
  });
  assert.equal(r.action, 'publish');
});

// ── the weird case ───────────────────────────────────────────────────

test('naming material the carve never held is a re-carve, not an edit', () => {
  // Scott, verbatim: "Do not let the display's 'add a principle' affordance write
  // directly into the payload." A flag is a REQUEST for material, not the material.
  const r = decideDesignTurn({
    phase: PHASES.ARCHITECT, toolName: 'recarve_flag', toolInput: { asked_for: 'the lost-wakeup problem' }, carve: CARVE,
  });
  assert.equal(r.action, 'recarve');
  assert.equal(r.nextPhase, PHASES.ARCHITECT, 'a re-carve does not advance or publish');
});

// ── terminal + unknown ───────────────────────────────────────────────

test('a closed session does nothing, whatever arrives', () => {
  for (const input of [{ reply: 'yes' }, { toolName: 'propose_scan', toolInput: GOOD_PLAN(), carve: CARVE }, { prose: 'hello' }]) {
    assert.equal(decideDesignTurn({ phase: PHASES.CLOSED, ...input }).action, 'noop');
  }
});

test('a non-design phase is not this machine to run', () => {
  const r = decideDesignTurn({ phase: 'probe_v2_active', reply: 'yes' });
  assert.equal(r.action, 'noop');
  assert.ok(/not a probe design phase/.test(r.reason));
});

test('classifyProfessorReply is exposed and narrow', () => {
  assert.equal(classifyProfessorReply('yes'), 'confirm');
  assert.equal(classifyProfessorReply('yes and also'), 'correct');
  assert.equal(classifyProfessorReply(''), 'empty');
  assert.equal(classifyProfessorReply(null), 'empty');
});
