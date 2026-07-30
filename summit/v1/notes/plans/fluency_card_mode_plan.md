# Fluency Card Mode — build plan (2026-07-29)

**Status 2026-07-30: DORMANT.** After live use Taylor ruled the conversational drill back as the primary Fluency experience — redesigned to full-screen ONE-turn-at-a-time display (no transcript; `drill.html`). Card mode stays built, tested, and eval-gated but is reachable only via the "Experimental: flashcard mode" footer link on `fluency.html` (`/fluency/cards.html?all=1`). All entry points (hamburger, dashboard, project page) route to the conversational drill. The endpoints, Ignore plumbing (migration 060), and judge eval remain live and shared.

**Original status:** Taylor-approved in chat 2026-07-29 (this file is the write-up of those rulings, per the review gate).
**Why:** first live drill run (2026-07-28, `../session_feedback_2026-07-28_fluency_drill_maze.md`) — the conversational drill over-drilled, walked a correct answer back, gave no progress visibility, and had no way to dismiss unimportant nodes. Taylor wants a flashcard interaction for recall work.
**Scott's lane (NOT this build):** drill-prompt posture changes + speed-round pipeline fork — shared-todo #203.

## Taylor's rulings (all locked 2026-07-29)

1. **Architecture: B — queue-driven cards.** The server picks each card from the existing fluency queue; one card = one node = one short judge call. NOT the LLM-driven conversation.
2. **Conversation mode survives untouched as a separate mode.** `lib/fluency-drill.js` + `public/fluency/drill.html` + `/api/fluency/drill` are not modified. Cards get new files; the card screen links to "Conversation mode." No commented-out code.
3. **Judging: one-shot LLM judge per card** (cheap/fast model) against the node's canonical text → pass/fail + the real answer shown on ✗. NOT the deterministic lexical checker (too strict for typed free answers → false ✗). Eval is the ship gate (item 4).
4. **Requeue: wrong card goes to the back of the session queue**, resurfaces until passed once.
5. **Conceptual cards: at most ONE pushback, and only when warranted.** Flow: learner answers → judge may return a pushback *instead of* a verdict (only if it genuinely makes sense — no pushback for pushback's sake) → pushback renders inline beneath the first answer (first answer stays visible) → learner types again on a clean slate → second submit MUST resolve ✓/✗. Pass-after-pushback logs as Scott's "conceptual nudge = weak pass" (outcome=pass, assistance_level=conceptual). Terminal/recall cards: never pushback — straight ✓/✗.
6. **Counter:** `passed/N` where N = due cards this session; ✓ animates right (done today), ✗ animates left + shows the real answer; Enter advances.
7. **Ignore:** per-card button → node permanently excluded from Fluency Mode selection, N decrements.

## Stated assumptions (flag if wrong)

- **Card front = the node's label as a produce-it prompt** (cheapest v1; iterate later — `canonical_reasoning`/`material_type` could drive richer cues).
- **Ignore hides from SELECTION, not from RECORDING.** A5's encoding attach still sees ignored nodes (ignore = "don't drill me," not "stop capturing what I build"). Un-ignore = future admin/DB flip; no UI in v1.
- Card mode reuses the drill's entitlement stub (`FLUENCY_ENCODING_ENABLED === '1'`) + `ownsScope`.

## Build items

### 1 — Ignore plumbing
- Migration `060_fluency_nodes_ignored.sql`: `fluency_nodes.ignored boolean NOT NULL DEFAULT false` (column on existing table → inherits grants, no new-table GRANT needed per the 2026-10-30 rule).
- `db.listFluencyNodes({ scopeId, includeIgnored = false })` — **default excludes ignored** (fail-safe: future selectors can't forget the filter); returns `ignored` in the row map. `listFluencyScopesForUser` same default-exclude.
- `lib/encoding-record.js` attach call passes `includeIgnored: true` (per the assumption above).
- `db.setFluencyNodeIgnored({ scopeId, nodeKey, ignored })` + endpoint `POST /api/fluency/node/ignore` (auth + ownsScope + entitlement at head).
- Contract test pins: default-exclude, includeIgnored override, attach path still sees ignored.
- Consumers that get the filter for free via the db default: drill context, speed round (build + submit — submitting an ignored node now 400s `unknown_node`, acceptable), cross-project plan.

### 2 — Card mode
- NEW `lib/fluency-cards.js`: deck build (due nodes from the existing queue lib, drillable-only, same built-gate posture as the drill) + submit/judge handler.
- Endpoints: `POST /api/fluency/cards/deck` (scope → cards: node_key, label, type, prompt; NO canonical text to the client — same anti-cheat posture as speed round) + `POST /api/fluency/cards/submit` (node_key, answer, optional first_exchange for the pushback round → verdict/pushback + real_answer on fail). Judge = one `callModelWithTool` call, forced tool choice, flat schema: `{ verdict: pass|fail|pushback, pushback_text?, }`; server enforces "second submit must resolve" by disallowing pushback when first_exchange present, and "terminal never pushbacks" by schema/instruction + server-side coercion of pushback→fail-with-answer on terminal cards.
- Reps log through existing `appendFluencyRep` (pass/none; pass-after-pushback = pass/conceptual; fail = fail/none).
- NEW `public/fluency/cards.html`: card UI, flip, ✓→right / ✗→left animations, requeue-to-back, counter, Ignore button, Enter-to-advance, "Conversation mode" link to drill.html.
- Session-requeue state lives client-side (the deck is a client array; reps/strength are server-truth). A refresh mid-session rebuilds the deck from the queue — acceptable v1.

### 3 — Entry points
- Project page (`public/onboarding/project.html`): Fluency button → cards.html scoped to the project.
- Dashboard (`public/onboarding/dashboard.html`): top-left Fluency button → cards.html in "everything due today" mode (walks `/api/fluency/plan` scopes).
- `fluency.html` retires AFTER cards ship + smoke-test (separate small commit; until then it stays).

### 4 — Judge eval (ship gate for making cards the default entry)
- `tests/eval_fluency_card_judge.js` (manual tier, env-gated behind `RUN_CARD_JUDGE_EVAL=1` per testing discipline — NOT in the deploy gate).
- ~30 labeled fixtures: Claude drafts from the maze-session canonical nodes + real learner answers in the drill transcript (right answers, wrong answers, right-but-differently-worded — the false-✗ killers), Taylor prunes/extends (TDD division of labor: specs surfaced for review).
- Metrics: false-✗ rate (frustration) + false-✓ rate (integrity). Gate: agreed threshold before dashboards/project buttons point at cards by default.

## Intent-check rulings (Taylor, 2026-07-29 — post-build)

1. **Terminal-never-pushbacks is instruction+eval enforced, NOT server-coerced** (nodes carry no terminal/conceptual marker — `type` is trunk/leaf only). Taylor accepted: the judge prompt forbids it and the eval measures pushback-on-recall (ship-gate target 0). Supersedes the §2 "server-side coercion on terminal cards" wording.
2. **Trace-fallback ground truth accepted as-is:** a node with no canonical text is judged against — and, on ✗, displays — the learner's own encoding trace. If the original encoding was wrong, the card certifies the error. Rare (word bank writes canonical text at approve); revisit if non-canonical nodes become common.
3. **Pushback resets per encounter, not per session:** a failed card that resurfaces gets a fresh pushback opportunity each lap (round-state is client-side only). Accepted for v1.
4. **GO-walk dead-end FIXED, then SUPERSEDED (Taylor smoke-test 2026-07-29):** the walk model itself was wrong for the dashboard — Taylor ruled the button should be ONE combined deck of everything due across all scopes. Deck endpoint now takes `{all:true}` (ownership = the user_id filter in `listFluencyScopesForUser`; one global priority queue; each card carries its own scope for submit/ignore), `cards.html?all=1` renders it, and the dashboard button links straight there. The per-scope walk remains only for legacy `fluencyWalk` stashes from fluency.html.

## Honest floor
- The judge is an LLM: the eval raises confidence on the fixture distribution only; novel answer styles can still misgrade. The requeue/ignore/counter mechanics are deterministic and contract-tested.
- Implicit-coupling caveat: `fluency_nodes` readers found by grep (drill, speed, plan, encoding, course-map status); a consumer reading the table through raw SQL elsewhere wouldn't be caught.
