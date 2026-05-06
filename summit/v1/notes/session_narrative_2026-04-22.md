# Session narrative — 2026-04-22 (for interviews)

A writeup of the session-too-long bug fix for retelling in interviews. Pull the parts that fit the question; don't recite the whole thing.

## Headline

Fixed a production bug affecting real users, shipped a regression test that pins it, and verified the fix empirically against a paid external API — all in one session.

## The bug

Summit AI is a Socratic tutoring tool I'm building. Two users — including my cofounder — independently hit the same error mid-session: "Conversation too long. Please refresh and start a new session." They'd lose their entire learning context and have to restart from zero.

## The wrong fix I was tempted to make

The obvious move was to raise the message-count limit, or add a client-side check. A bandaid. I caught myself heading that direction and asked: what's the actual root cause?

## Root cause — a unit mismatch

The client measured conversation size in **characters**. The server measured it in **message count**. They couldn't agree on when to trigger auto-continuation. Short back-and-forth exchanges racked up 100 messages (server's cap) while staying well under the client's character threshold. Two caps, two units, no synchronization.

This is worth naming: it wasn't a *bug in a function*. It was a *bug in an architecture*. The function logic was fine; the contract between layers was wrong.

## The fix — unify units, make the check predictive

Two moves:

1. **Unify on chars across client and server.** Convert to tokens only at the Anthropic API boundary. One unit, one source of truth.
2. **Make the auto-continue check predictive.** Include `max_response_chars` (worst-case reply size) in the pre-send budget. Prevents a "tipover race" where a conversation at 89% of cap sends a message, gets a reply, and lands at 105% — meaning the NEXT message gets rejected.

The predictive check guarantees no single exchange can overflow the cap even in the worst case. That's the architectural insight.

## TDD discipline — tests before the fix

I wrote the tests FIRST, watched them fail for the right reason, then wrote the fix. This sounds textbook, but my first instinct was "write the fix, then add tests." Forcing tests-first caught one case I hadn't thought of: a whitespace-only summary edge case in the continuation-state builder.

## Empirical verification against real Anthropic

Char-to-token ratios vary by content: plain English is ~4:1, but emoji/code/non-English can drop to 3:1 or denser. I set the cap at 500k chars (using 3:1 conservative ratio) with ~33k tokens of headroom under Anthropic's 200k context window. To verify this empirically rather than just trusting the math, I built a live-verification test that sends a near-cap conversation to the real Anthropic API. Costs ~$0.20 per run, excluded from the default deploy gate, run manually before cap changes.

## What I built around the fix

- A 14-test deploy gate that blocks regressions (server integration tests via curl, client unit tests via Node's built-in test runner)
- Mock-mode SSE path in the server so tests don't depend on paid API calls in CI
- Pure client-side functions (`shouldAutoContinue`, `buildContinuationState`) extracted from inline UI code so they could be unit-tested without a browser
- Architecture documentation in `detailedREADME.md`, 8 symptom→cause entries in `DEBUGGING.md`
- Process rules ("harness") in `CLAUDE.md` to prevent AI-written code from silently degrading over time

## Bugs I found as side effects

- Express body-parser's default limit is 100KB — smaller than the char cap. Legit long conversations would have hit this before reaching my cap check. Fixed preemptively.
- Whitespace-only summary handling was broken in the continuation builder. Found through systematic pre-debugging review — a form of code review applied to the just-written code.

## Process lessons — why this session was unusually effective

The most valuable moves weren't technical. They were questions I asked my AI pair-programmer that I would normally skip:

- **"Why this approach over that one?"** — Three times in this session, asking this surfaced that the suggested fix was *pragmatic* rather than *principled*. Each time, choosing the principled path paid off within hours.
- **"Is this process step actually necessary if we have tests?"** — Led to discovering that systematic pre-debugging review found a bug tests alone wouldn't have caught.
- **"How should we verify this empirically?"** — Led to building the live-verification test instead of trusting the math. Math can be sloppy; production can't be.

Tools don't replace judgment. They amplify it, including the sloppy parts. Process discipline is how you keep the amplification pointed the right direction.

## Concrete artifacts produced

- 1 commit: `cfedc8b fix session-too-long bug with predictive char-based cap`
- 15 files changed (1,065 insertions, 58 deletions)
- 14 regression tests (all green)
- 1 live-verification test (passed against real Anthropic, $0.20 cost)
- Architecture + debugging documentation updates
- Harness process improvements (TDD rule, oversight policy, edge-case checklist, pre-debugging walkthrough refinement)

## Talking points by interview type

- **Technical depth:** root cause analysis (unit mismatch as architectural bug), predictive formula design, char-to-token ratio reasoning, empirical verification vs. theoretical proof.
- **Process/engineering maturity:** TDD discipline, deploy gates, live verification as a separate test tier, harness prevention of AI-written code decay.
- **Collaboration with AI tools:** "tools amplify judgment including the sloppy parts" — pushback as signal, pragmatic vs principled as a real distinction, systematic review finds bugs tests don't cover.
- **Founder-y:** solo-founder capacity management, process that scales with stakes (full harness for load-bearing code, minimal process for copy tweaks), empirical cost ($0.20) of real-API verification vs. cost of a user hitting the bug.
