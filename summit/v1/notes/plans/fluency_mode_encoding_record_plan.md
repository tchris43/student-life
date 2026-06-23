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
| D2 | Cross-session node identity | `(project_id, node_key)`; `node_key` = master-gameplan principle id; A2 preserves master ids into session gameplans; A5 match-or-create | Mint fresh UUIDs per session + fuzzy-match later | Master gameplan already persists a stable principle tree across sessions (verified, gameplan.json:125/197). Riding it avoids a fragile semantic-match layer |
| D3 | A5 execution model | **Server-side async job**; client loading bar polls a status field | Synchronous (A5 blocks the close response) | AC12 requires the record to complete even if the client disconnects → execution must be decoupled from the request |

---

## 1. Spec ↔ plan trace

Every spec acceptance criterion mapped to the mechanism that satisfies it (this is the debug-chain index).

| Spec AC | Mechanism (this plan) |
|---|---|
| AC1 only engaged nodes | A5 prompt receives the session transcript + session gameplan; emits records only for nodes the learner engaged (§3 A5 contract) |
| AC2 match-or-create, no dup | `node_key` resolution + `UPSERT ON CONFLICT (project_id, node_key)` (§2.1, §3) |
| AC3 payload present | `fluency_nodes` columns + `fluency_node_traces` snippet (§2) |
| AC4 verbatim exact **[SCOTT-PENDING Q1]** | A5 prompt instruction; test asserts snippet ⊆ transcript |
| AC5 trunk/leaf rule **[SCOTT-PENDING Q2]** | `type` column populated by A2 (recommended) or A5; rule lives in prompt |
| AC6 runs after A4 + progress | A5 fired in the close path after A4 success; `sessions.encoding_status` drives the bar (§4) |
| AC7 + AC15 versioning | append a `fluency_node_traces` row per write; `version_index` monotonic (§2.2) |
| AC8 queryable later | indexes on `(project_id, node_key)` + node→traces FK (§2) |
| AC9 thin flag | A5 sets `is_thin` when no clear phrasing (§3) |
| AC10 first session fresh | match-or-create finds nothing → all creates (§3) |
| AC11 A5 failure → retry/defer | retry loop → `encoding_status='failed'` + record-pending re-fire on next visit (§4, §5) |
| AC12 client drop | job is server-side; status persisted (§4) |
| AC13 clean-close gating | fired only when `sessions.phase='closed'`; `incomplete_session` close_type counts (§4) |
| AC14 ambiguous type **[SCOTT-PENDING]** | default direction is prompt-config; column already exists |

---

## 2. Data model

**Migration:** `036_fluency_encoding_record.sql` (next free number; 035 is the latest). Service-role-only GRANTs per the migration 012/013 convention and the 2026-10-30 "new tables need explicit GRANTs" rule.

### 2.1 `fluency_nodes` — one row per stable node (current state)
```
id                 uuid PK default gen_random_uuid()
project_id         uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE
node_key           text NOT NULL           -- master-gameplan principle id, or minted key for originated leaves
parent_node_key    text                     -- nullable; the structural parent (trunk) this hangs off
type               text                     -- 'trunk' | 'leaf'  [SCOTT-PENDING Q2: who populates]
consolidation_state text NOT NULL DEFAULT 'built_not_consolidated'
is_unlocked        boolean NOT NULL DEFAULT true   -- field only; semantics → Spec B
is_thin            boolean NOT NULL DEFAULT false
created_at         timestamptz NOT NULL DEFAULT now()
updated_at         timestamptz NOT NULL DEFAULT now()
UNIQUE (project_id, node_key)              -- the cross-session identity (D2); powers UPSERT dedup (AC2)
```
Indexes: `(project_id, node_key)` via the UNIQUE; `(project_id)` for Fluency's "all nodes in project" read.
GRANT: `SELECT, INSERT, UPDATE` to `service_role` (UPDATE for state/flags over time).

### 2.2 `fluency_node_traces` — append-only versioned trace
```
id                 uuid PK default gen_random_uuid()
node_id            uuid NOT NULL REFERENCES fluency_nodes(id) ON DELETE CASCADE
version_index      int NOT NULL            -- monotonic per node; 1 on first write, +1 per rewrite (AC7/AC15)
verbatim_snippet   text                     -- the single most important; learner's exact words (AC4)
reasoning_trace    text                     -- the regenerated/built reasoning (repair-then-drill writes new versions)
encoding_metadata  jsonb                    -- [SCOTT-PENDING Q3] analogy-landed / struggle / corrections; shape TBD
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
`node_key` rides the existing `principle_hierarchy[].id`. The change is a **prompt contract** (Scott handoff §2): A2 preserves master principle ids into per-session gameplans, and — per Q2 — may set `type`. No gameplan JSON-schema bump required.

---

## 3. The HOW — mechanisms + seams

**A5 entry seam (testable in-process):**
```
async function runEncodingRecord(sessionId, { db, callModel }) { ... }
```
Injected `db` + `callModel` so tests run without a live server or live Anthropic call (per the testability-seam rule + existing `__setMockClient` / mock-anthropic hooks). Returns a status; never throws to the caller (errors → 'failed' status).

**Flow:**
1. Guard: load session; proceed only if `phase='closed'` (AC13). `incomplete_session` close_type still has `phase='closed'` → counts.
2. Set `sessions.encoding_status='pending'`.
3. Build A5 input: transcript (`messages`) + session gameplan (`principle_hierarchy` with preserved master ids) + the project's existing `fluency_nodes` (for match-or-create).
4. Call A5 (tool-use → structured per-node output). **Invoke `/claude-api` skill before writing this call** (tool schema + model constraints).
5. For each emitted engaged node:
   - Resolve `node_key`: matches a session principle id → master key (match); else mint a new key under a parent (create).
   - `UPSERT fluency_nodes ON CONFLICT (project_id, node_key)` — update state/flags, set `is_thin` if no phrasing (AC9).
   - `INSERT fluency_node_traces` with `version_index = (max for node) + 1` (AC7/AC15).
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
| run twice → no duplicate node, second appends a trace version | AC2, AC7, AC15 | a 2nd `fluency_nodes` row for the same `(project_id, node_key)` |
| payload fields present | AC3 | missing `type` / snippet / state |
| snippet ⊆ transcript | AC4 **[Q1]** | A5 paraphrases (snippet text not found in transcript) |
| status pending→complete, runs after A4 | AC6 | A5 fired before A4 / status never set |
| second session rewrites node → version 2, version 1 retained | AC7 | overwrite (version 1 gone) |
| no-phrasing node → `is_thin=true` | AC9 | thin node left unflagged |
| first session → all creates | AC10 | match-or-create errors on empty project |
| mock A5 throws → status 'failed' + record-pending re-fires next visit | AC11 | failure leaves status 'pending' forever / session won't close |
| job completes with simulated client drop | AC12 | record tied to request lifecycle |
| open session → A5 not fired; `incomplete_session` → fired | AC13 | A5 runs on an open session |

Characterization tests (not red-first) for the existing close-path integration point, since A4's path already works — each with a documented counter-example per the characterization rule.

---

## 7. Open slots — DO NOT build until Scott answers
- **Q3 encoding-metadata fields** → `fluency_node_traces.encoding_metadata` jsonb shape. Land the column (jsonb is flexible); leave the A5 extraction of specific fields until Scott rules.
- **Q2 classification owner** → A2-prompt vs A5-prompt populates `type`. Column lands now; populator decided later.
- **Q1 paraphrase**, **Q4 thin→replace behavior** (Q4 is Spec C / Fluency prompt, not this build).

## 8. Testability seam checklist (done at design time)
- (a) clean function seam → `runEncodingRecord(sessionId, {db, callModel})` ✅
- (b) invocable in-process without a server ✅ (pure function + injected deps)
- (c) DB hooks for tests → existing `__setMockClient` ✅
- (d) per-test scenarios without env sprawl → mock-anthropic canned outputs ✅
