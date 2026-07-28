# Summit — IP Provenance Memo

*Internal / for legal review — not for external distribution*
*Prepared 2026-07-21 · Founders: Taylor Christensen, Scott Harker*

**Product:** Summit — An AI study system designed to build durable understanding

**Current status:** pre-revenue / early validation; enrolled in Rollins Launchpad; planning a fall pilot; entity not yet formed.

## How it was funded & built
- Both founders were paid as **BYU Research Assistants** (RA salary matched TA rate) via a **donor-backed experiential-learning fund**, arranged through Prof. Reynolds and the department.
- **No IP-assignment agreement was signed.** The only stated expectation tied to the fund was a **thank-you note to the donor** (see fund email, [date]). The fund was framed as "a student experience above and beyond normal classes."
- Prof. Reynolds verbally indicated **BYU would likely take a ~5% license, negotiable down.** Non-binding; nothing in writing.

## Resources used
- **Fund-paid:** Scott's Claude Code subscription.
- **Independently paid (not BYU):** Taylor's Claude Code (paid by a third party); all Summit API/token running costs (paid by the founders); Render + Supabase accounts; both founders' personal computers.

## Origination & development
- The founders **originated the idea** and pursued the Rollins **Launchpad** program independently.
- **Prof. Reynolds** served as **mentor and supervisor / sounding board** — he did **not build the product** or develop the pedagogy.

## Separate / legacy — not part of Summit
- **Momentum** — an earlier project that uses a **BYU-fund-paid API key.** **Not part of the current Summit product.** Flagged for separate handling; possible future use TBD. To be kept fully separate from Summit's IP and disclosure.

## Founders' goal
Retain ownership of Summit's IP, with BYU receiving a small negotiated stake/royalty (~5% or less), confirmed in writing — structured so the founders own the IP rather than BYU owning and licensing it back.

## Forward-looking intent (transition plan)
- The founders intend to build Summit into a real business and would like to continue RA support via the experiential-learning fund as bridge runway during the transition — ideally until the company's income to the founders matches or exceeds their RA pay.
- Any Summit development that continues under RA funding should be assigned/licensed to the company under the same terms as the IP to date, with a defined handoff point after which new IP is created as company founders (not RAs).
- Early validation revenue (a small number of paying users) may occur during the RA-supported phase as part of testing willingness-to-pay. The founders will disclose such revenue transparently and seek clarity on the threshold at which it affects RA eligibility.

## BYU TTO invention disclosure — provenance findings (2026-07-27)

Note: "Michael" in the early upShift/Momentum design docs = **Prof. Reynolds** (same person).

**Agreed TTO terms (verbal, NOT yet signed):** BYU receives a minority equity stake — **10%, dilutable to 2%, no royalty** — in exchange for the founders retaining ownership. Supersedes the earlier verbal "~5% license" note above.

**🔴 Blocker — the bundled Invention ASSIGNMENT page contradicts the deal.** As written it assigns the founders' *entire* right, title, and interest in the invention(s) **to BYU** (Assignor = founders, Assignee = BYU). That is the "BYU owns it" structure the founders' goal explicitly rejects. **Do not sign** until the attorney confirms the paperwork reflects "founders own it, BYU gets 10% equity," not full assignment. The disclosure (descriptive) portion is fine to submit; the assignment (signature) is not. Confirm in writing with TTO which direction ownership flows and see any give-back/equity instrument alongside it before signing either.

**Inventorship / conception (Reynolds question):**
- Conceivers of the inventions being disclosed = **Taylor + Scott** (Scott for Summit's pedagogy). **Reynolds is NOT an inventor** of any disclosed invention — mentoring/feedback/supervision ≠ conception; the scraper was his skilled-hands implementation (and not novel), not his conception.
- The only items with any Reynolds link — the priority/"worth" formula and the fire/ice UX signal — are being **omitted** from the disclosure. Honest basis: not shipped (the live scheduler uses *slack*, not the worth formula), and likely too obvious to be a standalone protectable invention. Omission is clean because the founders are genuinely not using/claiming them, not hiding a contribution.
- **Written-record finding:** the worth-formula progression — incl. the category-weight and credit-hours extensions Taylor was unsure about — is authored in **Taylor's own** doc (`upShift/v1_dev/archive/design_ideas/ideas/taylor_ideas/options.md:179-184`), where the base is literally labeled *"Time Pressure × Points (Taylor's Original Idea)."* Reynolds's overview doc (`michael_idea.md:12`) merely restates the concept as a build item and (line 17, 23) defers to Taylor's prior work / ownership. **No written evidence Reynolds altered or originated the formula.** Files can't capture verbal back-and-forth, so a Reynolds waiver remains the belt-and-suspenders fix *if* the founders ever ship that specific formula — otherwise a non-issue.
- **mvp_idea.md thread — CLOSED.** `upShift/v1_dev/archive/design_ideas/mvp_idea.md` is authored in Reynolds's directive voice and contains a specific pack-and-rebalance scheduling algorithm (divide weekly hours by 6, pack days, rebalance ±hours, 20% tolerance — line 10). Resolved clean on two independent grounds: (1) *objective* — that algorithm was ABANDONED; the shipped/disclosed scheduler uses a different algorithm (SLACK = workdays − blocks), so mvp_idea.md does not touch the disclosed invention; (2) *Taylor's recollection* — the mvp_idea.md algorithm content was Taylor's idea that Reynolds merely summarized (Reynolds = scribe, not conceiver). Either ground alone clears it. **Reynolds is not an inventor of any disclosed invention → no open ownership fact behind the TTO signature.**
- **Scheduler design-trail nuance (accuracy correction).** Three distinct scheduling designs exist: (A) Reynolds's abandoned pack-and-rebalance (`mvp_idea.md`); (C) Taylor's *documented* "study-first + priority-fill + shave" design, extensively attributed to Taylor ("Taylor's Original Idea," "from Taylor's decision," "Answered (Taylor)") across `brainstorm.md:260-300`, `decisions_taylor.md:60-78`, `options.md`, `pivot.md:20-24`; and (B) the **shipped** SLACK / forward-fill / asymmetric-placement algorithm in `scheduler.js:45-60,147-167,209-272`, which has **NO design-doc trail — it lives only in the code comments** (repo-wide grep for "slack"/"forward-fill" hits code only). Both B and C are Taylor's; NEITHER carries any Reynolds fingerprint (Reynolds's only scheduling idea is the abandoned A). Authorship evidence for the shipped slack algo = the code itself (Taylor's codebase/commits) + Taylor's broad documented scheduling-reasoning trail; no competing claimant. *Optional hardening:* a short Taylor-written retrospective note on why priority-fill → slack would close the one doc gap for airtight investor diligence. (Corrects an earlier misstatement that the slack algo derived from `options.md` — options.md documents design C, not the shipped slack algo.)

**Funding disclosure (the field that DOES require the fund + key):** both founders paid as BYU RAs via the donor-backed experiential-learning fund; Momentum's development used a fund-paid API key; Scott's Claude Code was fund-paid. No federal funding (→ no Bayh-Dole). No sponsored-research/consulting agreement (educational fund, no research contract/IP rights) — confirm with TTO/attorney. Third-party LLM APIs (Anthropic, Gemini) used under standard commercial terms (normal purchasing agreements).

**Open items for the attorney meeting:** (1) rewrite/verify the assignment to match the equity deal before any signature; (2) confirm the equity deal's scope + release covers Momentum incl. any Reynolds/faculty contribution; (3) dilution mechanics (floor at 2%?) and equity instrument/tax; (4) get the agreed terms signed; (5) **founders' IP assignment into Christensen Harker LLC** — Taylor + Scott assign all Summit/Momentum IP to the entity (the artifact that makes ownership provable to investors); (6) **advise whether Reynolds should sign a routine contributor IP-assignment**, and if so send it as boilerplate bundled with the founders' assignment / TTO paperwork (framed as standard "everyone who touched the early code signs," NOT a Reynolds-specific waiver — his verbal "make it your own thing" already settles the substance; this just memorializes it at the natural paperwork moment while the relationship is warm and the lawyer is already engaged, rather than later under investor-diligence pressure).
