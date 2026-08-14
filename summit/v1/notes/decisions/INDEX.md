# Decision log index

Decisions that need logs. Historical first (retroactive), then new ones logged as they happen.

Entries below have Claude-scaffolded **facts only** (date, files, references). The WHY / ALTERNATIVES / TRADEOFFS sections in each per-decision file must still be Taylor-written. See `README.md` for the rule.

**Pruned 2026-05-11** from an original list of 7 down to 3, after Taylor pushed back: *"the 3-agent loop is pretty standard — is there anything novel to protect?"* He was right. Most of Summit's code is competent-but-standard webapp engineering. The IP that matters is **pedagogy operationalization** — the prompts and the spec-to-rules translation, where Taylor's engineering judgment meets Scott's pedagogy expertise. Architecture, persistence, and harness decisions got cut.

## Retroactive — write these (in order of pitch leverage)

### 1. v2.2 pedagogy spec → prompt rules encoding ★ most valuable to log
- **Approximate date:** April 2026 rollout (per `project_summit_v2_2_rollout.md`)
- **Files:** `summit/v1/prompt.json`, `summit/v1/prompt.md`
- **Related memory:** `project_summit_v2_2_rollout.md`
- **Why this is pitch-relevant:** Scott designed the spec; Taylor encoded it. The encoding decisions (which spec sections → which prompt rules, what gets enforced as a hard rule vs soft guidance) are creative contribution and pitch-defensible. **This is the highest-value retroactive log** — it's where the joint Scott+Taylor IP most clearly lives.
- **Status:** ⬜ not yet logged

### 2. The 5 load-bearing rules (R1–R5) — v0.1 prompt scope
- **Approximate date:** 2026-04-08 (per gameplan § "The 5 load-bearing rules")
- **Files:** `summit/v1/prompt.json`, `summit/v1/prompt.md`
- **Related memory:** `project_summit_summer_2026_gameplan.md` § "The 5 load-bearing rules"
- **Why this is pitch-relevant:** conceptual foundation — what Summit *is* and *isn't*. "Why these 5 rules and not 3, 7, or 20" is a defend-check question.
- **Status:** ⬜ not yet logged

### 3. Audit rubric design (Scott designs; Taylor encodes)
- **Date:** TBD — Scott's Tier 1 design work per current gameplan
- **Files:** future audit engine v2 implementation in `summit/v1/audit-prompt.json` and `summit/v1/server.js`
- **Related memory:** `project_summit_summer_2026_gameplan.md` Tier 1 open decisions
- **Why this is pitch-relevant:** the rubric IS the scoring engine. Most-asked-about choice in any BYU pitch. Pedagogy IP, mostly Scott's, encoded by Taylor.
- **Status:** ⬜ blocks on Scott's rubric design (Tier 1 open decision in gameplan)
- **Note:** log this CONCURRENT with the rubric work — don't retroactively log after the fact, since the design happens jointly with Scott.

---

## Skipped — not novel enough to need a decision log

Pruned 2026-05-11 after honest IP assessment. These are still real engineering decisions but the *log* isn't worth the time because the choice itself isn't IP-defensible.

- **3-agent architecture (Agent 1/2/3 split).** Standard pattern. The split-points are mildly bespoke but not pitch-load-bearing. Code comments + `three_agent_architecture_taylor_notes.md` are sufficient.
- **Reynolds-buyer-signal reframe.** Strategic pivot, not code IP. Already captured in `project_summit_summer_2026_gameplan.md` § "CURRENT STATE — week of 2026-05-04." Memory is the right home for this.
- **Deploy-gate-as-only-forcing-function.** Harness philosophy. Already documented in `project_summit_harness_plan.md`. Not pitch-load-bearing for BYU.
- **Supabase migration shape.** Generic webapp persistence choice. Already documented in `project_summit_supabase_migration.md`. Code comments + `detailedREADME.md` cover it.

---

## New decisions (logged as they happen)

### Probe gaps — accumulate into one growing course, or spawn one per probe?
- **Date raised:** 2026-08-13 (Taylor) — **⬜ UNRULED**
- **File:** `2026-08-13-probe-gaps-accumulate-vs-spawn.md`
- **Files/surfaces:** `server.js` (`onScored`), `lib/probe-v2.js`, `lib/first-session-probe.js`, `migrations/078_sessions_probe_gap_classes.sql`
- **Related memory:** `project_summit_fluency_mode_built.md`, `project_summit_curriculum_designer_flag.md`, `project_summit_summer_2026_gameplan.md` § FALL PILOT
- **Why it clears the "skip unless pedagogy" bar:** the load-bearing sub-question — *when has a gap been hardened enough to stop re-testing it?* — is pedagogy encoded as a rule, and it depends on Scott's term-vs-concept distinction. Storage mechanics are explicitly out of scope.
- **Status:** ⬜ 6 forks surfaced with recommendations; WHY / ALTERNATIVES / TRADEOFFS await Taylor. Fork 4 (the retire rule) is flagged Scott's lane. Deferred until after Taylor's dogfood run of the "Interview Prep" probe.


<add entries here as new IP-defining decisions get made — see README.md scope rules. Default is "skip unless it's pedagogy-operationalization or prompt-content.">

