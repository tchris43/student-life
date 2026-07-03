// Tests for the Bridging-mode `bridging_world` field on the gameplan contract
// (schemas/gameplan.json). Bridging is the DEFAULT teaching mode (Taylor
// 2026-07-03): A1 opens an immersive world, A2 captures it into bridging_world,
// A3 stays inside it. This pins the HANDOFF field's shape — the prompt behavior
// that populates it is separate (Drive/Scott).
//
// Run: node --test tests/unit/bridging-world.test.js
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
    huge_vein: 'Runs everything through a store he imagines owning.',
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

// Counter-example: fails if bridging_world weren't registered in properties —
// with additionalProperties:false, an unknown property is rejected, so a valid
// world would fail. This proves the field is a first-class part of the contract.
test('gameplan WITH a valid bridging_world → valid', () => {
  const g = baseGameplan();
  g.bridging_world = validWorld();
  assert.equal(validateGameplan(g).valid, true);
});

// Optional during rollout — absent is still valid (inert until prompts populate it).
// Counter-example: fails if bridging_world got added to `required`, which would
// break every existing/pre-bridging gameplan.
test('gameplan WITHOUT bridging_world → valid (optional)', () => {
  assert.equal(validateGameplan(baseGameplan()).valid, true);
});

// When present, all four fields are required.
// Counter-example: fails if the inner `required` were dropped, letting A2 emit a
// half-built world (e.g. a role with no tension) that A3 can't inhabit.
test('bridging_world missing a required inner field (stakes) → invalid', () => {
  const g = baseGameplan();
  g.bridging_world = validWorld();
  delete g.bridging_world.stakes;
  assert.equal(validateGameplan(g).valid, false);
});

// Locked shape — no stray fields.
// Counter-example: fails if additionalProperties:false were removed from the
// inner object, letting the world's shape drift out from under A3's prompt.
test('bridging_world with an unknown extra field → invalid', () => {
  const g = baseGameplan();
  g.bridging_world = { ...validWorld(), mood: 'tense' };
  assert.equal(validateGameplan(g).valid, false);
});

// Wrong type — bridging_world must be an object, not a string.
test('bridging_world as a bare string → invalid', () => {
  const g = baseGameplan();
  g.bridging_world = 'you run a store';
  assert.equal(validateGameplan(g).valid, false);
});
