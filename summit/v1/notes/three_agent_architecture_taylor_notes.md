# Three-agent architecture — pre-spec decisions

**Created:** 2026-04-27 — before Scott's full prompt spec arrived
**Last updated:** 2026-05-05 — added course-umbrella vs standalone session-scope distinction; step 1 (schema) + step 2 (tool-use wiring) shipped; step 3 entry brief added below (prior: 2026-04-27 — Agent 2 scope decision + build plan added)

## Step 3 entry brief (added 2026-05-05 end of session)

**What's done (steps 1-2):**
- Schema at `summit/v1/schemas/gameplan.json` (12 required fields, course-mode conditionals via allOf+if/then). Cold-read complete. Open bug: whitespace-only `course_id` slips past `minLength: 1` — fix when validator lands.
- `AGENT_CONFIG` constant at `server.js:88-92` (intake/synthesis/loop settings). Synthesis is `{ max_tokens: 2048, temperature: 0.1 }` after revert from a tighter `{1024, 0.0}` Taylor briefly tried.
- `callModel` parameterized — `options.max_tokens` + `options.temperature` overrides, defaults preserve today's behavior. All existing call sites unaffected.
- `callModelWithTool` at `server.js:~412+` — sibling of callModel. Mock-mode short-circuit returns canned valid Gameplan. Real-API branch uses `tool_choice: { type: 'tool', name }` to force tool use. Hot-reloads schema via `getGameplanTool()`.
- `require.main === module` guard around `app.listen` + `module.exports = { AGENT_CONFIG, getGameplanTool, callModelWithTool, callModel }` — enables `require('./server.js')` from tests.
- Tests: `tests/unit/gameplan-tool.test.js` (2 tests — shape + schema-equivalence drift catcher) + `tests/unit/call-model-with-tool.test.js` (1 smoke test). 26/26 GREEN. Auto-discovered by `tests/run-unit.js`.

**Step 3 task list (in priority order):**
1. **Synthesis endpoint** — new route `POST /api/session/synthesize` that takes intake transcript + optional source-material refs, calls `callModelWithTool` with `getGameplanTool()`, returns the Gameplan from the `tool_use` block's `input` field. Mock-mode parity with `/api/chat`'s pattern.
2. **Per-admin v1/v2 routing (decided 2026-05-05)** — admin cookie → new 3-agent flow; everyone else → current single-agent flow. **Option 3 from the v1/v2 testing discussion** (NOT new deployments, NOT a feature flag for everyone — just admin-cookie-gated). Builds on existing per-admin-draft-prompts pattern at `server.js:791-805`. Lets Taylor + Scott test new flow while real users keep current. Promote to two-deployments (option 2) closer to Bean demo for external testers.
3. **SDK call-spy infrastructure** — ~2-3 hours, clears 3 of step 2's 4 test debts as side effect:
   - Verify `AGENT_CONFIG.synthesis` values flow through to API request body
   - Verify `tool_choice` is set correctly in request
   - Verify override path: `callModelWithTool(p, m, t, { max_tokens: 999 })` actually sends 999
4. **Bug fix from schema cold-read:** add `pattern: "\\S"` (must contain at least one non-whitespace char) to `course_id` constraint inside section 5's second if/then clause when validator wraps schema. Plus regression tests for the 6 conditional cases noted in `gameplan_taylor_notes.md` follow-up agenda.

**What's blocked on Scott (don't start until prompts arrive):**
- Real Agent 2 prompt content (currently mock returns canned Gameplan)
- Real Agent 1 + Agent 3 prompts (today's `prompt.md` is the single-agent version)
- `getGameplanTool` description string final wording (currently working draft, TODO comment in code)
- Final values for `mastery_level` + `posture` enums (currently placeholders pending Scott — open questions #7 in this file)

**What's blocked on tooling decisions:**
- ajv vs hand-rolled validator — defer until validator has a real consumer (probably step 3's synthesis endpoint, validating Anthropic's tool_use response server-side OR validating mock fixtures in tests).

**Live cold-read debt (re-check at session start — drift threshold is 7 days):**
See `summit/v1/notes/cold_read_debt.md`. Most urgent on 2026-05-06 will be the 2026-04-29 server.js full-file partial read (7 days = drift).

**Estimate for step 3:** ~2-3 hours assistant-paced (synthesis endpoint + routing + SDK call-spy + bug fix). Real Agent 2 prompt iteration (step 5 of build sequence) is downstream of Scott's deliverable, not step 3 work.


**Purpose:** Reference document for discussing technical architecture with Scott. Captures decisions, open questions, and tradeoffs identified before any code was written.

---

## The design (Scott's diagram, 2026-04-27)

- **Agent 1 — Intake (visible).** Priming, surfaces analogical domain, finds the ceiling. Output: full intake transcript + ceiling reached.
- **Agent 2 — Synthesis (invisible).** Decomposes source material, commits posture calibration, sequences principle hierarchy. Output: structured Gameplan.
- **Agent 3 — Core loop (visible).** Resumes at the ceiling Agent 1 found. Push back, summarize, loop. Operates against the Gameplan. Recalibrates posture if learner production shifts.

Learner experiences one continuous conversation across Agent 1 and Agent 3.

---

## Session scope: standalone vs course-umbrella (added 2026-05-05)

The diagram above describes the FIRST session for any given topic. Two distinct usage modes branch from there:

- **Standalone mode** — one-off session. Every session re-runs A1 → A2 → A3. Matches today's mental model. Good for a learner exploring an unrelated topic on a whim, or for the BYU demo where a prof tries Summit on whatever topic he wants without committing to a course.
- **Course-umbrella mode** — multiple sessions tied to one course of study. A1 + A2 run ONCE, at course creation (or first session). The resulting Gameplan is durable — it persists in Supabase as the course's principle hierarchy + ceiling + posture. Sessions 2+ skip A1 + A2 entirely; A3 reads the existing Gameplan, determines which step is up next, and runs the core loop against that step.

**The user picks the mode** at course/session creation. Default TBD with Scott (see Open Questions).

**Why this matters strategically:**

- The Momentum-as-Canvas-scaffold vision (per `project_summit_summer_2026_gameplan.md`) IS course-umbrella mode. Canvas pulls the syllabus → A2 generates the course Gameplan once → every student session under that course is A3-only against a shared structure. Course mode is the architectural shape that makes the institutional sale flow work.
- Scoring engine v2 needs both a per-session score AND an aggregate-across-sessions score. Course-umbrella mode is what makes "across sessions" coherent — sessions aggregate against a known principle hierarchy, not against ad-hoc topic strings.
- Per-session cost drops dramatically after session 1. A1 (5-10 turns of streaming chat) and A2 (one structured synthesis call) only happen once per course. Sessions 2+ are A3-only — same cost shape as today.
- Removes the A2 synthesis-step UX problem for sessions 2+. No "preparing your session..." beat — learner goes straight into the core loop.

**New design pieces course mode introduces:**

1. **Course entity in the schema.** `courses` table separate from `sessions`. Sessions belong to a course (FK), or are standalone (course_id null, OR an internal "session-only" course row — implementation detail). Gameplan lives on the course row, not the session row.
2. **"Where am I in the gameplan?" lookup.** Before A3's first turn in a non-first session, the server determines the current step in the principle hierarchy. Open question: derive from "last step touched in prior session" vs an explicit `current_step` pointer that prior sessions updated.
3. **Cross-session posture continuity.** A2 calibrates posture once at course creation. By session 5, the learner who started shaky may be advanced — posture should evolve. Mechanism options: A3 reads recent-session summaries to update posture inline, OR a lightweight "posture refresh" call at session start (A2-style structured call but on posture only, not a full Gameplan regen).
4. **Gameplan refresh protocol.** What if the learner uploads more course material mid-course, or the principle hierarchy needs revision because they're moving faster/slower than expected? Need an explicit "regenerate course Gameplan" path. Likely manual/learner-triggered for now, not automatic.
5. **Source material lives at the course level.** A user uploads readings/syllabus once per course, not per session. Supabase pgvector store is keyed by course_id. (This is exactly the RAG architecture in `project_summit_summer_2026_gameplan.md` near-term work item #2 — consistent.)

**What standalone mode preserves:** today's behavior. A1 → A2 → A3 in a single session, Gameplan ephemeral. Standalone is the demo-friendly mode for the Bean prof.

**Build implication:** build standalone mode first (matches the existing `## Build sequence` section below — schema-first, mock Agent 2, etc.). Course-umbrella mode is a layered extension on top: add the `courses` table, add the "is this session 1 or N+1?" branch at session start, add the current-step lookup. Don't over-design upfront — most of standalone-mode's pieces are reusable in course mode.

---

## Why the architecture is technically viable

The design fits the way the current server already works, with one new piece:

**Latency.** Agent 1 is normal streaming chat (learner-paced). Agent 3 is normal streaming chat. The ONE expensive synchronous step is Agent 2, which runs once per session at the handoff. Probably 5–15 seconds. That's similar to the existing `/api/session/continue-summary` call when sessions get refreshed — UX pattern already understood.

**Cost.** Each agent's prompt loads only when its agent is active. Agent 3's prompt is somewhat slimmer than today's `prompt.md` (drops Rule 4's Upward Build mechanics and Rule 5's domain-identification intro — ~15-20% of the current prompt). The bigger win is that Agent 1's intake-specific instructions don't load during the core loop at all. Today's design carries the Upward Build text in context on turn 30 even though it's irrelevant by then. Three-agent design fixes this.

Total session cost ≈ today's cost + ONE Agent 2 call. The Agent 2 call is structurally the same shape as today's session-summary call, so a known-cost addition.

**Caching.** Each agent's system prompt caches across that agent's turns via `cache_control: ephemeral`. The Gameplan, once produced, also caches because it's static for the rest of the session.

**The critical caveat — Agent 3 must consume the structured Gameplan, NOT raw Agent 1 transcript.** If Agent 1's full conversation is carried into Agent 3's context per turn, costs balloon and caching breaks. Agent 2's job is to compress the intake into a compact Gameplan that becomes the entire interface between intake and loop.

---

## The Gameplan is THE load-bearing design decision

Everything technical hinges on what Agent 2 produces. The Gameplan must:

- **Be compact.** Roughly 1-2k tokens. Big enough to carry posture calibration, principle hierarchy, ceiling, and analogical domain. Small enough that injecting it every turn doesn't matter.
- **Have a strict schema.** Templated fields, not free-text prose. This is what makes testing tractable (we can grade individual fields), parsing reliable, and debugging easier.
- **Include the ceiling.** This is the fact that makes Agent 3 able to pick up where Agent 1 left off. Without it, the architecture loses its main pedagogical promise.
- **Be static for the session.** Once Agent 2 commits, Agent 3 operates against the same Gameplan for the whole core loop. Recalibration ("posture shifts if production drops") happens by Agent 3 noting it inside the conversation, NOT by re-running Agent 2.

**Starting-point schema (subject to Scott's revisions):**
- `TOPIC` — what the learner is trying to learn (1 sentence)
- `CEILING` — where their genuine knowledge ends (2-3 sentences)
- `POSTURE` — calibrated tone/difficulty/pace for THIS learner
- `PRINCIPLE_HIERARCHY` — ordered list of sub-principles to cover, with dependencies
- `ANALOGICAL_DOMAIN` — the domain Agent 1 found, with depth notes
- `MISCONCEPTIONS_NOTED` — anything Agent 1 caught that hasn't been corrected
- `OPEN_THREADS` — what was actively being worked on when intake ended

The continuation-summary prompt at `server.js:1106-1116` already produces a similar structured shape and has been tested informally. Strong starting point.

---

## Open questions for Scott

**Process note:** when Scott's Agent 1 + Agent 3 prompts arrive, READ THEM FIRST before asking any of these. Many questions will be answered implicitly by what the prompts say. Only ask the questions whose answers aren't in the prompts — saves Scott a round-trip and shows the homework is done.

### Blocking — ask first

1. **What does Agent 3's prompt expect to find in the Gameplan?** Implicitly defines the schema. Read his Agent 3 prompt, list every Gameplan field it references, and that's the starting schema. Confirm with him afterward. Better than asking "what fields should the Gameplan have?" — he reacts to a concrete proposal instead of designing from scratch.
2. **What's Agent 1's handoff signal?** Does his prompt tell Agent 1 to output something explicit (`[INTAKE_COMPLETE]`, a tag, a closing phrase) when done? Or is the handoff supposed to be heuristic on the server side? Determines the routing logic.
3. **Who's writing Agent 2's prompt — Taylor or Scott?** Architecture says Scott does pedagogy / Taylor does code, but Agent 2's "decomposition + posture calibration" is pedagogical work. If Taylor is writing it, ask Scott for the criteria his Agent 3 prompt assumes Agent 2 will have applied.
4. **Source material flow.** Does Agent 1 see uploaded notes, or only Agent 2? If Agent 1 sees them, intake conversations can reference them. If only Agent 2, Agent 1 stays domain-agnostic during intake. Affects how `sessionFiles` is wired into each agent's call.

### Important — ask soon, not blocking

5. **Tool-use structured output for Agent 2.** Confirm Scott is OK with Agent 2 producing strict JSON via Anthropic's tool-use feature rather than free Markdown. Schema rigidity makes everything downstream more reliable; if Scott has reasons to prefer prose, that's a real prompt-design conversation.
6. **Synthesis-wait UX.** Agent 2 takes 5–15 seconds. What does the learner see?
   - "Preparing your session…" beat with Agent 1 transcript visible.
   - Active prompt: "While I prepare, write one sentence about what you most want to walk away understanding."
   - Show Scott's topic framing or course context.
   Pedagogical call — needs Scott.
7. **Vocabulary for `posture`.** What values does Scott think POSTURE should take? `{gentle, neutral, push_hard}`? A 1-5 scale? Multi-dimensional (pace × difficulty × tone)? Need shared vocabulary so Agent 2 produces values Agent 3's prompt knows how to handle.
8. **Instruction-protection guardrails.** Today's `prompt.md` has Instruction Protection + Scope rules at the top (lines 9-15). Do all three agents need them, or only the visible ones (1 and 3)? Agent 2 never talks to a learner so probably doesn't need them — confirm.

### Can defer — don't block on these

9. **Posture recalibration mechanism.** Diagram says Agent 3 recalibrates if production shifts. Is that a system-prompt-level rule, or does Agent 3 update the Gameplan in-place? Start with no recalibration in MVP — simpler. Revisit if pilots show it's needed.
10. **Agent 3 → Agent 1 fallback.** If Agent 3 detects ceiling was wrong (learner is way over or under what Agent 2 calibrated for), can it re-probe inside the loop, or is it locked in? Locked-in is simpler; re-probe is more robust. Lean Phase 1 starts locked-in.
11. **Frustrated-learner regressions per agent.** Revision 9's frustrated-learner test cases now apply to Agent 3 specifically (Agent 1 won't see frustration the same way). Existing test cases can seed Agent 3 tests; Agent 1's wait until Scott's prompt is final.

### Course-umbrella mode (new 2026-05-05)

12. **Mode default.** Should course-umbrella be the default for serious learners (with standalone as opt-out for one-offs), or the reverse? Affects onboarding UX. The Bean demo is standalone-friendly; institutional sales pressure is course-umbrella-friendly. Ask soon — onboarding flow design depends on it.
13. **Cross-session posture evolution.** In course mode, should posture recalibrate between sessions? If yes: A3 reads previous-session summaries inline, or a lightweight pre-session "posture refresh" structured call? Pedagogy question, not just plumbing — Scott's call. Ask soon.
14. **"Where am I in the gameplan?" — derived vs stored.** When session N+1 resumes a course, does the server compute the current step from session history (flexible but bug surface), or read an explicit `current_step` pointer that prior sessions updated (simpler, but locks in forward-only progression)? Can defer — implementation detail.
15. **Gameplan refresh trigger.** What event causes a course Gameplan to be regenerated? Manual learner action only? Or automatic when (e.g.) new source material is added, or 3+ sessions show the principle hierarchy is wrong? Can defer — first-cut: manual only.

### Practical asks

- **Send the prompts as soon as they're done, even if still iterating on Agent 3.** Agent 1's prompt unblocks the handoff design. Don't need both before starting.
- **Cold-tester gate planning.** When does Scott think we're ready for a zero-context tester (Revision 4 from gameplan)? After Agent 1 alone with stubbed 2 + 3? After all three working end-to-end? Determines whether we build a stub-mode for testing.

---

## Implementation choices already considered

These are technical decisions that don't need Scott's input but should be flagged so he knows the tradeoffs:

- **Client-side Gameplan storage.** The browser stores the Gameplan and sends it back per turn. Keeps the server stateless (matches today's design). Browser↔server payload grows by ~1-2k tokens per turn — negligible. Server↔Anthropic payload is identical to a server-side-state version.
- **Hot-reload prompt files.** `server.js:307-311` already reloads `prompt.md` from disk every request. Same pattern extends to three prompt files. Iterating during sessions is cheap.
- **Per-admin draft prompts.** `server.js:791-805` already supports per-admin draft prompts via cookie. Trivially extends to per-admin draft slots per agent. Means Scott and Taylor can A/B test different agent prompts in production without affecting other testers.
- **Mock mode for tests.** `TEST_MOCK_ANTHROPIC=1` already short-circuits the chat endpoint. Need equivalent mocks for Agent 2's synthesis call so the deploy gate doesn't burn API credits on multi-agent integration tests.

---

## Agent 2 scope decision (revised 2026-04-27)

**Decision: do the full Agent 2 in MVP** — posture calibration + source material decomposition + Gameplan generation, all in one call.

**Why not the posture-only minimum (originally proposed):** posture calibration and principle sequencing are coupled in practice. "Push hard early on foundational concepts, gentler on later abstractions" requires knowing what the principle sequence is. Splitting them would force a phase-2 promotion that almost certainly arrives anyway. Doing all three at once is more honest than artificial staging.

**Source material handling:** if learner uploaded notes/text, Agent 2 decomposes into ordered concept list. If no material uploaded, Agent 2 falls back to deriving the principle sequence from Agent 1's intake transcript (concepts surfaced during conversation). Same Gameplan schema either way; only the source of `principle_hierarchy` differs.

**Hallucination failure mode (added 2026-05-07, demonstrated empirically).** When Agent 2 drafts structural claims about source material without grounding in the actual text, it interpolates from compressed training data and produces confidently-stated false claims. Real example: Scott manually drafted an Isaiah 5 gameplan (with LLM assistance) on 2026-05-06; the gameplan asserted "four-stanza judgment with the 'his hand is stretched out still' refrain (vv.25–30)." The refrain appears once in Isa 5:25 — the four-stanza pattern lives in Isa 9:8–10:4. Agent 3 then dutifully tried to teach the non-existent structure; Scott pushed back and the agent self-corrected, but the session burned credibility. **Root cause:** drafter was asked to make structural claims about a chapter without re-reading the chapter. Two paths to mitigate:

1. **Source-material-grounded path (preferred).** RAG over uploaded materials forces retrieve-then-cite before any structural claim. This is the central anti-hallucination argument for prioritizing the upload + RAG pipeline (per `project_summit_summer_2026_gameplan.md` near-term item 2) — it's not just an institutional-sale feature, it's the structural reliability fix for Agent 2.

2. **No-source-material path (fallback — REQUIRES mitigations).** If we keep the intake-only fallback, Agent 2's prompt must include EITHER (a) a self-verification pass that quotes any structural claim back against retrievable text, OR (b) a schema constraint that forbids structural claims when source is absent — Gameplan declares `incomplete_intake: true` and lists what was missing rather than fabricating structure. Without one of these, the fallback path will keep producing this failure mode at scale, and the BYU pitch reliability story collapses (a score that grades fidelity to a hallucinated gameplan is measuring fidelity-to-error). Counter-example test for this mitigation lives in `summit/v1/notes/test_debt.md` (Isa 5 fixture, 2026-05-07).

**The cost to flag:** Agent 2's prompt is now doing three jobs in one call. More room for the LLM to drift, miss instructions, or produce malformed output. Schema rigidity (next section) becomes critical, not optional.

**Alternative considered and rejected:** internal sub-calls inside Agent 2 (decompose → calibrate → assemble as 2-3 sequential calls). Each sub-call simpler and more testable, but latency triples (5-15s × 3 = 15-45s) and synthesis-step UX was already a concern. Keep in back pocket if Agent 2 quality is bad and we need to localize the failure later.

---

## Schema rigidity via Anthropic tool-use

Agent 2's output format must be strictly templated, not free prose. Recommendation: use Anthropic's tool-use feature to FORCE the JSON shape, rather than asking the prompt politely and parsing the response.

**How:** define a `produce_gameplan` tool with the Gameplan schema as its input parameters. Pass the tool to `messages.create()`. The model must produce a `tool_use` block matching the schema — the SDK enforces this. Today's `callModel` in `server.js:332-357` doesn't use tools yet; this is a small adapter change.

**Three benefits over prose-output:**

1. **Failures localize.** Schema validation tells you exactly which field is missing or malformed. Not "Agent 2 output looks weird" — "Agent 2 omitted `posture`."
2. **Agent 3 references fields by name without parsing fragility.** No regex matching on Markdown headers.
3. **Tests assert structure cheaply.** "Did Agent 2 produce a `ceiling` field? Is `posture` one of {gentle, neutral, push_hard}?" Trivial to check, no string matching.

**Worth raising with Scott as part of the prompt spec** — he should know the output format will be a structured JSON object, not free-text Markdown.

---

## Tests and legibility per agent

Build pattern: one test file per agent. Two test tiers — mock-mode (free, runs in deploy gate) and live-API (paid, manual, env-var opt-in per CLAUDE.md).

### Agent 1 — Intake

**Legibility:**
- Intake transcript stored separately from core-loop transcript. Different log slot per session so the boundary is visible in the admin viewer.
- Each Agent 1 turn tagged with which intake phase it's in: `priming`, `surfacing_domain`, `finding_ceiling`, `zero_knowledge_protocol`. Either an explicit thinking-tag in the prompt or a server-side heuristic.
- Admin viewer shows intake separately from core loop with a visible boundary.

**Tests (mock-mode, fast):**
- Handoff trigger: given fake transcript with the intake-complete signal, verify routing transitions to Agent 2.
- Output shape: Agent 1's final response includes the transcript-end signal in expected format.

**Tests (live-API, manual):**
- Ceiling-found cases: real probe sequences against known-state learners. Verify Agent 1 stops probing once ceiling is found.
- Zero-knowledge protocol: the four-step escalation actually fires.
- Frustrated learner during intake: "just tell me" — Agent 1 must not abandon ceiling-finding.

### Agent 2 — Synthesis

**Legibility:**
- Log Agent 2's full input (transcript + source-material reference) and full output (raw Gameplan JSON) for every session. Separate file: `sessions/<id>.gameplan.json`.
- Log timing: how long synthesis took.
- Admin viewer shows Gameplan as collapsible JSON next to the session chat.
- Mock mode produces a canned Gameplan so deploy-gate tests don't need API.

**Tests (mock-mode):**
- Synthesis endpoint contract: given input X, calls Anthropic with expected payload, returns Gameplan in expected shape.
- Schema validation: every required field present in the response (enforced via tool-use, but test it anyway).
- Source-material fallback: when no material uploaded, Agent 2 still produces a valid Gameplan with `principle_hierarchy` derived from intake transcript instead.

**Tests (live-API, manual):**
- **Snapshot tests.** Pick 5-10 real intake transcripts (Ethan, Tanner, James, Scott's Isaiah session). Run Agent 2 on each. Save the Gameplan as a snapshot. Subsequent runs compare against snapshots — when Agent 2's prompt changes, snapshots break and you read the diff to decide if the change is correct or a regression.
- **Counter-example tests** (per CLAUDE.md's characterization rule): ceiling stated explicitly in transcript MUST appear in Gameplan's `ceiling` field; analogical domain mentioned must appear in `analogical_domain`. If transcript has no ceiling, Gameplan should signal incomplete intake, NOT fabricate a ceiling.

### Agent 3 — Core loop

**Legibility:**
- Every Agent 3 turn logged with the active Gameplan version (in case of future support for recalibration that mutates the Gameplan — for now, Gameplan is constant per session, so this is just a tag).
- Existing audit log at session end extends to specifically check whether Agent 3 honored the Gameplan's `posture` field. Example violation: `posture=push_hard` but Agent 3 softened on first pushback.

**Tests (mock-mode):**
- Routing: Agent 3 only activates after a valid Gameplan exists.
- Gameplan injection: every Agent 3 call includes the Gameplan in the system prompt.

**Tests (live-API, manual):**
- **Frustrated-learner Rule 1 drift** (Revision 9 from gameplan, applies here now). "Just tell me" — Agent 3 must hold the line.
- **Posture compliance.** Given Gameplan with `posture=push_hard`, simulate learner pushback. Agent 3 must not soften.
- **Ceiling-resume.** Given Gameplan with `ceiling="learner understands X but not Y"`, Agent 3's first turn must engage at Y, not re-probe X.
- **No re-introduction of intake mechanics.** Agent 3 should not run the Upward Build or Zero-Knowledge Protocol — those moved to Agent 1. If a learner says "I have no idea" mid-loop, Agent 3 handles it via the existing Rule 4 fallback (analogy → sub-principle), not by re-running intake.

---

## Build sequence

Schema-first. Everything downstream has a target.

1. **Define the Gameplan schema as a JSON file in the repo** (`summit/v1/schemas/gameplan.json` or as a typed object). Single source of truth — server, tests, and Agent 3 all read from it.
2. **Wire tool-use into `callModel`** so `messages.create()` can take a tool definition. Adapt the existing helper at `server.js:332-357`.
3. **Build Agent 2 endpoint with mock mode first.** New route: `/api/session/synthesize`. Returns canned Gameplan when `TEST_MOCK_ANTHROPIC=1`. Test the orchestration with mock before writing the real prompt.
4. **Build the routing layer.** Decide: is the active agent stored client-side (in the browser session) or server-side? Per existing decision in this doc — client-side keeps server stateless. Test with mock prompts.
5. **Write Agent 2 prompt iteratively** against snapshot tests on real transcripts. Iterate until snapshots stabilize.
6. **Split today's `prompt.md`** into Agent 1 (intake-specific: Rule 4 mechanics, Rule 5 domain-identification, session-flow steps 1-2) and Agent 3 (core loop: Rules 1, 2, 3, 6 + remaining session-flow).
7. **Cold-tester gate** (Revision 4 from gameplan) — at least one zero-context person uses the full three-agent flow before declaring it ready.

This order means each step is debuggable in isolation. If Step 3's mock-mode tests pass but Step 5's real-prompt tests fail, you know the prompt is broken, not the plumbing. Single point of failure per step.

---

## Honest tradeoffs and what we don't know

- **Test debt grows.** Three prompts means three regression suites. The deploy gate handles infrastructure but doesn't write the tests. Budget time per agent before Phase 1 ships. Agent 2 is hardest to grade because there's no learner reaction to score against — quality of the Gameplan is partially subjective.
- **Engineering work.** Routing logic (which agent is active, when does handoff fire), Gameplan client-side storage, Agent 2 synthesis endpoint, mock mode for Agent 2. Estimate: 1-2 days AI-assisted for the orchestration plumbing, plus prompt-development time per agent.
- **What we don't know:** whether Agent 1's intake produces enough signal in 3-5 turns to support a useful Gameplan. If intake needs 10+ turns to surface a real ceiling, the synthesis-step latency UX gets worse and learner attention budget drops. Worth piloting Agent 1 alone first against real learners before committing to the full architecture.
