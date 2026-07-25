// Unit tests for server.resolveProberPrompt — the two-mode probe (Gap-Finder /
// Pre-Test) → Prober system-prompt selection (2026-07-22, Taylor).
//
// The learner picks a mode before the probe; the choice rides on each /api/chat
// turn as req.body.probeMode. resolveProberPrompt maps it to a prompt, falling
// back to the base Prober while the variant is still a placeholder (Scott has not
// authored the real pedagogy yet) or when the mode is unknown/absent.
//
// Loader is injected so the branch logic is tested without touching real files.
// Run: node --test tests/unit/probe-mode-prompt.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const server = require('../../server.js');

// Fake loader: returns canned text per key; a placeholder carries the sentinel.
function loaderWith(overrides = {}) {
  const files = {
    agent_prober: 'BASE PROBER PROMPT',
    agent_gapfinder: '# PLACEHOLDER — ENGINEERING SCAFFOLD, NOT SCOTT\'S PEDAGOGY\nbrief',
    agent_pretest: '# PLACEHOLDER — ENGINEERING SCAFFOLD, NOT SCOTT\'S PEDAGOGY\nbrief',
    ...overrides,
  };
  return (key) => {
    if (!(key in files)) throw new Error(`ENOENT: ${key}`);
    return files[key];
  };
}

test('gapfinder while placeholder → falls back to base Prober', () => {
  const out = server.resolveProberPrompt('gapfinder', loaderWith());
  assert.equal(out, 'BASE PROBER PROMPT');
  // Counter-example: fails if the sentinel check is dropped — a half-written
  // scaffold would run as the live diagnostic system prompt.
});

test('pretest while placeholder → falls back to base Prober', () => {
  assert.equal(server.resolveProberPrompt('pretest', loaderWith()), 'BASE PROBER PROMPT');
});

test('gapfinder once Scott authors it (no sentinel) → uses the variant', () => {
  const load = loaderWith({ agent_gapfinder: 'REAL GAP-FINDER PEDAGOGY' });
  assert.equal(server.resolveProberPrompt('gapfinder', load), 'REAL GAP-FINDER PEDAGOGY');
  // Counter-example: fails if the mode were ignored — the whole feature is inert.
});

test('pretest once authored (no sentinel) → uses the variant', () => {
  const load = loaderWith({ agent_pretest: 'REAL PRE-TEST PEDAGOGY' });
  assert.equal(server.resolveProberPrompt('pretest', load), 'REAL PRE-TEST PEDAGOGY');
});

test('unknown mode → base Prober', () => {
  assert.equal(server.resolveProberPrompt('sneaky', loaderWith()), 'BASE PROBER PROMPT');
});

test('absent mode (undefined / null / empty) → base Prober', () => {
  const load = loaderWith();
  for (const m of [undefined, null, '', 'AGENT_GAPFINDER']) {
    assert.equal(server.resolveProberPrompt(m, load), 'BASE PROBER PROMPT');
  }
  // Counter-example: fails if the match were case-insensitive or non-strict —
  // untrusted body input must not select a variant except by exact literal.
});

test('variant file missing/unreadable → base Prober (no throw)', () => {
  // gapfinder key absent from the fake fs → loader throws → caught → base Prober.
  const load = (key) => {
    if (key === 'agent_prober') return 'BASE PROBER PROMPT';
    throw new Error('ENOENT');
  };
  assert.equal(server.resolveProberPrompt('gapfinder', load), 'BASE PROBER PROMPT');
});

test('real repo wiring: Scott has authored both mode prompts → each resolves to its own variant', () => {
  // No injected loader → exercises the real loadActivePrompt against the committed
  // prompt files. Scott authored the Gap-Finder + Pre-Test prompts (441f104 + the
  // pretest update, 2026-07-24): the ENGINEERING SCAFFOLD sentinel is gone from both,
  // so each mode now resolves to its OWN prompt, no longer the base Prober. (This is
  // the flip tests 3-4 above anticipated with injected loaders — now true in the repo.)
  // Counter-example: fails if a mode regressed to the base Prober or an empty prompt.
  const base = server.resolveProberPrompt('nomode');
  const gap = server.resolveProberPrompt('gapfinder');
  const pre = server.resolveProberPrompt('pretest');
  assert.ok(gap.length > 0 && pre.length > 0, 'both mode prompts are non-empty');
  assert.notEqual(gap, base, 'gapfinder is authored → its own variant, not base');
  assert.notEqual(pre, base, 'pretest is authored → its own variant, not base');
  assert.ok(/GAP-FINDER/.test(gap), 'gapfinder resolves to the Gap-Finder prompt');
  assert.ok(/PRE-TEST/.test(pre), 'pretest resolves to the Pre-Test prompt');
});
