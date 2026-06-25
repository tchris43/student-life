# Fluency Mode — Scott's Scope & Unlock Rulings (v1)

*2026-06-25. Rulings on the four "Open items → Scott" in Spec B (`fluency_mode_scope_unlock_spec.md`), plus the framing revisions that came out of reviewing it. These resolve the open questions in T3–T5 so Spec B can be revised and the build can proceed. Companion to `Fluency_Encoding_Rulings_Scott_v1.md` (Spec A).*

---

## 1. The drillable surface is the full gameplan, not the encoding record

The Fluency surface is the **master gameplan** — every principle, with its stable id and trunk/leaf type (from the A2 edits) — **annotated by** the encoding record (what the learner actually built). It is **not** the encoding record alone.

- Built node → **consolidate**.
- Un-built leaf under a built trunk → **originate**, via scaffolded generation (P8); pulled from the **gameplan**, not the record.
- The boundary is the **trunk/leaf type**, not bare record-existence.

This revises Spec B's "existence = unlocked / a recorded node is by definition drillable." The record stays built-only (the Spec A / #18 engagement rule is unchanged); it is simply no longer the *surface* — the gameplan is, with the record overlaid.

*Rationale: Fluency originates leaves the session never reached (P8; Build Context "It builds up across the project via an unlock model"). Those leaves live in the gameplan; if the surface were the record alone, origination would have nothing to draw from.*

## 2. Everything surfaces — including un-built trunks — but plan for success

**Plan for success, not failure.** Summit builds every trunk and branch in-session. An un-built trunk or branch is a **grand failure mode to engineer out upstream**, not a path Fluency is designed around.

If it nonetheless happens, the un-built trunk **still surfaces** in Fluency — it is never silently dropped (a hidden gap is worse than a visible one; cf. the indexed completeness layer in the Build Analysis). The handling is a thin, honest **fallback, not architecture**:

- Fluency **does its best in place**. It **never ejects** the learner into a (paid) Summit session — that is costly, frustrating, and against P12/P13.
- The node is **flagged** so it can never count as consolidated/mastered, and **hollow structure is never presented as solid.**

This is a conscious **relaxation of P11**. New stance: *"Fluency may work an un-built trunk best-effort and must never eject — but must flag it, and must never present hollow structure as solid."* Do not build machinery for this case; prevention lives upstream in Summit.

## 3. Upgrade-only / never re-locks — confirmed

Scope is only ever **added to or upgraded, never revoked.** "Never re-locks" is about **drillability** (scope), not **strength** — a node stays drillable forever, but its strength still decays and may need re-drilling (Spec C). Scope and strength are orthogonal; Spec B keeps them separate correctly.

## 4. The `partial` flag — set at drill-time, stored, cleared at close

- **SET:** the **Fluency runtime agent** sets `partial` **at drill-time**, when it discovers a leaf needs structure that isn't built (P12 — a *discovery*, not a close-time judgment). This corrects Spec B's "A5-managed" lean for setting: A5 at close hasn't drilled the node; only the act of drilling reveals an unsupported or hollow leaf.
- **STORED, not derived:** a drill-time discovery isn't graph-computable (a nominally-built-but-hollow structure only shows under drilling). Keep Spec B's stored `is_partial` boolean.
- **CLEAR:** automatically at a **later session close, server-side**, when the previously-missing structure has entered the record. History retained, no reset (AC7). Gated on A2 emitting structure (AC11). This *affirms* Taylor's instinct that the close handles the upgrade — it is the clear, not the set, and it is server-side, not an A5 prompt judgment.
- **Drop the structural pre-flag** (the option where A5 also pre-flags graph-obvious cases at close): machinery for a doomed-rep case that "plan for success" makes rare. Keep it single — Fluency sets, the close clears.

## 5. No eject — general stance

Fluency **never** sends the learner back into a paid Summit session. It does its job as far as it honestly goes, in place (P12/P13). Reinforced by the billing model: Fluency is free once a session unlocks it.

---

## Schema / spec implications for Taylor

- The **schema delta mostly stands:** keep `is_partial` (stored, set by Fluency at drill-time); `is_unlocked` and `consolidation_state` stay dropped — treatment is **derived** from record-membership + trunk/leaf type, not stored.
- **What changes is Spec B's framing:** replace "existence = unlocked / recorded ⟺ drillable" with *"surface = full gameplan annotated by the record; per-node treatment derived from built-status + trunk/leaf type; un-built leaves originate; un-built trunks surface flagged as a failure fallback."*
- Both rest on the **A2 structure edits** (stable id + trunk/leaf type) — the deferred dependency already tracked as Taylor todos #41 (id scheme) and #42 (`type` field).
