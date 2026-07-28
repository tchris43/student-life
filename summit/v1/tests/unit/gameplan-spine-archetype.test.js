// Tests for the `spine` + `mastery_archetype` fields on the gameplan contract
// (schemas/gameplan.json). Todo #121 W1/W2 (Scott's July-8 rework):
//   - mastery_archetype = the intended FORM of mastery for the project.
//   - spine = the committed world/lens the session's episode lives inside
//     (renamed 2026-07-17 from `bridging_world` to match the spec + live prompts).
// Both are persisted on the master so they recur to Agent 1 every returning session.
// This pins the HANDOFF fields' shape; the prompt behavior that populates them is
// separate (Drive/Scott). Supersedes tests/unit/bridging-world.test.js.
//
// KEY CONTRACT DECISION (todo #121): both fields are stored PERMISSIVELY for now —
// spine is a loose object, mastery_archetype is a free string — because the live
// A2/Architect prompts emit shapes/tokens richer than the canonical spec (spine =
// "world or lens with state"; the 'apply' archetype token is bare `apply`). A strict
// shape/enum would REJECT live synthesis, a worse failure than the strip bug we're
// fixing. Tighten once Scott confirms exact tokens/shape.
//
// Run: node --test tests/unit/gameplan-spine-archetype.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateGameplan } = require('../../lib/three-agent.js');

// A valid v2.2.0 gameplan (mirrors the three-agent.test.js fixture).
function baseGameplan() {
  return {
    schema_version: '2.2.0',
    mode: 'standalone',
    course_id: null,
    topic: 'Contribution margin',
    motivation: 'Wants to run a food franchise.',
    background_landscape: {
      items: [{ name: 'Jamba Juice', kind: 'interest', depth_notes: 'Follows the brand.' }],
      verified_item: 'Jamba Juice',
      verification_status: 'verified',
    },
    observed_relationship_to_material: 'Knows revenue vs cost loosely; no margin concept.',
    what_didnt_surface: 'No exposure to fixed vs variable costs.',
    analogical_domain: { domain: 'Jamba Juice', depth_notes: 'Follows the brand.' },
    posture: 'no history — start at Tier 4',
    principle_hierarchy: [
      { id: 'p1', label: 'Fixed vs variable costs', depends_on: [], analogical_rating: 'strong', type: 'trunk' },
    ],
    source_material_refs: null,
  };
}

function validWorld() {
  return {
    opening: "You're three weeks into running your Jamba Juice franchise and the numbers just came in — best-selling smoothie line, but less money. Where do you start?",
    setting: 'You just took over a Jamba Juice franchise.',
    role: 'the owner-operator making the money calls.',
    tension: "You can't tell if the new smoothie line makes money.",
    stakes: 'Get it wrong and you bleed cash; right and you can expand.',
  };
}

// ---- spine ----------------------------------------------------------------

// The core W2 fix. Counter-example: fails if `spine` weren't registered in
// properties — with top-level additionalProperties:false, an unknown property is
// rejected, so a valid spine would fail (this is exactly the strip bug — the field
// was named `spine` by the prompt but the schema only had `bridging_world`).
test('gameplan WITH a valid spine (world shape) → valid', () => {
  const g = baseGameplan();
  g.spine = validWorld();
  assert.equal(validateGameplan(g).valid, true);
});

// Optional during rollout — absent is still valid.
// Counter-example: fails if spine got added to top-level `required`, which would
// break standalone + pre-rework gameplans.
test('gameplan WITHOUT spine → valid (optional)', () => {
  assert.equal(validateGameplan(baseGameplan()).valid, true);
});

// LOOSE shape (todo #121): spine must accommodate "world OR lens, with state" — a
// richer shape than the original 5 world fields. Counter-example: fails if spine's
// inner additionalProperties were set back to false (the old bridging_world
// contract), which would reject the live A2 spine and break synthesis.
test('spine with extra fields beyond the 5 world keys (lens/state) → valid', () => {
  const g = baseGameplan();
  g.spine = { ...validWorld(), lens: 'a chessboard', state: { move: 3 } };
  assert.equal(validateGameplan(g).valid, true);
});

// LOOSE shape: a partial world (only some keys) is accepted — the 5 keys are
// documented-optional, not required. Counter-example: fails if an inner `required`
// list were reintroduced.
test('spine with only a subset of world keys → valid (inner keys optional)', () => {
  const g = baseGameplan();
  g.spine = { setting: 'You run a store.', tension: 'Costs are rising.' };
  assert.equal(validateGameplan(g).valid, true);
});

// Type guard — spine must be an object (a container), not a bare string.
// Counter-example: fails if spine's `type` were dropped/changed to allow strings.
test('spine as a bare string → invalid', () => {
  const g = baseGameplan();
  g.spine = 'you run a store';
  assert.equal(validateGameplan(g).valid, false);
});

// ---- mastery_archetype ----------------------------------------------------

// The core W1 fix. Counter-example: fails if mastery_archetype weren't registered
// in properties — top-level additionalProperties:false would reject it (this is the
// strip bug: the prompt emits it, the schema threw it away).
test('gameplan WITH mastery_archetype → valid', () => {
  const g = baseGameplan();
  g.mastery_archetype = 'produce_the_artifact';
  assert.equal(validateGameplan(g).valid, true);
});

// Optional — absent is valid (standalone / pre-rework).
// Counter-example: fails if mastery_archetype were added to top-level `required`.
test('gameplan WITHOUT mastery_archetype → valid (optional)', () => {
  assert.equal(validateGameplan(baseGameplan()).valid, true);
});

// Permissive string (NOT enum) FOR NOW — the live 'apply' token is bare `apply`,
// not the canonical `apply_to_live_case`, so a non-canonical value must pass or
// live synthesis breaks. Counter-example: fails if mastery_archetype were locked to
// a strict enum that excludes `apply` — which would reject live A2/Architect output.
test('mastery_archetype = live "apply" token → valid (string, not strict enum)', () => {
  const g = baseGameplan();
  g.mastery_archetype = 'apply';
  assert.equal(validateGameplan(g).valid, true);
});

// Type guard — must be a string, not an object.
// Counter-example: fails if the `type: string` constraint were dropped.
test('mastery_archetype as an object → invalid', () => {
  const g = baseGameplan();
  g.mastery_archetype = { form: 'produce_the_artifact' };
  assert.equal(validateGameplan(g).valid, false);
});

// ---- close_spec (#195 item 2) ---------------------------------------------

// The core item-2 fix: A2 authors the close spec so A3 executes rather than
// improvises. Counter-example: fails if close_spec weren't registered in
// properties — top-level additionalProperties:false would reject it (same strip
// bug that hit mastery_archetype).
test('gameplan WITH close_spec {form, scope, rubric} → valid', () => {
  const g = baseGameplan();
  g.close_spec = {
    form: 'run the framework on a foreign case',
    scope: 'the full margin-vs-volume schema built this session',
    rubric: ['name which line loses money', 'show the per-unit margin'],
  };
  assert.equal(validateGameplan(g).valid, true);
});

// Optional + additive — absent is valid (every pre-2026-07-28 gameplan).
// Counter-example: fails if close_spec were added to top-level `required`.
test('gameplan WITHOUT close_spec → valid (optional)', () => {
  assert.equal(validateGameplan(baseGameplan()).valid, true);
});

// Loose inner shape FOR NOW (additionalProperties:true, no inner key required) —
// matches spine/mastery_archetype rollout so live synthesis is never rejected.
// Counter-example: fails if any inner key were made required, or additionalProperties
// were flipped to false, before Scott's close-spec prompt is locked.
test('close_spec with only rubric + an extra key → valid (inner keys optional/loose)', () => {
  const g = baseGameplan();
  g.close_spec = { rubric: ['use Isaiah 13 in your answer'], notes: 'relational domain' };
  assert.equal(validateGameplan(g).valid, true);
});

// Type guards on the documented inner fields.
// Counter-example: fails if rubric's `array` type or form's `string` type were dropped.
test('close_spec.rubric as a string (not array) → invalid', () => {
  const g = baseGameplan();
  g.close_spec = { rubric: 'name the margin' };
  assert.equal(validateGameplan(g).valid, false);
});

// ---- both together, on a project-shaped gameplan --------------------------

// The realistic master shape: both fields present alongside each other.
test('gameplan WITH both spine and mastery_archetype → valid', () => {
  const g = baseGameplan();
  g.spine = validWorld();
  g.mastery_archetype = 'living_analogy';
  assert.equal(validateGameplan(g).valid, true);
});
