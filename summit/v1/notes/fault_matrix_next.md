# Fault matrix — parked work (paused 2026-11-09, Taylor)

Paused so today goes to one pattern: a call that keeps failing must give up and tell the
student. Pick these up after that lands. Tool: `FAIL_AT=<call>:<mode>` + `node scripts/fault-matrix.js`.

## Step 1 — is it still used? (DB reads approved 2026-11-09: prod aggregate count, staging journeys)
- Old probe chat + taste turn — `lib/probe-chat.js:597`, `:712` (endpoints `probe-chat`, `probe-taste`)
- Architect mode 2 — `lib/architect-mode2.js:263` (endpoint `architect_mode2`)
- Per call: student-reachable route? flag on in staging/prod? prod `token_usage` count + last date (30 days).
  Yes/no per call; Taylor decides delete vs freeze. Add nothing for unused calls.

## Step 2 — FAIL_AT names (labels only, one commit, gate green with the switch off)
- Force-finish scan report `server.js:9266`; A4 scoring `server.js:6220`; summary +
  continue-summary `server.js:6685`, `:6770`; challenge generate/grade/writer
  (`generate.js:92`, `grade.js:170`, `writer.js:117`); Jev (`decide.js:69`, `grade.js:185`).
- Pitfall: `tests/contracts/legacy-model-sites.test.js:78` pins createMessage's argument
  count. If a call-site label breaks it, stop and show Taylor rather than edit the pin.

## Step 3 — reach the four that never fired
- chat + close-detect: fake Anthropic vendor (chunked SSE, mid-stream stall, 429/529) via
  ANTHROPIC_BASE_URL; it must answer every tool in the journey, not just chat. Separate commit.
- closing-problem grade: a SEPARATE sample probe with seeds (changing the shared one flips
  every pilot test).
- misconception match: flag is on; confirm the skip (likely: no catalog for the sample material).
- Jev: the switch must throw JevUnavailableError. TypeSafe URL is env-configurable (TYPESAFE_API_URL).
- Fixtures in their own commit.

## Step 4 — run the new rows
error, timeout, keeps-failing, slow 10s, slow 60s. Screen + what got saved (staging DB).
Challenge mode with CHALLENGE_MODE_ENABLED on locally. One table, tag each STUCK /
wrong-data cell with the pilot flow it breaks (`notes/specs/cs111_pilot_flows.md`).
