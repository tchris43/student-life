-- 099_token_usage_test_harness_backfill.sql
--
-- IN ONE LINE: flip the 7,400+ deploy-gate stub rows in token_usage to
-- is_test = true (nothing is deleted), and correct the now-stale is_test
-- column comment.
--
-- ORDER MATTERS -- APPLY ONLY AFTER THE CODE FIX IS ON main
-- The writer is the deploy gate itself, so it is live on every developer
-- machine until token-usage.js#isTestHarness() ships. Applying this first
-- just means the next gate run lands a fresh batch behind the backfill.
-- Re-run the SELECT below before and after; it is idempotent, so a second
-- application after a straggler batch is safe and expected.
--
-- WHAT WENT WRONG
-- #227 stopped MOCK-MODE rows reaching the production DB. It did not cover a
-- unit test that deliberately CLEARS TEST_MOCK_ANTHROPIC in order to exercise
-- a real code branch behind a mocked Anthropic *client* --
-- tests/unit/call-model-with-tool-streaming.test.js does exactly that, by
-- design and correctly. That test still loads a .env pointing at PRODUCTION,
-- so from 2026-08-12 every gate run inserted 12 stub rows as is_test = false:
-- 1 decompose-runner + 1 synthesis + 10 decompose_source. 7,400+ rows by
-- 2026-09-01, against a real corpus of ~5,400 -- i.e. the cost table read as
-- more than twice the traffic that actually happened.
--
-- WHY THE PREDICATE IS THREE COLUMNS, NOT ONE
-- The tell is the FIXED token counts: the stub's canned response carries
-- input_tokens = 10 / output_tokens = 20 on every row. Real calls never repeat
-- exact counts. Matching on model alone would be wrong even though it happens
-- to be equivalent today (divergence measured at zero on 2026-09-01): A2 runs
-- on claude-haiku-4-5, so genuine bare-haiku learner rows can appear at any
-- time, and flipping one of those to is_test = true would hide real traffic
-- from every cost read -- the same silent error pointed the other way.
-- session_id IS NULL narrows it further at zero cost: all 7,554 stub rows carry
-- a null session_id (the headless carve has no session), so the clause excludes
-- nothing we mean to flag while ruling out every learner row that has one.
--
-- REVERSIBILITY: is_test is a flag, not a delete. The audit trail is preserved
-- in full and the rows remain readable via the dashboard's ?include_test=1.

-- Count before (expect ~7,400+; re-check immediately before applying).
-- SELECT count(*) FROM token_usage
--  WHERE is_test = false AND model = 'claude-haiku-4-5'
--    AND input_tokens = 10 AND output_tokens = 20 AND session_id IS NULL;

UPDATE token_usage
   SET is_test = true
 WHERE is_test = false
   AND model = 'claude-haiku-4-5'
   AND input_tokens = 10
   AND output_tokens = 20
   AND session_id IS NULL;

-- Count after (expect 0).
-- SELECT count(*) FROM token_usage
--  WHERE is_test = false AND model = 'claude-haiku-4-5'
--    AND input_tokens = 10 AND output_tokens = 20 AND session_id IS NULL;

-- The 063 comment named only the two env vars that existed then. A third
-- signal now sets the flag, and it is the one the #350 leak needed.
COMMENT ON COLUMN token_usage.is_test IS
  'True for synthetic/eval traffic. Set when TEST_MOCK_ANTHROPIC=1, when SUMMIT_SYNTHETIC_TRAFFIC=1, or when the process is a test run (SUMMIT_TEST_HARNESS=1 or NODE_TEST_CONTEXT set by `node --test`) -- see token-usage.js#isSyntheticTraffic. Mock-mode and test-harness rows are additionally refused the DB outright; only SUMMIT_SYNTHETIC_TRAFFIC rows (real, billed eval calls) are written. The admin cost dashboard excludes all of these unless ?include_test=1.';
