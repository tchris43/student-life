# Build Sprint — July 2026

**Goal (honestly scoped):** by the time the customer-discovery sprint closes (**Wed Jul 29**), have Summit's **UX solid on your half, ship-blocking bugs + cold-read debt current, surfaces isolated & concierge-ready, and Fluency's Taylor-lane done** — with Scott finishing the two things only he can (A5 prompt, natural-intake A1). Then a **Week-3 tail (Jul 30–Aug 5)** finishes Fluency to a flippable ship, builds the **first front door for the market discovery picks**, and closes the deeper Scott-gated UX. Anchor is the **UX intuitiveness pass**.

**Golden rule (the build version of the Mom Test):** *comprehension before completion, and don't build ahead of demand.* A feature isn't "done" because it works — it's done when it's cold-read, mobile-checked, and you can defend it in 5 minutes. Per-market builds stay on paper until discovery names the winner.

---

## ⚠️ Capacity note — read before you over-commit

**This runs SECONDARY to the discovery sprint. Two full 2-week sprints do not fit inside your burnout rules.** **(2026-07-20: a THIRD track — fall-pilot readiness — now runs too. It's mostly Tier-5 admin batched into warm-up/wrap + two build items parked in Week 3, so it adds no build hours to Weeks 1–2. Full gated sequence in the Pilot Readiness Track below.)** **(2026-07-21: Scott also returned ~10–13 hr of high-priority Taylor-side work — see § Scott → Taylor Returned Work. It does NOT all fit; bugs + quick deploys land this week, #163 in Week 3, the two big builds deferred past Aug 5.)** Discovery runs interviews nearly every weekday Jul 20–29; on those days your real build capacity is the **~1-hr tech-debt slot + partial follow-up**, not a full build day. So Weeks 1–2 here are deliberately **light and mechanical** (UX polish, QA, debt, catalog) with exactly **one Drive-tier block** parked on a discovery-light day (Fluency Spec D, Fri Jul 24).

**Your real Drive capacity opens in Week 3**, once discovery's interview load drops to the lighter concierge loop. That's where Fluency-finish, the market front door, and the intake redesign live — not before. Burnout rules bind throughout: Sunday off, ≤25 hr deep work/week, Drive capped 3 hr/day, one full off-day.

**Day capacity tags:** 🟢 discovery-light → build room · 💤 discovery-heavy → keep build light/mechanical.

**Every build task passes 3 gates before it starts:** (1) **market-agnostic or gated?** — one-market-only work discovery hasn't picked yet is a paper task, not a build task; (2) **classified?** — Drive/Watch/Review announced + confirmed; (3) **comprehension-locked?** — a plan to cold-read at the batch boundary + mobile-QA any UI, or fix the seam first.

---

## 🎓 PILOT READINESS TRACK (fall pilot — parallel to discovery + build) *(added 2026-07-20)*

The prof video + Rollins grant opened a real path to a **fall pilot**: free diagnostic Probe + paid conversion + a **free-full-version cohort for data**, **Reynolds committed (confirmed 2026-07-20), scaling to more classes with prof interest.** This is a THIRD concurrent workstream, but most of it is **beachhead-agnostic foundation** (LLC, liability, business model, tech-transfer, product-works, data-collection) you need for ANY winning market — so it isn't tunneling on education. Only the video + Rollins + class-deploy are education-specific.

**Take it one step at a time — the sequence is gated. Two launch slices:**
- **FREE-probe slice** (Reynolds, engagement data) — needs Steps 1–3 + 6 + 7a. Ships WITHOUT LLC / Stripe-LIVE / FERPA. *This is the realistic near-term pilot.*
- **PAID + grade-correlation slice** (paid conversion + free-full cohort with exam-grade correlation) — needs ALL steps, incl. the legal gate (5) + the FERPA build (7b). Later block.

### The ordered steps (do the next one; don't jump ahead of a gate)

1. **Rollins — funding.** ✅ **CONVERSATION DONE (2026-07-20).** *(open: did they commit the funds, and is the grant paid to a person or an entity? — feeds Step 5.)*
2. **Video edit + send.** ✅ **EDIT DONE (2026-07-20); sending remains.** "A few free pilots of the diagnostic" — "free" attaches to the **probe only**, not the whole platform. Send to *other* profs (Reynolds already in). The # who bite decides how far past Reynolds the pilot scales.
3. **Tech-transfer / IP clarity — MOVED UP (possible existential gate).** *(Tier 5, early)* BYU tech transfer (Dave Brown): does BYU own the IP (student + faculty founders)? Resolve BEFORE the LLC and before taking money — it shapes both.
4. **Business model nail-down.** *(Strategy block)* Free probe → paid conversion (price + shape) + the free-full data cohort. Feeds what the lawyer reviews (5) + the pilot design.
5. **LLC + lawyer/liability review — GATES ALL MONEY.** *(Tier 5)* Form the LLC (simplest path, payments to Scott's bank per the 2026-05-26 decision) + lawyer reviews liability of involving money (paid conversion + grant). Gates: grant-into-entity, Stripe LIVE, any student payment. Depends on 3 (IP) + 4 (model).
6. **Product readiness.** *(Build — Week 3)* Paywall solid + Probe-v2 pre-pilot items working: faculty-role auth, enrollment gate, disclosure→acknowledgment, real privacy/trust copy, paid-conversion funnel. Gates pilot start. Overlaps the existing Week-3 front-door work — not fully additive.
7. **Data-collection setup.** *(Build — Week 3+)* Two layers:
   - **7a — engagement (no FERPA).** Probe-completion + engagement instrumentation. Ships for the free-probe slice with no consent/isolation build.
   - **7b — grade correlation (FERPA-gated).** For the free-full cohort. REQUIRES the consent + per-course isolation (RLS) model — the **2026-07-03 locked gate**; multi-day build + real FERPA liability. Its own later block; only build it when running the free-full-with-grades arm.
8. **Launch.** Reynolds at least; add classes with interest. Free-probe slice gated on 1–3 + 6 + 7a; paid/grade slice gated on all.

**Capacity honesty:** Steps 1, 3, 5 are Tier-5 admin — batch in warm-up/wrap, **do not eat weekday interview hours.** Step 4 is a strategy block. Steps 6–7 are the only real build hours, and **Week 3 is already loaded** (Fluency finish + front door + intake), so realistically the near-term target is the **free-probe slice (6 + 7a)**; the FERPA build (7b) + paid-conversion hardening is a separate block past Aug 5. Burnout rules bind across all three tracks — three concurrent tracks is the max; something gives before you add a fourth.

---

## 🔧 SCOTT → TAYLOR RETURNED WORK (Scott finished his part — high priority) *(added 2026-07-21)*

Pulled from shared-todos 2026-07-21. Scott completed his side; these need Taylor build/deploy/review time. **~10–13 hr total — does NOT all fit before Aug 5 alongside discovery + pilot,** so sequenced by priority: bugs + quick deploys this week, ONE Drive build (#163, Taylor's pick) in Week 3, the rest to the post-Aug-5 tail.

| # | Item | Tier / est | Placed |
|---|---|---|---|
| **#142** | Session-transition race — A3 fires before A2 handoff, leaks internal state to learner | Watch, ~1–2 hr | Wk2 bug days (also **pilot Step 6** — learner-facing) |
| ~~**#126**~~ | ~~Close/Synthesis — closing message never renders, jumps to scoring~~ | ✅ DONE 2026-07-21 (`f56caff`) | H3 persistence follow-up deferred separately |
| **#159** | Publish the #155 drill-rep fix live (fixed locally, not deployed) | Review, ~30 min | Day 3 (Tue Jul 21) |
| **#161** | Review Summit contract-terms reference term-by-term vs live backend | Review, ~1–1.5 hr | Day 8 (Tue Jul 28) |
| **#163** | A4 emits a separate durable "learner style" field (#91/#148) | Drive/Watch, ~2–3 hr | **Week 3 (Taylor's pick)** |
| ~~**#162**~~ | ~~Form-based intake, option B (#129 signed off)~~ | ✅ DONE 2026-07-22 (`9de57b6`+`0a4799d`+`c447529`) | Built+committed, 8/8 unit tests green, flag-on locally. Ship-gate (cold-read / mobile-QA / live-smoke) NOT run — ships latent behind `CURRICULUM_DESIGNER_ENABLED` (dark, flip-todo #92); run the gate before the flag flips. |
| #158 | Split source-decomposition out of Architect `propose_curriculum` | Watch, ~2 hr | Deferred → post-Aug-5 tail |
| #105/#121 | Fluency v2 wiring rework | — | Folds into Day-10 Fluency finish |

**Capacity truth:** adding #163 makes Week 3 oversubscribed (Fluency finish + front door + #163 + pilot 6/7a). Something slips — most likely the **natural-intake redesign (Day 12) → post-Aug-5.** That's the honest trade for prioritizing Scott's returned work.

---

## 📅 THE DAILY PLAN (glance here each morning)

> **➕ Pilot lines** = fall-pilot build items (Steps 6–7) folded into Week 3 where your Drive hours are. The admin steps (1–5) live in the **discovery doc's** daily plan (Tier-5, warm-up/wrap). Full gated sequence: § Pilot Readiness Track above.
> **🔧 Scott lines** = Scott-returned work (§ Scott → Taylor Returned Work above); high priority.

### Week 1 — Unblock Scott + UX (your half) + stabilize what's built

**Day 1 — Sat Jul 18 (today) 🟢 · Fire Scott's blockers + reconcile + walk the flow** — *Tier 3/5, ~2 hr*
- [x] **🚀 SCOTT-HANDOFF BLOCK — SENT 2026-07-18 as shared-todo #157** (a priority-signal pointing at already-open todos, not new work — fired today, not deferred). Ranked:
  - **Fluency ship (TOP):** #141 — canonical word-bank prompt work (Architect emits canonical branch + leaves; `agent5.md` *create→attach rework*; drill canonical-vs-production behavior + cue step) + #155 — drill rep re-logging (integrity; Scott flagged DO-FIRST). These gate flipping `FLUENCY_ENCODING_ENABLED`. *(Correction to earlier note: `agent5.md` is NOT a stub — it shipped and ran in prod per #105; the outstanding piece is the canonical rework, not writing it from scratch.)*
  - **Natural-intake UX (NEXT):** #149 (A1 running a full teach inside intake), #147 (reframe the Mastery question), #151 (A1→A2 handoff leak still visible), #156 (focused-in-project session amnesia).
- [ ] Open the punch-list table (bottom) + **reconcile the real open-items list** from the gameplan's FINISHED-flag "Remaining" lines (some flags are 50 days old — verify before trusting).
- [ ] **Walk the whole student flow as a brand-new user** — intro → consent → dashboard → intake → a real session → score → post-score. Desktop **and** mobile. Log every "huh?" verbatim; rank biggest-confusion-per-fix-effort first.

**Sun Jul 19 · OFF.**

**Day 2 — Mon Jul 20 💤 · UX quick wins (mechanical)** — *Tier 4, ~1 hr (tech-debt slot)*
- [ ] Ship the cheapest confusion-killers from Day 1 — labels, empty states, transition microcopy, "what happens next." Review-tier; 5-min cold-read tax per batch.
- [ ] Draft real onboarding-walkthrough copy (Driver.js shells exist, commit `054a078`; copy is placeholder) → queue for Scott's pedagogy confirm. Draft only — don't ossify placeholder.

**Day 3 — Tue Jul 21 💤 · Land the built-but-uncommitted UX** — *Tier 3, ~1–1.5 hr*
- [ ] **Score-card redesign + post-score A3 continuation** are BUILT + gate-green but uncommitted (flag `score-card-redesign-a3-continue`). Cold-read the diff (Watch-tier — server `closed→A3` routing), mobile-QA the card, live-smoke (score a project session → A3 follow-up → "Start next session"), commit + push.
- [ ] **🔧 Scott:** #159 — publish the #155 drill-rep fix **live** (fixed locally, not deployed; ~30 min, Fluency integrity).

**Day 4 — Wed Jul 22 💤 · Paused-rehaul remnants** — *Tier 3 (Review), ~1 hr*  *[phone-remote OK]*
- [ ] Finish the paused UX rehaul (flag `student-ux-rehaul-paused`): `professor.html` restyle + the spinner replacing `onboarding/account-success.html`. Commit + push + smoke. Plumbing.

**Day 5 — Thu Jul 23 💤 · Mobile QA sweep** — *Tier 4, ~1–1.5 hr*  *[phone-remote OK]*
- [ ] Required mobile failure-mode pass (CLAUDE.md): critical paths on narrow viewport + keyboard-up overlap — intro/consent, chat, summary, score, admin. (Origin: 2026-04-28 consent-box-covered-input bug.) Fix cheap breakages inline, queue the rest.

**Day 6 — Fri Jul 24 🟢 · Fluency Spec D (the one Drive block of Weeks 1–2)** — *Tier 1, ~2–3 hr*
- [ ] Placed on a discovery-light day **on purpose** — keeps Drive-tier work off the Jul 27–28 collision with discovery's deep-dive interviews.
- [ ] **Spec D — entitlement/billing.** `isFluencyEntitled` is a flag-only stub, so flipping the flag today enables Fluency for **all** users. Design the real gate (prepaid-balance model per the 2026-06-24 decision — Fluency free once a paid session unlocks it).
- [ ] **Leaf origination** decision (consolidate-only today). Spec→plan pass per CLAUDE.md.

**Sat Jul 25 🟢 · Buffer** — overflow, or start the bug/debt burn-down if energy. Otherwise rest.
**Sun Jul 26 · OFF.**

### Week 2 — Light burn-down around discovery's close (protect the beachhead pick)

**Day 7 — Mon Jul 27 💤 · Bug + cold-read debt (mechanical only)** — *Tier 4, ~1 hr*  *[phone-remote OK]*
- [ ] ⭐ **Discovery scores + picks the beachhead today — protect your fresh morning hours for it.** Keep build strictly low-load.
- [ ] Work `cold_read_debt.md` + `test_debt.md` (anything queued >7 days = drift risk); clear queued cold-reads from FINISHED flags (bug #91 style-carry, end_intake server half).
- [ ] **🔧 Scott (PM — protect the AM pick):** #142 + #126 learner-facing bugs — take the bug slot ahead of generic debt (both are also **pilot Step-6** product-readiness). ~2–3 hr; if it doesn't fit today, spill to Day 8 / Sat Jul 25.

**Day 8 — Tue Jul 28 💤 · Finish debt + QA tail** — *Tier 4, ~1 hr*  *[phone-remote OK]*
- [ ] Finish the mobile-QA punch-list items queued Day 5; run any live smokes now unblocked by flipped flags.
- [ ] **🔧 Scott:** #161 — review the Summit contract-terms reference term-by-term vs the live backend (~1–1.5 hr, Review-tier).

**Day 9 — Wed Jul 29 💤 · Inventory catalog + concierge-readiness** — *Tier 5, ~1–1.5 hr*
- [ ] Discovery lands the design partner + names the market today — **annotate the catalog with the actual winner**, not a guess.
- [ ] **Catalog Summit's separable surfaces** + which track each serves + whether it's already independently reachable: Probe gap-map, teaching arc, Fluency drilling, class gap-map, curriculum builder, encoding trace. (Much is already isolated — Probe/Demo/Why-Summit/flag set — so this is mostly mapping + spotting the 1–2 cheap deep-links needed for concierge.)
- [ ] **Do NOT build the front door yet** (that's Day 11) or the inventory *system* (router/subdomain/flag-UI = build-ahead-of-demand). Paper + at most a deep-link.

> **🏁 MILESTONE — Jul 29, discovery closes. What's true if the sprint held:** UX solid on your half · score-card/A3 + rehaul-remnants shipped · ship-blocking bugs + debt trackers current · surfaces catalogued & concierge-ready · Fluency Spec D + QA done (Taylor-lane) · Scott finishing A5 + intake · **market named, front door teed up.** *Not* done yet: Fluency flippable ship (waits on Scott), natural-intake (waits on Scott's A1), the market front door.

### Week 3 — Tail: discovery frees your hours → finish the Drive work

**Day 10 — Thu Jul 30 🟢 · Fluency finish + verify** — *Tier 3/4, ~2 hr*
- [ ] Assumes Scott's #141 canonical rework (Architect emission + agent5.md create→attach + drill behavior) + #155 rep-integrity fix landed (chase via #157 Day 1-onward). Mobile-QA the 3 fluency pages; move the drill prompt `notes/prompts/fluency/` → `prompts/`; cold-read the queued diffs (cross-project GO button, #124 trace + word-bank); **live-verify with the flag ON** in prod (a real Isaiah-scope drill feeds the stored trace back, not cold). If Spec D + Scott done → flip `FLUENCY_ENCODING_ENABLED`.

**Day 11 — Fri Jul 31 🟢 · First front door for the winning market** — *Tier 2, ~2–3 hr*
- [ ] One **reskinned front door** in the winner's words → deep-links to the one relevant surface. **Copy + routing, not backend** (query-param landing is fine for a pilot; subdomain optional). This is the concierge entry point, not productization — real flag-bundle/billing productization waits until the pilot proves it (discovery Week 3+ step 4).
- [ ] **➕ Pilot (Step 6):** if the fall pilot is the committed use, this front door + the Probe-v2 pre-pilot items (faculty-role auth, enrollment gate, disclosure→acknowledgment, privacy copy) are the same work — fold in where scope allows.

**Sat Aug 1 🟢 · Buffer.** **Sun Aug 2 · OFF.**
- [ ] **➕ Pilot (Steps 6 + 7a):** if energy — pilot product-readiness + engagement instrumentation for the free-probe slice. FERPA build (7b) + paid-conversion hardening is a separate later block (see Pilot Readiness Track).

**Day 12 — Mon Aug 3 🟢 · Natural-intake redesign (Scott-gated UX, now unblocked)** — *Tier 1, ~2–3 hr*
- [ ] The deeper UX item: intake reads like a form, not a conversation. With Scott's A1 landed, do your half — the flow/transition framing around intake (session open → intake → hand to teaching). Outline-then-fill; pair with Scott, don't rewrite A1 solo.
- [ ] **🔧 Scott (your Week-3 pick):** #163 — A4 emits a separate durable "learner style" field (#91/#148 ruling). Drive/Watch, ~2–3 hr. **⚠ competes with the intake redesign above — Week 3 can't hold both, so intake likely slips to post-Aug-5.**

**Day 13 — Tue Aug 4 🟢 · Concierge dry-run with the design partner** — *Tier 2/3, ~2 hr*
- [ ] Run the design partner through the isolated surface WoZ-style (discovery Week 3+ steps 2–3: manually deliver their outcome, watch them use it unhelped). Every stumble = a spec line. Fix the cheap ones; log the rest.
- [ ] **➕ Pilot:** if Reynolds is the design partner, this WoZ dry-run doubles as the pilot's concierge rehearsal.

**Day 14 — Wed Aug 5 🟢 · Wrap + reconcile** — *Tier 5, ~1 hr*
- [ ] Punch list empty or logged with dates. Reconcile gameplan flags (ACTIVE → FINISHED + hash), `prompt_changelog` entries, flip any ready flags, confirm Fluency ship state.
- [ ] **➕ Pilot:** reconcile pilot-track status; confirm free-probe-slice readiness; schedule the 7b/paid block if the grade-correlation arm is a go.
- [ ] **Thu Aug 6 / Fri Aug 7 · Buffer.** **Sun · OFF.**

---

## 🔁 Build-day rhythm (repeat every build slot)

**Before (2 min):** open the punch list; pick the highest-confusion-per-effort item that fits the slot + capacity tag you actually have today. Confirm it passes the 3 gates.
**Classify (30 sec):** announce Drive / Watch / Review + why. Load-bearing correctness boundary → do the 2–5 min testability-seam pass first.
**Collision check (task spans multiple files/turns):** read the gameplan's top flags; plant a `🚧 ACTIVE` flag with your file list; remove it when done.
**During:** batches. Drive = you outline, Claude fills syntax. Watch = Claude writes, you ask in-flight. Review = Claude writes, you cold-read after.
**At each batch boundary:** cold-read the diff (now for load-bearing/Watch; queued+logged for plumbing) + mobile-QA any UI + a regression test for any load-bearing boundary surfaced.
**After (3 min):** log what shipped to the punch list + `prompt_changelog`/DEBUGGING.md; stamp `// ✅ COLD-READ VERIFIED <date>`.

---

## Track priority

| Priority | Track | Window | Key open items |
|---|---|---|---|
| **1** | **UX intuitiveness (your half)** | Wk 1 | Land score-card + A3 · rehaul remnants · quick wins · mobile QA · onboarding copy draft |
| **1** | **Unblock Scott** | Day 1 | #141 (canonical rework), #155 (rep integrity), #149/#147/#151/#156 (intake) — *sent as #157* |
| **1** | **Fall pilot readiness** | Now→Wk3+ | Rollins · video · tech-transfer/IP · LLC+lawyer · product pre-pilot items · data (engagement now, FERPA-gated grades later) — gated sequence in the **Pilot Readiness Track** above |
| **2** | **Fluency — Taylor-lane** | Wk 1 (Spec D) → Wk 3 (finish/flip) | Spec D · leaf origination · QA · move prompt · flip flag once Scott done |
| **3** | **Bug + cold-read debt (ship-blocking)** | Wk 2 | `cold_read_debt.md` · `test_debt.md` · bug #91 · end_intake · blocked smokes |
| **3** | **Isolate for concierge** | Day 9 | Catalog surfaces + 1–2 cheap deep-links (paper — no system build) |
| Wk-3 | **Winning-market front door** | Day 11 | One reskinned copy+routing entry → relevant surface (gated on Jul 29 pick) |
| Wk-3 | **Natural-intake redesign** | Day 12 | Flow framing around A1 (gated on Scott's A1) |
| Parked | New feature ideas | — | Six-question filter → gameplan Tier 3, don't build |

### 🅿️ Parking lot (log, don't chase)

Mid-sprint "we should also build X" goes here + gets the six-question feature-creep filter — never chased mid-slot.

- _(empty — fill during the sprint)_

**Feature-creep filter (gstack `/office-hours`):** (1) Demand reality — concrete behavior proving someone wants it? (2) Status quo — today's workaround? (3) Desperate specificity — name the actual prof/user. (4) Narrowest wedge — smallest yes *this week*? (5) Observation & surprise — watched someone use it unhelped? (6) Future-fit — more or less essential to the BYU sale? Vague → Tier 3 deferred.

---

## Ship gate (per-item "done" — pre-committed, don't move it after)

Shippable only when ALL hold: ✅ **deploy gate green** (never waive it) · ✅ **cold-read done** for any Watch/load-bearing diff ("I can debug this later") · ✅ **mobile-QA'd** for any UI · ✅ **defend check** for load-bearing IP ("hostile prof, 5 min, no notes"). ❌ **Not shippable** if it only helps an unpicked market, or the copy/prompt is still placeholder pending Scott.

**"Bugs ironed" = ship-blocking bugs fixed + `cold_read_debt.md`/`test_debt.md` current.** "Zero bugs" is not a state that exists — don't chase it.

**Sprint success (by Aug 5) =** UX solid your half · Fluency flippable (Spec D + QA + Scott's A5 landed) · debt trackers current · surfaces concierge-ready · one winning-market front door live · natural-intake redesigned · gameplan flags reconciled · zero features built ahead of demand.

---

## Punch list (fill as you go)

**"Tier / driver"** keeps the Drive/Watch/Review classification visible so comprehension debt doesn't accumulate silently. **"Verified"** = cold-read + mobile-QA + (where load-bearing) a regression test.

| Date | Track | Item | Tier / driver | Blocked on | Status | Verified? |
|---|---|---|---|---|---|---|
| | | | | | | |
