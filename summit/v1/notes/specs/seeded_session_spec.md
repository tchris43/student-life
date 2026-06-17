# Spec — Seeded Session / Paid-Project Model

**Layer:** SPEC (the WHAT + WHY + acceptance/failure behavior). Technology-free. Doubles as the mechanical-verification contract — every criterion is checkable as pass/fail against the running system.
**Status:** ✅ AUTHORED by Taylor 2026-06-08 (decisions filled via the outline-and-fill / pressure-test pass). Built on the **current per-session credit model** (token migration is a separate, post-demo spec — `token_credit_model_spec.md`). Next layer: PLAN (`plans/seeded_session_plan.md`).
**Created:** 2026-06-05. Origin: Taylor (Req A — post-conversion seeded session, unified with the paid-project session-1 model).
**Related:** `demo_sprint_4day.md` § "Architecture refined 2026-06-05" + "Scope decision 2026-06-08".

---

## 1. WHY

The paid tier buys **resolution** — the work of closing the gaps a Probe surfaced. The resolution has to feel like a *continuation of the diagnosis*, and it has to put the learner in control of what gets closed:

- **Continuity** — a paying learner must never re-do the *diagnosis* they already did for free. Their gaps **carry forward and get refined**, not re-found from scratch. (A fresh, quick intake still runs in session 1 to build the gameplan — the free Probe never gathered intake — but the gap map is remembered.)
- **Control** — the learner **chooses which gap to attack next**, every session. This lets them target exactly what they need for their test or goal; Summit serves their agenda, not a fixed script.
- **Business stakes** — this is the operational form of *"paid delivers durable transfer."* It is the precondition for the fall-pilot conversion number meaning anything, and it's the per-learner moat (switching to a competitor restarts the context).

## 2. WHAT (happy path)

A learner enters a paid **Project**. The Project holds a **gap map** — the set of gaps to close. Each session, the learner **chooses one remaining gap**; Summit runs a focused teaching session on it using the learner's remembered background; when the gap is closed it's marked done and they choose the next. The learner perceives **continuity + control**.

**Unified session-1 shape (Option 3):** *every* paid project's session 1 runs **intake → gameplan (A2) → a gameplan-aware probe** that produces the gap-state. Session 1 is **diagnostic** — it does **not** teach and shows **no score** (it still costs a credit — see §4 credit). It ends by showing the learner their **gap map** and a CTA to start the next session. The two entries differ only in whether the probe is *seeded*:

- **Entry A — Seeded (came from a free Probe, then paid):** the Project carries the learner's free-Probe gap-map (the tasted gap marked **closed**, the rest **open**). Session 1's probe is a **quick refine** — it takes the carried gaps + the new gameplan as input and sharpens/extends them into the authoritative open gap-set. *The refine judgment lives in the prompt, not in code.* Placeholder copy: *"Let me ask you a few more questions to refine your gap analysis before we continue closing."*
- **Entry B — Fresh (paid directly, no prior Probe):** the Project starts empty. Session 1's probe is a **full** gameplan-aware probe (nothing to refine from). Same diagnostic-only shape.

Both then **converge** at session 2: *learner chooses a remaining gap → focused teaching session → gap closed → score → choose next.*

**Open-ended by design.** A project never hard-"completes" — there's always room to go deeper. Instead a **sufficiency signal** tells the learner when they know enough: a per-topic **score ≥ 70** = "sufficient to move on" (Scott's curve: 70 = good handle, 90 = expert). A colored **mastery flag** surfaces this at a glance (clauses 20–21).

**The only difference between Entry B's session 1 and free Probe Mode:** Entry B does intake + gameplan first; free Probe just probes.

## 3. Acceptance Criteria (Given / When / Then)

The pass/fail verification contract. Each references the granular clause(s) in §4.

**Happy path**
- **AC1 — Seeding + ownership** *(cl. 1–3).* Given a learner with a prior **owned** Probe-that-has-gaps who has just paid, When post-payment seeding runs, Then a Project is created carrying **that** Probe's gaps — every gap traces to a Probe owned by **this** learner, never another's.
- **AC2 — Tasted gap persisted closed** *(cl. 4).* Given the learner closed a gap in the free taste, When the Project is seeded, Then that gap is persisted **closed**. The open map the learner sees is session 1's **refined** output (the raw carried open gaps are input-only, not persisted).
- **AC3 — Entry B (fresh)** *(cl. 5).* Given a paying learner with **no** prior Probe, When they start, Then they get an empty Project routed to Entry B.
- **AC4 — Free-tier constraint** *(cl. 5b).* Given a free learner (no balance, non-bypass), When they use Summit, Then they can **only** Probe — no intake, teaching, or gap-working.
- **AC5 — Unified diagnostic session 1** *(cl. 6, 12, 15; §2).* Given any paid Project's session 1, When it runs, Then it does intake → A2 → a gameplan-aware probe (Entry A **refines**, Entry B runs **full**), produces **no teaching and no score**, ends by **showing the gap map** + a "start next session" CTA.
- **AC6 — Gap selection** *(cl. 8).* Given an open gap map at session 2+, When the learner starts a session, Then they're shown the **remaining open** gaps and select one to target.
- **AC7 — Gap close** *(cl. 9).* Given a teaching session on a gap, When A3 (via tool call) judges it understood **OR** the learner self-marks it, Then the gap is marked **closed**.
- **AC8 — Re-open** *(cl. 10).* Given a closed gap, When the learner **clicks it**, Then they're prompted *"reopen this gap?"*; on confirm it returns to the open set.
- **AC9 — Frozen set (v1)** *(cl. 12).* Given session 1's probe/refine has completed, When teaching proceeds (session 2+), Then **no new gaps** are added (dynamic gap-adding is a future feature).
- **AC10 — Score timing** *(cl. 14–15).* Given a **teaching** session (2+) completes, Then a score is shown. Given a **probe/refine** session (session 1, or any standalone Probe) completes, Then **no** score is shown — it shows the gap map instead.
- **AC11 — Credit** *(cl. 16–19).* Given a **standalone** probe (free-tier mandatory, or paid/bypass "Probe button"), When it runs, Then it is **free**. Given a **paid-project session** (1 or 2+), When it runs, Then it costs **1 credit** (session 1 decrements at `end_intake`; session 2+ at session start). Given a **just-paid** learner's session 1 whose credit hasn't posted, When it starts, Then it proceeds on the **payment signal** (soft gate). Given **session 2+** with no credit found, When they try to start, Then it does **not** start and shows *"we don't see any credits — if that's a mistake, contact us"* (hard gate).
- **AC12 — Sufficiency + mastery flag** *(cl. 20–22).* Given a learner's score on a topic, When ≥ 70, Then the flag reads **green** (sufficient); when ≥ 90, **blue** (mastery); when lower, **red/yellow**; when unstarted, **gray**. The flag shows on the **session list** (per session) and **project list** (per project). The project number is the **most-recent session score** (placeholder — Scott designs the real aggregation).
- **AC13 — Free-probe self-help suggestions** *(cl. 23).* Given a **free** Probe completes, When the report renders, Then it **may** include suggestions for closing the gaps **without** Summit (nullable; deliberate free-tier exception to anti-homework).

**Failure cases**
- **AC-F1 — Payment posted late** *(E1).* Given a just-paid learner whose credit hasn't posted, When session 1 starts, Then it proceeds on the payment signal (not blocked); the no-credit case is caught at **session 2** (contact-us message).
- **AC-F2 — Build fails before teaching** *(E2).* Given a session build that fails before any teaching, When it fails, Then **no credit is charged** for it; a retry is offered.
- **AC-F3 — Abandon + resume** *(E3).* Given an abandoned in-progress probe or teaching session, When the learner returns, Then it **resumes with no hiccups** — session + map state (open/closed) preserved.
- **AC-F4 — Zero gaps** *(E4).* Given a probe returns no gaps (rare — the prompt usually leaves room), When it completes, Then a clear **"you have no gaps"** message is shown (loud, not silent).
- **AC-F5 — Seeded flag, no usable Probe data** *(E5).* Given a seeded flag but no usable Probe data, When seeding runs, Then the learner is **told clearly** + it's **logged**, and the flow degrades to a fresh Project (Entry B).
- **AC-F6 — Paid but no access** *(E6).* Given payment captured but the credit truly never posts, When the learner reaches session 2, Then they get the "no credits — contact us" message (the backstop for the soft-gated session 1).
- **AC-F7 — Stale double-action** *(E7).* Given a gap already closed, When closed/selected again, Then it's a **no-op** (idempotent); clicking it offers re-open (AC8).
- **AC-F8 — Atomic seeding** *(E8).* Given seeding fails partway (project created but gaps/session not), When it fails, Then the **whole seed rolls back** — no partial/orphaned project.

## 4. Behavioral clauses (granular contract — the plan trace references these numbers)

**Seeding & ownership**
1. A Project created for a learner with a prior Probe carries that Probe's gap map. **(Entry A)**
2. The carried gap map comes from the learner's **own** most-recent Probe — **never another user's**. *(Load-bearing privacy/authz.)*
3. "Most-recent Probe" = the most recent session **owned by the learner that carries a Probe gap map**.
4. **Closed gaps come from session 1's refine, not from seeding.** Seeding inserts **no** gap rows — the carried free-probe gaps are **input-only** (passed to session 1 to speed up intake + inform A2/the refine, then thrown out). The authoritative gap map (open + any closed) is session 1's refine output. If the probe involved a **taste** (free-funnel: the learner closed one gap free), the refine emits that gap **closed** so they see taste progress; a **Probe-button** probe has no taste → nothing pre-closed (all gaps open). Whether a taste happened is derivable from the probe's phase.
5. A Project for a learner with **no** prior Probe is empty → Entry B.
5a. The seeded Project inherits the **topic** of the Probe it carries — read from the probe report's `topic` field (Scott's prompt emits it; see O5). Normally that's the Probe they converted from (= most recent).
5b. **Free-tier constraint:** a free learner (no balance, non-bypass) can **only** run Probe — no intake/teaching/gap-working.

**Intake & gameplan**
6. Every paid-project session 1 **does a fresh intake** and builds a gameplan (both entries).
7. Session 1 has **exactly one** fresh intake; the free tier has none. *(Future: a light intake each paid session.)*

**Probe entry points**
7a. A paid/bypass learner may reach a probe via an optional **"Probe button"** (on-demand diagnosis): standalone probe (skip intake), **free** (clause 16), and it **skips the free taste** (the taste is a free-funnel-only conversion hook). Its gap-map **reuses the same seeding path** ("close these gaps" → seeded project, nothing pre-closed).
7b. *(Future: in later paid sessions, skip the session-1 probe/refine and pick a starting point directly.)*

**Gap selection & closing**
8. Before each teaching session, the learner is shown their **open** gaps and selects one.
9. A gap is marked **closed** by A3 (via a tool call) on demonstrated understanding, **OR** by the learner self-marking it.
10. A learner can **re-open** a closed gap: clicking a closed gap prompts *"reopen this gap?"* → returns it to the open set.
11. Selecting/closing a gap is **idempotent** — double-close is a no-op; no state corruption.

**Gap map scope**
12. The gap set is **frozen after session 1's probe/refine** (v1) — teaching adds no new gaps. *(Dynamic gap-adding if surfaced = future feature.)*
13. A teaching session **may dive deeper** within a gap; depth unbounded, breadth fixed (v1).

**Score**
14. A **teaching** session (2+) shows a **score**.
15. A **probe/refine** session (session 1; any standalone Probe) shows **no score** — it shows the **gap map**.

**Credit / balance** *(current per-session model)*
16. **Standalone probes are free** — the free-tier mandatory Probe and the paid/bypass "Probe button" cost nothing.
17. **Every paid-project session costs 1 credit**, including session 1 (the bundled refine probe). Session 1 decrements at `end_intake`; session 2+ (no intake) at session start.
18. **Soft gate session 1, hard gate session 2+.** A just-paid learner's session 1 proceeds on the **payment signal** even if the credit grant hasn't posted (they just bought enough). From session 2, the gate is **hard**: no credit found → session doesn't start, learner sees *"we don't see any credits — if that's a mistake, contact us at [email]"* (email added later).
19. A session build that fails **before any teaching** does **not** consume a credit; a retry is offered.

**Sufficiency & mastery**
20. **Sufficiency = score ≥ 70** — "knows enough to move on." Open-ended otherwise (no hard completion).
21. **Mastery flag** colors: **gray** not started · **red** low · **yellow** in between · **green** ≥70 sufficient · **blue** ≥90 mastery. Shown on the **session list** (per session) and **project list** (per project).
22. **Project-level score = most-recent session score** *(placeholder — Scott designs the real aggregation; most-recent can mask an earlier weak gap, so don't present it to a prof as "mastery" until Scott's method lands).*

**Free-probe self-help**
23. After a **free** Probe, the report **may** include suggestions for closing the gaps **without** Summit (nullable). Deliberate exception to anti-homework, which still holds for **paid** sessions. Content = Scott's prompt; storage = a nullable field.

## 5. Error & edge handling

| ID | Situation | Required behavior |
|----|-----------|-------------------|
| E1 | **Payment posted late** (just paid, credit not yet granted) | Session 1 starts on the **payment signal** (soft gate, clause 18). No pending-block. The no-credit case surfaces at session 2 (E6). |
| E2 | **Build fails before teaching** | No credit charged (clause 19). Retry. |
| E3 | **Abandon + resume** (probe or teaching) | Resume with no hiccups — session + map state (open/closed) preserved. |
| E4 | **Zero gaps** (rare) | Clear "you have no gaps" message, loud. |
| E5 | **Seeded flag, no usable Probe data** | Tell the learner clearly + log it; degrade to fresh Project (Entry B). |
| E6 | **Paid but no access** (credit truly never posts) | At session 2, hard gate fires → "no credits — contact us" (clause 18). The backstop for the soft-gated session 1. |
| E7 | **Stale double-action** | Idempotent (clause 11); clicking a closed gap offers re-open (clause 10). |
| E8 | **Seeding fails partway** | The whole seed is **atomic** — rolls back; no partial/orphaned project. |

## 6. Out of scope / dependencies

- **Token / pay-per-usage credit migration** — its **own** spec (`token_credit_model_spec.md`), **post-demo**. This feature ships on the **current** per-session credit model; the token swap follows and supersedes clauses 16–19.
- **Dynamic gap-adding during teaching** (clause 12) — future feature.
- **Per-session fresh intake** (clause 7) — future.
- **Skip the session-1 probe/refine** (clause 7b) — future.
- **Real project-score aggregation** (clause 22) — Scott; "most-recent" is the placeholder.
- **Prompt content** for A3-as-probe, the refine variant, and the free-probe self-help suggestions — Scott's lane (we ship placeholders + own the tool calls).
- **Contact-us email** for the no-credit message (clause 18) — added later.

## 7. Open (Scott-gated pedagogy)

**Tool-call vs pedagogy split:** the tool-call mechanics (which tools, when they fire, schemas, the placeholder prompt that *triggers* them) are **ours** and live in the PLAN. Scott owns the pedagogy content. These do **not** block the PLAN.

- **O1.** A3-as-probe behavior + what guarantees "comprehensive coverage" for the v1 frozen set (clause 12).
- **O2.** Score semantics + the **project-score aggregation** that replaces the most-recent placeholder (clause 22).
- **O3.** Whether a **learner-self-marked** closed gap (clause 9) is treated differently from an A3-marked one for memory/scoring.
- **O4.** Free-probe self-help suggestion content (clause 23).
- **O5.** Probe-report prompt fields (ADDITIVE — keep prose `gaps`): a **`topic`** field on the free probe (→ seeded project name, clause 5a), a structured **`gap_list`** on the session-1 refine (→ populates gap_state), and **`suggestions`** (clause 23). Logged to `scott_prompt_audit_queue.md`.

---

**Verification use:** walk AC1–AC13 + AC-F1–AC-F8 (⇄ clauses 1–23 + E1–E8) against the running system, each pass/fail. A failure localizes to this layer (wrong behavior) vs. the PLAN (right behavior, wrong mechanism).
