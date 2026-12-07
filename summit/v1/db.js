// summit/v1/db.js
// Supabase persistence layer for session logs.
//
// Lazy-init: the Supabase client is only created if SUPABASE_URL + SUPABASE_SERVICE_KEY
// are both set. When either is missing (local dev without env vars, or deploy-gate tests),
// every function returns null/false and the caller falls back to file-based logging.
//
// All errors are logged to stderr with a [db] prefix + session_id for grep-ability
// in Render logs. Caller decides whether to retry or accept the loss.
//
// AUDIT: We use the service_role key (server-only secret) which bypasses RLS.
// RLS is enabled on the tables with no policies — defense-in-depth so the anon
// key (if ever leaked) gets zero access. See project_summit_supabase_migration
// memory file for the full design rationale.

const { createClient } = require('@supabase/supabase-js');
// The assistant-side stand-in probe-v2 writes when a turn failed. Read here so
// countProbeExchanges can keep those rows OUT of the scoring gate - see there.
const { TURN_FAILED_MARKER } = require('./lib/generation-failures.js');
const { checkEvidence } = require('./lib/probe/evidence.js');

let _client = null;

// AUDIT: Lazy init — first call creates the client, subsequent calls reuse it.
// Returns null if env vars unset → caller branches to file-based path.
function getClient() {
  if (_client) return _client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  _client = createClient(url, key, {
    auth: { persistSession: false }, // server use — no session cookies
    db: { schema: 'public' },
  });
  return _client;
}

function isEnabled() {
  return !!getClient();
}

// Test-only: override the Supabase client with a mock for unit tests. Pass
// `null` to clear and revert to lazy-init. Production code never calls this.
// Origin: Taylor 2026-05-20, paywall test harness.
function __setMockClient(mockClient) {
  _client = mockClient;
}

// Test-only: hand the live service-role client to a test that must assert on
// rows the db.js wrappers do not expose (e.g. credit_grants.credits_revoked in
// the migration-097 refund contract test). Read-mostly by intent — it exists so
// a contract test can verify Postgres-side arithmetic instead of mirroring the
// formula in JS and letting both drift together.
//
// AUDIT: returns the SERVICE-ROLE client, which bypasses RLS entirely. Only
// live-DB-tier tests (opt-in, excluded from the deploy gate) may call it, and
// they must run against a branch or local stack, never production.
function __testClient() {
  return getClient();
}

// ============================================================
// Chat exchange write — fire-and-forget
// ============================================================

// Internal worker. Caller does NOT await this — recordChatExchange wraps it
// in a fire-and-forget pattern so chat responses never block on DB writes.
async function _writeExchange({
  sessionId,
  testerName,
  consent,
  userContent,
  assistantContent,
  systemPromptChars,
  agent,              // 'agent1' | 'agent3' | null/undefined for legacy / unspecified
}) {
  const client = getClient();
  const now = new Date().toISOString();

  // Step 1: Read existing session row (if any).
  // We need to know whether to INSERT (new session) or UPDATE (existing).
  // This also lets us preserve tester_name if already set on a prior request.
  // AUDIT: maybeSingle() returns null on 0 rows (vs single() which throws).
  const { data: existing, error: readErr } = await client
    .from('sessions')
    .select('session_id, tester_name, message_count')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (readErr) throw new Error(`read session: ${readErr.message}`);

  // Step 2: Insert or update the session row.
  if (!existing) {
    // First message in this session — insert with full defaults.
    // message_count starts at 2 because we're about to insert 2 messages.
    const { error } = await client.from('sessions').insert({
      session_id: sessionId,
      tester_name: testerName || null,
      consent: !!consent,
      created_at: now,
      last_activity: now,
      message_count: 2,
      system_prompt_chars_last_seen: systemPromptChars,
    });
    if (error) throw new Error(`insert session: ${error.message}`);
  } else {
    // Existing session — update only the mutable fields.
    // AUDIT: Read-modify-write on message_count has a small race window if two
    // requests for the same session arrive simultaneously. At 5-10 testers
    // (one user per session) this is effectively impossible. Tracked as Option B
    // upgrade trigger if it ever bites at scale.
    const update = {
      last_activity: now,
      system_prompt_chars_last_seen: systemPromptChars,
      message_count: (existing.message_count || 0) + 2,
      // AUDIT: consent must be set in the UPDATE path because the Phase 2B
      // session stub (insertSessionStub) creates the row with consent=false
      // at gate-time, before the user's consent state is known here. Without
      // this line, consenting sessions would stay consent=false in the DB
      // forever. As of 2026-05-23 /api/chat calls recordChatExchange for
      // EVERY exchange (not consent-gated) — users need access to their own
      // history regardless of consent. The flag is a downstream-filter signal,
      // not a write gate. Downstream readers (research export, prof analytics)
      // MUST filter `WHERE consent = true` at the query site.
      consent: !!consent,
    };
    // Preserve existing tester_name if already set; only fill if currently empty.
    if (!existing.tester_name && testerName) {
      update.tester_name = testerName;
    }
    const { error } = await client
      .from('sessions')
      .update(update)
      .eq('session_id', sessionId);
    if (error) throw new Error(`update session: ${error.message}`);
  }

  // Step 3: Insert both messages in a single multi-row insert.
  // AUDIT: Same timestamp on both — they belong to the same exchange. The
  // bigserial id column gives stable ordering (user before assistant).
  // AUDIT: Tag BOTH user and assistant rows with the same `agent`. The agent
  // represents "this turn was handled by agent1/agent3" — the user's input
  // and the assistant's response belong to the same conversational turn,
  // so they share the agent column. Admin viewer queries can group by agent
  // to show "intake transcript" vs "loop transcript" cleanly. NULL is valid
  // (pre-3-agent legacy rows AND any caller that doesn't pass an agent).
  // AUDIT: messages.provider (migration 077) is left NULL by OMITTING the key. The
  // local Ollama provider that used to tag it was deleted 2026-09-26 (ruling #59), so
  // every turn is Anthropic and NULL is the whole record. Do not start sending
  // `provider: null` explicitly: on a database without migration 077 PostgREST rejects
  // the whole insert, and this write is fire-and-forget, so that would be SILENT
  // transcript loss (the shape of migrations 033/047).
  // .select('id, role') hands back the new row ids (2026-11-09, #378) so the turn
  // classifier can tag the prober's row with its principle AFTERWARDS
  // (tagTurnPrinciple). It selects only columns that have always existed, so it
  // cannot fail on a database missing a newer migration.
  const { data: msgRows, error: msgErr } = await client.from('messages').insert([
    {
      session_id: sessionId,
      role: 'user',
      content: userContent,
      system_prompt_chars: systemPromptChars,
      timestamp: now,
      agent: agent ?? null,
    },
    {
      session_id: sessionId,
      role: 'assistant',
      content: assistantContent,
      system_prompt_chars: systemPromptChars,
      timestamp: now,
      agent: agent ?? null,
    },
  ]).select('id, role');
  if (msgErr) throw new Error(`insert messages: ${msgErr.message}`);
  const rows = Array.isArray(msgRows) ? msgRows : [];
  const idOf = (role) => { const r = rows.find((x) => x && x.role === role); return r ? r.id : null; };
  return { userMessageId: idOf('user'), assistantMessageId: idOf('assistant') };
}

// tagTurnPrinciple — record which principle a prober turn probed (migration 115).
// A SEPARATE UPDATE, never part of the transcript insert: on a database without
// migration 115 this fails and logs, and no transcript row is lost (ruling #178).
// Fail-soft: returns false on any failure, never throws.
// AUDIT: a missing tag is not neutral downstream — the Jev scorer puts an untagged
// learner turn in EVERY principle's slice (lib/probe/jev-slice.js). That widens a
// slice, it never narrows one, which is the safe direction for a lost write.
// AUDIT: on a database WITHOUT migration 115 every turn would fail this write, and
// '[db]' lines go to Sentry (lib/ops-log.js) — one alert per learner turn. So the
// first "no such column" failure turns tagging off for this process and logs ONCE.
// A restart after the migration is applied turns it back on.
let principleColumnMissing = false;
function _isMissingColumn(error) {
  const msg = String((error && error.message) || '');
  return (error && (error.code === '42703' || error.code === 'PGRST204')) || /principle_id/.test(msg) && /column/i.test(msg);
}
async function tagTurnPrinciple(messageId, principleId) {
  const client = getClient();
  if (!client || principleColumnMissing || messageId == null || typeof principleId !== 'string' || !principleId) return false;
  try {
    const { error } = await client.from('messages').update({ principle_id: principleId }).eq('id', messageId);
    if (error) {
      if (_isMissingColumn(error)) {
        principleColumnMissing = true;
        console.error(`[db] tagTurnPrinciple: messages.principle_id missing (migration 115 not applied) — turn tagging OFF until restart: ${error.message}`);
        return false;
      }
      console.error(`[db] tagTurnPrinciple failed message=${messageId}: ${error.message}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[db] tagTurnPrinciple threw message=${messageId}: ${err.message}`);
    return false;
  }
}

// ============================================================
// Canonical persist-agent-label list — SINGLE SOURCE OF TRUTH
// ============================================================
// Every `agent` label recordChatExchange (and the per-mode persist wrappers:
// probe-chat persistProbeExchange, curriculum-designer persistDesignExchange,
// fluency-drill persistDrillExchange) can write into messages.agent. This list
// MUST stay a subset of the live messages_agent_check CHECK allowlist — a label
// here that the constraint rejects is silently dropped (fire-and-forget), which
// has caused transcript loss 3× (migrations 033, 047). checkAgentLabelDrift()
// below compares this list against the live constraint at boot and shouts on a
// mismatch. The live regression test imports THIS constant so it can't drift.
// When you add a new persist label: add it here + in a widening migration, in
// the SAME commit.
const PERSIST_AGENT_LABELS = [
  'agent1', 'agent2', 'agent3',
  'prober', 'scorer',
  'agent1_why_summit', 'agent2_why_summit', 'agent3_why_summit',
  'master_intake', 'master_architect',
  // #344 item 4 — the probe design session, mirroring master_intake/master_architect
  // deliberately so analytics can compare the two without a mapping table. Widened
  // by migration 097 IN THE SAME COMMIT, per the rule above: messages_agent_check has
  // silently lost transcripts three times when a label shipped ahead of its CHECK.
  // NOTE: 'probe_intake' is an AGENT here; the identically named sessions.phase
  // belongs to the old probe flow and is unrelated.
  'probe_intake', 'probe_architect',
  'fluency_drill',
  // Challenge mode's interview messages (2026-10-27). Widened by migration 114 in the
  // same commit — apply it before CHALLENGE_MODE_ENABLED goes on anywhere.
  'challenge',
  // The session-CLOSE scoring turn (2026-08-03). Widened by migration 065 in the
  // same commit. Deliberately NOT reusing 'scorer' — that labels the PROBE scorer,
  // and merging them would break the probe-vs-session split that 'gapfinder'/
  // 'pretest' exist to preserve.
  'agent4',
  // #185 per-mode probe analytics — the persist path now labels probe exchanges by
  // mode. Widened by migration 056 (same batch). Without 056 applied, the drift
  // check below shouts on these before any row is silently dropped.
  'gapfinder', 'pretest',
];

// checkAgentLabelDrift — boot-time schema↔code tripwire.
//
// Reads the live messages_agent_check definition (via the migration-048 RPC)
// and shouts LOUD if PERSIST_AGENT_LABELS contains any label the constraint
// does NOT permit — i.e. a deploy has gone live against a DB missing a widening
// migration, opening a silent transcript-loss window. Non-fatal by design
// (Taylor's ruling 2026-07-17): a Supabase hiccup at boot must never brick the
// app, so every failure path fail-softs to a warning and returns.
async function checkAgentLabelDrift() {
  if (!isEnabled()) return;
  let def = null;
  try {
    const client = getClient();
    const { data, error } = await client.rpc('messages_agent_check_def');
    if (error) {
      console.warn(`[schema-check] could not verify messages_agent_check (skipping): ${error.message}`);
      return;
    }
    def = data;
  } catch (err) {
    console.warn(`[schema-check] could not verify messages_agent_check (skipping): ${err.message}`);
    return;
  }
  if (!def || typeof def !== 'string') {
    console.warn('[schema-check] messages_agent_check def unavailable (RPC returned empty) — skipping drift check.');
    return;
  }
  // The def text lists each allowed label as a quoted literal, e.g.
  // ('master_intake'::text). A label the code writes but the constraint omits
  // is a drift. Substring match on the quoted label is unambiguous (labels are
  // distinct and none is a substring of another).
  const missing = PERSIST_AGENT_LABELS.filter((label) => !def.includes(`'${label}'`));
  if (missing.length) {
    console.error(
      '\n⚠⚠⚠ [SCHEMA-DRIFT] messages_agent_check is MISSING agent label(s) the code writes: '
      + `${missing.join(', ')}.\n`
      + '    Transcript rows for these agents WILL be silently dropped (recordChatExchange is fire-and-forget).\n'
      + '    Apply the pending messages_agent_check widening migration NOW, then redeploy.\n'
      + '⚠⚠⚠\n',
    );
  } else {
    console.log(`[schema-check] messages_agent_check OK (${PERSIST_AGENT_LABELS.length} persist labels all permitted).`);
  }
}

// Public fire-and-forget entrypoint. Returns true if Supabase is configured
// (write was spawned), false if not (caller should fall back to file path).
// Errors during the async work are caught and logged — never throw to caller.
function recordChatExchange(args) {
  if (!isEnabled()) return false;
  writeChatExchange(args);
  return true;
}

// writeChatExchange — the same write, for the one caller that must know when the row
// has landed: the turn that ENDS a probe, whose too-short count has to include it
// (tests/verify/earned-scan-marked-too-short.test.js). Resolves once the write
// settles; never rejects (a failed write is logged exactly as before).
function writeChatExchange(args) {
  return _writeExchange(args).catch((err) => {
    // ⚠ PERSIST-FAILURE: fire-and-forget means this log is the ONLY signal that a
    // transcript write was lost. A swallowed failure here once broke ALL standalone
    // probe scoring for weeks (the messages_agent_check drift, 2026-06-17, migration
    // 033) — 0 rows persisted, message_count still climbing, no error surfaced.
    // Keep this tag LOUD + greppable (grep '[PERSIST-FAILURE]' in Render logs) and
    // include the agent label so a future schema↔code drift is diagnosable on sight.
    console.error(
      `[PERSIST-FAILURE] recordChatExchange dropped a transcript write session=${args.sessionId} agent=${args.agent || 'null'}: ${err.message}`,
    );
  });
}

// ============================================================
// updateSession — awaited atomic UPDATE for 3-agent transitions
// ============================================================
//
// Used by synthesizeAndStore (lib/three-agent.js) to atomically transition
// a session from intake to loop phase. Three columns written in ONE UPDATE
// statement, so a partial failure can't leave phase='loop' with gameplan=NULL
// (which would crash A3 on the next turn).
//
// AUDIT: Awaited (NOT fire-and-forget) — synthesizeAndStore needs to know if
// this fails so it can surface the error and keep phase='intake'.
//
// AUDIT: Pre-condition — the sessions row must exist. In production order:
// recordChatExchange runs first (upserts the session row after the SSE done
// event), THEN /api/chat detects end_intake and calls synthesizeAndStore which
// calls this. If the row is missing (e.g. ordering bug), the defensive
// 0-rows-matched throw below catches it instead of silently losing the gameplan.
async function updateSession({ sessionId, gameplan, phase, synthesisDurationMs }) {
  const client = getClient();
  if (!client) {
    throw new Error('updateSession requires Supabase to be configured (SUPABASE_URL unset)');
  }

  // .select() returns the updated rows so we can verify match count.
  const { data, error } = await client
    .from('sessions')
    .update({
      gameplan,
      phase,
      synthesis_duration_ms: synthesisDurationMs,
    })
    .eq('session_id', sessionId)
    .select();

  if (error) throw new Error(`updateSession failed: ${error.message}`);
  if (!data || data.length === 0) {
    throw new Error(`updateSession: no session found with session_id=${sessionId}`);
  }
}

// Phase-only update — focused helper for end_loop and other phase transitions
// that don't touch the gameplan. Used by the end_loop handler in /api/chat.
//
// AUDIT: Separate from updateSession because updateSession always writes
// {gameplan, phase, synthesis_duration_ms} together — passing undefined for
// gameplan via that path would risk clobbering the existing gameplan with
// NULL. Origin: Taylor 2026-05-26 — Slice C of the end_loop wiring.
async function updateSessionPhase({ sessionId, phase }) {
  const client = getClient();
  if (!client) {
    throw new Error('updateSessionPhase requires Supabase to be configured (SUPABASE_URL unset)');
  }

  const { data, error } = await client
    .from('sessions')
    .update({ phase })
    .eq('session_id', sessionId)
    .select();

  if (error) throw new Error(`updateSessionPhase failed: ${error.message}`);
  if (!data || data.length === 0) {
    throw new Error(`updateSessionPhase: no session found with session_id=${sessionId}`);
  }
}

// Atomic phase + pending_close transition. Used by the end_loop handler for
// the transfer_problem path and the awaiting_close_response handler in
// /api/chat.
//
// Pass `pendingClose: null` to clear the field (e.g. transitioning
// awaiting_close_response → closed). Pass an object to set it (e.g.
// loop → awaiting_close_response).
//
// AUDIT: One UPDATE statement, no race window between phase set and
// pending_close set. Important because a user retry mid-transition could
// otherwise land in a state where phase says awaiting_close_response but
// pending_close is still NULL (or vice versa).
//
// Origin: Taylor 2026-05-27 — Slice D of the end_loop wiring.
async function setSessionCloseState({ sessionId, phase, pendingClose }) {
  const client = getClient();
  if (!client) {
    throw new Error('setSessionCloseState requires Supabase to be configured (SUPABASE_URL unset)');
  }

  const { data, error } = await client
    .from('sessions')
    .update({ phase, pending_close: pendingClose })
    .eq('session_id', sessionId)
    .select();

  if (error) throw new Error(`setSessionCloseState failed: ${error.message}`);
  if (!data || data.length === 0) {
    throw new Error(`setSessionCloseState: no session found with session_id=${sessionId}`);
  }
}

// ============================================================
// Admin queries — awaited (callers send HTTP responses based on results)
// ============================================================

// Maps a Postgres row (snake_case) to the existing API JSON shape (camelCase)
// used by GET /api/admin/sessions (Scott's Agent 4 testbed in admin.html).
function _sessionRowToMeta(row) {
  return {
    sessionId: row.session_id,
    testerName: row.tester_name || '',
    consent: !!row.consent,
    createdAt: row.created_at,
    lastActivity: row.last_activity,
    messageCount: row.message_count,
    systemPromptCharsLastSeen: row.system_prompt_chars_last_seen,
    // 3-agent fields (2026-05-12). NULL/undefined-safe — pre-3-agent rows
    // and brand-new rows have these fields unset; consumer code defaults.
    phase: row.phase ?? null,
    gameplan: row.gameplan ?? null,
    synthesisDurationMs: row.synthesis_duration_ms ?? null,
    // Phase 2B paywall fields (2026-05-19). NULL on pre-paywall sessions —
    // end_intake decrement checks userId truthiness before attempting RPC.
    userId: row.user_id ?? null,
    isBypassSession: !!row.is_bypass_session,
    // Migration 099. How this session was paid for: 'bypass' | 'subscription' |
    // 'credits'. NULL on every pre-099 row, which is why it defaults to
    // 'credits' here rather than staying null — the decrement sites branch on
    // it, and a null would make an old resumed session stop charging.
    accessMode: row.access_mode ?? 'credits',
    // end_loop transfer_problem state (2026-05-27, migration 011). NULL when
    // no close is in flight. When set, contains {application_problem, tier?,
    // brief_summary?} — A3's tool input persisted across the turn boundary
    // until the user's next message arrives as the unaided application response.
    pendingClose: row.pending_close ?? null,
    // Projects feature (2026-05-27, migration 012). NULL on standalone
    // sessions; UUID when the session belongs to a project.
    projectId: row.project_id ?? null,
    // Migration 111 (ruling #141). The probe pedagogy this session was LOCKED to at
    // mint; NULL is a pre-lock row and reads as the only mode that existed then.
    pedagogy: row.pedagogy ?? 'gapfinder',
    // Standalone-in-project flag (migration 014, 2026-05-27). When true,
    // session has project_id set (memories accumulate) but A2's project
    // context block omits master_gameplan/curriculum/decomposed_source —
    // A2 produces a fresh topic-driven gameplan. Default false.
    bypassProjectCurriculum: !!row.bypass_project_curriculum,
    // Probe Mode report (migration 019). jsonb {gaps:string} produced by the
    // probe_triage agent; the taste_loop phase reads it to target one gap.
    // NULL until produce_probe_report fires. CAMELCASE — consumers read
    // session.probeReport (reading session.probe_report returns undefined and
    // was the taste-loop "blank on Close the gap" bug, 2026-06-04).
    probeReport: row.probe_report ?? null,
    // Probe v2 (migration 028) — material link, used to resolve the scoring
    // payload (sessions.material_id → probe_materials.probe_payload). NULL on
    // non-probe-v2 sessions.
    materialId: row.material_id ?? null,
    // Why Summit (migration 032) — the taste variant FROZEN at session start.
    // 'why_summit' = the probe-gated free taste (variant pipeline); NULL =
    // standard/legacy session. Read by selectAgent1Prompt + the A2/A3 picks +
    // the paywall gate + the consume hook, so the variant can never change
    // mid-session and base/variant prompts can never mix.
    tasteVariant: row.taste_variant ?? null,
  };
}

// ============================================================
// getSessionMeta — fast-path lookup for /api/chat phase routing
// ============================================================
//
// /api/chat fires on every user turn and only needs phase + gameplan from the
// session row — it does NOT need the full messages array (which getSession also
// fetches). This is a single-row query, lighter than getSession.
//
// AUDIT: Returns null when SUPABASE_URL is unset OR the row doesn't exist.
// Chat handler treats null as "new session, default phase=intake".
async function getSessionMeta(sessionId) {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('sessions')
    .select('*')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getSessionMeta failed session=${sessionId}:`, error.message);
    return null;
  }
  return data ? _sessionRowToMeta(data) : null;
}

// getProjectOwnerStrict(projectId) -> user id | null; THROWS on a database error.
// Same contract as getSessionOwnerStrict below, for the re-carve drain (ruling #122).
async function getProjectOwnerStrict(projectId) {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('projects')
    .select('user_id')
    .eq('id', projectId)
    .maybeSingle();
  if (error) throw new Error(`getProjectOwnerStrict: ${error.message}`);
  return data && data.user_id ? data.user_id : null;
}

// ============================================================
// getSessionOwnerStrict — whose session is this? THROWS on a database error.
// ============================================================
// Unlike getSessionMeta (which returns null for "no such session" AND for "the
// query failed"), this tells the two apart, because lib/school-ai.js must fail
// CLOSED on a lookup error (ruling #122): treating a failed lookup as "no school"
// would quietly send a school learner's call to Summit's AI.
// Returns the user id, or null when Supabase is not configured or the session does
// not exist.
async function getSessionOwnerStrict(sessionId) {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('sessions')
    .select('user_id')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error) throw new Error(`getSessionOwnerStrict: ${error.message}`);
  return data && data.user_id ? data.user_id : null;
}

function _messageRowToJson(row) {
  return {
    // The row id, 2026-08-20. The report anchors a misconception to the exact turn
    // that produced it ("See it in your session"), and a timestamp cannot do that:
    // the capstone is persisted after scoring, so by the clock it looks later than
    // the score it was graded on. Additive — existing consumers read
    // role/content/timestamp and ignore the rest.
    id: row.id,
    timestamp: row.timestamp,
    role: row.role,
    content: row.content,
    // Which agent wrote the turn. Added 2026-08-03 so the chat page can find the
    // session-close capstone exchange ('agent4') and put the score card AFTER the
    // learner's transfer answer. Timestamps can't do it: the capstone is persisted
    // after scoreSession inserts the score row, so by the clock the answer looks
    // like it came after the score it was graded on. Additive field; every existing
    // consumer reads role/content/timestamp and ignores the rest.
    agent: row.agent,
    systemPromptChars: row.system_prompt_chars,
    // Which principle a PROBER turn probed (migration 115, #378). Undefined before
    // the migration and null on untagged rows; only the Jev scorer's slicer reads it.
    principleId: row.principle_id ?? null,
  };
}

// Returns array of session metadata, newest first. Returns null on error.
async function listSessions() {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('sessions')
    .select('*')
    .order('last_activity', { ascending: false, nullsFirst: false });
  if (error) {
    console.error('[db] listSessions failed:', error.message);
    return null;
  }
  return data.map(_sessionRowToMeta);
}

// Returns { meta, messages } for one session. Returns null on error.
// If session doesn't exist, returns { meta: null, messages: [] }.
async function getSession(sessionId) {
  const client = getClient();
  if (!client) return null;

  const [metaRes, msgRes] = await Promise.all([
    client.from('sessions').select('*').eq('session_id', sessionId).maybeSingle(),
    client
      .from('messages')
      .select('*')
      .eq('session_id', sessionId)
      .order('timestamp', { ascending: true })
      .order('id', { ascending: true }),
  ]);

  if (metaRes.error) {
    console.error(
      `[db] getSession meta failed session=${sessionId}:`,
      metaRes.error.message,
    );
    return null;
  }
  if (msgRes.error) {
    console.error(
      `[db] getSession messages failed session=${sessionId}:`,
      msgRes.error.message,
    );
    return null;
  }

  return {
    meta: metaRes.data ? _sessionRowToMeta(metaRes.data) : null,
    messages: (msgRes.data || []).map(_messageRowToJson),
  };
}

// Deletes a session and (via ON DELETE CASCADE) all its messages.
// Returns true on success, false on error.
async function deleteSession(sessionId) {
  const client = getClient();
  if (!client) return false;
  const { error } = await client
    .from('sessions')
    .delete()
    .eq('session_id', sessionId);
  if (error) {
    console.error(
      `[db] deleteSession failed session=${sessionId}:`,
      error.message,
    );
    return false;
  }
  return true;
}

// Owner-scoped session delete (user-facing "delete this chat"). The
// .eq('user_id', userId) filter IS the security boundary — without it any
// user could delete any session by id. Cascades (migrations 009/013/015):
// messages, scores, learner_memories are CASCADE-deleted;
// credit_refunds_owed.session_id is SET NULL (financial audit row preserved).
// Returns { deleted: boolean } — false when no owned row matched
// (foreign/missing), so the endpoint can answer 404 without leaking existence.
// ✅ COLD-READ VERIFIED 2026-05-28 — security boundary (owner-scoped delete)
// Tables that carry a session_id but have NO foreign key onto sessions, so the
// CASCADE below cannot reach them. Audited against the LIVE schema 2026-08-26 (not
// the migrations — they lag): messages, scores, learner_memories and
// fluency_node_traces all cascade; these three do not, and each carries either the
// learner's user_id or a fragment of what the model saw. Leaving them behind would
// make the delete button a promise we don't keep.
//
// DELIBERATELY NOT PURGED, and each for a reason:
//   token_usage           — metering only. No learner content, and it is the cost
//                           number the pilot is measured on. Its rows are NOT
//                           removed, but they ARE de-identified: migration 100
//                           added user_id (for the subscription spend cap), so
//                           deleteAccount now nulls both user_id and session_id.
//                           The measurements survive; the identifiers do not.
//   credit_refunds_owed   — financial audit row; its FK already SET NULLs.
//   empty_turn_diagnostics, experiment_events — FK'd, already SET NULL. The first
//                           holds no learner text; the second keeps its own user_id
//                           and is cohort telemetry, not session content.
//   learner_style_nodes   — SET NULL, but the node itself SURVIVES and holds style
//                           inferences drawn from the learner. A session delete does
//                           not reach it. See the deletion audit in pilot_hub.md.
// AUDIT: this list is keyed by NAME, so a new table with a session_id and no FK
// joins the leak silently. Re-run the audit query in pilot_hub.md when adding one.
const SESSION_ORPHAN_TABLES = ['generation_failures', 'principle_generation', 'synthesis_retry_diagnostics'];

async function deleteMySession({ userId, sessionId }) {
  const client = getClient();
  if (!client) throw new Error('deleteMySession requires Supabase to be configured');
  if (!userId || !sessionId) throw new Error('deleteMySession: userId and sessionId required');
  const { data, error } = await client
    .from('sessions')
    .delete()
    .eq('session_id', sessionId)
    .eq('user_id', userId)        // LOAD-BEARING: ownership check
    .select('session_id')
    .maybeSingle();
  if (error) {
    console.error(`[db] deleteMySession failed user=${userId} session=${sessionId}:`, error.message);
    throw new Error(`deleteMySession failed: ${error.message}`);
  }
  if (!data) return { deleted: false, orphansPurged: false };

  // ORDER IS LOAD-BEARING: the ownership-scoped session delete runs FIRST and is
  // what proves the session is theirs. These tables have no user_id to scope on —
  // purging before the ownership check would let anyone erase another learner's
  // diagnostics by guessing a session id.
  //
  // Best-effort, and it does NOT fail the request: the content the learner was
  // promised is gone the moment the row above is deleted, and reporting failure
  // after an irreversible delete would tell them nothing useful. It logs loudly
  // instead, and the caller gets orphansPurged=false so it never claims more.
  let orphansPurged = true;
  for (const table of SESSION_ORPHAN_TABLES) {
    const { error: e } = await client.from(table).delete().eq('session_id', sessionId);
    if (e) {
      orphansPurged = false;
      console.error(`[db] deleteMySession: orphan purge of ${table} failed for session=${sessionId}:`, e.message);
    }
  }
  return { deleted: true, orphansPurged };
}

// ============================================================================
// ACCOUNT-LEVEL DELETION (2026-08-28)
//
// IN ONE LINE: honors the privacy policy's promise (§8, §9.1) that a user who
// asks can have their personal information deleted within 30 days.
//
// HOW THE PROMISE IS KEPT
//   §8 says "delete or de-identify". Taylor ruled 2026-08-28 for DE-IDENTIFY at
//   the auth row and HARD DELETE for everything else. The reason is a genuine
//   collision between two promises: compliance packet §4 retains payment
//   references for 7 years, but `credit_grants.user_id` and
//   `code_redemptions.user_id` are ON DELETE CASCADE — so deleting the auth user
//   would destroy the Stripe payment_intent audit trail. Keeping the auth row as
//   an opaque, un-loginable key satisfies both. Migration 096 does the auth half.
//
// THERE IS NO SELF-SERVICE BUTTON, AND THAT IS DELIBERATE.
//   Policy §9.1 promises deletion "by contacting us at support@summitproficiency.com".
//   A documented human-run procedure honors that exactly. This function is the
//   capability behind it. See notes/legal/reviewed/CANONICAL_compliance_packet.md §5.
//
// AUDIT: NOTHING CASCADES HERE. Because the auth row survives, none of the twelve
//   ON DELETE CASCADE constraints pointing at auth.users ever fire. Every content
//   table below is deleted EXPLICITLY. Do not assume a table is covered because
//   its FK says CASCADE — under this path it does not.
//
// AUDIT: these lists are keyed BY NAME. A new table holding user content joins
//   the leak silently, exactly like SESSION_ORPHAN_TABLES above. Re-run the
//   enumeration query in notes/pilot_hub.md when adding one.

// Deleted in order. Sessions and projects go FIRST because their own children
// (messages, scores, project_source_files, ...) DO cascade off them.
const ACCOUNT_USER_SCOPED_DELETES = [
  ['sessions', 'user_id'],              // cascades messages, scores, fluency_node_traces
  ['projects', 'user_id'],              // cascades project_gap_state, project_source_files, probe_materials
  ['probe_materials', 'owner_user_id'], // standalone uploads never attached to a project
  ['fluency_nodes', 'user_id'],         // cascades fluency_reps, _sentence_bank, _speed_items
  ['fluency_uploads', 'user_id'],
  ['learner_memories', 'user_id'],
  ['learner_style_nodes', 'user_id'],   // the node the SESSION delete could never reach
  ['probe_enrollments', 'user_id'],
  ['course_enrollments', 'user_id'],
  ['courses', 'owner_id'],              // AUDIT: instructor-owned courses cascade their
                                        // OTHER students' enrollments. Fine for a learner
                                        // account (zero rows); flagged for an instructor one.
  ['experiment_events', 'user_id'],
  ['free_full_session_claims', 'user_id'],
  ['interest_signups', 'user_id'],      // carries their email
  // DELETED, NOT RETAINED — and deliberately not in ACCOUNT_RETAINED_TABLES.
  //
  // Holds user_id + stripe_customer_id + stripe_subscription_id (migration 099).
  // Until 2026-09-04 it was in NO list at all: neither purged nor deliberately
  // kept, which is the same unclassified shape token_usage had. It leaked past
  // the usual protection because the table DOES carry
  // `REFERENCES auth.users(id) ON DELETE CASCADE` — but deleteAccount
  // de-identifies the auth row rather than deleting it, so that cascade never
  // fires and reads as protection while doing nothing.
  //
  // WHY DELETE RATHER THAN DE-IDENTIFY, which is what credit_grants and the auth
  // row get. Two reasons, and the second is the real one:
  //   1. user_id is the PRIMARY KEY (migration 099), so it cannot be nulled in
  //      place. De-identifying would take a schema change on a live billing table.
  //   2. This table is a CACHE, NOT A LEDGER. Migration 099 says so in its own
  //      header: Stripe is the source of truth and this mirror exists only so the
  //      paywall gate never makes a network call on a gated turn. Deleting it
  //      loses nothing Stripe does not hold, and Stripe retains the payment record
  //      for the statutory period on its own.
  //
  // KNOWN CONSEQUENCE, accepted (Taylor 2026-09-04): after a deletion Summit has
  // no LOCAL record that this person ever subscribed. A subscription payment
  // writes no credit_grants row, so unlike a credit purchase there is no local
  // financial artifact left behind. A billing dispute is answered from Stripe.
  // If local revenue reporting is ever wanted, the fix is to write a grant-style
  // row at subscription time — not to retain this one.
  ['subscriptions', 'user_id'],
  // DELETED, not retained (migration 103). The probe carve cache is DERIVED USER
  // CONTENT: a decomposition generated from the material this person uploaded. It reads
  // like infrastructure because of the word "cache", and that is exactly the trap — the
  // two deletes above take the ORIGINAL upload with it (`projects` cascades
  // probe_materials, and standalone materials are deleted by owner), so leaving this
  // behind would keep a machine-written rendering of a deleted person's material, keyed
  // to their user id, forever.
  //
  // It has no FK to auth.users on purpose (migration 103), so no cascade would ever
  // reach it and nothing but this row would notice. Deleting costs only money: the
  // next upload of the same material by a different account pays for its own carve,
  // which is already the behavior across users.
  // Migration 106. It DOES cascade from probe_materials, so deleting a material takes
  // its carve history with it — but a deletion that removes the account's materials in
  // a different order, or a row written with an owner and no surviving material, would
  // strand it. Named here for the same reason every other table is: the list is keyed
  // by NAME, and a table missing from it is concern C2.
  ['probe_carve_outcomes', 'owner_user_id'],
  ['probe_carve_cache', 'user_id'],
  ['profiles', 'user_id'],              // consent flags, cohort, balance — last
];

// No FK to auth.users AND no FK to sessions, so nothing would ever remove these.
// Purged by session id, then again by user_id to catch rows written before a
// session id existed.
const ACCOUNT_SESSION_ORPHAN_TABLES = ['generation_failures', 'principle_generation', 'synthesis_retry_diagnostics'];
const ACCOUNT_USER_ORPHAN_TABLES = ['generation_failures', 'principle_generation'];

// Reachable ONLY by email address, never by user id. Must run before the auth
// row is scrubbed, or the email needed to find them is gone for good.
const ACCOUNT_EMAIL_KEYED_TABLES = ['bypass_allowlist', 'interest_signups'];

// Retained on purpose. Every entry needs a reason or it does not belong here.
const ACCOUNT_RETAINED_TABLES = {
  credit_grants:           'payment reference (Stripe payment_intent_id) — packet §4, 7 years, statutory',
  code_redemptions:        'credit grant audit trail — financial record',
  credit_refunds_owed:     'financial audit; its session_id SET NULLs when the session goes',
  processed_stripe_events: 'webhook idempotency ledger; holds no user column at all',
  // Retained as ROWS, but de-identified on delete — see the block in deleteAccount.
  // The 'no user_id' claim this entry used to make stopped being true at migration
  // 100, which added the column for the subscription spend cap.
  token_usage:             'cost metering — no learner content; rows are RETAINED but user_id and session_id are nulled on account deletion, so they survive de-identified. The pilot cost number.',
  terms_acceptances:       'evidence of consent — packet §4 keeps these "as long as needed to evidence consent"',
  prompt_drafts:           'Taylor/Scott authored prompts, not learner data',
  // Migration 107. Retained as ROWS, de-identified on delete — see the block in
  // deleteAccount. A report about a broken upload outlives the reporter; the link
  // to them does not. Floor: the free-text message is not scrubbed.
  user_reports:            'bug/idea reports — operational records about the product, not learner data; rows are RETAINED but user_id and email are nulled on account deletion. The typed message is NOT scrubbed, so a report in which someone named themselves survives.',
  // These two survive structurally rather than by choice, and were missing from
  // this ledger until the 2026-08-28 intent-check caught it. Listed so the ledger
  // is an account of what REMAINS, not of what someone remembered to write down.
  empty_turn_diagnostics:  'session FK is SET NULL, so the row outlives the session; holds model telemetry, no learner text',
  canonical_nodes:         'course-level shared curriculum, not personal data; cascades only if it was templated off a deleted project',
  // Migration 102. One global row, no user column, so there is nothing here to
  // delete PER USER even in principle, and no learner text of any kind. It can
  // hold a session id inside its `seen` array while that session is stuck.
  //
  // AUDIT: that id is USUALLY pruned on its own — deleting the account removes the
  // session, the session stops appearing in getOpsSnapshot, and lib/ops-alerts.js
  // drops any key a readable snapshot no longer contains. Two cases where it is
  // not: while the alerter has no call site in server.js at all (true as of
  // 2026-09-15), and for as long as the `sessions` read is erroring, because keys
  // from an unreadable section are deliberately carried forward. So this is an
  // id that can OUTLIVE the account, not one that is guaranteed gone. Stated that
  // way on purpose — a deletion claim that is true only on the happy path is the
  // kind of thing Summit has told BYU it does not make.
  ops_alert_watermark:     'operator alert bookkeeping — one global row, no user column, no learner text; can still hold a stuck session id AFTER that account is deleted (it is dropped on the alerter next reading a healthy snapshot, which is not guaranteed to happen)',
  // Migration 104. Same shape and the same honest caveat as the watermark above:
  // one global row, no user column, no learner text. Keys are 'section:<id>'
  // strings — session ids and carve ids, nothing authored by a learner.
  //
  // AUDIT: the prune is BETTER than the watermark's but still not a guarantee.
  // addOpsDismissals filters the set against the keys currently live in the
  // snapshot on EVERY write, so a deleted account's session ids fall out the next
  // time anyone clears anything. The gap: if nobody ever clicks clear again, the
  // set is never rewritten and the ids sit there indefinitely. Taylor ruled
  // retained 2026-09-19 on that basis — the residue is opaque ids with no row
  // left to join them to — and it is written down rather than rounded up to
  // "deleted", because a deletion claim that holds only on the happy path is
  // exactly what Summit told BYU CES SOC it does not make.
  ops_dismissals:          'operator bookkeeping for what has been cleared from /ops.html — one global row, no user column, no learner text; keys can still hold a session id after that account is deleted (pruned against the live snapshot on the next clear, which is not guaranteed to happen)',
};

/**
 * Delete a user's account content and de-identify their auth row.
 *
 * OPERATOR-RUN, NOT USER-FACING. Called by a human handling a support@ request
 * after verifying identity (policy §9.1 reserves that right).
 *
 * @param {object}  opts
 * @param {string}  opts.userId  the auth user id
 * @param {boolean} opts.dryRun  count what WOULD be removed and change nothing
 * @returns {Promise<{deleted:boolean, dryRun:boolean, counts:object, deidentified:boolean, failures:string[]}>}
 */
async function deleteAccount({ userId, dryRun = false }) {
  const client = getClient();
  if (!client) throw new Error('deleteAccount requires Supabase to be configured');
  if (!userId) throw new Error('deleteAccount: userId required');

  const counts = {};
  const failures = [];

  // The email is needed BEFORE de-identification, to reach the one table keyed
  // by email rather than user id.
  let email = null;
  try {
    const { data } = await client.auth.admin.getUserById(userId);
    email = data && data.user ? data.user.email : null;
  } catch (e) {
    failures.push('getUserById: ' + e.message);
  }

  // Session ids first — the orphan tables below are keyed by them, and once the
  // sessions rows are gone there is no way left to find the orphans.
  const { data: sessionRows, error: sErr } = await client
    .from('sessions').select('session_id').eq('user_id', userId);
  if (sErr) throw new Error('deleteAccount: could not list sessions: ' + sErr.message);
  const sessionIds = (sessionRows || []).map((r) => r.session_id);
  counts.sessions_found = sessionIds.length;

  if (dryRun) {
    for (const [table, column] of ACCOUNT_USER_SCOPED_DELETES) {
      const { count, error } = await client
        .from(table).select('*', { count: 'exact', head: true }).eq(column, userId);
      if (error) failures.push(table + ': ' + error.message);
      else counts[table] = count || 0;
    }
    for (const table of ACCOUNT_SESSION_ORPHAN_TABLES) {
      if (!sessionIds.length) { counts[table] = 0; continue; }
      const { count, error } = await client
        .from(table).select('*', { count: 'exact', head: true }).in('session_id', sessionIds);
      if (error) failures.push(table + ': ' + error.message);
      else counts[table] = count || 0;
    }
    // A preview that omits a path lets the operator read "0 rows" as "nothing will
    // be touched", which is a different claim. Cover every path the real run takes.
    for (const table of ACCOUNT_USER_ORPHAN_TABLES) {
      const { count, error } = await client
        .from(table).select('*', { count: 'exact', head: true }).eq('user_id', userId);
      if (error) failures.push(table + '(user): ' + error.message);
      else counts[table] = Math.max(counts[table] || 0, count || 0);
    }
    if (email) {
      for (const table of ACCOUNT_EMAIL_KEYED_TABLES) {
        const { count, error } = await client
          .from(table).select('*', { count: 'exact', head: true }).eq('email', email);
        if (error) failures.push(table + '(email): ' + error.message);
        else counts[table] = Math.max(counts[table] || 0, count || 0);
      }
    }
    {
      const { count, error } = await client
        .from('bypass_codes').select('*', { count: 'exact', head: true }).eq('redeemed_by', userId);
      if (error) failures.push('bypass_codes: ' + error.message);
      else counts.bypass_codes_to_unlink = count || 0;
    }
    // token_usage is DE-IDENTIFIED rather than deleted, so it is previewed under
    // its own key — reporting it beside the deletes would tell the operator rows
    // are about to be destroyed when they are being unlinked.
    {
      let n = 0;
      const { count: byUser, error: e1 } = await client
        .from('token_usage').select('*', { count: 'exact', head: true }).eq('user_id', userId);
      if (e1) failures.push('token_usage(user): ' + e1.message); else n += byUser || 0;
      if (sessionIds.length) {
        const { count: bySession, error: e2 } = await client
          .from('token_usage').select('*', { count: 'exact', head: true }).in('session_id', sessionIds);
        if (e2) failures.push('token_usage(session): ' + e2.message); else n += bySession || 0;
      }
      counts.token_usage_to_deidentify = n;
    }
    // STOP-AND-THINK signal, not just a number: deleting an instructor's course
    // cascades OTHER students' enrollments. The operator gets an explicit flag.
    const instructorWarning = (counts.courses || 0) > 0
      ? 'REFUSING NOTHING, BUT STOP: this user owns ' + counts.courses + ' course(s). '
        + 'Deleting them cascades other students\' enrollments. Reassign the course first.'
      : null;
    return { deleted: false, dryRun: true, complete: false, counts, deidentified: false, instructorWarning, failures };
  }

  // ORDER IS LOAD-BEARING: orphans BEFORE the sessions delete that strands them.
  if (sessionIds.length) {
    for (const table of ACCOUNT_SESSION_ORPHAN_TABLES) {
      const { error } = await client.from(table).delete().in('session_id', sessionIds);
      if (error) { failures.push(table + '(session): ' + error.message); }
    }
  }

  // TOKEN_USAGE IS DE-IDENTIFIED, NOT DELETED (Taylor ruled 2026-09-04).
  //
  // Until migration 100 this table held no account identifier at all, which is
  // why it sits in ACCOUNT_RETAINED_TABLES and why Summit was able to tell BYU
  // CES SOC that the telemetry carries none. Migration 100 added user_id so
  // session-less carve spend could count against the subscription cap — and that
  // turned a de-identified table into an identified one.
  //
  // Deleting the rows would satisfy privacy but destroy the pilot's cost history:
  // this table IS the cost number ($1.04/session, $0.445/carve came from it), and
  // a departing user's spend still belongs in the aggregate. So the IDENTIFIERS
  // go and the measurements stay — the same trade migration 096 makes at the auth
  // row, applied here.
  //
  // BOTH ATTRIBUTION PATHS MUST BE COVERED or the purge is partial:
  //   - user_id     — set directly on session-less calls (the headless carve)
  //   - session_id  — how every conversational call is attributed
  // There is NO foreign key on either column (see the schema note above), so
  // nothing does this automatically, and the session_id sweep MUST run here,
  // before the sessions delete removes the ids it needs.
  //
  // AUDIT: failures are recorded, not thrown. A failure here leaves an identifier
  // behind, so it must make `complete` false — which it does, since any entry in
  // `failures` does. Never let this report a finished purge.
  if (sessionIds.length) {
    const { error } = await client
      .from('token_usage').update({ session_id: null }).in('session_id', sessionIds);
    if (error) failures.push('token_usage(session): ' + error.message);
  }
  {
    const { error } = await client
      .from('token_usage').update({ user_id: null }).eq('user_id', userId);
    if (error) failures.push('token_usage(user): ' + error.message);
  }

  // USER_REPORTS IS DE-IDENTIFIED, NOT DELETED (migration 107, 2026-09-19).
  //
  // A bug report is an operational record, not learner data: "the upload spins
  // forever on a 40MB PDF" is a fact about Summit that stays true and stays worth
  // acting on after its author closes their account. What must not survive is the
  // LINK to the person, so user_id and email are nulled and the message stays.
  // Same trade as token_usage directly above, and the same one migration 096
  // makes at the auth row itself.
  //
  // AUDIT: the message itself is free text the user typed and is NOT scrubbed —
  // someone who put their name or their professor's inside it leaves it behind.
  // That is a known floor, not an oversight: redacting free text reliably is not
  // something a null-out can do. If an operator needs a specific report gone, it
  // is a manual delete by id.
  //
  // AUDIT: a failure here leaves an identifier behind, so it is pushed onto
  // `failures` and makes the purge report incomplete. Never silent.
  {
    const { error } = await client
      .from('user_reports').update({ user_id: null, email: null }).eq('user_id', userId);
    if (error) failures.push('user_reports(user): ' + error.message);
  }
  if (email) {
    // A report filed before the account existed, or after a change of address,
    // is keyed only by the email it was filed under.
    const { error } = await client
      .from('user_reports').update({ email: null }).eq('email', email);
    if (error) failures.push('user_reports(email): ' + error.message);
  }
  for (const table of ACCOUNT_USER_ORPHAN_TABLES) {
    const { error } = await client.from(table).delete().eq('user_id', userId);
    if (error) { failures.push(table + '(user): ' + error.message); }
  }

  for (const [table, column] of ACCOUNT_USER_SCOPED_DELETES) {
    const { data, error } = await client.from(table).delete().eq(column, userId);
    if (error) { failures.push(table + ': ' + error.message); }
    // The row count is the operator's only record of an irreversible action.
    else { counts[table] = Array.isArray(data) ? data.length : 0; }
  }

  // Retained rows that merely POINT at the person get unlinked rather than removed:
  // the code itself is a financial artifact, the redeemer is personal information.
  {
    const { error } = await client.from('bypass_codes').update({ redeemed_by: null }).eq('redeemed_by', userId);
    if (error) failures.push('bypass_codes: ' + error.message);
  }
  // EMAIL-KEYED CLEANUP. Both of these are reachable only by email, so they must
  // run BEFORE de-identification destroys it.
  //
  // AUDIT: interest_signups is deleted by user_id above AND by email here, and it
  // genuinely needs both. Its user_id is nullable + ON DELETE SET NULL, so a signup
  // created before the person ever authenticated — the normal shape for an interest
  // form — carries their email with a NULL user_id and the user_id pass misses it
  // entirely. Caught by the 2026-08-28 intent-check.
  if (email) {
    for (const table of ACCOUNT_EMAIL_KEYED_TABLES) {
      const { error } = await client.from(table).delete().eq('email', email);
      if (error) failures.push(table + '(email): ' + error.message);
    }
  } else {
    failures.push('email unavailable — bypass_allowlist and pre-auth interest_signups NOT purged');
  }

  // Auth half LAST. If it ran first, a failure above would leave a de-identified
  // row whose remaining content could no longer be traced back to a request.
  let deidentified = false;
  const { data: rpcData, error: rpcErr } = await client.rpc('deidentify_auth_user', { p_user_id: userId });
  if (rpcErr) {
    failures.push('deidentify_auth_user: ' + rpcErr.message);
    console.error('[db] deleteAccount: de-identification FAILED for user=' + userId + ':', rpcErr.message);
  } else {
    deidentified = !!(rpcData && rpcData.deidentified);
  }

  // `complete` is the field an operator should read before telling a person their
  // data is gone. `deleted` only says the run happened. Reporting a partial purge
  // as a finished one is the exact failure that makes the published policy false.
  const complete = failures.length === 0 && deidentified;
  if (!complete) {
    console.error(
      '[db] deleteAccount user=' + userId + ' INCOMPLETE — do NOT tell the user it is done. '
      + failures.length + ' failure(s):', failures.join('; '),
    );
  }
  return { deleted: true, dryRun: false, complete, counts, deidentified, failures };
}

// Owner-scoped session rename. Same .eq('user_id', userId) boundary as
// deleteMySession. Writes sessions.title (migration 015). Returns
// { updated: boolean } — false when no owned row matched.
// ✅ COLD-READ VERIFIED 2026-05-28 — security boundary (owner-scoped rename)
async function renameMySession({ userId, sessionId, title }) {
  const client = getClient();
  if (!client) throw new Error('renameMySession requires Supabase to be configured');
  if (!userId || !sessionId || typeof title !== 'string') {
    throw new Error('renameMySession: userId, sessionId, title required');
  }
  const { data, error } = await client
    .from('sessions')
    .update({ title })
    .eq('session_id', sessionId)
    .eq('user_id', userId)        // LOAD-BEARING: ownership check
    .select('session_id')
    .maybeSingle();
  if (error) {
    console.error(`[db] renameMySession failed user=${userId} session=${sessionId}:`, error.message);
    throw new Error(`renameMySession failed: ${error.message}`);
  }
  return { updated: !!data };
}

// Returns ALL messages joined with their session's metadata, ordered for CSV.
// Returns null on error.
// AUDIT: Single query, full fetch. Fine at 5-10 testers (~500 rows total).
// At scale, paginate or stream. Watch this if message count grows past ~10k.
async function streamAllForCsv() {
  const client = getClient();
  if (!client) return null;

  // Postgrest relation-expansion: pulls tester_name + created_at from sessions
  // alongside each message via the FK relationship.
  const { data, error } = await client
    .from('messages')
    .select(`
      id,
      session_id,
      role,
      content,
      system_prompt_chars,
      timestamp,
      sessions!inner(tester_name, created_at)
    `)
    .order('session_id', { ascending: true })
    .order('id', { ascending: true });

  if (error) {
    console.error('[db] streamAllForCsv failed:', error.message);
    return null;
  }
  return data;
}

// ============================================================
// Token usage — fire-and-forget write, awaited read
// ============================================================
//
// Schema (Supabase `token_usage` table):
//   id                            bigserial primary key
//   session_id                    text       null  (some endpoints don't have one)
//   endpoint                      text       not null
//   model                         text       not null
//   input_tokens                  int        not null default 0
//   output_tokens                 int        not null default 0
//   cache_creation_input_tokens   int        not null default 0
//   cache_read_input_tokens       int        not null default 0
//   is_test                       boolean    not null default false  (migration 063)
//   latency_ms                    integer    null  (migration 066)
//   ttft_ms                       integer    null  (migration 067)
//   effort                        text       null  (migration 068)
//   created_at                    timestamptz not null default now()
//
// latency_ms is the wall-clock duration of the Anthropic call. NULL means "not
// measured" (all rows before migration 066), never zero — see the migration.
//
// ttft_ms is time-to-FIRST-token on a STREAMED call. NULL means "not measured"
// AND is the permanent correct value for every non-streaming call site, which
// has no first-token moment. Never zero. Pairs with latency_ms (last token);
// neither replaces the other — see migration 067.
//
// is_test marks synthetic/eval traffic (see token-usage.js isSyntheticTraffic).
// listTokenUsage returns it; token-usage.js readAllUsage filters it out so the
// admin cost dashboard reports real usage only.
//
// AUDIT: No FK on session_id — non-chat endpoints (audit/summary/continue-summary)
// fire on demand and may not have a session row yet (or session may have consent=false
// so no row was ever inserted). Cost reporting works regardless.

// ⚠ token_usage CARRIES AN ACCOUNT IDENTIFIER. KEEP IT DE-IDENTIFIABLE.
//
// This was a tripwire warning against populating `user_id`. It has since been
// populated, deliberately and with the accompanying work done — the warning is
// kept as the standing contract, because the constraint it protects is still
// real and the next person to touch this insert needs it.
//
// WHAT CHANGED. Migration 100 added token_usage.user_id so session-less calls —
// the headless decompose, which writes no session_id — count against the
// subscription spend cap. Before that, ~22% of real spend reached the cap ($0.15
// attributed of $0.67 real). subscription_period_spend() reads
// `s.user_id OR t.user_id`; both branches are now live.
//
// (The original note credited migration 099 with the column. It was 100 — 099
// shipped the cap and states explicitly that attribution goes via sessions.)
//
// WHAT THAT COST, AND WHAT PAYS FOR IT. Populating this column turned a
// de-identified table into an identified one, and TWO retention decisions in this
// file rested on it being de-identified: the session-delete exclusion list above,
// and ACCOUNT_RETAINED_TABLES. Both now say what is actually true, and
// deleteAccount NULLs `user_id` and `session_id` on this table — retaining the
// rows, because they are the pilot's cost number, while removing the identifiers.
// Taylor ruled that trade on 2026-09-04: de-identify, do not delete.
//
// THE RULE, if you add another identifying column here: it must be covered by the
// de-identification block in deleteAccount, by both attribution paths, in the SAME
// change. A left-behind identifier throws no error and fails no test that does not
// already exist — the two in account-deletion-db.test.js are what stand there now.
//
// Also still true: Summit has told BYU CES SOC in writing about what this
// telemetry carries. Changing the shape of it changes a statement made to an
// institution, not just a column.

async function _writeTokenUsage(row) {
  const client = getClient();
  const { error } = await client.from('token_usage').insert({
    session_id: row.sessionId,
    // Migration 100: direct attribution for session-less calls. NULL means
    // "attribute via session_id", NOT "ownerless".
    user_id: row.userId == null ? null : row.userId,
    endpoint: row.endpoint,
    model: row.model,
    input_tokens: row.inputTokens,
    output_tokens: row.outputTokens,
    cache_creation_input_tokens: row.cacheCreationInputTokens,
    cache_read_input_tokens: row.cacheReadInputTokens,
    // NULL = not measured, NOT zero (migration 066). Do not coerce with `|| 0`
    // here — a zero would read as "instant" and drag per-endpoint averages down.
    latency_ms: row.latencyMs == null ? null : row.latencyMs,
    // NULL = not measured or not applicable (non-streaming), NOT zero
    // (migration 067). Same no-`|| 0` rule as latency_ms above: a zero here
    // would make the blocking endpoints read as the fastest in the system.
    ttft_ms: row.ttftMs == null ? null : row.ttftMs,
    // NULL = the call site didn't explicitly request an effort level and ran at
    // the API default (migration 068). Recording a guessed level would invent
    // data; only an explicitly-set level is stored.
    effort: row.effort || null,
    is_test: row.isTest === true,
    // Migration 099. NULL = unpriced/unknown, NOT free. token-usage.js computes
    // this; see the AUDIT there on why an unknown price must not become 0.
    cost_usd: row.costUsd == null ? null : row.costUsd,
    created_at: row.createdAt,
    // Migration 109 (ruling #117): usage on a SCHOOL's own AI key, which billing
    // must exclude. Sent ONLY when true, so every Summit-paid insert is unchanged
    // and keeps working before the migration is applied.
    // AUDIT: apply migration 109 BEFORE configuring any school (SCHOOL_AI_SETTINGS),
    // or every school-key usage insert fails with "column does not exist" and that
    // spend goes unrecorded (logged, never thrown).
    ...(row.schoolOwnKey === true ? { school_own_key: true } : {}),
  });
  if (error) throw new Error(`insert token_usage: ${error.message}`);
}

// Fire-and-forget. Caller does NOT await. Returns true if Supabase is configured
// (write was spawned), false if not (caller should fall back to CSV).
function recordTokenUsage(row) {
  if (!isEnabled()) return false;
  _writeTokenUsage(row).catch((err) => {
    console.error(
      `[db] recordTokenUsage failed session=${row.sessionId} endpoint=${row.endpoint}:`,
      err.message,
    );
  });
  return true;
}

// #176: empty-turn diagnostics. One row per empty A3 turn (migration 052),
// written fire-and-forget from the /api/chat a3EmptyTurn block. Mirrors the
// _writeTokenUsage / recordTokenUsage split above. Telemetry only — never gates
// or blocks the learner flow.
async function _writeEmptyTurnDiag(row) {
  const client = getClient();
  const { error } = await client.from('empty_turn_diagnostics').insert({
    session_id: row.sessionId,
    agent: row.agent,
    stop_reason: row.stopReason,
    output_tokens: row.outputTokens,
    input_tokens: row.inputTokens,
    model: row.model,
    thinking_block_seen: row.thinkingBlockSeen,
    text_delta_count: row.textDeltaCount,
    latency_ms: row.latencyMs,
    end_loop_detected: row.endLoopDetected,
    metadata: row.metadata ?? null,
  });
  if (error) throw new Error(`insert empty_turn_diagnostics: ${error.message}`);
}

// Fire-and-forget. Caller does NOT await. Returns true if Supabase is configured
// (write spawned), false if not. A missing table (migration 052 not yet run)
// surfaces as a logged insert error, not a throw — safe to deploy before the
// migration lands (diagnostics simply don't record until the table exists).
function recordEmptyTurnDiag(row) {
  if (!isEnabled()) return false;
  _writeEmptyTurnDiag(row).catch((err) => {
    console.error(
      `[db] recordEmptyTurnDiag failed session=${row.sessionId}:`,
      err.message,
    );
  });
  return true;
}

// #193: synthesis-retry diagnostics. One row per FAILED A2 synthesis attempt
// (migration 057), written fire-and-forget from synthesizeAndStore's retry loop.
// Mirrors the recordEmptyTurnDiag split above. Telemetry only — NEVER gates or
// blocks synthesis. Captures the Ajv error path/keyword so the ~10% retry cause
// is diagnosable (which schema rule A2 trips) instead of a static guess.
async function _writeSynthesisRetryDiag(row) {
  const client = getClient();
  const { error } = await client.from('synthesis_retry_diagnostics').insert({
    session_id: row.sessionId ?? null,
    attempt_number: row.attemptNumber,
    failure_type: row.failureType,
    ajv_errors: row.ajvErrors ?? null,
    output_tokens: row.outputTokens ?? null,
    model: row.model ?? null,
  });
  if (error) throw new Error(`insert synthesis_retry_diagnostics: ${error.message}`);
}

// Fire-and-forget. Caller does NOT await. Returns true if Supabase is configured
// (write spawned), false if not. A missing table (migration 057 not yet run)
// surfaces as a logged insert error, not a throw — safe to deploy before the
// migration lands (diagnostics simply don't record until the table exists).
function recordSynthesisRetry(row) {
  if (!isEnabled()) return false;
  _writeSynthesisRetryDiag(row).catch((err) => {
    console.error(
      `[db] recordSynthesisRetry failed session=${row.sessionId}:`,
      err.message,
    );
  });
  return true;
}

// Returns ALL token_usage rows (snake_case from Postgres). Returns null on error.
// AUDIT: Single full fetch — fine for 5-10 testers. Same scaling watch as
// streamAllForCsv.
async function listTokenUsage() {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('token_usage')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[db] listTokenUsage failed:', error.message);
    return null;
  }
  return data;
}

// ============================================================
// Paywall — profiles + credit operations (Phase 2B)
// ============================================================
//
// The actual credit math lives in two Postgres functions (see
// migrations/002_refund_credit_function.sql):
//   - atomic_decrement_credit(user_id) → new balance, or NULL if not decremented
//   - refund_credit_and_log(user_id, session_id, reason, credits) → void
// These are RPC-called below so the check-and-subtract / log-and-credit pairs
// happen in single SQL statements / transactions. Supabase JS .update() cannot
// express value-relative writes (`credit_balance - 1`), and a two-write JS
// version has a real partial-failure mode on a paywall trust boundary.

// Reads the profile row for a user. Returns null when Supabase is unconfigured,
// userId is missing, the row doesn't exist, or on a query error. Caller treats
// null as "cannot determine credit state" — the session-start gate then 500s
// (defensive — handle_new_auth_user trigger should make this never happen).
async function getProfile(userId) {
  const client = getClient();
  if (!client || !userId) return null;
  const { data, error } = await client
    .from('profiles')
    .select('user_id, credit_balance, total_paid_sessions, is_bypass, onboarding_completed, consent_research')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getProfile failed user=${userId}:`, error.message);
    return null;
  }
  if (!data) return null;
  return {
    userId: data.user_id,
    creditBalance: data.credit_balance,
    totalPaidSessions: data.total_paid_sessions,
    isBypass: data.is_bypass,
    onboardingCompleted: !!data.onboarding_completed,
    // Per-account research consent (migration 018). Surfaced here so the Probe
    // flow can stamp sessions.consent on persisted probe rows (the probe chat
    // body doesn't carry a per-session consent flag). Feeds migration 023's
    // consent-filtered research views. NULL until the user hits the consent
    // screen; treat NULL as "not consenting" at the write site.
    consentResearch: data.consent_research,
  };
}

// Read the navigational instructor role (migration 061).
//
// AUDIT: deliberately NOT folded into getProfile's SELECT. getProfile has ~10
// consumers (paywall gate, probe-chat, curriculum-designer, chat routing); if
// this code deployed before migration 061 were applied, an unknown column would
// error the shared SELECT and getProfile would return null for ALL of them.
// Isolated here, a missing column degrades exactly one thing — routing.
//
// RETURNS true / false / null. null = THE READ FAILED, i.e. unknown (2026-10-06,
// ruling #123). It used to return false, which GET /api/me/role passed on as a
// confident "student": one transient error sent a prof to the student home AND
// made sign-in overwrite their correct browser hint. Callers that only ask "is
// this an instructor?" (decideLanding, decideMenu) check `=== true`, so null
// still reads as not-an-instructor there; /api/me/role turns null into a 503.
async function getInstructorRole(userId) {
  const client = getClient();
  if (!client || !userId) return false;
  const { data, error } = await client
    .from('profiles')
    .select('is_instructor')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getInstructorRole failed user=${userId}:`, error.message);
    return null;    // unknown — never a confident "student" (see header)
  }
  return !!(data && data.is_instructor);
}

// Set the navigational instructor role. Two-way: welcome.html's "I teach a
// course" choice sets it true, the settings.html toggle flips it either way.
//
// AUDIT: userId comes from req.user_id (the verified JWT) at every call site,
// never from a request body — otherwise any signed-in user could flip another
// account's role.
async function setInstructorRole(userId, isInstructor) {
  const client = getClient();
  if (!client || !userId) return false;
  const { error } = await client
    .from('profiles')
    .update({ is_instructor: !!isInstructor, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
  if (error) {
    console.error(`[db] setInstructorRole failed user=${userId}:`, error.message);
    throw new Error(error.message);
  }
  return true;
}

// Mark the user as having completed the first-run welcome flow (learner/
// instructor choice, course join/create, or access-code redemption). Called by
// POST /api/me/complete-onboarding. Idempotent — flipping an already-true flag
// is a harmless no-op. Throws on DB error so the endpoint surfaces a 500 rather
// than silently leaving the user stuck re-seeing the welcome page.
async function setOnboardingCompleted(userId) {
  const client = getClient();
  if (!client) throw new Error('setOnboardingCompleted requires Supabase to be configured');
  if (!userId) throw new Error('setOnboardingCompleted: userId required');
  const { error } = await client
    .from('profiles')
    .update({ onboarding_completed: true, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
  if (error) {
    console.error(`[db] setOnboardingCompleted failed user=${userId}:`, error.message);
    throw new Error(`setOnboardingCompleted failed: ${error.message}`);
  }
  return true;
}

// True if the user OWNS (manager) OR is ENROLLED in at least one course.
// The post-login router (lib/landing.js decideLanding) uses this as the durable
// substitute for a stored learner/instructor role: any course → dashboard; a
// free user with no course + no credits → chat/Probe. HEAD count(*) on both
// tables — cheap, no row transfer.
// AUDIT: returns false on DB error (safe default). A transient error only ever
// downgrades a free user to Probe; it never blocks the dashboard for a paying
// or bypass user, because those decideLanding branches don't depend on this.
async function userHasAnyCourse(userId) {
  const client = getClient();
  if (!client || !userId) return false;
  try {
    const head = { count: 'exact', head: true };
    const [ownedRes, enrolledRes] = await Promise.all([
      client.from('courses').select('*', head).eq('owner_id', userId),
      client.from('course_enrollments').select('*', head).eq('user_id', userId),
    ]);
    return (ownedRes.count || 0) + (enrolledRes.count || 0) > 0;
  } catch (err) {
    console.error(`[db] userHasAnyCourse failed user=${userId}:`, err.message);
    return false;
  }
}

// Per-user state used by /api/me/state for (a) the post-sign-in consent gate
// and (b) the pre-session-brief gating in index.html. consentSeenAt is the
// load-bearing "user has been through the consent flow" flag (NULL → redirect
// to /intro.html). hasActivity is true if the user has ANY sessions, personal
// projects, owned courses, or course enrollments — used by index.html to skip
// the pre-session brief for returning users (parallel to the dashboard's
// userIsNew gating). Returns null on DB error.
// ✅ COLD-READ VERIFIED 2026-05-30 (per-user state: consent gate + activity for brief gating)
async function getMyState(userId) {
  const client = getClient();
  if (!client || !userId) return null;
  try {
    const { data: profile, error: pErr } = await client
      .from('profiles')
      .select('consent_seen_at, consent_research, consent_memory')
      .eq('user_id', userId)
      .maybeSingle();
    if (pErr) {
      console.error(`[db] getMyState profile failed user=${userId}:`, pErr.message);
      return null;
    }
    // Activity counts via HEAD count(*) — cheap, no row data transfer.
    const head = { count: 'exact', head: true };
    const [sessRes, projRes, courseOwnedRes, enrolledRes] = await Promise.all([
      client.from('sessions').select('*', head).eq('user_id', userId),
      client.from('projects').select('*', head).eq('user_id', userId).is('course_id', null).eq('is_template', false),
      client.from('courses').select('*', head).eq('owner_id', userId),
      client.from('course_enrollments').select('*', head).eq('user_id', userId),
    ]);
    const total =
      (sessRes.count || 0) +
      (projRes.count || 0) +
      (courseOwnedRes.count || 0) +
      (enrolledRes.count || 0);
    return {
      consentSeenAt: profile ? profile.consent_seen_at : null,
      consentResearch: profile ? profile.consent_research : null,
      consentMemory: profile ? profile.consent_memory : null,
      hasActivity: total > 0,
    };
  } catch (err) {
    console.error(`[db] getMyState failed user=${userId}:`, err.message);
    return null;
  }
}

// Persist consent to profiles. consent_seen_at is set once (the first time
// the user submits) and preserved forever after — that's the per-account
// "consent UI has been shown" gate. The research/memory flags are
// rewritable (they can come back to /intro.html or /settings.html and
// change them). Returns the resulting state row. Throws on DB error.
// ✅ COLD-READ VERIFIED 2026-05-30 (first-POST stamps consent_seen_at forever; flags rewritable)
async function setConsent(userId, { research, memory }) {
  const client = getClient();
  if (!client) throw new Error('setConsent requires Supabase to be configured');
  if (!userId) throw new Error('setConsent: userId required');
  const { data: existing, error: rErr } = await client
    .from('profiles')
    .select('consent_seen_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (rErr) {
    console.error(`[db] setConsent read failed user=${userId}:`, rErr.message);
    throw new Error(`setConsent read failed: ${rErr.message}`);
  }
  const seenAt =
    existing && existing.consent_seen_at
      ? existing.consent_seen_at
      : new Date().toISOString();
  const update = {
    consent_seen_at: seenAt,
    updated_at: new Date().toISOString(),
  };
  // Only overwrite a flag if the caller actually sent it (null/undefined → leave as is).
  if (research !== null && research !== undefined) update.consent_research = !!research;
  if (memory !== null && memory !== undefined) update.consent_memory = !!memory;
  const { error: uErr } = await client
    .from('profiles')
    .update(update)
    .eq('user_id', userId);
  if (uErr) {
    console.error(`[db] setConsent update failed user=${userId}:`, uErr.message);
    throw new Error(`setConsent update failed: ${uErr.message}`);
  }
  return {
    consentSeenAt: seenAt,
    consentResearch: update.consent_research !== undefined ? update.consent_research : null,
    consentMemory: update.consent_memory !== undefined ? update.consent_memory : null,
  };
}

// Record that the user ticked the "I accept the Terms of Service and Privacy
// Policy" box (migration 095). Append-only: one row per (user, terms version,
// privacy version), so re-accepting the same documents is a silent no-op and
// accepting a NEW version adds a row rather than overwriting the old one.
//
// The versions are what the BROWSER displayed, not what the server currently
// serves — a user reading a cached page agreed to the text on that page. Only
// accepted_at is server-stamped (the column default), so the timestamp cannot
// be forged even though the version string can.
//
// AUDIT: this is best-effort at its only call site. A failure here does not
// block account creation, which means an account can exist with no acceptance
// row. That is the deliberate trade — refusing to create the account because a
// bookkeeping insert failed is worse — but it also means the table is a
// near-complete record, not a guaranteed one. Query for profiles with no
// terms_acceptances row if you ever need to backfill.
async function recordTermsAcceptance(userId, { termsVersion, privacyVersion, source }) {
  const client = getClient();
  if (!client) throw new Error('recordTermsAcceptance requires Supabase to be configured');
  if (!userId) throw new Error('recordTermsAcceptance: userId required');
  if (!termsVersion || !privacyVersion) {
    throw new Error('recordTermsAcceptance: termsVersion and privacyVersion required');
  }
  const row = {
    user_id: userId,
    terms_version: String(termsVersion),
    privacy_version: String(privacyVersion),
    source: source ? String(source) : 'signup',
  };
  // onConflict matches the UNIQUE in migration 095. ignoreDuplicates → the
  // second acceptance of the same pair is a no-op instead of a 23505 error.
  const { error } = await client
    .from('terms_acceptances')
    .upsert(row, {
      onConflict: 'user_id,terms_version,privacy_version',
      ignoreDuplicates: true,
    });
  if (error) {
    console.error(`[db] recordTermsAcceptance failed user=${userId}:`, error.message);
    throw new Error(`recordTermsAcceptance failed: ${error.message}`);
  }
  return { recorded: true, termsVersion: row.terms_version, privacyVersion: row.privacy_version };
}

// The newest version of each legal document this user has ever accepted
// (migration 095). Feeds the re-acceptance gate in lib/legal-versions.js.
//
// Reads ALL of the user's rows and takes the max per document rather than the
// newest row, because the two versions move independently: a user can accept
// terms '2026-09-15' paired with privacy '2026-08-28', and the newest ROW would
// then under-report nothing while an ORDER BY on one column would under-report
// the other. There are at most a handful of rows per user, so this is cheap.
//
// Returns { terms: string|null, privacy: string|null }. A read failure returns
// nulls, which the gate reads as "behind" — fail CLOSED on purpose. The failure
// mode of failing open is that a user who owes acceptance silently skips it,
// which is the exact thing this gate exists to prevent.
//
// AUDIT: fail-closed means a DB outage sends everyone to the re-accept screen
// instead of into Summit. That is only reachable when MINIMUM is non-null in
// lib/legal-versions.js (the gate is inert until Taylor flips it), and a DB
// outage already breaks the rest of the landing path anyway.
async function getLatestTermsAcceptance(userId) {
  const client = getClient();
  if (!client || !userId) return { terms: null, privacy: null };
  const { data, error } = await client
    .from('terms_acceptances')
    .select('terms_version, privacy_version')
    .eq('user_id', userId);
  if (error) {
    console.error(`[db] getLatestTermsAcceptance failed user=${userId}:`, error.message);
    return { terms: null, privacy: null };
  }
  let terms = null;
  let privacy = null;
  for (const row of data || []) {
    if (row.terms_version && (terms === null || row.terms_version > terms)) terms = row.terms_version;
    if (row.privacy_version && (privacy === null || row.privacy_version > privacy)) privacy = row.privacy_version;
  }
  return { terms, privacy };
}

// getProbeStartAgreements — has this user put the two agreements a probe needs on
// record? (Taylor, ruling #94, 2026-10-05.) A probe reports the student's name and
// gaps to their professor, so a FRESH one does not start without:
//   terms   — any terms_acceptances row (migration 095). Staleness against the legal
//             floor is the landing gate's job (lib/legal-versions.js); this asks only
//             "is there a record at all" — 47 of 67 live accounts had none on
//             2026-10-05, because they predate the table.
//   consent — profiles.consent_seen_at, stamped once by /api/me/consent (setConsent
//             above). The research/memory flags may be true OR false; withdrawing
//             research consent does not stop someone taking a probe.
// Returns { terms: bool, consent: bool }. THROWS on a read error — unlike
// getLatestTermsAcceptance's nulls — so the caller can tell "missing" from "could
// not check" and refuse rather than either minting or blaming the student.
async function getProbeStartAgreements(userId) {
  const client = getClient();
  if (!client) throw new Error('getProbeStartAgreements requires Supabase to be configured');
  if (!userId) return { terms: false, consent: false };
  const [termsRes, profileRes] = await Promise.all([
    client.from('terms_acceptances').select('user_id').eq('user_id', userId).limit(1),
    client.from('profiles').select('consent_seen_at').eq('user_id', userId).maybeSingle(),
  ]);
  const err = termsRes.error || profileRes.error;
  if (err) {
    console.error(`[db] getProbeStartAgreements failed user=${userId}:`, err.message);
    throw new Error(`getProbeStartAgreements failed: ${err.message}`);
  }
  const termsRows = Array.isArray(termsRes.data) ? termsRes.data : (termsRes.data ? [termsRes.data] : []);
  return {
    terms: termsRows.length > 0,
    consent: !!(profileRes.data && profileRes.data.consent_seen_at),
  };
}

// Atomically decrements credit_balance by 1, only if the user has credits.
// Returns { success: true, newBalance } on a successful decrement, or
// { success: false, reason } when no decrement happened.
//
// AUDIT: The RPC returns the new balance (int) or NULL. NULL means either
// the profile is missing OR credit_balance was 0 — caller treats both as
// "decrement failed." In our call path the gate at first turn already
// confirmed credit > 0 + profile exists, so this should only fail under
// races (2 tabs both reaching end_intake) — those are expected and handled.
async function atomicDecrementCredit(userId) {
  const client = getClient();
  if (!client) throw new Error('atomicDecrementCredit requires Supabase to be configured');
  if (!userId) return { success: false, reason: 'missing_user_id' };

  const { data, error } = await client.rpc('atomic_decrement_credit', {
    p_user_id: userId,
  });
  if (error) {
    console.error(`[db] atomicDecrementCredit failed user=${userId}:`, error.message);
    throw new Error(`atomicDecrementCredit failed: ${error.message}`);
  }
  if (data === null || data === undefined) {
    return { success: false, reason: 'insufficient_credits_or_missing_profile' };
  }
  return { success: true, newBalance: data };
}

// ============================================================
// Subscriptions — $7.99/mo full access (migration 099)
// ============================================================
//
// Stripe is the source of truth. These functions read/write a local mirror so
// the paywall gate can decide whether to serve a turn without a network call.
//
// ACCESS RULE, in one place so it cannot drift: a subscription grants access
// when status is 'active' or 'trialing'. Everything else does not. cancel_at_
// period_end is deliberately NOT part of it — a user who cancels keeps what
// they paid for until current_period_end (Taylor ruled 2026-09-01), and gating
// on the flag would cut them off the moment they clicked cancel.
const SUBSCRIPTION_ACTIVE_STATUSES = new Set(['active', 'trialing']);

// Stripe's dunning window. When a renewal charge fails, the subscription goes
// `past_due` and Stripe retries on a schedule (Smart Retries: ~4 attempts over
// ~2 weeks by default), emailing the customer each time. Only when the retries
// are exhausted does it move to `canceled` or `unpaid`.
//
// GRACE, NOT ACCESS. This is deliberately NOT folded into
// SUBSCRIPTION_ACTIVE_STATUSES: `isActive` still means "paid and current", and
// six consumers depend on that meaning (routing, the landing payload, the
// success page, the designer's access label). Grace is a second, narrower
// question — "does this person still have a live billing relationship" — and
// exactly two places ask it: the access gate, and create-checkout's
// duplicate guard.
//
// REVERSES A PRIOR DEFAULT. tests/unit/subscription-access.test.js formerly
// pinned "past_due must NOT grant access". Taylor ruled 2026-09-09 to follow
// the industry standard instead: keep serving during the retry window, show a
// fix-your-card link, and refuse a second checkout. Cutting a customer off on
// the first failed retry — often a routine card expiry — while Stripe is still
// trying to charge them is the harsher, more surprising outcome.
//
// `unpaid` is NOT here on purpose: it means the retries are DONE. Adding it
// would serve someone Stripe has given up on.
const SUBSCRIPTION_GRACE_STATUSES = new Set(['past_due']);

// Read a user's subscription. Returns null when they have none.
// Never throws — a subscription read failure must degrade to "no subscription"
// rather than break the turn, because the credit path is still a valid way in.
async function getSubscription(userId) {
  const client = getClient();
  if (!client || !userId) return null;
  const { data, error } = await client
    .from('subscriptions')
    .select('user_id, stripe_customer_id, stripe_subscription_id, status, current_period_start, current_period_end, cancel_at_period_end, spend_cap_usd')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getSubscription failed user=${userId}:`, error.message);
    return null;
  }
  if (!data) return null;
  return {
    userId: data.user_id,
    stripeCustomerId: data.stripe_customer_id,
    stripeSubscriptionId: data.stripe_subscription_id,
    status: data.status,
    currentPeriodStart: data.current_period_start,
    currentPeriodEnd: data.current_period_end,
    cancelAtPeriodEnd: data.cancel_at_period_end === true,
    spendCapUsd: data.spend_cap_usd == null ? null : Number(data.spend_cap_usd),
    // Derived once here so no call site re-implements the status check.
    isActive: SUBSCRIPTION_ACTIVE_STATUSES.has(data.status),
    // In Stripe's retry window: still owed access, still cannot buy again.
    inGracePeriod: SUBSCRIPTION_GRACE_STATUSES.has(data.status),
  };
}

// Resolve the OWNER of a Stripe subscription/customer.
//
// WHY THIS EXISTS: only `checkout.session.completed` carries client_reference_id
// (our user id). Every later subscription event — renewals, cancellations,
// payment failures — identifies the customer by Stripe ids only. Without this
// lookup those events have no user to apply to and the local mirror goes stale
// the moment anything changes after signup.
//
// Prefers the subscription id (exact); falls back to customer id, which covers
// the case where a subscription was replaced but the customer persists.
async function getSubscriptionByStripe({ subscriptionId, customerId }) {
  const client = getClient();
  if (!client) return null;
  for (const [column, value] of [
    ['stripe_subscription_id', subscriptionId],
    ['stripe_customer_id', customerId],
  ]) {
    if (!value) continue;
    const { data, error } = await client
      .from('subscriptions')
      .select('user_id, stripe_customer_id, stripe_subscription_id, status')
      .eq(column, value)
      .maybeSingle();
    if (error) {
      console.error(`[db] getSubscriptionByStripe ${column} failed:`, error.message);
      continue;
    }
    if (data) return { userId: data.user_id, stripeCustomerId: data.stripe_customer_id, stripeSubscriptionId: data.stripe_subscription_id, status: data.status };
  }
  return null;
}

// Upsert from a Stripe webhook. Keyed on user_id (one row per user), so a
// resubscribe overwrites the old row and carries the new Stripe ids with it.
//
// AUDIT: THROWS on failure, unlike getSubscription. A webhook that cannot
// persist must return 500 so Stripe retries — swallowing it would leave a
// paying customer with no access and no trace.
async function upsertSubscription({
  userId, stripeCustomerId, stripeSubscriptionId, status,
  currentPeriodStart, currentPeriodEnd, cancelAtPeriodEnd,
}) {
  const client = getClient();
  if (!client) throw new Error('upsertSubscription requires Supabase to be configured');
  if (!userId) throw new Error('upsertSubscription requires a userId');
  const { error } = await client
    .from('subscriptions')
    .upsert({
      user_id: userId,
      stripe_customer_id: stripeCustomerId,
      stripe_subscription_id: stripeSubscriptionId,
      status,
      current_period_start: currentPeriodStart,
      current_period_end: currentPeriodEnd,
      cancel_at_period_end: cancelAtPeriodEnd === true,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
  if (error) throw new Error(`upsertSubscription: ${error.message}`);
  return true;
}

// USD spent on this user's model calls since `since` (their period start).
//
// AUDIT: returns null — NOT 0 — when the read fails. 0 would read as "spent
// nothing" and hand a subscriber unlimited access on a transient DB blip; the
// caller decides what an unknown spend means (it fails OPEN, serving the turn,
// because blocking a paying user on a read error is the worse failure).
async function getPeriodSpendUsd(userId, since) {
  const client = getClient();
  if (!client || !userId || !since) return null;
  const { data, error } = await client.rpc('subscription_period_spend', {
    p_user_id: userId,
    p_since: since,
  });
  if (error) {
    console.error(`[db] getPeriodSpendUsd failed user=${userId}:`, error.message);
    return null;
  }
  const n = Number(data);
  return Number.isFinite(n) ? n : null;
}

// ============================================================
// Why Summit — free-taste entitlement (migration 032)
// Reuses free_full_session_claims (3-state: no row=available,
// 'in_progress'=claimed/resumable, 'consumed'=used). See
// notes/specs/why_summit_spec.md + notes/plans/why_summit_plan.md.
// ============================================================

// Read the user's free-taste entitlement state.
// No row  -> { status:'available' } (never claimed).
// Error   -> null (caller treats null as "cannot determine" → 500, mirroring getProfile).
async function getWhySummitEntitlement(userId) {
  const client = getClient();
  if (!client || !userId) return { status: 'available', sessionId: null, consumedAt: null };
  const { data, error } = await client
    .from('free_full_session_claims')
    .select('status, session_id, consumed_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getWhySummitEntitlement failed user=${userId}:`, error.message);
    return null;
  }
  if (!data) return { status: 'available', sessionId: null, consumedAt: null };
  return { status: data.status, sessionId: data.session_id, consumedAt: data.consumed_at };
}

// Atomically claim the one free taste for this user, stamping status='in_progress'
// and the session_id. Returns TRUE iff THIS call won the (one-per-user) claim;
// FALSE means a row already exists (in_progress or consumed) — the caller then
// reads the row to decide resume-vs-blocked. Race-safe via the RPC's
// INSERT ... ON CONFLICT DO NOTHING (mirrors atomicDecrementCredit).
async function claimFreeSession(userId, sessionId) {
  const client = getClient();
  if (!client) throw new Error('claimFreeSession requires Supabase to be configured');
  if (!userId || !sessionId) return false;
  const { data, error } = await client.rpc('atomic_claim_free_session', {
    p_user_id: userId,
    p_session_id: sessionId,
  });
  if (error) {
    console.error(`[db] claimFreeSession failed user=${userId} session=${sessionId}:`, error.message);
    throw new Error(`claimFreeSession failed: ${error.message}`);
  }
  return data === true;
}

// Flip the free taste in_progress -> consumed (called at end_loop / A4 path).
// Idempotent: the SQL guards on status='in_progress', so a second/concurrent
// completion returns FALSE (no double-consume). Spec A14/F5/F9.
async function consumeFreeSession(userId) {
  const client = getClient();
  if (!client) throw new Error('consumeFreeSession requires Supabase to be configured');
  if (!userId) return false;
  const { data, error } = await client.rpc('consume_free_session', { p_user_id: userId });
  if (error) {
    console.error(`[db] consumeFreeSession failed user=${userId}:`, error.message);
    throw new Error(`consumeFreeSession failed: ${error.message}`);
  }
  return data === true;
}

// TRUE iff the user has at least one COMPLETED probe-v2 session — the hard
// prerequisite for entering Why Summit (spec F1). Completion = a session at
// phase='probe_v2_report' with probe_completion='complete' (set by
// persistProbeReports). Fail-safe: a query error returns FALSE, which routes
// the user to the probe rather than wrongly handing out the free taste.
async function hasCompletedProbe(userId) {
  const client = getClient();
  if (!client || !userId) return false;
  const { data, error } = await client
    .from('sessions')
    .select('session_id')
    .eq('user_id', userId)
    .eq('phase', 'probe_v2_report')
    .eq('probe_completion', 'complete')
    .limit(1);
  if (error) {
    console.error(`[db] hasCompletedProbe failed user=${userId}:`, error.message);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

// The learner-facing report from the user's MOST RECENT completed probe-v2
// session — the Why-Summit seed source (spec A6/§1.3, option 1). Returns
// { studentReport, materialId } or null if the user has no completed probe.
// FIREWALL: selects probe_student_report ONLY (Scott's learner-facing prose) —
// NEVER probe_payload (the answer key/rubric), which must not reach A1.
async function getLatestCompletedProbeReport(userId) {
  const client = getClient();
  if (!client || !userId) return null;
  const { data, error } = await client
    .from('sessions')
    .select('probe_student_report, material_id')
    .eq('user_id', userId)
    .eq('phase', 'probe_v2_report')
    .eq('probe_completion', 'complete')
    .order('probe_scored_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error(`[db] getLatestCompletedProbeReport failed user=${userId}:`, error.message);
    return null;
  }
  if (!data || !data.probe_student_report) return null;
  return { studentReport: data.probe_student_report, materialId: data.material_id ?? null };
}

// Refunds 1 credit (default) AND inserts a credit_refunds_owed audit row.
// Both writes happen in a single Postgres transaction (see migration 002) —
// partial failure cannot leave an orphan log row or silent credit loss.
//
// Returns true on success, false on error. AUDIT: This is a recovery path
// (called after A2 has already failed), so on error we log + return false
// rather than throw. The caller has nothing better to do than warn the user
// "synthesis failed" — which is already happening regardless.
async function refundCreditAndLog(userId, sessionId, reason, refundCredits = 1) {
  const client = getClient();
  if (!client) {
    console.error('[db] refundCreditAndLog: Supabase not configured');
    return false;
  }
  if (!userId || !sessionId || !reason) {
    console.error(
      `[db] refundCreditAndLog: missing args user=${userId} session=${sessionId} reason=${reason}`,
    );
    return false;
  }

  const { error } = await client.rpc('refund_credit_and_log', {
    p_user_id: userId,
    p_session_id: sessionId,
    p_reason: reason,
    p_credits: refundCredits,
  });
  if (error) {
    console.error(
      `[db] refundCreditAndLog failed user=${userId} session=${sessionId}:`,
      error.message,
    );
    return false;
  }
  return true;
}

// Inserts a minimal session row at gate-time with user_id + is_bypass_session
// stamped. Lets the row exist before recordChatExchange runs later (post-SSE
// done) — needed because: (1) credit_refunds_owed has an FK to sessions, so
// a refund mid-synthesis would fail without the row, (2) end_intake decrement
// needs to read is_bypass_session to skip bypass users.
//
// recordChatExchange's existing branch logic finds this row and UPDATEs
// message_count + tester_name + consent on it (no insert conflict).
//
// AUDIT: Idempotent via ON CONFLICT — if the row already exists (re-entry,
// double-click, retry after network blip), we don't overwrite or error.
async function insertSessionStub({
  sessionId,
  userId,
  isBypassSession,
  projectId = null,
  bypassProjectCurriculum = false,
  tasteVariant = null,
  // Migration 099. Defaulted to 'credits' so any caller that predates the
  // subscription path keeps its exact previous behaviour at the decrement sites.
  accessMode = 'credits',
}) {
  const client = getClient();
  if (!client) throw new Error('insertSessionStub requires Supabase to be configured');
  if (!sessionId || !userId) {
    throw new Error(`insertSessionStub: sessionId and userId are required`);
  }
  const now = new Date().toISOString();
  const row = {
    session_id: sessionId,
    user_id: userId,
    is_bypass_session: !!isBypassSession,
    access_mode: accessMode,
    created_at: now,
    last_activity: now,
    message_count: 0,
    consent: false,
  };
  // AUDIT: project_id is optional — null means standalone session. Only set
  // when the client passed a project_id in the first /api/chat request.
  if (projectId) row.project_id = projectId;
  // AUDIT: bypass_project_curriculum is only meaningful when project_id is
  // set. Frontend passes ?standalone=1 alongside ?projectId=X to mark a
  // standalone-in-project session (shares memory, skips curriculum).
  if (bypassProjectCurriculum) row.bypass_project_curriculum = true;
  // Why Summit free taste — stamp the frozen variant at session creation so
  // every downstream read (A1/A2/A3 picks, gate, consume) sees it (migration 032).
  if (tasteVariant) row.taste_variant = tasteVariant;
  const { error } = await client.from('sessions').upsert(
    row,
    { onConflict: 'session_id', ignoreDuplicates: true },
  );
  if (error) throw new Error(`insertSessionStub failed: ${error.message}`);
}

// Mint a GUEST Demo Mode session row (taste_variant='demo', user_id=null).
// Unlike insertSessionStub, a NULL user is legal here — Demo Mode is public and
// uncharged, so there is no owner. Idempotent (upsert + ignoreDuplicates) so a
// POST /api/demo/start retry with the same id is a no-op. The 'demo' variant is
// what routes A1/A2/A3 to the demo/agent*_demo_standalone prompts; user_id=null
// is what makes every credit-decrement and why_summit consume/score hook skip
// (they gate on a non-null userId or === 'why_summit'). Requires migration 037
// (the sessions.taste_variant CHECK must allow 'demo').
// AUDIT: deliberately does NOT take userId/projectId — a demo session is always
// standalone + ownerless. If a future "logged-in demo" is needed, add a separate
// path rather than widening this one (keeps the ownerless invariant obvious).
async function insertDemoSessionStub({ sessionId }) {
  const client = getClient();
  if (!client) throw new Error('insertDemoSessionStub requires Supabase to be configured');
  if (!sessionId) throw new Error('insertDemoSessionStub: sessionId is required');
  const now = new Date().toISOString();
  const row = {
    session_id: sessionId,
    user_id: null,
    is_bypass_session: false,
    taste_variant: 'demo',
    created_at: now,
    last_activity: now,
    message_count: 0,
    consent: false,
  };
  const { error } = await client.from('sessions').upsert(
    row,
    { onConflict: 'session_id', ignoreDuplicates: true },
  );
  if (error) throw new Error(`insertDemoSessionStub failed: ${error.message}`);
}

// ============================================================
// Stripe payments — atomic credit grant + refund (Phase 2C/Stripe)
// ============================================================
//
// Both wrap Postgres SECURITY DEFINER functions from migration 003 + 004:
//   - atomic_grant_credits: idempotency INSERT + grant INSERT + balance UPDATE,
//     all in ONE Postgres transaction. If any step fails, all roll back.
//     Eliminates the silent-failure window where JS-layer idempotency could
//     commit but the grant could fail, leaving credits ungranted on retry.
//   - atomic_stripe_refund: idempotency INSERT + mark grant refunded + decrement
//     balance + (if partial-spend) log gap to credit_refunds_owed, all atomic.
//
// AUDIT: Both functions return jsonb with `success: boolean`. On success=false,
// the `reason` field carries one of:
//   - 'duplicate'           — event_id or payment_intent_id already processed
//   - 'fk_violation'        — user_id missing (handle_new_auth_user not fired)
//   - 'no_matching_grant'   — refund event for unknown payment_intent_id
//   - SQLERRM string        — any other Postgres error
// Caller short-circuits: 'duplicate' → 200 (Stripe stops retrying);
//                        'no_matching_grant' → 200 (idempotent — nothing to refund);
//                        others → 500 (Stripe retries, idempotency layer protects).

// Grants `credits` to `userId` atomically. Idempotency is enforced inside
// the SQL function (event_id INSERT happens first in the txn) — caller does
// NOT need a separate idempotency check.
async function atomicGrantCredits({ userId, paymentIntentId, credits, eventId }) {
  const client = getClient();
  if (!client) {
    console.error('[db] atomicGrantCredits: Supabase not configured');
    return { success: false, reason: 'db_not_configured' };
  }
  if (!userId || !paymentIntentId || !credits || !eventId) {
    console.error(
      `[db] atomicGrantCredits: missing args user=${userId} pi=${paymentIntentId} credits=${credits} event=${eventId}`,
    );
    return { success: false, reason: 'missing_args' };
  }

  const { data, error } = await client.rpc('atomic_grant_credits', {
    p_user_id: userId,
    p_payment_intent_id: paymentIntentId,
    p_credits: credits,
    p_event_id: eventId,
  });
  if (error) {
    console.error(
      `[db] atomicGrantCredits RPC failed user=${userId} event=${eventId}:`,
      error.message,
    );
    return { success: false, reason: 'rpc_error' };
  }
  // data is the jsonb response from the function
  return data || { success: false, reason: 'no_response' };
}

// Processes a Stripe refund event atomically. Idempotency, grant lookup,
// proportional revocation, balance decrement, and partial-spend signal capture
// all happen in one txn.
//
// AUDIT (migration 097): amountTotal + amountRefunded are REQUIRED. Stripe's
// amount_refunded is CUMULATIVE across every refund on the charge, so the
// function derives the increment rather than trusting a per-event delta. Passing
// them as undefined is a caller bug, not a partial refund — it is rejected here
// rather than silently proportioning against a null divisor.
async function atomicStripeRefund({
  paymentIntentId,
  eventId,
  amountTotal,
  amountRefunded,
}) {
  const client = getClient();
  if (!client) {
    console.error('[db] atomicStripeRefund: Supabase not configured');
    return { success: false, reason: 'db_not_configured' };
  }
  if (!paymentIntentId || !eventId) {
    console.error(
      `[db] atomicStripeRefund: missing args pi=${paymentIntentId} event=${eventId}`,
    );
    return { success: false, reason: 'missing_args' };
  }
  // Number.isFinite, NOT a falsy check: amount_refunded of 0 is a real, valid
  // value (a charge.refunded that has not yet refunded anything), and `!0` would
  // misreport it as a missing argument — turning a legitimate no-op into a
  // permanent failure. It also rejects the string amounts a future SDK change
  // could introduce, which would otherwise reach Postgres and be coerced.
  if (!Number.isFinite(amountTotal) || !Number.isFinite(amountRefunded)) {
    console.error(
      `[db] atomicStripeRefund: missing amounts pi=${paymentIntentId} event=${eventId} total=${amountTotal} refunded=${amountRefunded}`,
    );
    return { success: false, reason: 'missing_amounts' };
  }

  const { data, error } = await client.rpc('atomic_stripe_refund', {
    p_payment_intent_id: paymentIntentId,
    p_event_id: eventId,
    p_amount_total: amountTotal,
    p_amount_refunded: amountRefunded,
  });
  if (error) {
    console.error(
      `[db] atomicStripeRefund RPC failed pi=${paymentIntentId} event=${eventId}:`,
      error.message,
    );
    return { success: false, reason: 'rpc_error' };
  }
  return data || { success: false, reason: 'no_response' };
}

// Records a Stripe event_id in processed_stripe_events for events that don't
// hit atomic_grant_credits or atomic_stripe_refund (e.g. unknown event types).
// Without this, unhandled event types would keep being retried by Stripe.
// Returns true if newly recorded, false if already present.
async function recordStripeEventIfNew(eventId) {
  const client = getClient();
  if (!client) {
    console.error('[db] recordStripeEventIfNew: Supabase not configured');
    return false;
  }
  if (!eventId) {
    console.error('[db] recordStripeEventIfNew: missing event_id');
    return false;
  }
  // upsert with ignoreDuplicates: if row exists, returns empty array (no error).
  const { data, error } = await client
    .from('processed_stripe_events')
    .upsert({ event_id: eventId }, { onConflict: 'event_id', ignoreDuplicates: true })
    .select();
  if (error) {
    console.error(`[db] recordStripeEventIfNew failed event=${eventId}:`, error.message);
    return false;
  }
  // data is array of inserted rows. Empty = duplicate (ignored). 1 row = new.
  return Array.isArray(data) && data.length > 0;
}

// ============================================================
// Code redemption (Phase 2C — bypass + credit codes)
// ============================================================
//
// Wraps atomic_redeem_code() from migration 006. The Postgres function
// handles the race-safety (row-locked UPDATE on bypass_codes where
// redeemed_by IS NULL — only the first redemption succeeds).
//
// Caller passes the authenticated userId + the raw code string. Code is
// normalized to uppercase trimmed before lookup so users entering
// "reynolds-demo" / "Reynolds-Demo" / " REYNOLDS-DEMO " all hit the same
// row. NOTE: this means codes in the table should ALSO be stored uppercase
// for the lookup to match. Admin INSERT examples in migration 006 follow
// this convention.

async function atomicRedeemCode({ userId, code }) {
  const client = getClient();
  if (!client) {
    console.error('[db] atomicRedeemCode: Supabase not configured');
    return { success: false, reason: 'db_not_configured' };
  }
  if (!userId) {
    return { success: false, reason: 'missing_user_id' };
  }
  if (!code || typeof code !== 'string') {
    return { success: false, reason: 'missing_code' };
  }
  const cleanCode = code.trim().toUpperCase();
  if (cleanCode.length === 0 || cleanCode.length > 64) {
    return { success: false, reason: 'invalid_code' };
  }

  const { data, error } = await client.rpc('atomic_redeem_code', {
    p_user_id: userId,
    p_code: cleanCode,
  });
  if (error) {
    console.error(
      `[db] atomicRedeemCode RPC failed user=${userId} code=${cleanCode}:`,
      error.message,
    );
    return { success: false, reason: 'rpc_error' };
  }
  return data || { success: false, reason: 'no_response' };
}

// ============================================================
// User-scoped session reads (cross-device history)
// ============================================================
//
// listMySessions(userId) and getMySession(userId, sessionId) are the
// load-bearing user-scoped reads behind the /api/my-sessions endpoints.
// SECURITY BOUNDARY: both filter by user_id at the query level so a user
// can never read another user's sessions even if they know the session_id.
//
// Compare to listSessions() / getSession() (above) which are ADMIN-tier —
// no user filter, used by the admin viewer.

// ============================================================
// Agent 4 scoring — append-only score history (migration 009)
// ============================================================
//
// Why append-only: every scoring run inserts a new row. Re-scoring as Scott
// iterates the rubric (or as Agent 4 reasons differently on a re-run) preserves
// full history. Frontend renders the latest; admin can diff revisions to debug
// rubric drift. See scoring_tool_call_architecture_pseudocode.md decision C10.
//
// AUDIT: session_id is text (not uuid) — FK target is public.sessions(session_id)
// per migration 001 schema-choice note. Don't try to UUID-ify the param.

// Inserts a new score row for a session. Caller validates schema BEFORE this
// call — db helper trusts the shape. Throws on failure so the endpoint can
// degrade gracefully (return the score without persistence flag).
async function createScore({ sessionId, scoreData, rubricVersion, consent }) {
  const client = getClient();
  if (!client) throw new Error('createScore requires Supabase to be configured');
  if (!sessionId || !scoreData || !rubricVersion) {
    throw new Error('createScore: sessionId, scoreData, rubricVersion required');
  }
  const { data, error } = await client
    .from('scores')
    .insert({
      session_id: sessionId,
      score: scoreData,
      rubric_version: rubricVersion,
      consent: !!consent,
    })
    .select('id, created_at')
    .single();
  if (error) {
    console.error(`[db] createScore failed session=${sessionId}:`, error.message);
    throw new Error(`createScore failed: ${error.message}`);
  }
  return data;
}

// Returns the most recent score row for a session, or null if none / on error.
// Used by the frontend's score-display screen and admin viewer.
async function getLatestScoreForSession(sessionId) {
  const client = getClient();
  if (!client || !sessionId) return null;
  const { data, error } = await client
    .from('scores')
    .select('id, score, rubric_version, consent, created_at')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error(`[db] getLatestScoreForSession failed session=${sessionId}:`, error.message);
    return null;
  }
  return data;
}

// Returns full score history for a session (newest first), or null on error.
// Used by admin viewer for rubric-iteration debugging.
async function listScoresForSession(sessionId) {
  const client = getClient();
  if (!client || !sessionId) return null;
  const { data, error } = await client
    .from('scores')
    .select('id, score, rubric_version, consent, created_at')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false });
  if (error) {
    console.error(`[db] listScoresForSession failed session=${sessionId}:`, error.message);
    return null;
  }
  return data || [];
}

// ============================================================
// User-scoped session reads (cross-device history)
// ============================================================

// Returns array of session metadata for ONE user, ordered by last_activity desc.
// Includes a `preview` field built from the first user message of each session.
// Returns null on error, empty array on no sessions.
// ✅ COLD-READ VERIFIED 2026-05-29 (opt-in standaloneOnly filter; default preserves existing callers)
async function listMySessions(userId, { standaloneOnly = false } = {}) {
  const client = getClient();
  if (!client || !userId) return null;

  let q = client
    .from('sessions')
    .select('session_id, created_at, last_activity, message_count, phase, title, project_id, material_id')
    .eq('user_id', userId);
  // Recent-sessions on the dashboard now shows ONLY standalone sessions — ones
  // owned by a project (personal OR course-instantiated copy) live under their
  // project, not in the global recent list. Filter is opt-in so other callers
  // keep full visibility.
  if (standaloneOnly) q = q.is('project_id', null);
  // Fluency drill sessions live in `sessions` (so their transcript rows satisfy
  // the messages FK — todo #134) but they are consolidation reps, not learning
  // sessions, so they must never surface in the learner's history. Hidden DB-side
  // here so every consumer (dashboard recent list, project page) is covered at
  // once — same intent as excluding design_* sessions (todo #133), one seam.
  q = q.neq('phase', 'fluency_drill');
  const { data: sessions, error: sessError } = await q
    .order('last_activity', { ascending: false, nullsFirst: false });

  if (sessError) {
    console.error(`[db] listMySessions failed user=${userId}:`, sessError.message);
    return null;
  }
  if (!sessions || sessions.length === 0) return [];

  // ── THE NAME A PROBE SHOWS UP UNDER (2026-08-21) ────────────────────────
  // Every probe in the learner's list read "Begin." — Taylor's dashboard was a
  // column of them. `title` is null on a probe session, so consumers fell through
  // to `preview`, and preview is the FIRST USER MESSAGE. A probe's first user
  // message is the hidden opener the client pushes to satisfy the Anthropic
  // "conversation must end with user" rule: the literal string "Begin.".
  //
  // The name a learner would recognise is the MATERIAL — "DFS with Memoization",
  // the lecture their instructor published. sessions.material_id already points at
  // it, so one extra query resolves every title at once (no N+1).
  //
  // FAIL-SOFT: a failed lookup leaves title null and consumers behave exactly as
  // before. A missing name must never cost someone their session list.
  const materialIds = [...new Set(sessions.map((x) => x.material_id).filter(Boolean))];
  const materialTitleById = {};
  if (materialIds.length) {
    const { data: mats, error: matError } = await client
      .from('probe_materials')
      .select('material_id, title')
      .in('material_id', materialIds);
    if (!matError && mats) {
      for (const m of mats) {
        if (m && m.material_id && m.title) materialTitleById[m.material_id] = m.title;
      }
    } else if (matError) {
      console.warn(`[db] listMySessions material-title fetch failed user=${userId}:`, matError.message);
    }
  }

  // Get first user message per session in ONE query (avoids N+1). Group by
  // session_id and take the earliest user message as the preview.
  const sessionIds = sessions.map((x) => x.session_id);
  const { data: messages, error: msgError } = await client
    .from('messages')
    .select('session_id, content, timestamp, id')
    .in('session_id', sessionIds)
    .eq('role', 'user')
    .order('timestamp', { ascending: true })
    .order('id', { ascending: true });

  // Continue without previews if message fetch fails (degraded mode, not fatal).
  const firstBySession = {};
  if (!msgError && messages) {
    for (const msg of messages) {
      if (!firstBySession[msg.session_id]) {
        firstBySession[msg.session_id] = msg.content;
      }
    }
  } else if (msgError) {
    console.warn(`[db] listMySessions message-preview fetch failed user=${userId}:`, msgError.message);
  }

  return sessions.map((s) => {
    const first = firstBySession[s.session_id];
    const preview = first
      ? first.substring(0, 80) + (first.length > 80 ? '...' : '')
      : 'No messages yet';
    return {
      sessionId: s.session_id,
      createdAt: s.created_at,
      lastActivity: s.last_activity,
      messageCount: s.message_count,
      phase: s.phase,
      // The session's own title wins (a learner renamed it); otherwise the
      // material's, which is what a probe is actually called.
      title: s.title || materialTitleById[s.material_id] || null,
      preview,
    };
  });
}

// Returns { meta, messages } for one session ONLY IF user_id matches.
// CRITICAL: the .eq('user_id', userId) filter is the security boundary.
// Returns null if session not found OR belongs to a different user — same
// response either way to avoid leaking existence of foreign sessions.
async function getMySession(userId, sessionId) {
  const client = getClient();
  if (!client || !userId || !sessionId) return null;

  const { data: metaData, error: metaError } = await client
    .from('sessions')
    .select('*')
    .eq('session_id', sessionId)
    .eq('user_id', userId)        // LOAD-BEARING: ownership check
    .maybeSingle();

  if (metaError) {
    console.error(
      `[db] getMySession meta failed user=${userId} session=${sessionId}:`,
      metaError.message,
    );
    return null;
  }
  if (!metaData) return null;     // Session missing OR not owned by user — both → null

  const { data: msgData, error: msgError } = await client
    .from('messages')
    .select('*')
    .eq('session_id', sessionId)
    .order('timestamp', { ascending: true })
    .order('id', { ascending: true });

  if (msgError) {
    console.error(
      `[db] getMySession messages failed user=${userId} session=${sessionId}:`,
      msgError.message,
    );
    return null;
  }

  return {
    meta: _sessionRowToMeta(metaData),
    messages: (msgData || []).map(_messageRowToJson),
  };
}

// The reporter's own address, read from auth rather than taken from the request
// body — a client-supplied email on a public endpoint is somebody else's inbox.
// Returns null on any failure; a report without a reply-to is still a report.
async function getUserEmail(userId) {
  const client = getClient();
  if (!client || !userId) return null;
  try {
    const { data } = await client.auth.admin.getUserById(userId);
    return (data && data.user && data.user.email) || null;
  } catch (err) {
    console.error(`[db] getUserEmail failed user=${userId}:`, err.message);
    return null;
  }
}

// ============================================================
// User reports — the "report a bug or idea" box in the account menu
// ============================================================
//
// Migration 107. One row per submission. See that file for why the row exists
// separately from the alert email and why user_id is not a foreign key.
//
// AUDIT: returns false rather than throwing when Supabase is unconfigured, so a
// local run without a DB still gets the email path and the user still gets a
// "thanks". The caller logs; the user is never shown a DB error for feedback.
async function addUserReport({ kind, message, page, userId, email, userAgent, sessionId }) {
  const client = getClient();
  if (!client) {
    console.error('[db] addUserReport: Supabase not configured');
    return false;
  }
  const { error } = await client.from('user_reports').insert({
    kind: kind === 'idea' ? 'idea' : 'bug',
    message,
    page: page || null,
    user_id: userId || null,
    email: email || null,
    user_agent: userAgent || null,
    // Migration 117. Only sent when there IS a session, so the account-menu box keeps
    // working on a database that has not applied 117 yet.
    ...(sessionId ? { session_id: sessionId } : {}),
  });
  if (error) {
    console.error(`[db] addUserReport insert failed user=${userId || 'anon'}:`, error.message);
    return false;
  }
  return true;
}

// ============================================================
// Interest signups (Phase 2C beta posture — pre-LLC)
// ============================================================
//
// Captures email addresses from users who hit the paywall but can't actually
// pay yet (test mode + LLC pending). See migrations/005_interest_signups.sql.
//
// AUDIT: Email is whatever the user typed in the paywall form. May differ
// from auth.users.email (different personal/work address). user_id is set
// when the submitter is signed in; null for anonymous submissions.
//
// Two modes per Option D (2026-05-21):
//   1. Email submit (declined=false) — record row + grant N credits to user
//      (typically 25) → user continues to Summit
//   2. Decline (declined=true)        — record row + no grant → user cannot continue
//
// Both modes write a single atomic transaction via atomic_record_interest()
// (migration 007). The grant only fires for signed-in + email-submit cases.
async function addInterestSignup({
  email,
  userId,
  source,
  notes,
  declined = false,
  creditsToGrant = 0,
}) {
  const client = getClient();
  if (!client) {
    console.error('[db] addInterestSignup: Supabase not configured');
    return { success: false, reason: 'db_not_configured' };
  }

  // Email validation only for non-decline submissions
  let cleanEmail = null;
  if (!declined) {
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return { success: false, reason: 'invalid_email' };
    }
    cleanEmail = email.trim().toLowerCase();
    if (cleanEmail.length > 254) {
      return { success: false, reason: 'email_too_long' };
    }
  }

  const { data, error } = await client.rpc('atomic_record_interest', {
    p_email: cleanEmail,
    p_user_id: userId || null,
    p_source: source || 'paywall_v1',
    p_notes: notes || null,
    p_declined: !!declined,
    p_credits_to_grant: creditsToGrant || 0,
  });
  if (error) {
    console.error(
      `[db] addInterestSignup RPC failed declined=${declined} user=${userId || 'anon'}:`,
      error.message,
    );
    return { success: false, reason: 'rpc_error' };
  }
  return data || { success: false, reason: 'no_response' };
}

// ============================================================
// Health check
// ============================================================

// Returns { status: 'ok' | 'down' | 'disabled', message? }.
// Used by /api/health to verify Supabase reachability from the running server.
async function healthCheck() {
  const client = getClient();
  if (!client) {
    return { status: 'disabled', message: 'SUPABASE_URL not set' };
  }
  // Cheap query: HEAD count with limit 0 — no data transfer, just connectivity test.
  const { error } = await client
    .from('sessions')
    .select('session_id', { count: 'exact', head: true });
  if (error) {
    return { status: 'down', message: error.message };
  }
  return { status: 'ok' };
}

// ============================================================
// Projects feature (migrations 012 + 013, 2026-05-27)
// ============================================================
// Cross-session learning projects: project CRUD, source files (parsed
// text), master gameplan persistence, and learner memories (project-
// scoped + learner-global).
//
// Pattern: helpers that ENUMERATE within a user's scope take user_id as
// a load-bearing filter (listProjects, listProjectMemories). Helpers
// that operate on a specific project_id trust the calling endpoint to
// have ownership-checked via the requireProjectOwnership middleware
// (Pattern B). getProject / updateProject / deleteProject include their
// own user_id load-bearing filter for defense-in-depth.

// ----- projects -----

async function createProject({ userId, name, scopeDescription }) {
  const client = getClient();
  if (!client) throw new Error('createProject requires Supabase to be configured');
  if (!userId || !name) {
    throw new Error('createProject: userId and name required');
  }
  const { data, error } = await client
    .from('projects')
    .insert({
      user_id: userId,
      name,
      scope_description: scopeDescription || null,
    })
    .select('id, created_at')
    .single();
  if (error) {
    console.error(`[db] createProject failed user=${userId}:`, error.message);
    throw new Error(`createProject failed: ${error.message}`);
  }
  return { projectId: data.id, createdAt: data.created_at };
}

// Link a project to its probe material + record the opt-in choice (migration 040).
// Owner-scoped (defense-in-depth; the POST /api/projects/:id/probe route is already
// ownership-gated). Used to attach a freshly-minted material at probe setup
// (plan §2.1) and to CLEAR the link (probeMaterialId: null) when a creator
// abandons a failed decompose (spec failure 8). Only the passed fields are
// written, so callers can update opt-in and link independently.
async function setProjectProbe(projectId, userId, { probeOptIn, probeMaterialId }) {
  const client = getClient();
  if (!client) throw new Error('setProjectProbe requires Supabase to be configured');
  if (!projectId || !userId) throw new Error('setProjectProbe: projectId and userId required');
  const fields = {};
  if (probeOptIn !== undefined) fields.probe_opt_in = probeOptIn;
  if (probeMaterialId !== undefined) fields.probe_material_id = probeMaterialId;
  const { error } = await client
    .from('projects')
    .update(fields)
    .eq('id', projectId)
    .eq('user_id', userId);
  if (error) throw new Error(`setProjectProbe failed: ${error.message}`);
}

// Returns array of project summaries for ONE user, ordered by created_at
// desc. Each item includes sessionCount + lastActivity (from sessions).
// Returns null on error, empty array on no projects.
// ✅ COLD-READ VERIFIED 2026-05-29 (personal-box isolation filter)
async function listProjects(userId) {
  const client = getClient();
  if (!client || !userId) return null;

  // LOAD-BEARING FILTER (migration 016): the personal "Your projects" box
  // shows ONLY personal projects — NOT course templates (is_template=true,
  // prof-owned) and NOT student copies (course_id set). `course_id IS NULL`
  // already excludes both (templates + copies always carry a course_id); the
  // is_template guard is defense-in-depth for a template that somehow lands
  // with a null course_id. Without this, course rows leak into the personal
  // dashboard.
  const { data: projects, error } = await client
    .from('projects')
    .select('id, name, scope_description, master_gameplan, created_at')
    .eq('user_id', userId)
    .is('course_id', null)
    .eq('is_template', false)
    .order('created_at', { ascending: false });

  if (error) {
    console.error(`[db] listProjects failed user=${userId}:`, error.message);
    return null;
  }
  if (!projects || projects.length === 0) return [];

  // Aggregate session counts + last_activity per project in ONE query.
  // AUDIT: Avoids N+1. If projects table gets large (>500 per user),
  // consider a materialized view or denormalized counts.
  const projectIds = projects.map((p) => p.id);
  const { data: sessions, error: sessError } = await client
    .from('sessions')
    .select('project_id, last_activity')
    .in('project_id', projectIds)
    .order('last_activity', { ascending: false, nullsFirst: false });

  const statsByProject = {};
  if (!sessError && sessions) {
    for (const s of sessions) {
      if (!statsByProject[s.project_id]) {
        statsByProject[s.project_id] = { count: 0, lastActivity: null };
      }
      statsByProject[s.project_id].count++;
      if (!statsByProject[s.project_id].lastActivity && s.last_activity) {
        statsByProject[s.project_id].lastActivity = s.last_activity;
      }
    }
  }

  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    scopeDescription: p.scope_description,
    createdAt: p.created_at,
    hasMasterGameplan: p.master_gameplan !== null,
    sessionCount: statsByProject[p.id]?.count || 0,
    lastActivity: statsByProject[p.id]?.lastActivity || null,
  }));
}

// Routing-only slice of a project: the four columns the first-session-probe
// fork in /api/chat needs, and nothing else. Exists so that fork does NOT call
// getProject(), which additionally pulls `parsed_text` for EVERY uploaded source
// file (db.js#getProject below) — a multi-megabyte payload the routing decision
// never looks at. Same .eq('user_id') ownership boundary as getProject; same
// null-on-error / null-on-not-found contract, so callers degrade identically.
// AUDIT: if a new column ever joins the routing decision, add it HERE too — a
// fork that reads a column this select omits silently routes on `undefined`.
async function getProjectProbeRouting(userId, projectId) {
  const client = getClient();
  if (!client || !userId || !projectId) return null;

  const { data, error } = await client
    .from('projects')
    .select('stage, probe_opt_in, probe_material_id, course_id')
    .eq('id', projectId)
    .eq('user_id', userId)        // LOAD-BEARING: ownership check
    .maybeSingle();

  if (error) {
    console.error(`[db] getProjectProbeRouting failed user=${userId} project=${projectId}:`, error.message);
    return null;
  }
  if (!data) return null;

  return {
    stage: data.stage,
    probeOptIn: !!data.probe_opt_in,
    probeMaterialId: data.probe_material_id,
    courseId: data.course_id,
  };
}

// Returns { id, name, ..., sourceFiles[], sessions[] } for one project ONLY
// IF user_id matches. CRITICAL: the .eq('user_id', userId) filter is the
// security boundary. Returns null if project not found OR belongs to a
// different user — same response either way to avoid leaking existence.
async function getProject(userId, projectId) {
  const client = getClient();
  if (!client || !userId || !projectId) return null;

  // DEPLOY-ORDER SAFETY (migration 101, 2026-09-04). decompose_diag is listed LAST and
  // read through a retry, because PostgREST rejects the WHOLE select with 42703 when a
  // column is absent — and this function returns null on any error, which the callers
  // read as "no such project". On an instance whose database has not run 101 (a rolling
  // deploy, a rollback, a branch database) an unguarded select here would 404 EVERY
  // PROJECT FOR EVERY LEARNER. A diagnostics column must never be able to do that, so
  // the read degrades to "no diagnostics" exactly the way the write does.
  const PROJECT_COLUMNS_BASE = 'id, name, scope_description, master_gameplan, is_template, course_id, stage, probe_opt_in, probe_material_id, created_at, decompose_status, decompose_reason, decompose_attempts, decompose_updated_at, decompose_budget_source_hash';
  const readProject = (columns) => client
    .from('projects')
    // decompose_* (migration 075, #263): the gate reads these on the SAME row read the
    // ownership middleware already does, so gating a session start costs no extra query.
    .select(columns)
    .eq('id', projectId)
    .eq('user_id', userId)        // LOAD-BEARING: ownership check
    .maybeSingle();

  // learner_interest (migration 118, L42) rides the same guard: try it first, and on a
  // missing column fall back to the pre-118 select, then to the pre-101 one.
  let { data: project, error: projError } = await readProject(`${PROJECT_COLUMNS_BASE}, decompose_diag, learner_interest`);
  if (projError && projError.code === '42703') {
    console.error(
      `[db] getProject: learner_interest column absent (migration 118 not applied?) — `
      + `reading without it project=${projectId}`,
    );
    ({ data: project, error: projError } = await readProject(`${PROJECT_COLUMNS_BASE}, decompose_diag`));
  }
  if (projError && projError.code === '42703') {
    console.error(
      `[db] getProject: decompose_diag column absent (migration 101 not applied?) — `
      + `reading without diagnostics project=${projectId}`,
    );
    ({ data: project, error: projError } = await readProject(PROJECT_COLUMNS_BASE));
  }

  if (projError) {
    console.error(`[db] getProject failed user=${userId} project=${projectId}:`, projError.message);
    return null;
  }
  if (!project) return null;

  const { data: files, error: filesError } = await client
    .from('project_source_files')
    .select('id, filename, mime_type, parsed_text, created_at')
    .eq('project_id', projectId)
    .order('created_at', { ascending: true });

  if (filesError) {
    console.error(`[db] getProject source files failed project=${projectId}:`, filesError.message);
  }

  const { data: sessions, error: sessError } = await client
    .from('sessions')
    .select('session_id, created_at, last_activity, message_count, phase, bypass_project_curriculum')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });

  if (sessError) {
    console.error(`[db] getProject sessions failed project=${projectId}:`, sessError.message);
  }

  return {
    id: project.id,
    name: project.name,
    scopeDescription: project.scope_description,
    masterGameplan: project.master_gameplan,
    isTemplate: !!project.is_template,
    courseId: project.course_id,
    // migration 118 / L42 — the course student's answer to the session-1 interest
    // question. null = never asked, '' = declined. undefined on a pre-118 database,
    // normalized to null. STUDENT-ONLY: never add this to an instructor payload.
    learnerInterest: project.learner_interest ?? null,
    stage: project.stage,        // 'first_session' | 'normal' (migration 031) — drives the first-session probe fork
    probeOptIn: !!project.probe_opt_in,          // migration 040 — creator opted this project into a probe
    probeMaterialId: project.probe_material_id,  // migration 040 — the project's own probe material (null = none)
    createdAt: project.created_at,
    // migration 075 / #263 — the raw status row, NOT the derived state. Bucketing
    // (retryable / actionable / internal) happens in lib/decompose-runner.js so there
    // is exactly one place that decides what a reason means.
    decomposeStatus: project.decompose_status,
    decomposeReason: project.decompose_reason,
    decomposeAttempts: project.decompose_attempts || 0,
    decomposeUpdatedAt: project.decompose_updated_at,
    // migration 101 — the run's diagnostics. deriveDecomposeState reads ONE field out
    // of this (`hb`) to decide how long a silent 'running' row gets before it is called
    // dead, so it must be carried on EVERY row handed to that function or the short
    // window is silently unreachable and the change is inert in production.
    decomposeDiag: project.decompose_diag || null,
    // migration 079 / #273 — sha256 of the source the attempt budget was last reset for.
    // Read ONLY by scheduleProjectDecompose, to tell new material from the same file
    // uploaded twice. Never surfaced to the client.
    decomposeBudgetSourceHash: project.decompose_budget_source_hash || null,
    sourceFiles: (files || []).map((f) => ({
      id: f.id,
      filename: f.filename,
      mimeType: f.mime_type,
      parsedTextLength: f.parsed_text ? f.parsed_text.length : 0,
      createdAt: f.created_at,
    })),
    sessions: (sessions || []).map((s) => ({
      sessionId: s.session_id,
      createdAt: s.created_at,
      lastActivity: s.last_activity,
      messageCount: s.message_count,
      phase: s.phase,
      // Marks an "additional" (standalone-in-project) session — off-curriculum
      // but shares project memory. Drives the two-column split on project.html.
      bypassProjectCurriculum: !!s.bypass_project_curriculum,
    })),
  };
}

async function updateProject({ userId, projectId, fields }) {
  const client = getClient();
  if (!client) throw new Error('updateProject requires Supabase to be configured');
  if (!userId || !projectId || !fields) {
    throw new Error('updateProject: userId, projectId, fields required');
  }
  // AUDIT: Whitelist mutable fields. NEVER let updateProject touch
  // master_gameplan, user_id, or created_at. master_gameplan is owned by
  // Agent 2 (write path through setProjectMasterGameplan only).
  const allowed = {};
  if (typeof fields.name === 'string') allowed.name = fields.name;
  if ('scopeDescription' in fields) allowed.scope_description = fields.scopeDescription;

  if (Object.keys(allowed).length === 0) {
    return { updated: false, reason: 'no_mutable_fields' };
  }

  const { data, error } = await client
    .from('projects')
    .update(allowed)
    .eq('id', projectId)
    .eq('user_id', userId)        // LOAD-BEARING: ownership check
    .select('id')
    .maybeSingle();

  if (error) {
    console.error(`[db] updateProject failed user=${userId} project=${projectId}:`, error.message);
    throw new Error(`updateProject failed: ${error.message}`);
  }
  return { updated: !!data };
}

async function deleteProject({ userId, projectId }) {
  const client = getClient();
  if (!client) throw new Error('deleteProject requires Supabase to be configured');
  if (!userId || !projectId) {
    throw new Error('deleteProject: userId and projectId required');
  }
  // Cascades: project_source_files CASCADE delete; learner_memories
  // CASCADE delete; sessions.project_id SET NULL (preserves scoring
  // history). All defined in migration 012/013 FK actions.
  const { data, error } = await client
    .from('projects')
    .delete()
    .eq('id', projectId)
    .eq('user_id', userId)        // LOAD-BEARING: ownership check
    .select('id')
    .maybeSingle();

  if (error) {
    console.error(`[db] deleteProject failed user=${userId} project=${projectId}:`, error.message);
    throw new Error(`deleteProject failed: ${error.message}`);
  }
  return { deleted: !!data };
}

// ----- project source files -----

async function createProjectSourceFile({ projectId, filename, mimeType, parsedText }) {
  const client = getClient();
  if (!client) throw new Error('createProjectSourceFile requires Supabase to be configured');
  if (!projectId || !filename || !mimeType || !parsedText) {
    throw new Error('createProjectSourceFile: projectId, filename, mimeType, parsedText required');
  }
  const { data, error } = await client
    .from('project_source_files')
    .insert({
      project_id: projectId,
      filename,
      mime_type: mimeType,
      parsed_text: parsedText,
    })
    .select('id, created_at')
    .single();
  if (error) {
    console.error(`[db] createProjectSourceFile failed project=${projectId}:`, error.message);
    throw new Error(`createProjectSourceFile failed: ${error.message}`);
  }
  return {
    sourceFileId: data.id,
    createdAt: data.created_at,
    parsedTextLength: parsedText.length,
  };
}

async function listProjectSourceFiles(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('project_source_files')
    .select('id, filename, mime_type, parsed_text, created_at')
    .eq('project_id', projectId)
    .order('created_at', { ascending: true });
  if (error) {
    console.error(`[db] listProjectSourceFiles failed project=${projectId}:`, error.message);
    return null;
  }
  return (data || []).map((f) => ({
    id: f.id,
    filename: f.filename,
    mimeType: f.mime_type,
    parsedTextLength: f.parsed_text ? f.parsed_text.length : 0,
    createdAt: f.created_at,
  }));
}

async function deleteProjectSourceFile({ projectId, fileId }) {
  const client = getClient();
  if (!client) throw new Error('deleteProjectSourceFile requires Supabase to be configured');
  if (!projectId || !fileId) {
    throw new Error('deleteProjectSourceFile: projectId and fileId required');
  }
  const { data, error } = await client
    .from('project_source_files')
    .delete()
    .eq('id', fileId)
    .eq('project_id', projectId)  // scope to this project — file must belong here
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] deleteProjectSourceFile failed file=${fileId}:`, error.message);
    throw new Error(`deleteProjectSourceFile failed: ${error.message}`);
  }
  return { deleted: !!data };
}

// Returns the concatenated parsed_text of all source files for a project,
// separated by filename boundaries Agent 2 can read. Used by A2 on session
// 1 of a project to build the master gameplan. Empty string if no sources.
async function getProjectSourceText(projectId) {
  const client = getClient();
  if (!client || !projectId) return '';
  const { data, error } = await client
    .from('project_source_files')
    .select('filename, parsed_text')
    .eq('project_id', projectId)
    .order('created_at', { ascending: true });
  if (error) {
    console.error(`[db] getProjectSourceText failed project=${projectId}:`, error.message);
    return '';
  }
  if (!data || data.length === 0) return '';
  return data.map((f) => `=== ${f.filename} ===\n${f.parsed_text}`).join('\n\n');
}

// ----- master gameplan -----

async function getProjectMasterGameplan(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('master_gameplan')
    .eq('id', projectId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getProjectMasterGameplan failed project=${projectId}:`, error.message);
    return null;
  }
  return data ? data.master_gameplan : null;
}

// ----- learner interest (migration 118, L42) -----
// A course student's answer to the session-1 interest question, kept on THEIR copy so
// the project tutor can use it in session 2+. null = never asked, '' = declined.
// STUDENT-ONLY: no instructor endpoint reads this.

// Reads the stored interest. Fail-soft: any error (incl. a pre-118 database) → null,
// which the tutor context treats as "nothing to say".
async function getProjectLearnerInterest({ userId, projectId } = {}) {
  const client = getClient();
  if (!client || !userId || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('learner_interest')
    .eq('id', projectId)
    .eq('user_id', userId)        // ownership: only the copy's own student
    .maybeSingle();
  if (error) {
    console.error(`[db] getProjectLearnerInterest failed project=${projectId}:`, error.message);
    return null;
  }
  return data ? (data.learner_interest ?? null) : null;
}

// Stores the answer. FIRST ANSWER WINS: the update only matches a row whose
// learner_interest is still null, so a replayed or second answer changes nothing.
// Returns true when a row was written. Throws nothing the caller must handle beyond
// a rejected promise — the caller treats any failure as fail-soft.
async function saveProjectLearnerInterest({ userId, projectId, interest } = {}) {
  const client = getClient();
  if (!client || !userId || !projectId || typeof interest !== 'string') return false;
  const { data, error } = await client
    .from('projects')
    .update({ learner_interest: interest })
    .eq('id', projectId)
    .eq('user_id', userId)        // ownership: a student can only write their own copy
    .is('learner_interest', null)
    .select('id');
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}

// Item 3b — the student's per-principle interest hooks ([{ principleIndex, unitId, hook }]),
// kept on THEIR copy (projects.interest_hooks, migration 119). Own column on purpose: NOT
// inside master_gameplan, which the architect's Mode 2 rewrite replaces wholesale.
// STUDENT-ONLY; a new copy never inherits them (getOrCreateStudentCopy lists its fields).

// Fail-soft read: any error (incl. a pre-119 database) → null → interest-only block.
async function getProjectInterestHooks({ userId, projectId } = {}) {
  const client = getClient();
  if (!client || !userId || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('interest_hooks')
    .eq('id', projectId)
    .eq('user_id', userId)        // ownership: only the copy's own student
    .maybeSingle();
  if (error) {
    console.error(`[db] getProjectInterestHooks failed project=${projectId}:`, error.message);
    return null;
  }
  return data && Array.isArray(data.interest_hooks) ? data.interest_hooks : null;
}

// FIRST WRITE WINS: matches only a row whose interest_hooks is still null. → true when written.
async function saveProjectInterestHooks({ userId, projectId, hooks } = {}) {
  const client = getClient();
  if (!client || !userId || !projectId || !Array.isArray(hooks) || !hooks.length) return false;
  const { data, error } = await client
    .from('projects')
    .update({ interest_hooks: hooks })
    .eq('id', projectId)
    .eq('user_id', userId)
    .is('interest_hooks', null)
    .select('id');
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}

// ----- decomposed source (todo #158) -----
// The Master-Architect's teaching prose (decomposed_source_material), split OUT of
// the propose_curriculum tool call so a large source can't truncate the proposal.
// Written in the architect's own decompose turn; reassembled into master_gameplan at
// approve. Return contract (changed 2026-07-27, #187 re-decompose cost-loop fix):
//   - null      → the prose is GENUINELY ABSENT (no row / column null) OR no DB is
//                 configured (static, not a transient error).
//   - THROWS    → a genuine query ERROR (read-replica lag / partial outage).
// Callers MUST distinguish the two: the decompose gate must NOT re-decompose on a read
// error (that was the forced-32k cost loop), and approve/PUT must return a retryable
// 503 on a read error instead of a misleading 'curriculum_invalid' 409. All three call
// sites already wrap this in try/catch. (Previously it collapsed error→null, so an
// error was indistinguishable from absence.)
async function getProjectDecomposedSource(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('master_decomposed_source')
    .eq('id', projectId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getProjectDecomposedSource read error project=${projectId}:`, error.message);
    // THROW (was: return null). A read error must be distinguishable from genuine
    // absence — collapsing them is exactly what let a read blip trigger re-decompose.
    throw new Error(`getProjectDecomposedSource read failed: ${error.message}`);
  }
  return data ? data.master_decomposed_source : null;
}

// Write path — throws on failure so the architect's decompose turn doesn't silently
// store nothing and then look "decomposed" on the next turn. text is the model's prose.
async function setProjectDecomposedSource(projectId, text) {
  const client = getClient();
  if (!client) throw new Error('setProjectDecomposedSource requires Supabase to be configured');
  if (!projectId || typeof text !== 'string' || !text) {
    throw new Error('setProjectDecomposedSource: projectId and non-empty text required');
  }
  const { data, error } = await client
    .from('projects')
    .update({ master_decomposed_source: text })
    .eq('id', projectId)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] setProjectDecomposedSource failed project=${projectId}:`, error.message);
    throw new Error(`setProjectDecomposedSource failed: ${error.message}`);
  }
  // Zero rows matched (bad/deleted projectId) is ALSO a failure — without this the
  // decompose turn would store nothing, return "ok", and the next turn would read
  // null and silently re-decompose forever. Throw so the turn surfaces it.
  if (!data) {
    throw new Error(`setProjectDecomposedSource: project ${projectId} not found (0 rows updated)`);
  }
  return { updated: true };
}

// getProjectDecomposition — the Decomposer's structured decomposition (#195 item 5).
// SAME return contract as getProjectDecomposedSource (#187): null = genuinely absent
// (or no DB); THROWS on a genuine query error, so approve can distinguish a transient
// blip (retryable 503) from a decompose-never-ran absence (promotion 409). jsonb → object.
async function getProjectDecomposition(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('master_decomposition')
    .eq('id', projectId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getProjectDecomposition read error project=${projectId}:`, error.message);
    throw new Error(`getProjectDecomposition read failed: ${error.message}`);
  }
  return data ? data.master_decomposition : null;
}

// getProjectDecompositionLinks — the Decomposer's build-layer links (#258, migration
// 070). SAME return contract as getProjectDecomposition: null = genuinely absent (no
// DB, source-less project, or a project carved before the #258 cutover); THROWS on a
// genuine query error so approve can tell a transient blip from a real absence.
// AUDIT: absence is NOT a promotion failure — `links` is optional on the base master
//        schema precisely so legacy masters still approve. The required-ness lives on
//        the Decomposer's payload (validateDecomposePayload), one layer upstream.
async function getProjectDecompositionLinks(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('master_decomposition_links')
    .eq('id', projectId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getProjectDecompositionLinks read error project=${projectId}:`, error.message);
    throw new Error(`getProjectDecompositionLinks read failed: ${error.message}`);
  }
  return data ? data.master_decomposition_links : null;
}

// clearProjectDecomposeOutput — drop a stale carve (#256). Fired when a project's SOURCE
// changes: the decomposition is derived from the source, so a carve made before a new file
// landed describes material the project no longer has (and, worse, omits the material it
// just gained). Nulls all three artifacts together — the same all-or-nothing discipline
// setProjectDecomposeOutput writes them with, so the gate can never see a half-cleared state
// that reads as "decomposed".
// AUDIT: the CALLER owns the "is it safe to clear?" judgment (decompose-runner refuses once
//        a master_gameplan exists — clearing under an approved course would strand it). This
//        function is deliberately dumb; it is not the place for that policy.
async function clearProjectDecomposeOutput(projectId) {
  const client = getClient();
  if (!client || !projectId) return { cleared: false };
  const { error } = await client
    .from('projects')
    .update({
      master_decomposed_source: null,
      master_decomposition: null,
      master_decomposition_links: null,
    })
    .eq('id', projectId);
  if (error) {
    console.error(`[db] clearProjectDecomposeOutput failed project=${projectId}:`, error.message);
    throw new Error(`clearProjectDecomposeOutput failed: ${error.message}`);
  }
  return { cleared: true };
}

// setProjectDecomposeOutput — the decompose turn's ATOMIC write (#195 item 5). Writes
// the prose AND the structured decomposition in ONE UPDATE, so the decompose gate's
// prose-presence check is a valid proxy for "decomposed" (both land or neither does — no
// partial-write window where prose is stored but decomposition is missing, which would
// let the gate skip decompose while approve reads a null decomposition). Throws on
// error / 0-rows, same discipline as setProjectDecomposedSource.
// #258: `links` joins the SAME atomic write — the build layer is part of one carve,
// so it must never land in a separate UPDATE that could half-fail. An OMITTED links
// argument writes nothing to the column (legacy callers + the flag-off path stay
// byte-identical); an EMPTY array is a real authored value and is written as [].
async function setProjectDecomposeOutput(projectId, { prose, decomposition, links }) {
  const client = getClient();
  if (!client) throw new Error('setProjectDecomposeOutput requires Supabase to be configured');
  if (!projectId || typeof prose !== 'string' || !prose || !Array.isArray(decomposition) || decomposition.length === 0) {
    throw new Error('setProjectDecomposeOutput: projectId, non-empty prose, and non-empty decomposition[] required');
  }
  const { data, error } = await client
    .from('projects')
    .update({
      master_decomposed_source: prose,
      master_decomposition: decomposition,
      ...(Array.isArray(links) ? { master_decomposition_links: links } : {}),
    })
    .eq('id', projectId)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] setProjectDecomposeOutput failed project=${projectId}:`, error.message);
    throw new Error(`setProjectDecomposeOutput failed: ${error.message}`);
  }
  if (!data) {
    throw new Error(`setProjectDecomposeOutput: project ${projectId} not found (0 rows updated)`);
  }
  return { updated: true };
}

// ----- decompose STATUS (migration 075, shared-todo #263) -----
//
// The gate's memory. Separate from the decompose OUTPUT writes above on purpose: the
// output is the artifact, this is the record of the attempt, and a failed attempt has
// a status but no output. Before #263 a failure wrote nothing at all, which is what
// made "still working" and "dead" indistinguishable.

// setProjectDecomposeStatus — record one terminal (or starting) state transition.
//
// NEVER THROWS. This is called from lib/decompose-runner.js, which runs detached from
// any request and is contractually not allowed to throw into its caller. A status
// write that fails must degrade to the pre-#263 behavior (no record) rather than take
// down the carve that may still be succeeding. Returns { updated: bool }.
//
// AUDIT: because it swallows, a persistently broken status write is INVISIBLE except
// in logs — and with the #263 gate live that presents to the learner as a project
// that never leaves "still working". The stale-'running' sweep in the read path is
// what keeps that from being permanent: an un-updated row ages into retryable.
// `resetAttempts` (#273 residue, 2026-08-17) is the ONE call shape that may omit `status`:
// a source upload zeroes the lifetime spend counter without asserting anything about the
// state of the carve. It deliberately touches NEITHER decompose_updated_at NOR the
// status/reason pair — see the field block below for why that matters.
// `onlyIfStatus` (#274, 2026-08-20) makes the write CONDITIONAL: the update matches
// only while the row still holds that status. Added for the stale-'running' reaper,
// where the race is real and one-directional — the reaper decides "this run is dead"
// from a row it read some milliseconds ago, and a long carve can legitimately finish
// in that window. Unguarded, the flip would stamp `failed` over a `ready` project and
// throw away a completed carve. Guarded, the update simply matches nothing.
//
// AUDIT: `{ updated: false }` from an onlyIfStatus write is AMBIGUOUS by construction —
// it means either "the guard did not match" or "the write failed". Callers must treat
// it as advisory only, never as a fact about the row. The reaper does: it is
// fire-and-forget and reads nothing back.
async function setProjectDecomposeStatus(
  projectId,
  {
    status, reason = null, incrementAttempt = false, resetAttempts = false,
    budgetSourceHash = null, onlyIfStatus = null, diag = undefined, refundAttempt = false,
  },
) {
  const client = getClient();
  // DIAGNOSTICS NEVER TRAVEL ALONE. `diag` must ride a status write, and a diag-only
  // call is refused rather than supported — because `decompose_updated_at` is only
  // stamped when `status` is set, so a diag-only "cheap heartbeat" would raise `hb` on
  // a row whose liveness clock never moves. deriveDecomposeState reads hb >= 1 as
  // "this row is expected to move every 30s" and would then reap a perfectly healthy
  // carve at two minutes, every time. Refusing the shape closes that trap at the seam
  // rather than in a comment nobody reads.
  if (!client || !projectId || (!status && !resetAttempts)) return { updated: false };
  try {
    // A status-less reset writes the counter and NOTHING else. Bumping
    // decompose_updated_at here would be a real bug: that column is what
    // deriveDecomposeState measures staleness against, so refreshing it on an upload
    // would make an abandoned 'running' row look alive again and push process-loss
    // detection out another 15 minutes on every file the learner adds.
    const fields = status
      ? {
        decompose_status: status,
        decompose_reason: reason,
        decompose_updated_at: new Date().toISOString(),
      }
      : {};
    // Migration 101 diagnostics. Rides the SAME update as whatever else this call
    // is doing, so a phase and the status it was recorded under can never disagree
    // — and so a heartbeat costs one statement rather than two. `undefined` means
    // "leave it alone"; an explicit null clears it.
    if (diag !== undefined) fields.decompose_diag = diag;
    // New source material earns a fresh budget (Taylor ruled 2026-08-17). Set rather
    // than decremented, and checked before the increment below so the two can never
    // both fire on one call. The hash is written in the SAME update as the zero, so the
    // counter and the material it was reset for can never disagree — a zero with no hash
    // recorded would let the very next upload of the same file reset it again.
    if (resetAttempts) {
      fields.decompose_attempts = 0;
      if (budgetSourceHash) fields.decompose_budget_source_hash = budgetSourceHash;
    }
    // The attempt counter is what caps the server auto-retry at two, so it increments
    // on the RUN START ('running'), not on the outcome — a run that dies without ever
    // reporting an outcome must still have cost itself an attempt, or process loss
    // would give a project infinite free auto-retries.
    if (incrementAttempt && !resetAttempts) {
      const { data: cur } = await client
        .from('projects')
        .select('decompose_attempts')
        .eq('id', projectId)
        .maybeSingle();
      // AUDIT: read-modify-write, not atomic. Two instances starting a run for the
      // same project could both read N and write N+1, undercounting by one. Bounded
      // and acceptable: _inFlight already makes the same-process case impossible, the
      // cross-instance case costs at most one extra auto-retry, and the alternative
      // (an RPC for an increment) is more moving parts than the risk warrants.
      fields.decompose_attempts = ((cur && cur.decompose_attempts) || 0) + 1;
    }
    // Ruling #122 / #33: a run that failed because the learner's SCHOOL's AI was down
    // gives back the attempt its 'running' write charged, so an outage can never walk
    // a project to its lifetime ceiling. Same non-atomic read-modify-write as above;
    // never below zero.
    if (refundAttempt && !incrementAttempt && !resetAttempts) {
      const { data: cur } = await client
        .from('projects')
        .select('decompose_attempts')
        .eq('id', projectId)
        .maybeSingle();
      fields.decompose_attempts = Math.max(0, ((cur && cur.decompose_attempts) || 0) - 1);
    }
    // The conditional guard. Chained as a second .eq so the check and the write are ONE
    // statement — reading the status first and then updating would reopen exactly the
    // race this exists to close.
    const run = async (f) => {
      let q = client.from('projects').update(f).eq('id', projectId);
      if (onlyIfStatus) q = q.eq('decompose_status', onlyIfStatus);
      return q;
    };
    let { error } = await run(fields);
    // DEPLOY-ORDER SAFETY (migration 101). If this code reaches an instance whose
    // database has not run 101 yet — a rolling deploy, a rollback, a branch database —
    // PostgREST rejects the WHOLE update with 42703 (undefined_column). That would not
    // degrade the diagnostics; it would take down the STATUS MACHINE, because this
    // function swallows its errors by contract. Every carve would then read 'running'
    // forever and every learner would sit behind a spinner, caused by a column that only
    // ever existed to help us read the row afterwards.
    //
    // So the diagnostics are dropped and the real write is retried. Loud in the log,
    // invisible to the learner, and self-healing the moment the migration lands.
    // AUDIT: only ever retried WITHOUT the diag field, so this cannot loop.
    if (error && error.code === '42703' && fields.decompose_diag !== undefined) {
      console.error(
        `[db] setProjectDecomposeStatus: decompose_diag column absent (migration 101 not `
        + `applied?) — writing status without diagnostics project=${projectId}`,
      );
      const { decompose_diag: _dropped, ...withoutDiag } = fields;
      if (Object.keys(withoutDiag).length === 0) return { updated: false };
      ({ error } = await run(withoutDiag));
    }
    if (error) {
      console.error(`[db] setProjectDecomposeStatus failed project=${projectId}:`, error.message);
      return { updated: false };
    }
    return { updated: true };
  } catch (e) {
    console.error(`[db] setProjectDecomposeStatus threw project=${projectId}:`, e && e.message);
    return { updated: false };
  }
}

// getProjectDecomposeStatus — read the raw status row.
//
// THROWS on a real query error, matching the other decompose reads (#187): the gate
// must be able to tell "no status" from "couldn't read", because those get opposite
// treatment — the first may need a kick, the second must never be reported to the
// learner as a failure of their material.
async function getProjectDecomposeStatus(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  // Same deploy-order guard as getProject, and it matters MORE here: this function
  // THROWS on a read error by contract (#187), so an unguarded select against a
  // database without migration 101 would turn every decompose-gate read into a thrown
  // error rather than a degraded one.
  const BASE = 'decompose_status, decompose_reason, decompose_attempts, decompose_updated_at';
  const read = (columns) => client
    .from('projects')
    .select(columns)
    .eq('id', projectId)
    .maybeSingle();
  let { data, error } = await read(`${BASE}, decompose_diag`);
  if (error && error.code === '42703') {
    console.error(
      `[db] getProjectDecomposeStatus: decompose_diag column absent (migration 101 not `
      + `applied?) — reading without diagnostics project=${projectId}`,
    );
    ({ data, error } = await read(BASE));
  }
  if (error) {
    console.error(`[db] getProjectDecomposeStatus read error project=${projectId}:`, error.message);
    throw new Error(`getProjectDecomposeStatus read failed: ${error.message}`);
  }
  if (!data) return null;
  return {
    status: data.decompose_status,
    reason: data.decompose_reason,
    attempts: data.decompose_attempts || 0,
    updatedAt: data.decompose_updated_at,
    // Migration 101. deriveDecomposeState reads exactly ONE field out of this
    // (`hb`) and ignores the rest; everything else here is for a human reading
    // the row after a failure.
    diag: data.decompose_diag || null,
  };
}

// ----- probe carve CACHE (migration 103) -----
//
// Reuse of a probe carve we already paid for. A carve is ~$1 and ~255 seconds on Opus 5,
// and re-uploading the same material buys nothing. These three helpers are the whole
// storage surface; the decision of WHEN to consult them lives in server.js's
// runDecomposeJob, which is the only caller.
//
// ⚠ THIS IS THE PROBE PATH ONLY. The PROJECT carve (lib/decompose-runner.js) is
// deliberately not cached — it varies with the project's scope description and the
// learner's gap map, neither of which is in this key. See migration 103.
//
// ⚠ ALL THREE ARE FAIL-SOFT AND NEVER THROW. Different discipline from the decompose
// reads above (#187), and deliberately so. Those reads gate a learner's session, so
// "couldn't read" must be distinguishable from "absent". The cache gates nothing: a
// read that fails, a table that does not exist yet, a database that is not configured
// — all of them mean MISS, and a miss is just today's behavior. The failure direction
// is "pay for the carve again", never "serve the wrong carve" and never "fail the
// carve". This is also what lets the migration deploy in either order.

// getProbeCarveCacheEntry — have WE (this user) carved this exact material before?
//
// ⚠ BOTH halves of the key are passed to the query, always. user_id is part of the
// identity, not a filter layered on afterwards, because the expensive bug here is
// serving one professor the carve of another professor's upload — silently, with
// nothing downstream able to tell, and with the second professor's students then
// probed on it. A missing userId returns null rather than broadening the search.
async function getProbeCarveCacheEntry(userId, sourceHash) {
  const client = getClient();
  if (!client || !userId || !sourceHash) return null;
  try {
    const { data, error } = await client
      .from('probe_carve_cache')
      .select('id, payload, carved_by, hit_count')
      .eq('user_id', userId)
      .eq('source_hash', sourceHash)
      .maybeSingle();
    if (error) {
      // 42P01 = table absent (migration 103 not applied). Logged at the same level as
      // any other read failure because both mean the same thing here: no reuse today.
      console.error(`[db] getProbeCarveCacheEntry read failed user=${userId}:`, error.message);
      return null;
    }
    if (!data) return null;
    // A row that cannot satisfy setProbePayload's contract is treated as ABSENT rather
    // than served. Serving it would turn a cache hit into a failed persist, i.e. a dead
    // material caused by the optimization. The payload must be a non-array object — the
    // validated carve shape — and nothing else.
    if (!data.payload || typeof data.payload !== 'object' || Array.isArray(data.payload)) return null;
    return {
      id: data.id,
      payload: data.payload,
      carvedBy: data.carved_by || null,
      hitCount: data.hit_count || 0,
    };
  } catch (e) {
    console.error(`[db] getProbeCarveCacheEntry threw user=${userId}:`, e && e.message);
    return null;
  }
}

// putProbeCarveCacheEntry — remember a carve we just paid for.
//
// Upsert on (user_id, source_hash): a second successful carve of the same material (two
// uploads racing, or a row written before a schema change) REPLACES the stored carve
// rather than erroring. Returns { stored: bool } and never throws — a cache write that
// fails must not turn a successful, already-persisted carve into a failure.
async function putProbeCarveCacheEntry(userId, sourceHash, { payload, carvedBy } = {}) {
  const client = getClient();
  if (!client || !userId || !sourceHash) return { stored: false };
  // Never store a carve that could not be served back. Same guard as the read, applied
  // at the other end, so a malformed row cannot enter the table in the first place.
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { stored: false };
  try {
    const { error } = await client
      .from('probe_carve_cache')
      .upsert({
        user_id: userId,
        source_hash: sourceHash,
        payload,
        carved_by: carvedBy || null,
        // An upsert REPLACES the row, so the reuse counters must be restated or they
        // would silently keep a previous row's totals against a different carve.
        hit_count: 0,
        last_hit_at: null,
      }, { onConflict: 'user_id,source_hash' });
    if (error) {
      console.error(`[db] putProbeCarveCacheEntry failed user=${userId}:`, error.message);
      return { stored: false };
    }
    return { stored: true };
  } catch (e) {
    console.error(`[db] putProbeCarveCacheEntry threw user=${userId}:`, e && e.message);
    return { stored: false };
  }
}

// recordProbeCarveCacheHit — make the reuse VISIBLE.
//
// A reused carve writes no token_usage row, because no model call happens. Without
// this, cost analysis sees a carve that cost nothing and concludes carves got cheaper.
// Fire-and-forget: the hit has already been served by the time this runs, and a failed
// counter update must not undo it.
//
// AUDIT: read-then-write, not an atomic increment — supabase-js has no raw-expression
// update, and the alternative is an RPC for a metering counter. Two uploads reusing the
// same row in the same instant can therefore lose one increment. hit_count is a
// cost-analysis signal, not an accounting number; a rare undercount is acceptable and
// an RPC for it is not worth the surface.
async function recordProbeCarveCacheHit(entryId, previousHitCount = 0) {
  const client = getClient();
  if (!client || !entryId) return { recorded: false };
  try {
    const { error } = await client
      .from('probe_carve_cache')
      .update({ hit_count: (previousHitCount || 0) + 1, last_hit_at: new Date().toISOString() })
      .eq('id', entryId);
    if (error) {
      console.error(`[db] recordProbeCarveCacheHit failed entry=${entryId}:`, error.message);
      return { recorded: false };
    }
    return { recorded: true };
  } catch (e) {
    console.error(`[db] recordProbeCarveCacheHit threw entry=${entryId}:`, e && e.message);
    return { recorded: false };
  }
}

// recordProbeCarveOutcome (migration 106) — what happened on one probe carve.
//
// Append-only and FAIL-SOFT BY CONTRACT. It is called from runDecomposeJob, whose whole
// job is to not throw into its caller, and it runs on a path where the professor is
// already waiting. A missing table, a missing GRANT or a bad row costs one record and
// nothing else — never the upload.
//
// WHY THIS EXISTS: a declined probe carve used to leave one console.warn. It did not
// retry, it silently fell back to the legacy decomposer, and nothing recorded either
// fact — so the failure rate on the pilot path was unanswerable. See the migration.
async function recordProbeCarveOutcome(materialId, row = {}) {
  const client = getClient();
  if (!client || !materialId) return { recorded: false };
  try {
    const { error } = await client.from('probe_carve_outcomes').insert([{
      material_id: materialId,
      owner_user_id: row.ownerUserId || null,
      attempts: Number.isInteger(row.attempts) ? row.attempts : 1,
      reason: row.reason || null,
      used_legacy: !!row.usedLegacy,
      failed: !!row.failed,
      served_from_cache: !!row.servedFromCache,
      declines: Array.isArray(row.declines) ? row.declines : [],
      source_chars: Number.isInteger(row.sourceChars) ? row.sourceChars : null,
    }]);
    if (error) {
      console.error(`[db] recordProbeCarveOutcome failed material=${materialId}:`, error.message);
      return { recorded: false };
    }
    return { recorded: true };
  } catch (e) {
    console.error(`[db] recordProbeCarveOutcome threw material=${materialId}:`, e && e.message);
    return { recorded: false };
  }
}

// ----- map-reduce decompose progress (migration 062) -----
//
// Staging for a multi-chunk decompose run. See migration 062 for the full WHY.
// The invariant these three helpers exist to protect: partial work lives ONLY in
// master_decompose_progress, never in master_decomposed_source /
// master_decomposition, so "decompose is done" stays a valid read of those two.

// getDecomposeProgress — read the in-flight accumulation.
// SAME contract as the other decompose reads (#187): null = genuinely absent (or
// no DB); THROWS on a real query error. The gate must distinguish "no run in
// flight" from "couldn't tell" — treating a read error as absence would restart
// a multi-chunk run from chunk 0 and repay every forced model call.
async function getDecomposeProgress(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('master_decompose_progress')
    .eq('id', projectId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getDecomposeProgress read error project=${projectId}:`, error.message);
    throw new Error(`getDecomposeProgress read failed: ${error.message}`);
  }
  return data ? data.master_decompose_progress : null;
}

// setDecomposeChunk — record ONE chunk's output, idempotently.
//
// AUDIT: read-modify-write, so it is NOT safe against two genuinely concurrent
// writers for the same project — last write wins on the whole jsonb. That is
// acceptable here and bounded: keying by chunkIndex means a re-run of the SAME
// chunk overwrites itself (the retry case Taylor asked about), and two DIFFERENT
// chunks can't be in flight at once because the flow is sequential — the client
// only auto-fires the next chunk after this write returns. The residual risk is
// two browser tabs racing on one project, which loses one chunk's write; the
// gate then simply re-runs that chunk on the next turn. Cost: one repaid model
// call, never a corrupt decomposition. Promote to a single-statement jsonb_set
// UPDATE if prod ever shows real concurrent design sessions on one project.
// #258: `links` is staged per chunk alongside units + prose. A chunk's links can
// legitimately point at units minted in a DIFFERENT chunk, so they are only
// validated (and only become real) at reconcile, on the merged set — the same
// carry-forward discipline depends_on already gets. Omitted links stage as [] so a
// legacy/flag-off caller changes nothing.
async function setDecomposeChunk(projectId, { chunkIndex, units, prose, plan, links }) {
  const client = getClient();
  if (!client) throw new Error('setDecomposeChunk requires Supabase to be configured');
  if (!projectId || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
    throw new Error('setDecomposeChunk: projectId and a non-negative integer chunkIndex required');
  }
  if (!Array.isArray(units) || typeof prose !== 'string') {
    throw new Error('setDecomposeChunk: units[] and a prose string required');
  }
  const existing = await getDecomposeProgress(projectId);   // throws on read error
  // The plan is written on the FIRST chunk and never recomputed — a re-upload
  // mid-run would otherwise shift boundaries under already-collected units.
  const nextPlan = (existing && Array.isArray(existing.plan) && existing.plan.length)
    ? existing.plan
    : (Array.isArray(plan) ? plan : null);
  if (!nextPlan) {
    throw new Error('setDecomposeChunk: no stored plan and none supplied');
  }
  const progress = {
    plan: nextPlan,
    chunks: {
      ...((existing && existing.chunks) || {}),
      [String(chunkIndex)]: { units, prose, links: Array.isArray(links) ? links : [] },   // keyed ⇒ retry overwrites
    },
  };
  const { data, error } = await client
    .from('projects')
    .update({ master_decompose_progress: progress })
    .eq('id', projectId)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] setDecomposeChunk failed project=${projectId} chunk=${chunkIndex}:`, error.message);
    throw new Error(`setDecomposeChunk failed: ${error.message}`);
  }
  if (!data) {
    throw new Error(`setDecomposeChunk: project ${projectId} not found (0 rows updated)`);
  }
  return { updated: true, doneChunks: Object.keys(progress.chunks).length, totalChunks: nextPlan.length };
}

// clearDecomposeProgress — drop the staging row.
// Called at reconcile success (the real columns now hold the finished artifacts)
// and on source re-upload (so the next run re-plans against the new source).
// AUDIT: fail-soft on purpose. A failure to clear leaves stale staging behind,
// which the gate ignores once the real columns are populated — it must never
// turn a SUCCESSFUL reconcile into an error the learner sees.
async function clearDecomposeProgress(projectId) {
  const client = getClient();
  if (!client || !projectId) return { cleared: false };
  const { error } = await client
    .from('projects')
    .update({ master_decompose_progress: null })
    .eq('id', projectId);
  if (error) {
    console.error(`[db] clearDecomposeProgress failed project=${projectId}:`, error.message);
    return { cleared: false };
  }
  return { cleared: true };
}

// ----- next episode (#305, migration 086) -----
// The authored world SCRIPT for the project's NEXT session: written by the
// Master-Architect's post-session Mode 2, read by project-mode Agent 3 at open.
//
// ASYMMETRIC FAIL POSTURE, on purpose — the read and the write are not equally
// safe to lose:
//   READ  fail-soft (null on error/absent). A missing episode is a legitimate
//         state (session 1 before Mode 1 authors, or Mode 2 still running), and
//         the caller decides what to do about it. Throwing here would turn a
//         transient blip into a failed session open.
//   WRITE reports failure to its caller instead of swallowing it. Unlike a
//         world_state miss — which just means the next session opens from the
//         last-known world — a lost episode means the NEXT session has no
//         authored world at all. The Mode 2 retry needs to know it did not land.
//         It still never THROWS (its caller is a fire-and-forget chain), it just
//         never claims success it did not get.
async function getProjectNextEpisode(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('next_episode')
    .eq('id', projectId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getProjectNextEpisode failed project=${projectId}:`, error.message);
    return null;
  }
  return data ? data.next_episode : null;
}

async function setProjectNextEpisode(projectId, episode) {
  const client = getClient();
  // AUDIT: an array or empty object is rejected the same way an empty world_state
  // is — writing one would replace a good episode with nothing, and Agent 3 would
  // open a session against it without complaint.
  const usable = episode && typeof episode === 'object' && !Array.isArray(episode)
    && Object.keys(episode).length > 0;
  if (!client || !projectId || !usable) return { updated: false };
  try {
    const { data, error } = await client
      .from('projects')
      .update({ next_episode: episode })
      .eq('id', projectId)
      .select('id')
      .maybeSingle();
    if (error) {
      console.error(`[db] setProjectNextEpisode failed project=${projectId}:`, error.message);
      return { updated: false };
    }
    return { updated: !!data };
  } catch (err) {
    console.error(`[db] setProjectNextEpisode threw project=${projectId}:`, err && err.message);
    return { updated: false };
  }
}

// ----- world state (todo #121 W3; widened to jsonb by #305 / migration 086) -----
// The project world's CURRENT state — a free-form note written at session close
// and delivered to A2's next synthesis so the episode continues instead of
// restarting. AGNOSTIC: never interpreted here. Read fail-soft (null on
// error/absent) so a transient miss just opens the world fresh.
async function getProjectWorldState(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('world_state')
    .eq('id', projectId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getProjectWorldState failed project=${projectId}:`, error.message);
    return null;
  }
  return data ? data.world_state : null;
}

// Write path — FAIL-SOFT (W3 spec F2): a missed save must NEVER block the close or
// the score. Unlike setProjectDecomposedSource (which throws — a missed decompose
// write causes an infinite re-decompose loop), a missed world_state write just means
// the next session opens from the last-known world, which is fine. So it logs +
// returns { updated:false } on ANY failure (disabled client, bad/empty input, DB
// error, 0-rows, thrown) and never throws.
// WIDENED 2026-08-20 (#305, migration 086). The column became jsonb when Agent 5
// took over as the project's sole outbound writer and the note grew into a
// per-archetype structure. Both shapes are accepted on purpose:
//   - a non-empty STRING — the original W3 note (Agent 3's end_loop). Still valid,
//     still written by every pre-cutover close, and stored as a JSON string.
//   - a non-empty OBJECT — A5's structured world_state.
// Everything else (null, '', {}, [], numbers) is still rejected silently, because
// the failure those represent is "the writer had nothing to say", and overwriting
// a good world with an empty one is worse than skipping the write.
// AUDIT: arrays are rejected deliberately — jsonb would accept one, but neither
// contract produces an array, so an array here means a caller bug, not a world.
function isWritableWorldState(v) {
  if (typeof v === 'string') return v.length > 0;
  if (v && typeof v === 'object' && !Array.isArray(v)) return Object.keys(v).length > 0;
  return false;
}

async function setProjectWorldState(projectId, worldState) {
  const client = getClient();
  if (!client || !projectId || !isWritableWorldState(worldState)) {
    return { updated: false };
  }
  try {
    const { data, error } = await client
      .from('projects')
      .update({ world_state: worldState })
      .eq('id', projectId)
      .select('id')
      .maybeSingle();
    if (error) {
      console.error(`[db] setProjectWorldState failed project=${projectId}:`, error.message);
      return { updated: false };
    }
    return { updated: !!data };
  } catch (err) {
    console.error(`[db] setProjectWorldState threw project=${projectId}:`, err && err.message);
    return { updated: false };
  }
}

async function setProjectMasterGameplan({ projectId, gameplan }) {
  const client = getClient();
  if (!client) throw new Error('setProjectMasterGameplan requires Supabase to be configured');
  if (!projectId || !gameplan) {
    throw new Error('setProjectMasterGameplan: projectId and gameplan required');
  }
  const { data, error } = await client
    .from('projects')
    .update({ master_gameplan: gameplan })
    .eq('id', projectId)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] setProjectMasterGameplan failed project=${projectId}:`, error.message);
    throw new Error(`setProjectMasterGameplan failed: ${error.message}`);
  }
  return { updated: !!data };
}

// Flip a project's lifecycle stage (migration 031). 'first_session' → 'normal'
// once the first-session probe ends (Mechanism B). Fire-and-forget; mirrors
// updateSessionPhase — no row-count check needed (single server-side owner write,
// the CHECK constraint rejects an illegal value loudly).
async function setProjectStage(projectId, stage) {
  const client = getClient();
  if (!client) throw new Error('setProjectStage requires Supabase to be configured');
  if (!projectId || !stage) throw new Error('setProjectStage: projectId and stage required');
  const { error } = await client
    .from('projects')
    .update({ stage })
    .eq('id', projectId);
  if (error) {
    console.error(`[db] setProjectStage failed project=${projectId} stage=${stage}:`, error.message);
    throw new Error(`setProjectStage failed: ${error.message}`);
  }
}

// ----- project session stats (Day 3 helpers) -----

// Returns the number of CLOSED TEACHING sessions that advanced this project's
// curriculum arc (AC6a). Used for session numbering (session_index), the
// past-last-rung completion gate, and selectAgent1Prompt's first-vs-returning
// choice. Returns 0 on error/no client.
//
// AC6a (todo #133): count only rung-advancing teaching sessions. TWO exclusions:
//   1. The Design Curriculum session taught no rung — it closes to the distinct
//      phase 'design_closed' (see approve endpoint), so the phase='closed' filter
//      already skips it. No filter needed here for that one.
//   2. Standalone-in-project (off-curriculum) sessions ALSO close to 'closed' with
//      a project_id set (migration 014); they teach a one-off topic, not a rung,
//      so exclude them via bypass_project_curriculum. The column is NOT NULL
//      DEFAULT false, so a plain `.eq(..., false)` is exact — no NULL hazard, and
//      every normal teaching session (false) is still counted.
// before (optional, ISO time): count only sessions created before it — the Session Review uses it to place
// a session in the plan as it stood when that session ran (item 7). Absent → today's behavior, unchanged.
async function countClosedSessions({ projectId, before }) {
  const client = getClient();
  if (!client || !projectId) return 0;
  let query = client
    .from('sessions')
    .select('session_id', { count: 'exact', head: true })
    .eq('project_id', projectId)
    .eq('phase', 'closed')
    .eq('bypass_project_curriculum', false);
  if (before) query = query.lt('created_at', before);
  const { count, error } = await query;
  if (error) {
    console.error(`[db] countClosedSessions failed project=${projectId}:`, error.message);
    return 0;
  }
  return count || 0;
}

// The newest project lesson that was opened and never closed, or null (Scott #308 q2,
// 2026-08-24: "session must close before the arc advances"). Only teaching phases
// count: 'loop' (under way) and 'awaiting_close_response' (closing problem posed).
// An 'intake' row is a start that never opened (e.g. it waited on its world script
// and the student left) — that is not a lesson the student did, and the same row is
// what a retry reopens. Off-plan sessions (bypass_project_curriculum) never count:
// they teach no rung, same exclusion as countClosedSessions above.
// AUDIT: on a read error returns null (fails OPEN). The arc cannot advance on a guess
// anyway — the session index is closed sessions + 1 — so letting the start through
// costs at most a repeat of the same lesson, while failing closed would lock the
// student out of their project on a database blip.
async function findUnfinishedProjectSession({ projectId }) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('sessions')
    .select('session_id')
    .eq('project_id', projectId)
    .in('phase', ['loop', 'awaiting_close_response'])
    .eq('bypass_project_curriculum', false)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error(`[db] findUnfinishedProjectSession failed project=${projectId}:`, error.message);
    return null;
  }
  return data ? data.session_id : null;
}

// Returns the gaps array from the most recent scored session in this
// project, or empty array if none. Used by A2 on session 2+ to bias the
// next session's principle_hierarchy toward what's still open.
// The project's most recent PROBE lecture score, or null.
//
// WHY (2026-08-03): the probe is a real measurement of where the learner started —
// it is the whole point of running one — but it is stored on the probe SESSION
// (sessions.probe_lecture_score), not in `scores`. getMostRecentScore only reads
// `scores`, so on the first teaching session A4 was told "no prior score" and
// ESTIMATED a starting point from intake prose instead. Live: project d18c272c —
// the probe measured 14, A4 estimated 10 and said so in its own reasoning, and the
// learner saw "62 ↑52 starting from 10" with no sign the baseline was a guess.
//
// Newest-first so a re-taken probe supersedes an older one. Fail-soft (null on
// error) like the other score reads: a missing baseline degrades to today's
// estimate, it must never block a score the learner already earned.
async function getMostRecentProbeScore(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('sessions')
    .select('probe_lecture_score, created_at')
    .eq('project_id', projectId)
    .not('probe_lecture_score', 'is', null)
    .order('created_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error(`[db] getMostRecentProbeScore failed project=${projectId}:`, error.message);
    return null;
  }
  return data && typeof data.probe_lecture_score === 'number' ? data.probe_lecture_score : null;
}

async function getMostRecentScoreGaps(projectId) {
  const client = getClient();
  if (!client || !projectId) return [];
  // Find the most recent session in this project that has a score.
  // Join through sessions → scores. PostgREST doesn't do classic SQL joins,
  // so do it in two queries: most recent session_id, then most recent score
  // for that session.
  const { data: sessions, error: sessError } = await client
    .from('sessions')
    .select('session_id')
    .eq('project_id', projectId)
    .order('last_activity', { ascending: false, nullsFirst: false })
    .limit(20);
  if (sessError || !sessions || sessions.length === 0) {
    if (sessError) {
      console.error(`[db] getMostRecentScoreGaps sessions failed project=${projectId}:`, sessError.message);
    }
    return [];
  }
  const sessionIds = sessions.map((s) => s.session_id);
  const { data: scoreRow, error: scoreError } = await client
    .from('scores')
    .select('score')
    .in('session_id', sessionIds)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (scoreError) {
    console.error(`[db] getMostRecentScoreGaps score failed project=${projectId}:`, scoreError.message);
    return [];
  }
  if (!scoreRow || !scoreRow.score) return [];
  // A4's score jsonb has shape { score, starting_point, reasoning, gaps }.
  // SCORING_TOOL_SCHEMA defines gaps as a single string. Gameplan schema's
  // gaps_from_previous expects an array of strings, so we wrap.
  // Defensive: if a future A4 version returns an array, pass through; if
  // it returns null/missing, return empty array.
  const gaps = scoreRow.score.gaps;
  if (Array.isArray(gaps)) return gaps;
  if (typeof gaps === 'string' && gaps.trim().length > 0) return [gaps];
  return [];
}

// Returns the learner's most recent stored SCORE (the numeric 0–100) for a
// project, EXCLUDING the given session — i.e. the PRIOR session's score, the
// anchor A4 places the new score against ("the stored prior score", agent4.md
// L15/L102, #195 item 3). Mirrors getMostRecentScoreGaps' sessions→scores
// two-query join (PostgREST does no classic joins). Returns null when there is
// no prior score (first session in the project, nothing scored yet, or a
// non-numeric row) so A4 degrades to its "estimated — thin evidence" path
// rather than anchoring to a fabricated number (the 62/72 attractor this fixes).
async function getMostRecentScore({ projectId, excludeSessionId = null }) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data: sessions, error: sessError } = await client
    .from('sessions')
    .select('session_id')
    .eq('project_id', projectId)
    .order('last_activity', { ascending: false, nullsFirst: false })
    .limit(20);
  // AUDIT: 20-session window mirrors getMostRecentScoreGaps. A project with >20
  // sessions where the only prior score is older than the 20 most-recently-active
  // could miss it → A4 falls back to "thin evidence" (safe degrade, not a wrong
  // anchor). Revisit if long project series become common.
  if (sessError || !sessions || sessions.length === 0) {
    if (sessError) {
      console.error(`[db] getMostRecentScore sessions failed project=${projectId}:`, sessError.message);
    }
    return null;
  }
  // Exclude the current session so "prior" always means an EARLIER session — and
  // so a re-score of the same session can't read its own previously-written row.
  const sessionIds = sessions
    .map((s) => s.session_id)
    .filter((id) => id && id !== excludeSessionId);
  if (sessionIds.length === 0) return null;
  const { data: scoreRow, error: scoreError } = await client
    .from('scores')
    .select('score')
    .in('session_id', sessionIds)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (scoreError) {
    console.error(`[db] getMostRecentScore score failed project=${projectId}:`, scoreError.message);
    return null;
  }
  // scores.score jsonb = { score, starting_point, reasoning, gaps }; the prior
  // score is the numeric `.score`. Guard non-numeric/missing → null (no anchor).
  const n = scoreRow && scoreRow.score && scoreRow.score.score;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

// ----- learner memories -----

// Returns the N most recent memories for a user. `scope` selects:
//   'global'  → only project_id IS NULL rows (cross-project learner facts)
//   'project' → only rows for the given projectId (requires projectId)
//   'all'     → BOTH this project's rows AND globals (default — A2 reads this
//               on project session start). Without projectId, falls back to
//               globals-only.
// Append-only history; helpers do NOT dedupe or update in place.
async function listProjectMemories({ userId, projectId = null, limit = 20, scope = 'all' }) {
  const client = getClient();
  if (!client || !userId) return null;

  let query = client
    .from('learner_memories')
    .select('id, project_id, session_id, memory_text, consent, created_at')
    .eq('user_id', userId)        // LOAD-BEARING: ownership filter
    .order('created_at', { ascending: false })
    .limit(limit);

  if (scope === 'global') {
    query = query.is('project_id', null);
  } else if (scope === 'project') {
    if (!projectId) {
      console.warn('[db] listProjectMemories scope=project called without projectId');
      return [];
    }
    query = query.eq('project_id', projectId);
  } else if (scope === 'all' && projectId) {
    // BOTH this project's memories AND learner-globals
    query = query.or(`project_id.eq.${projectId},project_id.is.null`);
  } else {
    // scope=all without projectId → globals only
    query = query.is('project_id', null);
  }

  const { data, error } = await query;
  if (error) {
    console.error(
      `[db] listProjectMemories failed user=${userId} project=${projectId} scope=${scope}:`,
      error.message,
    );
    return null;
  }
  return (data || []).map((m) => ({
    id: m.id,
    projectId: m.project_id,
    sessionId: m.session_id,
    memoryText: m.memory_text,
    consent: m.consent,
    createdAt: m.created_at,
  }));
}

// Returns the N most recent PROJECT-scoped memories for a user across ALL
// their projects (optionally excluding one project), most-recent first.
// Powers cross-project learner-style carry (bug #91): A4 writes a "how this
// learner learns" note into each project's memory, but it lives project-scoped
// and is never promoted to global — so a NEW project's A1/A2 re-derives the
// style cold. This surfaces the learner's recent style notes from OTHER
// projects into the new project's intake + gameplan.
// Ownership: the user_id filter is LOAD-BEARING (no cross-user leak).
// `project_id IS NOT NULL` skips globals (those carry only landscape/analogical
// and are read separately by listProjectMemories scope='global').
async function listCrossProjectStyleMemories({ userId, excludeProjectId = null, limit = 2 }) {
  const client = getClient();
  if (!client || !userId) return null;

  let query = client
    .from('learner_memories')
    .select('id, project_id, session_id, memory_text, created_at')
    .eq('user_id', userId)                 // LOAD-BEARING: ownership filter
    .not('project_id', 'is', null)         // project-scoped only — skip globals
    .order('created_at', { ascending: false })
    .limit(limit);

  // Exclude the current project so we don't duplicate its own memories, which
  // already flow via buildA1/A2ProjectContextBlock (scope='project').
  if (excludeProjectId) query = query.neq('project_id', excludeProjectId);

  const { data, error } = await query;
  if (error) {
    console.error(
      `[db] listCrossProjectStyleMemories failed user=${userId} exclude=${excludeProjectId}:`,
      error.message,
    );
    return null;
  }
  return (data || [])
    .filter((m) => m.memory_text && m.memory_text.trim())
    .map((m) => ({
      id: m.id,
      projectId: m.project_id,
      sessionId: m.session_id,
      memoryText: m.memory_text,
      createdAt: m.created_at,
    }));
}

// ----- durable learner-style nodes (migration 051, bug #91 / #163) -----

// Returns the user's ACTIVE durable style nodes (soft-deleted excluded),
// oldest-first (append order). This is the promoted, user-global "how this
// learner learns" table that replaces the interim per-session-note carry once
// A4 (#178) starts emitting style ops. Ownership: the user_id filter is
// LOAD-BEARING (no cross-user leak).
async function listActiveStyleNodes({ userId }) {
  const client = getClient();
  if (!client || !userId) return null;

  const { data, error } = await client
    .from('learner_style_nodes')
    .select('node_key, style_text, created_at')
    .eq('user_id', userId)          // LOAD-BEARING: ownership filter
    .eq('is_active', true)          // soft-deleted nodes are never retrieved
    .order('created_at', { ascending: true });

  if (error) {
    console.error(`[db] listActiveStyleNodes failed user=${userId}:`, error.message);
    return null;
  }
  return (data || [])
    .filter((n) => n.style_text && n.style_text.trim())
    .map((n) => ({ nodeKey: n.node_key, styleText: n.style_text }));
}

// Applies A4's learner_style ops to the user's durable style table.
// - add / update  → UPSERT on (user_id, node_key)  [mirrors fluency_nodes]
// - delete        → soft-delete: is_active=false    [no hard removal]
// Non-fatal per op: a bad op is logged and skipped so one malformed op can't
// sink the whole batch (or the score write that calls this). node_key is
// A4-assigned; who mints it was the #178 contract question — we lock A4-assigned
// here. STYLE_TEXT_CAP mirrors the schema's advisory maxLength.
const STYLE_TEXT_CAP = 500;
async function applyStyleNodeOps({ userId, sessionId, consent, ops }) {
  const client = getClient();
  if (!client || !userId || !Array.isArray(ops) || ops.length === 0) return;

  for (const op of ops) {
    if (!op || !op.node_key || !op.node_key.trim()) continue;   // guard malformed
    const nodeKey = op.node_key.trim();
    try {
      if (op.op === 'delete') {
        const { error } = await client
          .from('learner_style_nodes')
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .eq('user_id', userId)          // LOAD-BEARING: ownership
          .eq('node_key', nodeKey);
        if (error) throw error;
      } else if (op.op === 'add' || op.op === 'update') {
        const styleText = (op.style_text || '').trim();
        if (!styleText) continue;                                // no text → skip
        const { error } = await client
          .from('learner_style_nodes')
          .upsert(
            {
              user_id: userId,
              node_key: nodeKey,
              style_text: styleText.slice(0, STYLE_TEXT_CAP),
              is_active: true,           // an add/update re-activates a prior delete
              source_session_id: sessionId,
              // AUDIT: consent is OVERWRITTEN with the current session's consent
              // on every op, so a node's consent flips to whichever session last
              // touched it (intent-check #163, 2026-07-25). Harmless TODAY —
              // nothing reads learner_style_nodes filtered on consent (no research
              // view exists over this table, unlike learner_memories'). Taylor
              // ruled: log + defer. BEFORE anyone builds a consent-gated style
              // read/export, fix this to preserve the FORMATION-time consent (e.g.
              // set consent only on insert, or track it per-op), else the reader
              // includes/excludes a trait by accident of the last session's flag.
              consent: !!consent,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,node_key' },
          );
        if (error) throw error;
      }
      // unknown op verbs are silently ignored (schema enum already gates A4)
    } catch (err) {
      console.error(
        `[db] applyStyleNodeOps op failed user=${userId} node=${nodeKey} op=${op.op}:`,
        err.message,
      );
    }
  }
}

// Writes a memory row. projectId NULL = learner-global memory (written by
// the server from A1's handoff on first-ever session close). projectId
// set = project-scoped memory (written by A4 as memory_summary).
// AUDIT: 4000-char hard cap is enforced here AND in A4's prompt — defense
// in depth. If A4 ever returns a multi-thousand-char dump, this rejects it
// rather than persisting transcript-shaped junk.
async function recordMemory({ userId, projectId, sessionId, memoryText, consent }) {
  const client = getClient();
  if (!client) throw new Error('recordMemory requires Supabase to be configured');
  if (!userId || !sessionId || !memoryText) {
    throw new Error('recordMemory: userId, sessionId, memoryText required');
  }
  if (memoryText.length > 4000) {
    throw new Error(`recordMemory: memory_text exceeds 4000-char hard cap (${memoryText.length} chars)`);
  }
  const { data, error } = await client
    .from('learner_memories')
    .insert({
      user_id: userId,
      project_id: projectId || null,
      session_id: sessionId,
      memory_text: memoryText,
      consent: !!consent,
    })
    .select('id, created_at')
    .single();
  if (error) {
    console.error(`[db] recordMemory failed user=${userId} session=${sessionId}:`, error.message);
    throw new Error(`recordMemory failed: ${error.message}`);
  }
  return { memoryId: data.id, createdAt: data.created_at };
}


// ----- fluency mode encoding record (migration 036, Spec A / "Step Zero") -----

// Upserts a node's stable row, keyed on (scope_id, node_key) — the
// cross-session identity (Spec A decision D2). scope_id = project_id (project
// session) or session_id (standalone). On conflict it updates type/parent/
// is_thin and bumps updated_at, and DELIBERATELY omits is_partial so a re-run /
// later session PRESERVES it (the partial set/clear (upgrade) logic — Fluency-
// runtime SET + A5 CLEAR — is gated on A2 structure, Spec B plan §4). There is
// no stored unlock/consolidation state: a node exists ⟺ it's unlocked, and the
// consolidation LEVEL is derived from rep history (T8). Powers the AC2 dedup.
// projectId is null for standalone sessions.
// A5's attach-or-create write (fired per engaged node at session close).
// Canonical nodes are now pre-written by the Architect (writeCanonicalFluencyNodes)
// at approve-time, so on conflict this DELIBERATELY writes only the learner-
// engagement columns (is_thin) + updated_at — it must NOT clobber the Architect-
// set structure/word-bank columns (type / parent_node_key / label / canonical_text
// / canonical_reasoning / is_canonical). For an off-map production with no
// canonical node (plan F1: learner went off-map), the row is created bare —
// type/parent/canonical default null, is_canonical defaults false — so nothing is
// lost. DELIBERATELY omits is_partial too (Spec B, upgrade logic preserves it).
async function upsertFluencyNode({ userId, scopeId, projectId = null, nodeKey, isThin = false }) {
  const client = getClient();
  if (!client) throw new Error('upsertFluencyNode requires Supabase to be configured');
  if (!userId || !scopeId || !nodeKey) {
    throw new Error('upsertFluencyNode: userId, scopeId, nodeKey required');
  }
  const { data, error } = await client
    .from('fluency_nodes')
    .upsert(
      {
        user_id: userId,
        project_id: projectId,        // null = standalone session
        scope_id: scopeId,
        node_key: nodeKey,
        is_thin: !!isThin,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'scope_id,node_key' },
    )
    .select('id')
    .single();
  if (error) {
    console.error(`[db] upsertFluencyNode failed scope=${scopeId} node=${nodeKey}:`, error.message);
    throw new Error(`upsertFluencyNode failed: ${error.message}`);
  }
  return { nodeId: data.id };
}

// Fluency word bank (2026-07-17): pre-writes the Master-Architect's CANONICAL
// nodes for a scope at project-approve time. One row per decomposition unit
// (the branch → type='trunk', node_key = unit_id) plus one per leaf
// (type='leaf', node_key = leaf_key, parent_node_key = unit_id). is_canonical
// = true marks these as Architect-authored word-bank nodes (vs an A5-discovered
// off-map node). Batch UPSERT on (scope_id, node_key): a re-approve/edit updates
// the canonical text in place; the append-only fluency_node_traces (the learner's
// attached productions) live in a separate table and are untouched (plan A4).
// A trunk is written for EVERY unit even before Scott's Architect prompt emits
// canonical_branch/leaves — canonical_text stays null until it does, but the
// node identity (= unit_id, the same key A5 attaches on) is ready either way.
// Best-effort at the call site: the caller does not block approval on failure.
//
// #251 (Scott, 2026-08-07): the leaf-kind vocabulary is 'conceptual'|'recall',
// aligned with the principle-level `kind` the Decomposer already authors. #249's
// 'reasoned' is GONE — not aliased (Taylor 2026-08-07). An alias was considered
// and rejected: it would have let a Decomposer still emitting the old word keep
// working silently, which trades a loud failure Scott can see for a stale
// vocabulary nobody notices. The schema enum rejects 'reasoned' outright, so a
// stale Decomposer fails at validation with a visible error rather than storing
// a word no reader recognizes.
//
// This is the SECOND gate, behind that enum. Anything unrecognized → NULL, which
// reads as the safe default (generate-it), never as hand-the-answer-over — so
// even if a bad value somehow gets past the schema, the failure direction is
// "make them produce it," never "show them the answer."
function normalizeLeafKind(kind) {
  if (kind === 'recall') return 'recall';
  if (kind === 'conceptual') return 'conceptual';
  return null;
}

// #285: the single definition of "kept" — see lib/leaf-triage.js.
const { isLeafKept } = require('./lib/leaf-triage.js');

// #288 item 2 — `droppedLeafKeys` is the Architect's per-learner CURATION list
// ([{leaf_key, unit_id, reason}], from the gameplan). A leaf named there does not
// become a drillable node for this project.
//
// Scott's framing: the Decomposer generates the ceiling and never drops; the
// Architect curates down to THIS learner. Without this filter the curation would
// land in the curriculum while the drill kept serving the dropped cards — the
// learner would be told "skipping Z, you showed you know it" and then get drilled
// on Z, which reads as the product not listening.
//
// DEFAULTS TO [] and is purely subtractive: a caller that passes nothing behaves
// exactly as before. Distinct from #285 leaf triage, which asks "is this leaf worth
// drilling at all" — this asks "does THIS learner still need it". A leaf can be
// perfectly good and still dropped here.
// =====================================================================
// #128 SHARED CANONICAL LAYER (migration 089) — helpers
// =====================================================================
// The canonical half of a fluency node: the professor's carving, identical for
// every learner on the item. Named ONCE here because three things must agree on
// it — what gets copied up into canonical_nodes, what a correction may patch,
// and what gets fanned back down. A column that drifts out of this list becomes
// a field the shared layer silently stops maintaining.
//
// Deliberately EXCLUDES is_canonical, is_thin, is_partial, sharpen_due, ignored:
// those are the learner's state, and a professor's correction must never reach
// across and reset a student's progress.
const CANONICAL_COLUMNS = [
  'parent_node_key', 'type', 'label', 'canonical_text',
  'canonical_reasoning', 'material_type', 'kind', 'is_input',
];

// Which shared word bank (if any) a project belongs to, and whether it may WRITE
// that bank or only read it. See migration 089 for why the key is the course
// ITEM (the template project) and not the course.
//
//   professor's item (is_template)  → author of its own set
//   student copy (template_project_id) → linker, read-only
//   personal project                → null; no shared layer at all
//
// Returns null on any read failure too — the caller treats "no owner" as
// "behave exactly as before 089", which is the safe direction.
async function resolveCanonicalOwner(client, projectId) {
  let data = null;
  try {
    // AUDIT: the try wraps the CALL, not just the error field. A client that
    // doesn't implement this query shape at all (an older module, a test double)
    // throws rather than returning {error} — and letting that escape would turn
    // "the shared layer is unavailable" into "the learner's word bank never got
    // written", inverting the failure direction this whole path is built around.
    const res = await client
      .from('projects')
      .select('id, is_template, template_project_id, course_id')
      .eq('id', projectId)
      .maybeSingle();
    if (res.error) throw new Error(res.error.message);
    data = res.data;
  } catch (e) {
    console.error(`[db] resolveCanonicalOwner failed project=${projectId}:`, e.message);
    return null;
  }
  if (!data) return null;
  if (data.is_template === true) {
    return { templateProjectId: data.id, courseId: data.course_id ?? null, isAuthor: true };
  }
  if (data.template_project_id) {
    return {
      templateProjectId: data.template_project_id,
      courseId: data.course_id ?? null,
      isAuthor: false,
    };
  }
  return null;
}

// Correct one canonical node ONCE, for everyone on the item.
//
// IN ONE LINE: patch the shared master, then push the same patch down onto every
// learner row derived from it — which is the whole reason #128's shared layer
// exists (Scott fixes a bad card once; all thirty students get the fix).
//
// The two writes are NOT in one transaction (supabase-js has no transaction
// here), so a crash between them leaves the master correct and some learners
// stale. That direction is deliberate: re-running this function is idempotent and
// re-converges them, whereas the reverse (learners updated, master not) would
// leave nothing to re-converge FROM.
//
// AUDIT: `patch` keys are filtered against CANONICAL_COLUMNS rather than trusted.
// An unfiltered patch reaching the fan-out UPDATE could set a per-learner column
// (is_thin, ignored, sharpen_due) across a whole cohort from what reads like a
// typo fix — a professor's wording correction silently resetting thirty students'
// drill state. The filter is the only thing standing between those two outcomes.
async function propagateCanonicalCorrection({ templateProjectId, nodeKey, patch }) {
  const client = getClient();
  if (!client) throw new Error('propagateCanonicalCorrection requires Supabase to be configured');
  if (!templateProjectId || !nodeKey || !patch || typeof patch !== 'object') {
    throw new Error('propagateCanonicalCorrection: templateProjectId, nodeKey, patch required');
  }
  const safe = {};
  for (const col of CANONICAL_COLUMNS) {
    if (Object.prototype.hasOwnProperty.call(patch, col)) safe[col] = patch[col];
  }
  if (!Object.keys(safe).length) {
    throw new Error('propagateCanonicalCorrection: patch names no canonical column');
  }
  const now = new Date().toISOString();

  const { data: master, error: mErr } = await client
    .from('canonical_nodes')
    .update({ ...safe, updated_at: now })
    .eq('template_project_id', templateProjectId)
    .eq('node_key', nodeKey)
    .select('id')
    .maybeSingle();
  if (mErr) throw new Error(`propagateCanonicalCorrection master failed: ${mErr.message}`);
  // No master = nothing shares this node. Reported, never invented: silently
  // creating one here would mint a word-bank row the professor's carve never
  // authored, which is how a phantom card reaches a whole cohort.
  if (!master) return { updated: false, learners: 0 };

  const { data: touched, error: fErr } = await client
    .from('fluency_nodes')
    .update({ ...safe, updated_at: now })
    .eq('canonical_node_id', master.id)
    .select('id');
  if (fErr) throw new Error(`propagateCanonicalCorrection fan-out failed: ${fErr.message}`);
  return { updated: true, learners: (touched || []).length };
}

async function writeCanonicalFluencyNodes({
  userId, scopeId, projectId = null, decomposition, droppedLeafKeys = [],
}) {
  const client = getClient();
  if (!client) throw new Error('writeCanonicalFluencyNodes requires Supabase to be configured');
  if (!userId || !scopeId || !Array.isArray(decomposition)) {
    throw new Error('writeCanonicalFluencyNodes: userId, scopeId, decomposition[] required');
  }
  const now = new Date().toISOString();
  // Tolerant of shape: Scott's emission is [{leaf_key, unit_id, reason}], but a
  // bare string array is the obvious thing a future caller reaches for, and
  // silently ignoring it would drop the curation without a word.
  const droppedKeys = new Set(
    (Array.isArray(droppedLeafKeys) ? droppedLeafKeys : [])
      .map((d) => (typeof d === 'string' ? d : (d && d.leaf_key)))
      .filter((k) => typeof k === 'string' && k),
  );
  const rows = [];
  for (const unit of decomposition) {
    if (!unit || typeof unit.unit_id !== 'string') continue;
    const branch = unit.canonical_branch || {};
    rows.push({
      user_id: userId,
      project_id: projectId,
      scope_id: scopeId,
      node_key: unit.unit_id,
      parent_node_key: null,
      type: 'trunk',
      label: branch.label ?? unit.label ?? null,
      canonical_text: branch.canonical_text ?? null,
      canonical_reasoning: branch.reasoning ?? null,
      material_type: branch.material_type ?? null,  // #144: cue direction; branch-level only, NULL until Architect emits
      kind: null,                                   // #249: leaf-level ONLY — a branch is 'conceptual' by definition, so it carries no kind
      is_input: null,                               // #266: leaf-level ONLY — a branch is a principle to build, never a handed given
      is_canonical: true,
      updated_at: now,
    });
    // #285 LEAF TRIAGE — only KEPT leaves populate the word bank. Rejects stay in
    // master_decomposition (auditable, un-rejectable by flipping a status); they
    // simply never become a fluency_node. isLeafKept is FAIL-OPEN by design: an
    // untriaged / unjudged / flag-mode leaf is kept, so a triage outage can never
    // silently empty a learner's bank. See lib/leaf-triage.js for why that
    // direction is not a toss-up.
    const allLeaves = Array.isArray(unit.leaves) ? unit.leaves : [];
    const leaves = allLeaves.filter((l) => isLeafKept(l) && !droppedKeys.has(l && l.leaf_key));
    for (const leaf of leaves) {
      if (!leaf || typeof leaf.leaf_key !== 'string') continue;
      rows.push({
        user_id: userId,
        project_id: projectId,
        scope_id: scopeId,
        node_key: leaf.leaf_key,
        parent_node_key: unit.unit_id,
        type: 'leaf',
        label: leaf.label ?? null,
        canonical_text: leaf.canonical_text ?? null,
        canonical_reasoning: null,
        material_type: null,  // #144: cue direction is branch-level; leaves derive it from their parent
        // #249/#251: the leaf kind ('conceptual'|'recall'), authored by the Master
        // Decomposer. NULL = not authored (legacy master, or Decomposer not yet
        // published) — the READ side defaults NULL → 'conceptual' so a missing mark
        // degrades to today's generate-it behavior. Otherwise stored raw, so
        // "authored conceptual" stays distinguishable from "never authored" (that
        // query is what proves the round-trip landed).
        kind: normalizeLeafKind(leaf.kind),
        // #266: the non-derivable-given mark, authored by the Decomposer per leaf
        // (schemas/master_gameplan.json leaf `input`). Coerced to a strict boolean so a
        // stray truthy string can never reach the column; absent → null, preserving
        // "never authored" as distinct from "authored false".
        is_input: (leaf.input === true) ? true : (leaf.input === false ? false : null),
        is_canonical: true,
        updated_at: now,
      });
    }
  }
  if (!rows.length) return { written: 0 };

  // =====================================================================
  // #128 — the SHARED canonical layer (migration 089)
  // =====================================================================
  // IN ONE LINE: if this project is a course item, the canonical columns are
  // authored once into canonical_nodes and every enrolled student's row points
  // at that single master, so a correction reaches the whole class.
  //
  // WHO MAY AUTHOR. The professor's TEMPLATE writes the master. A student copy
  // only LINKS to it — never writes it. That asymmetry is the point, not an
  // optimization: a student copy carries its own copied decomposition, so
  // letting a student's approve upsert the shared rows would let one learner
  // silently rewrite the word bank for all thirty. Read-only for students is the
  // only safe direction.
  //
  // FAILURE DIRECTION. Every branch below degrades to canonical_node_id = null,
  // which is exactly the pre-089 behavior: the learner keeps their own copy of
  // the canonical columns and the drill is unaffected. A shared-layer outage can
  // cost propagation; it can never cost a learner their word bank.
  const owner = projectId ? await resolveCanonicalOwner(client, projectId) : null;
  if (owner) {
    try {
      let byKey = null;
      if (owner.isAuthor) {
        const { data, error: cErr } = await client
          .from('canonical_nodes')
          .upsert(rows.map((r) => ({
            template_project_id: owner.templateProjectId,
            course_id: owner.courseId,
            node_key: r.node_key,
            parent_node_key: r.parent_node_key,
            type: r.type,
            label: r.label,
            canonical_text: r.canonical_text,
            canonical_reasoning: r.canonical_reasoning,
            material_type: r.material_type,
            kind: r.kind,
            is_input: r.is_input,
            updated_at: now,
          })), { onConflict: 'template_project_id,node_key' })
          .select('id, node_key');
        if (cErr) throw new Error(cErr.message);
        byKey = new Map((data || []).map((d) => [d.node_key, d.id]));
      } else {
        // Student copy: link to whatever the professor has already authored. A
        // node with no master yet (student approved before the professor's item
        // was carved) simply stays unlinked and owns its copy — it will link on
        // the next approve, once the master exists.
        const { data, error: cErr } = await client
          .from('canonical_nodes')
          .select('id, node_key')
          .eq('template_project_id', owner.templateProjectId);
        if (cErr) throw new Error(cErr.message);
        byKey = new Map((data || []).map((d) => [d.node_key, d.id]));
      }
      for (const r of rows) r.canonical_node_id = byKey.get(r.node_key) ?? null;
    } catch (e) {
      console.error(
        `[db] canonical layer skipped (rows stay self-owned) project=${projectId}:`, e.message,
      );
    }
  }

  const { error } = await client
    .from('fluency_nodes')
    .upsert(rows, { onConflict: 'scope_id,node_key' });
  if (error) {
    console.error(`[db] writeCanonicalFluencyNodes failed scope=${scopeId}:`, error.message);
    throw new Error(`writeCanonicalFluencyNodes failed: ${error.message}`);
  }
  return { written: rows.length };
}

// =====================================================================
// FLASHCARD UPLOADS (migration 071) — a deck the learner uploaded straight
// into Fluency Mode, as its OWN isolated scope ('fu_<uuid>').
// =====================================================================
// IN ONE LINE: one uploaded text file = one fluency_uploads row + one trunk +
// one leaf per card, all under a scope_id no project or session can produce.
//
// The parse lives in lib/fluency-upload.js; these functions only persist what it
// produced. Ownership is enforced by the caller (lib/fluency-scope.js routes an
// 'fu_' scope to getFluencyUpload and compares user_id), exactly like projects
// and sessions.

// Creates the upload row. The caller has already minted scopeId, so a failure
// here leaves NO nodes behind — the node write happens after this returns.
async function createFluencyUpload({
  userId, scopeId, title, filename, mimeType = null,
  parsedText, charCount = null, truncated = false,
}) {
  const client = getClient();
  if (!client) throw new Error('createFluencyUpload requires Supabase to be configured');
  if (!userId || !scopeId || !filename || typeof parsedText !== 'string') {
    throw new Error('createFluencyUpload: userId, scopeId, filename, parsedText required');
  }
  const { data, error } = await client
    .from('fluency_uploads')
    .insert({
      user_id: userId,
      scope_id: scopeId,
      title: title || null,
      filename,
      mime_type: mimeType,
      parsed_text: parsedText,
      char_count: charCount,
      truncated: !!truncated,
    })
    .select('id, scope_id, title, filename, char_count, truncated, created_at')
    .single();
  if (error) {
    console.error(`[db] createFluencyUpload failed scope=${scopeId}:`, error.message);
    throw new Error(`createFluencyUpload failed: ${error.message}`);
  }
  return mapFluencyUpload(data);
}

function mapFluencyUpload(u) {
  if (!u) return null;
  return {
    id: u.id,
    userId: u.user_id,          // undefined on the picker SELECT — only getFluencyUpload asks for it
    scopeId: u.scope_id,
    title: u.title,
    filename: u.filename,
    charCount: u.char_count,
    truncated: u.truncated,
    createdAt: u.created_at,
  };
}

// The Fluency picker's "Uploaded decks" list, newest first.
// Fail-soft: [] on error, so a read hiccup shows an empty section rather than
// breaking the whole picker (the other two sections read independently).
async function listFluencyUploads(userId) {
  const client = getClient();
  if (!client || !userId) return [];
  const { data, error } = await client
    .from('fluency_uploads')
    .select('id, scope_id, title, filename, char_count, truncated, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) {
    console.error(`[db] listFluencyUploads failed user=${userId}:`, error.message);
    return [];
  }
  return (data || []).map(mapFluencyUpload);
}

// The OWNERSHIP read (the IDOR boundary for upload scopes).
// AUDIT: returns null on a DB ERROR as well as on not-found, and ownsScope reads
// null as "not owned". That is the safe direction — a read blip denies access
// rather than granting it — but it means a transient error looks like a 403 to
// a legitimate owner. Same posture getSessionMeta already has.
async function getFluencyUpload(scopeId) {
  const client = getClient();
  if (!client || !scopeId) return null;
  const { data, error } = await client
    .from('fluency_uploads')
    .select('id, user_id, scope_id, title, filename, char_count, truncated, created_at')
    .eq('scope_id', scopeId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getFluencyUpload failed scope=${scopeId}:`, error.message);
    return null;
  }
  return mapFluencyUpload(data);
}

// Mints the deck's nodes: one trunk + one leaf per card.
//
// WHY NOT writeCanonicalFluencyNodes: that one takes a Master-Decomposer
// decomposition (units with canonical_branch + leaves) and is shaped by that
// contract. A deck has no decomposition — the cards ARE the leaves — so feeding
// it a fake decomposition would mean inventing branch objects just to satisfy a
// reader that would then throw the shape away.
//
// project_id is NULL: an upload belongs to no project, which is what keeps it out
// of every project-scoped read.
//
// is_canonical = true: the learner authored these fronts and backs, so the back
// IS the canonical answer. This is also what satisfies the #267 canonical-gate —
// a card with no back never gets here (the parser drops it).
async function writeFlashcardFluencyNodes({ userId, scopeId, nodes }) {
  const client = getClient();
  if (!client) throw new Error('writeFlashcardFluencyNodes requires Supabase to be configured');
  if (!userId || !scopeId || !Array.isArray(nodes) || !nodes.length) {
    throw new Error('writeFlashcardFluencyNodes: userId, scopeId, nodes[] required');
  }
  const now = new Date().toISOString();
  const rows = nodes.map((n) => ({
    user_id: userId,
    project_id: null,
    scope_id: scopeId,
    node_key: n.nodeKey,
    parent_node_key: n.parentNodeKey || null,
    type: n.type || 'leaf',
    label: n.label ?? null,
    canonical_text: n.canonicalText ?? null,
    canonical_reasoning: null,
    material_type: null,
    // Passes through normalizeLeafKind like every other write, so an unrecognized
    // kind lands on NULL (the generate-it safe default) rather than in the column.
    kind: normalizeLeafKind(n.kind),
    is_input: null,
    is_canonical: true,
    updated_at: now,
  }));
  const { error } = await client
    .from('fluency_nodes')
    .upsert(rows, { onConflict: 'scope_id,node_key' });
  if (error) {
    console.error(`[db] writeFlashcardFluencyNodes failed scope=${scopeId}:`, error.message);
    throw new Error(`writeFlashcardFluencyNodes failed: ${error.message}`);
  }
  return { written: rows.length };
}

// Deletes a deck AND its nodes — the delete path migration 071 flagged as owed.
// AUDIT: ON DELETE CASCADE from auth.users takes the upload row with an account,
// but nothing links fluency_nodes to fluency_uploads (scope_id is polymorphic
// free text, so it cannot carry an FK). Deleting one without the other would
// leave orphan nodes in a scope with no owner row — which ownsScope would then
// deny forever, an invisible ghost deck. Nodes go FIRST: if the second delete
// fails the deck row survives and the delete can be retried, whereas the reverse
// order would strand the nodes with no way to find them again.
async function deleteFluencyUpload({ userId, scopeId }) {
  const client = getClient();
  if (!client) throw new Error('deleteFluencyUpload requires Supabase to be configured');
  if (!userId || !scopeId) throw new Error('deleteFluencyUpload: userId, scopeId required');

  const { error: nodeErr } = await client
    .from('fluency_nodes')
    .delete()
    .eq('scope_id', scopeId)
    .eq('user_id', userId);      // belt-and-suspenders: the caller already proved ownership
  if (nodeErr) {
    console.error(`[db] deleteFluencyUpload nodes failed scope=${scopeId}:`, nodeErr.message);
    throw new Error(`deleteFluencyUpload failed: ${nodeErr.message}`);
  }
  const { error } = await client
    .from('fluency_uploads')
    .delete()
    .eq('scope_id', scopeId)
    .eq('user_id', userId);
  if (error) {
    console.error(`[db] deleteFluencyUpload row failed scope=${scopeId}:`, error.message);
    throw new Error(`deleteFluencyUpload failed: ${error.message}`);
  }
  return { deleted: true };
}

// Appends a new trace version for a node. version_index = max+1 (1 on first
// write). AUDIT: select-max-then-insert is NOT atomic, but single-learner
// serial session close makes a true race unlikely, and UNIQUE(node_id,
// version_index) makes a concurrent collision fail loudly rather than
// corrupt history (Spec A AC15). If concurrency ever becomes real, fold this
// into an INSERT ... SELECT max+1 RPC.
async function appendFluencyTrace({ nodeId, sourceSessionId, verbatimSnippet = null, reasoningTrace = null, encodingMetadata = null }) {
  const client = getClient();
  if (!client) throw new Error('appendFluencyTrace requires Supabase to be configured');
  if (!nodeId || !sourceSessionId) {
    throw new Error('appendFluencyTrace: nodeId, sourceSessionId required');
  }
  const { data: last, error: maxErr } = await client
    .from('fluency_node_traces')
    .select('version_index')
    .eq('node_id', nodeId)
    .order('version_index', { ascending: false })
    .limit(1);
  if (maxErr) {
    console.error(`[db] appendFluencyTrace max lookup failed node=${nodeId}:`, maxErr.message);
    throw new Error(`appendFluencyTrace failed: ${maxErr.message}`);
  }
  const nextVersion = (last && last.length ? last[0].version_index : 0) + 1;
  const { data, error } = await client
    .from('fluency_node_traces')
    .insert({
      node_id: nodeId,
      version_index: nextVersion,
      verbatim_snippet: verbatimSnippet,
      reasoning_trace: reasoningTrace,
      encoding_metadata: encodingMetadata,
      source_session_id: sourceSessionId,
    })
    .select('id, version_index')
    .single();
  if (error) {
    console.error(`[db] appendFluencyTrace insert failed node=${nodeId}:`, error.message);
    throw new Error(`appendFluencyTrace failed: ${error.message}`);
  }
  return { traceId: data.id, versionIndex: data.version_index };
}

// Returns all nodes for a scope — Fluency's "everything in this scope" read
// + A5's existing-nodes input for match-or-create. scope_id = project_id
// (project) or session_id (standalone). Ownership is enforced by the caller
// (the server resolves scope ownership before calling).
// includeIgnored (migration 060, Card Mode): SELECTION reads take the default
// (ignored excluded at the QUERY, so every selector — drill context, card deck,
// speed round — gets the exclusion for free and can't forget the filter). The
// ONE caller that must see ignored nodes is A5's encoding attach (ignore =
// "don't drill me", NOT "stop recording what I build") — it passes true.
async function listFluencyNodes({ scopeId, includeIgnored = false }) {
  const client = getClient();
  if (!client || !scopeId) return null;
  let query = client
    .from('fluency_nodes')
    .select('id, node_key, parent_node_key, type, label, canonical_text, canonical_reasoning, material_type, kind, is_canonical, is_thin, is_partial, sharpen_due, ignored, created_at, updated_at')
    .eq('scope_id', scopeId);       // LOAD-BEARING: scope (project_id OR session_id)
  if (!includeIgnored) query = query.eq('ignored', false);
  const { data, error } = await query.order('created_at', { ascending: true });
  if (error) {
    console.error(`[db] listFluencyNodes failed scope=${scopeId}:`, error.message);
    return null;
  }
  return (data || []).map((n) => ({
    id: n.id,
    nodeKey: n.node_key,
    parentNodeKey: n.parent_node_key,
    type: n.type,
    label: n.label,
    canonicalText: n.canonical_text,        // word bank: the drill target (null until Scott's Architect emits it)
    canonicalReasoning: n.canonical_reasoning,
    materialType: n.material_type,          // #144: cue direction ('principle'|'narrative'), null until Architect emits
    // #249/#251: leaf kind ('conceptual'|'recall'), leaf-level only, null on branches and on
    // any leaf the Decomposer hasn't marked. Passed through RAW — the 'conceptual' safe
    // default is applied by the DRILL renderer (lib/fluency-drill.js), the consumer
    // whose behavior it governs, so provenance (authored vs unauthored) survives here.
    kind: n.kind,
    // #266: the Decomposer's `input: true` mark — a NON-DERIVABLE GIVEN the drill HANDS
    // rather than asks for. Passed through RAW like `kind`: the "derive as usual" default
    // for NULL is applied by the drill renderer, so "authored false" stays distinguishable
    // from "never authored".
    isInput: n.is_input,
    isCanonical: n.is_canonical,
    isThin: n.is_thin,
    isPartial: n.is_partial,
    ignored: n.ignored,            // migration 060: learner "Ignore" (excluded from selection by default)
    sharpenDue: n.sharpen_due,     // #195 item 7: term/polish-gap "needs sharpening" marker (queue reads it)
    createdAt: n.created_at,
    updatedAt: n.updated_at,
  }));
}

// Returns the node_keys in a scope the LEARNER has ENCODED — i.e. that have at
// least one attached trace (a learner production A5 wrote at Close). This is the
// "ticked off" signal for the course map: a canonical node ROW is pre-written at
// approve-time (is_canonical), so row-existence proves nothing — a TRACE is what
// proves the learner actually built the term. Works whether or not the encoding
// feature is on (no traces ⇒ [] ⇒ nothing ticks). Fail-soft: [] on error so a
// read hiccup shows an un-ticked map rather than breaking it. Ownership is
// enforced by the caller (the server resolves scope ownership before calling).
async function listEncodedNodeKeys({ scopeId }) {
  const client = getClient();
  if (!client || !scopeId) return [];
  // Embed each node's traces (id only — we need existence, not content). The FK
  // fluency_node_traces.node_id → fluency_nodes.id drives the join.
  const { data, error } = await client
    .from('fluency_nodes')
    .select('node_key, fluency_node_traces(id)')
    .eq('scope_id', scopeId);        // LOAD-BEARING: scope (project_id OR session_id)
  if (error) {
    console.error(`[db] listEncodedNodeKeys failed scope=${scopeId}:`, error.message);
    return [];
  }
  // Encoded iff ≥1 trace. Dedup defensively (one row per node_key already, but a
  // Set keeps the contract clean if that ever changes).
  const keys = new Set();
  for (const n of data || []) {
    if (Array.isArray(n.fluency_node_traces) && n.fluency_node_traces.length > 0) {
      keys.add(n.node_key);
    }
  }
  return [...keys];
}

// #195 item 7 (channel b): mark project fluency nodes as "needs sharpening" — the
// routing target of Agent 4's record_score.fluency_gaps (term/polish gaps: concept
// held, only the word/wording missing). Sets sharpen_due=true so lib/fluency-queue.js
// raises the node's due-ness. Each item targets a node by node_key (exact, in scope)
// or, when the key isn't known, by label (case-insensitive EXACT match — ilike with
// no wildcards, so it can't over-match). Unmatched items are skipped (the gap simply
// doesn't route — safe degrade). Fail-soft: errors are logged, never thrown — the
// caller fires this AFTER the score persisted, so a routing miss must never break
// scoring. Ownership is enforced by the caller (scope resolved before calling).
async function markFluencyNodesSharpenDue({ scopeId, items }) {
  const client = getClient();
  if (!client || !scopeId || !Array.isArray(items) || items.length === 0) return { marked: 0 };
  const keys = [];
  const labels = [];
  for (const it of items) {
    if (!it) continue;
    if (typeof it.node_key === 'string' && it.node_key.trim()) keys.push(it.node_key.trim());
    else if (typeof it.term === 'string' && it.term.trim()) labels.push(it.term.trim());
  }
  const nowIso = new Date().toISOString();
  let marked = 0;
  if (keys.length) {
    const { data, error } = await client
      .from('fluency_nodes')
      .update({ sharpen_due: true, updated_at: nowIso })
      .eq('scope_id', scopeId)          // LOAD-BEARING: only THIS scope's nodes
      .in('node_key', keys)
      .select('id');
    if (error) console.error(`[db] markFluencyNodesSharpenDue by key failed scope=${scopeId}:`, error.message);
    else marked += (data || []).length;
  }
  // Label matches run one at a time (ilike is per-value); the list is tiny + rare.
  for (const label of labels) {
    // Escape LIKE metacharacters so the term matches LITERALLY (case-insensitive
    // exact) — a term containing % or _ (or \) must not become a wildcard that
    // over-matches unrelated nodes. Backslash is PostgREST/SQL's LIKE escape char.
    const literal = label.replace(/([\\%_])/g, '\\$1');
    const { data, error } = await client
      .from('fluency_nodes')
      .update({ sharpen_due: true, updated_at: nowIso })
      .eq('scope_id', scopeId)          // LOAD-BEARING: only THIS scope's nodes
      .ilike('label', literal)          // escaped → case-insensitive EXACT match, no wildcards
      .select('id');
    if (error) console.error(`[db] markFluencyNodesSharpenDue by label failed scope=${scopeId}:`, error.message);
    else marked += (data || []).length;
  }
  return { marked };
}

// Learner "Ignore" (migration 060, Card Mode plan §1): flips ignored for exactly
// ONE (scope_id, node_key) pair. Permanent from the learner's view (no un-ignore
// UI in v1 — admin/DB flip only). Fail-soft {updated:false} on any miss/error:
// an Ignore click must never brick the card session, and the caller shows a
// retry note instead. Ownership is enforced by the caller (ownsScope at the
// endpoint head) — this helper trusts scopeId like its sibling readers.
async function setFluencyNodeIgnored({ scopeId, nodeKey, ignored = true }) {
  const client = getClient();
  if (!client || !scopeId || !nodeKey) return { updated: false };
  try {
    const { data, error } = await client
      .from('fluency_nodes')
      .update({ ignored: !!ignored, updated_at: new Date().toISOString() })
      .eq('scope_id', scopeId)          // LOAD-BEARING: only THIS scope's node
      .eq('node_key', nodeKey)          // LOAD-BEARING: one node, never the whole scope
      .select('id');
    if (error) {
      console.error(`[db] setFluencyNodeIgnored failed scope=${scopeId} node=${nodeKey}:`, error.message);
      return { updated: false };
    }
    return { updated: (data || []).length > 0 };
  } catch (err) {
    console.error(`[db] setFluencyNodeIgnored threw scope=${scopeId} node=${nodeKey}:`, err.message);
    return { updated: false };
  }
}

// Cross-project PLANNER read (the global "GO" queue). Returns ALL of a user's
// fluency nodes grouped by scope into [{ scopeId, scopeType, nodes[] }]. The
// user_id filter IS the ownership boundary here (unlike listFluencyNodes, which
// filters by scope_id and relies on the caller's ownsScope). scopeType: a
// project scope has project_id === scope_id; a standalone-session scope has
// project_id null (scope_id = session_id). Fail-soft: null on error/missing —
// the planner coerces that to an empty plan.
// Plan: notes/plans/fluency_cross_project_queue_plan.md
async function listFluencyScopesForUser(userId) {
  const client = getClient();
  if (!client || !userId) return null;
  const { data, error } = await client
    .from('fluency_nodes')
    .select('id, node_key, parent_node_key, type, label, canonical_text, canonical_reasoning, material_type, kind, is_canonical, is_thin, is_partial, sharpen_due, created_at, updated_at, scope_id, project_id')
    .eq('user_id', userId)          // LOAD-BEARING: the ownership boundary for this read
    .eq('ignored', false)           // migration 060: the GO plan never resurfaces ignored nodes
    .order('created_at', { ascending: true });
  if (error) {
    console.error(`[db] listFluencyScopesForUser failed user=${userId}:`, error.message);
    return null;
  }
  const byScope = new Map();
  for (const n of data || []) {
    if (!byScope.has(n.scope_id)) {
      byScope.set(n.scope_id, {
        scopeId: n.scope_id,
        // project_id === scope_id → project; 'fu_' prefix → uploaded flashcard
        // deck; else standalone session.
        //
        // ⚠ THE UPLOAD BRANCH IS LOAD-BEARING, NOT COSMETIC (migration 071 flagged
        // this exact hazard). This read enumerates by USER_ID, so it picks up upload
        // scopes automatically the moment their nodes exist. Without the branch an
        // upload falls through to 'session' — because its project_id is NULL — and
        // the GO planner then emits a card linking to ?sessionId=fu_..., which
        // ownsScope rejects (getSessionMeta finds nothing). The learner's own deck
        // would 403 from their own queue.
        scopeType: (n.project_id && n.project_id === n.scope_id) ? 'project'
          : (typeof n.scope_id === 'string' && n.scope_id.startsWith('fu_')) ? 'upload'
            : 'session',
        nodes: [],
      });
    }
    byScope.get(n.scope_id).nodes.push({
      id: n.id,
      nodeKey: n.node_key,
      parentNodeKey: n.parent_node_key,
      type: n.type,
      label: n.label,
      canonicalText: n.canonical_text,
      canonicalReasoning: n.canonical_reasoning,
      materialType: n.material_type,
      kind: n.kind,                  // #249/#251: leaf kind ('conceptual'|'recall'); raw, see listFluencyNodes
      isInput: n.is_input,           // #266: non-derivable given; raw, see listFluencyNodes
      isCanonical: n.is_canonical,
      isThin: n.is_thin,
      isPartial: n.is_partial,
      sharpenDue: n.sharpen_due,     // #195 item 7: term/polish-gap "needs sharpening" marker (queue reads it)
      createdAt: n.created_at,
      updatedAt: n.updated_at,
    });
  }
  return [...byScope.values()];
}

// Sets sessions.encoding_status (null | 'pending' | 'complete' | 'failed').
// Drives the post-Close loading bar + the record-pending retry (AC11/AC12).
async function setEncodingStatus(sessionId, status) {
  const client = getClient();
  if (!client) throw new Error('setEncodingStatus requires Supabase to be configured');
  if (!sessionId) throw new Error('setEncodingStatus: sessionId required');
  const { error } = await client
    .from('sessions')
    .update({ encoding_status: status })
    .eq('session_id', sessionId);
  if (error) {
    console.error(`[db] setEncodingStatus failed session=${sessionId} status=${status}:`, error.message);
    throw new Error(`setEncodingStatus failed: ${error.message}`);
  }
}

// ATOMIC job claim for runEncodingRecord. Transitions encoding_status to
// 'pending' ONLY when it is currently null or 'failed' (the runnable states),
// in a single conditional UPDATE. Postgres serializes concurrent updates on the
// row lock, so exactly one caller wins: the close-path fire-and-forget and the
// status-endpoint retry can race, and this guarantees A5 runs once (no double
// model call, no double trace-version append). Returns true iff THIS caller
// claimed it; false means the job is already 'pending' (running) or 'complete'.
async function claimEncodingJob(sessionId) {
  const client = getClient();
  if (!client) return false;
  if (!sessionId) return false;
  const { data, error } = await client
    .from('sessions')
    .update({ encoding_status: 'pending' })
    .eq('session_id', sessionId)
    // runnable states only: null (never ran / not-applicable-but-closed) or 'failed'
    .or('encoding_status.is.null,encoding_status.eq.failed')
    .select('session_id');
  if (error) {
    console.error(`[db] claimEncodingJob failed session=${sessionId}:`, error.message);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

// Reads sessions.encoding_status — used by the status endpoint (loading bar)
// and the record-pending retry gate.
async function getEncodingStatus(sessionId) {
  const client = getClient();
  if (!client || !sessionId) return null;
  const { data, error } = await client
    .from('sessions')
    .select('encoding_status')
    .eq('session_id', sessionId)
    .single();
  if (error) {
    console.error(`[db] getEncodingStatus failed session=${sessionId}:`, error.message);
    return null;
  }
  return data ? data.encoding_status : null;
}

// ----- fluency drill + speed logs (migration 039, Spec C slice 1) -----
// Append-only. Both fluency scores derive from these logs on read (full-derive),
// so these helpers INSERT only — no node read-modify-write, no race.

// Appends one generative drill rep. Retention derives from these (assistance +
// timing folded into a half-life). Fire-and-forget from the drill runtime.
// `turnIndex` (#271, migration 084) is the drill state machine's turn counter, and
// passing it makes this write IDEMPOTENT for that turn. The drill writes reps before
// it saves its bookmark, so a stream that dies between the two leaves the bookmark
// un-advanced — and the UI invites the learner to resend. The resend replays a PURE
// state machine over the same prior state, reproducing the same turn and the same
// rep. Without a key, that production is banked twice and the node's retention is
// silently overstated for good.
//
// Callers with no turn concept (lib/fluency-cards.js, the pre-#283 LLM drill) omit
// it, land outside the partial unique index, and behave exactly as before.
// `level` + `scopeId` (#326, migration 094) are the CHUNK GRAIN. A leaf rep points
// at its leaf, a movement rep points at its trunk, and a cumulative-session rep
// points at NOTHING — it spans every trunk and no node represents it, so it
// carries scope_id and a null node_id instead. That is the one case where nodeId
// may be absent, and it is required to be accompanied by a scope: a rep that
// identifies neither a node nor a scope is unattributable and is refused here
// rather than written as an orphan.
async function appendFluencyRep({
  nodeId, drillSessionId = null, assistanceLevel = null, latencyMs = null, outcome = null,
  turnIndex = null, level = null, scopeId = null, spanEnd = null,
}) {
  const client = getClient();
  if (!client) throw new Error('appendFluencyRep requires Supabase to be configured');
  // Session grain is the ONLY node-less rep. Spelling the exemption out this way
  // (rather than `if (!nodeId && !scopeId)`) keeps a leaf caller that simply lost
  // its node from silently landing as a scope-wide row.
  if (!nodeId && level !== 'session') throw new Error('appendFluencyRep: nodeId required');
  if (!nodeId && !scopeId) throw new Error('appendFluencyRep: session-grain rep requires scopeId');
  const row = {
    node_id: nodeId || null,
    drill_session_id: drillSessionId,
    assistance_level: assistanceLevel,
    latency_ms: latencyMs,
    outcome,
  };
  if (level !== null && level !== undefined) row.level = level;
  if (scopeId !== null && scopeId !== undefined) row.scope_id = scopeId;
  // #324 WHICH cumulative span this production covered (migration 098). Without
  // it the span can only be inferred by COUNTING clean session reps, which
  // silently advances a learner who REPEATS a span they had already cleared.
  if (spanEnd !== null && spanEnd !== undefined) row.span_end = spanEnd;
  if (turnIndex !== null && turnIndex !== undefined) row.turn_index = turnIndex;

  // The keyed path UPSERTS against the partial unique index and ignores the
  // duplicate. `ignoreDuplicates` is what makes a replay a no-op rather than an
  // overwrite: the first write is the record of what the learner actually did, and
  // the replay carries identical values anyway, so there is nothing to update and
  // updating would only risk clobbering a row with a later, worse read of it.
  //
  // AUDIT: on an ignored duplicate PostgREST returns NO row, so `.single()` would
  // error on the exact path this exists to make succeed. maybeSingle() + the null
  // guard below is that case, and it is a SUCCESS — see the return.
  const keyed = row.turn_index !== undefined;
  // TWO dedupe keys, because a node-less row cannot use the first one. 084's index
  // is (drill_session_id, node_id, turn_index) and NULLs are DISTINCT in a unique
  // index, so a session-grain row would slip past it and bank twice on a resend —
  // the exact failure 084 exists to stop. Migration 094 adds the node-less
  // counterpart keyed on scope instead; pick whichever matches this row.
  const onConflict = row.node_id
    ? 'drill_session_id,node_id,turn_index'
    : 'drill_session_id,scope_id,turn_index';
  const q = keyed
    ? client.from('fluency_reps').upsert(row, { onConflict, ignoreDuplicates: true })
    : client.from('fluency_reps').insert(row);

  const { data, error } = keyed
    ? await q.select('id, created_at').maybeSingle()
    : await q.select('id, created_at').single();
  if (error) {
    console.error(`[db] appendFluencyRep failed node=${nodeId}:`, error.message);
    throw new Error(`appendFluencyRep failed: ${error.message}`);
  }
  // No row back from a keyed write = the duplicate was ignored, i.e. this turn's rep
  // is already banked. That is the feature working, not a failure — return the same
  // shape with a flag so a caller can tell, and DO NOT fall through to the
  // sharpen_due clear: it already ran when the original row was written.
  if (keyed && !data) {
    return { repId: null, createdAt: null, duplicate: true };
  }
  // #195 item 7: drilling a node sharpens it → clear the "needs sharpening" marker
  // so the queue stops force-surfacing it; normal reps/decay strength math governs
  // from here. Best-effort: a clear miss must never fail the rep write (the rep is
  // the canonical record). Guarded on sharpen_due=true so the common unmarked path
  // does no write.
  const { error: clearErr } = await client
    .from('fluency_nodes')
    .update({ sharpen_due: false })
    .eq('id', nodeId)
    .eq('sharpen_due', true);
  if (clearErr) console.error(`[db] sharpen_due clear failed node=${nodeId}:`, clearErr.message);
  return { repId: data.id, createdAt: data.created_at };
}

// Appends one speed-round item (timing + accuracy). Automaticity derives from
// these. Separate from reps — no assistance factors.
// Same chunk-grain contract as appendFluencyRep (#326, migration 094). Scott
// certifies at the TWO ENDS — the leaf speed round that exists today, and a timed
// whole-session production — so this helper has to be able to record a timed item
// that belongs to a scope rather than to any one node.
async function appendFluencySpeedItem({
  nodeId, speedRoundId = null, latencyMs = null, correct = null, level = null, scopeId = null,
}) {
  const client = getClient();
  if (!client) throw new Error('appendFluencySpeedItem requires Supabase to be configured');
  if (!nodeId && level !== 'session') throw new Error('appendFluencySpeedItem: nodeId required');
  if (!nodeId && !scopeId) throw new Error('appendFluencySpeedItem: session-grain item requires scopeId');
  const row = {
    node_id: nodeId || null,
    speed_round_id: speedRoundId,
    latency_ms: latencyMs,
    correct,
  };
  if (level !== null && level !== undefined) row.level = level;
  if (scopeId !== null && scopeId !== undefined) row.scope_id = scopeId;
  const { data, error } = await client
    .from('fluency_speed_items')
    .insert(row)
    .select('id, created_at')
    .single();
  if (error) {
    console.error(`[db] appendFluencySpeedItem failed node=${nodeId}:`, error.message);
    throw new Error(`appendFluencySpeedItem failed: ${error.message}`);
  }
  return { itemId: data.id, createdAt: data.created_at };
}

// Sets is_partial=true on a node — the drill discovered a hollow leaf (needs
// structure that was never built; Spec B T5 / the hollow-branch move). UPDATE-
// only: mirrors the upsertFluencyNode seam that DELIBERATELY omits is_partial
// (migration 038) so a re-run can't clear it. Idempotent; cleared server-side at
// a later close once the structure exists. Drill-runtime TD2 `set_partial` tool.
async function setFluencyNodePartial(nodeId) {
  const client = getClient();
  if (!client) throw new Error('setFluencyNodePartial requires Supabase to be configured');
  if (!nodeId) throw new Error('setFluencyNodePartial: nodeId required');
  const { error } = await client
    .from('fluency_nodes')
    .update({ is_partial: true, updated_at: new Date().toISOString() })
    .eq('id', nodeId);
  if (error) {
    console.error(`[db] setFluencyNodePartial failed node=${nodeId}:`, error.message);
    throw new Error(`setFluencyNodePartial failed: ${error.message}`);
  }
  return { ok: true };
}

// ----- fluency sentence bank (migration 043, drill runtime TD3) -----

// Appends a sharpened link to the sentence bank, VERSIONED per (node_id, link_key)
// — a new row on each re-sharpen; the latest version is "current." Mirrors
// appendFluencyTrace's versioned append. sharpSentence is the LEARNER'S own words
// (the agent supplies it via the sentence-bank write tool — never AI-authored).
async function appendSharpSentence({ nodeId, linkKey, sharpSentence, cue = null, sourceDrillSessionId = null }) {
  const client = getClient();
  if (!client) throw new Error('appendSharpSentence requires Supabase to be configured');
  if (!nodeId || !linkKey || !sharpSentence) {
    throw new Error('appendSharpSentence: nodeId, linkKey, sharpSentence required');
  }
  const { data: last, error: maxErr } = await client
    .from('fluency_sentence_bank')
    .select('version_index')
    .eq('node_id', nodeId)
    .eq('link_key', linkKey)
    .order('version_index', { ascending: false })
    .limit(1);
  if (maxErr) {
    console.error(`[db] appendSharpSentence max lookup failed node=${nodeId} link=${linkKey}:`, maxErr.message);
    throw new Error(`appendSharpSentence failed: ${maxErr.message}`);
  }
  const nextVersion = (last && last.length ? last[0].version_index : 0) + 1;
  const { data, error } = await client
    .from('fluency_sentence_bank')
    .insert({
      node_id: nodeId,
      link_key: linkKey,
      sharp_sentence: sharpSentence,
      cue,
      version_index: nextVersion,
      source_drill_session_id: sourceDrillSessionId,
    })
    .select('id, version_index')
    .single();
  if (error) {
    console.error(`[db] appendSharpSentence insert failed node=${nodeId} link=${linkKey}:`, error.message);
    throw new Error(`appendSharpSentence failed: ${error.message}`);
  }
  return { sentenceId: data.id, versionIndex: data.version_index };
}

// Returns the CURRENT sharp sentence per link for a node (the latest version of
// each link_key). Feeds TD1's first-message sharp-link bank + TD4's speed-round
// match. Returns [] if none. [{ linkKey, sharpSentence, versionIndex, createdAt }].
// v1: one current form per link. AUDIT: the rare "two equally-consolidated forms
// per link" case (TD3) would extend this to recent-N; deferred until TD4 needs it.
async function getSharpSentences({ nodeId }) {
  const client = getClient();
  if (!client || !nodeId) return [];
  const { data, error } = await client
    .from('fluency_sentence_bank')
    .select('link_key, sharp_sentence, cue, version_index, created_at')
    .eq('node_id', nodeId)
    .order('version_index', { ascending: false });
  if (error) {
    console.error(`[db] getSharpSentences failed node=${nodeId}:`, error.message);
    return [];
  }
  const seen = new Set();
  const out = [];
  for (const r of data || []) {
    if (seen.has(r.link_key)) continue; // version-desc → first seen per link = latest
    seen.add(r.link_key);
    out.push({
      linkKey: r.link_key,
      sharpSentence: r.sharp_sentence,
      cue: r.cue,
      versionIndex: r.version_index,
      createdAt: r.created_at,
    });
  }
  return out;
}

// Batch-fetch reps for a set of nodes (the queue read path — one query, not
// N+1). Returns flat rows ordered by time; the caller groups by node_id.
async function getFluencyRepsByNodeIds(nodeIds) {
  const client = getClient();
  if (!client || !Array.isArray(nodeIds) || nodeIds.length === 0) return [];
  const { data, error } = await client
    .from('fluency_reps')
    // `level` is selected because the escalation ladder (#324) partitions these
    // rows by grain. Without it EVERY row reads as NULL -> legacy leaf (094's
    // convention), a movement production never registers as having happened, and
    // the cumulative rung silently never opens. Additive for every other reader:
    // computeRetention folds created_at/outcome/assistance_level and ignores it.
    .select('id, node_id, assistance_level, latency_ms, outcome, created_at, level')
    .in('node_id', nodeIds)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[db] getFluencyRepsByNodeIds failed:', error.message);
    return [];
  }
  return data || [];
}

// -----------------------------------------------------------------------------
// getFluencySessionReps - the CUMULATIVE-SESSION ledger for one scope (#324).
//
// WHY THIS CANNOT REUSE getFluencyRepsByNodeIds: a session-grain rep is NODE-LESS
// by construction (migration 094 - a cumulative production spans every trunk and
// no node represents it), and that function filters `.in('node_id', ids)`. A
// node-less row can never match, so the span was invisible and the cumulative
// rung could not advance. Migration 094 anticipated exactly this: "#324
// certification will need its own reader rather than inheriting this one."
//
// Reads through 094's (scope_id, level, created_at) index. A handful of rows per
// learner per scope - one per span the learner has ever produced.
// AUDIT: span_end arrives NULL until migration 098 is applied. currentSpan
// requires a finite span_end, so an un-migrated deployment simply re-offers span
// 1-2 rather than advancing on a number it cannot read. Degrades, never skips.
// -----------------------------------------------------------------------------
async function getFluencySessionReps(scopeId) {
  const client = getClient();
  if (!client || !scopeId) return [];
  const { data, error } = await client
    .from('fluency_reps')
    .select('id, assistance_level, outcome, created_at, level, span_end')
    .eq('scope_id', scopeId)
    .eq('level', 'session')
    .order('created_at', { ascending: true });
  if (error) {
    // Fail-soft, matching every sibling read: a blip must not cost the learner
    // the turn. The cost of returning [] is a re-offered span, not a wrong one.
    console.error('[db] getFluencySessionReps failed:', error.message);
    return [];
  }
  return data || [];
}

// Batch-fetch speed-round items for a set of nodes (automaticity). Flat rows
// ordered by time; caller groups by node_id.
async function getFluencySpeedItemsByNodeIds(nodeIds) {
  const client = getClient();
  if (!client || !Array.isArray(nodeIds) || nodeIds.length === 0) return [];
  const { data, error } = await client
    .from('fluency_speed_items')
    .select('id, node_id, latency_ms, correct, created_at')
    .in('node_id', nodeIds)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[db] getFluencySpeedItemsByNodeIds failed:', error.message);
    return [];
  }
  return data || [];
}

// Batch-fetch the LATEST encoding trace per node — the drill's ground truth
// (verbatim_snippet = the learner's own words at build time, reasoning_trace =
// their why). The drill agent feeds these back as the nudge / release valve and
// reads them to set the scaffolding tier (agent_fluency_drill.md L69-96). The
// ABSENCE of this read path was the true root of shared-todo #124: nodes were
// fully traced, but the drill never loaded them, so every populated node drilled
// cold. Returns { [nodeId]: { verbatimSnippet, reasoningTrace, versionIndex } }.
// Mirrors getSharpSentences' version-desc first-seen-wins dedup.
async function getFluencyTracesByNodeIds(nodeIds) {
  const client = getClient();
  if (!client || !Array.isArray(nodeIds) || nodeIds.length === 0) return {};
  const { data, error } = await client
    .from('fluency_node_traces')
    .select('node_id, verbatim_snippet, reasoning_trace, version_index')
    .in('node_id', nodeIds)
    .order('version_index', { ascending: false }); // latest first (repair rewrites the trace)
  if (error) {
    // AUDIT: fail-soft — a trace-read hiccup must NOT kill the drill turn. The
    // agent degrades to cold-leaf tiering (worse, not broken). Mirrors reps/speed.
    console.error('[db] getFluencyTracesByNodeIds failed:', error.message);
    return {};
  }
  const out = {};
  for (const r of data || []) {
    if (out[r.node_id]) continue; // version-desc → first seen per node = the latest
    out[r.node_id] = {
      verbatimSnippet: r.verbatim_snippet,
      reasoningTrace: r.reasoning_trace,
      versionIndex: r.version_index,
    };
  }
  return out;
}


// ============================================================
// Courses feature (migration 016, 2026-05-28)
// ============================================================
// A course is a prof-owned container of preconfigured learning items
// (project + standalone templates) that students join with a code. This
// slice covers course creation + the dashboard list ("courses you manage
// or are enrolled in"). Enrollment, item config, and student-copy
// instantiation land in later slices.
//
// Scoping pattern mirrors projects: enumerations are user-scoped (a course
// is returned only if the user owns it OR is enrolled). owner_id is the
// "manager" relationship; course_enrollments is the "student/enrolled"
// relationship. A user can be both (prof previewing their own course).

function _courseRowToSummary(c) {
  return {
    id: c.id,
    title: c.title,
    description: c.description,
    joinCode: c.join_code,
    createdAt: c.created_at,
  };
}

// Insert a course owned by userId. joinCode must be pre-generated by the
// caller (server side, with collision-retry). Throws on error; the thrown
// error carries `.code` so the caller can detect a join_code unique
// violation (PG 23505) and retry with a fresh code.
async function createCourse({ userId, title, description, joinCode }) {
  const client = getClient();
  if (!client) throw new Error('createCourse requires Supabase to be configured');
  if (!userId || !title) {
    throw new Error('createCourse: userId and title required');
  }
  const { data, error } = await client
    .from('courses')
    .insert({
      owner_id: userId,
      title,
      description: description || null,
      join_code: joinCode || null,
    })
    .select('id, join_code, created_at')
    .single();
  if (error) {
    console.error(`[db] createCourse failed user=${userId}:`, error.message);
    const e = new Error(`createCourse failed: ${error.message}`);
    /** @type {any} */ (e).code = error.code;  // expose PG code (23505 = join_code collision) for caller retry
    throw e;
  }
  return { courseId: data.id, joinCode: data.join_code, createdAt: data.created_at };
}

// Returns courses the user OWNS (role 'manager') + courses they're ENROLLED
// in (role from the enrollment row). Deduped: a course you own AND are
// enrolled in (e.g. after previewing your own course) appears ONCE, as
// 'manager'. The owner_id / enrollment-user_id scoping is the security
// boundary — only courses linked to this user are ever returned. join_code
// is exposed only for managed courses (students don't need it). Returns
// null on error, [] on none.
// ✅ COLD-READ VERIFIED 2026-05-29 (owner + enrollment access-scoping)
async function listCoursesForUser(userId) {
  const client = getClient();
  if (!client || !userId) return null;

  // 1. Courses I own → role 'manager'.
  const { data: owned, error: ownedErr } = await client
    .from('courses')
    .select('id, title, description, join_code, created_at')
    .eq('owner_id', userId)
    .order('created_at', { ascending: false });
  if (ownedErr) {
    console.error(`[db] listCoursesForUser owned failed user=${userId}:`, ownedErr.message);
    return null;
  }

  // 2. My enrollment rows → course_ids + role.
  const { data: enrollments, error: enrErr } = await client
    .from('course_enrollments')
    .select('course_id, role')
    .eq('user_id', userId);
  if (enrErr) {
    console.error(`[db] listCoursesForUser enrollments failed user=${userId}:`, enrErr.message);
    return null;
  }

  const ownedIds = new Set((owned || []).map((c) => c.id));
  const byId = {};
  for (const c of owned || []) {
    byId[c.id] = { ..._courseRowToSummary(c), role: 'manager' };
  }

  // 3. Fetch enrolled courses I don't already own (dedupe: owned wins).
  const roleByCourse = {};
  for (const e of enrollments || []) roleByCourse[e.course_id] = e.role;
  const enrolledIds = (enrollments || [])
    .map((e) => e.course_id)
    .filter((id) => !ownedIds.has(id));

  if (enrolledIds.length > 0) {
    const { data: enrolledCourses, error: ecErr } = await client
      .from('courses')
      .select('id, title, description, join_code, created_at')
      .in('id', enrolledIds)
      .order('created_at', { ascending: false });
    if (ecErr) {
      console.error(`[db] listCoursesForUser enrolledCourses failed user=${userId}:`, ecErr.message);
      return null;
    }
    for (const c of enrolledCourses || []) {
      // Hide join_code from non-managers — only the owner needs it to share.
      byId[c.id] = { ..._courseRowToSummary(c), joinCode: null, role: roleByCourse[c.id] || 'student' };
    }
  }

  // Newest-first across the merged set (owned + enrolled).
  return Object.values(byId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

// Enroll the user in the course matching `code` (role 'student'). The code
// is normalized to uppercase before lookup — join codes are generated
// uppercase, and the join_code column is case-sensitive (text UNIQUE), so
// this lets a learner type 'abc' and still match 'ABC'. Idempotent: a
// second join of the same course is a no-op success (UNIQUE(course_id,
// user_id) → PG 23505 caught here). Owner joining their own course by code
// is a no-op (they already manage it; no student row created). Returns a
// {success, reason?} result object — does NOT throw on the expected paths.
// ✅ COLD-READ VERIFIED 2026-05-29 (join-by-code: case-norm + idempotency + owner-noop)
async function enrollByCode({ userId, code }) {
  const client = getClient();
  if (!client) throw new Error('enrollByCode requires Supabase to be configured');
  if (!userId || !code) return { success: false, reason: 'missing_args' };

  const cleanCode = code.trim().toUpperCase();
  const { data: course, error: findErr } = await client
    .from('courses')
    .select('id, title, owner_id')
    .eq('join_code', cleanCode)
    .maybeSingle();
  if (findErr) {
    console.error('[db] enrollByCode lookup failed:', findErr.message);
    return { success: false, reason: 'lookup_error' };
  }
  if (!course) return { success: false, reason: 'code_not_found' };

  // Owner joining their own course → no-op (already manages it).
  if (course.owner_id === userId) {
    return { success: true, courseId: course.id, title: course.title, alreadyManager: true };
  }

  const { error: enrErr } = await client
    .from('course_enrollments')
    .insert({ course_id: course.id, user_id: userId, role: 'student' });
  if (enrErr) {
    if (enrErr.code === '23505') {
      // Already enrolled — idempotent success.
      return { success: true, courseId: course.id, title: course.title, alreadyEnrolled: true };
    }
    console.error(`[db] enrollByCode insert failed user=${userId} course=${course.id}:`, enrErr.message);
    return { success: false, reason: 'enroll_error' };
  }
  return { success: true, courseId: course.id, title: course.title };
}

// ----- course items (templates) + course edit/delete (migration 016, slice 2) -----
// A course "item" is a projects row with is_template=true + course_id set +
// item_type ('project' | 'standalone'). Items are owned (user_id) by the
// course's prof. These helpers are called only AFTER requireCourseOwnership
// has verified the requester owns the course, so item-level queries scope by
// course_id (+ is_template guard) rather than re-checking user_id.

// Light owner-checked course load for the requireCourseOwnership middleware.
// Returns the course row or null (not-found OR not-owned — same, no leak).
// ✅ COLD-READ VERIFIED 2026-05-29 (owner-scoped course load for middleware)
async function getCourseForOwner(ownerId, courseId) {
  const client = getClient();
  if (!client || !ownerId || !courseId) return null;
  const { data, error } = await client
    .from('courses')
    .select('id, title, description, join_code, owner_id, created_at')
    .eq('id', courseId)
    .eq('owner_id', ownerId)        // LOAD-BEARING: ownership boundary
    .maybeSingle();
  if (error) {
    console.error(`[db] getCourseForOwner failed owner=${ownerId} course=${courseId}:`, error.message);
    return null;
  }
  return data || null;
}

// Items for a course, with a source-file count each. Owner already verified
// by the middleware, so scope is course_id + is_template only. Returns [] on
// none, null on error.
async function listCourseItems(courseId) {
  const client = getClient();
  if (!client || !courseId) return null;
  const { data: items, error } = await client
    .from('projects')
    .select('id, name, scope_description, item_type, unlock_at, master_gameplan, created_at')
    .eq('course_id', courseId)
    .eq('is_template', true)
    .order('created_at', { ascending: true });
  if (error) {
    console.error(`[db] listCourseItems failed course=${courseId}:`, error.message);
    return null;
  }
  if (!items || items.length === 0) return [];

  // Source-file counts in ONE query (avoid N+1).
  const itemIds = items.map((i) => i.id);
  const fileCountByItem = {};
  const { data: files } = await client
    .from('project_source_files')
    .select('project_id')
    .in('project_id', itemIds);
  for (const f of files || []) {
    fileCountByItem[f.project_id] = (fileCountByItem[f.project_id] || 0) + 1;
  }

  return items.map((i) => ({
    id: i.id,
    name: i.name,
    scopeDescription: i.scope_description,
    itemType: i.item_type,
    unlockAt: i.unlock_at,
    hasMasterGameplan: i.master_gameplan !== null,
    sourceFileCount: fileCountByItem[i.id] || 0,
    createdAt: i.created_at,
  }));
}

// Create a course item (template project) owned by the prof.
async function createCourseItem({ ownerId, courseId, name, itemType, scopeDescription, unlockAt }) {
  const client = getClient();
  if (!client) throw new Error('createCourseItem requires Supabase to be configured');
  if (!ownerId || !courseId || !name) {
    throw new Error('createCourseItem: ownerId, courseId, name required');
  }
  const type = itemType === 'standalone' ? 'standalone' : 'project';
  const { data, error } = await client
    .from('projects')
    .insert({
      user_id: ownerId,
      course_id: courseId,
      is_template: true,
      item_type: type,
      name,
      scope_description: scopeDescription || null,
      unlock_at: unlockAt || null,
    })
    .select('id, created_at')
    .single();
  if (error) {
    console.error(`[db] createCourseItem failed course=${courseId}:`, error.message);
    throw new Error(`createCourseItem failed: ${error.message}`);
  }
  return { itemId: data.id, createdAt: data.created_at };
}

// Update a course item. Whitelists name / scope_description / item_type /
// unlock_at. The .eq('is_template', true) guard is LOAD-BEARING: it makes it
// impossible for this course-item endpoint to mutate a student COPY (which is
// is_template=false), even if a copy's id were passed. Scoped to course_id so
// you can only edit items of the course the middleware verified.
// ✅ COLD-READ VERIFIED 2026-05-29 (is_template guard — no path to mutate a student copy)
async function updateCourseItem({ courseId, itemId, fields }) {
  const client = getClient();
  if (!client) throw new Error('updateCourseItem requires Supabase to be configured');
  if (!courseId || !itemId || !fields) {
    throw new Error('updateCourseItem: courseId, itemId, fields required');
  }
  const allowed = {};
  if (typeof fields.name === 'string') allowed.name = fields.name;
  if ('scopeDescription' in fields) allowed.scope_description = fields.scopeDescription;
  if (fields.itemType === 'project' || fields.itemType === 'standalone') allowed.item_type = fields.itemType;
  if ('unlockAt' in fields) allowed.unlock_at = fields.unlockAt;  // null clears it
  if (Object.keys(allowed).length === 0) {
    return { updated: false, reason: 'no_mutable_fields' };
  }
  const { data, error } = await client
    .from('projects')
    .update(allowed)
    .eq('id', itemId)
    .eq('course_id', courseId)      // scope to this course
    .eq('is_template', true)        // LOAD-BEARING: never touch a student copy
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] updateCourseItem failed course=${courseId} item=${itemId}:`, error.message);
    throw new Error(`updateCourseItem failed: ${error.message}`);
  }
  return { updated: !!data };
}

// Delete a course item (template). is_template guard ensures a student copy
// can never be deleted through this path. Source files cascade (FK).
// ✅ COLD-READ VERIFIED 2026-05-29 (is_template guard — no path to delete a student copy)
async function deleteCourseItem({ courseId, itemId }) {
  const client = getClient();
  if (!client) throw new Error('deleteCourseItem requires Supabase to be configured');
  if (!courseId || !itemId) throw new Error('deleteCourseItem: courseId, itemId required');
  const { data, error } = await client
    .from('projects')
    .delete()
    .eq('id', itemId)
    .eq('course_id', courseId)
    .eq('is_template', true)        // LOAD-BEARING: never delete a student copy
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] deleteCourseItem failed course=${courseId} item=${itemId}:`, error.message);
    throw new Error(`deleteCourseItem failed: ${error.message}`);
  }
  return { deleted: !!data };
}

// Template-sync: delete the student copies of `templateId` that have ZERO
// sessions. Idea: when the prof edits a template (fields or source files),
// any copy a student instantiated but never started gets nuked, so on next
// access the student's getOrCreateStudentCopy rebuilds a fresh copy from
// the new template state. Copies WITH sessions are left alone — they're
// the student's in-progress work and shouldn't churn mid-flight.
//
// Best-effort: failure to delete is logged but doesn't throw — the prof's
// edit shouldn't fail because of a sync side-effect. Returns
// { deletedCount } for observability.
async function deleteZeroSessionCopiesByTemplate(templateId) {
  const client = getClient();
  if (!client || !templateId) return { deletedCount: 0 };

  // 1. All copies of this template (composite index on (template_project_id,
  //    user_id) makes this cheap).
  const { data: copies, error: cErr } = await client
    .from('projects')
    .select('id')
    .eq('template_project_id', templateId)
    .eq('is_template', false);
  if (cErr) {
    console.error(`[db] deleteZeroSessionCopiesByTemplate list failed template=${templateId}:`, cErr.message);
    return { deletedCount: 0 };
  }
  if (!copies || copies.length === 0) return { deletedCount: 0 };

  const copyIds = copies.map((c) => c.id);

  // 2. Which of those copies have AT LEAST one session? Those we keep.
  const { data: sessRows, error: sErr } = await client
    .from('sessions')
    .select('project_id')
    .in('project_id', copyIds);
  if (sErr) {
    console.error(`[db] deleteZeroSessionCopiesByTemplate sessions failed template=${templateId}:`, sErr.message);
    return { deletedCount: 0 };
  }
  const startedSet = new Set((sessRows || []).map((s) => s.project_id));
  const idsToDelete = copyIds.filter((id) => !startedSet.has(id));
  if (idsToDelete.length === 0) return { deletedCount: 0 };

  // 3. Delete the zero-session copies. project_source_files cascade via the
  //    FK from migration 012; sessions don't apply (we already verified zero).
  const { error: dErr } = await client
    .from('projects')
    .delete()
    .in('id', idsToDelete);
  if (dErr) {
    console.error(`[db] deleteZeroSessionCopiesByTemplate delete failed template=${templateId}:`, dErr.message);
    return { deletedCount: 0 };
  }
  return { deletedCount: idsToDelete.length };
}

// Edit course metadata (title / description). Owner-scoped.
async function updateCourse({ ownerId, courseId, fields }) {
  const client = getClient();
  if (!client) throw new Error('updateCourse requires Supabase to be configured');
  if (!ownerId || !courseId || !fields) {
    throw new Error('updateCourse: ownerId, courseId, fields required');
  }
  const allowed = {};
  if (typeof fields.title === 'string') allowed.title = fields.title;
  if ('description' in fields) allowed.description = fields.description;
  if (Object.keys(allowed).length === 0) {
    return { updated: false, reason: 'no_mutable_fields' };
  }
  const { data, error } = await client
    .from('courses')
    .update(allowed)
    .eq('id', courseId)
    .eq('owner_id', ownerId)        // LOAD-BEARING: ownership boundary
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] updateCourse failed owner=${ownerId} course=${courseId}:`, error.message);
    throw new Error(`updateCourse failed: ${error.message}`);
  }
  return { updated: !!data };
}

// Delete a course. Template-cleanup ordering is LOAD-BEARING:
//   1. Delete template items FIRST (is_template=true), while course_id still
//      links them — this cascades their source files. Student copies
//      (is_template=false) are NOT matched, so they're untouched here.
//   2. Delete the course row. Enrollments cascade (FK); student copies'
//      course_id is SET NULL (FK), detaching them as personal projects so the
//      learner keeps their work + scoring history.
// ✅ COLD-READ VERIFIED 2026-05-29 (template-cleanup ordering preserves student work as review)
async function deleteCourse({ ownerId, courseId }) {
  const client = getClient();
  if (!client) throw new Error('deleteCourse requires Supabase to be configured');
  if (!ownerId || !courseId) throw new Error('deleteCourse: ownerId, courseId required');

  // 1. Template items first (cascades their source files).
  const { error: tErr } = await client
    .from('projects')
    .delete()
    .eq('course_id', courseId)
    .eq('is_template', true);
  if (tErr) {
    console.error(`[db] deleteCourse template cleanup failed course=${courseId}:`, tErr.message);
    throw new Error(`deleteCourse template cleanup failed: ${tErr.message}`);
  }

  // 2. The course row (owner-scoped). Enrollments cascade; copies detach.
  const { data, error } = await client
    .from('courses')
    .delete()
    .eq('id', courseId)
    .eq('owner_id', ownerId)        // LOAD-BEARING: ownership boundary
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] deleteCourse failed owner=${ownerId} course=${courseId}:`, error.message);
    throw new Error(`deleteCourse failed: ${error.message}`);
  }
  return { deleted: !!data };
}

// ----- student-copy instantiation + student view (migration 016, slice 3) -----
// When a student (or prof previewing) opens a course item, we lazily create a
// per-user COPY of the template projects row (is_template=false,
// template_project_id back-pointer, user_id=student, course_id linked back).
// Parsed source files are COPIED, not referenced — each student instance is
// self-contained (Taylor 2026-05-28 design call). Template drift after
// instantiation is accepted MVP behavior (re-sync pass deferred).

// Find an existing student copy of `templateProjectId` for `userId`, or create
// one (copying name / scope / item_type / master_gameplan / parsed source
// files). The composite index (template_project_id, user_id) makes the lookup
// O(1). Returns { copyId, created } on success or { copyId: null, reason } on
// missing-template. Throws on DB errors.
//
// Race note: not transactional. A double-click on Start could race-create two
// copies (the partial index isn't UNIQUE). The first-call-wins single-row
// behavior assumed elsewhere will need a UNIQUE constraint or upsert if this
// becomes user-visible. Logged in the slice plan as deferred hardening.
// ✅ COLD-READ VERIFIED 2026-05-29 (lazy instantiation: name/scope/type/master copied, sources copied by value, rollback on partial failure)
// The carve fields a student copy inherits from its course template. All or nothing, the
// same discipline setProjectDecomposeOutput writes them with: 'ready' is stamped only
// alongside a non-empty decomposition and its prose, so the copy can never read as
// decomposed while missing the decomposition itself.
function carveFromTemplate(template) {
  const ready = template.decompose_status === 'ready'
    && Array.isArray(template.master_decomposition) && template.master_decomposition.length > 0
    && typeof template.master_decomposed_source === 'string' && template.master_decomposed_source.length > 0;
  if (!ready) return {};
  return {
    master_decomposition: template.master_decomposition,
    master_decomposed_source: template.master_decomposed_source,
    ...(Array.isArray(template.master_decomposition_links) ? { master_decomposition_links: template.master_decomposition_links } : {}),
    decompose_status: 'ready',
    decompose_reason: null,
    decompose_attempts: 0,
    decompose_updated_at: new Date().toISOString(),
  };
}

async function getOrCreateStudentCopy({ userId, templateProjectId }) {
  const client = getClient();
  if (!client) throw new Error('getOrCreateStudentCopy requires Supabase to be configured');
  if (!userId || !templateProjectId) {
    throw new Error('getOrCreateStudentCopy: userId and templateProjectId required');
  }

  // 1. Already have a copy?
  const { data: existing, error: findErr } = await client
    .from('projects')
    .select('id')
    .eq('template_project_id', templateProjectId)
    .eq('user_id', userId)
    .maybeSingle();
  if (findErr) {
    console.error(
      `[db] getOrCreateStudentCopy find failed user=${userId} template=${templateProjectId}:`,
      findErr.message,
    );
    throw new Error(`getOrCreateStudentCopy find failed: ${findErr.message}`);
  }
  if (existing) return { copyId: existing.id, created: false };

  // 2. Load the template. is_template guard is defense-in-depth — the caller
  //    has already verified course access, but we don't want to copy a row
  //    that isn't actually a template (e.g. another student's copy id passed
  //    in by mistake).
  const { data: template, error: tErr } = await client
    .from('projects')
    .select('id, name, scope_description, item_type, master_gameplan, course_id, is_template, probe_opt_in, probe_material_id, decompose_status, master_decomposition, master_decomposition_links, master_decomposed_source')
    .eq('id', templateProjectId)
    .eq('is_template', true)
    .maybeSingle();
  if (tErr) {
    console.error(`[db] getOrCreateStudentCopy template load failed:`, tErr.message);
    throw new Error(`getOrCreateStudentCopy template load failed: ${tErr.message}`);
  }
  if (!template) return { copyId: null, reason: 'template_not_found' };

  // 3. Create the copy.
  const { data: copy, error: cErr } = await client
    .from('projects')
    .insert({
      user_id: userId,
      course_id: template.course_id,
      template_project_id: template.id,
      is_template: false,
      item_type: template.item_type,
      name: template.name,
      scope_description: template.scope_description,
      // Copy the master_gameplan if the prof pre-built one; null otherwise → A2
      // fills it on the student's session 1.
      master_gameplan: template.master_gameplan,
      // Inherit the professor's probe (migration 040, plan §2.6 / D3): the copy
      // points at the SAME probe_material_id (the prof's authoritative, published
      // answer key) and never decomposes its own. The first-session fork + the
      // whole-project gate resolve the copy's probe via this link. If the prof
      // hasn't published yet, the copy stays gated until they do.
      probe_opt_in: template.probe_opt_in,
      probe_material_id: template.probe_material_id,
      // REUSE THE TEMPLATE'S CARVE (L35, 2026-11-11). Without these the copy reads as
      // "has source, never decomposed", and the session-start gate kicked a fresh
      // decompose for every student — paid per student, and with different unit keys
      // than the template, so canonical_nodes (keyed by the template's node_key) could
      // never link. Copied only when the template's carve is actually ready: a copy of
      // a template still carving keeps status null and gets its own carve as before.
      ...carveFromTemplate(template),
    })
    .select('id')
    .single();
  if (cErr) {
    console.error(
      `[db] getOrCreateStudentCopy insert failed user=${userId} template=${templateProjectId}:`,
      cErr.message,
    );
    throw new Error(`getOrCreateStudentCopy insert failed: ${cErr.message}`);
  }

  // 4. Copy parsed source files (not references) so the student instance is
  //    self-contained. If the source copy fails, roll back the project copy
  //    so we don't leave a half-created student instance whose subsequent
  //    get-or-create calls would treat as a successful copy.
  const { data: srcFiles, error: sErr } = await client
    .from('project_source_files')
    .select('filename, mime_type, parsed_text')
    .eq('project_id', template.id);
  if (sErr) {
    await client.from('projects').delete().eq('id', copy.id);
    console.error(`[db] getOrCreateStudentCopy source load failed template=${template.id}:`, sErr.message);
    throw new Error(`getOrCreateStudentCopy source load failed: ${sErr.message}`);
  }
  if (srcFiles && srcFiles.length > 0) {
    const inserts = srcFiles.map((f) => ({
      project_id: copy.id,
      filename: f.filename,
      mime_type: f.mime_type,
      parsed_text: f.parsed_text,
    }));
    const { error: insErr } = await client.from('project_source_files').insert(inserts);
    if (insErr) {
      await client.from('projects').delete().eq('id', copy.id);
      console.error(`[db] getOrCreateStudentCopy source copy failed copy=${copy.id}:`, insErr.message);
      throw new Error(`getOrCreateStudentCopy source copy failed: ${insErr.message}`);
    }
  }

  return { copyId: copy.id, created: true };
}

// Light course load WITHOUT owner-scoping (caller verifies enrolled-OR-owner).
// Returns { id, title, description, owner_id, created_at } or null. Used by
// requireCourseAccess.
async function getCourseLight(courseId) {
  const client = getClient();
  if (!client || !courseId) return null;
  const { data, error } = await client
    .from('courses')
    .select('id, title, description, owner_id, created_at')
    .eq('id', courseId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getCourseLight failed course=${courseId}:`, error.message);
    return null;
  }
  return data || null;
}

// Is this user enrolled in this course?
async function isEnrolledIn(userId, courseId) {
  const client = getClient();
  if (!client || !userId || !courseId) return false;
  const { data, error } = await client
    .from('course_enrollments')
    .select('id')
    .eq('user_id', userId)
    .eq('course_id', courseId)
    .maybeSingle();
  if (error) {
    console.error(`[db] isEnrolledIn failed user=${userId} course=${courseId}:`, error.message);
    return false;
  }
  return !!data;
}

// Student-facing course view: course + items + per-user copy id. Frontend
// computes locked/unlocked from unlock_at + isOwner. The caller (endpoint)
// has already verified access (owner OR enrolled). Returns null on error.
async function getCourseStudentView(userId, courseId) {
  const client = getClient();
  if (!client || !userId || !courseId) return null;

  const course = await getCourseLight(courseId);
  if (!course) return null;

  const { data: templates, error: tErr } = await client
    .from('projects')
    .select('id, name, scope_description, item_type, unlock_at, created_at')
    .eq('course_id', courseId)
    .eq('is_template', true)
    .order('created_at', { ascending: true });
  if (tErr) {
    console.error(`[db] getCourseStudentView templates failed course=${courseId}:`, tErr.message);
    return null;
  }

  // Per-user copy lookup, one query.
  let copyByTemplate = {};
  if (templates && templates.length > 0) {
    const templateIds = templates.map((t) => t.id);
    const { data: copies, error: copErr } = await client
      .from('projects')
      .select('id, template_project_id')
      .eq('user_id', userId)
      .in('template_project_id', templateIds);
    if (copErr) {
      console.error(`[db] getCourseStudentView copies failed user=${userId}:`, copErr.message);
    } else {
      for (const c of copies || []) copyByTemplate[c.template_project_id] = c.id;
    }
  }

  return {
    id: course.id,
    title: course.title,
    description: course.description,
    isOwner: course.owner_id === userId,
    items: (templates || []).map((t) => ({
      id: t.id,
      name: t.name,
      scopeDescription: t.scope_description,
      itemType: t.item_type,
      unlockAt: t.unlock_at,
      copyId: copyByTemplate[t.id] || null,
    })),
  };
}

// A course's PUBLISHED probes, for the student's home screen (handoff 2026-11-11, §2).
// Only id + title: the payload (answer key) never leaves the server on this path.
// Returns [] on error — the caller shows the course's projects without its probe
// rather than failing the whole view.
async function listPublishedCourseProbes(courseId) {
  const client = getClient();
  if (!client || !courseId) return [];
  const { data, error } = await client
    .from('probe_materials')
    .select('material_id, title, created_at')
    .eq('course_id', courseId)
    .eq('payload_status', 'published')
    .order('created_at', { ascending: true });
  if (error) {
    console.error(`[db] listPublishedCourseProbes failed course=${courseId}:`, error.message);
    return [];
  }
  return (data || []).map((r) => ({ materialId: r.material_id, title: r.title }));
}

// Scoped template-item load for the /start endpoint. is_template + course_id
// guards are LOAD-BEARING: a student copy id (is_template=false) or another
// course's item id must NOT match. Returns the row or null.
// ✅ COLD-READ VERIFIED 2026-05-29 (course_id + is_template guards reject student-copy ids)
async function getCourseTemplateItem(courseId, itemId) {
  const client = getClient();
  if (!client || !courseId || !itemId) return null;
  const { data, error } = await client
    .from('projects')
    .select('id, course_id, unlock_at, item_type, is_template')
    .eq('id', itemId)
    .eq('course_id', courseId)
    .eq('is_template', true)
    .maybeSingle();
  if (error) {
    console.error(`[db] getCourseTemplateItem failed course=${courseId} item=${itemId}:`, error.message);
    return null;
  }
  return data || null;
}

// ---------------------------------------------
// Probe experiment helpers (migration 019)
// ---------------------------------------------
// Read the cohort tag for a user. NULL = not in any cohort (main flow);
// non-null routes the chat handler to the variant flow per the isolation
// discipline in probe_taste_first_design.md. Returns null on missing
// userId / DB disabled / error — the chat handler treats null as "not in
// a cohort" and falls through to the existing main path, so a transient
// DB error fails safe to the main flow rather than breaking it.
async function getCohortForUser(userId) {
  const client = getClient();
  if (!client || !userId) return null;
  const { data, error } = await client
    .from('profiles')
    .select('experiment_cohort')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getCohortForUser failed user=${userId}:`, error.message);
    return null;
  }
  return data ? data.experiment_cohort : null;
}

// Log a funnel event for a cohort participant. Fire-and-forget pattern:
// returns null on any failure (DB disabled, missing required field, insert
// error) rather than throwing — telemetry must not break the user flow.
// 'paid' is intentionally NOT in the allowed event_types (see migration
// 019 CHECK constraint); Stripe webhook is the source of truth for paid.
async function recordExperimentEvent({ userId, cohort, eventType, sessionId = null, metadata = null }) {
  const client = getClient();
  if (!client) return null;
  if (!userId || !cohort || !eventType) {
    console.error(`[db] recordExperimentEvent missing field user=${!!userId} cohort=${!!cohort} type=${!!eventType}`);
    return null;
  }
  const { data, error } = await client
    .from('experiment_events')
    .insert({
      user_id: userId,
      cohort,
      event_type: eventType,
      session_id: sessionId,
      metadata: metadata || null,
    })
    .select('id, created_at')
    .single();
  if (error) {
    console.error(`[db] recordExperimentEvent failed user=${userId} cohort=${cohort} type=${eventType}:`, error.message);
    return null;
  }
  return data;
}

// Persist the structured Probe report on a session. Load-bearing for the
// taste-first flow: Agent 3 single-gap mode reads this to know which gap
// to target, and the frontend renders it as the gap-list display. Throws
// on error — a missing Probe report means the taste session can't run, so
// silent persistence failure would corrupt the flow.
async function setProbeReport(sessionId, report) {
  const client = getClient();
  if (!client) throw new Error('setProbeReport requires Supabase to be configured');
  if (!sessionId || !report) {
    throw new Error('setProbeReport: sessionId and report required');
  }
  const { error } = await client
    .from('sessions')
    .update({ probe_report: report })
    .eq('session_id', sessionId);
  if (error) {
    console.error(`[db] setProbeReport failed session=${sessionId}:`, error.message);
    throw new Error(`setProbeReport failed: ${error.message}`);
  }
  return true;
}

// Read the structured Probe report for a session. Returns the JSONB value
// (whatever shape Scott's prompt produces, currently expected to include
// a `gaps` array per probe_taste_first_design.md). Returns null on
// missing sessionId / DB disabled / error / no report stored — callers
// treat null as "no Probe report available" and handle accordingly.
async function getProbeReport(sessionId) {
  const client = getClient();
  if (!client || !sessionId) return null;
  const { data, error } = await client
    .from('sessions')
    .select('probe_report')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getProbeReport failed session=${sessionId}:`, error.message);
    return null;
  }
  return data ? data.probe_report : null;
}

// ---------------------------------------------
// Seeded session / paid-project (migration 026 + the seed RPC)
// ---------------------------------------------

// Most-recent session OWNED BY userId that carries a Probe gap-map.
// The user_id filter is the PRIVACY BOUNDARY (spec AC1 — a learner can never
// seed from another user's probe). "Has a gap-map" = probe_report present.
// Returns the row { session_id, title, probe_report } or null.


// Returns the session_id of the caller's MOST-RECENT probe that has a report.
// why: .eq('user_id') is the ownership boundary (AC1 — never another user's probe).
// returns: { session_id } or null. No probe → null (the endpoint maps null → 422;
//          this never throws). The RPC re-reads probe_report (gaps + topic) itself,
//          so we only need the id here.
async function getMostRecentProbeWithGaps(userId) {
  const client = getClient();
  if (!client || !userId) return null;
  const { data, error } = await client
    .from('sessions')
    .select('session_id')
    .eq('user_id', userId)                 // <- ownership boundary (AC1)
    // A report exists in EITHER shape: probe_report (the old probe) or
    // probe_student_report (probe v2, the pilot's probe). v2 never writes
    // probe_report, so filtering on it alone made every v2 report "have no gaps"
    // and the create-a-project button always 422'd (pilot walk 2026-09-29).
    .or('probe_report.not.is.null,probe_student_report.not.is.null')
    // CM-18 (#164 item 16): a practice interview is never picked as "newest"; it seeds
    // a project only when its review names it by session id. NULL = a pre-lock
    // Gap-Finder row, so it stays in (neq alone would drop it).
    .or('pedagogy.is.null,pedagogy.neq.challenge')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error(`[db] getMostRecentProbeWithGaps failed user=${userId}:`, error.message);
    return null;
  }
  return data || null;
}

// ONE SPECIFIC probe of the caller's, by session_id — the read behind the
// "create a project from these gaps" button on a probe report (2026-09-19).
//
// WHY THIS EXISTS RATHER THAN REUSING THE MOST-RECENT READ ABOVE: the button
// sits underneath a report the learner is looking at, and that is not always
// their newest probe. Seeding from "most recent" there produces a real, correct
// project about the WRONG TOPIC — no error, no log, nothing the learner can see
// is wrong until they start reading. Taylor ruled the id gets passed
// explicitly (2026-09-19).
//
// Same two filters as getMostRecentProbeWithGaps, and they do the same jobs:
// .eq('user_id') is the ownership boundary (spec AC1 — never another user's
// probe), and probe_report present is what "has a gap-map" means.
//
// AUDIT: a probe that exists but belongs to someone else and a probe that does
// not exist BOTH return null, deliberately. The caller maps null to the same
// 422 no_probe_data it already returns for "you have no probes", so the
// endpoint cannot be used to discover whether a session id is real.
async function getOwnedProbeWithGaps(userId, sessionId) {
  const client = getClient();
  if (!client || !userId || !sessionId) return null;
  const { data, error } = await client
    .from('sessions')
    .select('session_id')
    .eq('user_id', userId)                 // <- ownership boundary (AC1)
    .eq('session_id', sessionId)
    // Either report shape — see getMostRecentProbeWithGaps. AUDIT: the RPC names
    // the project from probe_report.topic, so a v2-seeded project falls back to
    // "Your Summit project" until the RPC learns the v2 shape.
    .or('probe_report.not.is.null,probe_student_report.not.is.null')
    .maybeSingle();
  if (error) {
    console.error(`[db] getOwnedProbeWithGaps failed user=${userId} session=${sessionId}:`, error.message);
    return null;
  }
  return data || null;
}

// What a seeded project carries over from its probe (L24, 2026-09-30): the
// learner-facing report + gap classes (→ the findings memory the design path
// reads) and the material's TITLE (→ the project name). Returns
// { userId, studentReport, gapClasses, materialTitle } or null.
//
// FIREWALL: never probe_prof_report, never probe_payload, never source_text. The
// material is usually a professor's exam owned by ANOTHER account — its text in a
// learner's project would hand the tutor the questions. The title is already shown
// to the learner on the probe screen, so it discloses nothing new.
// AUDIT: userId is returned so the caller can re-check ownership; this read is not
// owner-scoped itself because the material belongs to someone else.
async function getProbeCarryForSeed(sessionId) {
  const client = getClient();
  if (!client || !sessionId) return null;
  const { data, error } = await client
    .from('sessions')
    // probe_principle_gaps is read for its learner-facing NAMES only — they label the
    // gap-class lines (see below). It is the student-safe score list, not the payload.
    .select('user_id, probe_student_report, probe_gap_classes, probe_principle_gaps, material_id, pedagogy')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error) throw new Error(`getProbeCarryForSeed failed: ${error.message}`);
  // CM-18: only an interview reads sessions.evidence (migration 112), in its own query,
  // so every Gap-Finder seed keeps working on a database the migration hasn't reached.
  let evidence = null;
  if (data && data.pedagogy === 'challenge') {
    const { data: ev, error: evErr } = await client.from('sessions').select('evidence').eq('session_id', sessionId).maybeSingle();
    if (evErr) throw new Error(`getProbeCarryForSeed evidence read failed: ${evErr.message}`);
    evidence = (ev && ev.evidence) || null;
  }
  if (!data) return null;
  let materialTitle = null;
  if (data.material_id) {
    const { data: mat, error: mErr } = await client
      .from('probe_materials')
      .select('title')
      .eq('material_id', data.material_id)
      .maybeSingle();
    // A missing title only costs the rename — never fail the carry over it.
    if (mErr) console.error(`[db] getProbeCarryForSeed title read failed material=${data.material_id}:`, mErr.message);
    materialTitle = (mat && typeof mat.title === 'string' && mat.title.trim()) || null;
  }
  // LABELS (intent-check 2026-09-30): the course path labels each gap class from the
  // payload's principle_hierarchy (lib/probe-v2.js:337), because a bare id is opaque
  // to the Architect (Taylor 2026-07-28). The payload is off-limits here, so the label
  // comes from the stored gap NAMES the learner already saw on their report.
  // No match → label null → buildProbeMemoryText falls back to the bare id.
  const nameById = new Map(
    (Array.isArray(data.probe_principle_gaps) ? data.probe_principle_gaps : [])
      .filter((g) => g && typeof g.principle_id === 'string' && typeof g.name === 'string')
      .map((g) => [g.principle_id, g.name]),
  );
  const gapClasses = Array.isArray(data.probe_gap_classes)
    ? data.probe_gap_classes.map((g) => ({ ...g, label: (g && nameById.get(g.principle_id)) || null }))
    : null;
  return {
    userId: data.user_id,
    studentReport: data.probe_student_report ?? null,
    gapClasses,
    materialTitle,
    // CM-18: an interview carries its evidence record, not Gap-Finder prose.
    pedagogy: data.pedagogy ?? 'gapfinder',
    evidence,
  };
}

// Atomically create a paid Project seeded from a probe (spec AC1 / AC-F8).
// Wraps the seed_project_from_probe RPC: one transaction → atomic, and the
// idx_projects_seeded_from UNIQUE index makes a double-call find-or-return
// ONE project. Returns { projectId, sessionId, topic }.
// AUDIT: the RPC ships in a follow-up migration — TODO(topic-source): sessions
// has no `topic` column; the project name/topic source is an open decision.


//
async function seedProjectFromProbe(userId, probeSessionId) {
  const client = getClient();
  if (!client) throw new Error('seedProjectFromProbe requires Supabase to be configured');
  const { data, error } = await client.rpc('seed_project_from_probe', {
    p_user_id: userId,
    p_probe_session_id: probeSessionId,
  });
  if (error) {
    console.error(`[db] seedProjectFromProbe failed user=${userId} probe=${probeSessionId}:`, error.message);
    throw new Error(`seedProjectFromProbe failed: ${error.message}`);
  }
  const row = Array.isArray(data) ? data[0] : data;
  return { projectId: row.project_id, sessionId: row.session_id, topic: row.topic };
}

// ---------------------------------------------
// Cohort routing helpers (migration 020)
// ---------------------------------------------
// Read the metadata JSONB for a bypass code. Returns null on code not
// found / no metadata / DB disabled / error. Used by /api/redeem-code's
// post-success hook to check for a `cohort` tag and, if present, copy it
// to profiles.experiment_cohort via setExperimentCohort. Normalizes the
// code the same way atomicRedeemCode does (trim + uppercase) so the
// lookup matches the row the RPC just redeemed.
async function getBypassCodeMetadata(code) {
  const client = getClient();
  if (!client || !code) return null;
  const cleanCode = code.trim().toUpperCase();
  const { data, error } = await client
    .from('bypass_codes')
    .select('metadata')
    .eq('code', cleanCode)
    .maybeSingle();
  if (error) {
    console.error(`[db] getBypassCodeMetadata failed code=${cleanCode}:`, error.message);
    return null;
  }
  return data ? data.metadata : null;
}

// Write the experiment_cohort tag on a profile (migration 019 column).
// Throws on error — the cohort tag controls flow routing at session
// start, so silent persistence failure would leave the user in the main
// flow despite the redemption intending to enroll them. /api/redeem-code
// catches and logs (best-effort post-success), other callers may want to
// propagate.
async function setExperimentCohort(userId, cohort) {
  const client = getClient();
  if (!client) throw new Error('setExperimentCohort requires Supabase to be configured');
  if (!userId || !cohort) throw new Error('setExperimentCohort: userId and cohort required');
  const { error } = await client
    .from('profiles')
    .update({ experiment_cohort: cohort })
    .eq('user_id', userId);
  if (error) {
    console.error(`[db] setExperimentCohort failed user=${userId} cohort=${cohort}:`, error.message);
    throw new Error(`setExperimentCohort failed: ${error.message}`);
  }
  return true;
}

// ============================================================
// Probe v2 bridge helpers (migration 028) — the db side of
// lib/probe-v2.js runScoringTrigger's injected deps. The SQL-level guarantees
// (idempotency / ownership / lease) live in the atomic_begin_scoring RPC; these
// are thin wrappers. Naming is probe-namespaced; the handler maps them onto the
// generic dep names (beginScoring, persistReports, setIncomplete, ...).
// ============================================================

// Claim scoring for a session (idempotent, owner-scoped, lease-recoverable —
// all enforced in the RPC's WHERE). Returns TRUE iff THIS call won the claim.
// ── Per-principle probe counter (migration 076, feedback 47) ──────────────
// Read/write sessions.probe_state.
// Shape: {principle_id, probes, established, seen, updated_at}.
//   `seen` — the principle ids this scan has VISITED — was added 2026-08-20 for the
//   session screen's stepper rail (lib/probe-spine.js). Additive to the same JSONB
//   blob, so no migration; rows written before that date simply have no `seen` and
//   the rail shows them no checkmarks rather than inferring any.
//   NOTE: migration 076's COMMENT ON COLUMN still describes the original three-key
//   shape. Stale text, not a stale column — the blob is schemaless.
// FAIL-SOFT BOTH WAYS: a read error returns null and a write error is swallowed.
// The counter exists to make the scan stop over-probing; if it breaks, the scan
// must still run — a learner never loses a session because a counter failed.
// AUDIT: that fail-soft is also the risk. A persistently failing write means the
// count never rises and the cap never arrives, silently restoring today's
// behaviour with no error anywhere. The console.error is the only signal.
async function getProbeState(sessionId) {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('sessions').select('probe_state').eq('session_id', sessionId).single();
  if (error) { console.error(`[db] getProbeState failed ${sessionId}: ${error.message}`); return null; }
  return (data && data.probe_state) || null;
}

async function saveProbeState(sessionId, state) {
  const client = getClient();
  if (!client) return false;
  const { error } = await client
    .from('sessions').update({ probe_state: state }).eq('session_id', sessionId);
  if (error) { console.error(`[db] saveProbeState failed ${sessionId}: ${error.message}`); return false; }
  return true;
}

async function beginScoring(sessionId, userId, endId) {
  const client = getClient();
  if (!client) throw new Error('beginScoring requires Supabase to be configured');
  const { data, error } = await client.rpc('atomic_begin_scoring', {
    p_session_id: sessionId,
    p_user_id: userId,
    p_end_id: endId,
  });
  if (error) throw new Error(`beginScoring failed: ${error.message}`);
  return data === true;
}

// FIREWALL: persist the two reports to SEPARATE columns and complete the
// session. One UPDATE writes reports + phase + completion + scored_at.
// Item 7 (migration 120): store one Session Review on its session. NEVER throws — the review is an
// extra beside a report the learner already has, so a missing column (migration not run) or a write
// error is logged and returns false.
async function saveSessionReview(sessionId, review) {
  try {
    const client = getClient();
    if (!client || !sessionId || !review) return false;
    const { error } = await client.from('sessions').update({ session_review: review }).eq('session_id', sessionId);
    if (error) { console.error(`[db] saveSessionReview failed session=${sessionId}:`, error.message); return false; }
    return true;
  } catch (err) {
    console.error(`[db] saveSessionReview threw session=${sessionId}:`, err && err.message);
    return false;
  }
}

// ============================================================
// Coding review (migration 122, batch 2026-11-27). One row per coding-review probe
// session. Written ONLY through lib/coding-review acceptUpload, which has already
// checked the recording, the code and the moves line up.
// THROWS on a database error (unlike saveSessionReview): a student's upload that
// silently failed to store would show "uploaded" and then vanish.
// AUDIT: recording_gz_b64 still carries the recorder's full file path (the computer
// username) inside its events. getCodeReview never returns it; read it only for a re-cut.
// ============================================================
async function saveCodeReviewUpload(row) {
  const client = getClient();
  if (!client) throw new Error('saveCodeReviewUpload requires Supabase to be configured');
  const { error } = await client
    .from('probe_code_reviews')
    .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'session_id' });
  if (error) throw new Error(`saveCodeReviewUpload: ${error.message}`);
  return true;
}

// Store the written review (or a { failed } marker) on the session's row. THROWS on a
// database error (reviewUpload catches it and logs).
async function saveCodeReviewResult(sessionId, review) {
  const client = getClient();
  if (!client) throw new Error('saveCodeReviewResult requires Supabase to be configured');
  const { error } = await client
    .from('probe_code_reviews')
    .update({ review, updated_at: new Date().toISOString() })
    .eq('session_id', sessionId);
  if (error) throw new Error(`saveCodeReviewResult: ${error.message}`);
  return true;
}

// The row WITHOUT the raw recording, or null. THROWS on a database error.
async function getCodeReview(sessionId) {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('probe_code_reviews')
    .select('session_id, file_name, code, recording_sha256, recording_bytes, duration_ms, moves, focus, review, created_at, updated_at')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error) throw new Error(`getCodeReview: ${error.message}`);
  return data || null;
}

async function persistProbeReports(sessionId, { student, prof, principleGaps, lectureScore, gapClasses, headline, evidence }) {
  const client = getClient();
  if (!client) throw new Error('persistProbeReports requires Supabase to be configured');
  // Migration 112 (CM-08). The ONLY writer of sessions.evidence, gated by the shared
  // envelope check (#136): a fifth status never reaches a consumer. Named in the update
  // ONLY when a grader returned one, so Gap-Finder's writes never touch the column and
  // keep working on a database the migration hasn't reached yet.
  const evidenceField = evidence != null ? { evidence: checkEvidence(evidence) } : {};
  const { error } = await client
    .from('sessions')
    .update({
      ...evidenceField,
      probe_student_report: student,
      probe_prof_report: prof,
      probe_principle_gaps: principleGaps ?? null,    // [{principle_id, score}] → class mean-score map
      probe_lecture_score: lectureScore ?? null,      // rollup 0-100; NULL until shared-todo #51 lands
      // Migration 088. The arrival screen's opening sentence. Trimmed, never
      // rejected: an over-long headline is a cosmetic overrun, and failing the
      // close path over one would cost the learner the entire report. A blank or
      // whitespace-only string stores as NULL so "emitted nothing" and "emitted
      // an empty string" land on the same fallback.
      probe_headline: (typeof headline === 'string' && headline.trim())
        ? headline.trim().slice(0, 300)
        : null,
      // Migration 078. The Scorer has been emitting these all along off the tool
      // schema alone (agent_scorer.md never mentions the field) and they were
      // reaching a durable home ONLY for project-bound probes, via the onScored
      // hook's memory line. A standalone scan dropped them. NULL when the Scorer
      // emitted none — never [], so "no classification" and "classified nothing"
      // stay distinguishable.
      probe_gap_classes: (Array.isArray(gapClasses) && gapClasses.length) ? gapClasses : null,
      phase: 'probe_v2_report',
      probe_completion: 'complete',
      probe_scored_at: new Date().toISOString(),
    })
    .eq('session_id', sessionId);
  if (error) throw new Error(`persistProbeReports failed: ${error.message}`);
}

// Migration 081. The scan's closing transfer problem + the learner's answer.
// NEVER throws: a failure to pose falls back to scoring immediately, which is
// exactly today's probe. Returns false so the caller can take that path.
//
// AUDIT: the stored object carries the Decomposer's ANSWER KEY. It is read
// server-side by the Scorer and must never be handed to a client — the transfer
// endpoint returns only the `problem` string.
async function setProbeTransfer(sessionId, patch) {
  try {
    const client = getClient();
    if (!client) return false;
    // Read-modify-write: the pose writes the problem, the answer write adds the
    // learner's text. Two separate calls, seconds to minutes apart, so a blind
    // overwrite would drop the problem when the answer lands.
    const { data, error: readErr } = await client
      .from('sessions').select('probe_transfer').eq('session_id', sessionId).maybeSingle();
    if (readErr) {
      console.error(`[setProbeTransfer] read session=${sessionId} failed:`, readErr.message);
      return false;
    }
    const merged = { ...(data && data.probe_transfer ? data.probe_transfer : {}), ...patch };
    const { error } = await client
      .from('sessions').update({ probe_transfer: merged }).eq('session_id', sessionId);
    if (error) {
      console.error(`[setProbeTransfer] write session=${sessionId} failed:`, error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[setProbeTransfer] session=${sessionId} threw:`, err && err.message);
    return false;
  }
}

// Server-side read of the transfer block (problem + key + answer). Never exposed
// through the student result endpoint. Fail-soft: null reads as "no close ran".
async function getProbeTransfer(sessionId) {
  try {
    const client = getClient();
    if (!client) return null;
    const { data, error } = await client
      .from('sessions').select('probe_transfer').eq('session_id', sessionId).maybeSingle();
    if (error) {
      console.error(`[getProbeTransfer] session=${sessionId} failed:`, error.message);
      return null;
    }
    return (data && data.probe_transfer) || null;
  } catch (err) {
    console.error(`[getProbeTransfer] session=${sessionId} threw:`, err && err.message);
    return null;
  }
}

// Migration 080. Misconception cards, written in a SEPARATE update AFTER the
// reports are already committed, and NEVER throwing by contract.
//
// The separation is the whole point: cards are an enhancement to a report the
// learner has already earned. A missing column (migration not yet applied), a
// matcher failure, or any transport error must cost them the cards and nothing
// else. Contrast persistProbeReports above, which throws — there, a failed write
// means the report itself is lost and "results delayed" is the honest answer.
async function persistProbeCards(sessionId, cards) {
  try {
    const client = getClient();
    if (!client) return false;
    // [] is stored as NULL so "no cards" and "cards not computed" stay the same
    // thing to a reader — neither asserts anything about the learner.
    const value = Array.isArray(cards) && cards.length ? cards : null;
    const { error } = await client
      .from('sessions')
      .update({ probe_cards: value })
      .eq('session_id', sessionId);
    if (error) {
      console.error(`[persistProbeCards] session=${sessionId} failed:`, error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[persistProbeCards] session=${sessionId} threw:`, err && err.message);
    return false;
  }
}

// -----------------------------------------------------------------------------
// Deterministic Fluency drill turn state (shared-todo #283, migration 082).
//
// The rebuilt drill is a state machine, so "which node is pinned and what is
// owed" has to survive between requests. It lives in one jsonb blob on the drill's
// own sessions row (minted by mintFluencyDrillSession).
//
// BOTH helpers are FAIL-SOFT by contract — they log and return rather than throw.
// The blob is scratch: fluency_reps is the durable ledger, and the machine's
// hydrate() folds null / partial / corrupt to the same fresh start. A drill must
// never 500 because its bookmark could not be read. (The 080 posture, not 078's.)
// -----------------------------------------------------------------------------
async function getFluencyDrillState(sessionId) {
  try {
    const client = getClient();
    if (!client) return null;
    const { data, error } = await client
      .from('sessions')
      .select('fluency_drill_state')
      .eq('session_id', sessionId)
      .maybeSingle();
    if (error) {
      console.error(`[getFluencyDrillState] session=${sessionId} failed:`, error.message);
      return null;
    }
    return (data && data.fluency_drill_state) || null;
  } catch (err) {
    console.error(`[getFluencyDrillState] session=${sessionId} threw:`, err && err.message);
    return null;
  }
}

async function setFluencyDrillState(sessionId, state) {
  try {
    const client = getClient();
    if (!client) return false;
    const { error } = await client
      .from('sessions')
      .update({ fluency_drill_state: state || null })
      .eq('session_id', sessionId);
    if (error) {
      // AUDIT: the most likely cause is migration 082 not applied. The drill keeps
      // working but loses its place every turn (re-asks node 1 forever), so this
      // line is the ONLY signal that the column is missing — do not downgrade it.
      console.error(`[setFluencyDrillState] session=${sessionId} failed:`, error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[setFluencyDrillState] session=${sessionId} threw:`, err && err.message);
    return false;
  }
}

// ----- pending re-carve requests (#276 item 6, migration 085) -----
//
// Park an element-defect re-carve request for the Decomposer. MERGES by unitId:
// two sessions reporting the same bad node are ONE request, because the Decomposer
// re-cuts a principle's whole element set — asking twice would spend the re-carve
// attempt cap twice on identical work.
//
// FIRE-AND-FORGET by contract. It runs on the close path, where the learner is
// finishing a session, and nothing about a diagnostic note may endanger that. A
// missing migration costs the report, never the close.
async function appendPendingRecarveRequests(projectId, requests) {
  try {
    const client = getClient();
    if (!client || !projectId) return false;
    const incoming = Array.isArray(requests) ? requests.filter((r) => r && r.unitId) : [];
    if (!incoming.length) return false;

    const { data, error: readErr } = await client
      .from('projects')
      .select('pending_recarve_requests')
      .eq('id', projectId)
      .maybeSingle();
    if (readErr) {
      console.error(`[appendPendingRecarveRequests] read project=${projectId} failed:`, readErr.message);
      return false;
    }
    const existing = (data && Array.isArray(data.pending_recarve_requests))
      ? data.pending_recarve_requests : [];

    // Merge on unitId, keeping the EXISTING entry. It already carries the attempt
    // count, and letting a fresh report reset that would uncap the retry — the same
    // reason attempts live in the row rather than being recounted at call time.
    const byUnit = new Map(existing.filter((r) => r && r.unitId).map((r) => [r.unitId, r]));
    let added = 0;
    for (const r of incoming) {
      if (byUnit.has(r.unitId)) continue;
      byUnit.set(r.unitId, { ...r, requestedAt: new Date().toISOString(), attempts: 0 });
      added += 1;
    }
    if (!added) return false;   // nothing new — skip the write entirely

    const { error } = await client
      .from('projects')
      .update({ pending_recarve_requests: Array.from(byUnit.values()) })
      .eq('id', projectId);
    if (error) {
      console.error(`[appendPendingRecarveRequests] project=${projectId} failed:`, error.message);
      return false;
    }
    console.log(`[recarve-pending] project=${projectId} +${added} (total ${byUnit.size})`);
    return true;
  } catch (err) {
    console.error(`[appendPendingRecarveRequests] project=${projectId} threw:`, err && err.message);
    return false;
  }
}

// Update ONLY the decomposition (+ links) — used by the re-carve drain (#276 item 6).
//
// Deliberately NOT setProjectDecomposeOutput: that one REQUIRES non-empty prose,
// because it exists for a fresh carve where prose and decomposition land atomically
// or neither does. A re-carve grafts one node into an existing carve and does not
// touch `master_decomposed_source` at all, so routing it through that helper would
// throw on every single drain — or, worse, force the drain to read the prose back
// and rewrite it, which is a chance to clobber prose it never meant to author.
async function updateProjectDecomposition(projectId, { decomposition, links }) {
  const client = getClient();
  if (!client) throw new Error('updateProjectDecomposition requires Supabase to be configured');
  if (!projectId || !Array.isArray(decomposition) || decomposition.length === 0) {
    throw new Error('updateProjectDecomposition: projectId and non-empty decomposition[] required');
  }
  const { data, error } = await client
    .from('projects')
    .update({
      master_decomposition: decomposition,
      ...(Array.isArray(links) ? { master_decomposition_links: links } : {}),
    })
    .eq('id', projectId)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`[db] updateProjectDecomposition failed project=${projectId}:`, error.message);
    throw new Error(`updateProjectDecomposition failed: ${error.message}`);
  }
  if (!data) throw new Error(`updateProjectDecomposition: project ${projectId} not found`);
  return { updated: true };
}

// REPLACE the pending list wholesale. The DRAIN owns this call: it has just
// decided per request whether that entry survives (met, out of scope, exhausted, or
// still owed), so appending would resurrect exactly the ones it dropped.
// Fail-soft like its siblings — a failed write leaves the old list, and the next
// drain simply re-does the work.
async function setPendingRecarveRequests(projectId, requests) {
  try {
    const client = getClient();
    if (!client || !projectId) return false;
    const value = Array.isArray(requests) && requests.length ? requests : null;
    const { error } = await client
      .from('projects')
      .update({ pending_recarve_requests: value })
      .eq('id', projectId);
    if (error) {
      console.error(`[setPendingRecarveRequests] project=${projectId} failed:`, error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[setPendingRecarveRequests] project=${projectId} threw:`, err && err.message);
    return false;
  }
}

async function getPendingRecarveRequests(projectId) {
  try {
    const client = getClient();
    if (!client || !projectId) return [];
    const { data, error } = await client
      .from('projects')
      .select('pending_recarve_requests')
      .eq('id', projectId)
      .maybeSingle();
    if (error) {
      console.error(`[getPendingRecarveRequests] project=${projectId} failed:`, error.message);
      return [];
    }
    return (data && Array.isArray(data.pending_recarve_requests)) ? data.pending_recarve_requests : [];
  } catch (err) {
    console.error(`[getPendingRecarveRequests] project=${projectId} threw:`, err && err.message);
    return [];
  }
}

// checkPrincipleGenerationTable — boot-time tripwire for migration 093.
//
// WHY IT NEEDS ONE. insertPrincipleGeneration is fire-and-forget by contract, so
// a deploy against a database without migration 093 loses every row and the ONLY
// symptom is an empty table. Nothing errors, no learner notices, the bar still
// renders off the live stream — and the series three later features are supposed
// to read is quietly never accumulating. Same failure shape as the agent-label
// drift above, and the same answer: shout once at boot.
//
// Non-fatal, like its neighbour: a Supabase hiccup at boot must never brick the
// app, so every path fail-softs to a warning.
async function checkPrincipleGenerationTable() {
  if (!isEnabled()) return;
  try {
    const client = getClient();
    // head:true fetches no rows — this is an existence probe, not a read.
    const { error } = await client
      .from('principle_generation')
      .select('id', { count: 'exact', head: true });
    if (error) {
      console.error(
        '\n⚠⚠⚠ [SCHEMA-DRIFT] principle_generation is UNREADABLE: '
        + `${error.message}\n`
        + '    Within-principle progress rows (#328) WILL be silently dropped —\n'
        + '    insertPrincipleGeneration is fire-and-forget, so the only symptom is an empty table.\n'
        + '    Apply migration 093 (and its GRANTs), then redeploy.\n'
        + '⚠⚠⚠\n',
      );
      return;
    }
    console.log('[schema-check] principle_generation OK (migration 093 applied).');
  } catch (err) {
    console.warn(`[schema-check] could not verify principle_generation (skipping): ${err && err.message}`);
  }
}

// ----- within-principle generation progress (shared-todo #328, migration 093) -----
//
// One row per Agent 3 turn that emitted the elements-generated marker. FIRE-AND-
// FORGET, same contract as insertGenerationFailure below: a progress bar is worth
// nothing next to the learner's turn, so a missing migration or a dead connection
// costs the row and never the response.
//
// NOT A SCORE. Every row is A3's live best-read; A4 may discount at close an
// element A3 credited. Do not join this into scoring — see migration 093's header.
async function insertPrincipleGeneration(row) {
  try {
    const client = getClient();
    if (!client) return false;
    const { error } = await client.from('principle_generation').insert({
      session_id: row.sessionId ?? null,
      user_id: row.userId ?? null,
      principle_index: row.principleIndex ?? null,
      principle_total: row.principleTotal ?? null,
      g: row.g ?? null,
      n: row.n ?? null,
      g_emitted: row.gEmitted ?? null,
      reason: row.reason ?? null,
      meta: row.meta ?? null,
    });
    if (error) {
      console.error('[insertPrincipleGeneration] failed:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[insertPrincipleGeneration] threw:', err && err.message);
    return false;
  }
}

// The previous accepted reading for a session, which is what the monotonic floor
// is measured against. Returns null when there is none — a first turn, a session
// on the older prompt, or a read that failed.
//
// A FAILED READ RETURNS null, NOT 0, and the caller must treat the two the same
// way here: with no prior reading there is no floor to enforce, so the turn's own
// number stands. That is the safe direction. Inventing a floor of 0 from a failed
// read would be identical in effect, but inventing one from a STALE cached value
// would clamp a legitimate reset — which is why nothing is cached.
async function getLatestPrincipleGeneration(sessionId) {
  try {
    const client = getClient();
    if (!client || !sessionId) return null;
    const { data, error } = await client
      .from('principle_generation')
      .select('principle_index, g, n')
      .eq('session_id', sessionId)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      console.error(`[getLatestPrincipleGeneration] session=${sessionId} failed:`, error.message);
      return null;
    }
    return data || null;
  } catch (err) {
    console.error(`[getLatestPrincipleGeneration] session=${sessionId} threw:`, err && err.message);
    return null;
  }
}

// ---- #397 project coach (watch only, migration 124) ----
// Both fail soft: the coach runs after the student's reply is sent and must never throw.
async function insertProjectCoachTurn(row) {
  try {
    const client = getClient();
    if (!client) return false;
    const { error } = await client.from('project_coach_turns').insert({
      session_id: row.session_id,
      turn_no: row.turn_no ?? null,
      unit_id: row.unit_id ?? null,
      pace: row.pace ?? null,
      jev_model: row.jev_model ?? null,
      state: row.state ?? null,
      reads: row.reads ?? null,
      move: row.move ?? null,
      gate: row.gate ?? null,
      jev_calls: row.jev_calls ?? null,
      skipped: row.skipped ?? null,
      error: row.error ?? null,
      latency_ms: Number.isFinite(row.latency_ms) ? Math.round(row.latency_ms) : null,
    });
    if (error) { console.error('[insertProjectCoachTurn] failed:', error.message); return false; }
    return true;
  } catch (err) {
    console.error('[insertProjectCoachTurn] threw:', err && err.message);
    return false;
  }
}

// Jev scorer rows (migration 116/123). One row per (session, principle, step); a re-run of the
// same session overwrites its rows, so scoring twice leaves one set. Returns true/false, never throws.
async function upsertStepVerdicts(rows) {
  try {
    const client = getClient();
    if (!client || !Array.isArray(rows) || !rows.length) return false;
    const { error } = await client.from('step_verdicts')
      .upsert(rows, { onConflict: 'session_id,unit_id,step_key' });
    if (error) { console.error('[upsertStepVerdicts] failed:', error.message); return false; }
    return true;
  } catch (err) {
    console.error('[upsertStepVerdicts] threw:', err && err.message);
    return false;
  }
}

// The names a learner might type about themselves, for the Jev de-identifier (ruling #152).
// null when the owner cannot be read: the caller then sends NOTHING to Jev.
async function getLearnerNamesForSession(sessionId) {
  try {
    const client = getClient();
    if (!client || !sessionId) return null;
    const { data: s, error } = await client.from('sessions')
      .select('user_id, tester_name').eq('session_id', sessionId).maybeSingle();
    if (error || !s) return null;
    const names = [s.tester_name].filter(Boolean);
    if (!s.user_id) return names;
    const { data } = await client.auth.admin.getUserById(s.user_id);
    const user = data && data.user;
    if (!user) return null;
    const meta = user.user_metadata || {};
    for (const k of ['full_name', 'name', 'display_name']) if (typeof meta[k] === 'string') names.push(meta[k]);
    if (user.email) names.push(user.email.split('@')[0].replace(/\+.*$/, ''));
    return names;
  } catch (err) {
    console.error('[getLearnerNamesForSession] threw:', err && err.message);
    return null;
  }
}

// The newest row that carries state (a skipped or failed turn has none, and must not
// reset the count). null on no row or a failed read: the coach then starts fresh.
async function getLatestProjectCoachTurn(sessionId) {
  try {
    const client = getClient();
    if (!client || !sessionId) return null;
    const { data, error } = await client.from('project_coach_turns')
      .select('turn_no, unit_id, state').eq('session_id', sessionId)
      .not('state', 'is', null).order('id', { ascending: false }).limit(1).maybeSingle();
    if (error) { console.error(`[getLatestProjectCoachTurn] session=${sessionId} failed:`, error.message); return null; }
    return data || null;
  } catch (err) {
    console.error(`[getLatestProjectCoachTurn] session=${sessionId} threw:`, err && err.message);
    return null;
  }
}

// ----- generation failures (shared-todo #282, migration 083) -----
//
// One row per generation that failed before reaching the learner. FIRE-AND-FORGET
// by contract: it is called from catch blocks on requests that are already
// failing, so it logs and returns false rather than throwing. A missing migration
// must cost the row, never the handler.
async function insertGenerationFailure(row) {
  try {
    const client = getClient();
    if (!client) return false;
    const { error } = await client.from('generation_failures').insert({
      session_id: row.sessionId ?? null,
      user_id: row.userId ?? null,
      endpoint: row.endpoint ?? null,
      agent: row.agent ?? null,
      model: row.model ?? null,
      provider: row.provider ?? null,     // NULL = Anthropic (migration 077 convention)
      phase: row.phase ?? null,
      error_name: row.errorName ?? null,
      error_message: row.errorMessage ?? null,
      status_code: row.statusCode ?? null,
      attempt: row.attempt ?? null,
      system_prompt_chars: row.systemPromptChars ?? null,
      meta: row.meta ?? null,
    });
    if (error) {
      console.error('[insertGenerationFailure] failed:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[insertGenerationFailure] threw:', err && err.message);
    return false;
  }
}

// Read the cached Decomposer payload + publish status by material_id. The
// payload includes the SERVER-ONLY answer key/rubric — callers (Scorer, entry
// gate) use it server-side; it must NEVER be returned to a client.
async function getProbePayload(materialId) {
  const client = getClient();
  if (!client) throw new Error('getProbePayload requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    .select('probe_payload, payload_status, report_mode, probe_config')
    .eq('material_id', materialId)
    .maybeSingle();
  if (error) throw new Error(`getProbePayload failed: ${error.message}`);
  return data ? { payload: data.probe_payload, status: data.payload_status, reportMode: data.report_mode, config: data.probe_config || null } : null;
}

// #185: read a material's prof-set probe-mode config (probe_materials.probe_config).
// Fail-soft — null on DB-down / absent / no-config — so an injection site degrades
// to "no config → the mode behaves exactly as today" instead of throwing. Mirrors
// getProjectDecomposedSource's fail-soft read posture.
async function getProbeConfig(materialId) {
  const client = getClient();
  if (!client || !materialId) return null;
  const { data, error } = await client
    .from('probe_materials')
    .select('probe_config')
    .eq('material_id', materialId)
    .maybeSingle();
  if (error) {
    console.error(`[db] getProbeConfig failed material=${materialId}:`, error.message);
    return null;
  }
  return data ? (data.probe_config || null) : null;
}

// Resolve the published probe material for a course — the first-session probe
// fork uses this to decide whether a project can probe (Mechanism A). Returns
// the MOST-RECENT published material so a re-published/updated one supersedes an
// older one. CRITICAL: filters payload_status='published' (prof-approved), NOT
// 'ready' (decomposed-but-unapproved) — same gate as /api/probe/v2/start. Returns
// null when the course has no published material → caller falls through to the
// normal A2 path (no probe). Returns reportMode so the fork can lock disclosed_mode
// at probe start (privacy invariant).
async function getPublishedProbeMaterialByCourse(courseId) {
  const client = getClient();
  if (!client || !courseId) return null;
  const { data, error } = await client
    .from('probe_materials')
    .select('material_id, report_mode')
    .eq('course_id', courseId)
    .eq('payload_status', 'published')
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) {
    console.error(`[db] getPublishedProbeMaterialByCourse failed course=${courseId}:`, error.message);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return row ? { materialId: row.material_id, reportMode: row.report_mode || 'none' } : null;
}

// Mint a probe-v2 session: ONE idempotent upsert creating a probe_v2_active
// session linked to a material (so scoring can resolve the payload + /api/chat
// routes turns to the Prober). Mirrors insertSessionStub's idempotency.
// Mint a PROBE DESIGN session (#344 item 4). Modelled on mintProbeV2Session, NOT on
// insertSessionStub — and that distinction is the bug this function exists to fix.
//
// insertSessionStub accepts no `phase` and no `materialId`. Passing them is not an
// error: JavaScript drops the unknown keys, the row lands with the table's DEFAULT
// phase, and the design session is invisible to a dispatch that routes on phase. The
// professor's second turn then falls through to a path with no project, and Anthropic
// answers "messages: at least one message is required" from three layers away.
//
// The phase and the material are what make this row FINDABLE, so they are written
// here rather than patched afterwards: a mint that needs a follow-up UPDATE to be
// correct is a mint with a window where it is not.
async function mintProbeDesignSession({ sessionId, userId, materialId, phase }) {
  const client = getClient();
  if (!client) throw new Error('mintProbeDesignSession requires Supabase to be configured');
  if (!sessionId || !userId) throw new Error('mintProbeDesignSession: sessionId and userId are required');
  if (!materialId) throw new Error('mintProbeDesignSession: materialId is required');
  const now = new Date().toISOString();
  const { error } = await client.from('sessions').upsert(
    {
      session_id: sessionId,
      user_id: userId,
      is_bypass_session: false,
      created_at: now,
      last_activity: now,
      message_count: 0,
      consent: false,
      phase,
      material_id: materialId,
    },
    { onConflict: 'session_id', ignoreDuplicates: true },
  );
  if (error) throw new Error(`mintProbeDesignSession failed: ${error.message}`);
}

async function mintProbeV2Session({ sessionId, userId, materialId, disclosedMode, projectId = null, pedagogy }) {
  const client = getClient();
  if (!client) throw new Error('mintProbeV2Session requires Supabase to be configured');
  if (!sessionId || !userId) throw new Error('mintProbeV2Session: sessionId and userId are required');
  const now = new Date().toISOString();
  const row = {
    session_id: sessionId,
    user_id: userId,
    is_bypass_session: false,
    created_at: now,
    last_activity: now,
    message_count: 0,
    consent: false,
    phase: 'probe_v2_active',
    material_id: materialId,
    // PRIVACY INVARIANT: lock the disclosure level at probe start. Written once,
    // never updated → a later report_mode change can't retroactively expose gaps.
    disclosed_mode: disclosedMode || 'none',
    // LOCK the pedagogy at probe start too (ruling #141) — written once, never
    // updated, so a professor changing the material's mode can't switch a student
    // mid-scan. AUDIT: no caller passes it yet (one mode); CM-04 makes the material
    // decide. Until then the default IS the material's answer.
    pedagogy: pedagogy || 'gapfinder',
  };
  // PROBE-FIRST (2026-07-21): a project's first-session diagnostic minted straight
  // to probe_v2_active carries its project_id so onScored's first-session bridge
  // finds the project, writes the findings memory, and flips stage → 'normal'.
  // Standalone probes (/api/probe/v2/start) pass no projectId → column stays null.
  if (projectId) row.project_id = projectId;
  const { error } = await client.from('sessions').upsert(
    row,
    { onConflict: 'session_id', ignoreDuplicates: true },
  );
  if (error) throw new Error(`mintProbeV2Session failed: ${error.message}`);
}

// getOwnProbeSessionForMaterial — "which probe of MINE does this link point at?"
// The STANDALONE-PROBE resume guard (2026-08-24), widened 2026-10-05.
//
// Why it exists: a learner who opens the professor's link, answers a few questions,
// closes the tab and re-opens the link arrives with no session id, so
// /api/probe/v2/start minted a SECOND probe and orphaned the first (43 orphaned
// probe_v2_active rows across 11 learners on 2026-08-24).
//
// WHAT IT RETURNS — THE NEWEST OUTCOME WINS (Taylor, rulings #75/#84/#85, and #86
// which replaced "unfinished always wins", 2026-10-05). Only the student's NEWEST
// standalone probe row for this material decides:
//   - unfinished (active or mid-scoring) -> that session: resume it;
//   - finished with a real report (probe_v2_report) -> that session: their report;
//   - incomplete ("too short to map you") -> null: re-opening is a new attempt.
//   EXCEPT for the material's OWNER (the professor previewing it, ruling #87): their
//   finished preview reads as null too, so every preview after the first is fresh.
// An unfinished row OLDER than a later report/incomplete is an abandoned copy and is
// ignored — production had 6 (user, material) pairs shaped exactly like that.
//
// STANDALONE ONLY (ruling #89): project first-session probes can carry the course
// material id (server.js, the probe-first branch), so `project_id IS NULL` keeps a
// student's PROJECT probe from answering the professor's class link.
//
// This REVERSES the 2026-08-24 premise that "a finished scan means a re-entry is a
// genuinely new attempt and SHOULD mint" — that is only still true for incomplete.
//
// Read by TWO callers: POST /api/probe/v2/start (resume-before-mint) and
// GET /api/probe/v2/my-session (probe.html's read-only lookup on page load).
//
// THROWS (code PROBE_LOOKUP_FAILED) when the query errors; null means "nothing".
//
// disclosedMode is returned because callers must echo the ORIGINAL locked value
// rather than re-deriving it from the material's payload row — see the privacy
// invariant on mintProbeV2Session above. A null column reads back as 'none'.
//
// AUDIT: no age ceiling — a three-week-old abandoned scan still resumes if it is the
// newest row, and a finished report is returned forever. Ruled deliberately (Taylor
// 2026-08-24): an expiry is the same restart bug on a timer. Deleting the scan from
// the report is the only retake path today (see DEBUGGING.md).
// AUDIT: AFTER A DELETE, THE NEXT-NEWEST REMAINING ROW DECIDES (accepted for the
// pilot, ruling #93). A student who deletes their newest report but still has an
// OLDER report or abandoned scan on this material is routed to that older row, not
// to a fresh start. The proper fix is an explicit learner-facing "start over" that
// records the intent to retake — not more cleverness in this query.
// AUDIT: phases come from lib/probe-v2.js PHASES so a rename cannot silently drop a
// phase from this filter. Required lazily: probe-v2.js does not require db.js today,
// but a top-level require here would turn any future reverse import into a cycle.
// AUDIT: "newest" is created_at. Two rows minted in the same instant would tie and
// the DB picks one — harmless today because /start resumes before minting.
async function getOwnProbeSessionForMaterial(userId, materialId) {
  const client = getClient();
  if (!client || !userId || !materialId) return null;
  const { PHASES } = require('./lib/probe-v2.js');
  const { data, error } = await client
    .from('sessions')
    .select('session_id, phase, disclosed_mode')
    .eq('user_id', userId)          // LOAD-BEARING: ownership filter
    .eq('material_id', materialId)
    .is('project_id', null)         // LOAD-BEARING: standalone probes only (ruling #89)
    .in('phase', [PHASES.ACTIVE, PHASES.SCORING, PHASES.REPORT, PHASES.INCOMPLETE])
    .order('created_at', { ascending: false })
    .limit(1);
  // FAILED IS NOT "NOTHING FOUND" (ruling #88). Returning null here made /start
  // mint a second attempt on a Supabase blip — the duplicate this lookup exists to
  // prevent. Throw, and let each caller pick its own safe direction: /start refuses
  // (never mints), /my-session errors and the page shows the start screen.
  // AUDIT: any NEW caller must catch this; an uncaught throw is a 500, not a mint.
  if (error) {
    console.error(`[db] getOwnProbeSessionForMaterial failed user=${userId} material=${materialId}:`, error.message);
    const err = new Error(`getOwnProbeSessionForMaterial failed: ${error.message}`);
    err.code = 'PROBE_LOOKUP_FAILED';
    throw err;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || row.phase === PHASES.INCOMPLETE) return null;   // incomplete newest -> new attempt

  // THE OWNER ALWAYS GETS A FRESH PREVIEW (ruling #87). "Preview as student"
  // (professor.html) and "Take it as a student" (decomposition-view.html) open this
  // same link as the professor; a finished preview must never pin those buttons to
  // an old report (or to the disclosure it was locked under). An owner preview still
  // in progress keeps resuming. Checked only when a REPORT would be returned, so a
  // student's in-flight resume costs no extra query.
  // AUDIT: an error reading the owner THROWS like the session read does — the
  // callers then refuse (/start) or show the start screen (/my-session). Guessing
  // "not the owner" would pin the professor; guessing "owner" would hand a student a
  // second attempt.
  if (row.phase === PHASES.REPORT) {
    const { data: mat, error: matErr } = await client
      .from('probe_materials')
      .select('owner_user_id, probe_config')
      .eq('material_id', materialId)
      .maybeSingle();
    if (matErr) {
      console.error(`[db] getOwnProbeSessionForMaterial owner read failed material=${materialId}:`, matErr.message);
      const err = new Error(`getOwnProbeSessionForMaterial owner read failed: ${matErr.message}`);
      err.code = 'PROBE_LOOKUP_FAILED';
      throw err;
    }
    // A student's OWN self-serve interview is not a preview: returning opens their own
    // report, never a fresh attempt (ruling #164 item 9). #87 stays for professors.
    const cfg = (mat && mat.probe_config) || {};
    const selfServe = cfg.pedagogy === 'challenge' && cfg.audience === 'self';
    if (mat && mat.owner_user_id === userId && !selfServe) return null;    // owner -> fresh preview
  }
  return { sessionId: row.session_id, phase: row.phase, disclosedMode: row.disclosed_mode || 'none' };
}

// getActiveProbeSessionForProject — the PROBE-FIRST resume guard (2026-07-21). A
// learner who starts a first-session probe then leaves and reopens the project
// arrives on a fresh /api/chat first turn (new session id); without this, the
// probe-first router would mint a DUPLICATE probe and orphan the in-progress one.
// Returns the most-recent IN-FLIGHT probe session (active or mid-scoring) for this
// user+project so the router resumes it instead of re-minting. Terminal probes
// (report/incomplete) are excluded — those mean the diagnostic is done and stage
// has already flipped, so a reopen correctly proceeds to the designer.
async function getActiveProbeSessionForProject(userId, projectId) {
  const client = getClient();
  if (!client || !userId || !projectId) return null;
  const { data, error } = await client
    .from('sessions')
    .select('session_id, phase')
    .eq('user_id', userId)          // LOAD-BEARING: ownership filter
    .eq('project_id', projectId)
    .in('phase', ['probe_v2_active', 'probe_v2_scoring'])
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) {
    console.error(`[db] getActiveProbeSessionForProject failed user=${userId} project=${projectId}:`, error.message);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return row ? { sessionId: row.session_id, phase: row.phase } : null;
}

// Mint a FLUENCY DRILL session row (mirror mintProbeV2Session). A drill mints its
// own session_id client-side (public/fluency/drill.html) and — unlike main-chat
// and probe sessions — has NO pre-created stub. Without this, the first persist
// falls through to _writeExchange's fallback INSERT which omits user_id; because
// sessions.user_id is NOT NULL (FK -> auth.users) that INSERT throws and the
// fire-and-forget transcript write is silently dropped (todo #134, 2026-07-17).
// Minting the row up front (user_id set, phase='fluency_drill') satisfies the FK
// so _writeExchange takes its UPDATE branch and both transcript rows persist.
// phase='fluency_drill' also lets listMySessions hide drills from the learner's
// session history (a drill is a consolidation rep, not a learning session).
// Requires migration 049 (sessions_phase_check must permit 'fluency_drill').
// Idempotent (upsert + ignoreDuplicates) so a retry with the same id is a no-op.
async function mintFluencyDrillSession({ sessionId, userId }) {
  const client = getClient();
  if (!client) throw new Error('mintFluencyDrillSession requires Supabase to be configured');
  if (!sessionId || !userId) throw new Error('mintFluencyDrillSession: sessionId and userId are required');
  const now = new Date().toISOString();
  const { error } = await client.from('sessions').upsert(
    {
      session_id: sessionId,
      user_id: userId,
      is_bypass_session: false,
      created_at: now,
      last_activity: now,
      message_count: 0,
      consent: false,
      phase: 'fluency_drill',
    },
    { onConflict: 'session_id', ignoreDuplicates: true },
  );
  if (error) throw new Error(`mintFluencyDrillSession failed: ${error.message}`);
}

// Convert an EXISTING (post-intake) session into a probe-v2 session — the
// first-session-probe fork calls this after A1's end_intake INSTEAD of running A2
// (Mechanism A). Unlike mintProbeV2Session (which inserts a fresh probe session),
// this UPDATES the session the learner just finished intake in. Sets material_id +
// phase and LOCKS disclosed_mode at probe start (privacy invariant — written once,
// never updated, so a later report_mode change can't retroactively expose gaps).
// The phase='intake' WHERE guard makes it a no-op if the session already moved on
// (idempotent / no clobber). Fire-and-forget, mirrors updateSessionPhase.
async function convertSessionToProbeV2({ sessionId, materialId, disclosedMode, pedagogy }) {
  const client = getClient();
  if (!client) throw new Error('convertSessionToProbeV2 requires Supabase to be configured');
  if (!sessionId || !materialId) {
    throw new Error('convertSessionToProbeV2: sessionId and materialId are required');
  }
  const { error } = await client
    .from('sessions')
    .update({
      phase: 'probe_v2_active',
      material_id: materialId,
      disclosed_mode: disclosedMode || 'none',
      pedagogy: pedagogy || 'gapfinder',   // locked here too, ruling #141 (see mintProbeV2Session)
    })
    .eq('session_id', sessionId)
    .eq('phase', 'intake');   // GUARD: only convert a still-in-intake session
  if (error) throw new Error(`convertSessionToProbeV2 failed: ${error.message}`);
}

// FIREWALL READ: fetch the student-facing result + status for the result
// endpoint. Selects probe_student_report ONLY — NEVER probe_prof_report — so the
// student endpoint physically cannot return prof gap content. user_id is read
// for the owner check; the prof report is structurally absent from the query.
// AUDIT: probe_principle_gaps ([{principle_id, score}]) is now ALSO returned to
// the student, to render per-principle scores in the end-of-probe gap view.
// This is a deliberate firewall relaxation (Taylor greenlit 2026-07-09; Scott
// to be looped): it exposes SCORES only — id+number, no gap-fill/answer/mechanism
// — so the "resolution never reaches the student" rule still holds. prof_report
// stays structurally absent. Do NOT widen this select to prof_report.
async function getProbeResult(sessionId) {
  const client = getClient();
  if (!client) throw new Error('getProbeResult requires Supabase to be configured');
  const { data, error } = await client
    .from('sessions')
    // disclosed_mode (migration 064) is read so a RESUMED session can render the
    // same disclosure sentence /start showed -- it is provenance (what this learner
    // was told), the learner's own state, not prof content. student_share_level is
    // NO LONGER read here: auto-report removed the share ask that consumed it.
    .select('user_id, phase, probe_completion, probe_student_report, probe_principle_gaps, probe_gap_classes, probe_cards, probe_transfer, probe_lecture_score, project_id, disclosed_mode, pedagogy, tester_name, probe_scoring_started_at')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error) throw new Error(`getProbeResult failed: ${error.message}`);
  if (!data) return null;
  return {
    userId: data.user_id,
    phase: data.phase,
    completion: data.probe_completion,
    studentReport: data.probe_student_report,
    principleGaps: data.probe_principle_gaps ?? null,   // [{principle_id, score}] — scores only, never gap-fill
    headline: data.probe_headline ?? null,              // migration 089 — the arrival screen's opening sentence
    // Migration 078. FIREWALL-SAFE: a class is routing ('you own the reasoning,
    // you are missing the word') and carries no gap-fill — no answer, no
    // mechanism, no explanation. The prof_report stays structurally absent.
    gapClasses: data.probe_gap_classes ?? null,         // [{principle_id, class}] — concept|term|polish
    cards: data.probe_cards ?? null,                    // migration 080 — [{belief, problem, connection, match_status}]
    // Migration 081, learner-facing SUBSET. The stored block also holds the
    // material's rubric and answer key; both are stripped here. The key is the
    // solution and the rubric is its skeleton — handing either back would give the
    // learner the answer to the problem they were just graded on, and would leak
    // the grading standard for every future learner on this material.
    transfer: data.probe_transfer && data.probe_transfer.problem
      ? {
        problem: data.probe_transfer.problem,
        answer: data.probe_transfer.learner_answer ?? null,
        // The rubric-by-rubric read. Derived feedback, safe to return: it says what
        // the answer did and did not do, and is instructed never to supply the
        // answer the learner failed to give. The rubric ITSELF still never ships.
        read: (data.probe_transfer.read && Array.isArray(data.probe_transfer.read.items))
          ? data.probe_transfer.read.items
          : null,
      }
      : null,
    lectureScore: data.probe_lecture_score ?? null,     // 0-100 rollup; null until the Scorer emits it
    projectId: data.project_id ?? null,   // non-null → a project probe (offer "next session", not the free-Summit CTA)
    shareMode: data.disclosed_mode ?? null,        // provenance: what this learner was told at their own mint
    pedagogy: data.pedagogy ?? 'gapfinder',        // migration 111 / ruling #141: NULL = pre-lock row
    // The learner's OWN display name, read so handleProbeV2Result can answer "do
    // your gaps arrive with your name on them" (2026-08-27). It is reduced to a
    // BOOLEAN there and never leaves the server as a string — this is the learner's
    // own session, but there is no reason to put it back on the wire.
    testerName: data.tester_name ?? null,
    // The lease stamp, ISO string or null. NULL means either "never claimed" or
    // "markProbeResultsDelayed deliberately released it" (db.js:6323) — both read as
    // stale, which is correct: a session sitting in probe_v2_scoring with no stamp
    // has no live claimant by definition.
    scoringStartedAt: data.probe_scoring_started_at ?? null,
  };
}

// The learner's OWN probe transcript, for the report's session pane (2026-08-20).
//
// FIREWALL: id + role + content only, owner-checked by the caller. It returns the
// learner's own words and the Prober's questions — never the payload (which holds
// the answer key), never the prof report, never the scorer's reasoning. A probe
// transcript is the one thing in this system the learner has already read in full.
async function getProbeTranscriptForOwner(sessionId) {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('messages')
    .select('id, role, content, agent')
    .eq('session_id', sessionId)
    .order('id', { ascending: true });
  if (error) {
    console.error(`[getProbeTranscriptForOwner] session=${sessionId} failed:`, error.message);
    return null;
  }
  return (data || [])
    // Seeds and tool payloads are persisted as user-role turns the learner never
    // typed; the pane is a replay of what they SAW, so anything that was not on
    // their screen is dropped rather than rendered as if they had said it.
    .filter((m) => m && typeof m.content === 'string' && m.content.trim() && m.content !== 'Begin.')
    .map((m) => ({ id: m.id, role: m.role, content: m.content }));
}

// Count learner turns = user-role messages = "user-assistant exchanges".
// Direct count (not message_count/2) so it's unaffected by the message_count
// counter's read-modify-write race window. The handler must persist only real
// learner turns (not Agent 2's seed payload) for this to mean "engagement".
async function countProbeExchanges(sessionId) {
  const client = getClient();
  if (!client) throw new Error('countProbeExchanges requires Supabase to be configured');
  const { count, error } = await client
    .from('messages')
    .select('*', { count: 'exact', head: true })
    .eq('session_id', sessionId)
    .eq('role', 'user');
  if (error) throw new Error(`countProbeExchanges failed: ${error.message}`);

  // Subtract the turns that FAILED. probe-v2 writes the learner's question down
  // even when the generation died (so a 429 is not invisible), but that row is a
  // USER row and would otherwise push the session toward the >5 bar. A student
  // who hit three rate limits and re-sent each time would clear "worth scoring"
  // on two real answers - under 30-students-on-Sonnet that is the expected case,
  // not the edge. Taylor ruled 2026-08-26: exclude them.
  //
  // NOT spoof-proof, and do not let the assistant-role filter read as though it is.
  // A learner cannot author an assistant row, but they CAN ask the Prober to reply
  // with the sentence verbatim, and persistProbeExchange writes the model's words
  // through unchanged (lib/probe-chat.js:176 strips only a leading [Probe] tag).
  // Nothing here distinguishes an induced echo from a real failure — that would
  // need a column of its own, not a string match. What makes it tolerable is that
  // the exploit is self-defeating: driving your own count DOWN marks your scan
  // incomplete and you get no report. Revisit if a reason to WANT that ever exists.
  //
  // FAIL-SOFT, and the direction is "score anyway". A failure here falls back to
  // the raw count rather than throwing, because this function is the gate that
  // decides whether a finished scan gets scored at all and a refinement to it must
  // never become a new way for scoring to die. The cost of that choice: this gate
  // runs ONCE per session close with no retry, so one transient error at that
  // instant permanently scores a 429-padded thin scan, and the log line below is
  // the only trace. Keep the tag LOUD and greppable, same as [PERSIST-FAILURE].
  const { count: failedTurns, error: failedErr } = await client
    .from('messages')
    .select('*', { count: 'exact', head: true })
    .eq('session_id', sessionId)
    .eq('role', 'assistant')
    .eq('content', TURN_FAILED_MARKER);
  if (failedErr) {
    console.error(`[SCORE-GATE-DEGRADED] could not exclude failed turns from the count session=${sessionId}: ${failedErr.message} — scored on the RAW count, which may include turns that failed`);
    return count || 0;
  }
  return Math.max(0, (count || 0) - (failedTurns || 0));
}

// Thin/abandoned session (≤5 exchanges): no Scorer ran.
async function setProbeIncomplete(sessionId) {
  const client = getClient();
  if (!client) throw new Error('setProbeIncomplete requires Supabase to be configured');
  const { error } = await client
    .from('sessions')
    .update({ phase: 'probe_v2_incomplete', probe_completion: 'incomplete' })
    .eq('session_id', sessionId)
    .eq('phase', 'probe_v2_active');
  if (error) throw new Error(`setProbeIncomplete failed: ${error.message}`);
}

// Scorer failed after retries. NULL the lease stamp so the session is
// IMMEDIATELY re-claimable for a re-score (no waiting out the 1-min lease).
// Phase stays 'probe_v2_scoring'; the stale stamp is what makes it re-claimable.
async function markProbeResultsDelayed(sessionId) {
  const client = getClient();
  if (!client) throw new Error('markProbeResultsDelayed requires Supabase to be configured');
  const { error } = await client
    .from('sessions')
    .update({ probe_scoring_started_at: null })
    .eq('session_id', sessionId);
  if (error) throw new Error(`markProbeResultsDelayed failed: ${error.message}`);
}

// Restart the scoring LEASE clock (2026-08-24).
//
// atomic_begin_scoring lets any caller re-claim a session that has sat in
// 'probe_v2_scoring' for over a minute, on the theory that the claimant died.
// That minute was sized against the Scorer alone. The report-completeness fix
// moved the card build and the closing read INSIDE the claim (they have to land
// before the phase flips, or the learner renders a report without them), so the
// work under one claim is now minutes, not seconds — and a still-running score
// would look abandoned. Re-stamping here says "still alive", restarting the
// clock without widening the window for a genuinely dead claimant.
//
// NEVER THROWS. A failed re-stamp costs the anti-double-run guarantee for one
// session (worst case: a second finish-click pays for a second score, which is
// exactly today's behavior). It must not cost the learner their report.
//
// AUDIT: phase-guarded to 'probe_v2_scoring' so this can never resurrect the
// lease stamp on a session that has already moved on — in particular it cannot
// undo markProbeResultsDelayed's deliberate NULL and re-block a retry.
async function touchProbeScoringLease(sessionId) {
  try {
    const client = getClient();
    if (!client) return false;
    const { error } = await client
      .from('sessions')
      .update({ probe_scoring_started_at: new Date().toISOString() })
      .eq('session_id', sessionId)
      .eq('phase', 'probe_v2_scoring');
    if (error) {
      console.error(`[touchProbeScoringLease] session=${sessionId} failed:`, error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[touchProbeScoringLease] session=${sessionId} threw:`, err && err.message);
    return false;
  }
}

// Claim ONE persisted stranded-scoring recovery slot (migration 105).
//
// The durable half of the recovery ceiling. `_claimRecoverySlot` in lib/probe-v2.js
// counts recoveries in a Map, which empties on every boot — and the boot sweep runs
// on every boot, so a crash-looping service hands the same deterministically-failing
// session a fresh budget forever. This counter lives on the row instead.
//
// BOTH CEILINGS MUST PASS. The sweep calls this IN ADDITION to the in-memory check,
// never instead of it, so this can only ever refuse more. That is what makes the
// failure posture below safe.
//
// NEVER THROWS, AND FAILS OPEN. A DB blip returning `true` degrades this to exactly
// the pre-105 behaviour — the in-memory ceiling still binds — whereas failing closed
// would mean a learner with a finished scan goes unscored because a monitoring
// counter could not be written. Bounding spend is the cheaper thing to lose.
//
// WHAT IT COUNTS: SWEEP re-fires only. The /result poll path claims the in-memory
// slot and nothing else (lib/probe-v2.js:1019), so this column is NOT a count of all
// recoveries for a session and must not be read as one. It is the sweep's own
// durable budget, which is the only budget a restart was able to reset.
//
// AUDIT: a session_id that does not exist flips zero rows, so the RPC returns FALSE
// and this refuses the slot — indistinguishable at this layer from "capped". The
// sweep re-reads the session and checks its phase BEFORE calling this, so a
// nonexistent session never reaches here; any future caller needs its own existence
// check rather than reading a `false` as "capped".
async function claimProbeRecoverySlot(sessionId, maxAttempts, spacingMs) {
  try {
    const client = getClient();
    if (!client) return true;
    // Fail open on unusable caps rather than sending null into the RPC, where
    // `attempts < NULL` is NULL, zero rows update, and every session would be
    // refused forever — a silent class-wide outage wearing a ceiling's clothes.
    if (!Number.isFinite(maxAttempts) || !Number.isFinite(spacingMs)) {
      console.error(`[claimProbeRecoverySlot] session=${sessionId} called with unusable caps (${maxAttempts}, ${spacingMs}) — failing open`);
      return true;
    }
    const { data, error } = await client.rpc('atomic_claim_recovery_slot', {
      p_session_id: sessionId,
      p_max_attempts: maxAttempts,
      p_spacing_ms: spacingMs,
    });
    if (error) {
      // Loud: an unapplied migration 105 lands here on EVERY sweep, and the symptom
      // otherwise is a ceiling that silently does nothing at all.
      console.error(`[claimProbeRecoverySlot] session=${sessionId} failed (is migration 105 applied?):`, error.message);
      return true;
    }
    // ONLY AN EXPLICIT `false` IS A REFUSAL. `data === true` was the first version and
    // it failed CLOSED on every unexpected shape (a null result, a supabase-js change,
    // a redefinition of the function returning void) — refusing the slot and leaving a
    // finished scan unscored under a log line claiming a ceiling was enforced. That is
    // the exact direction the header above promises this never takes.
    return data !== false;
  } catch (err) {
    console.error(`[claimProbeRecoverySlot] session=${sessionId} threw:`, err && err.message);
    return true;
  }
}

// Hand back a session's persisted sweep-recovery budget (migration 105).
//
// TAYLOR'S RULING 2026-09-19. Without this the durable counter only ever climbs, so
// the cap was a per-session LIFETIME limit on sweep rescues rather than what it was
// meant to be. With it, the counter accumulates FAILED rescues only: a rescue that
// actually produced a report returns its slot, because a budget that did its job is
// not evidence the session is a money pit.
//
// NOT AN RPC, unlike the claim beside it. Setting a counter to zero is idempotent and
// order-independent — two concurrent resets agree — so there is no read-modify-write
// to make atomic and no reason to pay for a function call.
//
// NEVER THROWS, AND FAILS QUIET. A reset that does not land leaves the counter high,
// which degrades that one session to the pre-ruling lifetime behaviour. That is the
// harmless direction: it can only ever refuse a future rescue, never buy an extra one.
async function resetProbeRecoverySlot(sessionId) {
  try {
    const client = getClient();
    if (!client) return false;
    const { error } = await client
      .from('sessions')
      .update({ probe_recovery_attempts: 0, probe_recovery_last_at: null })
      .eq('session_id', sessionId);
    if (error) {
      console.error(`[resetProbeRecoverySlot] session=${sessionId} failed:`, error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[resetProbeRecoverySlot] session=${sessionId} threw:`, err && err.message);
    return false;
  }
}

// ── Decomposer / configure-probe write side (migration 028) ───────────
// Create a new probe material in 'decomposing' status, owned by the prof.
// material_id is DB-generated (gen_random_uuid default) and returned so the
// caller can store the payload + publish against it.
async function createProbeMaterial({ ownerUserId, title, courseId, reportMode, projectId, probeConfig, payloadStatus, sourceText, ocrAttempts }) {
  const client = getClient();
  if (!client) throw new Error('createProbeMaterial requires Supabase to be configured');
  if (!ownerUserId) throw new Error('createProbeMaterial: ownerUserId is required');
  const row = { owner_user_id: ownerUserId, title: title || null, course_id: courseId || null, report_mode: reportMode || 'none', project_id: projectId || null, probe_config: probeConfig || null };
  // Migration 090: a scanned upload is created 'awaiting_text' — read, but NOT
  // carving, because the professor has to see the OCR'd text first. Every other
  // caller omits both fields and keeps today's behavior (the column default is
  // still 'decomposing'), so this is additive.
  if (payloadStatus) row.payload_status = payloadStatus;
  if (sourceText !== undefined && sourceText !== null) row.source_text = sourceText;
  // The OCR read that PRODUCED this parked row is itself an attempt against the
  // spend ceiling (Taylor ruled 2026-08-28). It is seeded here rather than left
  // to the column default because a retry re-reads the WHOLE page selection —
  // every pass costs the same, so a free first read is a 25% higher ceiling than
  // lib/ocr.js documents. Callers that did not run OCR omit the field and keep
  // the column default of 0.
  if (Number.isInteger(ocrAttempts)) row.ocr_attempts = ocrAttempts;
  const { data, error } = await client
    .from('probe_materials')
    // probe_config (#185): optional prof-set probe-mode config bag. null when unset
    // → every mode behaves as today (additive, backward-compatible).
    .insert(row)
    .select('material_id')
    .single();
  if (error) throw new Error(`createProbeMaterial failed: ${error.message}`);
  return data.material_id;
}

// Store the Decomposer payload + flip 'decomposing'→'ready'. Owner-scoped so a
// prof can only write their own material. The payload holds the SERVER-ONLY
// answer key — it is never selected into a client response (see getProbeResult).
// probeConfig (optional, #210): the FULL replacement config bag, written in the
// same statement as the payload. Used by runDecomposeJob to fold in the derived
// Gap-Finder scan size, which can only be computed once the payload exists. Pass
// null/undefined to leave probe_config exactly as it was — the column is NOT
// touched then, so every existing caller keeps today's behavior.
async function setProbePayload(materialId, ownerUserId, payload, probeConfig) {
  const client = getClient();
  if (!client) throw new Error('setProbePayload requires Supabase to be configured');
  const patch = { probe_payload: payload, payload_status: 'ready' };
  if (probeConfig !== undefined && probeConfig !== null) patch.probe_config = probeConfig;
  // STATUS-GUARDED (2026-07-31, intent-check): only a material still 'decomposing'
  // accepts a payload. Without this, a job the stranded-sweep already gave up on
  // could come back minutes later and write 'ready' over the 'failed' the learner
  // was already told about — and the configure path would then publish it, leaving a
  // published probe nobody is routed to (published-but-never-taken, the exact defect
  // the poll fix targeted, re-created from the server side). Mirrors the guard
  // publishProbeMaterial already carries.
  // A 0-row no-op is the INTENDED outcome here, not a silent failure: it means the
  // sweep already ruled, and that ruling stands. The learner's route back is
  // re-minting via POST /api/projects/:id/probe, which now allows a retry when the
  // existing material is 'failed'.
  const { error } = await client
    .from('probe_materials')
    .update(patch)
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .eq('payload_status', 'decomposing');
  if (error) throw new Error(`setProbePayload failed: ${error.message}`);
}

// ---------------------------------------------------------------------------
// The professor's framing for his own class (blocker #4, 2026-08-31).
// ---------------------------------------------------------------------------
// Merged INTO probe_config rather than given its own column: probe_config is
// already the prof-set config bag (#185), already read back by runDecomposeJob,
// and already travels with the material everywhere it needs to. A column would
// have been a migration plus a second thing to remember to select.
//
// STATUS-GUARDED AWAY FROM 'published'. A published material's link is in a
// syllabus and learners may be mid-scan; the framing is what a re-carve would run
// on, so letting it change under them is the same defect as re-carving a designed
// project. Guarded here AND at the route, because this is the write that lasts.
// Returns true when a row moved, false when the guard refused it.
async function saveProbeClassFraming(materialId, ownerUserId, framing) {
  const client = getClient();
  if (!client) throw new Error('saveProbeClassFraming requires Supabase to be configured');
  const { data: existing, error: readErr } = await client
    .from('probe_materials')
    .select('probe_config, payload_status')
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .maybeSingle();
  if (readErr) throw new Error(`saveProbeClassFraming read failed: ${readErr.message}`);
  if (!existing) return false;
  if (existing.payload_status === 'published') return false;
  // SPREAD, never replace: probe_config carries `mode` and the derived
  // `gapfinder_target_areas`, and clobbering those would silently downgrade the
  // material to a mode-less carve — the exact failure getProbeMaterialForReview's
  // comment warns about one function up.
  const next = { ...(existing.probe_config || {}) };
  if (framing) next.class_framing = framing; else delete next.class_framing;
  const { error } = await client
    .from('probe_materials')
    .update({ probe_config: next })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .neq('payload_status', 'published');
  if (error) throw new Error(`saveProbeClassFraming failed: ${error.message}`);
  return true;
}

// Replace the carve on a material the professor has NOT published yet — the
// landing point for both a re-carve under his framing and a hand-edited question.
//
// GUARDED TO 'ready', which is the whole safety story: 'decomposing' means a carve
// is already in flight and this would race it, and 'published' means learners are
// on it. setProbePayload cannot be reused — it guards on 'decomposing' because it
// is the FIRST write, and this one is by definition a second.
// Returns true when a row moved, false when the guard refused it.
async function replaceProbePayload(materialId, ownerUserId, payload) {
  const client = getClient();
  if (!client) throw new Error('replaceProbePayload requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    .update({ probe_payload: payload })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .eq('payload_status', 'ready')
    .select('material_id');
  if (error) throw new Error(`replaceProbePayload failed: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

// Write probe_config wholesale on an UNPUBLISHED material (#344 item 6). The
// design session's confirm step lands here: the whole confirmed plan plus the legacy
// projections buildProbeConfigFromPlan computed.
//
// GUARDED TO 'ready'. A published material's link is in a syllabus and learners may
// be mid-scan holding unit ids from its payload; re-pointing the scan under them is
// the same defect as re-carving a designed project. The CALLER composes the object
// (buildProbeConfigFromPlan spreads over the existing one) — this writes what it is
// given, so a caller that forgets to spread clobbers, and that is the caller's test
// to have, not a merge hidden down here where nobody would look for it.
// Returns true when a row moved, false when the guard refused.
async function setProbeConfig(materialId, ownerUserId, probeConfig) {
  const client = getClient();
  if (!client) throw new Error('setProbeConfig requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    .update({ probe_config: probeConfig })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .eq('payload_status', 'ready')
    .select('material_id');
  if (error) throw new Error(`setProbeConfig failed: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

// Move a 'ready' material back to 'decomposing' so a re-carve can run through the
// existing runDecomposeJob path unchanged — that job's own writes are guarded on
// 'decomposing', so without this flip a re-carve would complete and then silently
// drop its result. Guarded to 'ready' so it can never pull a published material
// out from under a class.
async function markProbeMaterialDecomposing(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('markProbeMaterialDecomposing requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    .update({ payload_status: 'decomposing' })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .eq('payload_status', 'ready')
    .select('material_id');
  if (error) throw new Error(`markProbeMaterialDecomposing failed: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

// Publish a material so the entry gate (getProbePayload status check) accepts it.
// Owner-scoped + status-guarded: only a 'ready' material publishes — you can't
// publish one that never decomposed (prevents no_payload cause C). The configure
// endpoint calls this right after setProbePayload; the real prof-review UX will
// gate it behind a human OK.
async function publishProbeMaterial(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('publishProbeMaterial requires Supabase to be configured');
  const { error } = await client
    .from('probe_materials')
    .update({ payload_status: 'published', published_at: new Date().toISOString() })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .eq('payload_status', 'ready');
  if (error) throw new Error(`publishProbeMaterial failed: ${error.message}`);
}

// Mark a material 'failed' (decompose threw after retries, or a write failed
// post-decompose). Owner-scoped. Lets the status poll distinguish a real failure
// from an in-flight 'decomposing' so the prof isn't stuck polling forever.
// Requires migration 029 (widens the payload_status CHECK to include 'failed').
async function markProbeMaterialFailed(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('markProbeMaterialFailed requires Supabase to be configured');
  const { error } = await client
    .from('probe_materials')
    .update({ payload_status: 'failed' })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId);
  if (error) throw new Error(`markProbeMaterialFailed failed: ${error.message}`);
}

// ============================================================
// THE SCANNED-SOURCE REVIEW STOP (migration 090)
// ============================================================
//
// A material sitting at 'awaiting_text' has been uploaded and OCR'd, and is
// waiting on the professor to read the text before anything is carved from it.
// It is a REAL persisted state, not a live page — he can close the tab mid-edit
// and come back to his corrections.
//
// AUDIT: sweepStrandedDecomposes below filters on payload_status='decomposing',
// so it does NOT touch a parked material. That is deliberate: nothing expires a
// material out from under the professor while he is still reading it.

// Read a parked material for the review screen. Owner-scoped — a non-owner or
// unknown id returns null so the endpoint 404s rather than confirming the id
// exists. NEVER selects probe_payload (the server-only answer key).
async function getProbeMaterialForReview(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('getProbeMaterialForReview requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    // probe_config rides along because the ACCEPT step has to start the carve
    // with the same config the professor set at create time — runDecomposeJob
    // reads opts.probeConfig to derive the Gap-Finder scan size and
    // opts.assessmentFormat to shape Pre-Test seeds. Dropping it here would
    // silently downgrade every parked probe to a mode-less carve.
    .select('material_id, title, payload_status, source_text, ocr_attempts, probe_config, created_at')
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .maybeSingle();
  if (error) throw new Error(`getProbeMaterialForReview failed: ${error.message}`);
  if (!data) return null;
  return {
    materialId: data.material_id,
    title: data.title,
    status: data.payload_status,
    sourceText: data.source_text,
    ocrAttempts: data.ocr_attempts,
    probeConfig: data.probe_config,
    createdAt: data.created_at,
  };
}

// Save the professor's in-progress corrections. Owner-scoped and STATUS-GUARDED
// to 'awaiting_text': once he has accepted the text and the carve is running,
// a late save must not rewrite the source out from under it.
async function saveProbeMaterialSourceText(materialId, ownerUserId, sourceText) {
  const client = getClient();
  if (!client) throw new Error('saveProbeMaterialSourceText requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    .update({ source_text: sourceText })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .eq('payload_status', 'awaiting_text')
    .select('material_id');
  if (error) throw new Error(`saveProbeMaterialSourceText failed: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

// Replace the text after an OCR retry and count the attempt in the same
// statement, so a crash between the two cannot leave the counter behind and
// hand the professor unlimited retries.
async function recordProbeMaterialOcrRetry(materialId, ownerUserId, sourceText, attempts) {
  const client = getClient();
  if (!client) throw new Error('recordProbeMaterialOcrRetry requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    .update({ source_text: sourceText, ocr_attempts: attempts })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .eq('payload_status', 'awaiting_text')
    .select('material_id');
  if (error) throw new Error(`recordProbeMaterialOcrRetry failed: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

// The professor accepts the text — 'awaiting_text' → 'decomposing'.
//
// STATUS-GUARDED so a double-click cannot fire two carves over the same
// material: the second update matches no row and returns null, and the caller
// starts no job. This is the same guard shape setProbePayload uses.
//
// Returns the accepted text (so the caller carves exactly what was stored, not
// what a racing request may have sent) or null if this call did not win.
async function acceptProbeMaterialText(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('acceptProbeMaterialText requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    .update({ payload_status: 'decomposing' })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .eq('payload_status', 'awaiting_text')
    .select('material_id, source_text');
  if (error) throw new Error(`acceptProbeMaterialText failed: ${error.message}`);
  if (!Array.isArray(data) || data.length === 0) return null;
  return data[0].source_text;
}

// getProbeMaterialSourceText -- owner-scoped, ONE column. For the scoped re-carve,
// which needs the actual text to generate a flagged node from.
//
// SEPARATE FROM getProbeMaterialConfig ON PURPOSE. That function deliberately returns
// `hasSourceText` (a boolean) rather than the text itself, because its result is what
// the /payload endpoint sends to the browser -- widening it to carry source_text would
// ship the professor's entire uploaded document to the client on every payload fetch,
// on a page that has no use for it. The re-carve is the one caller that genuinely
// needs the bytes, so it gets its own narrow read instead.
async function getProbeMaterialSourceText(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('getProbeMaterialSourceText requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    .select('source_text')
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .maybeSingle();
  if (error) throw new Error(`getProbeMaterialSourceText failed: ${error.message}`);
  return data ? (data.source_text || null) : null;
}

// Boot-time maintenance sweep: any material still 'decomposing' past the cutoff
// is almost certainly STRANDED — its unawaited in-process decompose job died with
// a process restart (see runDecomposeJob's AUDIT). Flip those to 'failed' so the
// prof gets the Try-again affordance instead of an indefinite 'decomposing'.
// Global (NOT owner-scoped) — it's a system maintenance sweep, run at boot. The
// cutoff is well above the ~100s typical decompose, so a genuinely-slow in-flight
// job (same process, still running) is never swept.
async function sweepStrandedDecomposes(maxAgeMs) {
  const client = getClient();
  if (!client) return;   // no DB (dev/test) → nothing to sweep
  const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
  const { error } = await client
    .from('probe_materials')
    .update({ payload_status: 'failed' })
    .eq('payload_status', 'decomposing')
    .lt('created_at', cutoff);
  if (error) throw new Error(`sweepStrandedDecomposes failed: ${error.message}`);
}

// CLIENT-FACING status read for the async configure poll. Owner-scoped, returns
// the status ONLY — NEVER probe_payload (the server-only answer key). A non-owner
// or unknown id returns null → the endpoint 404s (no leak), same as getProbeResult.
async function getProbeMaterialStatus(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('getProbeMaterialStatus requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    .select('payload_status')
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .maybeSingle();
  if (error) throw new Error(`getProbeMaterialStatus failed: ${error.message}`);
  return data ? { status: data.payload_status } : null;
}

// setProbeReportMode IS DELETED (2026-08-28). report_mode is written ONCE, at
// material creation, and never updated again — a professor has no lever on his
// students' sharing level. Nothing else in db.js writes the column; adding a writer
// back is a consent-boundary change, not a refactor.

// Owner-scoped: (re)link the material to a course, or DETACH (courseId null/'' →
// course_id NULL). This link is what the first-session-probe fork looks up by
// course; changing it affects FUTURE sessions only.
async function setProbeMaterialCourse(materialId, ownerUserId, courseId) {
  const client = getClient();
  if (!client) throw new Error('setProbeMaterialCourse requires Supabase to be configured');
  const { error } = await client
    .from('probe_materials')
    .update({ course_id: courseId || null })
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId);
  if (error) throw new Error(`setProbeMaterialCourse failed: ${error.message}`);
}

// Owner-scoped delete — lets the prof clear a stuck-'decomposing' (a process
// restart killed the fire-and-forget job) or unwanted material. sessions.material_id
// is a bare uuid (no FK), so orphaned probe sessions are harmless and left as-is.
async function deleteProbeMaterial(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('deleteProbeMaterial requires Supabase to be configured');
  const { error } = await client
    .from('probe_materials')
    .delete()
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId);
  if (error) throw new Error(`deleteProbeMaterial failed: ${error.message}`);
}

// Owner-scoped review read: the decomposed payload (the ANSWER KEY — owner-only,
// never learner-reachable) + status + report level. Powers the prof's review-before-
// publish screen and supplies report_mode for the /start disclosure lock.
// How many challenge problems this owner generated since `sinceIso` (the per-day cap,
// ruling #164 item 11). THROWS on a read error: the caller refuses rather than letting
// an unknown count through.
async function countChallengeMaterialsSince(ownerUserId, sinceIso) {
  const client = getClient();
  if (!client) throw new Error('countChallengeMaterialsSince requires Supabase to be configured');
  const { count, error } = await client
    .from('probe_materials')
    .select('material_id', { count: 'exact', head: true })
    .eq('owner_user_id', ownerUserId)
    .eq('probe_config->>pedagogy', 'challenge')
    .gte('created_at', sinceIso);
  if (error) throw new Error(`countChallengeMaterialsSince failed: ${error.message}`);
  return count || 0;
}

// The title shown on a professor's materials list (a generated challenge names itself
// once its problem exists). Owner-scoped.
async function setProbeMaterialTitle(materialId, ownerUserId, title) {
  const client = getClient();
  if (!client) throw new Error('setProbeMaterialTitle requires Supabase to be configured');
  const { error } = await client.from('probe_materials').update({ title: String(title).slice(0, 200) })
    .eq('material_id', materialId).eq('owner_user_id', ownerUserId);
  if (error) throw new Error(`setProbeMaterialTitle failed: ${error.message}`);
}

// Duplicate-send guard (migration 113, rulings #156 #158). TRUE = this turn id is new and
// is now claimed; FALSE = the same message already ran. One conditional UPDATE, so two
// copies racing each other cannot both win. turnId is checked against a strict pattern
// by the engine before it reaches this filter string.
async function claimProbeTurn(sessionId, turnId) {
  const client = getClient();
  if (!client) throw new Error('claimProbeTurn requires Supabase to be configured');
  const { data, error } = await client.from('sessions').update({ last_turn_id: turnId })
    .eq('session_id', sessionId)
    .or(`last_turn_id.is.null,last_turn_id.neq.${turnId}`)
    .select('session_id');
  if (error) throw new Error(`claimProbeTurn failed: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

// A turn that failed gives its claim back, so the learner's resend runs (#156).
async function releaseProbeTurn(sessionId, turnId) {
  const client = getClient();
  if (!client) return;
  const { error } = await client.from('sessions').update({ last_turn_id: null })
    .eq('session_id', sessionId).eq('last_turn_id', turnId);
  if (error) console.error(`[db] releaseProbeTurn failed session=${sessionId}: ${error.message}`);
}

async function getProbeMaterialConfig(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('getProbeMaterialConfig requires Supabase to be configured');
  const { data, error } = await client
    .from('probe_materials')
    // probe_config joins here (blocker #4) so the review screen can prefill the
    // professor's framing form from what he saved last time. It is his own text,
    // and this route is already owner-scoped.
    // source_text is selected as a NULL-CHECK ONLY (see the mapper): whether the
    // material can still be re-carved. The text itself is never returned here.
    .select('probe_payload, payload_status, report_mode, project_id, probe_config, source_text, title')
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .maybeSingle();
  if (error) throw new Error(`getProbeMaterialConfig failed: ${error.message}`);
  // FIREWALL (challenge self-serve, ruling #164 item 9). The "owner" of a student's own
  // practice interview IS the test-taker. Every caller of this lookup is professor
  // tooling — the answer-key payload, seed edits, the design chat, publish — so a
  // self-serve challenge reads as not-found here. Its generation/publish path uses the
  // narrower db functions directly (lib/probe/modes/challenge/material.js).
  const pc = (data && data.probe_config) || {};
  if (pc.pedagogy === 'challenge' && pc.audience === 'self') return null;
  // hasSourceText, not sourceText. The caller only needs to know whether a
  // re-carve is possible; shipping the whole source to a browser to answer a
  // boolean would be a payload nobody asked for.
  return data ? { payload: data.probe_payload, status: data.payload_status, reportMode: data.report_mode, projectId: data.project_id, probeConfig: data.probe_config || null, hasSourceText: !!data.source_text, title: data.title || null } : null;
}

// Leak guard helper (migration 040, plan §2.5): is the project a course template?
// Used by GET …/payload to decide whether the answer key may be shown. A learner
// project (is_template=false) is owned BY the test-taker, so owner-scope alone does
// NOT protect its payload — the payload must never be returned for a non-template
// project material. Returns true/false, or null if the project is missing.
async function getProjectIsTemplate(projectId) {
  const client = getClient();
  if (!client || !projectId) return null;
  const { data, error } = await client
    .from('projects')
    .select('is_template')
    .eq('id', projectId)
    .maybeSingle();
  if (error) throw new Error(`getProjectIsTemplate failed: ${error.message}`);
  return data ? !!data.is_template : null;
}

// Non-owner-scoped status + report_mode for a material (NOT the payload). Used by
// the session-start gate + the first-session probe fork (migration 040), which need
// only the status. Deliberately NOT owner-scoped: a STUDENT COPY's probe material is
// owned by the PROFESSOR, so the student taking it (session user ≠ owner) must still
// be able to resolve its status. Safe to expose: status/report_mode are not the
// answer key (the payload stays behind the owner-scoped/leak-guarded reads).
// ADMIN material API (lib/admin-materials.js, Taylor 2026-11-10). NOT owner-scoped:
// the only callers sit behind checkAdminPassword. Never wire these to a learner or
// professor route — the payload is the SERVER-ONLY answer key.
async function getProbeMaterialForAdmin(materialId) {
  const client = getClient();
  if (!client || !materialId) return null;
  const { data, error } = await client
    .from('probe_materials')
    .select('material_id, owner_user_id, title, probe_payload, payload_status, probe_config')
    .eq('material_id', materialId)
    .maybeSingle();
  if (error) throw new Error(`getProbeMaterialForAdmin failed: ${error.message}`);
  return data ? { materialId: data.material_id, ownerUserId: data.owner_user_id, title: data.title,
    payload: data.probe_payload, status: data.payload_status, config: data.probe_config || null } : null;
}

// Replace a material's payload (and title/config) IN PLACE, keeping its status — the
// student link keeps working. Used to fix an answer key on a published material.
// NOT the owner-scoped, ready-guarded replaceProbePayload the design chat uses — a
// distinct name on purpose (the first version reused that name and shadowed it).
// AUDIT: unlike setProbePayload this is NOT status-guarded; the admin route checks the
// row exists and that the unit ids did not change before calling it.
async function adminReplaceProbePayload(materialId, { payload, title, probeConfig }) {
  const client = getClient();
  if (!client) throw new Error('adminReplaceProbePayload requires Supabase to be configured');
  const patch = { probe_payload: payload };
  if (typeof title === 'string' && title) patch.title = title;
  if (probeConfig) patch.probe_config = probeConfig;
  const { error } = await client.from('probe_materials').update(patch).eq('material_id', materialId);
  if (error) throw new Error(`adminReplaceProbePayload failed: ${error.message}`);
}

async function getProbeMaterialStatusById(materialId) {
  const client = getClient();
  if (!client || !materialId) return null;
  const { data, error } = await client
    .from('probe_materials')
    // probe_config added 2026-07-31 (ADDITIVE — every existing caller reads only
    // .status/.reportMode). The re-mint-after-failure path needs the ORIGINAL mode:
    // POST /api/projects/:id/probe treats an absent mode as "base Prober", so a
    // retry that didn't carry the mode forward would silently downgrade a Gap-Finder
    // or Pre-Test probe to the generic one — a silent quality loss on a retry the
    // learner asked for. Config is not the answer key (that's probe_payload), so
    // this stays as safe to expose as status/report_mode.
    .select('payload_status, report_mode, probe_config')
    .eq('material_id', materialId)
    .maybeSingle();
  if (error) throw new Error(`getProbeMaterialStatusById failed: ${error.message}`);
  return data ? { status: data.payload_status, reportMode: data.report_mode, config: data.probe_config || null } : null;
}

// THE PREVIEW FILTER (walk 2026-08-26, blocker 6). Taylor, walking the pilot:
// "I see one started, but that was me. That shouldn't count."
//
// IN ONE LINE: a professor's own session on their own material is not a student,
// so it is dropped before any professor-facing number or roster is built.
//
// "Preview as student" (professor.html:1014) opens /probe.html?materialId=... and
// that mints a REAL session through /api/probe/v2/start under the PROFESSOR's
// user_id -- indistinguishable, in the sessions table, from a student's. There is
// no preview flag to key on and this deliberately does not add one: ownership is
// already recorded, already load-bearing elsewhere, and needs no migration.
//
// SHARED BY BOTH READERS ON PURPOSE. getProbeCompletionCounts feeds the strip and
// getProbeReportsForMaterial feeds the roster + gap map; the SAME session reaches
// the professor through both. Filtering one and not the other is how a number ends
// up right in one view and wrong in the next, so the predicate lives here once.
//
// AUDIT: NOT a PostgREST .neq(). `user_id <> owner` is NULL for a NULL user_id, so
// a .neq() would silently drop every anonymous / pre-auth session from a real
// class -- under-reporting, the worse direction. In JS, `null !== owner` is true
// and the row is KEPT, which is what shapeCompletionCounts' `anon:i` bucketing
// already assumes.
//
// AUDIT: EXPORTED so a THIRD reader can inherit A11. The disclosure ladder lives
// in the pure shapers and the owner-exclusion lives here, so a future reader that
// dutifully "runs the shaper" (as getProbeCompletionCounts' AUDIT instructs)
// inherits the ladder and does NOT inherit this. Any new professor-facing reader
// of `sessions` must call BOTH.
//
// AUDIT: ASSUMES a session under the owner's account was made by the owner. A
// shared lab/department login, or a professor signing a student in on their own
// account, would silently delete a REAL student from the roster, the counts and
// the gap-map denominator -- the under-report direction. Judged not real for the
// pilot (the probe link requires each learner to sign in as themselves), and
// recorded here rather than defended against, because there is nothing in the row
// that could tell the two apart.
//
// AUDIT: FAILS OPEN on a falsy ownerUserId -- the row is kept. Unreachable today
// (getProbeCompletionCounts throws without an owner id, and getProbeReportsForMaterial's
// owner gate returns null first), and open is the right direction anyway: failing
// closed would blank an entire class rather than over-count by one.
//
// AUDIT: a professor who genuinely takes their OWN probe as a learner is now
// invisible in their own report. This also costs the completion strip its one
// self-test: `scoringStuck` can no longer fire on a session the professor drove
// end-to-end himself, so a dead Scorer is now only visible once a real student
// hits it. That is the ruled behaviour, not an oversight --
// their own session is not class data. Someone else's material is unaffected
// (different owner), so a professor taking a colleague's probe still counts.
function isNotOwnersOwnSession(ownerUserId) {
  return (row) => !ownerUserId || !row || row.user_id !== ownerUserId;
}

// Owner-scoped: everything shapeProfReport needs for a material's class report.
// Step 1 OWNER-GATES (and pulls report_mode + the decomposition for principle
// labels); a non-owner / unknown id → null → the handler 404s. Step 2 fetches the
// material's probe sessions. shapeProfReport (pure) then applies the disclosure
// ladder + firewall — this helper just gathers the raw rows.
async function getProbeReportsForMaterial(materialId, ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('getProbeReportsForMaterial requires Supabase to be configured');
  const { data: mat, error: e1 } = await client
    .from('probe_materials')
    .select('report_mode, probe_payload, probe_config')
    .eq('material_id', materialId)
    .eq('owner_user_id', ownerUserId)
    .maybeSingle();
  if (e1) throw new Error(`getProbeReportsForMaterial failed: ${e1.message}`);
  if (!mat) return null; // not found OR not owner — no leak
  const { data: rows, error: e2 } = await client
    .from('sessions')
    // student_share_level is NOT selected (auto-report, 2026-09-01). The column
    // still holds what 23 learners chose, but nothing caps against it any more --
    // shapeProfReport has no ceiling left. Selecting it would hand the shaper a
    // consent input that reads as live and decides nothing.
    // disclosed_mode stays: provenance, and still the value the learner was shown.
    // user_id added 2026-08-26 for THE OWNER'S-OWN-SESSION FILTER below. It is
    // read and dropped here -- it never reaches shapeProfReport and never leaves
    // the server.
    // probe_cards added 2026-08-26 for the AGGREGATE MISCONCEPTIONS block. The
    // column holds the learner's full cards, VERBATIM QUOTES INCLUDED -- only
    // shapeProfReport decides what crosses, and at aggregate it takes `label` and
    // nothing else. Never hand this column to a professor-facing response raw.
    .select('session_id, user_id, created_at, tester_name, probe_completion, phase, disclosed_mode, probe_principle_gaps, probe_prof_report, probe_cards, message_count')
    .eq('material_id', materialId);
  if (e2) throw new Error(`getProbeReportsForMaterial failed: ${e2.message}`);
  // Either carve shape (2026-09-30): reading principle_hierarchy alone dropped every
  // score on new-shape carves (verify test prof-report-shows-no-scores).
  const principleLabels = require('./lib/probe-legacy-view.js').principleLabelsFor(mat.probe_payload);
  // ONE STUDENT = ONE ROW (2026-08-26). shapeProfReport now collapses a learner's
  // repeat attempts, which needs a per-student identity -- but user_id must not
  // reach it (see the note above: it is read and dropped here). So mint an OPAQUE
  // key, stable only within this one report: enough to group by, useless as an
  // identifier if it ever escapes into the response.
  //
  // AUDIT: a null user_id gets NO key, so anonymous rows are never collapsed into
  // one phantom learner -- the direction _latestPerStudent documents.
  const studentKeys = new Map();
  const keyFor = (userId) => {
    if (!userId) return null;
    if (!studentKeys.has(userId)) studentKeys.set(userId, `st${studentKeys.size}`);
    return studentKeys.get(userId);
  };
  const sessions = (rows || []).filter(isNotOwnersOwnSession(ownerUserId)).map((r) => ({
    sessionId: r.session_id,
    studentKey: keyFor(r.user_id),
    createdAt: r.created_at,
    name: r.tester_name,
    completion: r.probe_completion,
    phase: r.phase,
    disclosedMode: r.disclosed_mode,
    principleGaps: r.probe_principle_gaps,
    profReport: r.probe_prof_report,
    cards: r.probe_cards,
    // How full the attempt is (ruling #173): the challenge section keeps a student's
    // FULLER attempt, so a one-message retake never replaces a full interview. Read
    // only to pick an attempt; no shaper sends it to the professor.
    messageCount: r.message_count,
  }));
  // CM-17b: which mode's section shapes this report. Anything but 'challenge' is Gap-Finder.
  const pedagogy = mat.probe_config && mat.probe_config.pedagogy === 'challenge' ? 'challenge' : 'gapfinder';
  return { reportMode: mat.report_mode, principleLabels, sessions, pedagogy };
}

// The student's OWN opt-in level for professor visibility (migration 064, spec
// setStudentShareLevel IS DELETED (auto-report, 2026-09-01). It was the writer for
// the learner's own sharing rung, and there is no rung to set: a completed probe
// reports the learner's name and gaps automatically. The COLUMN
// sessions.student_share_level deliberately STAYS -- 23 learners really did choose
// a level and destroying that record is not part of this change -- but nothing
// writes it any more and nothing reads it to decide visibility.
//
// Its endpoint (POST /api/probe/v2/:sessionId/share-level) is gone with it. Do not
// reintroduce either without re-ruling the consent model; see
// notes/specs/probe_scoring_report_spec.md § Consent.

// Owner-scoped: the professor's materials (newest first) for the prof hub list.
// Status-only metadata — never the payload/answer key.
async function listProbeMaterials(ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('listProbeMaterials requires Supabase to be configured');
  if (!ownerUserId) throw new Error('listProbeMaterials: ownerUserId is required');
  const { data, error } = await client
    .from('probe_materials')
    // #344: probe_payload and source_text ride along ONLY to answer a boolean --
    // is this material designable (a new-shape carve, with a source to re-carve
    // from). The payload itself is the answer key, so it is reduced to `designable`
    // in the mapper below and NEVER leaves this function. A list endpoint that
    // returned every material's carve would be the widest answer-key leak in the
    // product.
    .select('material_id, title, payload_status, report_mode, course_id, created_at, probe_payload, source_text, probe_config')
    .eq('owner_user_id', ownerUserId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(`listProbeMaterials failed: ${error.message}`);
  // A student's own self-serve interviews are practice, not assignments: never listed
  // on the professor dashboard (the self-serve firewall, ruling #164 item 9).
  const isSelfServe = (r) => r.probe_config && r.probe_config.pedagogy === 'challenge' && r.probe_config.audience === 'self';
  return (data || []).filter((r) => !isSelfServe(r)).map((r) => ({
    materialId: r.material_id,
    title: r.title,
    status: r.payload_status,
    reportMode: r.report_mode,
    courseId: r.course_id,
    createdAt: r.created_at,
    // A BOOLEAN, never the carve. `decomposition` is the new-shape marker (see
    // lib/probe-legacy-view.js isNewCarveShape) and source_text is what a re-carve
    // would need; both are required before a design session can run.
    designable: !!(r.probe_payload && Array.isArray(r.probe_payload.decomposition) && r.source_text),
    // Which page a student opens it on (challenge.html vs probe.html).
    pedagogy: r.probe_config && r.probe_config.pedagogy === 'challenge' ? 'challenge' : 'gapfinder',
  }));
}

// Owner-scoped: the raw rows behind the professor's completion strip, for ALL of
// his materials in TWO queries rather than one per card.
//
// IN ONE LINE: "how far did my class actually get, and did the Scorer quietly die
// on any of them" — the question the fall pilot had no way to answer.
//
// The OWNER GATE is the first query: material ids come only from rows already
// filtered by owner_user_id, and the session query is scoped to that id list. A
// caller therefore cannot reach a session belonging to a material they do not own,
// even by guessing a material id — there is no id to pass in. Same posture as
// getProbeReportsForMaterial, widened from one material to the caller's own set.
//
// AUDIT: N+1 avoidance is the whole point (professor.html carried an AUDIT note
// saying a per-card count would mean one fetch per material). If a professor ever
// accumulates enough materials that the .in() list gets unwieldy, page the FIRST
// query — never fall back to a loop over materials.
//
// AUDIT: returns RAW rows. The disclosure ladder is NOT applied here; it lives in
// the pure probeV2.shapeCompletionCounts so it is unit-testable. Any new caller of
// this helper must run the shaper — reading these rows directly would hand a
// professor sessions from students who were promised invisibility.
// AUDIT: ...and the ladder is not the only rule. A11 (the owner's own preview) is
// applied HERE, not in the shaper, so a new reader needs isNotOwnersOwnSession too.
// Running only the shaper gets you privacy and still counts the professor.
async function getProbeCompletionCounts(ownerUserId) {
  const client = getClient();
  if (!client) throw new Error('getProbeCompletionCounts requires Supabase to be configured');
  if (!ownerUserId) throw new Error('getProbeCompletionCounts: ownerUserId is required');

  const { data: mats, error: e1 } = await client
    .from('probe_materials')
    .select('material_id, title, payload_status, report_mode, created_at')
    .eq('owner_user_id', ownerUserId)
    .order('created_at', { ascending: false });
  if (e1) throw new Error(`getProbeCompletionCounts failed: ${e1.message}`);
  if (!mats || !mats.length) return [];

  const ids = mats.map((m) => m.material_id);
  const { data: rows, error: e2 } = await client
    .from('sessions')
    // disclosed_mode is load-bearing, not decorative: it is what keeps a student
    // who was told nothing would be shared out of the counts.
    .select('material_id, user_id, probe_completion, phase, disclosed_mode, probe_scored_at, probe_scoring_started_at, last_activity')
    .in('material_id', ids);
  if (e2) throw new Error(`getProbeCompletionCounts failed: ${e2.message}`);

  const byMaterial = new Map(ids.map((id) => [id, []]));
  for (const r of (rows || []).filter(isNotOwnersOwnSession(ownerUserId))) {
    const bucket = byMaterial.get(r.material_id);
    // Defensive: .in() cannot return a foreign material_id, but a null one would
    // land nowhere and must not throw.
    if (!bucket) continue;
    bucket.push({
      userId: r.user_id,
      completion: r.probe_completion,
      phase: r.phase,
      disclosedMode: r.disclosed_mode,
      probeScoredAt: r.probe_scored_at,
      probeScoringStartedAt: r.probe_scoring_started_at,
      lastActivity: r.last_activity,
    });
  }

  return mats.map((m) => ({
    materialId: m.material_id,
    title: m.title,
    status: m.payload_status,
    reportMode: m.report_mode,
    sessions: byMaterial.get(m.material_id) || [],
  }));
}

// ============================================================
// Dev-prompt drafts (migration 035) — durable replacement for the
// ephemeral prompts/<agent>.dev.md files. server.js mirrors this table in an
// in-memory cache (rehydrated at boot) so its read path stays synchronous.
// ============================================================

// All saved drafts, for the boot-time cache rehydrate. Fail-safe: on error or
// no DB, returns [] → server cache stays empty → every browser gets live.
async function getAllDrafts() {
  const client = getClient();
  if (!client) return [];
  const { data, error } = await client
    .from('prompt_drafts')
    .select('agent, content');
  if (error) {
    console.error('[db] getAllDrafts failed:', error.message);
    return [];
  }
  return (data || []).map((r) => ({ agent: r.agent, content: r.content }));
}

// Upsert one agent's draft. Throws on DB error so the save endpoint returns a
// 500 and the editor shows "Save failed" rather than silently losing the edit.
async function upsertDraft(agent, content, updatedBy) {
  const client = getClient();
  if (!client) throw new Error('upsertDraft requires Supabase to be configured');
  if (!agent || typeof content !== 'string') throw new Error('upsertDraft: agent + content required');
  const { error } = await client
    .from('prompt_drafts')
    .upsert(
      { agent, content, updated_at: new Date().toISOString(), updated_by: updatedBy || null },
      { onConflict: 'agent' },
    );
  if (error) throw new Error(`upsertDraft: ${error.message}`);
}

// Delete one agent's draft (Clear-all / Publish-promote). Throws on DB error.
// Deleting a non-existent row is a harmless no-op (0 rows affected).
async function deleteDraft(agent) {
  const client = getClient();
  if (!client) throw new Error('deleteDraft requires Supabase to be configured');
  const { error } = await client
    .from('prompt_drafts')
    .delete()
    .eq('agent', agent);
  if (error) throw new Error(`deleteDraft: ${error.message}`);
}

// ============================================================
// OPS SNAPSHOT — the five reads behind /api/admin/ops (2026-09-09)
// ============================================================
//
// IN ONE LINE: answers "is anything wrong right now", from tables that already
// record the answer and that nothing has ever read.
//
// WHY IT EXISTS. Every gate in this repo is a PRE-MERGE gate — intent-check,
// blast-radius, contract tests, the risk register, the oracles. All of them ask
// whether a change is correct before it lands. None asks how anyone would find
// out if it broke after it landed. On 2026-09-09 three sessions had been sitting
// in `probe_v2_scoring` for 23, 75 and 81 days: three people who finished a scan
// and got nothing, while risk-register row S1 sat on a list looking hypothetical.
// This is the second half the process was missing, built for the Gap-Finder pilot.
//
// IDS AND COUNTS ONLY — NEVER CONTENT. Nothing here selects a transcript, an
// answer, a score body or a learner's words. An operator page needs to know THAT
// a session is stuck, not what the learner said in it. Widening any select below
// to carry learner content turns an ops tool into a second research surface with
// no consent gate in front of it. That is the line; do not cross it casually.
//
// EVERY READ FAILS SOFT, INDEPENDENTLY. One broken query must degrade its own
// panel and leave the other four standing — a monitoring page that goes blank
// when one table is unhappy is worse than no page, because blank reads as fine.
// Each section returns `{ error: true }` rather than throwing, and the caller
// renders that as a visibly broken panel.
//
// AUDIT: `probe_materials` has no updated_at, so a carve's age is measured from
// `created_at`. A material is created and carved in the same request, so the two
// are within seconds of each other on the path that matters — but a material
// re-carved later will report its ORIGINAL age. Read "hung" as "created a long
// time ago and still decomposing", which is the question being asked anyway.

const OPS_STRANDED_MINUTES = 10;

function minutesSince(iso) {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 60000) : null;
}

// Sessions that entered scoring and never came out.
//
// AUDIT: the threshold is 10 minutes and it is a DECISION, not a default (Taylor
// ruled it 2026-09-09). Scoring normally finishes inside a minute; the stale-lease
// recovery in probe-v2 uses 5 minutes internally, deliberately shorter, because it
// ACTS on what it finds. This page only reports, so it waits longer to avoid
// showing a healthy retry chain as a problem.
async function readStrandedScorings(client) {
  const cutoff = new Date(Date.now() - OPS_STRANDED_MINUTES * 60000).toISOString();
  const { data, error } = await client
    .from('sessions')
    .select('session_id, probe_scoring_started_at, material_id, created_at')
    .eq('phase', 'probe_v2_scoring')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) {
    console.error('[db] ops stranded read failed:', error.message);
    return { error: true };
  }
  // Filtered in JS rather than SQL because probe_scoring_started_at can be NULL —
  // a session stuck in the phase with no lease stamp at all is the WORSE case (it
  // means the claim was cleared without the phase moving), and a SQL `lt` on a
  // NULL column silently drops exactly those rows.
  const rows = (data || [])
    .filter((r) => !r.probe_scoring_started_at || r.probe_scoring_started_at < cutoff)
    .map((r) => ({
      sessionId: r.session_id,
      startedAt: r.probe_scoring_started_at,
      noLeaseStamp: !r.probe_scoring_started_at,
      materialId: r.material_id,
      minutesStuck: minutesSince(r.probe_scoring_started_at || r.created_at),
    }));
  return { thresholdMinutes: OPS_STRANDED_MINUTES, count: rows.length, rows };
}

// Carves that failed outright, and carves still decomposing long past plausible.
async function readCarveTrouble(client) {
  const staleCutoff = new Date(Date.now() - 30 * 60000).toISOString();
  const [materials, projects] = await Promise.all([
    client
      .from('probe_materials')
      .select('material_id, title, payload_status, created_at, ocr_attempts')
      .in('payload_status', ['failed', 'decomposing'])
      .order('created_at', { ascending: false })
      .limit(50),
    client
      .from('projects')
      .select('id, decompose_status, decompose_reason, decompose_attempts, decompose_updated_at')
      .in('decompose_status', ['failed', 'running'])
      .order('decompose_updated_at', { ascending: false })
      .limit(50),
  ]);
  if (materials.error || projects.error) {
    console.error(
      '[db] ops carve read failed:',
      (materials.error || projects.error).message,
    );
    return { error: true };
  }
  const materialRows = (materials.data || []).map((m) => ({
    kind: 'probe material',
    id: m.material_id,
    title: m.title,
    status: m.payload_status,
    // A 'decomposing' row older than the cutoff has lost its process: nothing will
    // ever finish it, and without this flag it is indistinguishable from in-flight.
    hung: m.payload_status === 'decomposing' && m.created_at < staleCutoff,
    reason: null,
    attempts: m.ocr_attempts,
    at: m.created_at,
    minutesOld: minutesSince(m.created_at),
  }));
  const projectRows = (projects.data || []).map((p) => ({
    kind: 'project',
    id: p.id,
    title: null,
    status: p.decompose_status,
    hung: p.decompose_status === 'running' && p.decompose_updated_at < staleCutoff,
    reason: p.decompose_reason,
    attempts: p.decompose_attempts,
    at: p.decompose_updated_at,
    minutesOld: minutesSince(p.decompose_updated_at),
  }));
  const rows = [...materialRows, ...projectRows];
  return {
    count: rows.length,
    failed: rows.filter((r) => r.status === 'failed').length,
    hung: rows.filter((r) => r.hung).length,
    rows,
  };
}

// Generations that never reached the learner (migration 083).
async function readGenerationFailures(client) {
  const since = new Date(Date.now() - 24 * 3600000).toISOString();
  const { data, error } = await client
    .from('generation_failures')
    .select('id, created_at, session_id, endpoint, agent, phase, error_name, error_message, status_code, attempt')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) {
    console.error('[db] ops generation-failure read failed:', error.message);
    return { error: true };
  }
  const rows = data || [];
  const byPhase = {};
  for (const r of rows) byPhase[r.phase || 'unknown'] = (byPhase[r.phase || 'unknown'] || 0) + 1;
  // error_message is read ONLY to classify into a fixed plain-language slug for
  // the ops alert email. The message itself is deliberately NOT put on the row:
  // this snapshot feeds an email to an external service (see lib/ops-alerts.js).
  const { classifyFailureCause } = require('./lib/ops-alerts.js');
  return {
    windowHours: 24,
    count: rows.length,
    byPhase,
    rows: rows.map((r) => ({
      at: r.created_at,
      sessionId: r.session_id,
      endpoint: r.endpoint,
      agent: r.agent,
      phase: r.phase,
      error: r.error_name,
      statusCode: r.status_code,
      attempt: r.attempt,
      cause: classifyFailureCause({ statusCode: r.status_code, errorName: r.error_name, message: r.error_message }),
    })),
  };
}

// Scores that degraded instead of failing — the open half of register row S6.
//
// AUDIT: `_degraded` is written by server.js and, until this function existed,
// read by nothing anywhere in the repo. The marker's whole purpose is to make an
// upstream A4 prompt defect visible in production; a marker nobody queries is the
// same as no marker.
async function readDegradedScores(client) {
  const { data, error } = await client
    .from('scores')
    .select('session_id, score, created_at, rubric_version')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) {
    console.error('[db] ops degraded-score read failed:', error.message);
    return { error: true };
  }
  const rows = (data || [])
    .filter((r) => r.score && typeof r.score === 'object' && r.score._degraded)
    .map((r) => ({
      sessionId: r.session_id,
      at: r.created_at,
      rubricVersion: r.rubric_version,
      // Only the FIELD NAMES that degraded — never the values, which are the
      // learner's own scored content.
      clamped: r.score._degraded.clamped || [],
      dropped: r.score._degraded.dropped || [],
    }));
  return { scanned: (data || []).length, count: rows.length, rows };
}

// What every active subscriber has spent this period, against their cap.
async function readSpend(client) {
  const { data, error } = await client
    .from('subscriptions')
    .select('user_id, status, current_period_start, spend_cap_usd')
    .eq('status', 'active')
    .limit(100);
  if (error) {
    console.error('[db] ops spend read failed:', error.message);
    return { error: true };
  }
  const subs = data || [];
  const rows = await Promise.all(subs.map(async (s) => {
    const spend = await getPeriodSpendUsd(s.user_id, s.current_period_start);
    return {
      userId: s.user_id,
      periodStart: s.current_period_start,
      // null means the read failed. It must NOT render as 0 — that is the exact
      // misreading migration 099's own AUDIT warns about, and it would show an
      // over-cap subscriber as comfortably under.
      spendUsd: spend,
      capUsd: s.spend_cap_usd == null ? null : Number(s.spend_cap_usd),
    };
  }));
  return { count: rows.length, rows };
}

// The whole snapshot. Each section independent; one failure never takes the page.
async function getOpsSnapshot() {
  const client = getClient();
  if (!client) return null;
  const [stranded, carves, failures, degraded, spend] = await Promise.all([
    readStrandedScorings(client).catch(() => ({ error: true })),
    readCarveTrouble(client).catch(() => ({ error: true })),
    readGenerationFailures(client).catch(() => ({ error: true })),
    readDegradedScores(client).catch(() => ({ error: true })),
    readSpend(client).catch(() => ({ error: true })),
  ]);
  return {
    generatedAt: new Date().toISOString(),
    stranded,
    carves,
    failures,
    degraded,
    spend,
  };
}

// -----------------------------------------------------------------------------
// Ops ALERT watermark (migration 102) — what has already been emailed about.
//
// These two are the only persistence lib/ops-alerts.js needs. They live here
// rather than in that module so it stays a pure, injectable policy object with
// no Supabase import of its own.
//
// AUDIT: readOpsAlertWatermark returns `null` for BOTH "no row yet" and "the
// read failed", and those mean opposite things to the alerter — the first seeds
// silently, the second must not be mistaken for it. So a failed read THROWS and
// a missing row returns null. Do not collapse the two.
// -----------------------------------------------------------------------------

async function readOpsAlertWatermark() {
  const client = getClient();
  if (!client) return null;
  const { data, error } = await client
    .from('ops_alert_watermark')
    .select('state')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw new Error(`readOpsAlertWatermark: ${error.message}`);
  // No row = never initialised. The alerter turns this into a silent seed rather
  // than an email containing every problem the database has ever had.
  return data ? data.state : null;
}

async function writeOpsAlertWatermark(state) {
  const client = getClient();
  if (!client) return false;
  const { error } = await client
    .from('ops_alert_watermark')
    .upsert({ id: 1, state, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw new Error(`writeOpsAlertWatermark: ${error.message}`);
  return true;
}

// -----------------------------------------------------------------------------
// Ops DISMISSALS (migration 104) — what the operator has cleared from view.
//
// Deliberately NOT the same store as the alert watermark above. That one is what
// the alerter has emailed about; this is what a human has handled. Clearing a row
// on the page must never silence the email for it, including when it recurs
// during a class — see the migration header for the full reasoning.
// -----------------------------------------------------------------------------

async function readOpsDismissals() {
  const client = getClient();
  if (!client) return [];
  const { data, error } = await client
    .from('ops_dismissals')
    .select('state')
    .eq('id', 1)
    .maybeSingle();
  // AUDIT: a FAILED read returns [] here, unlike readOpsAlertWatermark which
  // throws. The consequences are opposite: an empty watermark makes the alerter
  // re-send the world, while an empty dismissal set just shows Taylor a problem
  // he had already cleared. Showing too much is the safe direction for a page
  // whose job is to not miss anything, so this one fails OPEN.
  if (error) return [];
  return (data && data.state && Array.isArray(data.state.cleared)) ? data.state.cleared : [];
}

/**
 * Adds keys to the cleared set, pruning it against the keys currently live in the
 * snapshot. `liveKeys` is every key the page can presently show.
 *
 * AUDIT: the prune is why an item that ages out and later recurs is shown again —
 * its key is dropped while it is absent. Passing an empty or partial liveKeys
 * would therefore silently un-dismiss everything, so the caller must pass the
 * whole snapshot's keys, not just the section being cleared.
 */
async function addOpsDismissals(keys, liveKeys) {
  const client = getClient();
  if (!client) return false;
  const existing = await readOpsDismissals();
  const live = new Set(liveKeys || []);
  const next = [...new Set([...existing, ...keys])].filter((k) => live.has(k));
  const { error } = await client
    .from('ops_dismissals')
    .upsert({ id: 1, state: { cleared: next }, updated_at: new Date().toISOString() },
      { onConflict: 'id' });
  if (error) throw new Error(`addOpsDismissals: ${error.message}`);
  return true;
}

/** Undo. `keys` empty means "restore everything". */
async function removeOpsDismissals(keys) {
  const client = getClient();
  if (!client) return false;
  const existing = await readOpsDismissals();
  const drop = new Set(keys || []);
  const next = (keys && keys.length) ? existing.filter((k) => !drop.has(k)) : [];
  const { error } = await client
    .from('ops_dismissals')
    .upsert({ id: 1, state: { cleared: next }, updated_at: new Date().toISOString() },
      { onConflict: 'id' });
  if (error) throw new Error(`removeOpsDismissals: ${error.message}`);
  return true;
}

// -----------------------------------------------------------------------------
// Growth counters — the half of the ops page that is not about failure.
//
// Every other read on /ops.html answers "what is broken". During pilot week the
// question "is anyone actually using this" is asked just as often, and answering
// it currently means opening Supabase. These are counts only: no ids, no names,
// no learner content.
//
// AUDIT: "today" is the SERVER's UTC day, not Taylor's local day. A session at
// 7pm Mountain lands in tomorrow's bucket. Stated rather than fixed because the
// number is a pulse, not an accounting figure — but do not build anything that
// reconciles against it without reading this line first.
// -----------------------------------------------------------------------------

async function getGrowthSnapshot() {
  const client = getClient();
  if (!client) return { error: true };

  const startOfDayUtc = new Date();
  startOfDayUtc.setUTCHours(0, 0, 0, 0);
  const since = startOfDayUtc.toISOString();

  // head:true + count:'exact' asks Postgres for the count and NO rows, so none of
  // this pulls learner content across the wire.
  const count = async (table, build) => {
    let q = client.from(table).select('*', { count: 'exact', head: true });
    if (build) q = build(q);
    const { count: n, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    return n || 0;
  };

  try {
    // paying* counts SUBSCRIPTION ROWS, i.e. conversions ever — a cancelled
    // subscriber still converted once. activeNow filters on status, so the two
    // diverge as soon as anyone churns, and that divergence is the useful signal.
    const [sessionsToday, sessionsTotal, payingToday, payingTotal, activeNow] = await Promise.all([
      count('sessions', (q) => q.gte('created_at', since)),
      count('sessions'),
      count('subscriptions', (q) => q.gte('created_at', since)),
      count('subscriptions'),
      count('subscriptions', (q) => q.eq('status', 'active')),
    ]);
    return { sessionsToday, sessionsTotal, payingToday, payingTotal, activeNow };
  } catch (err) {
    // Same rule as every other section: a failed read must render as broken, not
    // as zero. A zero here reads as "nobody used it today", which is a lie that
    // looks exactly like the truth.
    return { error: true, message: err.message };
  }
}

module.exports = {
  saveSessionReview,
  saveCodeReviewUpload,
  saveCodeReviewResult,
  getCodeReview,
  claimProbeTurn,
  releaseProbeTurn,
  countChallengeMaterialsSince,
  setProbeMaterialTitle,
  isEnabled,
  // User reports (migration 107) — the account-menu feedback box.
  addUserReport,
  getUserEmail,
  // Ops snapshot (2026-09-09) — the five reads behind /api/admin/ops.
  getOpsSnapshot,
  OPS_STRANDED_MINUTES,
  // Ops alert watermark (migration 102) — lib/ops-alerts.js only.
  readOpsAlertWatermark,
  writeOpsAlertWatermark,
  // Ops dismissals (migration 104) — the /ops.html clear button.
  readOpsDismissals,
  addOpsDismissals,
  removeOpsDismissals,
  // Growth counters — sessions and conversions, counts only.
  getGrowthSnapshot,
  // Dev-prompt drafts (migration 035)
  getAllDrafts,
  upsertDraft,
  deleteDraft,
  // Probe v2 bridge (migration 028)
  beginScoring,
  getProbeState,
  saveProbeState,
  persistProbeReports,
  persistProbeCards,
  touchProbeScoringLease,
  claimProbeRecoverySlot,
  resetProbeRecoverySlot,
  getProbeTranscriptForOwner,
  saveProbeClassFraming,
  setProbeConfig,
  mintProbeDesignSession,
  replaceProbePayload,
  markProbeMaterialDecomposing,
  insertGenerationFailure,
  insertProjectCoachTurn,         // #397, migration 124 — project coach watch log
  getLatestProjectCoachTurn,
  upsertStepVerdicts,             // Jev scorer, migration 116/123
  getLearnerNamesForSession,      // Jev de-identifier names
  insertPrincipleGeneration,      // #328, migration 093 — the within-principle bar's series
  checkPrincipleGenerationTable,  // #328 — boot tripwire: the insert is fire-and-forget, so a
                                  // missing migration 093 is otherwise completely silent
  getLatestPrincipleGeneration,   // #328 — the monotonic floor's source of truth
  appendPendingRecarveRequests,
  getPendingRecarveRequests,
  setPendingRecarveRequests,
  updateProjectDecomposition,
  getFluencyDrillState,
  setFluencyDrillState,
  setProbeTransfer,
  getProbeTransfer,
  countProbeExchanges,
  getProbePayload,
  getProbeConfig,
  getPublishedProbeMaterialByCourse,
  getProbeResult,
  mintProbeV2Session,
  getOwnProbeSessionForMaterial,
  getProbeStartAgreements,
  getActiveProbeSessionForProject,
  mintFluencyDrillSession,
  convertSessionToProbeV2,
  setProjectStage,
  setProbeIncomplete,
  markProbeResultsDelayed,
  createProbeMaterial,
  setProbePayload,
  publishProbeMaterial,
  markProbeMaterialFailed,
  // Scanned-source review stop (migration 090)
  getProbeMaterialForReview,
  saveProbeMaterialSourceText,
  recordProbeMaterialOcrRetry,
  acceptProbeMaterialText,
  getProbeMaterialStatus,
  getProbeMaterialConfig,
  getProjectIsTemplate,
  getProbeMaterialStatusById,
  getProbeMaterialForAdmin,
  adminReplaceProbePayload,
  getProbeReportsForMaterial,

  listProbeMaterials,
  getProbeCompletionCounts,
  isNotOwnersOwnSession,   // A11 -- any new professor-facing sessions reader must apply it
  deleteProbeMaterial,
  setProbeMaterialTitle,
  sweepStrandedDecomposes,
  setProbeMaterialCourse,
  recordChatExchange,
  writeChatExchange,
  tagTurnPrinciple,
  __resetPrincipleColumnCheck: () => { principleColumnMissing = false; },
  PERSIST_AGENT_LABELS,
  checkAgentLabelDrift,
  __setMockClient,
  getSessionOwnerStrict,
  getProjectOwnerStrict,
  __testClient,
  updateSession,
  updateSessionPhase,
  setSessionCloseState,
  listSessions,
  getSession,
  getSessionMeta,
  deleteSession,
  streamAllForCsv,
  recordTokenUsage,
  recordEmptyTurnDiag, // #176 empty-turn forensic writer (migration 052)
  recordSynthesisRetry, // #193 synthesis-retry forensic writer (migration 057)
  listTokenUsage,
  healthCheck,
  // Phase 2B paywall
  getProfile,
  setOnboardingCompleted,
  setInstructorRole,
  getInstructorRole,
  userHasAnyCourse,
  // Server-side consent persistence + per-user state (migration 018)
  getMyState,
  setConsent,
  recordTermsAcceptance,
  getLatestTermsAcceptance,
  atomicDecrementCredit,
  // Subscriptions ($7.99/mo full access, migration 099)
  getSubscription,
  getSubscriptionByStripe,
  upsertSubscription,
  getPeriodSpendUsd,
  SUBSCRIPTION_ACTIVE_STATUSES,
  SUBSCRIPTION_GRACE_STATUSES,
  // Why Summit free-taste entitlement (migration 032)
  getWhySummitEntitlement,
  claimFreeSession,
  consumeFreeSession,
  hasCompletedProbe,
  getLatestCompletedProbeReport,
  refundCreditAndLog,
  insertSessionStub,
  insertDemoSessionStub,
  // Phase 2C/Stripe payments
  atomicGrantCredits,
  atomicStripeRefund,
  recordStripeEventIfNew,
  // Phase 2C beta posture
  addInterestSignup,
  // User-scoped session reads (cross-device history)
  listMySessions,
  getMySession,
  // User-scoped session rename/delete (owner-checked)
  deleteMySession,
  deleteAccount,
  ACCOUNT_USER_SCOPED_DELETES,        // exported so the contract test pins the exact table list
  ACCOUNT_SESSION_ORPHAN_TABLES,
  ACCOUNT_EMAIL_KEYED_TABLES,
  ACCOUNT_RETAINED_TABLES,
  renameMySession,
  // Code redemption (bypass + credit codes)
  atomicRedeemCode,
  // Agent 4 scoring (migration 009)
  createScore,
  getLatestScoreForSession,
  listScoresForSession,
  // Projects feature (migrations 012 + 013)
  createProject,
  setProjectProbe,
  listProjects,
  getProject,
  getProjectProbeRouting,
  updateProject,
  deleteProject,
  createProjectSourceFile,
  listProjectSourceFiles,
  deleteProjectSourceFile,
  getProjectSourceText,
  getProbeMaterialSourceText,
  getProjectMasterGameplan,
  getProjectLearnerInterest,
  saveProjectLearnerInterest,
  getProjectInterestHooks,
  saveProjectInterestHooks,
  setProjectMasterGameplan,
  getProjectDecomposedSource,
  setProjectDecomposedSource,
  getProjectDecomposition,
  getProjectDecompositionLinks,
  clearProjectDecomposeOutput,
  setProjectDecomposeOutput,
  setProjectDecomposeStatus,   // migration 075 / #263
  getProjectDecomposeStatus,   // migration 075 / #263
  getProbeCarveCacheEntry,     // migration 103 — probe carve reuse
  putProbeCarveCacheEntry,     // migration 103
  recordProbeCarveCacheHit,
  recordProbeCarveOutcome,   // migration 106 — carve failure rate, per attempt    // migration 103
  getDecomposeProgress,
  setDecomposeChunk,
  clearDecomposeProgress,
  getProjectNextEpisode,
  setProjectNextEpisode,
  getProjectWorldState,
  setProjectWorldState,
  listProjectMemories,
  listCrossProjectStyleMemories,
  listActiveStyleNodes,
  applyStyleNodeOps,
  recordMemory,
  upsertFluencyNode,
  writeCanonicalFluencyNodes,
  propagateCanonicalCorrection,   // #128 shared canonical layer (089)
  CANONICAL_COLUMNS,              // exported so the contract test pins the exact column set
  createFluencyUpload,
  listFluencyUploads,
  getFluencyUpload,
  writeFlashcardFluencyNodes,
  deleteFluencyUpload,
  appendFluencyTrace,
  listFluencyNodes,
  listEncodedNodeKeys,
  markFluencyNodesSharpenDue,
  setFluencyNodeIgnored,
  listFluencyScopesForUser,
  setEncodingStatus,
  getEncodingStatus,
  claimEncodingJob,
  appendFluencyRep,
  appendFluencySpeedItem,
  setFluencyNodePartial,
  appendSharpSentence,
  getSharpSentences,
  getFluencyRepsByNodeIds,
  getFluencySessionReps,
  getFluencySpeedItemsByNodeIds,
  getFluencyTracesByNodeIds,
  // Day 3 helpers (project session stats)
  countClosedSessions,
  findUnfinishedProjectSession,
  getMostRecentScoreGaps,
  getMostRecentProbeScore,
  getMostRecentScore,
  // Courses feature (migration 016)
  createCourse,
  listCoursesForUser,
  enrollByCode,
  getCourseForOwner,
  listCourseItems,
  createCourseItem,
  updateCourseItem,
  deleteCourseItem,
  deleteZeroSessionCopiesByTemplate,
  updateCourse,
  deleteCourse,
  // Slice 3: student-copy instantiation + student view
  getOrCreateStudentCopy,
  getCourseLight,
  isEnrolledIn,
  getCourseStudentView,
  listPublishedCourseProbes,
  getCourseTemplateItem,
  // Probe experiment (migration 019)
  getCohortForUser,
  recordExperimentEvent,
  setProbeReport,
  getProbeReport,
  // Seeded session / paid-project (migration 026)
  getMostRecentProbeWithGaps,
  getOwnedProbeWithGaps,
  seedProjectFromProbe,
  getProbeCarryForSeed,
  // Cohort routing (migration 020)
  getBypassCodeMetadata,
  setExperimentCohort,
};
