-- STUCK SESSIONS — scans started in the last 3 days that never reached a report.
-- Run in the Summit Supabase SQL editor (prod or staging). Read-only.
--
-- One row per session, newest activity first:
--   session_id, user (email from auth, else the tester name), phase,
--   started, last_activity (the session row's own stamp) and last_message (the
--   newest transcript row — the better clock if last_activity ever lags).
--
-- PHASES you will see:
--   probe_v2_active      started, never finished (abandoned, or stuck on a turn)
--   probe_v2_scoring     finished, report never landed (scoring failing or slow)
--   probe_v2_incomplete  ended too short to score — no report by design, kept here
--                        so a cluster of them is visible; filter it out if noisy
-- AUDIT: assumes every scan phase is prefixed probe_v2_ (lib/probe/phases.js). A new
-- mode with its own phase names would be missed here.

select
  s.session_id,
  coalesce(u.email, s.tester_name, s.user_id::text) as "user",
  s.phase,
  s.created_at                                       as started,
  s.last_activity,
  (select max(m."timestamp") from messages m where m.session_id = s.session_id) as last_message
from sessions s
left join auth.users u on u.id = s.user_id
where s.created_at >= now() - interval '3 days'
  and s.phase like 'probe_v2_%'
  and s.phase <> 'probe_v2_report'
order by coalesce(
  (select max(m."timestamp") from messages m where m.session_id = s.session_id),
  s.last_activity, s.created_at) desc;
