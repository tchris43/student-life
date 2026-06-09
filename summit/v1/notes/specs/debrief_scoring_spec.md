# Debrief-Scoring Spec — PARKED DRAFT

> **PARKED 2026-06-09 — out of this week's demo scope.** This is the "A4 chat mode" /
> `score_review_chat` feature (Agent 4 score-then-debrief). It lives deep in the paid
> full-Summit teaching flow and is invisible in a first-time live prof demo, so it was
> deferred per the `demo_sprint_4day.md` 2026-06-09 timeline reset. **Resume pre-pilot.**
>
> **This is NOT a locked spec.** The acceptance & failure criteria are NOT yet authored —
> Taylor writes those (per the CLAUDE.md spec-authorship rule). What's captured below is:
> the WHAT/WHY (Claude-drafted, reviewed in conversation), the locked decisions (Taylor's),
> the open decisions still to resolve, and the pressure-test gap-findings to fold in.
>
> **Do not confuse with** the *Post-Close meta-debrief* (the "why-Summit" conviction beat
> after the taste close) — that's a different, also-deferred feature.

---

## Layer status
- **SPEC:** draft — WHAT/WHY below; acceptance/failure NOT yet written (Taylor's to author).
- **PLAN:** not started.
- **CODE:** not started.

## WHAT (Claude-drafted, reviewed 2026-06-09 — confirm on resume)

Teaching sessions (not probe/triage) end with a score-then-debrief sequence. When a teaching
session closes — the learner has answered the application problem, or has forced the session
to end — Summit first produces the score, evaluating only the teaching transcript and the
unaided application response. The score is not shown to the learner. Summit then opens a
*debrief*: a reflective conversation, separate from the teaching loop and informed by the
score and its identified gaps, in which it asks the learner what went well, what went poorly,
and how they'd improve, and answers concluding questions — including questions about the
application problem, when one was administered. The debrief walks the learner through their
performance without revealing the number. When the debrief concludes, the number is revealed
and then persists as a collapsed panel (number shown, expandable for detail) that the learner
can keep talking past. A session is scored exactly once: the score is immutable, and
re-entering a closed session shows the existing score and allows further debrief but never
recomputes it.

## WHY

Handing a learner a number and ending the session abruptly leaves no room to ask follow-ups
or process what happened. Walking the learner through their performance — and through the
application problem — deepens their understanding of the learning process and their own gaps,
so the session ends in reflection rather than a verdict. Scoring before the debrief (rather
than letting the conversation move the number) keeps the score an honest measure of what the
learner generated *during the session itself*, while still letting the debrief use the score
and its gaps to steer the conversation usefully.

## Locked decisions (Taylor)
- **Y ordering:** score first → debrief informed by the score & gaps → number revealed at end. Fully sequential, no async.
- Score evaluates the teaching transcript + unaided application response ONLY; nothing said in the debrief changes it.
- Scored **exactly once**; score is immutable; re-entry shows the existing score, allows further debrief, never recomputes.
- Probe/triage sessions are excluded entirely (no scoring, no debrief).
- The AI knows the score during the debrief; the learner does not see it until reveal.
- Separate debrief prompt that receives the score from A4 (Scott's lane).
- Resume mid-debrief returns the learner where they were; a show-score button exists; collapsed score panel after reveal.
- Post-score Q&A uncapped (until pay-per-token model); debrief/Q&A turns metered like teaching turns; debrief content does NOT feed project memory.

## Open decisions — resolve while writing acceptance/failure
1. **Conclude-trigger:** what ends the debrief and reveals the number — learner-explicit ("done" / show-score button), the debrief AI deciding it's run its course, or both?
2. **Scoring fails before debrief:** abort with "couldn't generate your score — session saved, try again" and run NO debrief (Claude's lean), or open a blind debrief with no score?
3. Confirm the **"preparing your debrief" loading state** while scoring runs (a real wait in Y).
4. Confirm **persistence-fail → reveal the score anyway + log** (consequence: absent from history/hub).

## Pressure-test gap-findings — make sure acceptance/failure cover these
- The **forced-close path** needs its own criterion, distinct from the application-problem path (no app problem to discuss on forced close).
- An explicit criterion that **the score actually appears** (the original draft never asserted it).
- The dangerous concurrency is **within a single session** (background-vs-conversation), not just cross-session: cover scoring-fail, debrief-turn-fail, persistence-fail, reload-mid-debrief.
- Probe exclusion as a **hard guard**, not just a happy-path note.
- Input hygiene during the debrief (empty/whitespace/oversized) — cheap, mirror the teaching loop.

## Resume notes (non-spec — code touch-points found 2026-06-09)
- Current Agent 4 is a one-shot forced-tool evaluator: `scoreSession()` at `summit/v1/server.js:2976`; forced `tool_choice` at `:3052`. New design needs `tool_choice: auto` for the conversational turn — **invoke `/claude-api` before designing the call.**
- Two existing score triggers to re-route into the debrief: the `awaiting_close_response` path (`server.js:1419`) and the Finished button `/api/session/score` (`server.js:3417`).
- Phase machine to extend (`intake → loop → awaiting_close_response → closed`): add a `debrief`/`score_review_chat` phase; transitions via `db.setSessionCloseState`. Conversational turns + SSE already exist in `/api/chat`.
- `scores` table (migration 009) is append-only — the "scored exactly once / immutable" decision needs a guard against a second row on re-entry.
- Agent 4 prompt (`summit/v1/prompts/agent4.md`) currently says "you never ask questions / always produce a score" — inverts under this feature; Scott's lane. Likely TWO prompts (forced-tool scorer + conversational debrief).
