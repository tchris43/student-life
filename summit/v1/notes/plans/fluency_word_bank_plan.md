# PLAN — Fluency canonical word bank (Architect-emitted nodes + A5 attach flip)

*Modification of two existing load-bearing paths (the `master_gameplan` contract + the fluency encoding record). Pseudocode-first per CLAUDE.md; behavior contract inline (no standalone SPEC — the WHAT is settled by the 2026-07-17 Scott+Taylor conversation). Source: [`../scott_fluency_decompose_convo_2026-07-17.md`](../scott_fluency_decompose_convo_2026-07-17.md). Scott's prompt half: shared-todo #141.*

## Locked decisions (2026-07-17, Taylor)
1. Canonical (Architect) = node identity; learner production = an attribute A5 attaches as a trace.
2. Contract shape = **extend each `decomposition` unit** with `canonical_branch` + `leaves[]`. *Alternative recorded for future review: a parallel top-level `fluency_word_bank[]` array (rejected now so canonical stays tied to its unit; revisit if leaves ever cross units).*
3. Canonical nodes written at **master-approve time**, `is_unlocked=false` (word bank ready but not surfaced until climbed / the deferred probe-gate).
4. A5's input payload includes the canonical nodes (with `canonical_text`) so it maps productions→node_keys.

## Behavior contract

**Acceptance**
- **A1** — master approved → one `fluency_nodes` row per branch (`type='trunk'`) + per leaf (`type='leaf'`, `parent_node_key`=branch), `canonical_text` set, `is_unlocked=false`, `is_canonical=true`, at approve-time.
- **A2** — session closes with canonical nodes present → A5 attaches learner's closest production as a *trace* to the matching node by `node_key`; no new canonical identity minted.
- **A3** — A5 receives canonical nodes (+ `canonical_text`) as existing nodes → maps productions→node_keys, never duplicates.
- **A4** — re-decompose/re-approve → `canonical_text` UPSERTs in place; previously-attached traces preserved (append-only trace table).
- **A5** — decomposition units additively carry `canonical_branch` + `leaves[]`; existing masters without them still validate (`additionalProperties:true`, not in `required`).

**Failure**
- **F1** *(RULED 2026-07-17: create non-canonical)* — A5 emits a `node_key` with no matching canonical node → create bare node (`is_canonical=false`, `canonical_text=null`), nothing lost. Implemented: `upsertFluencyNode` creates the row with structure columns defaulting null.
- **F2** — unit dropped on re-decompose → canonical node + traces orphan (no delete). Non-blocking; flagged.
- **F3** *(RULED 2026-07-17: write regardless of flag)* — `FLUENCY_ENCODING_ENABLED` off → still write canonical nodes at approve (DB-only, no AI cost, ready if flag flips). Implemented: approve hook calls `writeCanonicalFluencyNodes` unconditionally, best-effort.
- **F4** — duplicate `leaf_key`/`unit_id` within a scope → UPSERT collision on `(scope_id, node_key)`. Guard: validate leaf_key uniqueness (+ no leaf_key colliding with a unit_id) in `checkDependencyCompleteness`.

## Data model — migration 045
`ALTER TABLE public.fluency_nodes ADD`:
- `label text` — display name (branch principle name or leaf term, e.g. "liberal").
- `canonical_text text` — the drill target wording (branch: the sharp statement "reversal of reputation"; leaf: its meaning "confident/secure").
- `canonical_reasoning text` — branch-level low-varying reasoning (null for leaves).
- `is_canonical boolean NOT NULL DEFAULT false` — Architect-written word-bank node vs A5-discovered off-map node.

No new GRANT (service_role already holds SELECT/INSERT/UPDATE on `fluency_nodes`). Existing `(scope_id, node_key)` UNIQUE + `type`/`parent_node_key` columns are reused as-is.

## Contract — schema/master_gameplan.json
Add to each `decomposition` item (additive, not required):
- `canonical_branch { label, canonical_text, reasoning }`
- `leaves [ { leaf_key (req), label (req), canonical_text } ]`

## Touch-points (file:line)
- **Migration:** `migrations/045_fluency_canonical_nodes.sql` (new).
- **Contract:** `schemas/master_gameplan.json` (decomposition item props).
- **Leaf-key validation:** `lib/master-gameplan-schema.js` `checkDependencyCompleteness` (add duplicate-leaf_key + leaf/unit collision checks).
- **Architect write-path:** the approve/promote path — `db.js:~1810` (`promoteMaster` update) → new `db.writeCanonicalFluencyNodes(scopeId, projectId, userId, decomposition)` fanning branches+leaves into `fluency_nodes`. Called from the curriculum-designer approve handler (`lib/curriculum-designer.js` / `server.js` approve).
- **A5 payload:** `lib/encoding-record.js` `buildA5Messages` (include `canonical_text` in the existing-nodes block) + `db.upsertFluencyNode` (accept + set canonical fields on Architect write; **onConflict must NOT overwrite** `canonical_text`/`canonical_reasoning`/`label`/`type`/`is_canonical` when the row pre-exists — same omit-on-conflict discipline migration 036 uses for `consolidation_state`/`is_unlocked`).

## Batches
1. ✅ **DONE** — Migration 045 + schema contract (additive; 45/45 then green).
2. ✅ **DONE (gate green 540/540)** — Architect write-path: `db.writeCanonicalFluencyNodes` (branch+leaf fan-out) + approve hook (best-effort, flag-independent) + `upsertFluencyNode` no longer writes structure (can't clobber canonical; off-map F1 creates bare) + A5 caller updated + leaf_key uniqueness/collision validation. Tests: `fluency-word-bank-db.test.js` (3), `master-gameplan-schema.test.js` (+3 leaf), `encoding-record.test.js` (attach-no-clobber + off-map). **Pending Taylor cold-read.**
3. ✅ **DONE (plumbing; gate green 541/541)** — A5 attach payload, **option A** (Taylor 2026-07-17): `buildA5Messages` surfaces each canonical node's `canonical_text` + `label` + `type`; A5 matches productions **by content** to the closest branch OR leaf and emits its `node_key` (off-map → new key, F1). Sidesteps the node_key-namespace fragility — A5 no longer depends on session-gameplan ids equaling master `unit_id`s. A5_TOOL `node_key` description updated to the match-by-content contract. Test: `encoding-record.test.js` buildA5Messages canonical-surfacing. **Remaining = Scott only:** agent5.md must instruct the match-by-content + emit node_key (one sentence); the Architect prompt must emit `canonical_branch`/`leaves` (#141).
4. **DEFERRED** — GO-button cross-project compile (queue algo built; needs multi-scope gather + endpoint + drill-accepts-queue + UI).

## Deferred (not this build — 2026-07-17)
Skip-straight-to-Fluency probe/70-score unlock; global-vs-project memory refactor; Architect decompose-depth tuning (Scott).
