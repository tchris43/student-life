# Summit Review Topics — dogfood + comprehension + interview prep

**Purpose:** topics to use Summit on as the learner. Three goals stacked:
1. **Dogfood Summit** on real technical material — generate session transcripts that double as Bean-demo assets, observe the pedagogy in non-toy use.
2. **Deepen comprehension** of code Taylor has shallow understanding of — areas where today's cold-reads exposed gaps.
3. **Interview prep** — internalize concepts likely to come up in technical interviews (BYU CS internships + future SWE roles).

**Created:** 2026-05-05.

**How to use this file:** pick a topic, do a 30-45 min Summit session, take notes during AND after on (a) what you learned, (b) where Summit's pedagogy worked / didn't. The "didn't" cases are pre-pilot product feedback. Don't burn a session on a topic where you already have deep understanding — Summit's pedagogy needs a real ceiling to find.

**Calibration on session length:**
- **S (~20 min):** narrow concept, one principle hierarchy
- **M (~30-45 min):** typical session, multiple sub-principles
- **L (~60+ min):** deep topic, may need multi-session course-mode (when course mode lands)

---

## Tier 1 — From today's work (highest leverage, all three goals at once)

These hit goals 1+2+3 simultaneously. Topics surfaced from today's cold-reads where you flagged "not sure" or where the gap closed quickly but the concept is interview-relevant. Each has a real ceiling for Summit to find.

| # | Topic | Why worth exploring | Session length |
|---|---|---|---|
| 1 | **JSON Schema mechanics in depth** | `additionalProperties: false`, `oneOf` vs union types, `if/then/else` vs separate `if/then` clauses, `const` semantics. Today you internalized the "what" — Summit can dig into the "why this design over alternatives" + the parts you skimmed (regex `pattern`, `format` validators, `dependencies`, draft-07 vs newer drafts). Interview-relevant: backend/API roles ask schema design questions constantly. | M |
| 2 | **Anthropic prompt caching mechanics** | You "got the benefits but not what caching does" today. Summit can walk through: what Anthropic actually stores server-side, the hash-based lookup, ephemeral vs persistent tiers, the 1024-token minimum, cache_control placement rules, why the array-form `system` parameter is what unlocks it. Doubles as Anthropic-API expertise (relevant to any role using LLMs). | M |
| 3 | **Anthropic tool-use full mechanics** | We covered `tool_choice` today but only at the surface. Deeper: what `auto`/`any`/`tool`/`none` actually do under the hood, how tool-use response shapes work across non-Anthropic SDKs (OpenAI, Vertex, Bedrock), why structured-output approaches differ, JSON mode vs tool-use vs function calling. **Highly interview-relevant** for any AI-adjacent role. | M-L |
| 4 | **JS nullish coalescing (`??`) + truthiness deep dive** | Today's `??` vs `\|\|` distinction was a small gap. Summit can deepen: full truthy/falsy table, `??=` and `?.`, how this changed JS semantics, when you'd ever WANT `\|\|` over `??`. **Classic interview gotcha** — comes up in code reviews and trick questions constantly. | S |
| 5 | **Server-Sent Events (SSE) protocol mechanics** | How SSE actually works under the hood: `text/event-stream` MIME, the `data:` line format, the empty-line delimiter, reconnection semantics with `Last-Event-ID`, why SSE vs WebSockets for unidirectional streaming. You wrote the consumer code but the protocol itself is fuzzy. Interview-relevant for any role touching real-time web. | M |
| 6 | **`require.main === module` + Node module system** | You cold-read this today as Recap mode but said "I'm not sure when we'd want library mode" — sign of shallow grasp. Summit can deepen: CommonJS vs ESM, how `require` resolves modules, circular dependencies, why this pattern matters for testability. Interview-relevant for any Node role. | S-M |
| 7 | **Express middleware deep dive** | `(req, res, next)` signature, middleware chaining, error-handling middleware, app-level vs route-level vs route-specific, when to write your own vs use a library. Cold-read referenced but never deeply understood. **Backend interview classic.** | M |
| 8 | **Streaming in Node — ReadableStream + async iteration** | Why `messages.stream()` hangs in Express 5 on Node 24 (the workaround comment in callModel). Streams 101→201: pull vs push, backpressure, `for await...of` semantics, how Anthropic SDK's stream interacts with Express's response writer. **Differentiates senior from junior** in JS interviews. | M-L |

## Tier 2 — Adjacent technical depth (codebase-relevant + interview-helpful)

These are areas in the codebase you haven't cold-read yet (queued debt) where Summit can serve as pre-cold-read prep — you'll learn the *concept* before reading the specific implementation, which makes the cold-read more efficient when you get to it.

| # | Topic | Why worth exploring | Session length |
|---|---|---|---|
| 9 | **Rate limiting algorithms** | `express-rate-limit` is in the codebase but you've never deeply understood the algorithms (token bucket, leaky bucket, fixed window, sliding window, sliding log). When server.js cold-read resumes, the rate-limiting section will be much faster. **Interview-classic system design topic.** | M |
| 10 | **CORS mechanics** | `Access-Control-Allow-*` headers, preflight requests, `OPTIONS`, why CORS is browser-enforced only, when you need credentials mode. The codebase has a CORS section but you've internalized "it works" not "why." Comes up in any web-role interview. | S-M |
| 11 | **Path traversal + filename sanitization** | `isValidSessionId` validates IDs to prevent attacks. Summit can deepen: how path traversal works, common attack patterns (`../`, null bytes, encoded variants), defense layers, when allowlist beats blocklist. **Security-flavored interview topic** — increasingly common. | S-M |
| 12 | **Multer + multipart file uploads** | Codebase has multer for /api/upload but you don't fully understand multipart parsing. Summit can cover the wire protocol (boundaries, content-disposition), security concerns (file-type sniffing vs trusting MIME), why you'd use disk vs memory storage. Backend interview-relevant. | M |
| 13 | **PostgreSQL fundamentals (Supabase context)** | Migration in flight uses Supabase = Postgres + RLS. Summit can cover: indexes, query planning, transactions, JSONB, why pgvector matters for RAG. **Crucial for backend roles.** | L |
| 14 | **HTTP fundamentals refresh** | Methods, status codes, headers, idempotency, caching headers (Cache-Control, ETag), connection reuse. Surfaces in code constantly; deserves a focused session. **Universally interview-relevant.** | M |

## Tier 3 — Pure interview prep (lower Summit-product-test value, but interview-ready)

These are interview classics that aren't directly in the codebase. Summit can still help, but the pedagogy fit is less perfect because the codebase doesn't ground them. Worth doing once Tier 1+2 are exhausted.

| # | Topic | Why worth exploring | Session length |
|---|---|---|---|
| 15 | **JavaScript closures — full depth** | Lexical scoping, the canonical "loop-counter closures" gotcha, common closure use cases (IIFEs, partial application, private state). The mock data in your callModelWithTool already uses closures as the example topic — fitting for Summit. **Top-3 most-asked JS interview topic.** | M |
| 16 | **Async/await + event loop + microtasks** | Promise resolution order, why `setTimeout` vs `queueMicrotask` ordering matters, async stack traces, the difference between `Promise.then` and `await`. **Constant interview question.** | M-L |
| 17 | **JS prototype chain + class semantics** | `Object.create`, `__proto__`, ES6 class is sugar over prototypes, mixins, why `instanceof` works the way it does. Interview-classic. | M |
| 18 | **Big-O on common operations** | Map/Set get/set, Array methods (`indexOf`, `splice`, `unshift`), object property access, sort algorithms. **Asked in nearly every interview.** | M |
| 19 | **Common data structures interview prep** | Hash table, set, tree (binary, BST, balanced), heap, graph. Recognize which to reach for given a problem. | L (multi-session) |
| 20 | **System design — designing a chat-streaming service** | Summit-shaped problem reframed as a system design question. Cover: state, scaling, persistence, real-time, security. **Forces you to articulate Summit's architecture from first principles.** Could double as Bean-demo prep. | L |
| 21 | **Authentication patterns** | Session cookies vs JWT vs OAuth. The Supabase migration will involve auth eventually. **Interview-asked constantly.** | M |
| 22 | **SQL injection + parameterized queries** | Why string interpolation in queries is dangerous, how parameterization works, how Supabase client protects you (and where it doesn't). Security interview classic. | S-M |

---

## Notes on running these as Summit sessions

- **Don't pick a topic you ALREADY know deeply.** Summit's pedagogy needs a real ceiling. If you've memorized closures and could teach them, pick something else. The whole point is Summit finds where your understanding ends.
- **Pick a topic you half-know.** That's where ceilings exist and where Summit's "find your ceiling and push past it" loop has the most room to work.
- **Take notes during the session, not just after.** The pedagogy moments where it works AND where it doesn't are the most valuable signal for the product. If a session feels like Summit is *teaching* (good) vs *quizzing* (less good for early sessions), that's data.
- **End each session with a "what would I tell a hostile interviewer about this topic in 5 min?" check** — the defend-check from CLAUDE.md. If you can't, the session didn't fully land; queue a re-read of your notes.
- **Topics 1-8 are the highest leverage — start there.** They serve all three goals at once. Tiers 2 and 3 are good once you've burned through Tier 1.
- **Track session quality observations in `summit/v1/notes/dogfood_observations.md`** (create if needed) — pre-pilot product feedback is gold for the Bean demo.

---

## Maintenance

When a topic gets covered in a Summit session, mark it ✓ here with the session date + a one-line "outcome" (learned the missing piece / hit Summit limitation / converted to Bean demo asset). When new topics surface from cold-reads or interview prep, add them at the end of the appropriate tier. This file is alive — should grow and shrink as needs evolve.
