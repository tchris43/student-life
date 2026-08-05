-- 067_token_usage_ttft.sql
--
-- Adds ttft_ms to token_usage: time-to-FIRST-token on streamed calls.
--
--
-- ⚠ APPLY THIS BEFORE DEPLOYING THE CODE.
--
--   Migration first  → safe. Old code just leaves ttft_ms NULL.
--   Code first       → ALL cost tracking silently stops. db.js sends ttft_ms
--                      on every insert; without the column Postgres rejects the
--                      whole row, and the write is fire-and-forget, so the
--                      failure only ever reaches a log line. Same silent-drift
--                      shape as migrations 033, 047, 065, 066.
--
--
-- WHY THIS EXISTS (separate from latency_ms): latency_ms is time to the LAST
-- token. On a streamed call that is what the learner waited through in TOTAL,
-- but it is NOT what they experience as "is this thing alive?" — that is
-- governed by when the first token lands. server.js:4116-4122 documented this
-- gap in an AUDIT comment before there was a column to fix it. Two different
-- questions, two columns; neither replaces the other.
--
--
-- WHAT COUNTS AS THE FIRST TOKEN: the first CONTENT-BEARING delta the drain
-- loop acts on — a text_delta, or an input_json_delta on a forced-tool stream
-- that emits no prose (the decomposer). Deliberately NOT thinking_delta: native
-- thinking is never shown to the learner, so counting it would report progress
-- the user cannot see, which is the exact thing this column exists to measure.
--
--
-- WHY NULLABLE (and no backfill): NULL means "not measured" — true for every
-- row written before today, AND permanently true for every NON-STREAMING call
-- (score, probe-score, synthesis, close-detect). Those block until the whole
-- response is built, so they have no meaningful first-token moment; latency_ms
-- already describes them completely. A DEFAULT 0 would read as "instant" and
-- make the blocking endpoints look like the fastest in the system — precisely
-- backwards. Aggregations must exclude NULLs, as they already do for latency_ms.
--
--
-- VERIFY AFTER APPLYING (ttft should be « latency on streamed endpoints, and
-- NULL on the blocking ones):
--   SELECT endpoint,
--          count(*)                AS calls,
--          count(ttft_ms)          AS ttft_measured,
--          round(avg(ttft_ms))     AS avg_ttft_ms,
--          round(avg(latency_ms))  AS avg_total_ms
--     FROM token_usage
--    WHERE is_test = false
--    GROUP BY endpoint
--    ORDER BY calls DESC;

ALTER TABLE token_usage
  ADD COLUMN IF NOT EXISTS ttft_ms integer;

COMMENT ON COLUMN token_usage.ttft_ms IS
  'Wall-clock ms from request start to the first content-bearing delta on a STREAMED Anthropic call. NULL = not measured, and is the permanent correct value for non-streaming calls (which have no first-token moment). Never zero. Aggregations must exclude NULLs. Pairs with latency_ms (time to LAST token).';
