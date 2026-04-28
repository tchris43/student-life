# Summit Regression Tests

This directory holds scripts that verify previously-fixed bugs stay fixed, plus a live-API verification test. Run before any deploy.

## Running

```bash
cd summit/v1
npm test
```

`npm test` runs `tests/run-gate.js`, which spawns a mock-mode server, waits
for it to be ready, runs both tiers (server bash tests + unit node:test),
then kills the server. One terminal, no manual setup. This is what the
pre-push hook calls.

### Pre-push hook (one-time install per clone)

```bash
git config core.hooksPath .githooks
```

After that, every `git push` runs `npm test` first and blocks on failure.
See `.githooks/pre-push`.

### Manual / escape-hatch commands

```bash
npm run test:manual     # legacy: assumes you started the mock server yourself
npm run test:mock-start # start mock-mode server (Terminal 1 of legacy flow)
npm run test:server     # bash regression tests against an already-running server
npm run test:unit       # node:test client unit tests (no server needed)
```

For live Anthropic verification (manual, costs money, not in deploy gate):

```bash
npm start
# Then in another terminal:
ALLOW_LIVE_TESTS=1 npm run test:live
```

## What's tested

| # | Fix / behavior | Tier | File |
|---|----------------|------|------|
| A | Scott's bug: message-count cap replaced with char cap | Server (bash) | `regression.sh` |
| H | Control: normal conversation (infrastructure smoke test) | Server (bash) | `regression.sh` |
| B | Char cap still rejects truly oversized conversations | Server (bash) | `regression.sh` |
| D | Predictive formula catches tipover-race exchanges | Client unit | `unit/should-auto-continue.test.js` |
| E | Predictive formula accounts for combined conversation + upload | Client unit | `unit/should-auto-continue.test.js` |
| E2 | Big upload alone triggers (isolation) | Client unit | `unit/should-auto-continue.test.js` |
| E3 | Everything small → no auto-continue (negative) | Client unit | `unit/should-auto-continue.test.js` |
| F1 | First message in a fresh session does not trigger | Client unit | `unit/should-auto-continue.test.js` |
| G | `buildContinuationState` produces expected shape with summary | Client unit | `unit/should-auto-continue.test.js` |
| I | Summary-failure fallback surfaces a warning (no silent swallow) | Client unit | `unit/should-auto-continue.test.js` |
| J | Boundary comparison is `>=` (fires AT cap, not past) | Client unit | `unit/should-auto-continue.test.js` |
| K | Live Anthropic cap verification (manual, rare) | Integration | `live_verify.sh` |

## The load-bearing rule

When a test breaks the gate, **fix the test or fix the code — never disable the gate.** A gate that can be waived is theater. See `project_summit_harness_plan.md` — this is the #1 failure mode for the entire harness.

## Adding a new regression

1. Write the test first. Run it against current code. It must fail for the RIGHT reason.
2. Write the fix. Re-run. It must now pass.
3. Add a row to the table above.
4. If the new test requires new infrastructure (mock mode, extracted pure function), add that as scaffolding first — with stubs that let the test fail red before implementation.
