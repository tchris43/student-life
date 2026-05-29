# Scott Prompt Audit Log — v2

Continuation of `scott_prompt_audit_queue.md` (v1). v1 holds the 2026-05-27 batch (projects-feature prompt placeholders, agent3/agent4 hardening). v2 starts 2026-05-29 and tracks prompt changes landed after that batch.

Same contract as v1: each entry shows what's currently in the prompt (the working version that keeps the system functioning) and the intent behind it (the goal to serve when you rewrite). Replace the current text with whatever framing fits your pedagogical model — mechanical guards are noted explicitly so you know what must survive a rewrite.

**Status tags:**
- `⏳ pending audit` — in repo, you haven't reviewed
- `🔄 in revision` — you're actively editing
- `✅ audited` — accepted (with or without your edits)
- `❌ rejected` — pulled back; revert or rewrite

---

## 2026-05-29 — agent1_returning.md: stop the premature `end_intake` (returning intake collapsing to ~0 turns)

**Status:** ⏳ pending audit

**The behavior Taylor observed:** On session 2+ of a project (returning mode), the per-session gameplan was getting built almost instantly — often before the learner could respond at all. Agent 1 would greet the learner and, in the same turn, signal that intake was complete, so Agent 2 synthesized today's gameplan and the learner was dropped straight into Agent 3 teaching with zero back-and-forth.

**Root cause (mechanical, not pedagogical):**

The intake→gameplan transition fires when Agent 1 calls the `end_intake` tool (signal-only; the server then runs Agent 2 synthesis and flips the session phase `intake`→`loop`). Agent 1 decides when to call it — the server deliberately does NOT force the tool (`server.js:579-581`).

Two things compounded to make returning-mode A1 call it on turn 1:

1. **The `end_intake` tool description's criteria are pre-satisfied in returning mode.** The tool says to call it once "you have surfaced the analogical domain, identified misconceptions, and found the ceiling" (`server.js:639-648`). Those were written for *first-contact* intake, where they must be discovered through conversation. In returning mode all three are already in A1's system prompt context (landscape, verified analogical domain, prior memories), so the model reads the completion checklist as already ticked.

2. **agent1_returning.md had no `end_intake` discipline at all.** It never mentioned the tool or said "complete your targeted probe before signaling." Contrast with first-contact: agent1.md gates completion behind a six-field handoff contract that *can't* be filled without conversation, so it never fires early. The returning handoff has four fields, and three (today's focus, landscape items, carry-forward gaps) are readable straight from pre-loaded context. Only field (b), "where the learner stands on today's principle," needs a live answer — and nothing told the model it had to wait for it.

**Currently in the prompt** (new section inserted after the HANDOFF section, plus mechanical-requirement #5 added to the "WHY THIS PROMPT EXISTS" list):

> # SIGNALING INTAKE COMPLETE — the end_intake tool
>
> You have an `end_intake` tool. Calling it tells the system to run Agent 2, build today's per-session gameplan, and hand the learner to Agent 3 for teaching. It is a one-way door — once you call it, intake is over and the learner cannot respond to you again.
>
> [The generic tool criteria were written for a learner's FIRST session and are already satisfied by your pre-loaded context — that is the trap. Pre-loaded context is the material you bridge FROM, not evidence you are done. The one piece of data that doesn't yet exist is where the learner stands on TODAY's principle (handoff field b); the only way to get it is to run your targeted probe and let them answer.]
>
> You MUST NOT call `end_intake` until BOTH are true: (1) you have run the targeted probe on today's principle, AND (2) the learner has responded to it this session, in their own words.
>
> Never call `end_intake`: in your welcome-back turn; in the same message as a question; before the learner has produced at least one real response to your probe.
>
> [Failure-mode warning + self-check: "Has the learner answered my targeted probe on today's principle, this session, in their own words?" If no, don't call the tool.]

(Abridged above — the full text is in `summit/v1/prompts/agent1_returning.md`. Written with MUST-language + explicit failure-mode + self-check, matching the agent2/agent4 hardening pattern from the v1 queue, because Sonnet 4.6 read soft language as suggestions there.)

**Scope flag:** Mechanical timing guard, not pedagogy. The **load-bearing requirement that must survive any rewrite**: A1 returning must not signal `end_intake` until the learner has actually answered the targeted probe this session. The *warmth and phrasing* of the welcome / probe / handoff bridge is yours to shape — I deliberately did not add a reserved closing line (agent1.md has one: "Give me a moment to put a session together for you…"). If you want the returning close to have an equivalent warm bridge line, that's a good thing to add and it's your call.

**Alternative considered (not taken):** a server-side guard that ignores `end_intake` on the first turn of a returning session. Rejected for now because it's a heavier hammer that would also affect first-contact intake, and it fights the model rather than instructing it. If the prompt-side fix proves unreliable in testing, the code guard is the fallback.

**Verification status:** Not yet verified against a live returning session. Prompt-only change; no tests cover the `end_intake` timing decision (it's a model judgment, not deterministic logic). Recommend a manual session-2 smoke test before treating this as closed.

**Origin:** Taylor 2026-05-29 — observed the premature-handoff behavior, asked for the best fix after confirming no recent Scott upload to the file.

---

## How to use this file

Same as v1:
1. Read each pending entry
2. Open the referenced prompt file in the repo
3. Find the section by the quoted text / line refs
4. Replace the placeholder/guard with your refined framing — or accept it as-is — preserving any guard explicitly flagged load-bearing
5. Update the status tag here when done

Claude appends new entries when mechanical prompt additions land. This captures new sections and load-bearing guards, not every word-level tweak.
