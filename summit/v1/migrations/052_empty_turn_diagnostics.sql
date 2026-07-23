-- =====================================================================
-- Migration 052 — empty_turn_diagnostics (why did an A3 turn come back empty?)
-- Date: 2026-07-23
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Forensic telemetry for shared-todo #176. An empty A3 (loop-phase) turn —
--   0 chars of visible text — used to silently close+score a session; the
--   isEmptyA3Turn guard (server.js) now makes it recoverable, but we still need
--   to know WHY the model returned empty so we can drive it to zero. One row is
--   written (fire-and-forget) per empty A3 turn from the /api/chat a3EmptyTurn
--   block. The bug is RARE, so stderr alone is insufficient — Render's logs roll
--   off before the next occurrence. A durable row lets Scott/Taylor diagnose
--   weeks later.
--
--   The discriminating signals (see server.js instrumentation):
--     - stop_reason        → max_tokens (thinking ate the turn) / tool_use
--                            (tool-only end_loop, no text) / refusal (filter) /
--                            end_turn (model chose to say nothing).
--     - thinking_block_seen + metadata.thinkingDeltaChars → native thinking
--                            consumed the budget.
--     - text_delta_count   → 0 means no text channel at all; >0 with an empty
--                            stored turn means the thinking-stripper swallowed
--                            everything (honor-system <thinking>).
--     - output_tokens      → nonzero + no visible text ⇒ tokens spent on
--                            thinking / tool JSON, not learner text.
--     - latency_ms         → short ⇒ immediate refusal/error; long ⇒ thinking
--                            exhaustion.
--
-- Schema choice notes:
--   - session_id is text + ON DELETE SET NULL (mirrors experiment_events, mig
--     019): a diagnostic row outlives its session and must not block a session
--     delete. Nullable because a malformed/blank session id is recorded as NULL
--     rather than dropped.
--   - Typed columns for the high-value discriminators; a metadata jsonb catch-all
--     for the rest (thinkingDeltaChars, phase, future signals) so new signals
--     don't need a migration.
--   - No consent column: this is server-operating telemetry about model behavior
--     (like token_usage), not a learner research artifact. No transcript text is
--     stored here.
--
-- GRANTs:
--   Service-role only, matching token_usage / experiment_events. Per the
--   2026-10-30 rule, new tables need explicit GRANTs or supabase-js returns
--   42501. Do NOT grant to anon/authenticated — the server is the only writer,
--   and reads are admin/analysis only. No UPDATE/DELETE grant (append-only).
-- =====================================================================


-- =====================================================
-- 1. empty_turn_diagnostics — one row per empty A3 turn
-- =====================================================
CREATE TABLE IF NOT EXISTS public.empty_turn_diagnostics (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id          text REFERENCES public.sessions(session_id) ON DELETE SET NULL,
  agent               text,              -- 'agent3' (loop) — the only empty-guarded path today
  stop_reason         text,              -- max_tokens / tool_use / refusal / end_turn / pause_turn
  output_tokens       integer,
  input_tokens        integer,
  model               text,
  thinking_block_seen boolean,           -- did a native thinking block stream this turn?
  text_delta_count    integer,           -- 0 = no text channel at all
  latency_ms          integer,
  end_loop_detected   boolean,           -- was it a tool-only end_loop turn?
  metadata            jsonb,             -- catch-all: thinkingDeltaChars, phase, future signals
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- Time-ordered scan ("what empty turns fired recently, and why").
CREATE INDEX IF NOT EXISTS idx_empty_turn_diagnostics_created
  ON public.empty_turn_diagnostics(created_at DESC);


-- =====================================================
-- 2. RLS + GRANT — service_role only, append-only
-- =====================================================
ALTER TABLE public.empty_turn_diagnostics ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.empty_turn_diagnostics TO service_role;
