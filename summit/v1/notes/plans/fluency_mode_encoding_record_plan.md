# Fluency Mode — Plan A: The Encoding Record + Capture-at-Close (the HOW)

*Plan layer (technical) · v0.1 · 2026-06-23. Author: Claude, mapped from the locked spec. Reviewed by: Taylor (pending).*

## Related docs (doc map)
- **Spec (the WHAT/WHY + acceptance/failure this plan implements):** [`../specs/fluency_mode_encoding_record_spec.md`](../specs/fluency_mode_encoding_record_spec.md)
- **Scott handoff (flagged questions + A2/A5 prompt contract):** [`../specs/fluency_mode_encoding_record_scott_handoff.md`](../specs/fluency_mode_encoding_record_scott_handoff.md)
- **Doc index for the whole feature:** [`../specs/fluency_mode_index.md`](../specs/fluency_mode_index.md)
- **Source design:** `../specs/fluency_mode_context.md`, `../specs/fluency_mode_taylor.md` (T1–T16), `../specs/fluency_mode_scott.md` (P1–P19)

**Status:** the locked core below is buildable now. Parts tagged **[SCOTT-PENDING]** must NOT be built until Scott answers (encoding-metadata fields Q3, classification owner Q2). The type *column* exists either way, so the schema is safe to land; only its populator is pending.

---

## 0. Load-bearing decisions (confirm / override before build)

| # | Decision | Chosen | Alternative (rejected) | Why |
|---|---|---|---|---|
| D1 | Versioned-record data model | **Two tables**: `fluency_nodes` (stable) + `fluency_node_traces` (append-only versions) | One table + JSONB version array | Spec C derives strength from trace history → wants per-version rows to query; append-only avoids concurrent-write clobber (AC15) and matches the `learner_memories` pattern |
| D2 | Cross-session node identity | `(scope_id, node_key)`. **Project session:** `scope_id = project_id`, `node_key` = master-gameplan principle id (A2 preserves master ids → accumulates + versions across the series). **Standalone session** (Taylor 2026-06-23): `scope_id = session_id`, nodes are a per-session pool (no cross-session merge; match-or-create dedups only within that session's re-runs) | Mint fresh UUIDs + fuzzy-match later | Project nodes ride the master gameplan's stable principle tree (verified, gameplan.json:125/197); standalone has no master, so it scopes to the session. One `scope_id` key serves both |
| D3 | A5 execution model | **Server-side async job**; client loading bar polls a status field | Synchronous (A5 blocks the close response) | AC12 requires the record to complete even if the client disconnects → execution must be decoupled from the request |

---

## 1. Spec ↔ plan trace

Every spec acceptance criterion mapped to the mechanism that satisfies it (this is the debug-chain index).

| Spec AC | Mechanism (this plan) |
|---|---|
| AC1 only engaged nodes | A5 prompt receives the session transcript + session gameplan; emits records only for nodes the learner engaged (§3 A5 contract) |
| AC2 match-or-create, no dup | `node_key` resolution + `UPSERT ON CONFLICT (scope_id, node_key)` (§2.1, §3) |
| AC3 payload present | `fluency_nodes` columns + `fluency_node_traces` snippet/metadata (§2); `type`+`parent` null until A2 (decision B) |
| AC4 verbatim exact (Scott: exact, may trim, no reword) | A5 prompt instruction; test asserts snippet ⊆ transcript |
| AC5 trunk/leaf rule (Scott: **A2** derives from `depends_on`) | `type` column populated by **A2's gameplan**, not A5; `null` until A2 emits it (decision B) |
| AC6 runs after A4 + progress | A5 fired in the close path after A4 success; `sessions.encoding_status` drives the bar (§4) |
| AC7 + AC15 versioning | append a `fluency_node_traces` row per write; `version_index` monotonic (§2.2) |
| AC8 queryable later | indexes on `(project_id, node_key)` + node→traces FK (§2) |
| AC9 thin flag | A5 sets `is_thin` when no clear phrasing (§3) |
| AC10 first session fresh | match-or-create finds nothing → all creates (§3) |
| AC11 A5 failure → retry/defer | retry loop → `encoding_status='failed'` + record-pending re-fire on next visit (§4, §5) |
| AC12 client drop | job is server-side; status persisted (§4) |
| AC13 clean-close gating | fired only when `sessions.phase='closed'`; `incomplete_session` close_type counts (§4) |
| AC14 ambiguous type (Scott: default **trunk**) | A2 assigns; defaults handled in A2's prompt; column already exists |

---

## 2. Data model

**Migration:** `036_fluency_encoding_record.sql` (next free number; 035 is the latest). Service-role-only GRANTs per the migration 012/013 convention and the 2026-10-30 "new tables need explicit GRANTs" rule.

### 2.1 `fluency_nodes` — one row per stable node (current state)
Exact columns in the migration. Key shape: `user_id` (NOT NULL, ownership), `project_id` (nullable FK — NULL for standalone), `scope_id` (NOT NULL — dedup anchor = project_id or session_id), `node_key`, `parent_node_key` (A2-sourced; `null` until A2 — decision B), `type` (A2-owned per Scott; `null` until A2's prompt emits it — decision B), `consolidation_state` (default `built_not_consolidated`), `is_unlocked` (default true; semantics → Spec B), `is_thin`, timestamps. `UNIQUE(scope_id, node_key)` = cross-session identity (D2) + UPSERT dedup (AC2); a CHECK enforces exactly one scope. GRANT `SELECT, INSERT, UPDATE` to `service_role`.

### 2.2 `fluency_node_traces` — append-only versioned trace
```
id                 uuid PK default gen_random_uuid()
node_id            uuid NOT NULL REFERENCES fluency_nodes(id) ON DELETE CASCADE
version_index      int NOT NULL            -- monotonic per node; 1 on first write, +1 per rewrite (AC7/AC15)
verbatim_snippet   text                     -- the single most important; learner's exact words (AC4)
reasoning_trace    text                     -- the regenerated/built reasoning (repair-then-drill writes new versions)
encoding_metadata  jsonb                    -- Scott v1: { analogy_landed, correction } (2 fields); jsonb absorbs the shape
source_session_id  text NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE
created_at         timestamptz NOT NULL DEFAULT now()
UNIQUE (node_id, version_index)            -- append-only; no in-place edits (AC7 history retained)
```
GRANT: `SELECT, INSERT` to `service_role` (append-only — no UPDATE/DELETE).

### 2.3 `sessions.encoding_status` — drives the loading bar + the record-pending retry
```
ALTER TABLE sessions ADD COLUMN encoding_status text;   -- null | 'pending' | 'complete' | 'failed'
```
`null` = not applicable (not closed / pre-feature). Set `'pending'` when A5 fires, `'complete'` on success, `'failed'` after retries exhausted (AC11).

### 2.4 A2 gameplan — no schema change
`node_key` rides the existing `principle_hierarchy[].id`. The change is a **prompt contract** (Scott handoff §2 + `fluency_a2_a5_contract_for_scott.md`): A2 (a) preserves master principle ids into per-session gameplans (stable cross-session identity) and (b) tags each principle's `type` (trunk = something depends on it; leaf = nothing does; ambiguous → trunk) from the `depends_on` graph. A5 does **not** classify. Until A2's prompt emits `type`/structure, the record stores them `null` (decision B). No gameplan JSON-schema bump for `node_key`; `type` is a small additive field A2 emits.

---

## 3. The HOW — mechanisms + seams

**A5 entry seam (testable in-process):**
```
async function runEncodingRecord(sessionId, { db, callModelWithTool }) { ... }
```
Injected `db` + `callModelWithTool` so tests run without a live server or live Anthropic call (per the testability-seam rule + existing `__setMockClient` / mock-anthropic hooks). Returns a status; never throws to the caller (errors → 'failed' status).

**Flow:**
1. Guard: load session; proceed only if `phase='closed'` (AC13). `incomplete_session` close_type still has `phase='closed'` → counts.
2. Set `sessions.encoding_status='pending'`.
3. Build A5 input: transcript (`messages`) + session gameplan (`principle_hierarchy` with preserved master ids) + the project's existing `fluency_nodes` (for match-or-create).
4. Call A5 (tool-use → structured per-node output). **Invoke `/claude-api` skill before writing this call** (tool schema + model constraints).
5. For each engaged node A5 emits (A5 emits learner-only fields: `node_key`, `verbatim_snippet`, `reasoning_trace`, `is_thin`, `analogy_landed`, `correction` — **not** `type`/`parent`):
   - `scope_id` = `project_id` (project) or `session_id` (standalone); `node_key` = the engaged gameplan principle id (match existing nodes to avoid dupes; Spec A records only gameplan principles — Fluency-originated new leaves are Spec C).
   - `UPSERT fluency_nodes ON CONFLICT (scope_id, node_key)` — set `is_thin` (AC9); `type` + `parent_node_key` written `null` until A2 owns them (decision B).
   - `INSERT fluency_node_traces` with `version_index = (max for node) + 1`, carrying `verbatim_snippet`, `reasoning_trace`, `encoding_metadata = { analogy_landed, correction }` (AC7/AC15).
6. Set `encoding_status='complete'`.

**Coexistence:** A4's prose `memory_summary` write is untouched (AC: coexist). A5 runs *after* A4 succeeds.

---

## 4. API contracts

| Method · Path | Auth | Request | Responses |
|---|---|---|---|
| (internal) close path → `runEncodingRecord` | n/a (server-internal, fired after A4) | sessionId | sets `encoding_status`; no HTTP surface |
| `GET /api/session/:id/encoding-status` | session owner (`req.user_id` owns session) | — | `200 {status, nodeCount?}`; `401` no auth; `403` not owner; `404` unknown session |
| `POST /api/session/:id/encoding-retry` *(or fold into session-load)* | session owner | — | `200 {status:'pending'}` re-fires when `encoding_status IN ('failed', null-but-closed)`; `409` if already complete; `404` |

The loading bar polls `GET …/encoding-status` until `complete` or `failed`. On `failed`, the UI shows the AC11 message; the retry fires on next visit (§5).

---

## 5. Error handling (mapped to failure ACs)

- **AC11 (A5 fails):** `runEncodingRecord` retries the A5 call up to N times (config, default 2). On exhaustion → `encoding_status='failed'`, return failed; client shows the message, session still closes cleanly. The session is now **record-pending**; on the learner's next visit (session load or status poll), if `phase='closed'` and `encoding_status IN ('failed', NULL)`, re-fire `runEncodingRecord`. No permanent gap.
- **AC12 (client drop):** execution is server-side and status is persisted; the bar resolves to `complete` whenever the learner returns. Nothing is tied to the client connection.
- **AC13 (not clean close):** the `phase='closed'` guard means A5 never fires on an open/abandoned session. `incomplete_session` is a *closed* phase → it runs.
- **AC14 (ambiguous type):** default direction is prompt-config **[SCOTT-PENDING]**; the column accepts whatever the prompt emits, so no code change when Scott decides.
- **AC15 (concurrent/double writes):** `fluency_nodes` UPSERT is idempotent on identity; `fluency_node_traces` is append-only with `UNIQUE(node_id, version_index)` — a double-run appends a version rather than clobbering. (Single-learner serial close makes true concurrency unlikely, but the constraint makes it safe.)

---

## 6. Test strategy (each test → the AC it covers)

Level: in-process against `runEncodingRecord` with mock `db` + mock-anthropic A5 (canned structured output). Live-API A5 test is a separate opt-in tier (excluded from the deploy gate), per CLAUDE.md.

| Test | AC | Counter-example (what break it catches) |
|---|---|---|
| only-engaged nodes get records | AC1 | a record written for an un-engaged plan node |
| run twice → no duplicate node, second appends a trace version | AC2, AC7, AC15 | a 2nd `fluency_nodes` row for the same `(scope_id, node_key)` |
| payload fields present (snippet, state, metadata `{analogy_landed, correction}`; `type`/`parent` null) | AC3 | missing snippet / state / metadata |
| snippet ⊆ transcript | AC4 | A5 paraphrases (snippet text not found in transcript) |
| status pending→complete, runs after A4 | AC6 | A5 fired before A4 / status never set |
| second session rewrites node → version 2, version 1 retained | AC7 | overwrite (version 1 gone) |
| no-phrasing node → `is_thin=true` | AC9 | thin node left unflagged |
| first session → all creates | AC10 | match-or-create errors on empty project |
| mock A5 throws → status 'failed' + record-pending re-fires next visit | AC11 | failure leaves status 'pending' forever / session won't close |
| job completes with simulated client drop | AC12 | record tied to request lifecycle |
| open session → A5 not fired; `incomplete_session` → fired | AC13 | A5 runs on an open session |

Characterization tests (not red-first) for the existing close-path integration point, since A4's path already works — each with a documented counter-example per the characterization rule.

---

## 7. Resolved by Scott (2026-06-24) + what's deferred to A2's prompt
- **Metadata (was Q3)** → resolved: `encoding_metadata = { analogy_landed, correction }`. A5 extracts both; jsonb already holds them.
- **Classification (was Q2/Q4-default)** → resolved: **A2** owns `type` (trunk = has dependents; leaf = none; ambiguous → trunk), from `depends_on`. **Decision B (Taylor 2026-06-24):** the encoding record stores `type` + `parent_node_key` `null` until **Scott updates A2's prompt** to emit them — do **not** derive in the lib. So those two columns ship null on day one; backfill when A2 lands. Contract for Scott: `fluency_a2_a5_contract_for_scott.md`.
- **Verbatim (was Q1)** → resolved: exact words, may trim to tightest span, never reword.
- **Thin → re-elicit (Q4)** → Fluency-prompt behavior (Spec C), not this build.

## 8. Testability seam checklist (done at design time)
- (a) clean function seam → `runEncodingRecord(sessionId, {db, callModelWithTool})` ✅
- (b) invocable in-process without a server ✅ (pure function + injected deps)
- (c) DB hooks for tests → existing `__setMockClient` ✅
- (d) per-test scenarios without env sprawl → mock-anthropic canned outputs ✅
