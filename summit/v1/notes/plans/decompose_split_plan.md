# Plan — split source decomposition out of `propose_curriculum` (todo #158)

Origin: shared-todo #158 (root-caused 2026-07-18, Scott session c884ff18, Isaiah 33–35).
Loud-guard half already shipped (commit `5bf20e7`); this plan is the structural fix.

## The problem (plain)

The Master-Architect writes the **plan** (session arc — small, the thing the learner
approves) and the **teaching text** (`decomposed_source_material` — the whole source
re-written for the tutor, huge) into ONE `propose_curriculum` tool call. On a big
source that single JSON blob exceeds the output cap → truncates mid-JSON → the plan is
never emitted. The loud-guard makes that visible; this splits the two so it can't happen.

`decomposed_source_material` (prose the tutor teaches from) is a DIFFERENT field from
`decomposition` (the unit graph with `depends_on` + fluency `canonical_branch`/`leaves`).
Only the prose is pulled out. `decomposition` stays in `propose_curriculum` — it's the
decision surface + the fluency word bank.

## Decisions (locked with Taylor 2026-07-23)

1. **Decompose runs up front, streamed** — the architect's first turn writes just the
   teaching text and stores it, THEN the propose loop runs small. Fits the existing SSE
   design (no approve-endpoint timeout, which the alt "decompose at approve" would hit,
   the same way the probe `/configure` did → needed async 202+poll).
2. **Stored on the project** — new additive column `projects.master_decomposed_source`.
   Static per project, survives re-design, read back at approve.
3. **Reassemble at approve** — merge stored prose into the gameplan before
   `setProjectMasterGameplan`, so A3 + `decomposition-view` + `class-gap-map` read the
   EXACT same shape as today. Zero downstream-reader changes.

Non-blocking: the decompose **prompt** is Scott's lane (currently inside
`agent_master_architect.md`) — v1 uses an extracted behavior-equivalent instruction,
real prompt filed to shared-todos. Whole-book chunking is DEFERRED (single 32k call +
the loud guard as backstop).

## Behavior contract (acceptance / failure — the verification checklist)

- **AC1** Given a source-backed project entering the architect stage with no stored
  decomposition, When the architect turn runs, Then a `decompose_source` call streams,
  the prose is stored, and the client auto-fires the propose turn.
- **AC2** Given the prose is already stored, When the architect turns again, Then
  decompose is skipped (idempotent) → straight to propose.
- **AC3** Given a valid `propose_curriculum` (no prose field), When approved, Then
  approve reassembles stored prose + draft → `validateMasterForPromotion` passes →
  `setProjectMasterGameplan` writes the same shape A3 reads today.
- **AC4** Given a source-less project, When the architect turns, Then NO decompose call;
  propose runs as today (prose optional, none stored).
- **F1** Given decompose truncates / errors, Then `proposal_error` surfaces (shipped
  guard) — nothing stored, retryable. A big source that re-truncates keeps surfacing.
- **F2** Given approve runs with prose missing (decompose never completed), Then 409
  `curriculum_invalid` stage `promotion` — never a corrupt master; client shows
  "still finalizing."
- **F3** Given an edit-after-start (`PUT /curriculum`), Then it re-stitches stored prose
  so an edit can't blank `decomposed_source_material`.

## The how (mechanisms + seams)

### schemas/master_gameplan.json
> ⚠ CORRECTED 2026-07-25 (golden intent-check case 2 reconciliation): this
> section is STALE — do NOT remove `decomposed_source_material` from `required` in
> the file. Batch 2 (below) reversed this: the base schema KEEPS the field
> `required`, and a runtime CLONE (`_proposalSchema` / `validateMasterProposal`)
> drops it for the small proposal instead. Editing the file back to optional would
> silently let approve promote a prose-less master. Left here for history; batch 2
> is authoritative.

~~Remove `decomposed_source_material` from `required` (stays defined, optional). The small
proposal now validates without it.~~ A2's standalone `gameplan.json` is UNCHANGED
(conscious divergence — A2 is single-call, keeps prose inline).

### lib/master-gameplan-schema.js
```
validateMasterForPromotion(candidate):   # NEW — approve-time only
    base = validateMaster(candidate)     # unchanged (now source-optional)
    if !base.valid: return base
    if !nonEmptyString(candidate.decomposed_source_material):
        return { valid:false, stage:'promotion', errors:[{code:'missing_decomposed_source'}] }
    return base
```
`validateMaster` itself is untouched → the interactive proposal validates without prose.

### db.js (near getProjectMasterGameplan ~L1899)
```
getProjectDecomposedSource(projectId):   # NEW — SELECT master_decomposed_source
    → string | null (null on DB-down / absent, fail-soft like getProjectMasterGameplan)
setProjectDecomposedSource(projectId, text):   # NEW — UPDATE, throws on error (write path)
```

### lib/curriculum-designer.js — handleDesignChat, isArchitect branch (~L475)
```
on architect turn:
    prose = await deps.db.getProjectDecomposedSource(projectId)
    if prose == null AND sourceMaterialPresent:              # AC1 (AC4 skips when absent)
        tool = { name:'decompose_source',
                 input_schema:{ type:'object',
                                properties:{ decomposed_source_material:{type:'string'} },
                                required:['decomposed_source_material'],
                                additionalProperties:false } }
        stream = deps.callModel(decomposePrompt + contextBlock, modelMessages,
                   { tools:[tool],
                     tool_choice:{ type:'tool', name:'decompose_source' },  # forced — mirrors Scorer/probe
                     max_tokens: 32000 })
        result = streamWithToolDetection(stream, res, 'decompose_source')
        decision = classifyDesignTurn(result, () => ({valid:true}))   # REUSES the loud guard
        if decision.kind == 'proposal_error':                          # F1
            writeSse(res, {type:'proposal_error', reason: decision.reason}); return  # finally → done
        await deps.db.setProjectDecomposedSource(projectId, decision.draft.decomposed_source_material)  # AC2
        writeSse(res, {type:'source_decomposed'})   # client auto-fires the propose turn
        return
    ...existing propose flow, propose_curriculum input_schema minus decomposed_source_material...
```
Notes: forced `tool_choice` verified compatible via /claude-api (callModel already
supports it, server.js:763). No prefill problem — the F-S2 primer already appends a
trailing user turn on the architect's opening (array-ends-in-assistant) turn.

### server.js — approve (~L5477)
```
draft = session.gameplan
prose = await db.getProjectDecomposedSource(id)                 # AC3
merged = { ...draft, decomposed_source_material: prose }
v = masterGameplanSchema.validateMasterForPromotion(merged)      # F2
if !v.valid: return 409 { error:'curriculum_invalid', stage:v.stage, errors:v.errors }
await db.setProjectMasterGameplan({ projectId:id, gameplan: merged })   # same shape A3 reads
await db.writeCanonicalFluencyNodes({ ..., decomposition: merged.decomposition })  # unchanged
await db.updateSessionPhase({ sessionId, phase:'design_closed' })       # unchanged
```

### server.js — PUT /curriculum (~L5608)   # F3
```
prose = await db.getProjectDecomposedSource(id)
merged = { ...gameplan, decomposed_source_material: gameplan.decomposed_source_material || prose }
validateMaster(merged) ... setProjectMasterGameplan({ gameplan: merged })
```

### server.js — decompose tool registration
Add `agent_master_decomposer` (or reuse architect) to `VALID_AGENTS` if the decompose
turn persists under its own agent label; else tag it `master_architect` (no new
messages_agent_check value → no migration-047-class drift). **Decide at build time.**

### public/index.html — new SSE arm (~near proposal_error, L1814)
```
else if (data.type === 'source_decomposed'):
    # progress beat — keep the "designing" loader up; the propose turn auto-fires next
```

### migrations/053_decompose_source.sql (NEW)
`ALTER TABLE projects ADD COLUMN master_decomposed_source text;` + GRANT per the
2026-10-30 rule (new column on existing table is fine, but follow the migration GRANT
template for consistency). Apply + verify live before pushing.

## Downstream consumers that must keep working (verified)
- A3 teaching reads `master_gameplan.decomposed_source_material` (server.js:2541) —
  UNCHANGED because approve reassembles the same shape.
- `writeCanonicalFluencyNodes` reads `draft.decomposition` (server.js:5498) — UNCHANGED
  (decomposition never left the proposal).
- `decomposition-view.html` / `class-gap-map.html` render the promoted blob — UNCHANGED.

## Test strategy
- `master-gameplan-schema.test.js`: validateMasterForPromotion — valid+prose → ok;
  valid-no-prose → invalid stage `promotion`; invalid base short-circuits.
- `curriculum-designer.test.js`: architect skips decompose when prose stored (AC2);
  runs decompose + stores + emits `source_decomposed` when absent (AC1); source-less
  path skips decompose (AC4); truncated decompose → `proposal_error` (F1).
- approve/PUT reassembly: covered in `curriculum-designer.test.js` endpoint block —
  approve with stored prose → promotes merged (AC3); approve with prose missing → 409
  promotion (F2); edit re-stitches (F3).

## Build order (batches)
1. **Foundation (additive, no live-flow change):** migration 053 + db helpers +
   validateMasterForPromotion + its tests. **The schema `required` relaxation is NOT
   in this batch** — `schemas/master_gameplan.json` IS the live `propose_curriculum`
   input_schema (server.js:36→1728), so relaxing it alone lets the Architect omit the
   prose while approve (still `validateMaster`) promotes a prose-less master → A3
   breaks. Caught by intent-check 2026-07-23. Pause for cold-read.
2. **Atomic flow-change batch** (must land together): (a) the architect decompose turn
   + client SSE arm (curriculum-designer.js); (b) the propose turn validates against a
   **runtime no-prose CLONE** of the schema (`validateMasterProposal` / the
   `_NO_PROSE` tool schema) — the schema FILE is left prose-`required` untouched, so
   flag-off is unchanged (safer than editing the file, per intent-check 2026-07-23);
   (c) approve + PUT swap `validateMaster` → `validateMasterForPromotion` and reassemble
   stored prose. All three ship DARK behind `DECOMPOSE_SPLIT_ENABLED`; (c) is not
   flag-gated but is a no-op on a flag-off draft (which carries valid inline prose). Pause.
   **BUILT 2026-07-24 (uncommitted pending Taylor's ruling on the intent-check).**
3. Decompose prompt extraction + Scott shared-todo.

## Flag-off invariance — the one accepted exception (Taylor ruled 2026-07-24)
Flag-off is byte-identical EXCEPT: approve/PUT now use `validateMasterForPromotion`
(not flag-gated), which rejects a **blank-only** `decomposed_source_material` (`" "`)
via `trim()`, whereas the old `validateMaster` accepted it (Ajv `minLength:1` passes a
single space). Taylor accepted this as a correctness win — blank teaching text breaks A3
the same as empty. No test regressed. (intent-check Case 4, 2026-07-24.)

## Corrections from intent-check (2026-07-23) — fed back into the design
- **Schema relax is a LIVE-flow change, not foundation** — moved to the atomic batch
  (above). validateMasterForPromotion checks prose FIRST so approve's `null`-merge
  surfaces stage:'promotion', not Ajv stage:'shape'.
- **setProjectDecomposedSource throws on 0-rows-matched** (bad/deleted projectId), not
  just on error — else a no-op write looks "decomposed."
- **STILL OPEN (batch-2 decisions, not yet built):**
  - AC2 idempotency keys on prose PRESENCE → stale teaching prose if the learner adds
    a source file (POST /api/projects/:id/source is live) after the first decompose.
    Decide: re-decompose on source change (fingerprint/updated_at) vs accept staleness
    with a "re-decompose" affordance. Column is bare `text` today — a fingerprint would
    be a migration-053 addition if we go that way.
  - getProjectDecomposedSource fail-soft null read is safe at the architect turn
    (re-decompose) but at approve a transient DB blip → false "still finalizing" 409.
    Acceptable? or approve should distinguish read-error from genuinely-absent.
  - ~~**RE-DECOMPOSE COST LOOP (intent-check 2026-07-24, flag-on only, dark).**~~ **FIXED
    2026-07-27 (both mechanisms, Taylor ruled).** (1) `db.getProjectDecomposedSource` now
    THROWS on a genuine query error and returns `null` ONLY for genuine absence; the
    decompose gate does NOT re-decompose on a read error (falls through to propose).
    (2) Backstop cap (`tickRedecompose`, keyed `projectId:sessionId`, 3 per 60s window,
    resets when a propose turn confirms the prose is stored) → over-cap emits
    `proposal_error reason:'redecompose_capped'` with NO model call. (3) The two other
    readers — approve + PUT `/curriculum` — return a retryable `503 decompose_read_unavailable`
    on a read ERROR (genuine absence still 409s = F2), **gated behind
    `DECOMPOSE_SPLIT_ENABLED` so flag-off stays byte-identical incl. the read-error path**.
    Intent-checked + blast-radius (3 consumers, all handled) + contract test on the read
    helper. Tests: `curriculum-designer.test.js` (read-error→propose, cap),
    `decomposed-source-read-contract.test.js`, `decompose-split-read-error-flag-{on,off}.test.js`.
    Full tier 782/782. **Residue:** a *successful stale-null* read (paid read-replicas only)
    isn't caught by the throw-distinction — the cap bounds cost instead (verified: a
    non-null read exits decompose-mode via propose, so flapping can't loop-without-counting;
    consistent stale-null accumulates → cap fires). Still DARK; unblocks #187's flip.

  - **The approve-blip refinement (separate bullet above) is now ALSO resolved** by the
    same flag-gated 503 — approve no longer 409s "still finalizing" on a transient read
    blip when the flag is on.

## Debug chain
Bug at design time → does PLAN still match SPEC (the ACs above)? A divergence there is a
design bug. If plan-matches-spec, it's an implementation bug localized to the batch.
