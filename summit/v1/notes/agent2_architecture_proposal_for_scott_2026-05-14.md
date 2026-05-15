# For Scott — Agent architecture proposal (2026-05-14)

Bundled with the rubric v0.1 ask. Reading time ~5 min.

## The change in one line

Two **typed contracts** at the agent boundaries, instead of one (gameplan) plus a transcript-parsing inference step.

```
A1 ── end_intake({six fields})            ──► A2
A2 ── produce_gameplan({your 5-section brief}) ──► A3
```

## What's locked (Taylor's calls, 2026-05-14)

1. **A2 receives only the structured `end_intake` payload + a synthesis instruction.** No A1 transcript. This forces your "Gameplan-first, not transcript-first" brief construction discipline at the system level — A2 literally cannot lean on the transcript because it doesn't see one.
2. **The gameplan does NOT echo the intake handoff inside itself.** The brief is the brief. A3 reads only the brief; whatever from the intake belongs in the brief gets *woven into the appropriate brief section* (e.g. the verified analogical domain shows up in Section 4's analogical map as a named bridge, not as a separate pass-through field).
3. **A3 sees only the gameplan + the learner's first post-intake message.** A3 does NOT see A1's transcript. "You pick up seamlessly" comes from the brief, not from having literally seen what A1 and the learner said. **Implication for your brief:** whatever conversational continuity A3 needs (the verified analogical domain by name, the huge_vein, key landscape items) must be carried in the brief — A3 can't reach back to the transcript for it.
4. **Two mitigations on A1's structured handoff** (both approved): (a) Ajv validation on `end_intake`'s input — required fields, exact enum strings, `verification_status` consistent with `verified_item` state; on validation failure, the system retries A1 with the error message; (b) A1 prompt nudge stating explicitly that this tool call is the only thing A2 sees — reinforces stakes so A1 doesn't lean on transcript-conveyed context.

## Three asks for you

### Ask 1 — Rubric v0.1 (already in flight)

Long pole for Demo 1 scoring. Target Thursday AM. Taylor can red-line from v2.2 spec if you'd rather start from a draft than blank page.

### Ask 2 — One-line tweak to A1's prompt

Currently A1 calls `end_intake({})` — empty signal. With the new architecture A1 needs to **populate the six fields** in the tool call:

```js
end_intake({
  topic: "...",
  motivation: "...",
  background_landscape: { items: [...], verified_item: "...", verification_status: "verified" | "failed" | "not_attempted" },
  observed_relationship_to_material: "...",
  huge_vein: "..." | null,
  what_didnt_surface: "..."
})
```

Your existing `# HANDOFF` section in [agent1.md](../prompts/agent1.md) already names these six fields as "the contract between you and Agent 2." This change just makes the contract literal. **Stakes:** A2 has no transcript fallback now — if A1 leaves a field thin, A2 is blind to it. Worth a sentence in A1's prompt reinforcing that this tool call is the only thing A2 sees.

### Ask 3 — A3 prompt update for your new gameplan structure

Your new A2 prompt (2026-05-14 6:07 PM) produces a 5-section brief — How This Lands, The Path, Where the Learner Stands, The Approach, Known Gaps. Today's A3 prompt only knows to look for `posture`, `principle_hierarchy`, and `analogical_rating` from the gameplan. Without an A3 update, the richer brief content (named bridges per sub-principle, per-sub-principle push back notes, the opening specification, delivery signal, sidetrack flags) would be in the data but A3 wouldn't read it.

Concretely, A3's `# YOUR ROLE` + `# SESSION FLOW` sections need to be updated to:
- Reference the 5 brief sections by name where appropriate
- Use Section 4's "the opening" specification to construct the first message to the learner (instead of generic "anchor the session to the first principle Agent 2 sequenced")
- Use Section 4's named bridges (not just the `strong/workable/insufficient` rating) at the start of Push Back
- Read Section 3's per-sub-principle positioning for Upward Build calibration
- Treat Section 2's permitted/non-permitted sidetracks as Scaffolding Boundary input
- **NOT reference the A1 transcript anywhere.** A3 doesn't see it (locked decision 3 above). "You pick up seamlessly" draws from the brief. Today's A3 prompt line *"Agent 1 already had that conversation"* is fine; any future language that implies A3 saw what was said is not.

## Why this matters for Demo 1

The pitch is "research-backed pedagogy." The architecture above is what makes A2's pedagogy *actually reach A3* instead of getting collapsed to three fields. Without these changes, A2 could be running your full 5-section brief logic internally but emitting it through a placeholder pipe that drops 80% of it on the floor.

## Cost / timeline

- Schema rewrites + tool definition + tests: ~4–5 hr Taylor work. Holding until your sign-off on Asks 2 and 3 + Open question.
- A3 prompt update: your time. Tightest path is delivering it alongside the rubric.

If both arrive by Friday, full pipeline ships Sunday. If A3 update slips, schema still ships Sunday and A3 reads a subset of the brief (forward-compatible) — pedagogy lights up post-Demo-1.

## What to send back

Three quick "yes / change this / no" replies on Asks 2 and 3 + Open question. The schema rewrite proceeds the moment those are in.
