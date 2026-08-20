-- =====================================================================
-- 086 — projects.next_episode (new) + projects.world_state text -> jsonb
-- =====================================================================
-- IN ONE LINE: project sessions stop getting an Agent-2 brief, so the authored
-- script for the next session needs a home (next_episode), and the world-carries-
-- forward note this project already keeps has to grow from a sentence into a
-- structure (world_state).
--
-- CONTEXT (shared-todos #305, spec at notes/specs/project_mode_a1a2_cut_spec.md).
-- Scott cut runtime Agent 1 and Agent 2 out of project sessions. What Agent 2 used
-- to author per-session moves to the Master-Architect, which runs AFTER a session
-- and authors the NEXT one's episode against the world's real end state:
--
--     A3 close -> A4 (score) -> A5 (writes world_state) -> Architect Mode 2
--                                                          (writes next_episode)
--     ... then next session: project Agent 3 READS next_episode.
--
-- =====================================================================
-- PART 1 — next_episode (genuinely new)
-- =====================================================================
-- The world SCRIPT for the upcoming session. Positioning, calibration, and the
-- opening are deliberately ABSENT: Agent 3 authors those live. Shape validated in
-- code at write time (lib/episode-schema.js), not by a CHECK constraint, so a bad
-- episode fails with a readable error the retry can act on.
--
--   { session_index, world_episode, authored_contents{...by archetype},
--     bet_settling_beat, close_spec{form,scope,rubric[]},
--     analogical_map[{unit_id,rating,bridge}], moves[{unit_id,move}] }
--
-- =====================================================================
-- PART 2 — world_state: text -> jsonb. READ THIS BEFORE APPLYING.
-- =====================================================================
-- THIS COLUMN ALREADY EXISTS. Migration 054 (todo #121 W3, 2026-07-25) added it as
-- `text`: a free-form note Agent 3 emits on end_loop, delivered to Agent 2's next
-- synthesis so the episode opens where the world stood. #305 asks for the same
-- CONCEPT with a richer shape and a different writer (A5), and Scott's spec calls
-- it a replacement for "Agent 2's forecasted persisted world state" — so this is an
-- evolution of the existing column, not a second one beside it. Taylor ruled A
-- (evolve) over B (a separately-named column) on 2026-08-20: two nearly-identically
-- named columns meaning nearly the same thing is its own future bug.
--
--   ⚠ A plain `ADD COLUMN IF NOT EXISTS world_state jsonb` would have SILENTLY
--   NO-OPPED here — the column exists, so nothing would change, and A5 would then
--   write an object into a text column while A2's reader expected a note. No error
--   at any step. That is why this is an ALTER ... TYPE and not an ADD.
--
-- BLAST RADIUS — every consumer of the old text column, checked 2026-08-20:
--   1. db.getProjectWorldState (db.js:2506) — returns the raw column. jsonb comes
--      back through supabase-js already parsed, so a converted legacy note arrives
--      as the same JS string it was before. UNCHANGED.
--   2. server.js:2132, A2's project context — `if (worldState) context.world_state
--      = worldState`, JSON.stringify'd into the block. Works for a string or an
--      object. UNCHANGED.
--   3. db.setProjectWorldState (db.js:2527) — guards `typeof worldState ===
--      'string'` and would REJECT A5's object. Widened in the same commit as this
--      migration; that is the one code change the type change forces.
--
--   Worth recording: the existing A3 writer only ever fires for project sessions
--   (it needs a projectId and skips bypassProjectCurriculum), which is exactly the
--   track A5 is taking over. So A5 supersedes it cleanly rather than competing
--   with it — there is no standalone path still writing notes into this column.
--
-- CONVERSION — to_jsonb() on the existing text turns each note into a JSON string
-- value. Every legacy note is preserved and reads back identically. Nothing is lost
-- and nothing needs backfilling.
--
-- REVERSIBILITY — `ALTER ... TYPE text USING world_state #>> '{}'` returns it,
-- with any object-valued rows (post-cutover A5 writes) coming back as JSON text.
--
-- SCHEMA-CHOICE NOTES
--   - Both columns NULLABLE, no default. NULL is correct for every project today
--     and for session 1 of every new project.
--   - No CHECK constraints. Shape is enforced in code at write time so a bad write
--     fails readably instead of as a constraint violation on the close path.
--   - No new GRANT: service_role already holds the projects grants and a column
--     inherits them. (The 2026-10-30 rule is about new TABLES.)
--
-- DEPLOY ORDER — apply this BEFORE the project-mode code lands. A missing
-- next_episode means Agent 3 opens a project session with no authored world.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS next_episode jsonb;  -- Architect Mode 2 writes; project Agent 3 reads (086)

ALTER TABLE public.projects
  ALTER COLUMN world_state TYPE jsonb USING to_jsonb(world_state);

COMMENT ON COLUMN public.projects.next_episode IS
  'The authored world SCRIPT for the project''s NEXT session (#305, migration 086). Written by '
  'the Master-Architect in its post-session Mode 2, read by project-mode Agent 3 at session '
  'open. Carries session_index, world_episode, authored_contents (by archetype), '
  'bet_settling_beat, close_spec, analogical_map, moves. Deliberately EXCLUDES positioning, '
  'calibration, and the opening — Agent 3 authors those live. Validated at write time by '
  'lib/episode-schema.js. NULL = not yet authored.';

COMMENT ON COLUMN public.projects.world_state IS
  'Where the project''s world actually ended after the last session. Added as text by migration '
  '054 (#121 W3, a free-form note from Agent 3''s end_loop); widened to jsonb by 086 (#305) when '
  'Agent 5 became the project''s sole outbound writer and the note became a per-archetype '
  'structure the Master-Architect reads to author the next episode. Legacy notes survive the '
  'conversion as JSON strings. Deepens across sessions. NULL = no session has closed yet.';
