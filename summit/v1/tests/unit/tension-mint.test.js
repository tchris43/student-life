// =====================================================================
// tension-mint.test.js — #332, the minted tension and the bet it opens
// =====================================================================
// WHAT THIS PINS. Before the learner meets the source, Agent 3 hands them a
// real-life instance of the same tension and takes a guess off them. The
// tension is minted offline by the Decomposer on every unit; the Architect
// copies ONE onto the session's episode and SELECTS a lead_instance; Agent 3
// fires it once at open. Scott: "the Architect selects, never authors."
//
// WHY IT IS A CONTRACT TEST. The whole failure is silent. Scott's wrong-case
// (session 35c0b7e1, msg 17762) is an Agent 3 that improvised the opener aimed
// at the TEXT — "what is the case he's building?" — and got a three-word guess
// back. Nothing threw. The session looked normal, the settle at Close still
// fired, and the generation-before-exposure bet had simply been lost.
//
// THE ASSERTION THAT CARRIES THE MOST WEIGHT is the flag-off one: with the
// flag off, a carve with no tension anywhere MUST still validate. Scott's
// currently-published Decomposer cannot emit a field it has never been told
// about, so a requirement that ships hot takes decompose down for every user.

const test = require('node:test');
const assert = require('node:assert');
const {
  validateDecomposePayload,
  validateMaster,
} = require('../../lib/master-gameplan-schema');
const { DECOMPOSE_SOURCE_TOOL_SCHEMA } = require('../../lib/decompose-tool-schema');
const { buildMode2Messages } = require('../../lib/architect-mode2.js');

const OQ = 'What is the quarrel in this movement, and how does the text answer it?';

const TENSION = {
  payoff_withheld: 'that the thing you carried was always the thing carrying you',
  instances: [
    'something you carried that was supposed to carry you',
    'a person you propped up who you thought was propping you up',
  ],
  pointer: 'Isaiah 46 is about exactly this, and I am not going to show it to you yet.',
  hypothesis_line: 'So what do you think is actually happening to him?',
};

// A unit shaped the way Scott's 2026-08-26 Decomposer mints one: the element
// substrate, the open question (#320), and now the tension (#332).
function unit(unitId, overrides = {}) {
  return {
    unit_id: unitId,
    label: `unit ${unitId}`,
    depends_on: [],
    canonical_branch: { label: 'branch', canonical_text: 'the branch text' },
    leaves: [{ leaf_key: `${unitId}_lf1`, label: 'a leaf' }],
    open_question: OQ,
    tension: JSON.parse(JSON.stringify(TENSION)),
    scoring_n: 2,
    scoring_path: [
      { step_key: `${unitId}_s1`, kind: 'derivable', prompt: 'q1', canonical: 'a1', builds_on: [] },
      { step_key: `${unitId}_s2`, kind: 'derivable', prompt: 'q2', canonical: 'a2', builds_on: [] },
    ],
    ...overrides,
  };
}

// Both fields flip together on ONE flag. Scott's 08-26 Decomposer emits
// open_question and tension in a single publish, so a second flag would only be
// a second chance to half-flip — and either half flipped early fails every carve.
function withRequired(fn) {
  const prev = process.env.OPEN_QUESTION_REQUIRED;
  process.env.OPEN_QUESTION_REQUIRED = '1';
  try { fn(); } finally {
    if (prev === undefined) delete process.env.OPEN_QUESTION_REQUIRED;
    else process.env.OPEN_QUESTION_REQUIRED = prev;
  }
}

// ---------------------------------------------------------------------------
// The shape itself
// ---------------------------------------------------------------------------

test('a carve carrying a well-formed tension on every unit is valid', () => {
  const r = validateDecomposePayload({ decomposition: [unit('u1'), unit('u2')] });
  assert.strictEqual(r.valid, true, JSON.stringify(r.errors));
});

test('all four inner fields are required once tension is present', () => {
  // COUNTER-EXAMPLE: declaring `tension` as a bare object with no required keys.
  // A half-minted tension passes the carve, reaches the Architect, and Agent 3
  // opens on a bet with no hypothesis line — which is indistinguishable from the
  // improvisation this todo exists to close.
  for (const missing of ['payoff_withheld', 'instances', 'pointer', 'hypothesis_line']) {
    const t = JSON.parse(JSON.stringify(TENSION));
    delete t[missing];
    const r = validateDecomposePayload({ decomposition: [unit('u1', { tension: t })] });
    assert.strictEqual(r.valid, false, `missing ${missing} should reject`);
  }
});

test('a tension with an EMPTY instances array is rejected', () => {
  // The Architect must select a lead_instance from this array. An empty one
  // means there is nothing to select, and the Architect's only options are to
  // author an instance (which Scott forbids) or emit nothing.
  const t = { ...TENSION, instances: [] };
  const r = validateDecomposePayload({ decomposition: [unit('u1', { tension: t })] });
  assert.strictEqual(r.valid, false);
});

test('blank strings inside a tension are rejected — a blank entry is not an entry', () => {
  for (const field of ['payoff_withheld', 'pointer', 'hypothesis_line']) {
    const t = { ...TENSION, [field]: '   ' };
    const r = validateDecomposePayload({ decomposition: [unit('u1', { tension: t })] });
    assert.strictEqual(r.valid, false, `blank ${field} should reject`);
  }
  const t = { ...TENSION, instances: ['  '] };
  const r = validateDecomposePayload({ decomposition: [unit('u1', { tension: t })] });
  assert.strictEqual(r.valid, false, 'a blank instance should reject');
});

test('the blank checks bind even with the flag OFF, when the field IS present', () => {
  // Same reasoning as #320's: a Decomposer emitting an empty string is not "not
  // emitting yet", it is emitting a broken entry, and that fails on either side.
  const t = { ...TENSION, pointer: '' };
  const r = validateDecomposePayload({ decomposition: [unit('u1', { tension: t })] });
  assert.strictEqual(r.valid, false);
});

// ---------------------------------------------------------------------------
// Rejection — at decompose time, and only there
// ---------------------------------------------------------------------------

test('FLAG OFF: a carve with no tension anywhere still validates', () => {
  // The shipping default, and the assertion that keeps this deploy safe. If this
  // goes red, decompose is broken for every user the moment it deploys.
  const bare = unit('u1');
  delete bare.tension;
  const r = validateDecomposePayload({ decomposition: [bare] });
  assert.strictEqual(r.valid, true, JSON.stringify(r.errors));
});

test('FLAG ON: a carve missing tension on ANY unit is rejected whole', () => {
  // Scott's wording, and the safe direction: a partially-minted master means A3
  // improvises on exactly the units nobody minted, silently.
  withRequired(() => {
    const bad = unit('u2');
    delete bad.tension;
    const r = validateDecomposePayload({ decomposition: [unit('u1'), bad, unit('u3')] });
    assert.strictEqual(r.valid, false);
  });
});

test('promotion of a LEGACY master with no tension still succeeds', () => {
  // Taylor's ruling, inherited from #320: every master alive today was carved
  // before this field existed. COUNTER-EXAMPLE: adding 'tension' to the BASE
  // schema's decomposition.items.required turns this green test red — and in
  // production it 409s every project that exists.
  const legacy = unit('u1');
  delete legacy.tension;
  const r = validateMaster({
    scope: 'Isaiah 46',
    standard_of_mastery: {
      target: 'conceptual',
      mastery_unit: 'movements',
      done_looks_like: 'can reason the quarrel unaided',
      depth: 'through the carried-idols passage',
    },
    decomposed_source_material: 'prose',
    decomposition: [legacy],
    curriculum: [
      { session_index: 1, units: ['u1'], focus: 'the quarrel', rationale: 'the whole movement' },
    ],
  });
  assert.strictEqual(r.valid, true, JSON.stringify(r.errors));
});

// ---------------------------------------------------------------------------
// The tool contracts
// ---------------------------------------------------------------------------

test("the Decomposer's tool schema ACCEPTS tension with the flag off", () => {
  const items = DECOMPOSE_SOURCE_TOOL_SCHEMA.properties.decomposition.items;
  assert.ok(items.properties.tension,
    'the field must be named in the tool contract, not only in the prompt prose');
  assert.ok(!items.required.includes('tension'),
    'requiring it before Scott publishes the Decomposer that emits it fails every carve');
});

test("the Decomposer's tool schema REQUIRES tension once the flag is on", () => {
  const prev = process.env.OPEN_QUESTION_REQUIRED;
  const modPath = require.resolve('../../lib/decompose-tool-schema');
  process.env.OPEN_QUESTION_REQUIRED = '1';
  delete require.cache[modPath];
  try {
    const fresh = require('../../lib/decompose-tool-schema');
    const required = fresh.DECOMPOSE_SOURCE_TOOL_SCHEMA.properties.decomposition.items.required;
    assert.ok(required.includes('tension'));
    assert.ok(required.includes('open_question'), 'the two flip together on one flag');
  } finally {
    if (prev === undefined) delete process.env.OPEN_QUESTION_REQUIRED;
    else process.env.OPEN_QUESTION_REQUIRED = prev;
    delete require.cache[modPath];
  }
});

test('a scoped re-carve is held to the same tension rule as any other mint', () => {
  // Grafts are minted for exactly the material the original carve MISSED, which
  // is where an improvised opening is least affordable. COUNTER-EXAMPLE: leaving
  // the graft schema alone — it derives from the master, so `tension` is accepted
  // for free, and the requirement would silently apply to every path but this one.
  const prev = process.env.OPEN_QUESTION_REQUIRED;
  const modPath = require.resolve('../../lib/scoped-recarve');
  process.env.OPEN_QUESTION_REQUIRED = '1';
  delete require.cache[modPath];
  try {
    const fresh = require('../../lib/scoped-recarve');
    const unitSchema = fresh.RECARVE_TOOL.input_schema.properties.unit;
    assert.ok(unitSchema.required.includes('tension'));
  } finally {
    if (prev === undefined) delete process.env.OPEN_QUESTION_REQUIRED;
    else process.env.OPEN_QUESTION_REQUIRED = prev;
    delete require.cache[modPath];
  }
});

// ---------------------------------------------------------------------------
// The Architect's payload — it cannot copy what it never sees
// ---------------------------------------------------------------------------

const MASTER = {
  mastery_archetype: 'master',
  spine: 'a cartographer who cannot see the whole map',
  curriculum: [
    { session_index: 1, units: ['u1'] },
    { session_index: 2, units: ['u2', 'u3'] },
  ],
  decomposition: [unit('u1'), unit('u2'), unit('u3')],
};

test('Mode 2 receives the session\'s units WITH their tensions', () => {
  // THE BUG THIS EXISTS FOR. Before #332 the Mode 2 payload carried
  // curriculum_next_session only, whose `units` is an array of unit_id STRINGS.
  // Asking the Architect to "copy the tension onto the episode" while handing it
  // no tension is not a prompt problem — it is unsatisfiable, and the Architect
  // would have had to invent one, which is the exact seam Scott closed.
  const msgs = buildMode2Messages({
    master: MASTER, worldState: null, gaps: [], score: null, nextSessionIndex: 2,
  });
  const payload = JSON.parse(
    msgs[0].content.split('--- PROJECT STATE ---')[1].split('--- END OF PROJECT STATE ---')[0],
  );
  assert.ok(Array.isArray(payload.units_this_session));
  assert.deepStrictEqual(payload.units_this_session.map((u) => u.unit_id), ['u2', 'u3']);
  assert.strictEqual(payload.units_this_session[0].tension.pointer, TENSION.pointer);
});

test('Mode 2 is given unit_id, label and tension — and nothing else off the unit', () => {
  // Deliberately NOT the whole unit. The Architect selects an instance; it has no
  // business holding the canonical answers, and a model that can see an answer key
  // is a model that can write a competing one (the #320 strip reasoning).
  const msgs = buildMode2Messages({
    master: MASTER, worldState: null, gaps: [], score: null, nextSessionIndex: 2,
  });
  const payload = JSON.parse(
    msgs[0].content.split('--- PROJECT STATE ---')[1].split('--- END OF PROJECT STATE ---')[0],
  );
  assert.deepStrictEqual(
    Object.keys(payload.units_this_session[0]).sort(),
    ['label', 'tension', 'unit_id'],
  );
});

test('Mode 2 payload survives a legacy master whose units carry no tension', () => {
  // Every project alive today. The key must still be present and the units still
  // listed — an Architect that sees no units_this_session at all cannot tell
  // "this session has no units" from "this master predates the field".
  const legacyUnit = unit('u2');
  delete legacyUnit.tension;
  const msgs = buildMode2Messages({
    master: { ...MASTER, decomposition: [legacyUnit] },
    worldState: null,
    gaps: [],
    score: null,
    nextSessionIndex: 2,
  });
  const payload = JSON.parse(
    msgs[0].content.split('--- PROJECT STATE ---')[1].split('--- END OF PROJECT STATE ---')[0],
  );
  // u3 is named by the curriculum but absent from this cut-down decomposition, so
  // it arrives as an explicit empty slot rather than vanishing — see the
  // unresolvable-unit_id test below for why the slot has to survive.
  assert.deepStrictEqual(payload.units_this_session.map((u) => u.unit_id), ['u2', 'u3']);
  assert.strictEqual(payload.units_this_session[0].tension, null);
  assert.strictEqual(payload.units_this_session[0].label, 'unit u2');
});

test('a master with NO decomposition yields a slot per curriculum id, not silence', () => {
  const msgs = buildMode2Messages({
    master: { curriculum: MASTER.curriculum },
    worldState: null,
    gaps: [],
    score: null,
    nextSessionIndex: 2,
  });
  const payload = JSON.parse(
    msgs[0].content.split('--- PROJECT STATE ---')[1].split('--- END OF PROJECT STATE ---')[0],
  );
  // Every id unresolvable. The Architect must be able to tell "this session's units
  // are unreadable" from "this session has no units" — an empty array says the
  // second, which is a different and much quieter problem.
  assert.deepStrictEqual(payload.units_this_session, [
    { unit_id: 'u2', label: null, tension: null },
    { unit_id: 'u3', label: null, tension: null },
  ]);
});

// ---------------------------------------------------------------------------
// The episode side — declared, deliberately NOT yet enforced
// ---------------------------------------------------------------------------

test('the episode tool contract names tension and lead_instance', () => {
  // Named in the CONTRACT, not only in Scott's prompt prose — same reasoning as
  // #320. Enforcement of "lead_instance must be one of instances" is a SEPARATE
  // step Taylor is holding until Scott answers #329 Q1, because it decides
  // whether a mismatched episode is healed or thrown away, and a thrown-away
  // episode means the learner returns days later to a session with none.
  const { EPISODE_TOOL } = require('../../lib/architect-mode2.js');
  const t = EPISODE_TOOL.input_schema.properties.tension;
  assert.ok(t, 'the Architect cannot emit a field the tool never names');
  assert.ok(t.properties.lead_instance, 'lead_instance is the Architect\'s one addition');
  assert.ok(!EPISODE_TOOL.input_schema.required.includes('tension'),
    'requiring it would fail every episode authored against a legacy master');
});

// ---------------------------------------------------------------------------
// ONE BET PER SESSION — what Agent 3 is allowed to see
// ---------------------------------------------------------------------------
// Scott, #332: "One tension per SESSION, not per principle. The Decomposer mints
// one on every node (it doesn't know where sessions cut); the Architect picks the
// session's first principle's; A3 fires it once at open and never re-takes a bet
// at Bridge Forward. If the episode carried every node's tension, A3 would open a
// bet at each principle and the settle beat would multiply."
//
// A3's context carries this session's units PLUS every transitive dependency —
// units from PRIOR sessions, each with its own minted tension. So the multiply
// case arrives through the decomposition even though the episode carries one.
// Taylor ruled 2026-08-26: filter it in the backend rather than rely on the
// prompt, so the failure is structurally impossible instead of prompt-dependent.

const { buildProjectSessionContext } = require('../../lib/project-session-context');

const ARC_MASTER = {
  curriculum: [
    { session_index: 1, units: ['u1'] },
    { session_index: 2, units: ['u2', 'u3'] },
  ],
  decomposition: [
    unit('u1'),
    unit('u2', { depends_on: ['u1'] }),
    unit('u3', { depends_on: ['u2'] }),
  ],
};

test('A3 sees exactly ONE tension — the session\'s first principle\'s', () => {
  const { context } = buildProjectSessionContext({
    master: ARC_MASTER, sessionIndex: 2, episode: null, crossSession: {},
  });
  const withTension = context.decomposition.filter((u) => u.tension);
  assert.strictEqual(withTension.length, 1);
  assert.strictEqual(withTension[0].unit_id, 'u2');
});

test('a DEPENDENCY unit from a prior session arrives with no tension', () => {
  // The specific multiply case: u1 belongs to session 1 and is pulled in as a
  // dependency. It still carries its own minted tension on the master, and before
  // the filter A3 saw it and could open a second bet on it.
  const { context } = buildProjectSessionContext({
    master: ARC_MASTER, sessionIndex: 2, episode: null, crossSession: {},
  });
  const dep = context.decomposition.find((u) => u.unit_id === 'u1');
  assert.ok(dep, 'the dependency must still be present — A3 needs its label');
  assert.strictEqual(dep.tension, undefined);
});

test('the filter does NOT mutate the master it was handed', () => {
  // COUNTER-EXAMPLE: `delete node.tension` on the shared object. The master is
  // read once per session and handed to several assemblers; stripping in place
  // would silently empty the field for every later reader in the same process,
  // including the Architect's own payload build.
  const master = JSON.parse(JSON.stringify(ARC_MASTER));
  buildProjectSessionContext({ master, sessionIndex: 2, episode: null, crossSession: {} });
  assert.ok(master.decomposition[0].tension, 'u1 must keep its tension on the master');
  assert.ok(master.decomposition[2].tension, 'u3 must keep its tension on the master');
});

test('everything ELSE on a stripped unit survives untouched', () => {
  const { context } = buildProjectSessionContext({
    master: ARC_MASTER, sessionIndex: 2, episode: null, crossSession: {},
  });
  const u3 = context.decomposition.find((u) => u.unit_id === 'u3');
  assert.strictEqual(u3.open_question, OQ);
  assert.strictEqual(u3.scoring_n, 2);
  assert.strictEqual(u3.canonical_branch.canonical_text, 'the branch text');
});

test('a legacy master with no tensions passes through unchanged', () => {
  const legacy = JSON.parse(JSON.stringify(ARC_MASTER));
  for (const u of legacy.decomposition) delete u.tension;
  const { context } = buildProjectSessionContext({
    master: legacy, sessionIndex: 2, episode: null, crossSession: {},
  });
  assert.strictEqual(context.decomposition.length, 3);
  assert.ok(context.decomposition.every((u) => u.tension === undefined));
});

// ---------------------------------------------------------------------------
// The Architect must SEE a gap rather than silently re-rank
// ---------------------------------------------------------------------------

test('an unresolvable unit_id keeps its slot instead of vanishing', () => {
  // THE BUG: filtering it out means the session's FIRST principle — if it is the
  // unresolvable one (re-carved out, renamed, grafted with a changed id) —
  // silently becomes the SECOND unit's, and the whole session opens on the wrong
  // bet with nothing logged. Keeping the slot makes the absence visible.
  const msgs = buildMode2Messages({
    master: {
      curriculum: [{ session_index: 2, units: ['gone', 'u3'] }],
      decomposition: [unit('u3')],
    },
    worldState: null,
    gaps: [],
    score: null,
    nextSessionIndex: 2,
  });
  const payload = JSON.parse(
    msgs[0].content.split('--- PROJECT STATE ---')[1].split('--- END OF PROJECT STATE ---')[0],
  );
  assert.deepStrictEqual(payload.units_this_session.map((u) => u.unit_id), ['gone', 'u3']);
  assert.strictEqual(payload.units_this_session[0].label, null);
  assert.strictEqual(payload.units_this_session[0].tension, null);
});

// ---------------------------------------------------------------------------
// The episode side — shape checks that were NOT part of the deferral
// ---------------------------------------------------------------------------

test('the episode tool requires all four tension fields and rejects blanks', () => {
  // Deferral D covered lead_instance membership and the verbatim-copy check —
  // NOT "are the four fields even present". Without this the Architect can emit
  // `tension: {}` and the episode validates and persists, and A3 opens on nothing.
  const { EPISODE_TOOL } = require('../../lib/architect-mode2.js');
  const t = EPISODE_TOOL.input_schema.properties.tension;
  for (const f of ['payoff_withheld', 'instances', 'pointer', 'hypothesis_line']) {
    assert.ok(t.required.includes(f), `${f} must be required`);
  }
  assert.strictEqual(t.properties.pointer.pattern, '\S');
  assert.strictEqual(t.properties.instances.minItems, 1);
});

test('episode.json DECLARES tension — additionalProperties is not a contract', () => {
  // architect-mode2.js calls schemas/episode.json "the validator's source of
  // truth" for the episode shape. Living on additionalProperties:true means the
  // day anyone tightens that object, the Architect's tension is dropped at write
  // time with no error and nothing to catch it.
  const schema = require('../../schemas/episode.json');
  assert.ok(schema.properties.tension, 'tension must be declared, not merely tolerated');
  assert.ok(!schema.required.includes('tension'),
    'requiring it would fail every episode authored against a legacy master');
});
