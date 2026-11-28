-- ============================================================================
-- 122 — probe_code_reviews: a coding-review probe's upload and its review
-- ============================================================================
--
-- IN ONE LINE: one row per coding-review probe session — the student's code file, the
-- raw recording that proves every moment, the moves code cut from it, and (later) the
-- review.
--
-- WHY THE RAW RECORDING IS KEPT (Taylor ruled 2026-11-27): it is the proof behind every
-- moment the review cites. The moves can always be re-cut from it; nothing else can.
-- WHAT IS NEVER STORED: the recorder's full file path (it carries the computer
-- username). The reader keeps only the file name, and the check below refuses a path.
-- AUDIT: the RAW recording bytes still contain that path inside every edit event —
-- they are stored as uploaded. Only lib/coding-review/recording.js may read them, and it
-- drops the path. Anything that serves recording_gz_b64 to a browser leaks the username.
--
-- WHO WRITES IT: lib/coding-review (acceptUpload), through db.js saveCodeReviewUpload.
-- WHO READS IT: the coding-review probe mode and its review page.
--
-- STATUS: NOT APPLIED. Apply to staging, then production (SQL editor). New table →
-- needs the explicit GRANT below or supabase-js returns 42501.
-- Rows CASCADE from sessions, so account deletion (which deletes sessions) removes them.
-- ============================================================================

CREATE TABLE IF NOT EXISTS probe_code_reviews (
  session_id        text        PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,
  file_name         text        NOT NULL CHECK (file_name <> '' AND file_name !~ '[\\/]'),
  code              text        NOT NULL,
  recording_gz_b64  text        NOT NULL,
  recording_sha256  text        NOT NULL,
  recording_bytes   integer     NOT NULL CHECK (recording_bytes > 0),
  duration_ms       integer     NOT NULL CHECK (duration_ms >= 0),
  moves             jsonb       NOT NULL,
  focus             jsonb       NOT NULL DEFAULT '[]'::jsonb,
  review            jsonb,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE probe_code_reviews ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON probe_code_reviews TO service_role;
