# Summit v1 — Architecture & Decisions

This document explains how Summit works and why we made the decisions we did. Updated as the product evolves.

---

## Overview

Summit is a Socratic AI learning tool. It never gives answers — it pushes learners to generate understanding through struggle. The v1 product is a chat interface backed by the Claude API with a carefully crafted system prompt.

## Why We're Building This (Instead of Staying on Claude Projects)

Scott built a working prototype as a Claude Project (Anthropic's built-in project feature). It works, but has two problems:

1. **Context drift** — as conversations get long, the AI stops following Summit's behavioral rules (gives answers, summarizes, breaks character). This happens because the system instructions get pushed back in the context window and the model attends more to recent exchanges.
2. **Anthropic's system prompt competes** — the Claude Project layers Anthropic's own default behavior under Summit's instructions, diluting compliance.

**Our fix:** Build our own app that calls the Claude API directly. This means the full Summit system prompt is re-injected in the `system` field on every single API call. It never gets pushed back, never gets compressed, never competes with Anthropic's defaults.

## How a Message Flows

1. User types a message in the browser
2. Browser sends the message to our Express server (hosted on Railway or Render)
3. Server reads the latest system prompt from `prompt.json`
4. Server builds the full API request: system prompt + full conversation history + new message
5. Server sends the request to Claude's API (Opus model)
6. Claude streams the response back to our server token-by-token
7. Server streams each token to the browser via Server-Sent Events (SSE)
8. Browser displays each token as it arrives (real-time typing effect)

## Target Architecture Map (Taylor, 2026-09-26)

Where the code is heading, one border at a time via `/refactor`. Nothing here is a
rewrite; each move ships on its own. Today almost everything lives in `v1/server.js`
(13,574 lines, 111 routes), the smell Refactoring Guru calls **Divergent Change**.

**The rule behind it: keep together what changes together.** Summit changes one
feature at a time, so it splits by FEATURE (a station per feature), not by layer.

**Stations** — each feature gets its own route file (`express.Router()`) next to its
logic in `lib/`:
- **probe** (23 routes) · **projects** (16) · **fluency** (10) — Taylor's three
- courses (11) · account (`me`, `my-sessions`, `session`: 19) · prompts (7) ·
  billing (Stripe checkout + webhook) · uploads · admin/ops — [ASSUMED], proposed
  2026-09-26, not yet ruled

**Doors** — every outside service enters through exactly ONE file, named after the
service (Taylor's call). Stations never touch a vendor SDK directly.
- `anthropic.js` — the model stream border (in progress: branch `model-stream-border`)
  plus `callModelWithTool`; `ocr` and `decompose-runner` still call the SDK directly
- `db.js` — Supabase (already mostly the only door, but 8,676 lines)
- `stripe.js` — today spread across server.js, db.js, ops-log
- `resend.js` — today spread across server.js, db.js, fluency-drill-deterministic, ops-alerts
- `instrument.js` — Sentry (already one place)

**Front door** — shared by every station, one place: auth (session → `req.user_id`),
the admin password check, the terms-acceptance gate, error handling, request logging.
Moving any route that checks login or payment is a mandatory stop: its gate gets
pinned by tests before it moves.

**Order:** finish the model-stream border → write the probe station's behavior
scenarios (from the pilot walk script in `v1/notes/pilot_hub.md`) → move the probe
routes out of server.js behind those scenarios → next station.

## Key Architecture Decisions

### Who is responsible for finishing a probe score (decided 2026-08-28, Taylor)

Read this before changing anything about the `probe_v2_scoring` phase. It is the one
place in the probe where "nothing happened" is a possible outcome, and where nothing
crashes to tell you.

**The shape of the problem, in plain terms.** When a learner finishes a scan, the
session is flipped into a "being scored" state and the scoring work runs inside that
same web request. The flip is a **claim** — it says *someone is working on this* — and
it exists so that a learner who clicks finish twice, or whose browser fires the end
signal twice, only ever pays for one report. That much always worked.

What did not work is the other half. If the thing holding the claim dies — the Scorer
fails every retry, or the server restarts mid-request, which a deploy during a class
does — the session keeps saying *someone is working on this* and nobody is. The
database function had a rule for exactly this ("a claim older than a minute may be
taken over"), but **no code ever invoked that rule**: the two endpoints that could
start scoring both refuse any session that is not still in progress. So the learner's
page polled for a result that no longer had an author, and got the waiting answer
forever. That is a student who finished the assignment and never got a report, with no
error anywhere.

**The decision: the learner's own polling is the recovery signal.** Their page is
already asking "is it ready yet?" every few seconds, and that question is also the best
available evidence that someone still wants this report. So the read endpoint now
notices a claim that has gone quiet for too long and starts the scoring again — without
making the learner wait on it, so the page keeps polling and picks the result up on a
later ask.

**Three things about that decision that are easy to get wrong later:**

- **"Too long" cannot be short.** The claim is only refreshed once the main scoring
  call returns, so a scoring attempt that retries a few times legitimately looks quiet
  for several minutes. Set the threshold under that and healthy sessions get scored
  twice, quietly, at real cost. The constant is `STALE_SCORING_MS` and it must stay
  above the worst-case retry chain — if the scoring step ever gets slower, this moves
  with it.
- **Retrying has to be capped, or it becomes a faucet.** A scoring failure marks the
  claim as free, which is precisely what makes it look recoverable — so a failure that
  will *always* happen (a broken payload, unpublished material) would otherwise be
  retried by the learner's own polling indefinitely. Recovery is limited to two
  attempts per session per server process, spaced out. Per session, not global, so one
  broken scan cannot starve a whole class.
- **It only helps a learner who is still watching.** This is the honest limit. The case
  that motivated the whole fix — a redeploy during a class — is also the case where
  students shrug and close the tab, and those sessions stay unfinished and invisible,
  which quietly leaves holes in the professor's class map. Closing that needs a
  startup sweep, which is tracked and deliberately not built yet.

**What this is NOT.** It is not a fix for load. Thirty students finishing at once was
measured and never contended: the claim is per-session, so a class holds thirty
independent claims that never touch each other. The risk was always one dead claim, not
many live ones.

### Probe lecture score — who computes the rollup (decided 2026-06-26, Scott)

Canonical contract for the Probe Scorer's numeric output. Agents working on the Probe pipeline should read this before touching `emit_reports` / `EMIT_REPORTS_TOOL`.

- The **Scorer** (Agent-4-for-probe) computes the lecture score — NOT the server. It emits `lecture_score` (0–100) as its **own explicit field** in the `emit_reports` tool output, alongside the per-principle `principle_gaps [{principle_id, score}]`. The number is structured data, not prose buried in a report.
- **Rollup = simple (unweighted) average** of the probed per-principle scores, rounded to the nearest whole number. Chosen deliberately so it is reproducible from `principle_gaps` for the exam-correlation validation (shared-todo #28), rather than the Scorer applying hidden professorial weighting.
- Provenance: shared-todo **#51** (Scott's ruling) → resolves the open decision in shared-todo **#27**. Implemented under the probe master-spec rework (gameplan flag `probe-master-rework-active`: `sessions.probe_lecture_score` + `EMIT_REPORTS_TOOL` schema).
- ⚠ **Spec reconciliation pending:** `notes/specs/probe_scoring_report_spec.md` still reads *"no numeric score is produced anywhere"* (its earlier no-score framing). That LOCKED spec needs a reviewed amendment to match this contract — do not treat the spec's no-score line as current.

### Who decides what a professor sees about a student (decided 2026-08-27, Taylor)

The single most consequential design decision in the probe, because the whole BYU pilot
rests on it. In one sentence: **the student decides, twice, and the professor decides
nothing.**

**Why it is built this way rather than the obvious way.** The obvious design — a
professor picks a privacy level when he publishes a scan — is the one Summit shipped
first, and it is the one that would have cost the most. A professor setting a sharing
level on students' behalf is one of four things that would take this pilot out of
"a tool students choose to use" and into an institutional deployment requiring BYU's
formal FERPA and security review, a data-processing agreement, and a "school official"
designation. None of those have been done, and the pilot is scoped precisely so they
are not needed. (`notes/legal/reviewed/08_Reynolds_Pilot_Understanding_draft.md` §2 lists
all four; `11_FERPA_non_involvement_checklist.md` is the standing re-check.) The
professor himself independently said it felt wrong: *"I can also choose the privacy, but
that is weird because I thought my students had to choose that."*

**The two student decisions, and why they are at different moments.**

1. **Who am I? — before the scan starts.** The start screen makes the learner choose a
   display name or deliberately stay anonymous, and will not open Begin until they
   answer. It is *before* because it is irreversible: the professor sees the name and
   the completion from the moment the scan starts, and no later choice takes that back.
2. **What do they see? — after the scan ends.** Three rungs on the report screen: *my
   gaps with my name*, *my gaps but not my name*, *just that I finished*. It is *after*
   because the learner can only judge what they would be sharing once they have read it —
   and because asking during the scan put a consent banner on top of the question.

The two are **independent**. Sharing your gaps and being named are separate decisions,
and the product never bundles them: an anonymous learner can share their specific gaps
and arrives on the roster as "Anonymous".

**How the mechanism survived the policy change.** The privacy ladder is unchanged:
`effective = min(material level, max(completion, student level))`. What changed is only
the *input* — every professor-created material is now pinned to the top of the ladder
(`PROF_MATERIAL_REPORT_MODE`, derived from `REPORT_MODE_ORDER` so a future rung cannot
leave the pin one short), so the material term can never bind. The `report_mode` column
and the `Math.min` were deliberately kept rather than deleted: pinning an input is cheap
and reversible, removing a privacy cap is neither.

**The two floors, which cannot be switched off, and are said out loud because of it:**

- **Completion is a floor.** A student who participated cannot drop below "the professor
  can see I took this." Telling them they can take it all back would be false.
- **`disclosed_mode` is write-once.** A student who began while the material disclosed
  less consented to less, and raising a ceiling must never reach back. Sessions locked at
  `none` stay invisible forever, even to the completion floor.

**The honest limit.** "Anonymous" means unnamed, not unlinkable — an anonymous learner is
still their own row, so in a small section they can be identified by elimination. The
5-student cohort gate on misconceptions is the mitigation for the sharpest version of
this. Summit does not claim otherwise to students, and the pilot understanding states it
to the professor.

**Where the copy lives.** The pre-begin notice is ONE ruled string (`DISCLOSURE_NOTICE`
in `lib/probe-v2.js`), mirrored in `public/probe.html` and pinned character-for-character
by a test, because a privacy sentence that drifts in one of three places is worse than no
sentence. The governing rule when copy and payload disagree: **the copy is the promise
and the payload is the bug.**

### Server exists to protect the API key
The browser cannot call Claude's API directly because that would expose the API key in frontend code. Anyone could scrape it and run up the bill. The server acts as a secure middleman — the API key lives on the server only.

**Why not a browser extension?** We considered it (upShift uses this approach with Gemini). But with Opus pricing, the risk of key exposure is too high. An extension stores the key in the browser where it can be found.

### Conversation history lives in browser memory (v1)
The full message history is stored in the browser's JavaScript memory. If the user refreshes the page, the conversation is lost. This is acceptable for the friends test — they don't expect persistence, and it keeps the architecture simple. Server-side persistence comes later.

### System prompt is loaded from a file on every request
The system prompt lives in `prompt.json`. The server reads it fresh on every API call. This means Scott can edit the prompt (via an admin page) and the next message from any user immediately uses the updated prompt — no server restart needed.

### Model: Opus first, optimize cost later
We're starting with Claude Opus (the most capable model) to validate that the product works. If the learning experience is good on Opus, we'll test whether cheaper models (Haiku, Gemini Flash) can replicate it. Starting cheap and discovering the product doesn't work leaves you unsure whether the idea is bad or the model is bad.

### Conversation Cap — Predictive, Char-Based (added 2026-04-22)

Long conversations eventually exceed Claude's context window. Summit handles this with a predictive auto-continue system split between client and server.

**Scott's bug that drove this fix:** earlier versions had a hard 100-message cap on the server. Long back-and-forth with short messages hit this cap BEFORE the client's auto-continue threshold (which measured chars, not message count). Users saw "Conversation too long. Please refresh" and had to restart from scratch. Root cause was a unit mismatch — client measured chars, server measured message count, they couldn't agree on when to trigger continuation.

**The fix (three parts):**

1. **Unified units.** Both client and server now measure in chars. Conversion to tokens happens exactly once, at the Anthropic boundary (`max_tokens × chars_per_token`). No unit drift possible.
2. **Predictive formula.** The client's `shouldAutoContinue` check budgets the worst-case response size (`max_response_chars = 12,288`) before sending. A tipover exchange (current at 89%, next send + response pushes to 105%) auto-continues *before* the send — so the server never rejects mid-flight.
3. **Server reports its own context size.** The `/api/chat` `done` SSE event includes `server_side_context_chars` (size of system prompt + uploaded files). Client uses this in its predictive formula to factor in stuff it can't see directly.

**Safety math:**
- Anthropic context window: 200,000 tokens
- Conservative char-to-token ratio: 3 (accounts for token-dense content like emoji, code, non-English)
- Server cap: 500,000 chars (= 33k tokens of headroom below Anthropic's limit)
- Empirically verified by `tests/live_verify.sh` (Test K) — rerun when cap changes; costs ~$0.20 per run

**Load-bearing files and invariants:**
- `public/auto-continue.js` — pure functions. Unit-tested in `tests/unit/should-auto-continue.test.js`.
- `server.js` CAP CONFIGURATION block — constants that MUST NOT drift from `index.html` equivalents. Future work: `/api/config` endpoint so client reads live values from server.
- `/api/chat` done event — must always include `server_side_context_chars` and `total_chars_used`. Client depends on these for its predictive formula.
- Express body-parser limit is set to 2mb — must exceed the char cap so legit conversations aren't rejected at the HTTP layer before our app logic runs.

**What the user sees when the cap fires anyway** (shouldn't happen with the predictive check, but defensively):
- Error bubble with the cap message
- "Continue in a new session" button appears below the error
- Clicking it triggers `autoContinueSession()` which generates a summary and starts fresh

### Hosting: Railway or Render
We need the server running 24/7 so friends can use it anytime. Localhost (Taylor's laptop) won't work — it goes down when the laptop sleeps. Railway and Render are simple Node.js hosting platforms: push code, get a URL, server runs continuously. Free/cheap tiers are sufficient for 5 test users. Hosting cost is negligible compared to API costs.

## Cost Model

See `summit/api_cost_estimates.md` for detailed pricing. Summary:
- Opus: ~$1-5 per 30-minute session
- For 5 friends testing over a few weeks: estimated $15-75 total
- This is a validation cost, not an ongoing operating cost

## Feedback Collection (Testing Phase)

For the 5-10 user testing round, the goal isn't rigorous learning outcome measurement — it's product polish and finding out whether people voluntarily come back. Rigorous learning validation happens later in a principal-agent setting (a professor running it with their students).

### Two layers of data

**Layer 1: Silent behavioral tracking (the real signal)**
The core metric is *voluntary return usage*. If people come back to a tool that's intentionally harder than ChatGPT, that means something. Tracked automatically with no user effort:

- Session count per user (core metric)
- Session duration and message count
- Did they click "Finished" or just close the tab?
- What subject / material they were studying (pulled from first message or explicit tag)
- Time of day and day of week

**Layer 2: One-question post-session pulse**
After the session summary appears, show ONE rotating question with 3 tap-to-answer options. No forms, no text fields (optional comment only). Rotating questions keep it fresh and cover different angles over time:

- "Did this help you understand the material better?" → yes / somewhat / no
- "How did this compare to just using ChatGPT?" → better / same / worse
- "Would you use this again for this subject?" → yes / maybe / no

### Why this design

- **Why not a Google Form?** Separate step = people won't do it. Baking one question into the end-of-session flow gets near-100% response rate with zero friction.
- **Why only one question?** With 5-10 testers, survey data isn't statistically meaningful anyway. One question gives a directional signal. The real data is in Layer 1.
- **Why track behavior over self-report?** The gap between what people say and what they do is the most valuable data point. Someone who says "yeah it was cool" but never opens it again tells you more than any survey answer.

### Storage
- Behavioral events → append to a CSV or simple SQLite DB on the server (similar pattern to existing `audit-log.csv`)
- Pulse responses → same store, tagged by session ID
- Each tester gets a simple identifier (no full auth) so we can track return visits

### What comes later (professor phase)
Pre/post assessments, control groups, structured learning outcome measurement. That's a different system for a different stage. Don't build it yet.

---

## What's NOT in v1

- Auth / user accounts
- Session persistence across page refreshes
- Understanding scores stored in a database
- Principal (teacher) dashboard
- Source material upload / Canvas integration
- A/B testing between models
- Watchdog agent for drift detection (testing whether system prompt re-injection alone solves drift first)
