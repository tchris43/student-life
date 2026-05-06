# Deploy gate — Taylor notes

Covers `.githooks/pre-push` and `summit/v1/tests/run-gate.js` as one unit.

## What it does (Taylor's narration, 2026-04-25)

The hook fires before every push and causes the tests to be run. In
`run-gate.js`, it basically goes ahead and spawns a server, then probes it
a few times to see if it's up and running before continuing with the gate.
Then it runs all of the regression tests, and if any fail, then it will exit
with a non-zero which will cause git not to push.

## Patterns (added per CLAUDE.md cold-read harness)

Patterns surfaced during the 2026-04-25 cold-read. Each is a generic
programming pattern worth recognizing in interview problems too.

- **Polling-with-deadline** — `waitForReady` polls `probeOnce` every 250ms
  until success or 15s deadline. Generic: "retry a check on an interval,
  give up at deadline."
- **Child-process lifecycle** — `spawn` for the server (async, runs in
  background), `spawnSync` for tests (blocks for result), `kill` for cleanup.
  Pick async vs sync based on whether you need the result before continuing.
- **Signal / exit cleanup** — `process.on('exit'|'SIGINT'|'SIGTERM', killServer)`
  guarantees the server child dies even on Ctrl-C. Without this, a zombie
  holds port 3000 and the next gate run fails the existing-server check.
- **Buffered logging, surface on failure** — server stdout/stderr piped into
  an in-memory string, printed only if the server crashes. Quiet on success,
  verbose on error.
- **Pure helpers split from callers** — `probeOnce` is one HTTP-probe used
  in two contexts: "is something already there?" (in `main`) and "has the
  server become ready?" (in `waitForReady`). Same primitive, two questions.
- **Defensive precondition** — refuse to run when port 3000 is occupied
  rather than testing whatever's there.
- **Exit-code-as-contract** — every layer (test → bash → run-gate.js → hook
  → git) signals pass/fail via exit code. `set -e` in the hook turns any
  non-zero into an immediate hook failure → git aborts the push.

---

*Sections below are Claude-drafted reference content. Taylor to edit or replace
when he has bandwidth — the narration above is the load-bearing part.*

## Why two files instead of one

The hook is the *forcing function* (the thing git checks); `run-gate.js`
is the *gate logic* (mock-server lifecycle + tier orchestration). Hook
stays trivial so it can't have bugs of its own.

## Common failures (seed for DEBUGGING.md)

- "server did not become ready" → check the `--- server log ---` block
  printed after. Usually port collision or `server.js` syntax error.
- "something is already responding" → zombie node.exe from prior gate
  crash; kill it and re-run.
- Hook not firing → `git config core.hooksPath .githooks` wasn't run.
