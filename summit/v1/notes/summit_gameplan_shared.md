# Summit AI — Summer Gameplan

**Founders:** Taylor & Scott
**Locked:** 2026-04-08
**Status:** Living document, rebuilt around Lean Startup principles after critical review
**Purpose of this document:** Shared plan between cofounders, plus a clean format for AI to analyze and critique.

---

## 🚧 Active work (agent coordination — check before editing shared files)

- **🏁 FINISHED 2026-07-28 (Claude) — #195 item 7 routed-gap → Fluency-queue, BOTH channels (UNCOMMITTED — Taylor to review).**
  - `AGENT-FLAG: item7-routed-gap`
  - **Channel (a) Probe → learner_diagnostic — BUILT, gate green:** optional `gap_classes` [{principle_id, class∈concept|term|polish}] on `emit_reports` (lib/probe-v2.js), SEPARATE from the `principle_gaps` score map (Option A); enriched with the principle's human LABEL from the payload at score time (Architect never sees the probe id→label map — bare ids would be opaque); threaded IN-MEMORY to `onScored` → `buildProbeMemoryText(studentReport, gapClasses)` appends a "Word/wording gaps → drill, not syllabus" section, label-first `- label (class) [id]`, truncation-reserved so a long report can't cut it. Concept-classed/absent → byte-identical prose memory. NOT persisted (the memory IS the carrier). Tests: first-session-probe (+6), probe-v2-scorer shape updated. DORMANT until Scott's scorer prompt emits `gap_classes` + the Architect lane rule reads the section. DEBUGGING.md section added.
  - **Channel (b) A4 → queue — BUILT, gate green (838), UNCOMMITTED:**
    - **migration 059** `fluency_nodes.sharpen_due` (dedicated marker, Option A). ⚠ **NOT YET APPLIED** — MCP is read-only; Taylor must run it in the Supabase SQL editor BEFORE deploy, or the `sharpen_due` SELECTs in `listFluencyNodes`/`listFluencyScopesForUser` will 42703-error (the read change is NOT dormant).
    - `db.js`: `sharpen_due` in both fluency reads/maps; new `markFluencyNodesSharpenDue` (by node_key `.in`, or term→`.ilike` label with LIKE-metachar escaping); clear-on-drill in `appendFluencyRep`; export.
    - `lib/fluency-queue.js`: `buildQueue` promote-only bump (Done/Not-auto → At-risk) with `applySharpenDue` opt-out; `lib/fluency-speed-round.js` passes false (so the exact-bucket speed round is NOT ejected — intent-check catch).
    - `server.js`: `fluency_gaps` optional field on `SCORING_TOOL_SCHEMA`; persisted-gated routing block in `scoreSession` (project sessions only). DORMANT until Scott's A4 prompt emits `fluency_gaps`.
    - Tests: `fluency-queue` bump cases + `fluency-sharpen-due-db`. intent-check ran → 2 Fixed (speed-round eject, ilike escape) + 2 rested-on (clear-on-first-rep, projectId scope).
  - **Channel (a) Probe → learner_diagnostic → Architect — CLAUDE EDITING NOW (2026-07-28).** New `gap_classes` field on `emit_reports` (probe-v2.js); classes ride into the `learner_diagnostic` probe memory (first-session-probe.js `buildProbeMemoryText`) as a tagged line the Architect reads. Surfaces: `lib/probe-v2.js`, `lib/first-session-probe.js`, `server.js` probe-memory write (~6946). Dormant until Scott's scorer + Architect prompts.
  - **⚠ Serialize:** overlaps the A4/`scoreSession` region, the Fluency queue, the Probe scorer, and `learner_diagnostic`.
  - Clear when both channels land / Taylor reviews.

- **🏁 FINISHED + COMMITTED 2026-07-28 `0f8a2cc` (Claude) — #195 item 3 A4 prior-score injection.**
  - `AGENT-FLAG: item3-a4-prior-score`
  - **What landed (additive, no existing behavior changed):**
    - `db.js` new `getMostRecentScore({projectId, excludeSessionId})` (+ export) — mirrors `getMostRecentScoreGaps`' sessions→scores read; returns the numeric prior score or null; excludes the current session; 0 is a valid prior (not dropped).
    - `server.js` `scoreSession` — new `priorScoreBlock` injected into A4's userMessage (mirrors the adjacent `styleNodesBlock` inject). Project sessions only; standalone/first-session/no-prior → empty block → A4's "estimated — thin evidence" fallback. Fail-soft.
    - **Label is a NEUTRAL datum** ("this learner's most recent recorded score for this topic") — NOT an instruction on weighting. Scott scoped item 3 to "just the missing input — separate from the anchor-behavior workstream"; agent4.md L80/L102 own how it's anchored.
    - `tests/unit/prior-score-db.test.js` (9 cases: 0-valid, exclude-current, null-degrade, non-numeric→null, fail-soft).
  - **Part (b) ordering — verified, NO code change:** the normal transfer-problem close defers scoring to the answer turn (`end_loop` sets `awaiting_close_response`; next turn scores the learner's answer, server.js:2298/2333). Audited early-score matches the incomplete_session/Finished path firing before a late answer — separate edge, not an auto-path bug.
  - **Passes:** intent-check ✓ (1 fork ruled → neutral label), blast-radius ✓ (getMostRecentScore 1 consumer; scoreSession 3 callers funnel through; only reader = A4 prompt), contract-test ✓ (prior-score-db). **Full gate green (816/816).**
  - **Honest floor:** wiring is proven; the *effect on real scores* is only observable via a before/after real-transcript eval — that belongs to Scott's anchor-behavior workstream. A4's prompt already expects this input (L15/L102), so shipping it as-is is defensible; flag it dark if you want the eval first.
  - Clear this block once Taylor reviews/commits.

- **🏁 FINISHED + COMMITTED 2026-07-28 `0f8a2cc` (Claude) — #195 item 8 learner-facing course map + Fluency-term tick-off.**
  - `AGENT-FLAG: item8-learner-course-map`
  - **What landed:**
    - NEW `public/course-map.html`, learner variant of `decomposition-view.html`. Full deck from the stored `masterGameplan`: curriculum arc as fill-as-you-go rungs (done / you-are-here / upcoming, full content visible not gated), branch units = Reasoning/Summit lane, `leaves[]` = Fluency lane, `canonical_branch.canonical_text` = kernel where present, elected-skip "Already mastered" group, orphan catch-all. XSS-safe (textContent). Inline recursion demo when no `?projectId` (demo shows NO ticks — Taylor's call, it's a pitch surface).
    - `public/onboarding/project.html`: "View course map ▸" link added to the Master-gameplan section header (only edit there).
    - **Fluency-term tick-off (encoded = a term the learner has built):** additive backend — `db.js` new `listEncodedNodeKeys({scopeId})` (node_keys with ≥1 `fluency_node_traces` row) + export; `server.js` new `GET /api/projects/:id/fluency-status` (owner-checked via existing `requireProjectOwnership`, returns `{encodedNodeKeys}`) placed right after `GET /api/projects/:id`. Course map fetches it and ticks encoded leaves. Live-verified: 96 leaf nodes have traces across 5 scopes, so it fires on real data.
  - **Surface touched:** `db.js` (one new fn + export line), `server.js` (one new GET route after L5606), `public/course-map.html`, `public/onboarding/project.html`, `tests/unit/projects-api.test.js` (F1–F3: endpoint wiring + owner-check privacy boundary). NO migration / NO schema change / no existing function modified (all additive). **Full deploy gate green (804/804).**
  - **Still surfaced (NOT built):** "spans"/sharp verse-cue field (item 4–6 mint, absent today) — kernel rendered where present, spans not faked.
  - Clear this block once Taylor reviews/commits.

- **🏁 FINISHED 2026-07-07 (Claude) — recursion demo sample swap (UNCOMMITTED — Taylor to review).**
  - `AGENT-FLAG: recursion-sample-swap`
  - **What landed:** new `notes/demo/recursion_source_material.md` (6-concept recursion explainer, parallel to `bigO_source_material.md` which is KEPT as history); `public/decomposition-view.html` `SAMPLE_DECOMP` swapped to recursion; `public/class-gap-map.html` `MF` + `MOCK.title` + `NAMED_STUDENTS` swapped to recursion; `public/professor.html` new-material placeholder hint → "e.g. Recursion". The 6 concept labels now match byte-for-byte across the decomposition + gap-map pages (fixing the prior Big-O label mismatch). "The unwind" is the intentional weakest band (money concept). All inline JS `node --check` green. No commit — Taylor's to review/commit.

- **🏁 FINISHED 2026-07-03 (Claude) — Bridging mode seam (#84): `bridging_world` field on the gameplan contract (UNCOMMITTED — Taylor to commit).**
  - `AGENT-FLAG: bridging-world-seam`
  - **What landed:** `schemas/gameplan.json` gained one OPTIONAL property `bridging_world` (object: **opening**/setting/role/tension/stakes, all required when present, additionalProperties:false) + `tests/unit/bridging-world.test.js` (5 cases). A3 auto-sees it (buildA3SystemPrompt stringifies the whole gameplan). 516/516 unit tests green.
  - **Did NOT touch** `server.js` / `db.js` / migrations. Additive + isolatable on top of the uncommitted prompt-overhaul v2.2.0.
  - **Remaining = the DRIVE half (Taylor + Scott):** A1 prompt opens the world in intake; A2 prompt captures it into `bridging_world`; A3 prompt stays inside it. Scott pedagogy review (S2 — does immersion preserve productive struggle without becoming a game). Once prompts populate it every session, consider promoting the field to `required`.

- **🏁 FINISHED 2026-07-03 (Claude) — Fluency drill runtime + speed round + frontend (Spec C, TD1–TD6 + the Fluency UI). COMMITTED, gate green.**
  - `AGENT-FLAG: fluency-runtime-and-ui-done`
  - **What landed (commits `322711a`→`802f33f`):** drill runtime (`lib/fluency-drill.js` — tools + dispatch loop + handler + node_key binding), speed-round lexical checker (`lib/fluency-speed-checker.js`), item selection (`lib/fluency-speed-round.js`), build/submit runtime (`lib/fluency-speed-runtime.js`) + routes, cue storage (**migration 044** + `sharpen` cue in `db.js`), scope-ownership IDOR fix (`lib/fluency-scope.js`, all 3 handlers), and the frontend (`public/fluency.html` scope picker, `public/fluency/drill.html`, `public/fluency/speed-round.html`, nav + Begin-funnel entries in `dashboard.html`).
  - **Latent** behind `FLUENCY_ENCODING_ENABLED` (off). **Remaining is Scott-gated** (write the real `agent5.md`, add the cue step to the drill prompt, confirm lexical-over-embedding #81, live-test the prompt) **+ Taylor's side** (Spec D entitlement, leaf origination, mobile QA). Docs: `notes/specs/fluency_speed_round_spec.md`, `notes/plans/fluency_speed_round_plan.md`, `notes/specs/fluency_mode_index.md`.
  - **Safe to edit these files** — no active work here.

- **🏁 FINISHED 2026-07-03 — Master Builder Phase 0: past-last-rung routing gate (UNCOMMITTED — Taylor to commit).**
  - `AGENT-FLAG: master-builder-phase0-routing`
  - **What landed (`summit/v1/server.js` + `public/onboarding/project.html` + one new test file):** pure predicate `isProjectPastLastRung(closedCount, curriculum)` (exported); a 409 `{error:'project_complete', rungs}` gate on the `/api/chat` first-turn project-session start (inside the existing `if (projectIdFromBody)` ownership block, after the probe-preparing gate); `project.projectComplete`/`curriculumRungs` on `GET /api/projects/:id`; and `project.html` renders a "🎉 curriculum complete" banner + disabled "✓ Curriculum complete" button (keeps the standalone-session escape hatch), mirroring the existing `probeGated` pattern. New test: `tests/unit/project-past-last-rung.test.js` (6 cases green). Neighboring project tests still 18/18.
  - **Did NOT touch** `db.js`, any migration, or the scoring/Close path — reuses existing `db.countClosedSessions` + `db.getProjectMasterGameplan`. Disjoint from the Fluency encoding-record + 6/30 prompt-overhaul uncommitted regions, so it coexists in the working tree.
  - Fail-open: null/empty/malformed curriculum never gates (session 1 + garbage masters proceed). Phase 1 (the two builder prompts, agent_master_intake/architect) is Scott's — shared-todos #89, with the locked master_gameplan field contract.
  - Clear this block once Taylor commits.

- **🏁 FINISHED + COMMITTED 2026-07-03 — Master Builder Phase 1 (Curriculum Designer): backend + frontend — dark behind `CURRICULUM_DESIGNER_ENABLED`.**
  - `AGENT-FLAG: master-builder-phase1-backend`
  - **Committed:** validator `650f735`, backend+frontend `5e72e2b` (on `main`, local — Taylor pushes). Migration 042 **APPLIED** in Supabase. Frontend DONE: index.html proposal_ready/approve + project.html arc roadmap (AC7) + edit UI (AC11). Remaining: Scott's #89 prompts + E2E, then flip the flag (#92).
  - **⚠ @fluency-speed-round agent — surfaces I've CLAIMED, take a non-overlapping surface:**
    - **`migrations/042_sessions_phase_check_design.sql` is TAKEN** — your cue-column migration should be **043+**.
    - **`server.js`** regions I added (coexist in the working tree, but avoid editing these exact spots): the lib requires + `CURRICULUM_DESIGNER_ENABLED` flag (~line 24); `buildDesignerDeps` right after `isProjectPastLastRung` (~1490); the design dispatch + first-turn design branch inside `/api/chat` routing (~1615–1660); and the two new project routes `POST /api/projects/:id/curriculum/approve` + `PUT /api/projects/:id/curriculum` (~4680). Your timed-UI backend, if any, should land in different regions.
    - **`db.js`: I did NOT touch it** — reused existing `setProjectMasterGameplan`/`getProjectMasterGameplan`/`updateSession`/`updateSessionPhase`/`insertSessionStub`/`getSessionMeta`. So your db.js cue-column work does not collide with mine.
  - **NEW files:** `schemas/master_gameplan.json`, `lib/master-gameplan-schema.js` (validator), `lib/curriculum-designer.js` (design-session handler + `classifyDesignTurn`), `migrations/042_*.sql`, `prompts/agent_master_architect.md` + `agent_master_intake.md` (PLACEHOLDERS — Scott #89 swaps in), `tests/unit/{master-gameplan-schema,curriculum-designer}.test.js`.
  - Full gate green (**493/493**). Spec: `notes/specs/curriculum_designer_spec.md`; plan: `notes/plans/curriculum_designer_plan.md`.
  - **Remaining:** Scott's #89 prompts (placeholders are wiring-only) + E2E smoke + flip the flag (#92). Minor UI polish deferred: the project.html primary-button label still says "Start session 1"/"Resume in-progress session" for a design session (functionally correct — the server routes null-master starts to design and resumes the phase='design' session; only the label is generic).
  - Validator decisions: orphan units → **hard error**; same-session deps allowed; `standard_of_mastery`/`completion` loose (Scott D3/D4); `decomposed_source_material` required + non-empty.

- **2026-06-23 — Fluency Mode encoding record (Spec A / "Step Zero").** Engineering COMPLETE, flagged OFF, UNCOMMITTED.
  - **Files touched:** `summit/v1/db.js` (fluency_node helpers + `claimEncodingJob` + exports), `summit/v1/server.js` (scoreSession fire-and-forget + `/api/session/:id/encoding-status`, both gated on `FLUENCY_ENCODING_ENABLED`), `summit/v1/migrations/036_*.sql` (APPLIED), `summit/v1/lib/encoding-record.js`, `summit/v1/prompts/agent5.md` (A5 stub), `summit/v1/public/index.html` (loading-bar poller), `summit/v1/tests/unit/encoding-record.test.js`.
  - **Safe to run elsewhere:** anything not touching the Close/scoring path, db.js, or migrations.
  - **Status:** backend + atomic job-claim + frontend bar + 11 tests (full suite green). **Feature-flagged OFF** (`FLUENCY_ENCODING_ENABLED`) until Scott's real `prompts/agent5.md` + A2 `type`-tagging land, then flip the flag. Docs: `notes/specs/fluency_mode_index.md`.
  - Clear this block when the flag goes live (Spec A fully shipped).

- **2026-06-23 — Demo Mode wiring (public guest demo). ✅ FINISHED 2026-06-24 — safe to edit these files.**
  - **What landed:** `server.js` demo wiring (`VALID_AGENTS`, `demoLimiter`, demo branches in `selectAgent1Prompt`/A2/A3, `POST /api/demo/start`) is on `main` (bundled into a prior commit). The remaining pieces committed as `30dc4b5`: `db.insertDemoSessionStub`, `migration 037` (widens sessions.taste_variant CHECK → 'demo', APPLIED in Supabase), `admin.html` (3 demo prompt keys), 2 unit test files (5 tests green).
  - **db.js / server.js note:** my demo changes are committed and DISJOINT from the fluency encoding-record regions — they coexist in the working tree. The fluency_node helpers + server.js encoding-record work remain uncommitted (yours to commit).
  - **⚠ Still uncommitted (not mine to commit):** `prompts/demo/agent{1,2,3}_demo_standalone.md` — REQUIRED for Demo Mode to function in prod (the loader reads them). Taylor to commit.
  - No remaining demo work blocking this file.

- **🏁 FINISHED 2026-07-01 — folded in Scott's 2026-06-30 prompt overhaul (UNCOMMITTED — Taylor to commit).**
  - `AGENT-FLAG: prompt-overhaul-6-30-foldin`
  - **What landed:** schema v2.2.0 (`gameplan.json`: posture enum→free-text descent-calibration string, optional trunk/leaf `type` on principles, tier ladder 1-4), `server.js` produce_gameplan + end_loop(tier max 4) descriptions + A2 mock fixture, both A2 test fixtures, and 8 LIVE prompt files swapped (`agent2/agent3/agent1_returning/agent2_why_summit/agent3_why_summit`, `demo/agent{2,3}_demo_standalone`, fluency drill). **Gate green (425/425).** Full detail + checklist: `notes/prompt_overhaul_2026-06-30_integration.md`.
  - **Unblocks** the Fluency Spec A flag (`FLUENCY_ENCODING_ENABLED`) — A2 now emits `type`, the dependency the encoding record waited on.
  - **Not done:** Scott's dev-lane copies (`agent2_developer_6_30`, `agent3_developer_6_30`, `agent1_returning_6_30`) were NOT landed as `.dev.md` (live is source of truth; no dev drafts exist for these). Safe to edit these files now.

---

## The Mission

Prove that **real pedagogy** — not entertainment, not memorization, not vibes — produces durable understanding when delivered through AI. By end of summer 2026: working product, real testimonials, at least one paying or pilot customer ready for fall.

---

## The Two Markets

Same product, same pedagogy. Possibly two brand wrappers later: *Summit Learning* + *Summit Training*. Currently planning to focus summer effort on D2D (see "Why We Revised" below) with Education as a low-cost parallel track returning to focus in fall.

### Market 1 — Education
- **Who:** Students, professors, learners
- **First pilot:** Scott's Econ peer pilot (informal, testimonial source)
- **Fall pilot:** Professor partnership with someone who values understanding over memorization
- **Validation challenge:** Hard. Students can't reliably tell if they "really understood." Requires real methodology.
- **Why it's deferred:** Validation is slow, professor relationships are slow, competing for the same summer hours as D2D would mean doing both poorly.

### Market 2 — D2D Sales Training
- **Who:** Team leaders running rigorous training programs
- **First pilot:** Noah's team at Aptive — systems thinker, runs training rigorously, integrity-first
- **Anchor date:** ~September (Aptive's off-season kickoff, NOT summer — reps work 12-hour days May–August)
- **Why it's the focus:** Customer pain is sharp. Economics are obvious ($20–30K/rep delta from training). Summit's pushback mechanic IS rejection-tolerance training, which is Noah's #1 wish for visibility into reps. Validation is built into Noah's existing roleplay grading process.

---

## The 5 Load-Bearing Rules (v0.1 prompt scope)

v0.1 of Summit's prompt encodes only these five rules. Everything else in the spec is deferred until the core loop is proven.

1. **Never give the answer.** THE differentiator. Center of system prompt. If we break this in a pilot, we lose credibility immediately because that's exactly what we publicly say we don't do.
2. **Scaffolding boundary / nudge scaffolding.** Help the learner build the answer themselves without ever building it for them. Without this, Rule 1 collapses into frustrating silence.
3. **Vocabulary labeling rule.** Learner generates the concept first. Label comes after, not before. (Example: guide them to understand what role a central authority needs to play, *then* introduce "the Fed.")
4. **Find the ceiling.** AI must constantly identify where THIS specific learner's knowledge ends. Two learners on the same topic can have wildly different ceilings; interaction adapts.
5. **Light-touch analogical mapping.** Connect concepts to the learner's own experience. Lower priority than 1–4 but cheap and high-leverage.

### Architecture
- **v0.1 = single monolithic prompt.** One LLM call per turn. No two-tier planner/executor split.
- Two-tier (planner + tutor) waits until the Gameplan layer (spec §4) is added later.
- Reasoning: with only 5 rules and no Gameplan/Probe layer, there's no work for a planner to do. Single prompt is also fastest to iterate when audit log shows violations.

### Deferred from v0.1 (still in spec, just not yet)
- Probe Mode (§3)
- Gameplan / decomposition layer (§4) — modular layer that runs around the session
- Cognitive State Detection (§7)
- Interleaving
- Mastery-tier (70+ percentile) high-end pedagogy
- Priming + Review phase architecture (parts of §6) — folded into Phase L2
- Cognitive Restructuring, Zero-Knowledge Protocol

---

## Lean Startup Primer

A 2-minute orientation to the framework this plan is built on. Eric Ries wrote *The Lean Startup* after watching too many founders build for months or years and then discover nobody wanted what they made. The whole framework is designed to prevent that one specific failure.

### The Five Core Ideas

**1. Validated Learning** — The only real unit of progress is *learning something true about real customers*. Code shipped, features built, hours worked — none count as progress on their own. If you didn't learn from a real human this week, you didn't make progress, no matter what was built.

**2. Build · Measure · Learn loop** — Every cycle has three parts: Build the smallest possible test → Measure what real users actually do → Learn whether the assumption was right. Then start the loop over. **The goal is to make this loop as fast as possible** — days, not months.

**3. Minimum Viable Product (MVP)** — The most misunderstood concept. An MVP is **NOT** a small version of your final product. It is **the smallest possible thing that tests your single riskiest unvalidated assumption.** It can be a Google form, a spreadsheet, a prompt in Claude.ai, a manual process. If it tests the bet, it counts. (Dropbox's MVP was a 3-minute video, not a working file sync system.)

**4. Innovation Accounting** — Track metrics that *prove or disprove your hypothesis*, not vanity metrics. "Builder feels good" is a vanity metric. "Did the rep generate a better second answer than first" is real. Set thresholds in advance: *"if metric X is below Y by date Z, we pivot."*

**5. Pivot or Persevere** — Every cycle ends with a decision: persevere, pivot, or iterate. Pivots are not failures; they are the entire point. A startup that never pivots is a startup not learning fast enough.

### What this means for Summit specifically

Summit is **uniquely well-suited** to Lean Startup because the riskiest assumption can be tested with literally nothing more than a single prompt and a 20-minute conversation. No hardware. No infrastructure. No marketing funnel. **Cycle time can be days.**

Our riskiest unvalidated assumption right now:

> *"Real D2D sales reps will engage productively with a struggle-based AI tutor on objection handling, and the experience will produce something a manager like Noah recognizes as genuine readiness improvement."*

Everything else (RAG, phase architecture, onboarding, full v2.2 spec) is implementation detail that only matters if this central bet is true. So we test it first, before building anything we can avoid building.

The discipline Lean Startup demands: **be willing to put something embarrassingly small in front of a real user next week** and let reality tell you whether your central assumption is true.

---

## Original Plan — Stage by Stage (preserved for reference)

This is the original plan we built together on 2026-04-08, before we revised it through Lean Startup principles. Kept here so we can see what we changed and why.

### Stage 0 — Run prototype together (immediately)
Both founders run current Summit prototype. Debug file upload issue. Each does a real session.

### Stage 1 — Core loop build (~2–3 weeks)
Implement the 5 load-bearing rules in `prompt.json` v0.1. Single monolithic prompt. **Self-test gate:** both founders use Summit on real learning before any external testing.

### Stage 2 — Priming + Review (+ Probe) (~2–4 weeks)
Layer in Phase 1 / Phase 3 of spec §6. Possibly add Probe Mode as a separate interface.

### Stage 3 — Implementer onboarding + RAG (~2–4 weeks)
Build onboarding for the implementer (professor, manager). Add RAG / large file storage.

### Pilot refinement window (~1 month before fall)
Adapt Summit specifically to the chosen pilot customer. Load their actual material. Decompose it.

### Pilot locked & launched (~2 weeks before fall)
First real customer agrees. Materials loaded. Ready to launch with the semester.

### Fall execution
Pilot runs. D2D track: possible Aptive contract. Education track: possible classroom validation centerpiece.

---

## Why We Revised — Old Plan vs Lean Plan

After laying out the original plan, we caught a serious problem: **it didn't produce any contact with real customers for ~5 months.** We rebuilt it around Lean Startup principles.

### The Core Problem with the Original Plan

The original plan was a **build-then-ship** plan. Five months of building (Stages 1–3 + refinement) before Summit would meet a single real customer. That is the exact failure mode Eric Ries wrote *The Lean Startup* to prevent — the "build for months/years and discover nobody wanted what you made" anti-pattern. We'd commit our entire summer to assumptions we hadn't tested.

### Lean Startup Grading of the Original Plan

| Principle | Grade | Why |
|---|---|---|
| **Validated Learning** | D- | First 5 months produced outputs, not learnings. No customer contact = no validated learning. |
| **Build · Measure · Learn** | F | One big loop: build everything → ship → see what happens. That's a waterfall release with a customer at the end, not a loop. |
| **MVP** | F | Worst grade. We had it backwards. Our "MVP" was a small version of the final product. Real MVP = smallest thing that tests the riskiest assumption. Ours could have been a single prompt + 20-minute call with one rep. We deferred that test until everything around it was built. |
| **Innovation Accounting** | D | What metrics did the old plan track to prove/disprove Summit's hypothesis? Essentially none. Audit log = fidelity. "Builder feels good" = vanity. No preset pivot/persevere thresholds. |
| **Pivot or Persevere** | C | Stop conditions existed as philosophy but not as concrete pre-committed checkpoints with metrics. |

### Side-by-Side Comparison

| Dimension | Original plan | Lean plan |
|---|---|---|
| **First customer contact** | ~September (5 months out) | **Next week** |
| **Cycle time** | 5 months | 1 week per loop, 10–15 loops total |
| **Risk if we're wrong** | Burned the entire summer | Burned a week, then we know |
| **What we build** | Everything, then ship | Only what survives validation |
| **Decision criterion** | "Builder feels good" | Pre-committed metrics with thresholds |
| **RAG / phases / onboarding** | Stage 2/3, before customer contact | L2, only after L1 validates the core |
| **Noah pilot timing** | ~2 weeks before fall semester | ~September (real Aptive off-season) |
| **Education track** | Parallel summer track | Deferred to fall, low-cost parallel only |

### What Survives Unchanged from the Original Plan

These decisions were correct and remain in the lean plan:
- The 5 load-bearing rules as v0.1 prompt scope
- Monolithic single-prompt architecture for v0.1
- Values & vetting policy (yes/no profiles, founder veto, source material approval)
- Weekly Scott meetings + shared audit log
- Stop conditions as a philosophy (now sharpened into innovation accounting checkpoints)
- "Don't pay testers to use it" recruitment principle
- Scott as parallel-outreach lead while Taylor implements
- BYU outreach + Rollins Center as parallel low-cost work

---

## The New Plan — Lean Phases L0 → L3

Each phase is a complete Build · Measure · Learn loop. Phase boundaries are **decision gates**, not just deadlines. We don't proceed unless the prior phase produced validated learning.

### Phase L0 — Riskiest Assumption Test (this week → next week)

**Run L0 in parallel on BOTH markets** if an education contact can be teed up by Friday. Same prompt, two different learners, same week. Cost difference is ~2 hours; information value is much higher because the "focus on D2D" decision becomes data-driven instead of gut-driven, and Scott walks into the next meeting with two real data points to compare instead of one assumption to react to.

**D2D hypothesis:** Real D2D sales reps will engage productively with a struggle-based AI tutor on objection handling.

**Education hypothesis:** A real student trying to learn a real concept will engage productively with the same prompt — same rules apply, but motivation, patience, and frustration tolerance may differ.

**Hard constraint:** if recruiting the education contact slows down the D2D test, **drop the education one**. D2D is higher priority because Noah is the warmer relationship and the riskiest assumption is specifically about D2D reps. Don't sacrifice the D2D test to run the parallel one.

**The MVP:** A single prompt (~200 lines, 5 rules) in Claude.ai or a minimal Summit instance, plus:
- (a) 3–5 real Aptive objections from Noah + 1 rep on a 20-minute call
- (b) 1 real concept a student is currently trying to learn + 1 student on a 20-minute call

**Build (Days 1–2):** Write the v0.1 prompt with the 5 load-bearing rules. Scott texts Noah for objections. Scott texts an Econ peer (or Taylor texts a roommate/sibling) for a session. Confirm both contacts by Friday. No RAG, no onboarding, no UI polish — just a working struggle session.

**Best education L0 candidates (in order):**
1. Roommate or close friend with finals coming up — real learning pressure, text-message recruitment cost
2. Scott's Econ peer — real student, low recruitment cost via Scott
3. Yourself on a topic you're genuinely trying to learn (NOT spec/Summit-related — must be a real cold topic)
4. Sibling/neighbor's high school student — different population than target but still a real cold tester

**Measure (Days 3–4):** Run both 20-minute sessions. Watch. Don't help. Score for each:
- Did they generate a better second answer than first?
- Did they push back / get frustrated / engage?
- Would they do it again?
- Did Summit ever break Rule 1 ("never give the answer")?

**Learn (Day 5):** Decide for each market: validated, ambiguous, or invalidated. Write down what you learned in one paragraph each.

**Decision gate (informs the Scott meeting):**
- Both validated → bring both into L1, decide focus on signal strength
- D2D validated, Ed not → confirms the focus-on-D2D pivot with data
- Ed validated, D2D not → rethink the entire D2D pivot
- Neither validated → emergency Scott session, reconsider the central bet
- Either ambiguous → 1–2 more sessions in that market before deciding

### Phase L1 — Iterate the prompt against reality (3–5 weekly loops)

**Hypothesis:** We can refine the v0.1 prompt to reliably produce productive struggle on real D2D objections.

**What "loop" means:** One week. Each week = one revised prompt + 1–2 new reps + observation + a written learning. The core Build · Measure · Learn cycle running fast.

**Build:** Revise the prompt based on last week's observations. Maybe also tweak the objections used.

**Measure:** 1–2 new rep sessions per week, **fresh reps each time** (don't keep using the same rep — they'll learn the system, not the content). Track:
- Rule violations from audit log
- Generation quality second-vs-first attempt
- Rep engagement signals

**Learn:** Write a 1-paragraph note each week. What did this week's reps reveal that we didn't know? What broke? What worked?

**Stop conditions for L1 (Innovation Accounting):**
- **Persevere if:** after 3 loops, audit log shows decreasing rule violations AND reps show productive engagement
- **Iterate if:** some progress but not yet reliable — keep going, max 5 loops
- **Pivot if:** after 5 loops, prompt still doesn't produce productive struggle reliably → emergency Scott session, reconsider whether the spec or the encoding is the problem

**Decision gate at end of L1:** Do we have a prompt that reliably produces productive struggle on real D2D objections?
- Yes → L2
- Ambiguous → 1–2 more loops
- No → pivot conversation with Scott

### Phase L2 — Scale the validated thing (several weeks, only if L1 passes)

**Hypothesis:** The validated single-session core loop can be extended to multi-objection sessions, multiple reps, and a usable interface for both reps and managers.

**Build:** Now — and only now — start building the things in the original Stage 2 / Stage 3 plan:
- Multi-objection session flow (a rep can do 5 objections in one session)
- RAG / file upload for larger source material (Noah's 64-page workbook)
- Audit dashboard or shared sheet for Noah to see rep-level signals
- Implementer onboarding flow
- Possibly Priming and Review phases from spec §6 if load-bearing for the use case

**Measure:** Continue running rep sessions during this phase — at least one per week. If new infrastructure breaks the validated core loop, you'll know fast. **Don't stop measuring just because you're building.**

**Learn:** Same weekly note. Pay special attention to anything where adding scale broke something that worked at small scale.

**Decision gate:** Do we have a system Noah can hand to multiple reps without supervision, that still produces validated outcomes? Yes → L3.

### Phase L3 — Noah team pilot (~September, Aptive off-season)

**Hypothesis:** A team of reps using Summit during off-season training will show measurable readiness improvement that Noah recognizes through his existing roleplay grading process.

**This is the original "pilot."** But by the time we arrive here, we've already done ~5 months of validated learning with individual reps. The pilot is now a **scaling exercise**, not a **validation exercise**. We're proving the thing works at team scale, not finding out if it works at all.

**Why September:** Aptive's training season is January–March. The off-season ramp begins in September when reps return from summer. Summer (May–August) is when reps are working 12-hour days and won't take new tooling. **This is the real anchor for the D2D track** — not "two weeks before fall semester."

**Decision gate:** Does Noah see measurable improvement in rep readiness vs. his historical baseline?
- Yes → expand within Aptive, start fundraising, possibly first revenue
- No → return to L2 with what we learned

### What runs in parallel all summer (low cost, high leverage)

- **Noah biweekly check-ins** — 2-paragraph updates, keep relationship warm
- **Scott Econ self-pilot** — informal, used as testimonial source, NOT as a validation track competing for hours
- **BYU outreach:** Tom Kirby, Mike Jones, Dr. Bean (tech advice anytime)
- **Rollins Center relationship-build** — bring the validation methodology question
- **Bjork / learning science reading** — few hours/week
- **Friday "what changed" notes** — anti-amnesia, pitch material
- **Capture Scott's Econ testimony in writing** before details fade

---

## Validation Approach

### Two things to validate (not one)

**1. Process fidelity (cheap, baseline)** — Does the model follow the spec? Already research-backed by learning science. If pedagogy is sound (Bjork, generation effect, desirable difficulties) and the model executes faithfully, understanding follows from the literature. We don't have to re-prove what learning science already knows.

**2. Outcome evidence (hard, expensive)** — Do users actually learn more? Harder, slower, expensive. Layer this on where cheap. Lead pitches with research → demonstration → testimonials → outcome data. Outcome data is a multiplier, not the whole pitch.

### Three options for education-side validation (deferred to fall)

- **Option A — Scott's Econ self-pilot.** Cheapest, fastest. 10–15 opt-in students, compare to rest of class. Selection bias is real but signal is fast. Builds Scott's testimonial story.
- **Option B — Two-Topic Within-Subject Transfer Test.** Available if needed. One tester, two topics, coin flip Summit vs normal study, blind-graded transfer test. Real intellectual work but cleaner methodology.
- **Option C — Professor partnership.** Most rigorous, fall only. Professor uses Summit for an actual class section. Compare to prior year or parallel section. The fall validation centerpiece if L0–L2 go well.

### D2D-side validation

Validation is largely built into Noah's existing process. He grades reps via roleplays already — after a week of Summit training, he sees the difference. Testimonial + observed improvement is sufficient for this market. **No transfer-test apparatus needed.**

### Tester recruitment principle

- **Don't pay testers just to use it** (attracts wrong testers, inflates feedback)
- **DO pay for results** — incentive structures tied to completion or performance are okay

### External help

Talk to **Rollins Center for Entrepreneurship** about education-side validation methodology mentorship. They help student founders with exactly this problem.

---

## Values & Vetting — Who We Sell To

Both founders aligned. Principle is moral AND strategic — bad customers poison the brand for future markets.

### Clear YES profile
- Already runs on systems — pulls toward us, doesn't need pushing
- Values understanding over memorization
- Will implement Summit faithfully (high implementation fidelity)
- Example: Noah at Aptive

### Clear NO profile
- Memorization-only customers (we'll never serve them well)
- Companies known for dishonest, manipulative, or predatory practices
- Anyone whose content would teach reps to lie or harm customers
- Example: Calvin at Tribe (mismatch, not unethical)

### Source material approval
Every paying customer's source material gets reviewed and mutually agreed upon, at least through early scaling. Naturally lives inside the spec §4 Gameplan / decomposition workflow.

### Hard rule
**Either founder's veto is enough to walk away from a deal.** Summit is private — no fiduciary duty to chase money. We can walk.

### Customer evaluation signals (for borderline cases)
1. Read their actual training material — ethical strategies?
2. BBB / lawsuits / consent orders as yellow flags (not auto-no)
3. Existing legitimate partnerships as positive signal
4. Both founders meet the decision-maker in person before expansion
5. Start small — pilot the specific team run by the specific person you trust

---

## Working Rhythm

- **Weekly meetings** baseline cadence. Possibly more often. In person when possible.
- **Shared audit log access for Scott** is TOP PRIORITY. Currently Taylor is the only one who sees session audit data. Cheapest mechanism: auto-write to a shared Google Sheet via Sheets API on every audit event. ~30 minutes of work.
- **Builder-feels-good gate** is the promotion criterion from internal to user testing — but only after the first cold tester (someone with zero context) has used Summit while we watch. Builders are the worst judges of their own products' usability.
- **Division of labor:** Scott handles parallel outreach (marketing, professor meetings, customer calls) while Taylor implements. Pace around the asymmetry — Scott writes rules faster than Taylor implements them.
- **Stages 1 and 2 do NOT overlap.** Scott can draft Stage 2 rules in parallel, but no Stage 2 implementation begins until Stage 1 has cleared its gate. Otherwise the gate stops being a gate.

---

## Gamification — productive struggle, not dopamine

Captured 2026-04-08. Not a near-term build, but an important design principle to anchor before we start making product decisions.

**The principle:**

> We never gamify to manufacture engagement. We gamify to reward genuine effort and make the hard thing feel worth completing. If a mechanic would feel rewarding for *pretending* to learn, it doesn't belong in Summit.

**Why this matters:** Most apps gamify to addict users with dopamine. Summit is asking users to wrestle, struggle, push through frustration, and generate answers from scratch — that's genuinely uncomfortable, and many learners will quit before the payoff. Gamification here is the **motivation scaffold** that helps a learner stay in the struggle long enough to feel the click.

**What "good" gamification might look like for Summit:**
- **Earned milestones tied to genuine generation** — e.g., "you worked through 5 objections where your second answer was meaningfully better than your first"
- **Visible ceiling climbing** — show the learner concretely that they pushed past where they were stuck last time
- **Persistence rewards** — reward the rep who finished even when frustrated, more than the one who breezed through
- **Streaks that reset on shortcuts** — if streaks exist, they break when the user tries to dodge the productive struggle
- **Manager-visible progress** — for D2D, the gamification surface that matters most is what *Noah* sees about his reps. A "who pushed past their ceiling most this week" leaderboard maps directly onto Noah's existing roleplay culture
- **Earned ranks tied to verifiable understanding markers** — the label has to mean something real, not just badge time-spent

**What we explicitly DO NOT want:**
- Dopamine loops disconnected from learning
- Streaks for showing up
- Leaderboards that reward speed
- Notifications that nag
- Anything that would feel rewarding to a user who is faking it (this is the gut check)

**When to revisit:**
- **Not in L0** — would confound the test
- **Possibly in L1** — if observed sessions show reps disengaging from frustration before the productive payoff
- **Definitely by L2** — manager dashboard for Noah is the natural surface for the first mechanics
- Talk to Scott explicitly — this intersects pedagogy and product design

**Why this is on-strategy:** Noah's stated #1 wish is visibility into rep rejection tolerance. The gamification we want would *measure and reward exactly that capacity*. The "game" IS the training, and the score IS rejection tolerance. That's not shallow gamification — it's literally the metric Noah asked for.

### The danger: productive pressure vs coercive pressure

Gamification creates pressure on users. The line between *productive pressure* (user wants the outcome, system makes the work feel worth doing) and *coercive pressure* (user is manipulated or trapped) is sharper than it looks. Same mechanic can produce either depending on context.

**Where Summit's gamification gets dangerous:**

1. **The score becomes the manager's hammer.** Most likely failure for D2D. Strong product-market fit cuts both ways: the same metrics that help Noah will help worse managers grind reps into surveillance. *"Joe only pushed his ceiling twice this week — Joe what's wrong?"* Summit stops being a learning tool and becomes a performance lens.
2. **Persistence rewards become guilt machines.** Streaks at all create obligation. For some users motivating; for others the thing that makes them dread the app.
3. **The user is captive.** A college student chose Summit. A rep whose manager *requires* Summit before they can go on the doors did NOT consent. Same product, totally different ethical situation.
4. **Effort becomes performative.** Reps figure out the metric and game it — deliberately bad first answers, performed struggle. **Goodhart's Law:** the moment a metric becomes a target, it stops being a good measure.

### The three rules Summit commits to

**Rule A — The user's relationship is with their *learning*, not with the app.** Score, milestones, ceiling progress all point the user back at what they understand about the world, not at what they earned in the app. **Test:** would the user be sad if their progress data was deleted? If yes, we built the wrong relationship.

**Rule B — No pressure the user can't opt out of.** Streaks: optional. Notifications: off by default. Manager dashboards: visible to the user too. Leaderboards: opt-in or off. The user must always be able to do a session without Summit treating it as data for someone else. Especially load-bearing for the D2D market where users may be captive.

**Rule C — Don't ship a metric we can't catch faking.** If we add "second answer better than first" as a scored metric, we must be able to detect a rep deliberately giving a bad first answer. If we can't catch the gaming, we don't reward the metric. Goodhart's Law as a shipping rule.

### The kill-switch principle

We don't commit to gamification mechanics in advance and then defend them when users tell us they hate the pressure. **The gamification kill-switch must exist before the first mechanic ships.** If a mechanic is being weaponized in observation, we pull it. Lean Startup applied to ethics — small experiments, real observation, willingness to pivot.

---

## Deployment Decisions (deferred)

**Current state: plain website is sufficient through L1.** No deployment work belongs on the L0/L1 critical path.

- **L0–L1:** Plain website. Reps open a link in their browser. Nothing to install. *One quick action:* verify the site is mobile-responsive before sending any link to a real rep — basic CSS, not PWA work.
- **L2:** Convert to PWA (manifest + service worker + meta tags, ~1 day). Reps will start re-launching repeatedly; home-screen-icon UX matters. Earlier = premature optimization.
- **L3+:** PWA essentially required for Noah's team pilot — reps will use Summit on phones during off-season training.
- **React Native:** Deferred indefinitely. Only revisit if a validated need emerges (App Store as non-starter for a customer, native features browser can't give, PWA failing in observed sessions). Don't build "to be ready."

**Principle:** before adding infrastructure "to be ready," ask: *is the lack of this thing currently blocking a real user from doing something I need to learn from?* If no, it's premature.

---

## Risks & Blind Spots (caught during critical review)

1. **Timeline has zero slack.** Original stages added up to 10–15 weeks of work, basically the entire summer if everything goes perfectly. Real life eats ~30% of any plan. Lean revision adds breathing room by reducing what gets built.

2. **Aptive's summer window is closed.** Noah leaves Saturday for Wisconsin. Aptive's training season is January–March. Reps work 12-hour days May–August. Earliest realistic Noah pilot is September. Original plan had this wrong; lean plan corrects it.

3. **Self-test gate has biased graders.** Both founders have months of context real users don't. Mitigation: before the gate counts as passed, do one session with someone who has zero context. Watch them. Don't help.

4. **No fallback plan if self-test fails.** Plan assumes "iterate the prompt." For how long? Until when? Lean plan adds explicit stop conditions per phase.

5. **"Shared audit log" was a should without a mechanism.** Pick the Google Sheet API path, do it in week one.

6. **Values gate has no owner.** Suggested fix: Scott owns first-pass customer evaluation; Taylor reviews and has veto. Decision in writing per customer.

7. **Momentum API key deadline competes with Stage 0.** Saturday deadline + Monday delivery means burning best mental energy this week on infrastructure work right when L0 starts. Worth considering one extra day from Reynolds.

---

## Questions We Should Be Thinking About

1. **What if Noah loves it but Aptive corporate (PE-owned) blocks adoption?** Does Noah have authority to use external tools without corporate approval? Ask him directly.

2. **What's the IP / cofounder situation between Taylor and Scott?** Equity split? Operating agreement? Easy when friends, impossible once money is on the table. Talk to BYU Tech Transfer (Dave Brown) earlier than originally planned.

3. **What is the most likely *technical* failure mode?** Best guess: model drift on Rule 1 ("never give the answer") under emotional pressure from frustrated learners. What's the test case that would reveal this drift?

4. **What does "success" look like for the founders *personally* by Sept 1?** Each founder writes theirs separately and compares. Mismatched personal definitions of success are how cofounder relationships die.

5. **Who is the "Summit user" advocate in the room?** Both founders think pedagogically and strategically. Neither is currently the "what's it like to be a confused 19-year-old at 11 PM" voice. Find a way to put a real student/rep experience in the room.

6. **What's the smallest piece of Summit we could ship to one rep this week?** Not the full product. The smallest piece. The Lean answer is: a 200-line prompt + a 20-minute call. That's L0.

7. **What happens if validation never produces a clean signal?** Pre-commit a maximum number of iteration cycles per phase and a mandatory escalation path.

8. **Have we actually validated that Scott's Econ improvement IS from Summit?** It's n=1 with no control and multiple confounds (he's also been studying the spec deeply, which itself teaches metacognition). Pitch as "this is what one motivated user experienced," not "this is proof Summit works."

---

## Open Questions for Next Scott Session

- React to the Lean Startup revision: agree, partially agree, or push back?
- Lock specific calendar dates onto each Lean Phase
- Decide branding: one brand or two (Summit Learning + Summit Training)
- Capture Scott's Econ self-testimony in writing before details fade
- Walk into Rollins Center with the validation methodology question
- Wire Summit's pushback mechanic explicitly to Noah's "rejection handling" need
- Get 3–5 real Aptive objections from Noah by text message THIS WEEK (L0 build prerequisite)
- Recruit 1 rep through Noah for a 20-minute L0 call THIS WEEK
- Mentality ↔ training research thread (Scott has thoughts) — relevant to door-to-door pitch
- Build a lightweight customer-vetting checklist (1-pager) before any external sale
- IP / equity conversation between cofounders (sooner is better)

---

## Reference Files

- **Full meeting outcomes:** `summit/v1/notes/scott_meeting_2026-04-08_outcomes.md`
- **Noah / Aptive interview transcript + synthesis:** `summit/v1/notes/noah_aptive_interview_2026-04.md`
- **Spec source:** `learnHarder/design/specs/Summit_AI_Pedagogical_Instructions_v2_2.docx`
- **Current prompt:** `summit/v1/prompt.json`
- **HTML version of this document (for human sharing):** `summit/v1/notes/summit_gameplan_shared.html`

---

## How to Use This Document

- **Founders (Taylor, Scott):** This is the working plan. Treat as living document — edit when reality changes.
- **AI tools (Claude, ChatGPT, etc.):** Paste the whole file as context when asking for analysis, critique, or suggestions. The structure is designed to be parsed cleanly.
- **Mentors / advisors / Rollins Center:** Send this when asking for strategic feedback. Section headers map to specific decision areas — they can give input on individual sections without reading the whole thing.
