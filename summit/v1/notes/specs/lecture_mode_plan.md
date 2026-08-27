# Lecture Mode — build plan

**Date:** 2026-08-17 · **Spec:** `lecture_mode_spec.md` · **Status:** ⬜ not started

Every load-bearing HOW-decision here was ruled by Taylor on 2026-08-17 (see the spec).
This file records the build order and, more importantly, **the isolation guarantee** —
what gets touched and what provably does not.

---

## The isolation guarantee (spec A7)

The seam already exists and is already exercised by three modes.
`resolveProberPrompt(mode, load)` (`server.js:8318`) whitelists mode literals and
falls back to the base Prober on anything unknown. Its own AUDIT note calls out that
`mode` is untrusted client input and the whitelist is what keeps it safe — adding one
more literal preserves that property exactly.

**Touched:**

| File | Change |
|---|---|
| `prompts/agent_lecture.md` | **new** |
| `lib/lecture-decompose.js` | **new** — copied decompose tool + prompt loader |
| `server.js` | add `'lecture'` to the `resolveProberPrompt` whitelist; flag-gated branch in configure |
| `public/professor.html` · `public/student.html` | remove the Pre-Test option; add Lecture (flag-gated) |
| `public/admin.html` | add `agent_lecture` to the prompt-editor list |

**NOT touched — and A7 fails if any of these move:**
`prompts/agent_decomposer.md` · `prompts/agent_gapfinder.md` · `prompts/agent_prober.md` ·
`prompts/agent_pretest.md` · `DECOMPOSE_TOOL` and `EMIT_REPORTS_TOOL` in `lib/probe-v2.js` ·
the `mode: null` default branch (22 of 28 materials ride it) · `DISCLOSURE_NOTICES`
(`completion` already exists — spec A4).

---

## Build order

Each step lands independently and leaves the tree green.

**1. Hide Pre-Test.** Remove the option from `professor.html:454` and
`student.html:561`. Leave the `resolveProberPrompt` branch, `agent_pretest.md`, and the
one published Pre-Test material untouched (spec F5). *Verify: that material still runs.*

**2. Flag + mode literal.** `LECTURE_MODE_ENABLED`, default **off**. Add `'lecture'` to
the whitelist. *Verify: flag off ⇒ mode unreachable and no existing behavior differs
(spec A8); the existing whitelist unit tests still pass.*

**3. `lib/lecture-decompose.js`.** A copy of `DECOMPOSE_TOOL` plus one field —
`assumed_knowledge`: what the material takes the reader to already know. Copied, not
shared, per spec A7's rationale. *Verify: shared `DECOMPOSE_TOOL` is byte-identical to
`main`.*

**4. `prompts/agent_lecture.md`.** Probes the `assumed_knowledge` set only. Reuses the
Gap-Finder's neutrality rule and its one-rung-down rule; does **not** import its scan
sizing (spec A6 — length follows the set).

**5. The annotated outline.** Bullet per topic from the principle hierarchy; learning
objective only where a gap was marked; cap 3 (spec A1/A2/A3).

**6. The two empty/large paths.** Empty `assumed_knowledge` ⇒ no probe, plain outline
(F1). Set larger than the 3–8 clamp ceiling ⇒ wide scan (F2).

---

## Known-thin spots, flagged rather than hidden

- **Steps 5 and 6 are where the real behavior lives** and neither has a tested analogue
  to mirror — steps 1–4 are all shape. Expect the rework to land there.
- **The three Claude-filled numbers** (cap 3, the F2 threshold, A6's length rule) are
  the first three things to move if the output feels wrong. They are marked in the spec.
- **~~`report_mode: 'completion'` is untested end-to-end.~~ MOOT 2026-08-27.** A professor
  can no longer set a level; every professor material is pinned to the top of the ladder
  and the STUDENT's own choice is the only thing that moves. Completion-only is not a mode
  to configure — it is the state every learner is in until they choose otherwise, and it is
  now exercised on every session rather than by a level nobody had used. The risk that
  replaces it: **verify a real professor view where NO student has shared**, which is what
  Reynolds will actually see on day one and reads as a broken feature if nothing explains
  it.
- **No eval.** Per CLAUDE.md, a load-bearing LLM judgment needs a real-data eval as its
  ship gate. The judgment here is *"what does this document assume?"*, it is silent when
  wrong, and it has no eval. Ship dark until it does.

---

## Verification (deploy gate + manual)

1. Full unit tier green, including the existing `resolveProberPrompt` whitelist tests.
2. `git diff` shows **zero** lines in the NOT-touched list above.
3. Flag off: an existing gapfinder material and the Pre-Test material both run unchanged.
4. Flag on, Taylor-run: upload one lecture, take the probe, read the outline.
