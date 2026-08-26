# LLC Formation & Founders' Agreement — Term Sheet

**Status:** DRAFT for attorney review. Not legal advice. This captures the founders' intentions so the lawyer can turn them into a proper Operating Agreement + formation filings. Bracketed items need confirmation.

> ## ⚠️ SUPERSEDED — use `05_Operating_Agreement_termsheet_DECIDED.md`
>
> The founders ruled on all open terms on **2026-08-26**, including the three vesting knobs
> this document left blank. The successor carries the decisions; this file is kept for the
> reasoning behind them.
>
> **Two facts here are now wrong:** the split is **45/45/10** (BYU holds 10% under the pending
> assignment), not 50/50; and the **business bank account exists with no revenue collected**,
> so the banking sequence in §5 is resolved rather than pending.

---

## 1. The entity

| Item | Proposed | Notes / open questions |
|---|---|---|
| Entity type | Limited Liability Company (LLC) | Confirm LLC is right vs. corporation. NOTE: founders are **not currently pursuing a company sale/acquisition** — building to operate, not to sell. A future sale to *some* buyer is possible but not a goal (and not BYU). |
| Name | **Christensen Harker LLC** (filed 2026-07-22) | Entity name deliberately ≠ product name. Product brand "Summit" (likely to change — saturated) will run as a DBA under the entity when finalized + trademark-cleared. Prior names: "Momentum" (Chrome Web Store), formerly "upShift" and "learnHarder." |
| State of formation | Utah — **Domestic LLC, filed 2026-07-22** | Both founders BYU-connected; primary operations in Utah. |
| Registered agent | **Taylor's mother, at parents' Utah address** (consented) | Taylor's email is on the agent record so state e-notices reach Taylor directly. Changeable later via a simple state form (~$15–20). |
| Management structure | Member-managed | Two members, both active; both listed as Members on the Certificate of Organization. |
| EIN | **Obtained 2026-07-22** (CP 575 confirmation saved) | Trade-name/DBA field left blank intentionally (product name unsettled). Business bank account still to open. |
| Business bank account | **Relay application in progress** (2026-07-23) | Awaiting Scott's beneficial-owner info (DOB/SSN) + his approval to finish signup; then Stripe points here. |
| Tax election | [Default pass-through vs. S-corp election — ask lawyer/CPA] | |

---

## 2. Ownership & equity

- **Split:** 50% Taylor Christensen / 50% Scott Harker.

### Vesting & departure — the fairness structure

**Goal (founders' own framing):** both founders earn a **real, protected reward for the work already put in — which they do NOT lose** — while a founder who **stops contributing has their reward reduced or bought out.** That is exactly *vesting + a buyback right*. The recommended structure is below; the three **KNOBS** are the subjective calls for Taylor + Scott to decide — everything else follows the common startup default.

**Recommended (common defaults — adopt unless a knob says otherwise):**
- Both members' 50% interests **vest over time**, with the **vesting start date backdated to the actual start of work (~April 2026)** — so months already worked *bank* toward each founder's equity (NOT the LLC filing date).
- A portion **vests immediately** to recognize founding work already done → **KNOB 2**.
- The remainder **vests monthly** over the total vesting period → **KNOB 1**.
- **On departure:** the founder **keeps what has vested** (earned — not lost); **unvested interest is forfeited** back to the company (the "reduced reward"); and the company holds a **buyback right on the vested portion** → **KNOB 3**.
- **Good-leaver / bad-leaver:** more generous terms for an amicable / life-reasons exit; less for a founder who leaves a healthy company or leaves to compete. (Adopt as default.)

**🔧 KNOB 1 — Vesting length (how long until fully vested).**
`[ ] 2 years   [ ] 3 years   [ ] 4 years`
*Rec: 3 years — bootstrapped, not raising. (Startup default is 4-yr.)*

**🔧 KNOB 2 — Immediate-vest slice (% that vests at once, to honor work already done).**
`[ ] 0%   [ ] ~15%   [ ] ~25%   [ ] ____%`
*Rec: ~15%. Higher = weight past work more; lower = weight future work more. This is the knob that most directly answers "rewards we don't lose."*

**🔧 KNOB 3 — The leaver's *vested* equity on exit.**
`[ ] Company buys it out for cash at a fair-value formula (clean break)`
`[ ] Leaver keeps it as a passive minority stake (ongoing upside)`
`[ ] Partial`
*Rec: buyback right exercisable at the company's option — cleanest, and the leaver is still paid for what they earned.*

**Cliff [confirm]:** a 1-year cliff (nothing vests before 12 months) is standard. With the backdated start, both founders are already partway to / past it — decide whether to keep a cliff given work is already underway.

**Question for lawyer:** how is vesting mechanically implemented for an LLC membership interest (vs. a corporation's restricted stock)? Repurchase right on unvested units? 83(b)-equivalent / tax considerations for the backdated start + immediate-vest slice?

- **Deadlock:** two 50/50 members — need a tie-breaking mechanism. [Options to discuss: designated decision domains, mediation clause, buy-sell/shotgun provision.]

---

## 3. IP assignment (load-bearing)

- **All product IP assigned to the LLC** upon formation, including:
  - Source code (Summit + Momentum).
  - **Prompt content and the pedagogy scoring rubric** — this is the core defensible IP (education-science-based scoring), largely authored by Scott + Taylor.
  - Brand names, logos, domains, the Chrome Web Store listing for Momentum.
- **AI-assisted authorship note for the lawyer:** a large portion of the code is written with AI assistance (Claude Code). Under current U.S. law (Thaler v. Perlmutter), purely AI-generated code may not be copyrightable; human-directed creative work is. The founders have deliberately "driven" the IP-defining parts (prompts, rubric, architecture). **Question:** does this affect the entity's ability to own/enforce the IP, and how should the assignment agreement be worded to capture what IS ownable?
- **Pre-formation IP:** work done before the LLC exists should be assigned in via the founders' agreement so nothing is left personally owned.

---

## 4. Roles, contributions, and money

- **Roles:** [Taylor — technical/product build; Scott — pedagogy/education science. Confirm titles.]
- **Capital contributions to date:** primarily sweat equity. **Documented cash so far: ~$147.33 in Anthropic API credits (Apr 1 – Jul 18, 2026), split 50/50 (~$73.67 each).** [Add any hosting / domain / Chrome-dev-fee costs each founder paid.] Decide: reimburse from the business account once funded, or treat as capital contributions? And whether *unequal* future spending shifts equity or is simply reimbursed.
- **Ongoing expenses:** Anthropic API, Supabase, Render hosting, Chrome Web Store developer fee, Stripe fees. Decide how these are paid and tracked once a business account exists.
- **Founder compensation:** none currently. [Decide policy — no salary until revenue threshold, etc.]

---

## 5. Payments & banking — clean slate (was 🔴, now on track)

**Current state (2026-07-23):** LLC formed ✅, EIN obtained ✅, **Relay business bank account application in progress** ✅. **Payments are NOT yet set up — Stripe is not live and Scott has received no payments.** So there is *no commingling to clean up* — the business can be set up correctly from the start. (An earlier plan had considered routing Stripe → Scott's personal account; that never happened, which is the good outcome.)

**Correct sequence (mostly done):**
1. ~~Form LLC.~~ ✅
2. ~~Obtain EIN.~~ ✅
3. Open business bank account (Relay) — **in progress**, awaiting Scott's beneficial-owner info.
4. Open Stripe under the LLC + EIN, pointing to the business account.
5. Only then scale up paid signups.

**Note for lawyer:** because nothing has been collected yet, the veil-piercing / personal-income risk from the earlier "Stripe → personal account" idea is moot as long as the first dollar lands in the business account. Confirm nothing else needs truing-up.

---

## 6. Standard operating-agreement provisions to include (for lawyer to draft)

- Transfer restrictions (right of first refusal on membership interests).
- Buy-sell / departure provisions (voluntary exit, involuntary, death/disability).
- Confidentiality + non-solicit (scope TBD).
- Indemnification of members.
- Dissolution / wind-down mechanics.
- Amendment process.
- Dispute resolution / governing law (Utah).

---

## 7. Open decisions for the founders (before or at the meeting)

1. ~~Final entity name.~~ ✅ RESOLVED — Christensen Harker LLC (filed 2026-07-22).
2. Vesting & departure — the **three knobs** in §2: (1) vest length, (2) immediate-vest slice, (3) leaver's vested equity = buyout vs. keep vs. partial. Plus confirm the 1-year cliff.
3. Whether to pause payments until banking is fixed.
4. Tax election (with CPA input).
5. Deadlock mechanism preference.
6. Whether Momentum (Chrome Web Store) and Summit live under the same entity (proposed: yes, one entity).
