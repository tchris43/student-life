# Fluency Mode — Plan: Drill Runtime (TD1 input contract + TD2 tool surface + endpoint)

*Plan layer · v0.1 · 2026-07-02. Folds the locked WHAT/WHY + acceptance/failure **inline** (modification-mirrors-Probe path — the behavior IP lives in Scott's drill prompt; this plan wires it to the substrate). Author: Claude, from Taylor's locked decisions this session. Reviewed by: Taylor (pending).*

## Related docs
- **The prompt (Scott, behavior core):** [`../../prompts/agent_fluency_drill.md`](../../prompts/agent_fluency_drill.md) (relocated 2026-07-03 from notes/prompts/fluency/ so the admin panel can edit it; admin key `agent_fluency_drill`)
- **Engineering delta (TD1–TD7):** [`../specs/fluency_drill_taylor_responsibilities.md`](../specs/fluency_drill_taylor_responsibilities.md) — TD1+TD2 are the blocking pair this plan covers.
- **Index:** [`../specs/fluency_mode_index.md`](../specs/fluency_mode_index.md) (Spec C — Drill Runtime)
- **Builds on:** Spec A (encoding record, mig 036), Spec B (scope/unlock, mig 038), Spec C slice 1 (strength, mig 039), slice 2 (queue, `lib/fluency-queue.js`), TD3 (sentence bank, mig 043). Mirrors `lib/probe-chat.js`.

---

## Scope (v1 — read before building)
- **Covers:** TD1 input contract + TD2 tool surface + `POST /api/fluency/drill`.
- **Consolidate-only.** The **originate-cold-leaf** surface (un-built leaves from the gameplan) is NOT built — Slice 2 deferred the originate/composition half (A2-gated). v1 drills nodes that already exist in the record; origination waits. **Corollary (AC14):** because v1 only consolidates existing nodes, an **empty scope has nothing to drill** → the endpoint refuses (`409 empty_scope`) rather than improvise a cold session. When origination lands, this may relax to "originate against an empty scope"; until then, empty = refuse.
- **Speed round (TD4–6) is a later slice.** #81's embedding-storage decision is carried here only as a flagged data-model forward-ref.
- **Latent until two external gates clear:** (a) the encoding record has to *populate* — the drill reads it, and it only fills when the A5 agent writes at session close (needs Scott's `agent5.md` + A2 type-tagging; `FLUENCY_ENCODING_ENABLED` off until then); (b) Scott's drill prompt is a v1 draft with **zero live runs** (Prober took 7). So v1 ships **built + unit-tested with mocks/seeded data**; live E2E waits on (a)+(b).

## Inline contract (locked with Taylor 2026-07-02)
**WHY.** The runtime makes the consolidation engine live — the seam where Scott's pedagogy (the prompt) meets Taylor's substrate (record, logs, scores). Wire it to the wrong queue, wrong encoding slice, or a tool that silently drops and the governing law breaks: *generation repeated until automatic* quietly becomes *exposure repeated until familiar*, and Fluency degrades to the flashcard tool it exists to beat.

**Acceptance**
1. **Given** a learner opens a drill for an unlocked scope, **When** the first message is assembled, **Then** the agent's context carries the priority queue (top-N) + per-node encoding slice (trace/flags/type/scope/strength + sharp-link bank). *(source pre-inject + originate surface deferred — see Scope.)*
2. **Given** a rep completes, **When** `log_rep` fires, **Then** one row appends to `fluency_reps`.
3. **Given** a speed item, **When** `emit_speed_item` fires, **Then** one row appends to `fluency_speed_items`.
4. **Given** repair regenerates a trace, **When** `write_trace` fires, **Then** a versioned trace is appended.
5. **Given** the learner produces a tighter link, **When** `sharpen` fires, **Then** a versioned sharp sentence is appended per `(node, link_key)`.
6. **Given** a hollow leaf is found, **When** `set_partial` fires, **Then** `is_partial=true` on the node.
7. **Given** the queue is shown, **When** the learner picks any node (incl. off-queue), **Then** the drill runs it — never locks (prioritizer, not gatekeeper).
8. **Given** an un-entitled learner, **When** they open a drill, **Then** the endpoint refuses at the head (402) before any side effect. *(entitlement mechanism = Spec D; v1 gate is a stub.)*

**Failure / edge**
9. **Given** a node flagged `is_thin`, **When** assembled, **Then** the slice carries the flag and **no fabricated phrasing** (empty sharp-bank omitted — the agent re-elicits, never nudges from phrasing that doesn't exist).
10. **Given** an un-built trunk in scope, **When** surfaced, **Then** flagged, best-effort, **no eject** (inherits Spec B).
11. **Given** two tool appends land concurrently, **When** both write, **Then** both retained (append-only; no read-modify-write).
12. **Given** a tool call hits a DB error mid-drill, **When** it fires, **Then** it is fault-isolated (`{ok:false}`, logged) and the drill turn continues — a dropped log costs one row, never the learner's turn.
13. **Given** the learner abandons mid-drill, **When** they return, **Then** the same drill session resumes (persistence keys on `sessionId`); logged reps stand.
14. **Given** a scope with **zero consolidated nodes** (nothing encoded yet), **When** a drill is opened, **Then** the endpoint refuses **before streaming** — `409 {error:'empty_scope'}` — and the client renders a redirect to run a Summit session first. The drill **MUST NOT** improvise a cold "produce it yourself" session against an empty record — that degrades *generation → exposure*, the governing-law violation named in WHY. *(was the gap; closed 2026-07-16 — the old code fell through to a placeholder queue and let the prompt fake a first-drill, the root of shared-todo #124.)*
15. **Given** learning encoded under a scope, **When** the learner enters the drill, **Then** the entry resolves to the **same `scope_id` the encoding wrote under** (project scope for project-backed learning — see Spec A `scope_id = projectId || sessionId`), so the record is found; a picker entry that resolves to an **empty** scope fails safe via #14 (never a faked drill). *(scope-continuity contract — 2026-07-16. Picker-side prevention = Deferred.)*
16. **Given** a scope with **populated** nodes, **When** the drill context is assembled, **Then** each top-N slice carries that node's **latest encoding trace** (verbatim + reasoning) so the agent feeds the learner's own prior production back instead of asking them to produce it cold. A node with no trace row renders explicitly as zero-trace (→ cold-leaf scaffolding, never a faked recall). *(the true #124 root — nodes existed + fully traced, but the drill had no read path for `fluency_node_traces`, so every populated node drilled cold; closed 2026-07-17. Distinct from AC14: AC14 = zero nodes in scope → refuse; AC16 = nodes present but content must reach the agent.)*

## Design-soundness triage
**Verdict: LOW-except-one.** SSE, persist, endpoint, entitlement-gate shape mirror [probe-chat.js](../../lib/probe-chat.js) + the paywall gate — tested patterns, green. **The one HIGHER-attention spot: the tool-dispatch loop (§How step 2)** — Probe treats tool_use as a terminal single-tool phase signal; the drill uses tools as *mid-conversation, multi-tool, `tool_choice:auto`* side-effects, which requires a manual agentic loop with `tool_result` round-trips. New vs. Probe; touches Anthropic tool-loop mechanics. Everything else: rest quickly.

**Attention routed to Taylor (intent + blind spots):** (a) *intent* — logging is mid-turn (agent logs then keeps talking); silent rep-loss on tool error is accepted (F12). (b) *blind spots* — `MAX_TOOL_HOPS` runaway guard; **double-logging on retry** (append-only + a retried turn can double-count a rep — v1 accepts this, flagged); SSE closed cleanly on mid-loop error; all `tool_result`s for one turn returned in ONE user message; streamed tool input accumulated **per block index** and parsed at `content_block_stop`.

---

## The HOW

**New module `lib/fluency-drill.js`** (mirrors `probe-chat.js`). **One new db helper** (`setFluencyNodePartial`). **One route** in `server.js`.

### Step 1 — input contract assembly (TD1) — `buildDrillContext(deps, { scope })`
`scope = { projectId } XOR { sessionId }` → `scopeId = projectId || sessionId` (mirrors Spec A `scope_id`).
```
nodes   = db.listFluencyNodes({ scopeId })                    // [] if empty (latent)
reps    = groupByNodeId(db.getFluencyRepsByNodeIds(nodeIds))  // flat → {nodeId: rows[]}
speed   = groupByNodeId(db.getFluencySpeedItemsByNodeIds(nodeIds))
traces  = db.getFluencyTracesByNodeIds(nodeIds)               // {nodeId: {verbatim,reasoning}} latest per node (AC1/AC16)
queue   = buildQueue(nodes, reps, speed, Date.now())          // slice-2, [{node,retention,automaticity,bucket}]
topN      = queue.slice(0, TOP_N)                             // D1a: top-N of the scope's view
nodeIndex = Map(node_key → node) over ALL scope nodes         // code-held binding (#1, 2026-07-03)
for item in topN: slice + db.getSharpSentences({nodeId}) + traces[item.node.id]   // TD3 + encoding trace
→ return { contextText, nodeIndex } — a structured queue keyed by node_key + the
  node set the dispatch validates against. contextText is appended to the system prompt.
```
*AUDIT (node binding — #1, Taylor 2026-07-03): the queue is "tied to specific nodes through code," not a loose markdown blob. The agent references a node by its short `node_key` (echo-able, unlike a 36-char UUID); the dispatch resolves `node_key → node.id` against `nodeIndex`. `nodeIndex` covers ALL scope nodes (not just the top-N shown) so free selection resolves. AUDIT (F9): an `isThin` node renders its flag; an empty sharp-bank is omitted (no fabricated phrasing). AUDIT (D1b): source material is NOT injected in v1 — resolved to **pre-inject top-K when source access (T11) lands**; a live `fetch_source` tool was rejected (extra round-trip). AUDIT (scope): originate-cold-leaf surface deferred — consolidate-only. AUDIT (encoding trace — AC1/AC16, added 2026-07-17): each top-N slice carries the node's LATEST encoding trace (`verbatim_snippet` = the learner's own words + `reasoning_trace` = their why). This is the agent's ground truth — the tier signal (prompt L69-73: rich vs thin vs zero trace) and the nudge/release-valve source (L96/L190: "their own words, fed back"). A node with no trace renders as a genuine zero-trace node → the agent scaffolds a cold first contact (correct, not a faked drill). It is the AGENT'S context, not shown to the learner; the prompt governs release. Its ABSENCE — nodes populated but the trace never read into context — was the true root of shared-todo #124 (distinct from AC14's empty-scope: there the scope has zero nodes; here the scope is full but the content was starved). AUDIT (canonical — DEFERRED): `canonical_text`/`canonical_reasoning` (word-bank, 2026-07-17 decision) are loaded but NOT yet rendered here; surfacing them + the canonical-vs-learner's-own-words tension (L137-142) is the word-bank build's job, Scott's lane — out of #124 scope.*

### Step 2 — the tool-dispatch loop (load-bearing) — `runDrill` + `streamDrillTurn`
`streamDrillTurn(stream, res)` consumes the Anthropic SDK stream (`toReadableStream()` + reader, mirroring probe-chat), forwarding text as SSE `token` events and accumulating **every** tool_use block **by `content_block.index`** (id + name + streamed `input_json_delta` → parse at `content_block_stop`). Returns `{ fullText, toolUses:[{id,name,input}], stopReason }`.
```
convo = messages.slice(); textAll = ''
for hop in 0..MAX_TOOL_HOPS:                                   // runaway guard
  stream = callModel(drillPrompt+context, convo, {tools: DRILL_TOOLS, tool_choice:{type:'auto'}})
  {fullText, toolUses, stopReason} = streamDrillTurn(stream, res)
  textAll += fullText
  if stopReason != 'tool_use' or toolUses is empty: break     // agent done this turn
  convo.push({role:'assistant', content:[ text?, ...tool_use blocks ]})   // reconstruct turn
  results = []
  for tu in toolUses:
    try  r = DISPATCH[tu.name](tu.input)                       // execute side-effect
    catch e: log '[FLUENCY-TOOL-FAIL]'; r = {ok:false}         // F12 fault-isolate
    results.push({type:'tool_result', tool_use_id:tu.id, content: JSON.stringify(r ?? {ok:true})})
  convo.push({role:'user', content: results})                 // ALL results, ONE message (parallel-safe)
  writeSse(res, {type:'tool', names: toolUses.map(t=>t.name)})
return textAll                                                  // persisted as the agent turn
```
*AUDIT: each tool hop forces a second model call to continue → a logged turn is ≥2 calls; prompt-caching softens token cost, not latency. `MAX_TOOL_HOPS` (=8) caps runaway; on exhaustion, log + return what we have. AUDIT (double-log, F13): a retried turn can re-run a tool → append-only double-counts. v1 accepts; a dedupe key (drill_session_id + turn index) is a later hardening.*

**`DISPATCH` (TD2)** — tools take **`node_key`** (the short queue key, not a UUID); each handler **resolves `node_key → node.id` against `nodeIndex`** before calling its helper (`drillSessionId = sessionId`). An unknown key → `{ok:false, error:'unknown_node'}`, **no db write** — the code-enforced binding (a hallucinated/typo'd reference is a visible no-op, never a phantom row). Mapping: `log_rep→appendFluencyRep · emit_speed_item→appendFluencySpeedItem · write_trace→appendFluencyTrace · sharpen→appendSharpSentence · set_partial→setFluencyNodePartial(new)`.

### Step 3 — `handleFluencyDrill(req, res, deps)` (mirror `handleProbeChat`)
validate (`messages` array, `sessionId`, `scope` XOR, `req.user_id`) → **402 entitlement gate at head** → **403 ownership (`ownsScope`)** → `buildDrillContext` (assembled BEFORE SSE, so a context error is a clean JSON 500) → **409 `empty_scope` if `nodeIndex.size === 0` (before `openSse` — AC14: never fake a cold drill on an empty record)** → `openSse` → `runDrill` → `persistDrillExchange` (mirror `persistProbeExchange`: learner text + full agent text; tools live in their own tables) → `{type:'done'}`. **Wrap the loop in try/catch that closes the SSE (`error` event + `res.end()`) so a mid-loop throw never leaves a half-open stream.** *Ownership stays BEFORE the empty check so scope-emptiness is never disclosed to a non-owner.*

## API contract
`POST /api/fluency/drill` · auth: signed-in (`req.user_id`) + **entitlement gate at function head**.
- req `{ scope: {projectId} | {sessionId}, sessionId, messages[] }`
- **200** SSE (`token` / `tool` / `done` / `error` events)
- **402** `{error:'not_entitled'}` (v1 stub always-allow behind flag; real check → Spec D) → frontend routes to paywall
- **403** `{error:'forbidden'}` (caller does not own the scope — IDOR gate)
- **409** `{error:'empty_scope'}` (scope owned + entitled but has **zero encoded nodes** → frontend redirects to a Summit session; AC14) — returned before `openSse`, never as a faked drill
- **400** `{error:'invalid_request'}` (bad messages / missing-or-both scope / bad sessionId)
- **401** `{error:'sign_in_required'}`
- **500** `{error:'handler_failed'}`

## Data model (verified against the live DB)
- **Reads:** `fluency_nodes` (`type,is_thin,is_partial,scope_id` — mig 036/038), `fluency_reps`/`fluency_speed_items` (mig 039), `fluency_sentence_bank` (mig 043 + `cue` col mig 044), traces + gameplan.
- **Writes:** the five effects (helpers exist) + **NEW `setFluencyNodePartial(nodeId)`** — `UPDATE fluency_nodes SET is_partial=true, updated_at=now()`; mirrors the upsert seam (upsert deliberately omits `is_partial` so it isn't cleared on re-run — mig 038 comment). **No migration** for that (`is_partial` exists). `sharpen` now also stores an optional `cue` (see below).
- **#81 — LEXICAL supersedes embedding (engineering finding 2026-07-03, flagged to Scott).** Conceptual-link speed items are scored by a **deterministic NORMALIZED-LEXICAL match** (`lib/fluency-speed-checker.js`), **not** embeddings: the target is the learner's specific crystallized sentence and Scott's steer is TIGHT — embeddings score *meaning* and would accept the loose paraphrase he wants rejected, so they fight the strictness. **⇒ no `embedding` column.** Instead the sentence bank gains a **`cue` column (migration 044)** — the speed-round *question*, stored at `sharpen`-time (decision: store-at-drill-time, so the timed round is a pure read + deterministic check). Terminal/recall → strict key-match (same checker, higher threshold). Awaiting Scott's confirm on lexical-vs-embedding; the timed UI + item selection are the speed-round slice.

## Error handling (→ failure case)
- F12 tool DB error → try/catch in the loop → `{ok:false}` + `[FLUENCY-TOOL-FAIL]` log → continue.
- Mid-loop throw (SSE lifecycle) → outer try/catch → `error` event + `res.end()` (no half-open stream).
- un-entitled → 402 at head, before `openSse` / any side effect.
- **Empty scope (AC14) → 409 `empty_scope` at head, before `openSse` — the drill never improvises a cold "produce it yourself" session against an empty record. This is the fix for #124's cold-first-drill symptom.**
- F9 thin node → context omits fabricated phrasing.
- F10 un-built trunk → surfaced flagged (Spec B).
- F11 concurrent appends → append-only (slice 1).
- Unknown `node_key` (#1) → dispatch returns `{ok:false, error:'unknown_node'}`, no db write (code-enforced node binding).

## Test strategy (→ acceptance; all in-process with injected fakes — no live DB/API; record is empty). **25 tests, gate green.**
- **`buildDrillContext`** (mock `deps.db`): `scope.projectId` vs `scope.sessionId` picks the right `scopeId`; returns `{contextText, nodeIndex}`; `isThin` node omits the sharp-bank (F9); empty scope → empty context + empty `nodeIndex`; a node's `node_key` resolves in `nodeIndex` (the binding); **a populated node's `contextText` contains its verbatim trace (the #124 red test — fails against the old no-trace-read code) + `getFluencyTracesByNodeIds` is called with the node ids; a trace-less node renders the zero-trace line (AC16).**
- **`getFluencyTracesByNodeIds`** (mock Supabase client via `__setMockClient`): two versions same node → **latest (max `version_index`) wins**; multi-node → keyed by `node_id`; empty `nodeIds` → `{}`; DB error → `{}` (fail-soft, drill still runs).
- **`streamDrillTurn`** against a canned event array: two tool_use blocks at different indices → both captured (id/name/parsed input); fragmented input accumulated; text forwarded; `stopReason` read; malformed input → `{}` no-throw.
- **`buildDispatch`**: each verb resolves `node_key → id` + maps its args; **unknown `node_key` → `{ok:false, error:'unknown_node'}`, no db write**; enum + node_key contract pinned.
- **`runDrill`** (injected `callModel` returning fake streams — no global mock needed): tool turn → helper called with the resolved id, loop continues + terminates; all `tool_result`s in ONE user message; F12 throwing helper → `{ok:false}`, drill completes; `MAX_TOOL_HOPS` caps runaway.
- **`handleFluencyDrill`** (fake req/res): un-entitled → 402 before any SSE; missing messages / both-or-neither scope → 400; no user → 401; **empty scope (0 nodes) → 409 `empty_scope` before any SSE (AC14)**; caller not owner → 403; entitled happy path (**non-empty** scope) → SSE `done`.
- **`setFluencyNodePartial`** (mock Supabase client via `__setMockClient`): `UPDATE is_partial=true` by id, leaves `is_thin`; DB error throws.

## Spec↔plan trace
AC1→step1 (queue + per-node slice incl. **encoding trace** via `getFluencyTracesByNodeIds`) · **AC16→step1 trace fetch + `renderNodeItem` trace block (populated-scope content reaches the agent)** · AC2–6→step2 DISPATCH · AC7→queue advisory (no lock in path) · AC8→step3 head gate · F9→step1 render · F10→Spec B · F11→slice 1 · F12→step2 catch · F13→resume on `sessionId` (persist key) · node binding (#1)→step1 `nodeIndex` + step2 dispatch resolve/`unknown_node` · **AC14→step3 `409 empty_scope` gate (before `openSse`)** · **AC15→step1 `scopeId = projectId || sessionId` continuity (matches Spec A) + picker-side prevention (Deferred)**.

## Open intent (flagged, unresolved)
- **Mid-turn logging (Taylor 2026-07-02).** The loop logs each tool inline and continues the turn (≥2 model calls per logged turn). Whether logging should stay mid-turn or become **terminal** (log, end turn, no continuation) is a feel decision Taylor deferred — may change after live testing. Flagged in `runDrill` (AUDIT). If it flips, the loop returns after the first tool batch.

## Deferred (not this batch)
- Speed round (now unblocked — #81 resolved 2026-07-03): TD4 deterministic embedding checker (tight cosine for conceptual, strict key-match for terminal) **+ the `embedding` column populated at sharpen-time**, TD5 timed UI, TD6 rotation. **Note:** when TD4 lands, speed-item `correct` is rendered by the checker (server-side), **not** the drill agent — v1's agent-supplied `correct` on `emit_speed_item` follows Scott's prompt and is superseded then.
- Originate-cold-leaf write path (T6/P8) + the originate queue surface (slice-2 half).
- Source-material pre-inject (T11) into `buildDrillContext`.
- Entitlement mechanism (Spec D) — replaces the v1 stub gate.
- Prompt relocation `notes/prompts/fluency/` → `prompts/` at go-live; token-usage recording; prompt-cache-friendly context placement.
- Double-log dedupe key; per-turn client-disconnect check.
- **Picker-side empty-scope prevention (AC15):** filter the scope picker (`public/fluency.html`) to only offer scopes that actually have encoded nodes, so an empty-scope entry is never presented at all. Until then, AC14's `409` guard is the fail-safe (a dead-end entry gets a clean redirect, not a faked drill). Needs a "which scopes have nodes" read.
- **Token-usage recording for the drill endpoint** (currently unrecorded — see line above): without it we have zero real cost data for drills even after live runs. Flagged 2026-07-16 as the one tracking gap to close before the Rollins validation study, so drill API cost is measured, not modeled.
