# Fluency Mode — A2 Prompt Edits — ASSEMBLY DRAFT (annotated)

*Two additions to the existing Agent 2 prompt (`agent2_developer.md`, mirrored to `agent2_live.md`). Both serve the encoding record: A2 owns the record's structure — stable identity + trunk/leaf type. Engineering already waits on these (per `fluency_a2_a5_contract_for_scott.md`: "until A2 emits `type`, the record stores `type` and the tree as null"). Built in your assembly style: blocks tagged to source, gaps flagged not filled.*

**Provenance tags:** `[Contract]` = `fluency_a2_a5_contract_for_scott.md` · `[Rulings #]` = `Fluency_Encoding_Rulings_Scott_v1.md` · `[Spec A AC#]` = encoding-record spec · `[A2]` = existing `agent2_developer.md` language · `[CONSTRUCTED]` = my glue, approve/replace · `[DECISION]` = needs your ruling.

---

## EDIT 1 — Stable cross-session node identity

**Where it goes:** the `YOUR OUTPUT` section, with a tie-in at "Session 1 — establishing the master Gameplan" and "Session 2+ — refining from the master" (`agent2_developer.md` lines ~167–176).

**Draft block:**

> **Node identity is minted on the master, not per session.** When you establish the master Gameplan — session 1, or an authored master — assign each principle a stable id that belongs to the master and never changes. Every later session that touches that principle carries the **same** id: session 3's "price elasticity" is the same node it was in session 1. Do not mint a fresh id per session. When a carried-forward gap forces a principle the master never named, add it to the master with a new stable id — the same way curriculum is a target you may override — so it too persists across sessions. Standalone sessions (no project) do not accumulate across sessions; a per-session id is fine there.

*— "stable across the project, minted at master-gameplan time, preserved into each per-session gameplan" [Contract §1]. "curriculum is a target, not a contract — override it" [A2 L174]. Standalone → per-session ids fine [Contract §1] + [A2 L176]. The phrase "belongs to the master and never changes" is [CONSTRUCTED] glue — approve or restate.*

> **RESOLVED (Scott, 2026-06-25) — the id scheme is Taylor's.** The prompt edit is behavior-only: carry the master node's stable id, never re-mint, add a genuinely-new principle to the master. The literal id format (UUID / slug / index), the minting mechanism, and how a new mid-project node is assigned and persisted are **engineering** — logged as a Taylor item. The block above stays format-agnostic as written.

---

## EDIT 2 — Trunk/leaf type tag

**Where it goes:** the `YOUR OUTPUT` section, attached to the principle hierarchy (the `depends_on` structure A2 already builds).

**Draft block:**

> **Tag each principle trunk or leaf, from the dependency graph.** A principle is a **trunk** (structural) if anything depends on it — it must be built in a full session; Fluency may only *consolidate* it. A principle is a **leaf** if nothing depends on it — Fluency may *originate* or consolidate it. Derive this from the `depends_on` graph you already build. When it is ambiguous whether anything depends on a node, default to **trunk**: misclassifying a trunk as a leaf would let Fluency originate structural nodes and break its boundary, while defaulting to trunk only means the node gets consolidated — the safe error. Emit this as `type` on each principle.

*— near-verbatim [Rulings #2] / [Spec A AC5, AC14] / [Contract §2]. Your language.*

> **RESOLVED (obvious from context) — global.** `type` is computed over the **master** dependency graph: structure is a project-wide property per [Rulings #2], not a per-session one.

---

## Engineering note (flag, not a prompt edit)

The tool/output schema needs (a) stable `id` semantics carried from the master and (b) a `type` field on each principle. Per [Contract], engineering is already staged for both ("stores `type` and the tree as null until A2's prompt emits it"). So these two edits are what *activate* the structural half of the encoding record; nothing else is blocked on them.

---

## DECISIONS — all resolved

**DECISION A — id scheme + mid-project additions — RESOLVED (Scott, 2026-06-25):** Taylor's. Prompt edit is behavior-only (carry, never re-mint, add new principles to the master); id format + minting + mid-project persistence go to engineering. Log as a Taylor todo.

**DECISION B — graph scope — RESOLVED (obvious):** global — `type` computed over the master dependency graph [Rulings #2].

Both A2 edit blocks are decision-complete and ready to lift into `agent2_developer.md` (and strip-to-live for `agent2_live.md`).
