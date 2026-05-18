# Scott meeting — 2026-05-18 agenda

Date: Monday 2026-05-18
Demo 1 ship target: today/tomorrow (slipped from Sun 2026-05-17)
Demo 2 ship target: Sun 2026-05-24

State going in:
- Paywall infrastructure migration applied this morning (profiles, credit tracking, refund logging, Stripe webhook idempotency, bypass codes, auth trigger, backfill). Schema is live.
- Server-side gate + decrement + refund + bypass redemption + rate limit are pseudocode-locked, awaiting implementation post-meeting.
- Stripe Checkout + webhook deferred to Tue/Wed.

---

## MUST cover today (Demo 1 blockers)

### 1. Rubric v0.1

Ask for the whole thing. Even a hand-drawn whiteboard photo is enough — Claude converts to score-prompt.json.

Specific decisions needed:
- Dimensions list (what to score on)
- Score scale (default 1-5)
- Anchors per score level (what does each number mean)
- Whether evidence_quote is required per dimension
- moments[] approach (specific transcript references)

Reference: `summit/v1/notes/scoring_tool_call_architecture_pseudocode.md` Tier B (B5/B6/B7/B12/B13).

### 2. Payment design — 4 linked decisions

**2a. Pricing model shape**
- Per-session $5 (discrete, predictable) vs $5-add-card → per-usage (Vercel-style) vs $5 = 2-3 sessions
- Why Scott matters: per-usage creates variable cost that may produce cost-anxiety during struggle moments — which is exactly when pedagogy needs maximum engagement

**2b. Mid-session credit exhaustion**
- (a) Finish the session then throttle (24-hr wait OR top-up CTA) — Taylor's current preference
- (b) Hard cut-off
- Why Scott matters: cutting off mid-A3 breaks the load-bearing struggle moment. Almost certainly (a), but get the explicit blessing.

**2c. Sign-in timing**
- Required before first turn (Taylor's current design — captures contact, more friction)
- Anonymous-then-gate-at-score (lower friction, prof tastes felt-delta before account commitment)
- Why Scott matters: affects whether prof's "feel of the product" is impeded by signup friction

**2d. Free session count default**
- 1 always, or higher (3?) for academic invites
- Why Scott matters: academic users may need more reps to internalize Summit's approach before paying

---

## SHOULD cover today (Demo 1 polish)

### 3. Welcome page value-prop framing

Ask: Scott's preferred copy for "what is Summit / why it works" — his pedagogy framing lands better for cold-forwarded profs.

### 4. Topic-fit gate boundary

Ask: time-mgmt, communication skills — through Summit or redirect? Plus: does Claude draft redirect copy from his principles, or does he author?

Reference: 2026-05-14 finding 5; gameplan Demo 1 build item 6a.

### 5. A1 intake-sharpening proposal review

Ask: review `summit/v1/notes/agent1_intake_sharpening_proposal.md`. Does the concrete-scenario opening fit the missionary-first-contact frame, or cross into assessment?

### 6. Rule 1 softening boundary

Ask: does "generate plan for me" → scaffolding count as Rule 1-compliant under the softened framing? Where's the line between worked-example and answer-giving?

Reference: 2026-05-14 finding 4; Sweller cognitive-load riff from 2026-05-13.

---

## POST-DEMO-1 (raise if time, not blocking)

### 7. Agent 2 huge_vein guidance

What makes a strong vs weak vs unsalvageable huge_vein? Fallback patterns when no good analogical bridge exists? Is huge_vein authored by A2 or pass-through from A1?

### 8. 2026-05-14 prompt-tuning items

- A1 exit when verified-domain lands early
- A3 doubles down on rejected analogies
- A3 pressure escalation on terse responses
Get Scott's read on each.

### 9. Demo 2 target course

Reynolds' own course is the strong candidate. Confirm or flag alternatives.

### 10. Score/report "mastery signal" framing

Reynolds-anecdote framing came from Reynolds, not Scott. Worth his explicit pedagogy blessing.

### 11. Application phase for build-style topics

Production feature (Agent 3 extension or 4th agent stage) — Scott's intuition on shape.

---

## Meta-asks for the meeting

- Show Scott the migration is applied: "Here's the paywall infrastructure ready — when you give me the rubric, score generation is live in ~6 hours."
- Offer Scott a bypass — once he signs up via magic-link with scottrharker@gmail.com, Taylor SQL-flips his is_bypass=true so he can test Summit freely.
- Confirm a slot Tue/Wed for Scott to draft the real Agent 2 prompt (placeholder ships today; real A2 is the post-Demo-1 huge differentiator).

---

## Don't bring up today

- No pre/post quiz decision — Taylor+Claude call; could re-open but not high-leverage in a rubric-focused meeting.
- Storage-strength moat positioning — captured 2026-05-13, in gameplan, not Demo-1 work.

---

## After the meeting — Taylor TODO

1. Capture rubric content into `summit/v1/prompts/score-prompt.json` scaffolding.
2. Capture payment decisions into gameplan + paywall copy.
3. Lock A1 intake-sharpening proposal status (approved / revised / deferred).
4. Update `feedback_registry.md` Scott-pending rows with Scott's answers.
5. Resume implementation: Phase 2A (auth foundation) → 2B (gate + decrement) → 2C (bypass) → 2D (rate limit) → 2E (crash report) per implementation plan.
