-- Migration 103 — stop paying for a carve we already did
--
-- IN ONE LINE: remember the carve we produced for a given block of source text, so
-- re-uploading the same bytes serves the stored decomposition instead of spending
-- another four minutes and another dollar on Opus.
--
-- WHY (measured in production)
-- A carve is ~$0.30–$1.00 and ~255 seconds, and emits ~15,000 output tokens on
-- Opus 5. Scott burned ~19 attempts on one Isaiah chapter. Every byte-identical
-- re-upload today pays the whole cost again for an answer we already computed:
-- lib/decompose-runner.js's scheduled path CLEARS the stored carve when the source
-- changes and re-runs, and "the source changed" is decided by the upload event, not
-- by the bytes. A professor who re-uploads after a hiccup waits another 4–5 minutes.
--
-- THE HASH ALREADY EXISTED AND WAS USED FOR SOMETHING ELSE.
-- projects.decompose_budget_source_hash (migration 079) is the sha256 of the same
-- extracted source text. It answers "is this DIFFERENT material, so reset the attempt
-- budget?" — a question about the counter, not about the artifact. This migration is
-- not "add hashing"; it is "the hash we already compute should also be able to answer
-- *have we carved these exact bytes before*".
--
-- ============================================================
-- decompose_cache — one row per (owner, source text)
-- ============================================================
--
-- WHY A TABLE AND NOT A COLUMN ON projects. The value of the cache is precisely that
-- it survives the thing that destroys the carve: clearProjectDecomposeOutput wipes
-- master_decomposed_source / master_decomposition on every re-upload, and any column
-- living beside them would be wiped with them (or would have to be carefully exempted,
-- which is the same bug waiting for the next person to add a column to that UPDATE).
-- A separate table also makes the reuse legible in one query.
--
-- ⚠ THE DANGEROUS FAILURE IS A HIT THAT SERVES THE WRONG CARVE. A cache that returns
-- someone else's decomposition hands a professor material he never uploaded, silently,
-- and nothing downstream can tell. Three defenses, all structural:
--
--   1. OWNER SCOPING IS PART OF THE KEY, not a filter applied afterwards. The UNIQUE
--      constraint is (user_id, source_hash) and every read passes both. Two different
--      users who upload the same public-domain chapter each carve it once and neither
--      can ever see the other's row. That is a deliberately worse hit rate for a
--      guarantee that cannot be lost to a forgotten WHERE clause.
--   2. THE HASH IS OF THE EXTRACTED TEXT the model actually receives, not of the
--      uploaded file. Two different PDFs can extract to the same text (and should then
--      share a carve); the same PDF can extract differently after an extractor change
--      (and must then NOT share one).
--   3. source_hash IS NOT UNIQUE ON ITS OWN. Deliberate — see 1.
--
-- NO TTL, ON PURPOSE. A carve of identical bytes does not go stale on a clock. What
-- CAN invalidate it is a change to the Decomposer prompt or to the carve's context
-- shape, and neither is expressed here: the key is the source hash alone (Taylor's
-- default for this build). The consequence, stated plainly so it is catchable later:
-- after a Decomposer prompt edit, a project whose source was already carved will keep
-- serving the OLD prompt's carve until someone clears the row. `carved_by` records the
-- code path that produced each row so a bulk invalidation has something to select on.
--
-- VISIBILITY. A reused carve writes NO token_usage row, because no model call happens.
-- Without a record of the reuse, cost analysis would see a free carve and quietly
-- conclude carves got cheaper. hit_count / last_hit_at on this row are that record,
-- alongside `cache_hit` in projects.decompose_diag (migration 101) which says it about
-- one specific run. ⚠ Note the collision with migration 101's own prose: "no
-- token_usage row for this carve" used to mean the model call never completed. It now
-- has a second, benign explanation, and decompose_diag.cache_hit is what tells them
-- apart.
--
-- REVERSIBILITY — DROP the table. The runner treats a missing table as a permanent
-- cache miss (the reads are fail-soft), so the carve path returns to exactly today's
-- behavior: every upload pays.

CREATE TABLE IF NOT EXISTS public.decompose_cache (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The OWNER. Half the identity key, never a post-hoc filter. No FK to auth.users
  -- on purpose: account de-identification (migration 096) nulls user_id on retained
  -- rows elsewhere, and this table's row must simply become unreachable rather than
  -- cascade-delete or block. A NULL here can never match a lookup, which is correct.
  user_id      uuid NOT NULL,
  -- sha256, hex, of the EXTRACTED source text — the same digest
  -- projects.decompose_budget_source_hash carries (migration 079).
  source_hash  text NOT NULL,
  -- The carve itself, in the same three pieces setProjectDecomposeOutput writes
  -- atomically to projects. Stored together for the same reason they are written
  -- together: a half-populated cache row would be worse than no row.
  prose        text  NOT NULL,
  decomposition jsonb NOT NULL,
  links        jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Which code path produced this carve. The handle for a future bulk invalidation
  -- (e.g. "drop everything carved before the 2026-10 Decomposer prompt edit").
  carved_by    text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- The reuse record. See VISIBILITY above.
  hit_count    integer NOT NULL DEFAULT 0,
  last_hit_at  timestamptz,
  UNIQUE (user_id, source_hash)
);

-- The lookup is always (user_id, source_hash); the UNIQUE constraint's index already
-- serves it. This one exists for the cost query — "how much has the cache saved" is a
-- scan by recency, not by key.
CREATE INDEX IF NOT EXISTS idx_decompose_cache_last_hit_at
  ON public.decompose_cache(last_hit_at DESC) WHERE last_hit_at IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.decompose_cache TO service_role;

COMMENT ON TABLE public.decompose_cache IS
  'Carve reuse (migration 103). One row per (user_id, source_hash) holding the prose, '
  'decomposition and links a completed carve produced for that exact extracted source '
  'text. Read by lib/decompose-runner.js BEFORE any model call and written after a '
  'successful store. Owner scoping is part of the key, never a filter: a hash hit from '
  'another user must never be served. No TTL — a carve of identical bytes does not go '
  'stale on a clock — but it is NOT invalidated by a Decomposer prompt change either, '
  'which is what carved_by exists to make bulk-selectable.';

COMMENT ON COLUMN public.decompose_cache.hit_count IS
  'How many carves this row has served. A reused carve writes no token_usage row, so '
  'without this a cache hit looks like a free carve to cost analysis.';
