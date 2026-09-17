-- Migration 103 — stop paying for a probe carve we already did
--
-- IN ONE LINE: remember the carve we produced for a professor's uploaded material, so
-- uploading the same material again serves the stored carve instead of spending another
-- four minutes and another dollar on Opus.
--
-- WHY (measured in production)
-- A carve emits ~15,000 output tokens on Opus 5 at ~$1 per upload and ~255 seconds
-- (lib/probe-carve.js says both numbers on the call itself). Scott burned ~19 attempts
-- on one Isaiah chapter. Every re-upload of identical material pays the whole cost again
-- for an answer we already computed, and the professor waits the whole four minutes again
-- while a "decomposing…" screen he cannot interrupt counts up.
--
-- ============================================================
-- WHY THE PROBE CARVE AND NOT THE PROJECT CARVE (Taylor, 2026-09-16)
-- ============================================================
-- This started life on the PROJECT carve (lib/decompose-runner.js) and was moved. The
-- difference is about the INPUTS, not the mechanism:
--
--   * A PROBE carve depends on the uploaded material AND NOTHING ELSE. runProbeCarve
--     takes the source text, a prompt, and a `classFraming` block that nothing has ever
--     passed (server.js says so at its own call site: it exists "for when the Intake's
--     notes are wired into the carve"). So the material alone is a COMPLETE key here —
--     not a compromise.
--   * A PROJECT carve also varies with the project's scope description and the learner's
--     gap map, none of which is in this digest. A cache keyed on source text alone there
--     would serve one project's carve to a differently-scoped project, silently.
--
-- The project carve is therefore deliberately NOT cached, and there is no dormant
-- half-cache left behind in decompose-runner.js to suggest otherwise. What the two paths
-- DO share is one function: `sourceHashOf` (lib/decompose-runner.js), which is also what
-- #273's attempt-budget reset hashes with. One definition of "the same bytes", so the two
-- questions can never disagree about it.
--
-- ============================================================
-- probe_carve_cache — one row per (owner, source text)
-- ============================================================
--
-- WHY A TABLE AND NOT A COLUMN ON probe_materials. A material row IS the upload — one
-- row per upload, carved once, and a re-upload creates a NEW material row. So a column
-- beside `payload` could only ever describe the carve the row already has; it could never
-- answer "has this professor carved this text before, under some other material id?",
-- which is the entire question. A separate table also makes the reuse legible in one
-- query.
--
-- ⚠ THE DANGEROUS FAILURE IS A HIT THAT SERVES THE WRONG CARVE. A cache that returns
-- someone else's decomposition hands a professor material he never uploaded — and hands
-- his STUDENTS a diagnostic built on it — silently, with nothing downstream able to tell.
-- Three defenses, all structural:
--
--   1. OWNER SCOPING IS PART OF THE KEY, not a filter applied afterwards. The UNIQUE
--      constraint is (user_id, source_hash) and every read passes both. Two professors
--      who upload the same public-domain chapter each carve it once and neither can ever
--      see the other's row. That is a deliberately worse hit rate for a guarantee that
--      cannot be lost to a forgotten WHERE clause.
--   2. THE HASH IS OF THE EXTRACTED TEXT the model actually receives, not of the
--      uploaded file. Two different PDFs can extract to the same text (and should then
--      share a carve); the same PDF can extract differently after an extractor change or
--      a different page selection (and must then NOT share one).
--   3. source_hash IS NOT UNIQUE ON ITS OWN. Deliberate — see 1.
--
-- ⚠ ONLY THE PUBLISHED PROMPT'S CARVES ARE CACHED — AND TODAY THAT IS ALL OF THEM.
-- server.js neither reads nor writes this table when a DRAFT Probe Decomposer prompt is
-- in play, because draft and published prompts are live AT THE SAME TIME, alternating per
-- browser, so a draft carve stored here would be served to a production upload of the
-- same material and vice versa. As of 2026-09-16 that guard is INERT: no route passes a
-- draft into the probe carve (they pass `draftsOptedIn`, which reaches the LEGACY carve's
-- prompt only), so every probe carve runs the published prompt. The guard is written for
-- the day drafts reach this carve — and if that lands under a different opt name it will
-- not fire, so it has to be updated with the wiring.
--
-- NO TTL, ON PURPOSE. A carve of identical material does not go stale on a clock. What
-- CAN invalidate it is a change to the PUBLISHED Probe Decomposer prompt or to the carve
-- model, and neither is in the key (Taylor's default for this build: key = source hash
-- alone). The consequence, stated plainly so it is catchable later: after a published
-- prompt edit, material that was already carved keeps serving the OLD prompt's carve
-- until someone clears the row. `carved_by` records the code path that produced each row
-- so a bulk invalidation has something to select on:
--
--     delete from probe_carve_cache
--      where carved_by = 'probe-carve' and created_at < '<the prompt edit>';
--
-- VISIBILITY. A reused carve writes NO token_usage row, because no model call happens.
-- Without a record of the reuse, cost analysis would see a free carve and quietly
-- conclude carves got cheaper. hit_count / last_hit_at are that record, alongside the
-- `[probe-v2/configure] REUSED` log line for one specific upload. ⚠ Note the collision
-- with the existing rule of thumb: "no token_usage row for a carve" used to mean the
-- call never completed. It now has a second, benign explanation.
--
-- REVERSIBILITY — DROP the table. Every read and write is fail-soft, so the carve path
-- returns to exactly today's behavior: every upload pays.

CREATE TABLE IF NOT EXISTS public.probe_carve_cache (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The OWNER. Half the identity key, never a post-hoc filter. No FK to auth.users
  -- on purpose: account de-identification (migration 096) nulls user_id on retained
  -- rows elsewhere, and this table's row must simply become unreachable rather than
  -- cascade-delete or block. A NULL here can never match a lookup, which is correct.
  user_id      uuid NOT NULL,
  -- sha256, hex, of the EXTRACTED source text — the digest lib/decompose-runner.js's
  -- `sourceHashOf` produces, which is also what projects.decompose_budget_source_hash
  -- carries (migration 079).
  source_hash  text NOT NULL,
  -- The carve itself: the validated decompose_source tool payload, exactly as
  -- db.setProbePayload writes it to probe_materials.payload. Stored whole because it is
  -- consumed whole — a half-populated cache row would be worse than no row.
  payload      jsonb NOT NULL,
  -- Which code path produced this carve. The handle for a future bulk invalidation and
  -- the guard against a SECOND writer with a different payload shape ever being served
  -- here: server.js requires 'probe-carve' on the way out, not just on the way in.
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
CREATE INDEX IF NOT EXISTS idx_probe_carve_cache_last_hit_at
  ON public.probe_carve_cache(last_hit_at DESC) WHERE last_hit_at IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.probe_carve_cache TO service_role;

COMMENT ON TABLE public.probe_carve_cache IS
  'Probe carve reuse (migration 103). One row per (user_id, source_hash) holding the '
  'validated carve payload produced for that exact extracted source text. Read by '
  'server.js runDecomposeJob BEFORE any model call and written after a carve that '
  'landed. Owner scoping is part of the key, never a filter: a hash hit from another '
  'user must never be served. DEV-DRAFT prompt carves are neither read nor written (a '
'guard that is inert until drafts are wired into this carve). The '
  'PROJECT carve (lib/decompose-runner.js) is deliberately NOT cached — it varies with '
  'scope and the gap map, which are not in this key. No TTL: identical material does not '
  'go stale on a clock — but a published prompt change does not invalidate it either, '
  'which is what carved_by exists to make bulk-selectable.';

COMMENT ON COLUMN public.probe_carve_cache.hit_count IS
  'How many carves this row has served. A reused carve writes no token_usage row, so '
  'without this a cache hit looks like a free carve to cost analysis.';
