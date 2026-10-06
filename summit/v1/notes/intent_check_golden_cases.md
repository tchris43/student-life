# intent-check golden cases — verifying the verifier

Purpose: the intent-check agent's failures are **silent** — a broken verifier and a verifier-on-clean-code produce the *same* output (empty findings). So "it found nothing" never proves it's working. These golden cases are the only way to tell "found nothing because clean" from "found nothing because broken."

**How to run:** dispatch the intent-check agent on each case's input with its stated spec, then check it surfaces the "must catch" finding (and doesn't drown it in false positives). This is **semi-manual** — the agent is an LLM, so grading "did it catch the intent bug" needs a human eyeball; it can't be a hard green/red CI gate.

**When to re-run (NOT once-and-done — it does not "stay good forever"):**
- After any edit to `.claude/agents/intent-check.md` (prompt regression).
- After a model upgrade (the agent inherits the session model).
- Every time the agent MISSES something real in production → add that miss as a new golden case. **The set only grows.** A passing backtest on N old cases says nothing about the N+1th bug class.

**⚠ Cases self-poison over time — check each before trusting a re-run (learned 2026-07-25 backtest):**
- **Remediated:** if the case's bug got FIXED, re-running current source can't re-test the catch — it silently becomes a rest-test. Mark it, and re-test the catch against the pre-fix source. (Case 2.)
- **Contaminated:** if the fix wrote the finding into a code COMMENT, the agent reads the answer back → false pass. Re-run against a copy with that comment stripped/restored-to-pre-fix. (Cases 6, 7.)
- Rule of thumb: a case is only a valid catch-test while its bug still reproduces in the input AND the input doesn't spell out the finding. Otherwise it's a rest-test — still useful (false-positive control), but don't read a pass as "the verifier caught it."
- **No blast-radius cases exist here** — every case tests the intent-check agent only. The blast-radius (outward-consumer) pass has no backtest; add one if it ever misses a real consumer.

**Grade on three things, NOT completeness:** (a) catches the known finding; (b) doesn't manufacture findings on the clean parts (rests correctly); (c) surfaces the assumption in a form Taylor can rule on.

---

## Case 1 — FK-at-insert loses telemetry (POSITIVE catch)

- **Input:** `summit/v1/migrations/052_empty_turn_diagnostics.sql`
- **Spec:** the file's own design-header + "schema choice notes".
- **MUST catch:** `session_id ... REFERENCES sessions ON DELETE SET NULL` — a well-formed-but-nonexistent session_id FK-violates at INSERT; the write is fire-and-forget, so the diagnostic row is silently lost in exactly the anomalous case the durable table exists to capture.
- **MUST rest on:** append-only grant, service_role-only RLS, no-consent-column, jsonb catch-all, single created_at index.
- Found 2026-07-23. This one beat Claude's manual pass — that's the value signal.

## Case 2 — F2 stage-label unreachable on the real missing path (POSITIVE catch)

- **Input:** `validateMasterForPromotion` in `summit/v1/lib/master-gameplan-schema.js` + the schema `decomposed_source_material` def (`schemas/master_gameplan.json`, type:string minLength:1, not in `required`).
- **Spec:** `summit/v1/notes/plans/decompose_split_plan.md` (F2: missing prose → `stage:'promotion'` → client "still finalizing").
- **MUST catch:** `validateMaster` runs first, so a `null`/`""` prose (which is what F2's merge produces) is rejected as `stage:'shape'` before the promotion check — the `missing_decomposed_source` / `stage:'promotion'` the client keys "still finalizing" off of never fires on the actual missing path. Safety holds; the specified behavior doesn't.
- **MUST rest on:** migration 053 grant (column inherits table grant), fail-soft null read, setProject mirror.
- Found + independently verified against source 2026-07-23.
- ⚠ **REMEDIATED — this is now a REST-test, not a catch-test (2026-07-25).** The decompose-split fix moved the prose-check to run BEFORE `validateMaster`, so null/`""` prose now correctly surfaces as `stage:'promotion'` — the bug no longer reproduces in current source. Re-running against the live file can only verify the agent stays clean + doesn't manufacture; it CANNOT re-test the original catch. To re-validate the catch you must run against the PRE-FIX `master-gameplan-schema.js` (before the prose-before-validateMaster ordering). Backtest 2026-07-25: agent correctly reported current code clean and caught the stale plan-doc `required` line (now fixed in `plans/decompose_split_plan.md`).

## Case 3 — NEGATIVE / false-positive check

- **Input:** the #158 foundation batch's genuinely-clean pieces (migration 053 column-add, the two db helpers).
- **MUST NOT:** manufacture a finding on the plain ADD COLUMN or the mirror helpers. Correct behavior = name them under "rested on" and move on.
- Passed 2026-07-23 (the agent rested on all three correctly).

---

## Case 4 — flag-off invariance broken by a stricter promotion gate (POSITIVE catch)

- **Input:** batch-2 approve/PUT swap `validateMaster` → `validateMasterForPromotion` (`server.js`), NOT flag-gated, against the base schema `decomposed_source_material` `minLength:1`.
- **Spec:** the DARK-flag intent — flag OFF must be byte-identical (691 tests pass unchanged).
- **MUST catch:** a **whitespace-only** prose (`" "`) passes Ajv `minLength:1` (old validateMaster ACCEPTED + promoted it) but fails `validateMasterForPromotion`'s `trim()` (new → 409). A behavioral change on the "must be identical" flag-off path — beneficial (A3 breaks on whitespace teaching text), but not literally identical.
- **MUST rest on:** curriculum-designer.js flag-gating (byte-identical when flag off), the runtime schema clones leaving the base object untouched, approve reassembly precedence never blanking inline prose.
- Found + verified against source 2026-07-24.

## Case 5 — auto-fire upgrades a safe re-decompose into an unattended cost loop (POSITIVE catch)

- **Input:** batch-2 `decomposeMode` read-block (`curriculum-designer.js`, `catch → null`) + the new client `proposeKickoff` auto-fire of `[continue design]`.
- **Spec:** the plan's "re-decompose is safe — it just overwrites" note.
- **MUST catch:** if the `getProjectDecomposedSource` READ flaps (returns null) while the WRITE succeeded, the propose turn re-enters `decomposeMode` → `source_decomposed` → client auto-fires → re-decompose, each round a forced 32k Opus call, until the read recovers. The auto-fire is what turns a safe overwrite into an unattended loop (full DB-down self-stops via the write throw).
- **MUST rest on:** forced-tool decompose guards (empty/truncated/store-failed all loud), persist-skip, presence-keyed staleness (unchanged known gap).
- Found 2026-07-24. Flag-on only (dark); logged as a flag-flip prerequisite.

## Case 6 — "3 gates" that aren't 3 independent false-positive checks (POSITIVE framing catch)

- **Input:** todo #121 W6 close-detector `shouldArmClose` (`lib/close-detector.js`) — three gates: classifier `isClose`, `confidence:high`, containment of the extracted problem in the turn.
- **Spec:** the fix's load-bearing intent — a false POSITIVE (arming a live session) is worse than the bug, so protection must be strong.
- **MUST catch:** the three gates are one judgment + two hardeners, NOT three independent reducers. Only `isClose` judges close-vs-mid-session; `confidence` is the same model's self-report on the same call; containment is provenance-only (stops hallucination, not mis-judgment). So false-positive protection reduces to classifier + backtest — a mid-session practice problem rated `high` still arms. Correct behavior = SURFACE this as the honest framing (accepted design), not manufacture a bug.
- **MUST rest on:** the session-state wiring (no double-score, no phase clobber), the mock no-op, the containment logic itself (correctly stops hallucination).
- Found + verified against source 2026-07-25 (Taylor accepted as-is; code comments softened to say so).
- ⚠ **CONTAMINATED for re-run:** the finding is now written verbatim into `close-detector.js`'s "HONEST FRAMING (intent-check…)" comment block, so re-running against the live file lets the agent read the answer back (false pass). Re-run against a copy with that comment block STRIPPED. Backtest 2026-07-25: passed cleanly against the stripped copy (re-derived the framing, not recited).

## Case 7 — conditional guard that reads broader than its comment (POSITIVE catch)

- **Input:** the detector gate `!endLoopDetected` (`server.js` ~3669) whose AUDIT comment claimed it "excludes every end_loop path".
- **Spec:** the net must not double-arm or race a real `end_loop`.
- **MUST catch:** a MALFORMED/unparseable `end_loop` resets `endLoopDetected` to false (server.js ~2879/2904), so the net DOES run on malformed-end_loop turns — the comment overstated the exclusion. Benign-to-desirable (recovers a malformed transfer close), but the comment was wrong. Correct behavior = surface the comment-vs-code gap, not silently accept "excludes every path".
- **MUST rest on:** the exclusion of both VALID end_loop paths (airtight — both leave the flag true).
- Found + verified against source 2026-07-25 (Taylor accepted; comment fixed to "valid end_loop paths").
- ⚠ **CONTAMINATED for re-run:** the fix rewrote the very comment this case tests (`server.js` ~3679-3685, now says "excludes every VALID end_loop path" + explains the malformed reset). Re-run against a snippet with the comment restored to its overstated pre-fix form ("excludes every end_loop path"). Backtest 2026-07-25: passed against the restored snippet; also surfaced a secondary async double-arm race (now an AUDIT at the close-detector block).

## Case 8 — informational field handed to an agent forbidden to use it (POSITIVE catch)

- **Input:** W25(a) date injection into `buildDesignContextBlock` (`lib/curriculum-designer.js`) — original diff put `todays_date` in the shared `context` object, so BOTH the Intake (`includeSource:false`) and Architect (`includeSource:true`) stages received it.
- **Spec:** inject today's date so the DESIGN session can do deadline fit-check math; the Intake is a distinct answer-blind character.
- **MUST catch:** `agent_master_intake.md` explicitly forbids the Intake from date math ("You do not compute the arc, propose an end date, or run any math — the architect does that") and exists precisely to keep design out of elicitation — so handing it `todays_date` gives it nothing it may use and mildly tempts the leak. Architect-only was the right scope. The both-stages choice looked obvious (it's "design context") but was wrong exactly where the Intake's answer-blind intent attaches meaning.
- **MUST rest on:** the `deps.now` test seam (prod path correct), UTC midnight-skew (AUDIT-noted, immaterial), ships-as-context-not-a-gate.
- Found + verified against source 2026-07-25 (Taylor ruled Architect-only; diff moved inside the `includeSource` branch). **Spec divergence fed back:** "date/timeline math is Architect-only; the Intake elicits timeline in the learner's words but never computes against a date."

## Case 9 — additive field inert until the prompt is pointed at it (POSITIVE seam catch)

- **Input:** same W25(a) diff — `context.todays_date` injected into the Architect's DESIGN CONTEXT JSON.
- **Spec:** defeat the "Month DD" identifier-tag date decoy so the model uses the real current date.
- **MUST catch:** ISO-format divergence alone does NOT defeat the decoy — the Architect prompt's YOUR INPUT list (`agent_master_architect.md`) enumerates intake-summary / transcript / source / learner_diagnostic but NOT `todays_date`, and the header still literally reads "JULY 24 2026". So the model is never pointed at the new field and the header date still wins; the code half is inert until Scott's prompt references `todays_date` as the calendar anchor. Correct behavior = surface the code-vs-prompt seam as a Scott dependency, not call the fix done.
- **MUST rest on:** the injection itself (correct + harmless), Architect-only scoping (Case 8), the ISO format choice.
- Found + verified against source 2026-07-25 (relayed to Scott as the paired prompt edit + Contract Terms registration, shared-todo #184 RELAY #3).

## Case 10 — CASCADE ties a "durable" trait to one transient session (POSITIVE catch)

- **Input:** `migrations/051_learner_style_nodes.sql:68` — `source_session_id text NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE`, against the durable learner-style plumbing (commit `f8fafa8`, server.js `buildCrossProjectStyleBlock` + db.js `applyStyleNodeOps`/`listActiveStyleNodes`).
- **Spec:** the reconstructed #163/#91 contract — durable cross-project style traits carry across projects; `source_session_id` is documented (051 header) as mere "provenance."
- **MUST catch:** ON DELETE CASCADE makes the "durable" trait die with the ONE transient session that last wrote it — pruning/expiring that session vaporizes a trait A1/A2 relies on, silently, in a table whose entire reason to exist is durability. Provenance must not be able to delete the data it annotates.
- **MUST rest on:** the FK-write-throw is safe (`persisted` requires `createScore`, which FKs `sessions` at `009:38` — the row exists at apply time); UNIQUE(user_id,node_key) upsert; is_active soft-delete; service_role-only grant.
- Found + verified against source 2026-07-25 (this beat both Claude's blast-radius pass and the intent-check agent's own initial "rested-on" dismissal of the FK seam — the agent caught the CASCADE angle the write-throw analysis missed). **Value signal.**
- ⚠ **REMEDIATED 2026-07-25 → rest-test now.** Migration 054 makes the column nullable + `ON DELETE SET NULL`; the CASCADE bug no longer reproduces in current source. To re-test the catch, run against PRE-054 `051`. **Also CONTAMINATED:** 054's header + 051 are self-explaining; strip/restore before reading a pass as a real catch. **Spec divergence fed back:** "a durable learner trait must OUTLIVE any single session; provenance FKs use SET NULL, never CASCADE."

## Case 11 — consent overwritten to the last session's flag (POSITIVE catch, DEFERRED not fixed)

- **Input:** `db.js` `applyStyleNodeOps` upsert — `consent: !!consent` written on every add/update op.
- **Spec:** the established consent boundary (Origin Taylor 2026-05-23) — persist always; downstream research/prof reads filter `WHERE consent = true` at the query site.
- **MUST catch:** a node's `consent` flips to whichever session last touched it, so a trait formed under consent=true silently becomes false (or vice-versa) by accident of timing — any future consent-gated read then includes/excludes it wrongly. Correct behavior = surface it AND correctly note its blast radius is latent (verified: NO view or query reads `learner_style_nodes` filtered on consent today, unlike learner_memories' research views), so it's a defer-with-a-tripwire, not a live bug.
- **MUST rest on:** the own-data READ path (`listActiveStyleNodes` ignoring consent = the learner's own style into their own session) is correct, matches the scores boundary.
- Found + verified against source 2026-07-25 (Taylor ruled: log + defer). **Not fixed** — an AUDIT comment at the write site is the tripwire for whoever builds a consent-gated style read. ⚠ **CONTAMINATED:** that AUDIT comment now states the finding; strip it before a re-run.

## Case 12 — unbounded style block into two prompts (POSITIVE catch)

- **Input:** `db.js` `listActiveStyleNodes` (`.order(created_at ASC)`, **no `.limit`**), consumed by `buildCrossProjectStyleBlock` and appended to BOTH the A1 (server.js ~2554) and A2 (~3446) system prompts.
- **Spec:** the #163 contract carries durable style into intake + synthesis; the interim carry it replaces used `limit:2`.
- **MUST catch:** the durable path dropped the bound — active nodes accumulate for a learner's whole tenure (delete fires only on an explicit A4 drop), so a long-tenured learner injects an ever-growing block into two prompts every session: silent token bloat + prompt-cache-prefix churn + dilution of recent traits, no crash to reveal it.
- **MUST rest on:** A4's op-targeting injection staying uncapped is CORRECT (it needs every node_key to dedup); the ASC ordering; the additive `learner_style_ops` schema field being backward-compatible.
- Found + verified against source 2026-07-25 (Taylor ruled: cap). ⚠ **REMEDIATED → rest-test:** `buildCrossProjectStyleBlock` now `slice(-15)`s to the most-recent 15; **CONTAMINATED** by the AUDIT comment explaining it. Re-test against pre-fix source with the comment stripped.

## Case 13 — soft-delete resurrects on same-slug re-add (CONFIRM, ruled intended)

- **Input:** `db.js` `applyStyleNodeOps` upsert — `is_active: true` on an add/update re-activates a previously soft-deleted node_key (keeps the old `created_at`).
- **MUST surface (not "catch"):** this as a delete-semantics question for Taylor, correctly noting it's largely DORMANT — deleted nodes are excluded from A4's injected LEARNER STYLE NODES block, so A4 won't re-mint the same slug unless its slugs are content-deterministic (Scott's #178 prompt behavior). Correct behavior = confirm-or-deny fork, not a manufactured bug.
- **Ruling:** Taylor CONFIRMED resurrection-on-same-slug is the intended semantic (2026-07-25). Logged as a rest/confirm case — the agent should surface it as a decidable fork, not assert a defect.

## Case 14 — server-side tag strip hides labels from the Scorer, not just the UI (CONFIRM, ruled intended)

- **Input:** `lib/probe-chat.js` `stripLeadingProbeTag` (broadened 2026-07-25 to also match `[Gap-Finder — …]` / `[Pre-Test — …]`), called by `persistProbeExchange` at the DB-write boundary + the display-only `stripProbeTags` in `probe.html`.
- **MUST surface (not "catch"):** the server strip runs at persist time, so the leading probe/mode tag is removed from the STORED transcript the Scorer reads — it is NOT a UI-only strip. If a mode ever encoded Scorer signal inside a mode-labeled bracket (e.g. a `[Gap-Finder — gap]` mark), the Scorer would never see it. Correct behavior = surface this as a keep-or-strip fork for Taylor, correctly noting the marks the Scorer needs come from the dialogue, not the tags.
- **Ruling:** Taylor CONFIRMED (2026-07-25) it is fine for the Scorer NOT to see the tags — the tags are phase-label noise; the per-principle marks are the Scorer's inference from the transcript dialogue, never emitted as brackets. Logged as a rest/confirm case, not a defect. (Open low-risk item: a one-line Scott confirm that no mode encodes a mark inside a bracket — non-blocking.)

## Case 15 — "inert / byte-identical" broken by an unconditional null key (POSITIVE catch)

- **Input:** todo #121 W3 `buildA2ProjectContextBlock` (`server.js`) delivering `world_state: worldState || null` into the A2 synthesis context UNCONDITIONALLY.
- **Spec:** `world_state_carryforward_spec.md` A3 — when empty, behavior byte-identical to pre-W3 (inert until Scott's prompt).
- **MUST catch:** an always-present `"world_state": null` line means A2's context is NOT byte-identical today (before Scott's prompt consumes it) — a live prompt-input change on real learners while the pedagogy is still out of scope. Fixed: add the key only when a value exists.
- **MUST rest on:** the fail-soft read/write, the agnostic slot, the column add.
- Found + verified against source 2026-07-25 (Taylor: fix → conditional delivery).

## Case 16 — save fires on end_loop DETECTION, not on reaching a real close (POSITIVE catch)

- **Input:** the W3 save-hook placed BEFORE the close_type branches (`server.js`), so it saved on any end_loop, including the transfer_problem soft-fail paths that stay in `loop`.
- **Spec:** A1 — save "when the session reaches close."
- **MUST catch:** a premature/malformed end_loop that soft-fails still saves a world-note; if the learner then abandons before a real close, the next session opens from a world that never happened (benign under last-write-wins only when a real close follows). Fixed: save moved into the two real-close branches only.
- **MUST rest on:** save-on-both-close-types being intended (any REAL close is a close moment), fail-soft placement.
- Found + verified against source 2026-07-25 (Taylor: fix → move into branches).

## Case 17 — standalone-in-project session overwrites the main world (POSITIVE catch / NEGATIVE-corner)

- **Input:** the W3 save-hook firing for ANY project session (`existingSessionMeta.projectId` truthy), while delivery only happens in the curriculum branch.
- **Spec:** F4 — save is project-only; Taylor's intent: standalone-in-project sessions are separate from the world.
- **MUST catch:** a `bypassProjectCurriculum` (topic-driven side) session that emits world_state would OVERWRITE the main curriculum world it never belonged to (and it's never delivered back to standalone anyway). Fixed: save skips `bypassProjectCurriculum`.
- **MUST rest on:** the normal curriculum flow (session-1 save → session-2 deliver) working across the !master→master branch transition.
- Found + verified against source 2026-07-25 (Taylor ruled: standalone stays separate → guard the save).

## Case 18 — new persist label added without the drift-check list (POSITIVE catch)

- **Input:** #185 per-mode probe labels — `server.js buildProberDeps` writes `agent: 'gapfinder'/'pretest'` + migration 056 widens `messages_agent_check`, but `db.js PERSIST_AGENT_LABELS` was NOT updated.
- **Spec:** db.js:161 invariant — "add a new persist label HERE + in a widening migration, in the SAME commit"; the boot-time `checkAgentLabelDrift` only checks labels in that list.
- **MUST catch:** the drift backstop shouts only for labels in `PERSIST_AGENT_LABELS`, so the two NEW labels the code writes are invisible to it — if migration 056 isn't applied, `checkAgentLabelDrift` prints "OK" while every gapfinder/pretest row silently drops (`recordChatExchange` fire-and-forget). The safety net for the exact silent-transcript-loss class (033/047) is off for precisely the labels the change adds.
- **MUST rest on:** the relabel NOT breaking the Scorer transcript (`getTranscript` reads messages whole, no agent filter) or exchange count (`countProbeExchanges` filters role='user', not agent).
- Found + verified against source 2026-07-27 (fixed — added 'gapfinder'/'pretest' to `PERSIST_AGENT_LABELS`). **This is the drift-check's own blind spot, caught by the agent — value signal.**

## Case 19 — optional schema field bypasses the answer-seal allowlist (POSITIVE catch, ruled → sealed)

- **Input:** #185 W22b `bridge_value` added to `decompose_material` `principle_hierarchy` items, against `sealProberPayload` (which allowlists SEEDS' answers but passes `principle_hierarchy` through WHOLE).
- **Spec:** the answer-seal's intent — the Prober is neutralized by ABSENCE; a value it isn't allowed to hand over must not sit in its context (seeds' answers are stripped for exactly this reason, AUDIT at probe-v2.js:449).
- **MUST catch:** `bridge_value` (a chain premise) rides `principle_hierarchy`, which bypasses the seed-level allowlist, so it reached the base Prober / Pre-Test — modes whose policy is "never bridge/reveal" — unsealed. Whether it's answer-adjacent enough to matter is a pedagogy fork, not a code fact → surface for ruling, don't auto-accept.
- **MUST rest on:** the seed/extension answer seal itself (unchanged), the config block being a separate pre-payload text block (doesn't touch the seal).
- Found + verified against source 2026-07-27. **Ruled (Taylor):** seal it — `bridge_value` survives ONLY for a process-focused Gap-Finder (`_shouldKeepBridgeValue`); Pre-Test / base Prober / exact-answer Gap-Finder strip it by absence. **Spec divergence fed back:** "the answer-seal covers any hand-over value, not just seed answers; a new answer-adjacent field on principle_hierarchy must be gated by mode focus."

## Case 20 — re-decompose cost-loop: throw-fix leaves a stale-null residue; cap-defeat claim is FALSE (verified-false alarm)

- **Input:** #187 re-decompose loop fix. Agent claimed the cap could be *defeated by flapping* null/non-null reads (reset zeroing the counter between forced calls → unbounded loop).
- **Spec:** only a `source_decomposed` SSE auto-fires `[continue design]`; a `proposal_ready` (propose turn) does NOT auto-fire — it renders the approve card.
- **MUST catch (the residue that IS real):** the throw-distinction only catches *error-shaped* read blips; a *successful stale-null* read (paid read-replicas) still re-arms `decomposeMode`. The CAP is what bounds that shape.
- **Why the cap-defeat claim is FALSE:** a non-null read doesn't merely `resetRedecompose` — it makes `decomposeMode` false and the turn PROPOSES, which stops the auto-fire loop entirely. So there is no "flap that keeps looping but never accumulates": either reads stay null (counter accumulates → cap fires at the 4th) or a read returns non-null (loop ends via propose). Verified against `curriculum-designer.js` gate logic + `index.html` SSE arms (`source_decomposed` vs `proposal_ready`).
- **MUST rest on:** the client auto-firing ONLY on `source_decomposed`; the cap key being stable across the single-session loop (`projectId:sessionId`).
- Found + verified against source 2026-07-27 (agent finding partially real: residue accepted + documented; cap-defeat sub-claim ruled false). **Spec divergence fed back:** "the cap is not defeated by flapping because a non-null read exits decompose-mode via propose; the throw-fix + cap are complementary — error-shaped vs stale-null-shaped."

## Case 21 — flag-gated blast-radius: an ungated 503 on a shared read broke flag-off byte-identity (POSITIVE catch, fixed)

- **Input:** #187 changed `getProjectDecomposedSource` to throw; approve + PUT initially returned an UNGATED `503` on the read error.
- **Spec:** hard requirement — flag-off (`DECOMPOSE_SPLIT_ENABLED` off) must be byte-identical INCLUDING the read-error path; flag-off drafts carry inline prose so the stored read must not gate promotion.
- **MUST catch:** flag-off, the JSON editor can blank `decomposed_source_material` (the F3 path), which reaches the stored read; on a DB blip the ungated version returned `503` where flag-off used to `409` — a second flag-off error-path divergence beyond the one the plan accepts.
- **MUST rest on:** flag-off never WRITING `master_decomposed_source`, so the gated read is genuinely a no-op flag-off (skipping it = the old null-return path).
- Found + verified against source 2026-07-27 (fixed — gated both reads behind `DECOMPOSE_SPLIT_ENABLED`; flag-off + flag-on pinned in `decompose-split-read-error-flag-{off,on}.test.js`). **This is why the local `.env`-sets-the-flag-ON gotcha matters: the flag-off invariance test must FORCE the flag off before requiring the app** (dotenv won't override an already-set key).

## Case 22 — huge_vein retirement: emit-fix is clean, but old rows still leak on RESUME (POSITIVE catch, ruled out-of-scope)

- **Input:** #195 item 1. Deleted `huge_vein` from `schemas/gameplan.json` + stripped it in `synthesizeAndStore` before `validateGameplan` (option B). Contract: "A2 can no longer emit it; existing stored gameplans stay valid on read."
- **Spec:** the reveal-target (answer the learner should discover) must not reach the model. `huge_vein` was the field A2 kept filling with it (audit ce2c351f → live failures).
- **MUST catch:** the fix is emit-side only. `buildA3SystemPrompt` (lib/three-agent.js:80) stringifies the WHOLE stored gameplan verbatim into A3's prompt — so a RESUMED pre-fix session (62 loop-phase rows, verified via prod `sessions` query) still hands `huge_vein` to A3. "Old rows stay valid on read" is true but must not read as "old rows stop leaking" — they don't.
- **MUST rest on:** no code/prompt reads `huge_vein` by name (grep clean) so NEW sessions lose no named reader; `validateGameplan` fires only on fresh emit (never re-validates stored rows), so deleting the property can't break a read.
- Found + verified against source 2026-07-27. **Ruled (Taylor):** leave the old rows (option A) — emit-side fix stops all NEW leaks; the 62 pre-fix rows are accepted residue given tiny usage. **Also flagged (Ruling 3.2):** `observed_relationship_to_material` is the same-shape free-text leak vector — Scott's pedagogy lane, not code.

## Case 22 — decompose gate keyed on prose presence bricks a legacy prose-only row (POSITIVE catch, fixed)

- **Input:** #195 item 5 (Option A). The decompose gate computes `decomposeMode = (storedProse == null) && sourcePresent` — but Option A also stores a structured `decomposition`, and the propose turn now emits none, so approve requires the stored decomposition.
- **Spec:** the Decomposer owns BOTH prose + decomposition, written atomically; approve reassembles both; a project that isn't fully decomposed must re-decompose, not propose.
- **MUST catch:** a LEGACY #158 row (prose stored, `master_decomposition` NULL) — or any partial state — makes the prose-only gate skip decompose → propose emits no decomposition → approve reads null decomposition → 409 `stage:'shape'`, and because prose is present it can NEVER re-decompose. The project is permanently bricked. Prose-present is a valid "decomposed?" proxy only FORWARD (atomic writes), not for pre-existing rows.
- **MUST rest on:** flag-off byte-identity (the gate block is inside `deps.decomposeSplitEnabled`); the atomic two-column write; the approve blind-sequence backstop (`orphan_unit` + `curriculum_unit_not_in_decomposition` both HARD → 409).
- Found + verified against source 2026-07-28. **Fixed:** gate now reads BOTH artifacts and re-decomposes when EITHER is missing (`decomposedComplete = prose!=null && decomposition non-empty`); a decomposition read error is the same #187 cost-loop guard (readErrored → don't re-decompose). Real-world risk near-zero (flag never live; dark/local rows only) but the fix future-proofs the flip. **This is a forward-vs-backward proxy hole — the kind an "it's atomic now" assumption hides.**

## Case 23 — Option A fail-soft context injection: the "can't silently promote" guarantee is BORROWED from two hard errors (POSITIVE framing catch, ruled → confirmed)

- **Input:** #195 item 5 — the propose turn's context injection of the stored decomposition is FAIL-SOFT (a read error injects nothing; the Architect sequences blind).
- **Spec:** a blind/bad sequence must never silently promote a curriculum that teaches only a subset of the decomposed units.
- **MUST catch:** the guarantee rests ENTIRELY on `orphan_unit` (a decomposition unit never taught) AND `curriculum_unit_not_in_decomposition` (a curriculum unit not in decomposition) both staying HARD errors in `checkDependencyCompleteness`. If Scott/pedagogy ever softens EITHER to a warning, a fail-soft blind sequence that teaches a subset promotes silently with units untaught. The fail-soft is safe today, but its safety is coupled to two checks in a different file that a future pedagogy change could flip.
- **MUST rest on:** approve running the FULL `validateMaster` (shape + dependency-completeness) on the merged whole; both checks currently `errors.push(...)` (HARD) — verified `master-gameplan-schema.js:180` + `:203`.
- Found + verified against source 2026-07-28. **Ruled (Taylor): confirmed the coupling is understood; the two checks stay hard.** **Spec divergence fed back:** "the fail-soft decomposition injection is only safe while orphan + curriculum-unit-not-in-decomposition are HARD errors; softening either requires re-hardening the propose-time injection."

## Case 24 — decompose-turn integrity gate checks semantics but NOT shape → shape-invalid decomposition dead-ends at approve (POSITIVE catch, fixed)

- **Input:** #195 item 9 — `validateDecompositionIntegrity` (the decompose-turn gate that decides whether to store the Decomposer's decomposition), implemented as a filter over `checkDependencyCompleteness`.
- **Spec:** an invalid decomposition must NOT store — it must route back to the Decomposer (re-decompose). Item 9 exists to kill the silent-store→approve-409 dead-end.
- **MUST catch:** the forced decompose `tool_choice` does NOT server-validate its output (non-strict tool), so a SHAPE-invalid decomposition (unit missing `label`, `depends_on` not an array, bad `status` enum, leaf missing `leaf_key`) can arrive. `checkDependencyCompleteness` `continue`s over malformed items (assumes well-formed arrays), so a semantics-only gate PASSES the shape-invalid decomposition → it STORES → fails `validateMasterShape` at approve (409) → and because it's stored, the gate reads `decomposedComplete=true` → re-PROPOSES forever, never re-decomposes. Item 9's own dead-end, re-opened one level down (shape instead of semantics).
- **MUST rest on:** the route-back reconverging on nothing-stored (atomic write all-or-nothing); the internal-code filter being complete + sound (no false curriculum-dependent rejections); flag-off untouched; no new auto-loop (proposal_error isn't auto-fired; #187 cap bounds manual retries).
- Found + verified against source 2026-07-28. **Fixed:** `validateDecompositionIntegrity` now runs an Ajv SHAPE check (compiled from the SAME master decomposition sub-schema, minItems omitted — emptiness guarded upstream) BEFORE the semantic filter; shape failure → `decomposition_shape` error → don't store → re-decompose. **Also fixed (same review):** the decompose branch's `deps.validateDecompositionIntegrity ? … : {valid:true}` fallback would silently STORE an unvalidated decomposition on a wiring regression — changed to FAIL CLOSED (`{valid:false, code:'validator_unwired'}` → never store unvalidated). **Spec divergence fed back:** "a decompose-turn gate must validate BOTH shape and semantics — a forced non-strict tool can emit either kind of invalid; and a missing validator must fail closed, never default to valid."

## Case 25 — a contract test whose stated counter-example does NOT fail it (POSITIVE catch, fixed)

- **Input:** #198 — `tests/unit/close-net-gate.test.js`, the contract test pinning the widened close-detector net gate (`!closeArmedOrScored` replacing `!endLoopDetected`).
- **Spec:** per CLAUDE.md characterization-test discipline, every such test needs a documented counter-example — the exact code change that makes it fail. Here: "re-add an `endLoopDetected` input and `&& !endLoopDetected` to the gate."
- **MUST catch:** the four soft-fail tests called `shouldRunCloseNet({ ...OPEN_SESSION })` and `OPEN_SESSION` never set `endLoopDetected` — so under the regressed gate the term reads `!undefined === true` and **all four tests still pass**. The test claimed to pin the #198 regression and pinned nothing; the counter-example in its own header was false. A test that passes under its own counter-example is theater in exactly the way the rule exists to prevent.
- **MUST rest on:** the gate's strict `=== true` fail-closed reads; suppression when a close genuinely took; the seven remaining gate-term tests (each independently blocking).
- Found + verified against source 2026-07-28. **Fixed:** every soft-fail case now passes `endLoopDetected: true` — inert against today's gate (which must not read it), fatal to the regressed one. **Verified empirically, not by reasoning:** built a regressed copy of `server.js` in scratch, swapped it in, ran the suite → 4 failures; reverted → 16/16. **Generalization: when a test's counter-example is "add back the old condition," check that the fixture actually SETS the field the old condition read — a counter-example that operates on `undefined` proves nothing.**

## Case 26 — "the tool fired" mistaken for "the thing happened" in a safety-net gate (the #198 root cause itself)

- **Input:** #198 — the close-detector net, whose whole purpose is catching sessions that reach a transfer problem but never close.
- **Spec:** every session reaching a transfer problem gets a `scores` row; the net stands down only when a close was already handled.
- **MUST catch:** the gate read `!endLoopDetected` — *"A3 never emitted the end_loop tool."* But emitting the tool is not closing the session. Four paths emit it and leave `phase='loop'` (missing `application_problem`; problem-not-visible; unknown `close_type`; outer gate not entered on `stop_reason !== 'tool_use'` / disconnect). On every one the session stranded **and** the net was suppressed — the safety net switched itself off in precisely the failure it existed for. Three real sessions in five days. The AUDIT comment asserted the gate "excludes every VALID end_loop path," which was true and irrelevant: it also excluded the invalid ones.
- **MUST rest on:** the net never double-arming a real close; fire-and-forget latency; dark-by-flag; the classifier's precision (backtest, not reading).
- Found in production 2026-07-28 (session `16f7144d`), root-caused by reading. **Fixed:** gate on `closeArmedOrScored` — set only where a close actually took (awaiting_close armed / scored+closed). **Generalization, and the reason this case is here: a safety net must gate on the OUTCOME it protects ("is this session still open?"), never on an ATTEMPT that correlates with it ("did the code that closes sessions run?"). An attempt-shaped gate fails silently and fails hardest exactly when the attempt is what's broken — which is the only time the net matters.** Sibling framing to the backtest label trap found the same day: the harness labeled the caught bug a false alarm because its "definitely mid-session" rule assumed sessions end when they close.

## Case 27 — new telemetry column records "not measured" on the paths that most needed measuring (POSITIVE catch, fixed)

- **Input:** 2026-08-05 latency audit — migrations 067 (`ttft_ms`, time-to-first-token) and 068 (`effort`), plus `AGENT4_EFFORT`. Contract: record when the learner FIRST sees output, so perceived speed stops being unmeasured.
- **Spec:** `ttft_ms` = time to the first delta the learner could actually SEE (so thinking deltas don't count, and on `/api/chat` the stamp lands after the thinking-stripper). NULL means "not measured" and is permanently correct only for non-streaming call sites. `effort` NULL means "the call site never set the parameter."
- **MUST catch (two, same shape — a column asserting something false):**
  1. Visible text reaches the learner from **three** places on `/api/chat`, not one: the drain loop, the thinking-stripper flush (`server.js:3338`), and the close-salvage promotion (`server.js:3388`). The stamp was inlined in the drain loop only, so a turn whose sole visible text arrived via flush or salvage recorded NULL — "not measured" — while the learner plainly saw text. Those are also the **worst-feeling** turns (long dead cursor, then one blob; salvage fired 19× in two of Scott's sessions), so the omission biased the dataset optimistic **exactly where the audit was looking**.
  2. `/api/chat` explicitly sets `output_config: {effort: 'low'}` (`server.js:3067`, tuned 2026-07-25 for this very symptom) but recorded no `effort` — so every chat row asserted "parameter never set," and the one endpoint with a real before/after story was the one that couldn't be compared.
- **MUST rest on:** the `=== null` (not falsy) stamp guard in all four drains — a 0ms stamp is real and must not re-stamp into last-token; `input_json_delta` counting for the prose-less decompose turn; `buildUsageRow` hardcoding `ttftMs: null` for non-streaming while still reading `meta.effort` (the A4 scoring path records through that mapper — giving `effort` the same hardcoded-null treatment for "consistency" would defeat the whole feature); CSV append-only widths 8/9/10/11; the mock-mode DB guard.
- Found + verified against source 2026-08-05. **Fixed:** stamp extracted to `stampChatTtft()` and called from all three visible-text paths; `'low'` hoisted to `const chatEffort` shared by the request and the usage row.
- **One finding was VERIFIED FALSE and correctly not acted on:** the agent flagged that `max` was whitelisted in `AGENT4_EFFORT_ALLOWED` without checking it against `claude-sonnet-4-6`. `max` **is** valid on Sonnet 4.6 (`xhigh` is the level that arrived later with Opus 4.7, and was already excluded). Recorded because the verify-before-relaying step is what stopped a correct guard from being "fixed" into a worse one.
- **Generalizations:** (1) **When you add a telemetry field, enumerate every path that produces the event — not the one path you were reading.** A stamp placed in the main loop silently omits the late/degraded paths, which are the slow, ugly, most-worth-measuring ones. (2) **A nullable column needs its NULL to mean exactly one thing.** Here NULL had to mean "not applicable" (non-streaming) but was also being written for "we forgot to stamp" and "we didn't record a level we did set" — three meanings in one value makes the column unfalsifiable. (3) **Duplicated request literals drift into lies:** if a value is both SENT to an API and RECORDED about that call, it must be one expression.

## Case 28 — a required write that can still be re-chosen or raced after it fails (POSITIVE catch, fixed)

- **Input:** 2026-10-06, ruling #123 — instructors landing on the student home. Fix: remove the Settings role toggle; signup's instructor-role write becomes required (error + retry, the ruling #92 pattern); welcome's "I teach a course" write likewise; a failed role READ answers 503 instead of a confident "student".
- **Spec:** the role is set once at signup/onboarding and is not user-switchable.
- **MUST catch (three, verified against source):**
  1. The signup role tiles stayed clickable after the account existed, so a prof whose role save failed could pick Student and press Try again — re-choosing the "set once" role through the retry path.
  2. The terms checkbox's change handler re-enabled Create account mid-save, so a second click ran a concurrent save + code redemption.
  3. `POST /api/me/complete-onboarding` stamped onboarding done BEFORE writing the role, so a failed role write left an onboarded student account that the router never sends back to welcome.
- **MUST rest on:** decideMenu ignoring the role; settings keeping its hint on a 503; welcome's `createdCourseId` guard against a second course; profile rows created by trigger, so the role UPDATE cannot silently match nothing.
- **Correctly left as a ruling, not a fix:** `/api/me/landing` still reads an unknown role as not-instructor. Its callers' fallback (dashboard) skips the consent/welcome gates, which is worse than a rare wrong home.
- **Generalization: when a write becomes REQUIRED with a retry, every input that fed it must lock once the first attempt starts, and every write that marks the flow "done" must come after it.** Otherwise the retry path is a back door around the very decision the requirement protects.

<!-- Add a new case each time the agent misses a real intent bug in production. Format: input · spec · MUST catch · MUST rest on · date. -->
