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

// ============================================================
// Admin queries — awaited (callers send HTTP responses based on results)
// ============================================================

// Maps a Postgres row (snake_case) to the existing API JSON shape (camelCase),
// so admin-sessions.html keeps working without changes.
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

module.exports = {
  isEnabled,
  recordChatExchange,
  updateSession,
  listSessions,
  getSession,
  getSessionMeta,
  deleteSession,
  streamAllForCsv,
  recordTokenUsage,
  listTokenUsage,
  healthCheck,
};
