# Prompt Overhaul 2026-06-30 — Integration Tracking

**Purpose:** single synced record of Scott's 2026-06-30 Agent 2/3 (+ Fluency) prompt overhaul and everything the backend had to change to fold it in. Any agent/conversation working this repo should read this to know what landed vs. what's still pending. Started 2026-07-01 (Claude, for Taylor).

**Source:** shared-todo #74 + `shared_files: summit/v1/prompts/2026-06-30/_CHANGES_OVERVIEW.md`. Scott owns the pedagogy; this doc is the engineering fold-in.

---

## What Scott changed (pedagogy)

1. **Dependency-ordered building (A2).** Decompose by mapping dependencies; a unit is passed over only if nothing downstream depends on it. Importance sets dwell-time, never whether a unit is built. Kills the verse skip-aheads.
2. **Tiers 1–4 = a pure scaffolding dial.** Same learning loop at every tier; only scaffolding amount varies. **Every learner enters at Tier 4** (minimal scaffolding); A3 descends only as production thins. Stalling is a named descent trigger.
3. **A2 no longer pre-assigns a starting tier.** It hands forward **descent calibration** from accumulated project history (never from a single prior-session moment). Structurally removes the posture-misread bug.
4. **Tier 5 deleted as a tier** (enum is now 1–4). A wrong chain is a *condition* handled by the universal collide move + Fluency Repair, not a scaffolding level. "Incorrect reasoning" survives only as a **production profile** that Agent 4 + Probe Scorer measure — those two are unchanged on purpose.
5. **Reflect-and-upgrade banned in A3.** Mirroring the learner's words = OK; sharpening their rough reasoning into cleaner language = not. Polishing belongs to consolidation (Fluency), learner-generated.
6. **Correct-answer-as-incomplete** strengthened (no tallying, no "thing to sharpen").
7. **Fluency aligned** to the 1–4 ladder; T5 routes to Repair-Then-Drill; calibrated start kept.
8. **New: per-principle `type` (trunk/leaf).** A2 now emits `type` on each principle, computed over the **master** dependency graph. Trunk = something depends on it (Fluency may only *consolidate*); leaf = nothing depends on it (Fluency may *originate*). Default to **trunk** when ambiguous. This activates the structural half of the Fluency encoding record (`notes/specs/fluency_a2_edits.md` EDIT 2).

---

## Backend decisions (Taylor, 2026-07-01)

- **`posture` field → repurposed to a free-text descent-calibration string** (not dropped, not always-"tier_4"). Most faithful to Scott's design; honors his "no *new* field" note by repurposing the existing one. A2 writes e.g. `"no history — start at Tier 4"` (session 1) or accumulated-history notes (project session 2+). A3 reads it as prose, not an enum.
- **`type` (trunk/leaf) → allowed + expected but NOT hard-required** in the schema. So a stray A2 omission doesn't fail synthesis (Ajv retry + Fluency null-fallback already cover it). Landing the new A2 prompt without allowing `type` would break synthesis (principle items are `additionalProperties: false`).
- **`schema_version` bumped 2.1.0 → 2.2.0** (posture shape change is material). Old stored gameplans keep 2.1.0 and are NOT re-validated on read (validation only runs at synthesis), so resumes don't break.

---

## Backend touch-points — checklist

| # | Change | File / loc | Status |
|---|--------|-----------|--------|
| B1 | `posture`: enum → string (descent-calibration), new description | `schemas/gameplan.json` | ✅ |
| B2 | `principle_hierarchy` items: add optional `type` enum [trunk, leaf] | `schemas/gameplan.json` | ✅ |
| B3 | `schema_version` const 2.1.0 → 2.2.0 + description | `schemas/gameplan.json` | ✅ |
| B4 | `produce_gameplan` tool description: drop "starting tier_1..tier_5" posture language | `server.js` ~741 | ✅ |
| B5 | `end_loop` `tier` field: max 5 → 4, "(1-5)" → "(1-4)" | `server.js` ~799-803 | ✅ |
| B6 | A2 mock fixture: `schema_version` 2.2.0, `posture` string, add `type` to mock principles | `server.js` ~975-996 | ✅ |
| B7 | Test fixtures: schema_version 2.2.0, posture string, `type` on principles | `tests/unit/{call-model-with-tool,three-agent}.test.js` | ✅ |

## Prompt-file swaps — checklist

Live files (what the runtime serves — source of truth per Scott's overview) get replaced:

| shared_files source (2026-06-30/) | repo target | Status |
|---|---|---|
| `agent2_live_6_30.md` | `prompts/agent2.md` | ✅ |
| `agent3_live_6_30.md` | `prompts/agent3.md` | ✅ |
| `Agent2_Demo_Standalone_Prompt_6_30.md` | `prompts/demo/agent2_demo_standalone.md` | ✅ |
| `Agent3_Demo_Standalone_Prompt_6_30.md` | `prompts/demo/agent3_demo_standalone.md` | ✅ |
| `agent2_why_summit_developer_v0_1_6_30.md` | `prompts/agent2_why_summit.md` | ✅ |
| `agent3_why_summit_developer_v0_2_6_30.md` | `prompts/agent3_why_summit.md` | ✅ |
| `agent1_returning_live_6_30.md` | `prompts/agent1_returning.md` | ✅ |
| `Fluency_Mode_Drill_Prompt_Developer_6_30.md` | `notes/prompts/fluency/fluency_mode_drill_prompt_developer.md` | ✅ |

**NOT auto-mapped (flagged for Taylor):** `agent2_developer_6_30.md`, `agent3_developer_6_30.md`, `agent1_returning_6_30.md` — Scott's dev-lane working copies. The repo has no tracked `agent2.dev.md` / `agent3.dev.md`, and live is source of truth, so these were **not** landed as `.dev.md` drafts. If Scott wants his dev-editing lane refreshed too, create the corresponding `.dev.md` files.

---

## Related / downstream

- **Unblocks Fluency Spec A flag** (`FLUENCY_ENCODING_ENABLED`): the encoding record stored `type` as null until A2 emitted it (`notes/specs/fluency_a2_edits.md`, `notes/specs/fluency_mode_index.md`). B2 + the new A2 prompt satisfy that dependency — flag can flip once A5 lands.
- **Unchanged on purpose:** Agent 4, Probe Scorer, regular/demo Agent 1 intake. Their "incorrect reasoning" is a measured production profile, not a tier.
- **Still Taylor's, unchanged by this:** bug #59 (GLOBAL LEARNER CONTEXT assembled project-scoped) + the not-yet-filed mastery-shape retrieval bug.
