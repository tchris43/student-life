# CM-07 · Jev door behind the AI gateway, with a mock
Status: **done** (a572dc0) · Depends: — · Type: new module
- Why: the interviewer's judgments come from one place that tests can replace and ops can watch.
- Today: Jev is called only from the prototype (`jevAsk`, [`template.html:361`](../../../prototype/interview/template.html#L361)) through the local MCP server ([`tools/jev-mcp/server.js`](../../../tools/jev-mcp/server.js), `evaluate` at [`:42`](../../../tools/jev-mcp/server.js#L42)), with a Claude stand-in when it's unreachable. The codebase's model calls all go through [`lib/ai-gateway.js`](../../../lib/ai-gateway.js) (`streamModel` [`:264`](../../../lib/ai-gateway.js#L264), `callModelWithTool` [`:388`](../../../lib/ai-gateway.js#L388)); there is no Jev door.
- RULING NEEDED: What may Jev receive about a student, and what must TypeSafe tell us about retention before a real student's messages go to it? **Ruling:** stage, chat history, problem and code only, never identity; school-vendor students may still use Jev; not gated on research consent; TypeSafe's retention answer not required yet (#152, #153).
  <details><summary>Claude's earlier take (open only after you've proposed)</summary>what Jev may receive. Rec: problem + transcript, no names/ids; TypeSafe retention answered before CM-23.</details>
- Interface: Taylor writes `jevAsk(questions, state)`'s shape. The key is `TYPESAFE_API_KEY` in `.env` and Render, never in source.
- Tests: Taylor writes. Suggested: "given the mock, then typed answers come back in Jev's format"; "given Jev times out, then the turn fails loud, never a silent Claude fallback" (#117 pattern).
- Files (likely): [`lib/ai-gateway.js`](../../../lib/ai-gateway.js), `lib/jev.js` (guess), `tests/unit/jev-door.test.js` (guess)
- Done when: mock and real call share one border; the three border questions answered (format change, runs twice, what the fake can't send).
- Measure: Jev latency per decision (play-test 1: ~290 ms) and cost per call.

## Prompt to start this ticket

Paste into a fresh Claude Code session at the repo root:

```
Work ticket CM-07: summit/v1/docs/challenge-mode-tickets/ring-1-one-interview-turn/06-CM-07-jev-door-behind-the-ai-gateway-with-a-mock.md. Read it, then summit/v1/docs/challenge-mode-tickets/SETUP.md (tools, rulings, code map, commands; don't re-look-up what it already says), then summit/v1/CLAUDE.md, then every file named under "Today" and "Files". Don't touch anything outside the ticket's files.
First, in under 150 words: what the code does today at the places the ticket names, and whether the ticket's "Today" line is still accurate.
1. Turn the ticket's RULING NEEDED into a think-it-through brief: the situation, what's causing it, then 2-4 questions that decide it. No options, no recommendation, and don't open the ticket's "Claude's earlier take". Stop. I propose a ruling and why; you critique it (what holds, the strongest objection, a concrete failure case, and what you'd pick if different), then I make the final call.
2. Give me 2-4 questions to think about for the interface in A Philosophy of Software Design terms (what to hide, what could leak, what a caller would have to know). No options, no recommendation. Stop. I propose the interface and the test names; you critique them, then I revise before anything is built.
3. After I write them: you write the test bodies, run them, and show me each fails for the right reason before writing any code.
4. Then implement, run only the affected tests, list red flags with line references, and ask me to predict the diff before you show it.
Cite ruling ids from the rulings table (shared-todos). When done, set the ticket's Status to done with the commit hash, and in the index.
```

_Ring 1: one interview turn, step 6 of 11. Index: docs/challenge-mode-tickets/README.md._
