# Fluency Mode — Todos / Questions for Scott

*Working list · started 2026-06-23. Companion to `fluency_mode_scott.md` (Scott's prompt-responsibilities) and `fluency_mode_context.md`. These are things Scott needs from Taylor's side (codebase realities + open business calls) to write the Fluency prompts against reality, not against assumptions.*

---

## TODO 1 — Unmetered billing: how do we cover unbounded API cost? (business/architecture, Scott + Taylor)

Fluency Mode is designed to be **unmetered** (Taylor T15 / Scott P18): once a learner is entitled, they practice **as much as they want** with no per-rep, per-drill, or per-session charge. This isn't a convenience — it's load-bearing for the pedagogy: unmetered is what lets the queue be a *prioritizer* ("here's where decay is worst") instead of a *rationer* ("come back on day 4"). If we meter it, the queue has to become an Anki/SM-2-style scheduler and the whole posture changes.

But every rep is a live API call with real cost, and "unmetered" means cost is unbounded per user.

**The question:** how do we make unmetered sustainable without per-use charging?
- Candidate: a **higher-priced subscription** that bundles enough usage that normal practice is effectively unlimited (with maybe a soft fair-use ceiling for abuse only).
- Alternatives to weigh: principal/institution pays (course/employer covers it); tiered subscription; usage-pooled-per-cohort; etc.
- This is a business + architecture decision (not pedagogy), but it directly determines whether "unmetered" is real or aspirational — and the prompt's queue framing (P18: "practice freely, no lockouts") only holds if the billing actually backs it.

**Context — today's model is the opposite:** Summit is currently strictly **metered** (one credit decremented per session at synthesis). Unmetered entitlement is a new billing shape the system doesn't have yet. Likely intersects `token_credit_model_spec.md`.

---

## TODO 2 — Current memory model: the baseline you're writing against (glance only — updated spec coming)

Scott: this is how Summit's memory works **today** so your Fluency prompt assumptions match reality. **Taylor is converting this to a structured encoding record** (Fluency "Step Zero" / Spec A, in progress) — so **just glance at this baseline; Taylor will send an updated spec of the new memory structure once it's built.** Don't write against today's shape; write against the spec Taylor sends. This is just to keep you in the loop on where we're starting from.

**What memory is today (the things you wouldn't know without the codebase):**

1. **It's freeform prose, not structured per-node.** Memory lives in one table (`learner_memories`) as plain text blobs (≤4000 chars), two scopes:
   - **Project-scoped** — A4 writes a `memory_summary` at session close: "a short note on how *this* learner learns." Prose.
   - **Learner-global** — the server writes background landscape + analogical domain on the learner's *first-ever* close. Prose.

2. **There is NO structured per-node schema/encoding record.** No per-node tree, no per-node metadata, no **verbatim learner phrasing capture**, no trunk/branch/leaf type flag, no reasoning trace. The `principle_hierarchy` in the gameplan is the **plan A2 wrote at intake** (static, never updated from what the learner actually built) — not a record of the built schema.

3. **Why this matters for your prompts:** the two highest-leverage Fluency moves **depend on the conversion that doesn't exist yet**:
   - **P9 (nudge from the learner's own prior words)** needs per-node *verbatim phrasing* — today there is none, only the full transcript.
   - **P2 (scaffolding scales to how much trace exists + node strength)** needs a per-node trace + strength signal — today there is none.
   - So these can't run on today's prose memory. They run on the structured record Taylor is building. Write them assuming the structured record exists; Taylor's incoming spec will define its exact fields.

4. **Access model — no per-agent permissions; it's by call-site convention.** A1 reads globals (and on returning *project* sessions also gets project memories + prior-session summaries + prior gaps); A2 reads project + globals to tailor the gameplan. Fluency Mode is a **standalone prompt** (like Probe Mode) and will be given its own read access to the encoding record + rep history + source material (T13).

5. **Consent caveat:** a `consent_memory` flag exists but currently **enforces nothing** — memory writes aren't gated on it yet. Flagging so you don't assume consent-gating is live.

**Bottom line for Scott:** glance, note that today's memory is prose-only and the structured per-node record is being built, and write the Fluency prompts assuming the structured record (with verbatim phrasing + traces + type flags) will exist. Taylor sends the real field-level spec when Spec A lands.
