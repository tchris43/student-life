// =============================================================================
// probe-chat.js — Cohort=probe_1 chat handler for the Probe + taste-first flow.
//
// See `summit/v1/notes/probe_taste_first_design.md` § "ARCHITECTURE CORRECTED
// 2026-06-03" for the canonical state machine + intent:
//   intake → probe_upward_build → probe_report → taste_loop → taste_closed
//          → awaiting_conversion → (paid | declined | abandoned)
//
// ISOLATION DISCIPLINE (probe_taste_first_design.md § "Isolation discipline"):
//   - Called from server.js /api/chat AFTER the cohort check. Non-cohort users
//     never reach this file; the existing /api/chat path is completely
//     unchanged for them.
//   - All persistence and side effects flow through db.js helpers (no direct
//     Supabase access). Phase transitions go via db.updateSessionPhase.
//
// DECISIONS LOCKED (in conversation 2026-06-03):
//   - Concern 1 = (b) Credit decrement at click_close_first_gap, NOT here.
//     This handler does NOT call atomicDecrementCredit anywhere — the credit
//     spend happens in POST /api/probe/click-close-first-gap.
//   - Concern 2 = (c) User-visible finish button, no auto turn-cap.
//     Force-finish flow lives in POST /api/probe/force-finish (server.js),
//     which uses option β: backend one-shot call with a force suffix. This
//     handler's probe_upward_build phase trusts A3 to call produce_probe_report
//     when ready; if it doesn't, the user clicks finish.
//   - Concern 3 = (a) Fully resumable. Every phase tolerates reload — phase
//     state is persisted to sessions.phase and probe_report to
//     sessions.probe_report.
//
// SCOPE OF THIS FILE — what's IN, what's OUT:
//   IN  : The 3 streaming-phase handlers (intake, probe_upward_build, taste_loop)
//         and the SSE event protocol for them. Phase routing + first-turn gate.
//   OUT : The click-close-first-gap endpoint, the force-finish endpoint, the
//         experiment-event endpoint. Those live in server.js — they are simple
//         HTTP handlers that don't need the streaming machinery here.
// =============================================================================

'use strict';

// #282 — one row per generation that never reached the learner (migration 083).
const { recordGenerationFailure, PHASE } = require('./generation-failures.js');

const path = require('path');
const fs = require('fs');
// Cost/latency capture only (migration 066) — fire-and-forget telemetry with no
// bearing on probe behavior, so it's required directly rather than deps-injected.
const tokenUsage = require('../token-usage.js');

// -----------------------------------------------------------------------------
// Constants
// -----------------------------------------------------------------------------

// Single cohort tag for ALL probe-flow events. Experiment 1 participants
// are distinguished at QUERY time via JOIN on profiles.experiment_cohort,
// not at event-write time. Simpler + more flexible (can re-tag retroactively).
const COHORT = 'probe';

const PHASES = {
  // LEGACY (pre-2026-06-09): probe used to run A1 intake first. Probe now skips
  // intake (opens straight into the problem-seeded agent), so no NEW session is
  // stamped probe_intake — kept only so stale sessions route gracefully (see
  // the dispatch in handleProbeChat, which maps probe_intake → runProbeTriagePhase).
  PROBE_INTAKE: 'probe_intake',
  PROBE_TRIAGE: 'probe_triage',
  PROBE_REPORT: 'probe_report',
  TASTE_LOOP: 'taste_loop',
  TASTE_CLOSED: 'taste_closed',
  AWAITING_CONVERSION: 'awaiting_conversion',
};

// Export for /api/chat routing. Any session whose phase is in this set is
// routed to handleProbeChat regardless of profile state — no extra DB call.
const PROBE_PHASES = new Set(Object.values(PHASES));

// Tool definitions — input schemas live in server.js next to SCORING_TOOL_SCHEMA.
// Schemas are passed in via deps to keep one source of truth.
const TOOL_NAMES = {
  END_INTAKE: 'end_intake',
  PRODUCE_PROBE_REPORT: 'produce_probe_report',
  MARK_GAP_CLOSED: 'mark_gap_closed',
};

// -----------------------------------------------------------------------------
// Prompt loading — disk read on every call (hot-reload pattern mirrors
// server.js loadPromptFile so Scott can iterate without server restart).
// -----------------------------------------------------------------------------

function loadPrompt(filename) {
  const p = path.join(__dirname, '..', 'prompts', filename);
  return fs.readFileSync(p, 'utf8');
}

// -----------------------------------------------------------------------------
// SSE helpers
// -----------------------------------------------------------------------------

function writeSse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function openSse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });
}

// -----------------------------------------------------------------------------
// persistProbeExchange — fire-and-forget transcript write for ONE probe turn.
//
// Probe sessions previously persisted NOTHING (no recordChatExchange call), so
// `messages` stayed empty, `message_count=0`, resume showed "no messages yet",
// and migration 023's consent-filtered research views had nothing to return.
// This mirrors the main /api/chat persistence call (server.js ~L2362) exactly:
// session-row upsert + both messages in one fire-and-forget db helper.
//
// CONSENT (intent decision — Taylor 2026-06-04): the per-row `consent` flag is
// sourced from the user's PER-ACCOUNT research consent (profiles.consent_research,
// migration 018), NOT from req.body — the probe chat send (index.html:412) does
// not carry a per-session consent flag, so mirroring main's req.body.consent
// would mark every probe row consent=false. The account-level flag is the exact
// signal migration 023's `consenting_sessions` view filters on.
//
// AUDIT: recordChatExchange is fire-and-forget (returns immediately, errors
// logged inside db.js) — never awaited, so a slow/failed DB write can't block
// or break the SSE response. Matches the main flow.
// AUDIT: skipped concern — empty assistantContent. If the agent went straight
// to a tool call with no preceding text, fullResponse is ''. We still persist
// the (empty) assistant row, same as the main flow, so the user turn + turn
// count stay correct. Harmless; the map/score live in their own columns.
// -----------------------------------------------------------------------------

// stripLeadingProbeTag — the live Prober self-labels EVERY turn with a leading
// [Probe SEED — <phase>] despite agent_prober.md:252 forbidding it. That label
// is noise the Scorer should not grade against (probe-v2.js builds the transcript
// straight from these rows). Strip it forward-only, at the DB-write boundary, so
// what's persisted + what the Scorer reads is the learner-facing text alone.
// NOTE (Taylor-accepted 2026-07-25): this is NOT a UI-only strip — because it runs
// at persist time, the Scorer intentionally does NOT see these tags. Accepted: the
// tags are phase-label noise; the per-principle marks the Scorer needs are its own
// inference from the transcript dialogue, never emitted as brackets. See golden Case 14.
// Anchored to start so a bracket later in the message is untouched. Mirrors
// stripProbeTags in probe.html (display side). Forward-only: existing rows keep
// their tags. AUDIT: fidelity loss — the stored transcript no longer reflects the
// raw model output's leading label. Acceptable (tag is noise); flagged here so a
// future debugger knows the DB is stripped, not the model's literal emission.
//
// 2026-07-25 (probe-mode go-live, todo #185 G2/O-GAP-3): also match the two new
// probe MODES' phase labels. The live Gap-Finder / Pre-Test prompts don't ask for
// a leading tag, but the base Prober self-tags emergently anyway (the very reason
// this strip exists), so Gap-Finder (its own prompt) may spontaneously emit
// [Gap-Finder — <phase>] and Pre-Test [Pre-Test — <phase>] the same way. Neither
// starts with "Probe", so the original pattern would let them leak to the learner
// AND pollute the Scorer transcript. Separators optional so "[Gap Finder …]" /
// "[GapFinder …]" / "[Pre Test …]" are caught too. Safe to broaden: a probe
// learner turn never legitimately opens with one of these bracketed mode labels.
// stripMarkTag -- the Gap-Finder's PRIVATE MARK CHANNEL (agent_feedback #64,
// attempt 3, 2026-08-26). The prompt now hands the agent a designated place to
// record which principle just closed and why:
//
//   <mark principle="P7" value="gap">has the structure, misses the three hop sizes</mark>
//
// It exists because FORBIDDING the mark did not work. The rule was stated three
// times in the live prompt (:33, :36, :98) and ignored all three times; the
// 2026-08-26 pilot walk put "Mark and move. The recurrence is incomplete -- they
// see the structure but don't connect all three hop sizes." on a learner's screen
// five times in one session. The agent is told to "mark it and move" and had no
// channel to mark INTO, so it marked in the prose. This is the channel.
//
// GLOBAL, not leading-anchored: a turn that closes two principles emits two tags
// (measured on 3 of 28 replayed turns). Anchoring to the start would strip the
// first and ship the second to the learner.
//
// RUNS BEFORE PERSIST, so neither the learner NOR the Scorer sees it -- the Scorer
// reads its transcript straight from these rows, and its verdict must come from the
// learner's answers, never from the Prober's own annotations. The after-the-turn
// classifier is unaffected: it reads the RAW turn before any of this (probe-v2.js:1559).
//
// AUDIT: the tag is DISCARDED, not stored. If a later change wants the agent's own
// principle_id to be authoritative, it must read it from the live turn BEFORE this
// strip -- it cannot be recovered from the transcript, where it no longer exists.
const MARK_TAG_RE = /<mark\b[^>]*>[\s\S]*?<\/mark>\s*/gi;

function stripMarkTag(text) {
  if (typeof text !== 'string') return text;
  return text.replace(MARK_TAG_RE, '');
}

function stripLeadingProbeTag(text) {
  if (typeof text !== 'string') return text;
  return stripMarkTag(text)
    .replace(/^\s*\[\s*(?:Probe|Gap[- ]?Finder|Pre[- ]?Test)\b[^\]]*\]\s*/i, '')
    .trimStart();
}

function persistProbeExchange(deps, { sessionId, messages, fullResponse, systemPromptChars, agent, consent, testerName }) {
  try {
    // Probe routing is already gated on db.isEnabled() in server.js, but guard
    // anyway so a misconfigured local run no-ops instead of throwing.
    if (!deps.db.isEnabled || !deps.db.isEnabled()) return;
    const userMsg = messages[messages.length - 1];
    const userContent = userMsg && userMsg.role === 'user' && typeof userMsg.content === 'string'
      ? userMsg.content
      : '';
    const exchange = {
      sessionId,
      testerName: testerName || null,
      consent: !!consent,
      userContent,
      assistantContent: stripLeadingProbeTag(fullResponse) || '',
      systemPromptChars,
      agent,
    };
    // `written` settles when the row lands. Nobody waits on it except the turn that
    // ends a probe (its too-short count must include this row); every other turn
    // stays fire-and-forget. A db without writeChatExchange (older fakes) gets null.
    if (typeof deps.db.writeChatExchange === 'function') return { written: deps.db.writeChatExchange(exchange) };
    deps.db.recordChatExchange(exchange);
    return { written: null };
  } catch (err) {
    // ⚠ PERSIST-FAILURE (greppable): mirrors db.js recordChatExchange. This catch
    // only traps a SYNCHRONOUS throw before the fire-and-forget write; the async
    // insert failure surfaces in db.js's [PERSIST-FAILURE] log. See migration 033.
    console.error(`[PERSIST-FAILURE] persistProbeExchange failed session=${sessionId} agent=${agent || 'null'}: ${err.message}`);
  }
}

// -----------------------------------------------------------------------------
// streamWithToolDetection
//
// Drain one model TURN (lib/model-stream.js), forward text to the client as SSE
// 'token' events, and collect the named tool call for post-stream side effects.
//
// Returns: { fullResponse, toolDetected, toolInputParsed, stopReason,
//            openerStripped, toolCalls, suppliedTurn }
//   - fullResponse: the text the learner actually saw
//   - toolDetected: true if a call to `expectedToolName` arrived (even unparseable
//     or cut off — see the AUDIT in the loop)
//   - toolInputParsed: that call's parsed input, or null
//   - stopReason: end_turn, tool_use, max_tokens, ...
// -----------------------------------------------------------------------------

// usageMeta (migration 066, optional): { endpoint, sessionId, startedAt }. When
// supplied, this helper writes the token_usage row itself at stream end.
// NEUTRAL-OPENER ENFORCEMENT (feedback id 48, Taylor ruled 2026-08-07).
// The prompt's banned-word list was REMOVED from agent_gapfinder.md and lives in
// code, because prose could not hold it: the ban was stated by name and the model
// opened with "Good —", "Close —", "Right —", "Exactly that" in one real session,
// and a rewritten closed allow-list scored no better than baseline at n=25.
//
// The opener is the only part that leaks a verdict, so only the first
// OPENER_WINDOW characters are inspected. We buffer that much before emitting so
// a verdict never reaches the learner's screen — post-hoc stripping would be too
// late. Cost: first-token latency delayed by roughly one short sentence.
// AUDIT: a turn SHORTER than OPENER_WINDOW that is nothing but a verdict
// ("Exactly.") cannot be repaired mid-stream — enforce() returns 'regenerate'
// and we pass the original through rather than emit an empty turn. Rare, and
// logged; a regenerate path would need the caller to re-issue the request.
const neutralOpener = require('./neutral-opener.js');
// Second opener guard. neutral-opener strips a VERDICT and lets the turn through;
// this one cannot repair — the supplied answer IS the turn — so it suppresses the
// whole turn and asks the caller to regenerate. Detects inside the same 60-char
// buffer (measured: every real violation's stem lands well inside it), so it adds
// no latency and no second buffering stage.
const suppliedContent = require('./supplied-content.js');
// Ruling #64: may a truncated tool call still move session state? Only a no-argument one.
const { takesNoArguments } = require('./model-stream.js');
const OPENER_WINDOW = 60;

async function streamWithToolDetection(turn, res, expectedToolName, usageMeta = null, detectSupplied = false) {
  // `turn` is a model-stream turn (lib/model-stream.js), from deps.streamModel. This
  // function no longer knows anything about Anthropic's stream format: it reads
  // Summit events (text / thinking / tool / done) and applies the Probe's own rules.

  let fullResponse = '';
  let toolDetected = false;
  // Opener buffer: hold the first OPENER_WINDOW chars, enforce, then stream through.
  let openerBuf = '';
  let openerFlushed = false;
  let openerStripped = null;
  // Set when the turn hands over content the learner never produced. The caller
  // retries ONCE with suppliedContent.regenerateNote appended; see
  // handleProbeV2Chat. Gap-Finder only — opts.detectSupplied gates it.
  let suppliedTurn = null;
  let suppressTurn = false;
  // detectSupplied is `true` (Gap-Finder: the 60-char opener check) or a gate object
  // { detect(buffered) -> matched|null, window } a mode supplies (coding review: its own check,
  // over a longer buffer, because its turns are one or two sentences).
  const gate = detectSupplied && typeof detectSupplied === 'object' ? detectSupplied : null;
  const suppliedDetect = gate ? gate.detect : suppliedContent.detect;
  const bufferChars = gate && gate.window ? gate.window : OPENER_WINDOW;
  function flushOpener() {
    if (openerFlushed) return;
    // AUDIT: a condemned turn must stay condemned. The gate below returns WITHOUT
    // setting openerFlushed (nothing was emitted, so the buffer is not "flushed"),
    // which means the end-of-stream flush calls this again — and on that second
    // pass `suppressTurn` is already true, so the detection branch is skipped and
    // execution would fall straight through to writeSse. That leaked the full
    // suppressed opener to the learner on the very first stream-level test. Caught
    // by tests/unit/probe_chat_supplied_gate.test.js; neither the detector's unit
    // tests nor the handler's integration tests could see it, because both mock
    // this function away.
    if (suppressTurn) return;
    if (!openerBuf) { openerFlushed = true; return; }
    // SUPPLIED-CONTENT GATE — runs BEFORE anything reaches the socket. Once a
    // token is written we cannot take it back, so this is the only place the
    // check can live. `suppressTurn` stops every later pushText as well: the
    // opener is discarded AND the rest of the turn with it, because the sentence
    // after "The technique is shadow mode" is still built on the giveaway.
    if (detectSupplied && !suppressTurn) {
      const matched = suppliedDetect(openerBuf);
      if (matched) {
        suppliedTurn = { matched, discarded: openerBuf };
        suppressTurn = true;
        console.log(`[supplied-content] turn suppressed, matched "${matched}"`);
        return; // openerFlushed stays false; nothing is ever emitted
      }
    }
    openerFlushed = true;
    const verdict = neutralOpener.enforce(openerBuf);
    // 'regenerate' means stripping would leave nothing usable; emit as-is.
    const out = verdict.action === 'stripped' ? verdict.text : openerBuf;
    if (verdict.stripped) {
      openerStripped = verdict.stripped;
      console.log(`[neutral-opener] ${verdict.action} "${verdict.stripped}"`);
    }
    fullResponse += out;
    if (out) writeSse(res, { type: 'token', content: out });
  }
  function pushText(text) {
    if (suppressTurn) return;   // turn already condemned; emit nothing further
    if (openerFlushed) {
      fullResponse += text;
      writeSse(res, { type: 'token', content: text });
      return;
    }
    openerBuf += text;
    if (openerBuf.length >= bufferChars) flushOpener();
  }
  let toolInputParsed = null;
  // Every tool call this turn, keyed by name (probe_meta, end_probe). Only calls
  // whose JSON parsed are recorded.
  const toolCalls = {};
  let stopReason = null;

  try {
    for (let ev = await turn.read(); ev !== null; ev = await turn.read()) {
      if (ev.type === 'text') {
        pushText(ev.text);
      } else if (ev.type === 'tool') {
        // AUDIT (ruling #57 + the session-state pin): a tool counts as DETECTED even
        // when its JSON did not parse ('unparseable') or the stream ended inside it
        // ('incomplete'). That is what this function always did — detection fired at
        // the block's start — and probe-v2 ends a scan on detection alone. Whether an
        // incomplete end_probe SHOULD end a scan is on Taylor's decision list.
        if (ev.error === 'unparseable') {
          // AUDIT: the tool NAME only. The raw JSON is model output about the
          // learner's answer and `[probe-chat]` lines are forwarded to Sentry.
          console.error(`[probe-chat] tool input parse failed (${ev.name})`);
        } else if (!ev.error) {
          // AUDIT: a malformed payload is recorded as ABSENT, never as {} — a silent
          // empty object would read as "the model declared a principle" and quietly
          // reset the probe counter.
          toolCalls[ev.name] = ev.input;
        }
        if (ev.name === expectedToolName) {
          toolDetected = true;
          if (toolInputParsed === null) toolInputParsed = ev.error ? null : ev.input;
        }
      } else if (ev.type === 'done') {
        stopReason = ev.stopReason;
      }
      // 'thinking' is never shown to the learner and never persisted.
    }
  } finally {
    // Runs on normal completion AND on a mid-stream throw — see recordStreamUsage.
    recordStreamUsage();
  }

  // A turn shorter than OPENER_WINDOW never hit the flush threshold; flush it now
  // so the learner sees it (and so fullResponse is what they actually saw).
  flushOpener();

  return { fullResponse, toolDetected, toolInputParsed, stopReason, openerStripped, toolCalls, suppliedTurn };

  // AUDIT: fire-and-forget after the stream drains — telemetry must never delay
  // or break the learner's turn. Probe conversation turns are real billed traffic.
  //
  // Declared as a hoisted function and called from a `finally` on the drain loop
  // so a MID-STREAM THROW still writes the row. Anthropic bills the tokens it
  // already generated, so a stream that dies partway is billed traffic — and
  // those are exactly the turns worth costing. Guarded on the model having been
  // reported (message_start) so a call that died before any usage event doesn't
  // write a meaningless all-zero row.
  function recordStreamUsage() {
    const u = turn.usage;
    if (!usageMeta || !usageMeta.endpoint || !u || !u.model) return;
    // The border cancelled this request itself (a stall or a frame that was not JSON):
    // no output count ever arrived, and a row would read as a cheap success. No row.
    if (turn.stats && turn.stats.aborted) return;
    try {
      tokenUsage.recordTokenUsage({
        sessionId: usageMeta.sessionId || null,
        endpoint: usageMeta.endpoint,
        model: u.model,
        inputTokens: u.inputTokens || 0,
        outputTokens: u.outputTokens || 0,
        cacheCreationInputTokens: u.cacheCreationInputTokens || 0,
        cacheReadInputTokens: u.cacheReadInputTokens || 0,
        latencyMs: typeof usageMeta.startedAt === 'number'
          ? Date.now() - usageMeta.startedAt
          : null,
        // Migration 067: time to the first CONTENT-BEARING delta (prose, or tool
        // JSON on a tool-only turn; never thinking), as stamped by the border.
        ttftMs: (turn.firstContentAt != null && typeof usageMeta.startedAt === 'number')
          ? turn.firstContentAt - usageMeta.startedAt
          : null,
        // Ruling #117: a turn that ran on a SCHOOL's own AI key says so (the gateway
        // sets turn.schoolOwnKey); billing excludes those rows. Absent otherwise.
        ...(turn.schoolOwnKey === true ? { schoolOwnKey: true } : {}),
      });
    } catch (err) {
      console.error('[probe-chat] token usage write failed:', err.message);
    }
  }
}

// -----------------------------------------------------------------------------
// handleProbeChat — entry point.
//
// Called from server.js /api/chat after the cohort check. The caller has
// already done message validation and auth; this function does its own
// session-load + first-turn gate (because Probe's gate semantics differ
// from the main flow: NO end_intake decrement, fully-resumable phases).
// -----------------------------------------------------------------------------

async function handleProbeChat(req, res, deps) {
  const { messages, sessionId } = req.body;

  // -- Basic validation (defensive — /api/chat already did the message
  // sequence check, but we re-check sessionId since probe-chat's session
  // loading depends on it) --
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array required' });
  }
  if (!sessionId || !deps.isValidSessionId(sessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }
  if (!req.user_id) {
    return res.status(401).json({ error: 'sign_in_required' });
  }

  // -- Load session + determine phase --
  let session = null;
  try {
    session = await deps.db.getSessionMeta(sessionId);
  } catch (err) {
    console.error(`[probe-chat] getSessionMeta failed session=${sessionId}:`, err.message);
    // Fail-safe: treat as first turn. insertSessionStub below uses upsert,
    // so a stale-read followed by insert is idempotent.
  }
  const isFirstTurn = (session === null);

  // -- First-turn gate (cohort variant of the existing /api/chat gate) --
  // AUDIT: cohort users with phase ≥ probe_report should still be allowed
  // even at credit_balance=0 (Concern 3a — fully resumable, credit was
  // spent at click_close_first_gap not here). Since session is null on
  // first turn only, this gate path is unreachable for resumed sessions,
  // so no separate post-spend check is needed.
  if (isFirstTurn) {
    // AUDIT: No credit gate here. The /api/chat entry point in server.js does
    // the freemium routing decision — users with creditBalance===0 && !isBypass
    // are routed to this handler (Probe is the free tier). Users with credits
    // or bypass go to the existing Full Summit flow. So by the time we reach
    // this code, the user is already approved for free Probe access.
    //
    // No credit decrement anywhere in handleProbeChat — Probe + first-taste
    // are both free. Paid conversion (post-`taste_closed`) flows through
    // Stripe checkout, which grants new credits via the existing webhook
    // path and the user's next session goes through Full Summit, not here.
    try {
      await deps.db.insertSessionStub({
        sessionId,
        userId: req.user_id,
        isBypassSession: false,  // Probe sessions aren't bypass; no end_intake decrement either way.
      });
      // Set phase to PROBE_TRIAGE immediately — Probe now SKIPS intake and opens
      // straight into the problem-seeded probe agent (decision 2026-06-09: the
      // seed problem + topic live in the probe prompt; there is no A1 intake).
      // Stamping a probe-phase on turn 1 also lets /api/chat route turn 2+ purely
      // on session.phase — no profile read needed on resumed turns.
      await deps.db.updateSessionPhase({ sessionId, phase: PHASES.PROBE_TRIAGE });
    } catch (err) {
      console.error(`[probe-chat] insertSessionStub failed:`, err.message);
      return res.status(500).json({ error: 'session_insert_failed' });
    }
    session = { phase: PHASES.PROBE_TRIAGE, user_id: req.user_id, probe_report: null };
  }

  const phase = session.phase || PHASES.PROBE_INTAKE;

  // -- Reject /api/chat hits from non-streaming phases --
  // Frontend renders probe_report/taste_closed/awaiting_conversion without
  // chatting; if it /api/chat's from there, it's a client-side bug. Return
  // 409 for visibility rather than silently routing.
  if (phase === PHASES.PROBE_REPORT
      || phase === PHASES.TASTE_CLOSED
      || phase === PHASES.AWAITING_CONVERSION) {
    return res.status(409).json({ error: 'wrong_phase', phase });
  }

  // -- Resolve persistence context (consent + tester name) BEFORE opening SSE --
  // Per-account research consent is the source for the per-row consent flag on
  // persisted probe messages (see persistProbeExchange). One cheap single-row
  // read per streaming turn; non-streaming phases already returned above so we
  // never pay for it on a 409. Defaults to non-consenting on any read failure.
  let consentResearch = false;
  try {
    const prof = await deps.db.getProfile(req.user_id);
    consentResearch = !!(prof && prof.consentResearch);
  } catch (err) {
    console.error(`[probe-chat] consent read failed session=${sessionId}:`, err.message);
  }
  const testerName = (req.body && typeof req.body.testerName === 'string') ? req.body.testerName : null;
  const persistCtx = { consent: consentResearch, testerName };

  // -- Open SSE for streaming phases --
  openSse(res);

  try {
    if (phase === PHASES.PROBE_TRIAGE || phase === PHASES.PROBE_INTAKE) {
      // PROBE_INTAKE is LEGACY (pre-2026-06-09 probe sessions that ran A1 intake
      // first). Probe now skips intake — a fresh session starts at PROBE_TRIAGE.
      // We route any stale probe_intake session here too so old sessions resume
      // gracefully into the probe agent instead of hitting unknown_phase.
      await runProbeTriagePhase(req, res, deps, { sessionId, messages, ...persistCtx });
    } else if (phase === PHASES.TASTE_LOOP) {
      await runTasteLoopPhase(req, res, deps, { sessionId, messages, session, ...persistCtx });
    } else {
      console.error(`[probe-chat] unknown phase=${phase} session=${sessionId}`);
      writeSse(res, { type: 'error', error: 'unknown_phase', phase });
    }
  } catch (err) {
    console.error(`[probe-chat] handler failed phase=${phase}:`, err.message);
    // #282 — record the turn that did not happen. Fire-and-forget and NOT awaited:
    // the learner is already looking at an error, and logging must not add latency
    // to it or turn a failed turn into a crashed handler.
    recordGenerationFailure(deps, {
      sessionId,
      endpoint: 'probe-chat',
      agent: `probe:${phase}`,
      phase: PHASE.STREAM,
      error: err,
    });
    try {
      writeSse(res, { type: 'error', error: 'handler_failed' });
    } catch (writeErr) { /* connection already closed */ }
  } finally {
    try {
      writeSse(res, { type: 'done' });
      res.end();
    } catch (e) { /* already closed */ }
  }
}

// -----------------------------------------------------------------------------
// Phase: INTAKE — REMOVED 2026-06-09.
//
// Probe used to run A1 intake first (runIntakePhase), then transition to the
// probe agent. Per the 2026-06-09 problem-seeded-Probe decision, free Probe
// SKIPS intake entirely: the first turn opens straight into the probe agent,
// which poses the hardcoded seed problem (topic + problem live in the probe
// prompt — Scott's lane). The first-turn gate now stamps PROBE_TRIAGE directly
// and the frontend fires a synthetic 'Begin.' so the agent speaks first.
//
// A1 intake still lives in the main /api/chat (Full Summit) flow — it was only
// removed from the Probe path. Demo shortcut: the seed problem is hardcoded in
// the prompt; the real prof-config/exam-upload source is deferred scope (B).
// -----------------------------------------------------------------------------

// -----------------------------------------------------------------------------
// Phase: PROBE_TRIAGE
//
// A3-variant agent3_probe_upward_build runs. Tool: produce_probe_report.
// On tool fire: validate, persist probe_report, transition to probe_report.
//
// AUDIT: HARD RULE from agent3_probe_upward_build.md — only the
// produce_probe_report tool is permitted from this prompt. End_intake /
// end_loop / mark_gap_closed from this variant are prompt-level errors;
// we don't register them here so the model can't accidentally call them.
// -----------------------------------------------------------------------------

async function runProbeTriagePhase(req, res, deps, { sessionId, messages, consent, testerName }) {
  const systemPrompt = loadPrompt('agent_probe_triage.md');

  const probeReportTool = {
    name: TOOL_NAMES.PRODUCE_PROBE_REPORT,
    description: 'Produce the Probe Mode report at end of Upward Build. The `gaps` field is free-form text describing where the learner hit ceilings. NEVER include correct answers, NEVER include resolution strategies. See agent3_probe_upward_build.md for full HARD RULES.',
    input_schema: deps.PROBE_REPORT_TOOL_SCHEMA,
  };

  const turnStartedAt = Date.now();
  const turn = await deps.streamModel(systemPrompt, messages, {
    tools: [probeReportTool],
    max_tokens: 4096,
    // Ruling #122: lets the gateway run this on the learner's school's AI.
    sessionId,
    userId: req.user_id,
  });

  const result = await streamWithToolDetection(turn, res, TOOL_NAMES.PRODUCE_PROBE_REPORT, {
    endpoint: 'probe-chat',
    sessionId,
    startedAt: turnStartedAt,
  });

  // Persist this triage turn (user + A3-probe response). The map itself lands
  // in sessions.probe_report below; this captures the conversational transcript.
  persistProbeExchange(deps, {
    sessionId, messages, fullResponse: result.fullResponse,
    systemPromptChars: systemPrompt.length, agent: 'agent3', consent, testerName,
  });

  // RULING #64 (refines #57): a TRUNCATED call to a tool whose input carries data —
  // the border flagged it 'unparseable' or 'incomplete', so no parsed input arrived —
  // fails the turn VISIBLY and advances nothing. Before 2026-09-27 this path moved
  // nothing but said nothing either, so the learner saw a turn that simply stopped.
  // A no-argument tool (a pure signal) would be allowed through; decided from the
  // schema, never from the name.
  if (result.toolDetected && result.toolInputParsed === null
      && !takesNoArguments(probeReportTool.input_schema)) {
    console.error(`[probe-chat] truncated produce_probe_report call — failing the turn session=${sessionId}`);
    writeSse(res, { type: 'error', error: 'turn_truncated' });
    return;
  }

  if (result.toolDetected && result.toolInputParsed) {
    const isValid = deps.validateProbeReportFn(result.toolInputParsed);
    if (!isValid) {
      console.error(`[probe-chat] probe report failed validation session=${sessionId}:`,
        JSON.stringify(deps.validateProbeReportFn.errors));
      writeSse(res, { type: 'error', error: 'invalid_report' });
      // AUDIT: We do NOT retry here on Ajv fail. A3-probe should produce
      // schema-valid output (the schema is one required string field). If it
      // doesn't, that's a prompt issue worth surfacing rather than masking.
      // Frontend can offer retry via the finish button.
      return;
    }

    try {
      await deps.db.setProbeReport(sessionId, result.toolInputParsed);
      await deps.db.updateSessionPhase({ sessionId, phase: PHASES.PROBE_REPORT });
      // Log funnel event — turn_count metadata so we can see if user
      // pushed through to natural end vs clicked finish early.
      await deps.db.recordExperimentEvent({
        userId: req.user_id,
        cohort: COHORT,
        eventType: 'viewed_report',
        sessionId,
        metadata: {
          turn_count: messages.length,
          forced: false,  // false = natural end. /api/probe/force-finish sets true.
        },
      });
      writeSse(res, {
        type: 'probe_report_ready',
        gaps: result.toolInputParsed.gaps,
      });
    } catch (err) {
      console.error(`[probe-chat] probe_report persist failed:`, err.message);
      writeSse(res, { type: 'error', error: 'persist_failed' });
    }
  }
  // If no tool fire, the next /api/chat call re-enters this phase. User
  // continues exploring with A3-probe until either the agent calls
  // produce_probe_report naturally or the user clicks finish (which routes
  // through /api/probe/force-finish, not here).
}

// -----------------------------------------------------------------------------
// Phase: TASTE_LOOP
//
// A3-variant agent3_single_gap runs. Tool: mark_gap_closed.
// System prompt receives the probe_report + target_gap injection.
//
// AUDIT: Target gap selection — placeholder strategy is "A3 selects the
// first gap from the injected report." Concrete prompt-level instruction:
// the probe_report.gaps text is free-form, A3 reads it and picks the first
// gap. When Scott authors the real agent3_single_gap.md, he calibrates the
// selection criteria. For the placeholder this is sufficient.
// -----------------------------------------------------------------------------

async function runTasteLoopPhase(req, res, deps, { sessionId, messages, session, consent, testerName }) {
  const basePrompt = loadPrompt('agent3_single_gap.md');

  // Inject probe_report + target_gap context
  const probeReport = session.probeReport;
  if (!probeReport || !probeReport.gaps) {
    console.error(`[probe-chat] taste_loop reached without probe_report session=${sessionId}`);
    writeSse(res, { type: 'error', error: 'missing_probe_report' });
    return;
  }
  const systemPrompt = `${basePrompt}

=== INJECTED PROBE REPORT ===
${probeReport.gaps}

=== TARGET GAP ===
Select the FIRST distinct gap from the report above. Work on ONLY that gap this session per the HARD RULES above. Call mark_gap_closed when the learner has demonstrated understanding of the target gap.`;

  const markGapClosedTool = {
    name: TOOL_NAMES.MARK_GAP_CLOSED,
    description: 'Signal that the target gap has been closed. The close_summary field describes what the learner built — 1-3 sentences. See agent3_single_gap.md for full HARD RULES.',
    input_schema: deps.MARK_GAP_CLOSED_TOOL_SCHEMA,
  };

  const turnStartedAt = Date.now();
  const turn = await deps.streamModel(systemPrompt, messages, {
    tools: [markGapClosedTool],
    max_tokens: 4096,
    // Ruling #122: lets the gateway run this on the learner's school's AI.
    sessionId,
    userId: req.user_id,
  });

  // 'probe-taste' kept distinct from 'probe-chat': the taste loop is a separate
  // phase with its own prompt and its own economics (it runs post-report, on a
  // single gap), so folding it into the triage bucket would blur both.
  const result = await streamWithToolDetection(turn, res, TOOL_NAMES.MARK_GAP_CLOSED, {
    endpoint: 'probe-taste',
    sessionId,
    startedAt: turnStartedAt,
  });

  // Persist this taste-loop turn (user + A3-single-gap response).
  persistProbeExchange(deps, {
    sessionId, messages, fullResponse: result.fullResponse,
    systemPromptChars: systemPrompt.length, agent: 'agent3', consent, testerName,
  });

  // RULING #64 (refines #57): a TRUNCATED call to a tool whose input carries data —
  // the border flagged it 'unparseable' or 'incomplete', so no parsed input arrived —
  // fails the turn VISIBLY and advances nothing. Before 2026-09-27 this path moved
  // nothing but said nothing either, so the learner saw a turn that simply stopped.
  // A no-argument tool (a pure signal) would be allowed through; decided from the
  // schema, never from the name.
  if (result.toolDetected && result.toolInputParsed === null
      && !takesNoArguments(markGapClosedTool.input_schema)) {
    console.error(`[probe-chat] truncated mark_gap_closed call — failing the turn session=${sessionId}`);
    writeSse(res, { type: 'error', error: 'turn_truncated' });
    return;
  }

  if (result.toolDetected && result.toolInputParsed) {
    const isValid = deps.validateMarkGapClosedFn(result.toolInputParsed);
    if (!isValid) {
      console.error(`[probe-chat] mark_gap_closed validation failed session=${sessionId}:`,
        JSON.stringify(deps.validateMarkGapClosedFn.errors));
      writeSse(res, { type: 'error', error: 'invalid_close' });
      return;
    }

    try {
      await deps.db.updateSessionPhase({ sessionId, phase: PHASES.TASTE_CLOSED });
      // AUDIT: skipped event log here per design — view_offer event fires
      // on the conversion offer page load, covering the funnel transition.
      // Logging a 'taste_closed' event would be redundant.
      writeSse(res, {
        type: 'taste_complete',
        close_summary: result.toolInputParsed.close_summary,
      });
    } catch (err) {
      console.error(`[probe-chat] taste_closed phase update failed:`, err.message);
      writeSse(res, { type: 'error', error: 'phase_update_failed' });
    }
  }
  // If no tool fire, user continues working on the gap with A3-single-gap.
}

// -----------------------------------------------------------------------------
// Module exports
// -----------------------------------------------------------------------------

module.exports = {
  handleProbeChat,
  PHASES,
  PROBE_PHASES,   // server.js uses this for /api/chat phase-based routing
  COHORT,
  TOOL_NAMES,
  // Exported for unit testing
  streamWithToolDetection,
  persistProbeExchange,
  stripLeadingProbeTag,
  stripMarkTag,
  loadPrompt,
};
