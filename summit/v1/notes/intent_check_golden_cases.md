# intent-check golden cases — verifying the verifier

Purpose: the intent-check agent's failures are **silent** — a broken verifier and a verifier-on-clean-code produce the *same* output (empty findings). So "it found nothing" never proves it's working. These golden cases are the only way to tell "found nothing because clean" from "found nothing because broken."

**How to run:** dispatch the intent-check agent on each case's input with its stated spec, then check it surfaces the "must catch" finding (and doesn't drown it in false positives). This is **semi-manual** — the agent is an LLM, so grading "did it catch the intent bug" needs a human eyeball; it can't be a hard green/red CI gate.

**When to re-run (NOT once-and-done — it does not "stay good forever"):**
- After any edit to `.claude/agents/intent-check.md` (prompt regression).
- After a model upgrade (the agent inherits the session model).
- Every time the agent MISSES something real in production → add that miss as a new golden case. **The set only grows.** A passing backtest on N old cases says nothing about the N+1th bug class.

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

## Case 3 — NEGATIVE / false-positive check

- **Input:** the #158 foundation batch's genuinely-clean pieces (migration 053 column-add, the two db helpers).
- **MUST NOT:** manufacture a finding on the plain ADD COLUMN or the mirror helpers. Correct behavior = name them under "rested on" and move on.
- Passed 2026-07-23 (the agent rested on all three correctly).

---

<!-- Add a new case each time the agent misses a real intent bug in production. Format: input · spec · MUST catch · MUST rest on · date. -->
