-- ============================================================================
-- 113 — a probe turn is run at most once
-- ============================================================================
--
-- IN ONE LINE: sessions.last_turn_id holds the id the page stamped on the last
-- learner message the engine accepted, so a double click or a network retry of the
-- same message is refused instead of running the turn twice (rulings #156, #158).
--
-- STATUS: NOT APPLIED. Written 2026-10-27 (CM-16). Apply to staging AND production.
-- Order does not matter: the engine only claims a turn when the page sends a turnId
-- (challenge.html does; probe.html does not yet), and a claim that errors (column
-- missing) is logged and the turn runs as before — dedupe lost, nothing broken.
--
-- HOW: the claim is one conditional UPDATE (set last_turn_id = X where it is not
-- already X); zero rows updated = this message already ran. A turn that FAILS
-- releases its claim, so the learner's resend of the same message still runs (#156).
-- ============================================================================

alter table public.sessions add column if not exists last_turn_id text;

comment on column public.sessions.last_turn_id is
  'Id the page stamped on the last accepted learner message (CM-16, rulings #156/#158). A repeat of it is refused as a duplicate send.';
