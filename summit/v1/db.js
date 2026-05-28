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
  const { error: msgErr } = await client.from('messages').insert([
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
  ]);
  if (msgErr) throw new Error(`insert messages: ${msgErr.message}`);
}

// Public fire-and-forget entrypoint. Returns true if Supabase is configured
// (write was spawned), false if not (caller should fall back to file path).
// Errors during the async work are caught and logged — never throw to caller.
function recordChatExchange(args) {
  if (!isEnabled()) return false;
  _writeExchange(args).catch((err) => {
    console.error(
      `[db] recordChatExchange failed session=${args.sessionId}:`,
      err.message,
    );
  });
  return true;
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
    // end_loop transfer_problem state (2026-05-27, migration 011). NULL when
    // no close is in flight. When set, contains {application_problem, tier?,
    // brief_summary?} — A3's tool input persisted across the turn boundary
    // until the user's next message arrives as the unaided application response.
    pendingClose: row.pending_close ?? null,
    // Projects feature (2026-05-27, migration 012). NULL on standalone
    // sessions; UUID when the session belongs to a project.
    projectId: row.project_id ?? null,
    // Standalone-in-project flag (migration 014, 2026-05-27). When true,
    // session has project_id set (memories accumulate) but A2's project
    // context block omits master_gameplan/curriculum/decomposed_source —
    // A2 produces a fresh topic-driven gameplan. Default false.
    bypassProjectCurriculum: !!row.bypass_project_curriculum,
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

function _messageRowToJson(row) {
  return {
    timestamp: row.timestamp,
    role: row.role,
    content: row.content,
    systemPromptChars: row.system_prompt_chars,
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
  return { deleted: !!data };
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
//   created_at                    timestamptz not null default now()
//
// AUDIT: No FK on session_id — non-chat endpoints (audit/summary/continue-summary)
// fire on demand and may not have a session row yet (or session may have consent=false
// so no row was ever inserted). Cost reporting works regardless.

async function _writeTokenUsage(row) {
  const client = getClient();
  const { error } = await client.from('token_usage').insert({
    session_id: row.sessionId,
    endpoint: row.endpoint,
    model: row.model,
    input_tokens: row.inputTokens,
    output_tokens: row.outputTokens,
    cache_creation_input_tokens: row.cacheCreationInputTokens,
    cache_read_input_tokens: row.cacheReadInputTokens,
    created_at: row.createdAt,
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
    .select('user_id, credit_balance, total_paid_sessions, is_bypass')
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
  const { error } = await client.from('sessions').upsert(
    row,
    { onConflict: 'session_id', ignoreDuplicates: true },
  );
  if (error) throw new Error(`insertSessionStub failed: ${error.message}`);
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
// balance decrement, and partial-spend signal capture all happen in one txn.
async function atomicStripeRefund({ paymentIntentId, eventId }) {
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

  const { data, error } = await client.rpc('atomic_stripe_refund', {
    p_payment_intent_id: paymentIntentId,
    p_event_id: eventId,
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
async function listMySessions(userId) {
  const client = getClient();
  if (!client || !userId) return null;

  const { data: sessions, error: sessError } = await client
    .from('sessions')
    .select('session_id, created_at, last_activity, message_count, phase, title')
    .eq('user_id', userId)
    .order('last_activity', { ascending: false, nullsFirst: false });

  if (sessError) {
    console.error(`[db] listMySessions failed user=${userId}:`, sessError.message);
    return null;
  }
  if (!sessions || sessions.length === 0) return [];

  // Get first user message per session in ONE query (avoids N+1). Group by
  // session_id and take the earliest user message as the preview.
  const sessionIds = sessions.map((s) => s.session_id);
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
      title: s.title || null,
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

// Returns array of project summaries for ONE user, ordered by created_at
// desc. Each item includes sessionCount + lastActivity (from sessions).
// Returns null on error, empty array on no projects.
async function listProjects(userId) {
  const client = getClient();
  if (!client || !userId) return null;

  const { data: projects, error } = await client
    .from('projects')
    .select('id, name, scope_description, master_gameplan, created_at')
    .eq('user_id', userId)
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

// Returns { id, name, ..., sourceFiles[], sessions[] } for one project ONLY
// IF user_id matches. CRITICAL: the .eq('user_id', userId) filter is the
// security boundary. Returns null if project not found OR belongs to a
// different user — same response either way to avoid leaking existence.
async function getProject(userId, projectId) {
  const client = getClient();
  if (!client || !userId || !projectId) return null;

  const { data: project, error: projError } = await client
    .from('projects')
    .select('id, name, scope_description, master_gameplan, created_at')
    .eq('id', projectId)
    .eq('user_id', userId)        // LOAD-BEARING: ownership check
    .maybeSingle();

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
    .select('session_id, created_at, last_activity, message_count, phase')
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
    createdAt: project.created_at,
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

// ----- project session stats (Day 3 helpers) -----

// Returns the number of sessions in this project with phase='closed'.
// Used by selectAgent1Prompt to decide between agent1.md (first session)
// and agent1_returning.md (session 2+). Returns 0 on error/no client.
async function countClosedSessions({ projectId }) {
  const client = getClient();
  if (!client || !projectId) return 0;
  const { count, error } = await client
    .from('sessions')
    .select('session_id', { count: 'exact', head: true })
    .eq('project_id', projectId)
    .eq('phase', 'closed');
  if (error) {
    console.error(`[db] countClosedSessions failed project=${projectId}:`, error.message);
    return 0;
  }
  return count || 0;
}

// Returns the gaps array from the most recent scored session in this
// project, or empty array if none. Used by A2 on session 2+ to bias the
// next session's principle_hierarchy toward what's still open.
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


module.exports = {
  isEnabled,
  recordChatExchange,
  __setMockClient,
  updateSession,
  updateSessionPhase,
  setSessionCloseState,
  listSessions,
  getSession,
  getSessionMeta,
  deleteSession,
  streamAllForCsv,
  recordTokenUsage,
  listTokenUsage,
  healthCheck,
  // Phase 2B paywall
  getProfile,
  atomicDecrementCredit,
  refundCreditAndLog,
  insertSessionStub,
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
  renameMySession,
  // Code redemption (bypass + credit codes)
  atomicRedeemCode,
  // Agent 4 scoring (migration 009)
  createScore,
  getLatestScoreForSession,
  listScoresForSession,
  // Projects feature (migrations 012 + 013)
  createProject,
  listProjects,
  getProject,
  updateProject,
  deleteProject,
  createProjectSourceFile,
  listProjectSourceFiles,
  deleteProjectSourceFile,
  getProjectSourceText,
  getProjectMasterGameplan,
  setProjectMasterGameplan,
  listProjectMemories,
  recordMemory,
  // Day 3 helpers (project session stats)
  countClosedSessions,
  getMostRecentScoreGaps,
};
