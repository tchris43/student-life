-- Migration 015: session rename + safe session delete
--
-- Context: user-facing "rename / delete past chats" (2026-05-28). Two changes,
-- both ALTERs on EXISTING tables (no new GRANTs required).
--
-- 1. sessions.title — a user-editable name for a chat. NULL means the UI falls
--    back to the derived first-message preview (listMySessions).
--
-- 2. credit_refunds_owed.session_id FK → ON DELETE SET NULL. Deleting a session
--    that ever had a synthesis-failure refund would otherwise FAIL on the FK
--    (the original constraint had no ON DELETE action). We do NOT want to
--    cascade-delete a financial/audit row when a user deletes a chat — SET NULL
--    preserves the refund record (amount/reason/user/time) and just severs the
--    session pointer. session_id was made nullable in migration 003, so SET NULL
--    is valid here.
--
-- Other FKs into sessions already cascade safely:
--   messages, scores (009), learner_memories (013) → ON DELETE CASCADE.

-- ✅ COLD-READ VERIFIED 2026-05-28

-- 1. Session title
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS title text;

-- 2. Refund FK → ON DELETE SET NULL (preserve audit row, allow session delete)
ALTER TABLE public.credit_refunds_owed
  DROP CONSTRAINT IF EXISTS credit_refunds_owed_session_id_fkey,
  ADD  CONSTRAINT credit_refunds_owed_session_id_fkey
       FOREIGN KEY (session_id)
       REFERENCES public.sessions(session_id)
       ON DELETE SET NULL;
