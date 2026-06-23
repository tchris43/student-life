# Fluency Mode — Encoding Record: Scott Handoff

*Handoff · v0.1 · 2026-06-23. Companion to `fluency_mode_encoding_record_spec.md` (the engineering behavior contract) and `fluency_mode_scott.md` (your P1–P19 prompt responsibilities). This doc carries (1) the open questions from Spec A that need your pedagogy call, and (2) the prompt-side build contract — what changes in A2 and what the new A5 prompt must do. Separate from `fluency_mode_scott_todos.md`, which holds the unmetered-billing question + the current-memory-state briefing.*

**What Taylor needs from you:** rulings on the flagged questions below. These gate the final shape of the encoding record (the substrate all your Fluency prompts drill against), so they're worth resolving before you draft the Fluency prompt itself.

---

## Part 1 — Flagged questions (your call)

1. **Verbatim snippet: exact words, or may A5 paraphrase?** (Spec AC4) The plan is **one snippet per node — the single most important — in the learner's exact words**, because P9 (nudge from the learner's own prior reasoning) depends on returning *their* production, not the system's. Question: is there any case where A5 should *paraphrase/tighten* instead of quoting verbatim? Taylor's lean is exact-words-only; flagged because it's really a prompt concern and you own P9.

2. **The trunk/leaf rule — AND where classification lives (A2 or A5?).** (Spec AC5/AC14) Two parts:
   - **(a) The rule:** what makes a node *structural* (trunk/branch — must be built in a full session, only consolidated by Fluency) vs. *terminal* (leaf — can be both consolidated and originated by Fluency)? This is the P11 boundary in data form.
   - **(b) Where it's computed.** Taylor's reasoning, worth your view: *for reviewing covered material, the type flag gates nothing — every engaged node gets reviewed regardless.* The flag earns its keep only on the **origination** path (Fluency creating new, uncovered leaves from source material, hung off a covered trunk — the "draw from source not yet covered" benefit). Since a node's structural role is knowable **at planning time**, and A2 already builds the dependency graph (`depends_on`), the recommendation is **A2 owns classification** (explicitly, or derived from the graph: a node nothing depends on is leaf-ish), leaving A5 to capture only learner-specific data. **Do you agree type belongs in A2, or should A5 judge it at close?**
   - **(c) Ambiguous-case default:** when type can't be confidently assigned, which way defaults? (Note: a trunk misclassified as a leaf would let Fluency later originate structural nodes under it — breaking P11.)

3. **Encoding metadata richness — what's worth capturing?** (Spec WHAT, "encoding metadata = TBD") Beyond phrasing, the record *could* hold: which analogy landed, where the learner struggled, what they got wrong and corrected, which mechanism they grasped immediately vs. worked through. Richer = better nudges (P2/P9) but more cost/complexity. **Which of these are load-bearing for your prompts, and which can we drop for v1?**

4. **Thin-node behavior (FYI → your prompt owns it).** (Spec AC9) When the learner produced no clear phrasing for an engaged node, the record flags it **thin**. The intended Fluency behavior: prompt to **replace the thin node with a more durable anchor** rather than nudge from phrasing that isn't there. Confirm that's the right move, and specify it in the Fluency prompt.

5. **Versioning (FYI).** (Spec AC7) Repaired/regenerated reasoning is stored as a **new version, history retained** (not overwrite). Your repair-then-drill prompt (P10) decides *when/what* to write back; engineering keeps the history. No action needed unless you want overwrite instead.

---

## Part 2 — Prompt build contract

### A2 — changes (pending Q2 resolution)
A2 today emits the gameplan's `principle_hierarchy`: per principle, `id` / `label` / `depends_on` / `analogical_rating`. Two additions:

- **Stable cross-session node identity.** A2 must mint (or the system must derive) an identity per principle that **persists across the project's sessions**, so later sessions and A5 can anchor to the *same* node instead of creating duplicates. (Today's `p1, p2…` ids are per-gameplan and don't survive across sessions.)
- **Trunk/leaf type** per principle — *if* Q2 resolves to "A2 owns classification." Either tagged explicitly, or derived from the dependency graph.

### A5 — the new agent (the encoding-record emitter)
**When:** runs **right after A4**, on a clean Close (including a formally-closed `incomplete_session`), server-side, while the learner views their score.

**For each node the learner ENGAGED this session:**
- **Match-or-create:** check the project's existing nodes; reuse the matching node's cross-session identity, or create a new node. **Never create a duplicate.**
- **Verbatim snippet:** capture the single most important snippet in the learner's exact words (pending Q1).
- **Consolidation state:** set `built, not consolidated`.
- **Scope/unlock flag:** set unlocked.
- **Thin flag:** if the learner produced no clear phrasing → flag the node **thin** (per Q4).
- **Trunk/leaf type:** carry it from A2 (per Q2), or classify it here if Q2 resolves that way.
- **Encoding metadata:** capture whatever Q3 settles on.

**Across sessions:** when a later session revisits a node, A5 writes a **new version** of the trace, retaining history.

**The engagement line:** *engaged but thin* → recorded + flagged thin (AC9). *Not engaged* → no record (AC1). A clean close is required (AC13); a transient A5 failure defers to a re-run, never a permanent gap (AC11).
