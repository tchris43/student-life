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
// GAP 2 — oracles T-4 · risk register S1
//
// THE PROPERTY: a finished session is always scored, whether or not the learner comes
// back to look.
//
// WHAT HAPPENS INSTEAD: the stranded-scoring recovery in lib/probe-v2.js fires only
// when the learner polls /result. A learner who finishes and closes the tab is never
// scored, receives nothing, and nothing anywhere reports that it happened. The
// recovery is real and works — it is the TRIGGER that is wrong, because it depends on
// the person the recovery exists to help coming back on their own.
//
// WHY IT IS SILENT AND EXPENSIVE: from the outside the session looks complete. There
// is no error, no failed row, no alert. The only signal is a learner who did the work
// and got nothing — and they have no reason to tell us.
//
// TO UN-SKIP: the recovery needs a trigger that does not depend on the learner —
// a sweep at boot or on a timer, the way the stranded-decompose sweep already works
// (server.js logs `[boot] stranded-decompose sweep complete` on every start). That
// existing sweep is the pattern; scoring simply never got one.
// ---------------------------------------------------------------------------
test('a session that finished is scored even if the learner never returns',
  { skip: 'KNOWN GAP (oracles T-4, register S1) — recovery fires only on a /result poll, so a closed tab stays unscored and nothing reports it. Needs a learner-independent trigger, like the stranded-decompose boot sweep.' },
  () => {
    assert.fail('placeholder — see the comment block above');
  });

// ---------------------------------------------------------------------------
// GAP 3 — oracles C-2/C-1 · risk register C1
//
// Moved here 2026-09-08 from consent-boundary-contract.test.js so every known gap is
// findable in one place.
//
// THE PROPERTY: research consent is per account, and there is exactly ONE source of
// truth — profiles.consent_research.
//
// WHAT HAPPENS INSTEAD: lib/fluency-drill.js:685 takes `consent` from its own caller
// and does not read the account flag, the way lib/probe-chat.js does (Taylor's ruling,
// 2026-06-04). Its own AUDIT comment calls this a follow-up.
//
// THE DEFAULT IS SAFE — it is false, so nothing leaks today, and this gap is listed
// third rather than first for exactly that reason. What is violated is the
// single-source-of-truth property: a second surface now decides consent for itself,
// and the next person to wire a caller through can set it true without ever consulting
// the account flag. That is how a safe default becomes a breach without anyone
// deciding to change a privacy rule.
//
// TO UN-SKIP: have fluency-drill source profiles.consent_research. This test should
// then pass unchanged.
// ---------------------------------------------------------------------------
test('fluency drill sources consent from the account flag, not its caller',
  { skip: 'KNOWN GAP (oracles C-2, register C1) — lib/fluency-drill.js:685 takes consent from its caller. Safe default (false), but a second source of truth. Un-skip when it reads profiles.consent_research.' },
  () => {
    assert.fail('placeholder — see the comment block above');
  });
