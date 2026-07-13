# Building Effective UI with AI — Source Material

**Purpose:** A teaching reference for producing UI that (1) *converts* the person you're marketing to, (2) *retains* the person who uses it, and (3) *looks* like a serious product — using AI tools (Claude Code, v0, Cursor) to do most of the typing while you own the decisions.

**How to read this:** Part 1–3 are the design principles (the *what good looks like*). Part 4 is the AI workflow (*how to make the machine produce it*). Part 5 is checklists you run before shipping. Part 6 is where to go deeper.

Summit examples are woven in, but the core is reusable for upShift and Momentum too.

**Load-bearing frame for Summit:** you have **two audiences with opposite needs**, and one UI can't optimize for both blindly:
- **The buyer** — a BYU prof / dept chair / Reynolds. Marketed to. Sees a demo or landing page for 2 minutes. Needs: instant credibility, "this is anti-gaming / pedagogically serious," legible value. Conversion surface.
- **The user** — a student in a session. Uses it for 20 minutes, ideally comes back. Needs: low friction, momentum, a reason to return. Retention surface.

Every UI decision below should name which audience it serves. Optimizing the student's chat screen for "impress a prof in a demo" is how you get a cluttered, low-retention product that demos well and dies in the pilot.

---

## Part 1 — First principles: what "effective" actually means

Three different jobs, three different success metrics. Don't conflate them.

| Job | Question it answers | Metric | Where it lives |
|---|---|---|---|
| **Convert** | "Should I try / buy this?" | signup / demo-yes rate | landing page, first screen, pitch demo |
| **Retain** | "Should I come back?" | D1/D7 return, sessions-per-user | onboarding, core loop, empty states |
| **Delight (look best)** | "Is this a real product?" | trust, perceived quality | everything — it's the substrate |

**The order matters.** A gorgeous UI that doesn't convert is a portfolio piece. A converting UI users abandon is a leaky bucket. Aesthetics is necessary but never sufficient — it buys *trust*, which unlocks the other two. Build in this priority: clarity → conversion → retention → polish. AI makes polish nearly free, which tempts you to over-invest there; resist until the first three hold.

**The one law under all of it: reduce the cost of the next action.** Every screen asks the user to do one thing next. Effective UI makes that one thing obvious, cheap, and rewarding. Clutter, choice overload, and unclear value all raise that cost. When in doubt, ask "what's the ONE next action, and what's in its way?"

---

## Part 2 — Marketing UI (the conversion surface)

This is the buyer/first-impression surface: landing pages, the top of the demo, the signup screen.

### 2.1 The first 5 seconds decide
A visitor answers three questions in ~5 seconds, in order. If any fails, they leave:
1. **What is this?** (one plain sentence, no jargon)
2. **Is it for me?** (do they see themselves?)
3. **What do I do next?** (one obvious action)

**Above-the-fold formula (works for landing pages and demo intros):**
- **Headline** = the outcome, not the mechanism. ❌ "AI-powered adaptive learning conversations." ✅ "Prove your students actually learned it — without them gaming the grade." (Outcome + the anti-gaming wedge your buyer cares about.)
- **Subhead** = who it's for + how it works in one line. "Summit runs a short spoken-style session with each student and scores real understanding, not keyword-matching."
- **One primary CTA** — high contrast, one verb. Everything else is secondary (ghost button or a text link). Two equal-weight CTAs = zero CTAs.
- **A proof object** — a screenshot, a 15-second loop, a real score readout. Show the product, don't describe it.

### 2.2 Value proposition beats feature list
People buy the *change in their situation*, not the machinery. Structure copy as **before → after → how**:
- *Before:* "You can't tell if a student understood or just pattern-matched the rubric."
- *After:* "You get a defensible read on real understanding, per student, in minutes."
- *How:* "A short adaptive session + an audit engine Scott's pedagogy spec drives." (The "how" is where your IP earns credibility — name it, briefly.)

Features go *below* the fold as supporting evidence, each tied back to an outcome ("Anti-gaming audit → scores you can defend to a dept chair").

### 2.3 Trust signals, in rough order of power
1. **Concrete specificity** — real numbers, real names, a real transcript excerpt. Vague = fake. "Piloted with 3 BYU sections" beats "trusted by educators."
2. **Social proof** — a quote from Scott / a pilot prof, a logo, a testimonial. Even one real quote outperforms polish.
3. **Show the actual product** — the fastest trust-builder is letting them see/try the real thing. A live mini-demo > a marketing screenshot.
4. **Design quality itself** — a clean, considered UI signals "these people are competent." This is why Part 4 matters commercially, not just aesthetically.
5. **Risk reversal** — "no setup," "your data stays private," "works with your existing course." Name the objection and defuse it.

### 2.4 Conversion mechanics (the small stuff that moves the number)
- **CTA copy = the value, not the mechanic.** "See a real session" > "Sign up." "Score my class" > "Get started."
- **Cut form fields.** Every field drops completion. Ask only what you need to activate; enrich later.
- **Reduce time-to-value.** The faster they hit the "aha," the higher the conversion. For Summit's demo: get to a *scored session readout* as fast as possible — that's the aha, not the intake.
- **One page, one goal.** A landing page with five goals converts on none.

---

## Part 3 — Retention UI (the surface that keeps users)

Conversion gets them in the door once. Retention is a *different* design problem, and it's where most products quietly die. This is the student-user surface for Summit.

### 3.1 Onboarding: earn the first win fast
- **Show value before asking for work.** Don't front-load a long intake. (This is a live Summit concern — see `project_summit_ux_concerns_backlog.md`: intake feels unnatural, users lack clear expectations.) Let them feel the product, *then* collect what you need.
- **Set expectations explicitly.** "This takes ~15 minutes. I'll ask you to explain a few things in your own words. There are no gotchas." Uncertainty is friction; naming what's about to happen removes it.
- **Progressive disclosure.** Reveal complexity as needed, never all at once. First session shows the minimum; advanced features surface when the user is ready for them.
- **First-run ≠ empty.** A blank dashboard on first login is a retention killer. Seed it — a sample, a "start here" card, a guided first action.

### 3.2 The core loop is the retention engine
Retention comes from a **loop worth repeating**, not from features. Name yours explicitly: *trigger → action → reward → investment* (Nir Eyal's Hooked model).
- **Trigger:** what brings them back? (An email, a due date, an assignment, a streak.) External at first, internal later ("I want to see my progress").
- **Action:** the core thing — for Summit, doing a session. Make it as low-friction as possible.
- **Reward:** the payoff must feel *variable and real* — a score, a specific insight about their understanding, "here's what you nailed and what to revisit." Generic praise doesn't retain; specific, earned feedback does.
- **Investment:** the user putting something in that makes next time better — history, progress, a project they're building on. (Summit's Projects feature is exactly this investment lever.)

### 3.3 Progress and momentum
- **Make progress visible.** Progress bars, streaks, "you've done 3 sessions," a filling-in map. People finish what they can see themselves advancing on (goal-gradient effect).
- **The Summit-specific rule: gaps are invitations, not homework.** Per `project_summit_anti_homework_ux_rule.md` — Agent 4 gaps must render as *in-Summit next-session invitations*, never external homework. This is a retention decision disguised as a copy decision: "come back and close this gap here" pulls them back; "go study this on your own" pushes them away.
- **Celebrate wins, but proportionally.** A real accomplishment gets a real moment. Over-celebrating trivial actions (confetti for clicking a button) reads as fake and erodes trust.

### 3.4 Empty states, errors, and edges (where retention leaks)
- **Empty states are onboarding in disguise.** "No sessions yet" is a wasted screen. Make it "Start your first session →" with a one-line why.
- **Errors should never dead-end.** Every error names what happened + the next action. "Connection dropped — your progress is saved. Retry?" not "Error 500."
- **Respect the returning user.** Someone coming back after 2 weeks needs a "here's where you left off," not a cold start.
- **Mobile is not optional.** (Summit-hard-won: the 2026-04-28 consent box covered the chat input on mobile and blocked sending.) Every retention surface must work on a narrow viewport with the keyboard up. Check: fixed elements colliding with the input row, touch-target size ≥ 44px, no horizontal scroll.

---

## Part 4 — Making the machine produce it (the AI workflow)

AI tools (Claude Code, v0, Cursor, Lovable) will type nearly all your UI. Your job shifts from *drawing pixels* to *directing taste and catching AI's failure modes*. This maps exactly onto your Drive/Watch/Review model: **you Drive the design decisions and the taste calls; the AI does the Review-tier plumbing (markup, CSS, wiring).**

### 4.1 The iteration loop that actually works
1. **Establish a design system FIRST, before any screen.** This is the single highest-leverage move. Define tokens once — colors, type scale, spacing scale, radius, shadows — and make every screen consume them. Without this, AI generates a *different* look per screen and you get visual drift. (See 4.3.)
2. **Give the AI a reference.** "Match the feel of Linear / Stripe / Notion" or paste a screenshot. AI is far better at *matching a target* than inventing taste from scratch. Name the specific product whose aesthetic fits your audience.
3. **Generate one screen, react, refine.** Don't ask for the whole app. Get one screen right, extract its patterns into the system, then reuse.
4. **Iterate on specifics, not vibes.** "Increase whitespace, drop the card shadows to a single subtle one, left-align the headline, tighten line-height to 1.4" beats "make it cleaner." The more specific your direction, the less AI free-associates.
5. **Screenshot → critique → fix.** The tightest loop is visual: have the AI (or you) look at the rendered screenshot and critique against the checklist in Part 5. Text-only review misses layout bugs.

### 4.2 Prompting patterns for UI generation
- **Give it the audience and the job.** "This is the first screen a BYU professor sees in a 2-minute demo. Goal: instant credibility + one clear CTA to see a live session." Context changes output more than adjectives do.
- **Constrain, don't liberate.** "Use only these 3 colors, this type scale, max 2 font weights, 8px spacing grid." Constraints produce coherence; open-ended prompts produce noise.
- **Ask for the structure before the style.** First get layout/hierarchy right in low fidelity, *then* style. Styling a bad layout wastes cycles.
- **Name the anti-patterns you don't want.** "No gradient-heavy hero, no emoji in headings, no purple-on-black SaaS-template look." AI defaults to generic trends; steer off them explicitly.
- **Request responsive + states up front.** "Include hover, focus, disabled, loading, empty, and error states, and make it work at 375px wide." AI skips these unless told — and they're exactly where retention leaks (Part 3.4).

### 4.3 The design-token discipline (do this once, benefit forever)
The reason AI-generated UIs look "off" or inconsistent is almost always **no shared system**. Fix it at the root:

```
Color:    2–3 core (bg, text, one accent) + semantic (success/warn/error) + a neutral gray ramp
Type:     ONE scale (e.g. 12 / 14 / 16 / 20 / 24 / 32 / 48), max 2 weights (regular + semibold)
Spacing:  ONE scale, multiples of 4 or 8 (4 / 8 / 12 / 16 / 24 / 32 / 48 / 64)
Radius:   1–2 values (e.g. 6px for inputs, 12px for cards) — pick and never deviate
Shadow:   2–3 levels max; subtle beats dramatic for "serious product" feel
```
Tell the AI to define these as CSS variables / a tokens file and reference them everywhere. Then "change the accent color" is one edit, not fifty. This is what makes a multi-screen product look like *one* product.

### 4.4 AI's specific UI failure modes (what to catch in review)
AI is genuinely good at generating plausible markup fast and at the textbook classics. It is genuinely *weak* — the same blind spots as in your cold-read model — at:
- **Visual consistency across screens** — each generation drifts. Caught by the token system, not by hoping.
- **Real hierarchy** — AI makes everything medium-emphasis. You have to force the ONE most-important thing to dominate and everything else to recede.
- **Mobile / narrow viewport** — routinely broken; AI "knows" responsive but doesn't verify it. Always check ≤600px.
- **Accessibility** — low contrast, missing focus states, tiny touch targets, no keyboard nav, missing alt/aria. AI omits these silently. (Contrast ≥ 4.5:1 for body text is the non-negotiable one.)
- **Over-decoration** — gradients, glows, excessive shadows, animation for its own sake. AI reaches for "impressive," which reads as amateur. Strip back.
- **Generic-template smell** — the default AI aesthetic is a recognizable purple-gradient SaaS look. Reviewers/buyers register it as "template." Steer off it with a named reference (4.1 step 2).
- **Fake content that hides real layout bugs** — AI fills with tidy lorem-length text. Test with *real* content: the too-long name, the empty list, the 300-word answer, the error message. Real data breaks layouts that placeholder data hid.

**Your review posture (Drive/Watch/Review applied to UI):** the *taste and hierarchy and audience-fit* calls are Drive — only you can judge "does this land for a BYU prof." The *markup and CSS* are Review — cold-read for pattern-absorption, don't hand-author. Route your attention to hierarchy, mobile, accessibility, and intent ("does this UI do what the audience needs, or just what I asked for") — that's where AI is blind.

### 4.5 Tool notes
- **v0 / Lovable** — best for greenfield "give me a good-looking first draft of a screen" from a prompt or screenshot. Great starting point, weak at integrating into an existing codebase.
- **Claude Code / Cursor** — best for iterating *inside* your real codebase against your real tokens and components. This is where Summit work lives — you already have `public/` and existing patterns to match.
- **The move:** prototype the *look* in v0 if starting cold, extract the tokens/structure, then rebuild against your real system in Claude Code so it's consistent and maintainable. Don't ship v0 output directly into a real app — it won't match your system.

---

## Part 5 — Ship checklists

### 5.1 Conversion checklist (marketing surfaces)
- [ ] Headline states the *outcome*, readable in 5 seconds, no jargon
- [ ] Visitor can answer "what / for me? / next?" above the fold
- [ ] Exactly ONE primary CTA; CTA copy names the value
- [ ] A real proof object (screenshot, loop, live demo) is visible
- [ ] At least one concrete, specific trust signal (real number/name/quote)
- [ ] Form fields cut to the minimum needed to activate
- [ ] Time-to-aha is as short as you can make it

### 5.2 Retention checklist (product surfaces)
- [ ] First-run screen is seeded, not empty — a clear first action
- [ ] Expectations set explicitly before any effortful step
- [ ] The core loop's *reward* is specific and earned, not generic praise
- [ ] Progress is visible somewhere the user returns to
- [ ] Every empty state points to the next action
- [ ] Every error names what happened + a recovery action, never dead-ends
- [ ] Returning-user path shows "where you left off"
- [ ] (Summit) gaps render as in-Summit invitations, never external homework

### 5.3 Aesthetics / "looks best" checklist
- [ ] One design system: shared color / type / spacing / radius / shadow tokens, used everywhere
- [ ] Clear visual hierarchy — the single most important thing on each screen dominates
- [ ] Generous whitespace; nothing cramped; consistent spacing rhythm
- [ ] Max 2 font weights, one type scale
- [ ] Restraint on decoration — subtle shadows, minimal gradients, motion only with purpose
- [ ] Doesn't read as a generic AI/SaaS template (named reference applied)

### 5.4 Non-negotiable quality gates (from Summit's hard-won rules)
- [ ] **Mobile:** works at ≤600px, portrait, keyboard up; no fixed element covers the input row; touch targets ≥44px; no horizontal scroll
- [ ] **Accessibility:** body text contrast ≥4.5:1; visible focus states; keyboard-navigable; alt/aria present
- [ ] **Real content:** tested with the long name, the empty list, the huge answer, the error string — not just tidy placeholder text
- [ ] **XSS/output-encoding:** any user- or LLM-generated content rendered to HTML is escaped/sanitized before render (Tier 3 trust boundary — LLM output crossing into rendered HTML)

---

## Part 6 — Go deeper (curated)

**Design fundamentals**
- *Refactoring UI* (Adam Wathan & Steve Schoger) — the single best practical book for developers making UI look professional without a design degree. Hierarchy, spacing, color, the whole toolkit. Start here.
- Steve Schoger's tips (@steveschoger) — bite-size before/after UI fixes.
- Laws of UX (lawsofux.com) — the cognitive principles (Hick's, Fitts's, goal-gradient, Jakob's) behind why the rules above work.

**Conversion / marketing**
- *Building a StoryBrand* (Donald Miller) — the before→after→how / customer-as-hero framing for landing copy.
- Julian Shapiro's landing-page guide (julian.com/guide/growth/landing-pages) — concrete, tested landing-page structure.
- GoodUI.org — A/B-tested conversion patterns with evidence.

**Retention / product**
- *Hooked* (Nir Eyal) — the trigger→action→reward→investment loop.
- Reforge / Lenny Rachitsky's writing on activation & retention — how to think about D1/D7 and the "aha moment."

**AI-assisted UI**
- v0.dev, Lovable — generate-from-prompt tools; study their output for patterns, don't ship it raw.
- Your own `artifact-design` and `dataviz` skills (in this harness) — already-calibrated design guidance for artifacts and charts; invoke them when building those.

**Reference products to point AI at (by aesthetic)**
- *Serious/credible (good for the BYU buyer):* Linear, Stripe, Vercel — restrained, high-contrast, confident.
- *Warm/approachable (good for students):* Notion, Duolingo, Headspace — friendly, rounded, momentum-driven.
- Match the reference to the audience you're designing that surface for.

---

*Living doc — extend it as you learn what actually converts and retains Summit's two audiences. The pilot data will teach you more than any principle here; when it contradicts this doc, trust the data and update the doc.*
