// @covers L2 (seeded from risk_register.md — claim not yet confirmed by a human)
// KNOWN GAPS — the oracle properties that do NOT currently hold (2026-09-08).
//
// WHY THIS FILE EXISTS. notes/specs/oracles_v1.md states 24 properties that must stay
// true however the code is rewritten. Most are pinned by a real test. Three are
// VIOLATED — the behavior is wrong today, and Taylor has ruled that the suite should
// say so out loud rather than look complete.
//
// A red test cannot live here: the deploy gate can never be waived, so a failing
// assertion would either block every push or teach everyone to ignore red. Each gap is
// therefore written against the INTENDED behavior and skipped, with the reason on the
// skip so it appears in every run's output. `# SKIP <reason>` in the TAP stream is the
// point of the file.
//
// THE RULE FOR THIS FILE, and it is what keeps it honest:
//   - A test here is written as if the bug were fixed. Un-skipping it after the fix
//     should make it pass unchanged. If it needs rewriting at that moment, it was
//     describing the bug rather than the property, and it was decoration.
//   - When a gap is closed, the test MOVES OUT of this file to sit beside the surface
//     it guards. This file only ever shrinks.
//   - Nothing gets skipped here to make a suite green. A gap arrives here only after
//     it is a ruled, written-down property in oracles_v1.md with a risk-register row.
//
// HONEST FLOOR: a skipped test proves nothing. It is a label on a known hole, not
// coverage. Its whole value is that the hole is named in the same place someone looks
// to find out what is guarded — which is strictly better than the hole being invisible.
//
// Origin: Taylor 2026-09-08 — "skip-mark them so the suite names the gaps."

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// ---------------------------------------------------------------------------
// GAP 1 — oracles D-5 · risk register L2
//
// THE PROPERTY: the same source carved twice produces the same carve. Not
// byte-identical — the same principles, the same count, the same order.
//
// WHAT HAPPENS INSTEAD: roughly one carve in three fails against IDENTICAL input, and
// the learner is told their material is the problem. That is the worst shape a failure
// can take here — it is loud, so they see it, and it is misattributed, so what they
// learn from it is that Summit does not work on their material.
//
// STATE: two fixes were ruled and neither has been written. This is the highest-
// frequency harm on the register: it is what a pilot user meets on day one.
//
// TO UN-SKIP: the test needs a deterministic seam to assert against — today the carve
// is one Opus call with no injection point, so "same input, same output" cannot be
// checked without spending real money per run. Fixing the flakiness and exposing that
// seam are the same piece of work.
// ---------------------------------------------------------------------------
test('the same source carved twice produces the same carve',
  { skip: 'KNOWN GAP (oracles D-5, register L2) — the decomposer fails ~1 in 3 on identical input and attributes it to the learner. Two fixes ruled, neither written. Needs a deterministic seam before this can be asserted at all.' },
  () => {
    assert.fail('placeholder — see the comment block above');
  });

// ---------------------------------------------------------------------------
// GAP 2 — CLOSED 2026-09-15. Moved out, per this file's own rule.
//
// oracles T-4 · risk register S1 — the stranded-scoring recovery fired only from a
// GET /result poll, so it depended on the learner coming back. A learner who
// finished a scan and closed the tab was never scored, received nothing, and
// nothing anywhere reported it. The recovery was never the problem; the TRIGGER
// was. It now also runs as an unawaited boot sweep (server.js), the same shape as
// the stranded-decompose sweep beside it, over sessions quiet for 15 minutes —
// Taylor's ruling 2026-09-15, not a default.
//
// The test that guards it now lives beside the code, in
// tests/unit/probe-stranded-scoring-sweep.test.js — eleven behavioral assertions
// driving the real sweep: the abandoned session, the mid-thought learner left
// alone, the reopened tab, the shared spend ceiling, the per-run cap, and the
// fail-soft paths. Counter-examples proven by injecting three separate bugs and
// watching a named case go red for each.
//
// NOTE FOR THE RECORD: the block that sat here was an `assert.fail` placeholder,
// not a written property, so nothing was carried across unchanged — the real
// assertions were written when the gap closed.

// GAP 3 — CLOSED 2026-09-08. Moved out, per this file's own rule.
//
// oracles C-2/C-1 · risk register C1 — the fluency drill decided consent for itself,
// passing a hardcoded `false` rather than reading profiles.consent_research. Taylor
// ruled 2026-09-08 that it reads the real column (rulings ledger #39).
//
// The test that guards it now lives beside the code, in
// tests/unit/fluency-drill.test.js — four behavioral assertions driving the real
// handler: consenting, non-consenting, a failed read (fails closed), and a missing
// profile row. Counter-example proven by restoring the literal and watching the
// consenting case go red.
//
// Deliberately behavioral rather than a grep over the lib file: the precedent is
// generation-failures.test.js, which stayed green for weeks while the instrument it
// guarded was dead, because it asserted the CALL existed and the call was never the
// problem.
// ---------------------------------------------------------------------------
