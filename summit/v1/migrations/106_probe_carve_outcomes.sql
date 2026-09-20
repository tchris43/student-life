-- Migration 106 — make the probe carve's failures countable
--
-- IN ONE LINE: record what happened on every probe carve — how many attempts it took,
-- why any of them were refused, and whether the professor silently ended up with the
-- LEGACY decomposer instead of Scott's — so "the decomposer is flaky" stops being a
-- feeling and becomes a number.
--
-- ============================================================
-- WHY (traced 2026-09-19, from Taylor's "it's slow and it feels random")
-- ============================================================
-- Three facts, none of them about the prompt:
--
--   1. THE PROBE CARVE NEVER RETRIED. server.js's loop retries on a THROWN error only.
--      A DECLINE — runProbeCarve returning ok:false, which is what no_tool_use and
--      invalid actually are — fell straight through to the legacy carve and broke out
--      of the loop. One attempt, then a different agent quietly did the work.
--
--   2. NOTHING RECORDED THE DOWNGRADE. The material is marked ready either way, so a
--      probe carved by the old agent is indistinguishable from one carved by Scott's.
--      A professor could be running a pedagogy nobody chose for them.
--
--   3. THERE WAS NO DENOMINATOR. `probe_materials` carries payload_status and nothing
--      else about the carve — no attempt count, no reason, no source size. The failure
--      RATE on the path the fall pilot runs on was literally unanswerable.
--
-- The projects path has had all of this since #263 (decompose_attempts, the diag blob,
-- bucketed reasons). The probe path — the pilot path — simply never got it, the same way
-- it had no stream watchdog until 2026-09-15.
--
-- ============================================================
-- WHY A TABLE AND NOT COLUMNS ON probe_materials
-- ============================================================
-- One upload can produce several attempts, and the interesting question is per-ATTEMPT
-- ("how often does a first draw get refused") not per-material ("did it eventually
-- work"). Columns would force the per-attempt detail into a blob and make the one query
-- anyone actually wants — a failure rate by reason — a JSON dig instead of a GROUP BY.
--
-- It is also append-only, which keeps it out of the way of the carve itself: nothing
-- here is read on the upload path, so a write failure costs a row, never a professor.
--
-- ⚠ APPEND-ONLY AND ORPHAN-SAFE. ON DELETE CASCADE, so deleting a material takes its
-- carve history with it. Migration 096's account-deletion list is keyed by NAME, so this
-- table must be added to it (db.js SESSION_ORPHAN_TABLES / the account-deletion list) or
-- a deleted account leaves rows behind. See project_summit_account_deletion memory.

create table if not exists probe_carve_outcomes (
  id              bigserial primary key,
  material_id     uuid not null references probe_materials(material_id) on delete cascade,
  owner_user_id   uuid,

  -- How many probe-carve attempts had been spent when this row was written. 1 on a
  -- clean first draw.
  attempts        int  not null default 1,

  -- NULL means the probe carve succeeded. Otherwise the decline reason straight out of
  -- lib/probe-carve.js: 'no_tool_use', 'invalid', 'truncated', 'disabled',
  -- 'not_a_probe', or a thrown error's message.
  reason          text,

  -- THE SILENT-DOWNGRADE FLAG. True when the legacy decomposer produced the payload the
  -- professor actually got. This is the column that answers "is Scott's decomposer
  -- really the one running in the pilot".
  used_legacy     boolean not null default false,

  -- True when the material was terminally failed rather than falling back.
  failed          boolean not null default false,

  -- Served out of the migration-103 carve cache: no model call, no attempt spent. Kept
  -- so a cache hit is not counted as a clean carve and does not inflate the success rate.
  served_from_cache boolean not null default false,

  -- Per-attempt detail: [{ attempt, reason }]. The summary above is what gets queried;
  -- this is what gets read when a specific upload needs explaining.
  declines        jsonb not null default '[]'::jsonb,

  -- THE SIZE HYPOTHESIS. Taylor, 2026-09-19: "it feels pretty random." Whether failures
  -- track with how big the professor's file is has never been checkable, because the
  -- size was never stored next to the outcome. One column turns that into a query.
  source_chars    int,

  created_at      timestamptz not null default now()
);

-- The two reads this table exists for: one material's history, and the failure rate.
create index if not exists probe_carve_outcomes_material_idx
  on probe_carve_outcomes (material_id, created_at desc);
create index if not exists probe_carve_outcomes_created_idx
  on probe_carve_outcomes (created_at desc);

-- ⚠ REQUIRED: a new table with no GRANT returns 42501 on first real use, and the
-- failure looks like a broken carve rather than a missing permission. See
-- project_supabase_data_api_grant_change memory — this has bitten before.
grant select, insert on probe_carve_outcomes to service_role;
grant usage, select on sequence probe_carve_outcomes_id_seq to service_role;

-- Row-level security: nothing client-side reads this. service_role bypasses RLS, so
-- enabling it with no policy is the correct closed default.
alter table probe_carve_outcomes enable row level security;

-- ============================================================
-- THE QUERIES THIS WAS BUILT FOR
-- ============================================================
--   -- failure rate by reason, last 30 days
--   select coalesce(reason, 'ok') as reason, count(*)
--   from probe_carve_outcomes
--   where created_at > now() - interval '30 days' and not served_from_cache
--   group by 1 order by 2 desc;
--
--   -- how often does a professor silently get the OLD decomposer
--   select used_legacy, count(*) from probe_carve_outcomes group by 1;
--
--   -- does failure track with file size (Taylor's open question)
--   select reason is not null as failed,
--          count(*), round(avg(source_chars)) as avg_chars,
--          percentile_cont(0.5) within group (order by source_chars) as median_chars
--   from probe_carve_outcomes where source_chars is not null group by 1;
