// @covers S8 (seeded from risk_register.md — claim not yet confirmed by a human)
// =====================================================================
// rubric-version-contract.test.js — the shared surface #321 moved
// =====================================================================
// WHY THIS FILE EXISTS. `rubric_version` was a single global constant read at
// seven sites across server.js and db.js. #321 made it PER ROW — computed rows
// carry one version, legacy rows keep the other — and that is a shared-surface
// change with more than one consumer, so the blast-radius pass applies and this
// is its contract test.
//
// The blast-radius pass wrote the spec for this file. Each assertion below is one
// surfaced "consumer X assumes OLD behavior Y", converted into an invariant on
// the surface itself rather than a test per consumer.
//
// THE INVARIANT: a row's version describes THAT ROW's provenance. A row scored
// from parts says computed; a row that fell back to A4's typed number says
// legacy. Any change that reintroduces one global answer breaks the distinction
// the bump exists to draw — and breaks it silently, because both strings are
// well-formed and nothing throws.
//
// HONEST FLOOR (same as the blast-radius pass this came from): this pins the
// contract for the consumers we could GREP. It cannot cover a consumer nobody
// found — a research export or a dashboard reading rubric_version out of the
// scores table by string comparison lives outside this process and outside this
// file. Downstream SQL that hardcodes 'scott-v1-2026-05-22' will silently match
// nothing on computed rows. That is a real gap and this test does not close it.

const test = require('node:test');
const assert = require('node:assert');
const {
  computeSessionScore,
  RUBRIC_VERSION_LEGACY,
  RUBRIC_VERSION_COMPUTED,
} = require('../../lib/computed-score');

test('the two versions are distinct, non-empty strings', () => {
  // The whole point of the bump. If these ever collapse to one value, every
  // assertion below still passes while the distinction is gone.
  assert.notStrictEqual(RUBRIC_VERSION_LEGACY, RUBRIC_VERSION_COMPUTED);
  assert.ok(RUBRIC_VERSION_LEGACY.length > 0);
  assert.ok(RUBRIC_VERSION_COMPUTED.length > 0);
});

test('the legacy string is UNCHANGED — old rows must keep matching', () => {
  // Consumer assumption: anything that already filtered on this exact string —
  // in a research export, a migration, a dashboard query — keeps working. This
  // change adds a new value; it must never rewrite the old one.
  assert.strictEqual(RUBRIC_VERSION_LEGACY, 'scott-v1-2026-05-22');
});

test('server.js reads the legacy constant rather than re-typing it', () => {
  // Consumer: server.js held its own string literal. Two literals meaning one
  // constant is how a version stamp drifts — one gets bumped, the other does not,
  // and rows disagree with each other for a reason nobody can see.
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.ok(
    /const RUBRIC_VERSION = RUBRIC_VERSION_LEGACY;/.test(src),
    'server.js must derive RUBRIC_VERSION from lib/computed-score.js, not re-declare the literal',
  );
});

test('a row scored FROM PARTS is stamped computed', () => {
  const r = computeSessionScore({ score: 62, principle_scores: [{ k: 8, n: 18 }] });
  assert.strictEqual(r.rubricVersion, RUBRIC_VERSION_COMPUTED);
});

test('a row that could NOT be computed yields no version to stamp', () => {
  // The negative half, and the assertion that actually protects the surface. The
  // caller falls back to RUBRIC_VERSION_LEGACY precisely because this returned
  // null. COUNTER-EXAMPLE: make computeSessionScore return a result with
  // rubricVersion set on the no-parts path — every legacy row then reads
  // v2-computed and the two populations can never be separated again.
  assert.strictEqual(computeSessionScore({ score: 62 }), null);
  assert.strictEqual(computeSessionScore({ score: 62, principle_scores: [] }), null);
  assert.strictEqual(computeSessionScore({ principle_scores: [{ k: 0, n: 0 }] }), null);
});

test('the SCHEMA half is unconditional — it must not sit behind the flag', () => {
  // The asymmetry that makes the cutover safe, and the easiest thing to get
  // wrong by "tidying" both halves behind one flag.
  //
  // record_score is a FORCED tool call. If Scott's new scorer emits
  // `application_score` into a schema that does not accept it, validation fails
  // and NO SCORE IS WRITTEN AT ALL — the learner finishes a session and gets
  // nothing, for doing the right thing. That is bug #290, exactly. So the schema
  // must accept the field with the flag OFF, before his prompt publishes.
  const { SCORING_TOOL_SCHEMA } = require('../../server');
  const app = SCORING_TOOL_SCHEMA.properties.application_score;
  assert.ok(app, 'application_score must be accepted regardless of COMPUTED_SCORE_ENABLED');
  assert.ok(!(SCORING_TOOL_SCHEMA.required || []).includes('application_score'),
    'and it must stay OPTIONAL — an absent transfer is the normal case, not an error');
});

test('the COMPUTED half IS behind the flag — deploy is not cutover', () => {
  // Flipping the number changes what every learner and professor sees, silently,
  // on rows that look identical either way — and the currently-live A4 already
  // emits principle_scores, so this would take effect the moment it deployed.
  // It waits for the joint cutover with Scott's prompt and his acceptance test.
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.ok(
    /isFlagOn\('COMPUTED_SCORE_ENABLED'\) \? computeSessionScore\(scoreInput\) : null/.test(src),
    'the computation must be gated; the schema must not be',
  );
});

test('a cutover that never takes is LOGGED, not silent', () => {
  // Intent-check finding, 2026-08-25. With the flag ON but nothing computable —
  // A4 emitting the counts under a different key, say — the row persists with the
  // legacy version and the typed number, byte-identical to a flag-off row. A
  // cutover that silently never fires would then look exactly like one nobody
  // switched on, and `_score_model_typed` (kept precisely to answer "how far off
  // is the model?") would have nothing to explain the silence.
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.ok(
    /COMPUTE SKIPPED/.test(src),
    'the flag-on-but-not-computable branch must announce itself',
  );
});

test('the three client-facing sites report the ROW\'s version, not the global', () => {
  // Consumers: the SSE score event on the end_loop path, the SSE score event on
  // the tool-dispatch path, and the /api/score JSON response. All three used to
  // interpolate the global constant directly. Each would now report `v1` on a
  // row persisted as `v2-computed` — a client and a database disagreeing about
  // the same row, with nothing anywhere logging that they differ.
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const perRow = (src.match(/rubric_version: result\.rubricVersion,/g) || []).length;
  assert.strictEqual(perRow, 3, 'all three response sites must read the per-row value');
  assert.ok(
    !/rubric_version: RUBRIC_VERSION,/.test(src),
    'no response site may still interpolate the global constant',
  );
});
