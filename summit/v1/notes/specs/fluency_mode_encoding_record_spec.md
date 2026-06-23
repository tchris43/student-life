# Fluency Mode — Spec A: The Encoding Record + Capture-at-Close

*Spec layer (WHAT/WHY + acceptance/failure) · v0.1 · 2026-06-23. Author: Taylor (decisions) · transcribed by Claude from in-chat authoring. Spec A of the Fluency Mode series; companions: `fluency_mode_context.md`, `fluency_mode_taylor.md` (T1–T16), `fluency_mode_scott.md` (P1–P19). Open prompt-side questions + the A2/A5 build contract live in `fluency_mode_encoding_record_scott_handoff.md`.*

**Plan (the HOW):** [`../plans/fluency_mode_encoding_record_plan.md`](../plans/fluency_mode_encoding_record_plan.md) · **Feature doc index:** [`fluency_mode_index.md`](fluency_mode_index.md)

**Status:** decisions locked except items tagged **[Scott]**, which are pending Scott's input and must resolve before the payload + classification are final.

---

## Scope boundary

**This spec covers (Taylor doc T1, T2, T6):** the per-node encoding record and its capture at session Close — what the record holds, who emits it, when, how nodes are identified across sessions, trunk/leaf typing, and trace mutability.

**Out of scope (downstream specs):** scope/unlock *semantics* (Spec B — T3–T5), rep history / strength / decay / queue (Spec C — T7–T10), the drill behavior itself (Scott's Fluency prompt — P1–P19), billing + speed round (Spec D — T11–T12, T15). This spec only guarantees *the record exists, is rich enough, is identified stably across sessions, and is rewritable.*

---

## WHY (the value / the stakes)

- Fluency Mode drills against a per-node record of *what the learner actually built*. Today no such record exists — only freeform prose, a static intake plan, and the raw transcript. This record is the **substrate the entire Fluency build is blocked behind** ("Step Zero").
- The record is what lets a drill **quote the learner back to themselves** ("remember, you said it felt like…") — the move no flashcard system can make, and the thing that keeps fast drilling inside Rule 1. Without captured verbatim phrasing, Fluency degrades to generic flashcards and loses its reason to exist.
- Verbatim phrasing + per-node struggle data can **only be captured at session time** — they cannot be backfilled from a prose summary later. That is why this is a capture-at-Close concern, not just "add a store."
- **The stakes (Taylor):** *If this record is wrong, Fluency Mode does not know what to prioritize and cannot use the phrasing the learner personally came up with to reinforce the concept. If it is thin, the learner may waste time on things that don't matter as much.*

---

## WHAT (the behavior contract)

**What the system does:** When a learning session reaches a clean Close, the system produces a **structured, per-node record of the schema the learner built this session** — durable, stably identified across the project's sessions, queryable later by Fluency Mode, and rewritable by later sessions.

### Reads (inputs / state)
- The completed session's conversation (the learner's actual words + the reasoning they produced).
- The session's plan/structure (the principle tree the session worked through).
- The project's **existing nodes** from prior sessions (to match-or-create — see cross-session identity below).

### Produces (the per-node payload — v1)
| Field | In v1 | Note |
|---|---|---|
| **Cross-session node identity** | ✅ | Stable across the project's sessions; what versioning + anchoring target |
| Parent/child structure (principle tree) | ✅ | |
| **Trunk/branch vs. leaf type flag** | ✅ | Source of truth pending **[Scott]** fork (A2-at-synthesis vs. A5-at-close) |
| **Verbatim learner phrasing** | ✅ | One snippet per node — the single most important. Exact words **[Scott]** (paraphrase?) |
| Consolidation state | ✅ | Initial value = `built, not consolidated` |
| Scope/unlock flag | ✅ | Field only; initial value = unlocked. Semantics → Spec B |
| Thin flag | ✅ | Set when the learner produced no clear phrasing for an engaged node |
| Encoding metadata (analogy that landed, struggle points, corrections) | **TBD** | Richness-vs-cost — undecided, **[Scott]** input wanted |

### Effects / locked decisions
- **Emitter:** a **new agent (A5)**, run **right after A4**, while the learner views their score. The learner sees a **progress indicator** until it completes.
- **Trigger is server-side:** the record is produced server-side regardless of whether the client stays connected (the loading bar is cosmetic, not the trigger).
- **Cross-session identity / dedup:** for each engaged node, A5 first checks the project's existing nodes and **either matches an existing node (same identity → version it) or creates a new node — never a duplicate** of an existing node.
- **Trace mutability:** **versioned, history retained.** A later write appends a new version; prior versions are never destroyed.
- **Coexistence:** A5's structured record **coexists** with A4's existing prose `memory_summary` (A5 does not replace it).
- **Classification source:** **[Scott] fork** — recommendation is that A2 owns trunk/leaf (knowable at planning time; A2 already builds the dependency graph), leaving A5 to capture only learner-specific data. Pending Scott.

---

## Acceptance criteria

1. **Given** a session that reached a clean Close, **When** A5 runs, **Then** a per-node record is written for **only the nodes the learner actually engaged** this session.
2. **Given** an engaged node, **When** A5 checks the project's existing nodes, **Then** it either matches an existing node (reusing its cross-session identity) or creates a new node — **and never creates a duplicate** of an existing node.
3. **Given** an engaged node, **When** its record is written, **Then** it contains: cross-session identity, parent/child link, trunk/leaf type, ≥1 verbatim snippet, consolidation state (`built, not consolidated`), scope/unlock flag (unlocked).
4. **Given** the verbatim snippet, **When** stored, **Then** it is the learner's exact words. **[Scott]** — confirm whether A5 may paraphrase instead.
5. **Given** a node, **When** its trunk/leaf type is assigned, **Then** the classification follows the rule defined in the prompt. **[Scott]** — the rule, and whether it lives in A2 or A5.
6. **Given** A4 has produced the score, **When** the learner is viewing it, **Then** A5 runs server-side and the learner sees a progress indicator until it completes.
7. **Given** a node already has a record from an earlier session, **When** a later session rewrites that node's reasoning, **Then** a new version is appended and prior versions are retained. **[Scott — FYI]**
8. **Given** a persisted record, **When** Fluency Mode later reads it, **Then** it can retrieve per-node identity + structure + type + verbatim snippet + state.
9. **Given** an engaged node where the learner produced no clear phrasing, **When** the record is written, **Then** the node is flagged **thin** so Fluency Mode can later prompt to replace it with a more durable anchor.
10. **Given** the learner's first-ever session in a project, **When** A5 runs, **Then** a record is created fresh (nothing prior to merge).

## Failure / edge cases

11. **Given** A5 fails (model error / timeout), **When** it errors, **Then** it retries; if the retry also fails, the learner is told and the session **still closes cleanly**, **and** the session enters a **record-pending** state that re-runs A5 on the learner's next visit — so a transient failure never permanently excludes that session's learning from Fluency.
12. **Given** the learner closes the tab or drops connection during record-production, **When** they return, **Then** the record was produced server-side regardless of the client.
13. **Given** a session that did **not** reach a clean Close (finish not clicked *and* natural close not reached), **When** it ends, **Then** A5 does **not** run until a clean close is reached. **Note:** a formally-closed `incomplete_session` **does** count as a clean close — A5 runs after A4 on it, over the engaged nodes.
14. **Given** a node A5 cannot confidently classify trunk vs. leaf, **When** it writes, **Then** [default behavior]. **[Scott]** — default direction (note: a trunk misclassified as leaf would let Fluency later originate structural nodes under it, breaking the P11 boundary).
15. **Given** two writes to the same node's record (an A5 re-run, or a later session), **When** both occur, **Then** versioning resolves it — each write appends a version.

---

## Open items routed to Scott

Tracked in full in `fluency_mode_encoding_record_scott_handoff.md`. Summary: AC4 (exact-words vs. paraphrase), AC5 + AC14 (the trunk/leaf rule and whether classification lives in A2 or A5, plus the ambiguous-case default), AC7 (versioning — FYI), AC9 (the thin → replace-with-durable Fluency behavior), and the encoding-metadata richness decision.
