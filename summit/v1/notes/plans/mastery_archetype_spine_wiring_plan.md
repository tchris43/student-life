# Plan — persist `mastery_archetype` + `spine` on the gameplan contract (todo #121, W1+W2)

**Date:** 2026-07-17 · **Author:** Taylor (decisions) / Claude (writeup+build)
**Scope:** todo #121 wiring items **W1** (persist + deliver mastery_archetype + spine)
and **W2** (reconcile `spine` vs `bridging_world` name). W3–W6 are OUT of this pass.

This is a **modification to an existing load-bearing flow** (the A1→A2→A3 gameplan
contract), so per CLAUDE.md the standalone SPEC is skipped; the behavior contract +
acceptance cases live inline here.

---

## Bottom line (plain language)

Summit is supposed to remember two things per project — **what kind of mastery** the
learner is going for (`mastery_archetype`) and **the story/world** the lessons live inside
(`spine`). Today it forgets both, so every session restarts the story. Root cause: the A2
synthesis "form" ([schemas/gameplan.json](../../schemas/gameplan.json)) has no boxes for
those two fields **and** rejects anything not on the form (`additionalProperties: false`),
so A2's answers get stripped before they're saved. Four live projects prove it (all missing
both fields across two months). The live A2/A3/Architect prompts (updated 2026-07-17)
already ask for `spine` + `mastery_archetype` — the schema is the only thing lagging.

## The behavior contract (acceptance / failure)

- **A1 (given** a fresh project, session 1 **when** A2 synthesizes the master **then**
  `master_gameplan.mastery_archetype` and `master_gameplan.spine` persist non-null
  when A2 emits them (were silently stripped before).
- **A2 (given** a returning session (2+) **when** A1-returning's PROJECT CONTEXT is
  assembled **then** it contains `mastery_archetype` + `spine` — **already true for free:**
  A1-returning is handed the whole master ([server.js:1443](../../server.js)).
- **A3 (given** one of the 4 existing projects (Econ/Physics/GTM/Econ-CH34) **when** its
  next session runs **then** A3 finds the world under `spine` (migration renames it from
  `bridging_world`, matching the live A3 prompt which looks for `spine`).
- **F1 (given** an old stored gameplan with `bridging_world` **when** it is read **then**
  no error — old rows are not re-validated on read (schema_version note), and the migration
  moves the 4 that exist.
- **F2 (given** A2 emits `spine`/`mastery_archetype` with an unexpected shape/value
  **when** validated **then** it must NOT reject (see permissive decision below) — a
  strict shape/enum here would break *live* synthesis, a worse failure than the strip.

## Changes (4 files + 1 migration)

1. **[schemas/gameplan.json](../../schemas/gameplan.json)** — rename property
   `bridging_world` → `spine`; add `mastery_archetype`. Both optional. Top-level
   `additionalProperties:false` stays (that tightness is intentional; we only widen the
   allow-set by two keys).
2. **[schemas/master_gameplan.json](../../schemas/master_gameplan.json)** — add explicit
   `spine` + `mastery_archetype` boxes (already `additionalProperties:true`, so this is
   documentation + first-class registration; the Architect emits archetype today).
3. **[server.js](../../server.js) `getGameplanTool`** — mention the two new fields in the
   tool description so A2 knows the boxes exist.
4. **[tests/unit/bridging-world.test.js](../../tests/unit/bridging-world.test.js)** →
   rename to spine + retarget: spine persists, mastery_archetype persists, both optional,
   spine-as-bare-string rejected (must be object).
5. **migrations/050_*.sql** — rename `bridging_world` → `spine` key inside
   `master_gameplan` JSON on the 4 live rows. Additive/idempotent. Archetype backfill =
   Scott's call (deferred).

## Decisions

1. **Name = `spine`** (Taylor). Spec + all live prompts already say `spine`; renaming
   aligns data to them. No prompt anywhere references `bridging_world` (verified) → the
   rename has zero prompt/code blast radius beyond the 4-row migration.
2. **Fix both forms** (Taylor).
3. **~~`mastery_archetype` = strict enum of 4~~ → free string FOR NOW (Claude, deviation
   from Taylor's approval — flagged).** The live prompts emit `produce_the_artifact` /
   `living_analogy` / `master_the_artifact` verbatim but the "apply" archetype is written
   `apply`, **not** the canonical `apply_to_live_case`. Locking the enum would reject live
   synthesis. String still fixes the strip; tighten to enum once Scott confirms the exact
   4 tokens.
4. **~~`spine` = strict 5-field world (keep today's shape)~~ → loose object FOR NOW
   (Claude, deviation — flagged).** agent2's live draft describes spine as "the committed
   world **or lens**, with its current state" — richer than
   `{opening,setting,role,tension,stakes}`. A strict shape would reject live synthesis.
   Loose object (documented world fields optional) accommodates world/lens/state; tighten
   once Scott's spine shape lands (also W2's "accommodate both modes" note).

**Both deviations are the safe direction** (avoid rejecting live synthesis) and are
reversible — they gate on Scott confirming exact tokens/shape.

## Out of scope (todo #121 remainder)

W3 (per-archetype world *state* carried across sessions), W4 (handoff-parser 6→3 / 7-field
changes + `huge_vein` de-require), W5 (firstcontact `end_intake` check + publish hygiene),
W6 (double-synthesis telemetry + transfer-answer capture). Follow-on passes.
