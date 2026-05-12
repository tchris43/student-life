# Three-agent design — phase-aware /api/chat

Outline drafted by Taylor in Slot 2 (Drive) on 2026-05-11. Implementation in Slot 4 (Watch) follows directly from this file.

Locked decisions (from earlier in conversation): Option A (synthesis between user messages, no auto-continue), tool-call end_intake signal, single `/api/chat` route (no v2 split), Ajv validation on A2 output included, prompt files at `summit/v1/prompts/agent[1|2|3].md`, schema migration adds `phase` + `gameplan` columns to `sessions`. Per-agent legibility plan (per `three_agent_architecture_taylor_notes.md` §"Tests and legibility per agent") = tag each message with its agent in the `messages` table; gameplan + synthesis timing on the `sessions` row.

---

## 0. Schema migration (plumbing — filled by Claude from Taylor's decision on agent legibility)

Run this in Supabase BEFORE Slot 4 implementation. Adds the five columns the phase-aware handler needs.

```sql
ALTER TABLE sessions
  ADD COLUMN phase text NOT NULL DEFAULT 'intake'
    CHECK (phase IN ('intake', 'loop')),
  ADD COLUMN gameplan jsonb,
  ADD COLUMN synthesis_duration_ms int;

ALTER TABLE messages
  ADD COLUMN agent text
    CHECK (agent IN ('agent1', 'agent3')),
  ADD COLUMN intake_phase text;
```

**Per-column rationale:**
- `sessions.phase` — load-bearing state for the phase-aware branch. CHECK constraint pins valid values; typo like `'looop'` rejected at write-time. Defaults to `'intake'` for new sessions AND for the 42 historical rows (§8 covers what to do with those).
- `sessions.gameplan` — A2's full output, stored once at the intake→loop transition. Nullable while in intake. jsonb so we can query/filter on individual fields later (e.g. "show me all sessions where posture=drill").
- `sessions.synthesis_duration_ms` — satisfies the architecture notes' "Log timing: how long synthesis took" requirement. Used by admin viewer + future profiling.
- `messages.agent` — tags each NEW message as `agent1` or `agent3`. NULLABLE so the historical 42 sessions' messages don't violate the constraint (NULL = legacy, pre-3-agent message). Admin viewer will filter/group by this column.
- `messages.intake_phase` — A1-only sub-phase tag (`priming` / `surfacing_domain` / `finding_ceiling` / `zero_knowledge_protocol`). NULL for agent3 messages and legacy messages. Optional even for A1 messages — only populate if A1's prompt outputs a phase signal.

**Open question for Slot 4 implementation:** does A1's prompt emit a sub-phase signal? If not, leave `intake_phase` NULL on all A1 messages until we add that capability.

---

## 1. State machine

- Phases: `intake`, `loop`. That's it because synthesis will just happen and then move on.
- What triggers `intake → loop`? Agent 1 determines based on its prompt when it should call end_intake tool which triggers the synthesis to happen and then the loop will follow immediately after the synthesis finishes and the next message is sent from the user.
- What triggers `loop → ???` For now, the loop doesn't ever transition. However we will later add the scoring in which will need the loop to end. This will either be done by agent 3 deciding when the session is done, or letting the user just click 'finished'
- Initial phase for a brand-new session? Intake
- Initial phase for an existing pre-3-agent session in the DB (the historical 42 rows)? They default to `'intake'` from the migration. In practice no one re-opens these — they're effectively dead. No special handling needed. (Note: marking them `'loop'` would actually be worse because they have NO gameplan stored, so A3 would error.)

## 2. Request body shape

- What fields does the client send today on `/api/chat`? it sends conversation history, sessionId, consent, and testerName
- What new fields (if any) does it need to send for the 3-agent flow? I don't think it needs to send any because the server will take care of figuring out what phase it is in and reading the gameplan and deciding how to respond.
- Anything that comes OUT of the request body? (i.e., things v1 sent that v2 doesn't need.) I don't think so.

## 3. Phase-aware /api/chat handler — flow per phase

### When phase = intake

- Which prompt is loaded? Agent 1 prompt (`summit/v1/prompts/agent1.md`).
- Which tool(s) are attached to the Anthropic call? `end_intake` tool only (no `tool_choice` — A1 decides when to call it).
- What does the stream look like to the client (SSE event shape)? Same as today — token events stream A1's response text. Anthropic SDK also exposes `content_block_start` / `content_block_delta` events for `tool_use` blocks alongside the text content; the existing SSE consumption loop already handles content_block events, so when A1 emits the `end_intake` tool_use, the SDK delivers it through the same stream we already process.
- After A1's stream completes — what does the server check, and in what order?
  1. Check `stop_reason` on the final Anthropic message.
  2. If `stop_reason === 'tool_use'` AND a `tool_use` content block exists with `name === 'end_intake'` → take the synthesis path (see §4).
  3. Otherwise → close SSE `done` normally (A1 is still mid-intake; no transition).
- If `end_intake` was emitted, what runs next, in order? Synthesis (see §4 — full sequence).
- If `end_intake` was NOT emitted, what happens? (i.e., normal A1 turn that continues intake.) Server closes SSE `done` event as today. Phase stays `'intake'`. Next user message hits this same branch again. A1 keeps going until it decides intake is done.

### When phase = loop

- Which prompt is loaded? Agent 3 prompt (`summit/v1/prompts/agent3.md`).
- How is the gameplan made available to A3? Storage and injection are two distinct things, both happen:
  - **Storage (persistence):** `sessions.gameplan` jsonb column. Source of truth. Written once at the intake→loop transition (see §4). Never mutated after.
  - **Injection (runtime):** every A3 call reads gameplan from DB and appends to A3's system prompt as stringified JSON with sentinel markers (mirrors the file-append pattern at `server.js:718-729`). See §5 for exact format.
  - Future (principal-created course gameplans): Agent 2 will read a pre-built gameplan from the DB and construct the per-session slice. Same storage column, different writer. Out of scope for v1.
- Any tools attached? None for v1. Future: `end_session` tool that A3 can call to trigger scoring. Deferred — not blocking this build.
- Anything else different from v1's chat handler? No. After loading A3's prompt + injecting gameplan, the rest of the flow (file append, char-cap, image attach, SSE) is identical to today.

## 4. End-intake handler / synthesis flow

**Locked: Option A (separate A2 call).** A1 emits `end_intake` as a signal. Server detects it after A1's stream ends, then makes a SEPARATE Anthropic call with A2's prompt + `produce_gameplan` tool to generate the structured Gameplan.

When `end_intake` tool_use fires in A1's stream (sequence after `stop_reason === 'tool_use'` with name `end_intake`):
  1. **Record synthesis start time** (`Date.now()` — for `synthesis_duration_ms`).
  2. **Call Anthropic** via `callModelWithTool(systemPrompt_agent2, intakeMessages, getGameplanTool())`. `tool_choice: { type: 'tool', name: 'produce_gameplan' }` forces tool use (already wired in `callModelWithTool`). Pass the full intake transcript as `messages`.
  3. **Extract the gameplan** from the response's `tool_use` block's `input` field.
  4. **Validate** gameplan with Ajv against `schemas/gameplan.json` (see §6). If validation fails → retry once. If retry fails → error path (§7).
  5. **Compute** `synthesis_duration_ms = Date.now() - startTime`.
  6. **Atomically write** `sessions.gameplan = gameplan`, `sessions.phase = 'loop'`, `sessions.synthesis_duration_ms = duration` (single UPDATE — all three columns in one query).
  7. **Send SSE `done` event** with whatever metadata the client needs (token totals, etc. — same shape as today).

- Where does the gameplan get stored? `sessions.gameplan` jsonb column (per §0 schema migration).
- Where does the phase update happen? Step 6 above — same UPDATE that writes the gameplan, atomically.
- Order of operations: A1 stream ends → detect end_intake → A2 call → validate → write to DB → SSE done.
- Does the client see anything indicating synthesis happened? For v1: a loading message during the synthesis delay (~1-3 sec). UI nicety like a hiker climbing the mountain — deferred polish. Plain words for now ("Putting together a plan…" or similar). Server can signal this via a custom SSE event (e.g. `{ type: 'synthesizing' }`) right before the A2 call starts, so the client knows to show the loader.

## 5. Gameplan injection into A3

- Format: **stringified JSON** (`JSON.stringify(gameplan)`). Not the schema — the schema describes shape; the gameplan is the filled-in instance with real values for THIS session.
- Position: appended to A3's system prompt with sentinel markers, mirroring the file-append pattern at `server.js:718-729`. Concrete shape:
  ```
  <A3 system prompt from prompts/agent3.md>

  --- GAMEPLAN ---
  {"schema_version":"1.0.0","mode":"standalone","course_id":null,"topic":"…","ceiling":"…", …}
  --- END OF GAMEPLAN ---
  ```
- Does A3's prompt reference specific gameplan fields by name? Likely yes — Scott's A3 prompt will probably instruct A3 to read `ceiling`, `posture`, `principle_hierarchy`, etc. directly by name. Open for Scott to confirm; flag in §"Open questions for Scott."
- Anything dynamic / templated, or just stringified JSON? Stringified JSON. Reasons: (a) keeps the schema as single source of truth — no parallel "prose template" drift, (b) easy to test — diffs are easy to read, (c) Scott can reference field names directly in A3's prompt. If A3 has trouble reading JSON in real testing, switch to a prose-templated form later — straightforward refactor.

## 6. Ajv validation on A2 output

- When does validation run? Immediately after A2 returns, **BEFORE** the DB write AND **BEFORE** the phase transition. Order in §4: extract gameplan from tool_use → validate → if valid, atomically write + transition → if invalid, error path.
- What schema is it validated against? `summit/v1/schemas/gameplan.json` (the same schema A2 was constrained by via `tool_choice`).
- Why double-validate (since `tool_choice` already constrains output)? `tool_choice` forces the model to USE the tool, but the input the model produces can technically be missing required fields, have wrong types, etc. Anthropic's `tool_choice` is a "must use this tool" hint, not a strict input validator. Ajv is the second layer of defense.
- What happens if validation fails? Retry A2 once with the same input (intake transcript). If second attempt also fails Ajv → surface error to user ("Could not synthesize a plan — please continue the conversation"), leave `phase = 'intake'`, don't store the invalid gameplan. Logged for review.
- What happens if validation passes but the gameplan is "bad" in a way the schema doesn't catch (semantic invalidity — e.g. ceiling field is filled but with garbage text)? Out of scope. Can't catch semantically without another LLM. Defer — surface in real testing if it becomes a problem, then consider a second validator pass with a critic agent.

## 7. Error semantics

For each failure mode, what should happen?

- **A1 mid-stream error (Anthropic call drops mid-response):** silent retry once. If retry fails, surface error to user: "Error from model provider — please try again." Phase stays `'intake'`.
- **A2 returns invalid tool_use (Anthropic returns text instead of a tool call):** rare given `tool_choice` forces tool use. Retry A2 once with the same input. If second attempt also fails → surface error to user: "Could not synthesize a plan — please continue the conversation." Phase stays `'intake'`. (Same handling as Ajv-fail; consolidate in code as "synthesis failed.")
- **A2 Ajv validation fails:** same as above. Retry once, then fail-to-user. Phase stays `'intake'`.
- **A2 Anthropic call fails (timeout, 500, etc.):** standard retry pattern — silent retry once, then user-visible "Error from model provider." Phase stays `'intake'`. Gameplan not stored (next attempt regenerates).
- **DB write fails AFTER A2 succeeded** (gameplan was generated but couldn't be stored): retry the DB write 3x with exponential backoff (e.g. 100ms, 500ms, 2s). If all 3 fail → surface critical error to user: "Could not save your session — please try again." Phase stays `'intake'`. Gameplan in memory is lost — next attempt regenerates. **Rare in practice but the right default is "fail loud, don't pretend it worked."**
- **Phase update succeeds but client never receives the response (network drop):** no special handling needed. Server-side state is consistent (phase=loop, gameplan stored). When the client reconnects and sends the next /api/chat message, server reads phase=loop, A3 runs normally. Standard recovery — intake transcript preserved, gameplan stored, just a normal resumption.

## 8. Backward-compat with existing sessions

- The 42 existing pre-3-agent rows in `sessions` — what happens when they hit the new /api/chat?
  - Default phase from migration is `intake` → does that cause weird behavior on a session that already had 50 turns under v1?
  - Should we ignore phase for sessions created before 2026-05-11?
  - Other approach? Let's not worry too much about this section

## 9. v1 cutover

- Rip out single-agent code now (delete `prompt.md` references, etc.)?
- Leave v1 code paths in place as dead code until we verify v2 works? I like this
- What's the test that says "v2 works, safe to rip v1"? Just use it a few times and go off of our feeling

## 10. Pseudocode

The actual handler shape. Pseudocode + comments. Just enough that I can implement it directly from this.

```js
POST /api/chat handler:

  // 1. Shared prep (runs every request, regardless of phase) — §1-7 from cold-read
  validateMessageSequence(messages)            // §2 cold-read: non-empty, user-first, alternating
  const inputChars = sumChars(messages)
  if (sessionHasImages(sessionId))
    attachImagesToFirstMessage(messages, sessionId)
  if (inputChars + MAX_RESPONSE_CHARS > SERVER_CAP_CHARS)
    return res.status(400).json({ error: 'too long' })
  openSSE(res)                                  // SSE headers + flushHeaders

  // 2. Phase-aware branch
  const session = await db.getSession(sessionId)
  const phase = session?.phase ?? 'intake'

  // Per-admin draft override (Option B): if the admin cookie matches a draft
  // in the in-memory `drafts` Map, that draft replaces WHICHEVER visible-agent
  // prompt is loaded this turn (A1 for intake, A3 for loop). A2's synthesis
  // prompt is NOT overridable — admin iterates A2 by editing prompts/agent2.md.
  function loadAgentPrompt(phaseName) {
    const draftId = getDraftIdFromCookie(req)
    if (draftId && drafts.has(draftId)) return drafts.get(draftId).prompt
    return loadPrompt(phaseName === 'intake' ? 'agent1.md' : 'agent3.md')
  }

  if (phase === 'intake') {
    // INTAKE branch — A1 conversational turn
    const systemPrompt = loadAgentPrompt('intake')
    const a1Response = await streamAnthropic({
      systemPrompt,
      messages,
      tools: [getEndIntakeTool()],
      // NOTE: no tool_choice — A1 decides when to emit end_intake.
      // Forcing tool_use would make A1 call end_intake immediately, defeating intake.
    })
    // (during streamAnthropic, token + tool_use blocks are forwarded to client via SSE)

    if (a1Response.stop_reason === 'tool_use' &&
        hasToolUse(a1Response, 'end_intake')) {

      // SYNTHESIS PATH (see §4)
      sendSSE(res, { type: 'synthesizing' })     // client shows loader

      const synthesisStart = Date.now()
      let gameplan
      for (let attempt = 0; attempt < 2; attempt++) {        // retry once on validation failure
        const a2Response = await callModelWithTool(
          loadPrompt('agent2.md'),
          messages,                              // full intake transcript
          getGameplanTool()
        )
        const candidate = extractToolUseInput(a2Response, 'produce_gameplan')
        if (validateGameplan(candidate).valid) {
          gameplan = candidate
          break
        }
      }
      if (!gameplan) {
        // Both A2 attempts failed validation — see §7 error semantics.
        // Phase stays 'intake'; surface error to user via SSE.
        sendSSE(res, { type: 'error', message: 'Could not synthesize a plan — please continue the conversation.' })
        return res.end()
      }

      // Atomic UPDATE — single statement so partial failure can't leave
      // phase='loop' with gameplan=NULL (A3 would crash). See §6.
      await db.updateSession(sessionId, {
        gameplan,
        phase: 'loop',
        synthesis_duration_ms: Date.now() - synthesisStart,
      })
    }
    // (no further A3 call this turn — Option A: A3 fires on the NEXT request)

  } else if (phase === 'loop') {
    // LOOP branch — A3 teaching turn
    let systemPrompt = loadAgentPrompt('loop')
    // Defensive null guard — shouldn't happen because the atomic UPDATE in the
    // synthesis path always writes gameplan + phase=loop together. If we land here
    // with gameplan=null, that's a bug — log it and fall back to empty object so
    // A3 doesn't crash (it'll teach poorly but won't 500 the user).
    if (!session.gameplan) console.error(`[BUG] phase=loop but gameplan=null for session ${sessionId}`)
    systemPrompt += `\n\n--- GAMEPLAN ---\n${JSON.stringify(session.gameplan ?? {})}\n--- END OF GAMEPLAN ---`

    await streamAnthropic({
      systemPrompt,
      messages,
      // no tools for v1
    })
    // (tokens forwarded to client via SSE)
  }

  // 3. Persist user + assistant messages with agent tag (both branches)
  await db.recordChatExchange({
    sessionId,
    userContent: messages[messages.length - 1].content,
    assistantContent: streamedResponseText,
    agent: phase === 'intake' ? 'agent1' : 'agent3',
  })

  sendSSE(res, { type: 'done', /* …total_chars_used, server_side_context_chars */ })
  res.end()

  // ERROR PATHS — on any synthesis or upstream error, see §7.
  // Default policy: phase stays 'intake', gameplan not stored, user-visible error.
```

---

## Open questions to flag for Scott / for follow-up later

- ?
- ?

## Notes / scratch

(anything that doesn't fit above)
