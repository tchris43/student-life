-- 066_token_usage_latency.sql
--
-- Adds latency_ms to token_usage, so we can measure SPEED, not just cost.
--
--
-- ⚠ APPLY THIS BEFORE DEPLOYING THE CODE.
--
--   Migration first  → safe. Old code just leaves latency_ms NULL.
--   Code first       → ALL cost tracking silently stops. db.js sends latency_ms
--                      on every insert; without the column Postgres rejects the
--                      whole row, and the write is fire-and-forget, so the
--                      failure only ever reaches a log line. Same silent-drift
--                      shape as migrations 033, 047, 065.
--
--
-- WHY NULLABLE (and no backfill): NULL means "not measured", which is the truth
-- for every row written before today. A DEFAULT 0 would read as "instant" and
-- drag every average down, making slow endpoints look fine. token-usage.js
-- aggregate() skips NULL rows instead of counting them as zero.
--
--
-- VERIFY AFTER APPLYING:
--   SELECT endpoint,
--          count(*)              AS calls,
--          count(latency_ms)     AS timed,
--          round(avg(latency_ms)) AS avg_ms,
--          percentile_disc(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95_ms
--     FROM token_usage
--    WHERE is_test = false
--    GROUP BY endpoint
--    ORDER BY calls DESC;

ALTER TABLE token_usage
  ADD COLUMN IF NOT EXISTS latency_ms integer;

COMMENT ON COLUMN token_usage.latency_ms IS
  'Wall-clock ms of the Anthropic call that produced this row. NULL = not measured, NOT zero. Aggregations must exclude NULLs.';
