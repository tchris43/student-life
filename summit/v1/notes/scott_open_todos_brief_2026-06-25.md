# Scott's Fluency Todos — A2 + A5 Brief (for an agent without shared-todos DB access)

*Snapshot 2026-06-25, pulled from the `shared-todos` Supabase project (which the consuming agent can't reach). Scope: Scott's **two Agent 2 todos (#41, #42)** and his **one Agent 5 todo (#43)**. All three are **owned by Taylor, authored by Scott** — Scott specs/decides, engineering builds.*

**Context docs — all in the repo:**
- `summit/v1/notes/specs/fluency_a2_a5_contract_for_scott.md` — the A2/A5 engineering contract.
- `summit/v1/notes/specs/fluency_a2_edits.md` — Scott's two A2 prompt edits, with both decisions resolved.
- `summit/v1/notes/specs/fluency_encoding_rulings_scott_v1.md` — Spec A rulings.
- `summit/v1/notes/prompts/fluency/a5_encoding_extractor.md` — Scott's production A5 prompt.

---

## #41 — Agent 2: stable cross-session node identity (id scheme + minting)

**Type:** engineering mechanism. The A2 PROMPT now instructs the behavior (carry the master id, never re-mint); **ENGINEERING owns the mechanism.**

**Build:**
1. A stable node id minted **once at master-gameplan time** that carries unchanged across the project. (Today's per-session `p1`/`p2` ids don't survive across a project's sessions.)
2. Carry the master id into each per-session gameplan — do **not** re-mint per session. Session 3's "price elasticity" must carry the same id it had in session 1.
3. When a carried-forward gap introduces a principle the master never named, **append it to the master with a new stable id and persist it.**
4. Standalone (no-project) sessions may keep per-session ids — they don't accumulate.

**Id format:** left to engineering. Scott prefers UUID or index; slug-from-label risks drift + collisions.

**Context:** contract §1.

---

## #42 — Agent 2: trunk/leaf `type` field on A2 output + encoding record

**Type:** schema wiring activated by the A2 prompt edit.

**Build:** A2 now emits trunk/leaf per principle, derived from the `depends_on` graph across the master:
- **trunk (structural)** = something else depends on it → Fluency *consolidates only*.
- **leaf** = nothing depends on it → Fluency *may originate*.
- **ambiguous → trunk** (safe default; protects the P11 boundary).
- `type` is computed over the **master** dependency graph (global, not per-session).

Wire the schema: add `type` (`trunk` | `leaf`) to A2's `principle_hierarchy` output and carry it into the encoding record. The record currently stores `type` (and the parent/child tree) as **null until A2 emits it** — this change activates the structural half of the record. Nothing else is blocked on it.

**Context:** contract §2; Spec A rulings #2; Spec A AC5/AC14.

---

## #43 — Agent 5: deploy production prompt (replace stub) + set A5_MODEL

**Type:** prompt swap + config.

**Build:**
- Replace the engineering STUB at `prompts/agent5.md` (consumed by `lib/encoding-record.js`) with Scott's production A5 prompt — `summit/v1/notes/prompts/fluency/a5_encoding_extractor.md`.
- Set **`A5_MODEL = claude-sonnet-4-6`**. Scott's tier call: A5 is a close-time structured-extraction reasoning job (like the Scorer), runs once per session; Haiku risks slipping the no-reach + verbatim discipline.
- `record_encoding` tool contract is **unchanged**: `node_key`, `verbatim_snippet`, `is_thin`, `reasoning_trace`, `analogy_landed`, `correction`.
- The A5 call is feature-flagged **OFF** behind `FLUENCY_ENCODING_ENABLED` until the A5 prompt + the A2 `type`-tagging (#42) land. Flip to `'1'` to go live.

**Context:** contract (A5 section).

---

## Coordination note

#41 and #42 are in **active design in a parallel session** — the master-mint / per-session-carry seam at `server.js:2793-2819` (master gameplan persist) and `server.js:1449-1465` (per-session A2 context), with the record anchoring `node_key` at `lib/encoding-record.js`. Coordinate before editing those seams.

(Related but out of scope here: todo #47 asks Taylor to review Scott's two updated compiled A2 prompt files dated 2026-06-25 — `agent2_developer_2026-06-25.md` / `agent2_live_2026-06-25.md`. As of this snapshot those compiled files are not yet in the repo or shared_files; only the `fluency_a2_edits.md` edits doc is.)
