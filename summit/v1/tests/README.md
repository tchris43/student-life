# Summit Regression Tests

This directory holds scripts that verify previously-fixed bugs stay fixed. Run before any deploy.

## Running

```bash
cd summit/v1
bash tests/regression.sh
```

The server must be running locally (`npm start`) before running tests.

## What's tested

Each entry below corresponds to a fix that shipped. If the test fails, something regressed.

| # | Fix | Test file | Notes |
|---|-----|-----------|-------|
|   |     |           |       |

(Populated as regression tests are written.)

## Flagged for future — full regression harness

Once we have 4+ fixes that each deserve a regression test, consider:

1. A proper test runner (Node's built-in `node:test`, or a small framework like `tap`)
2. Client-side test coverage — Playwright for browser flows, or extract pure functions for unit testing
3. Integration into a pre-deploy check (CI or local pre-commit hook) so tests auto-run before code goes live

The current shell-script approach is intentional minimum-viable for L0/L1. Don't build the harness until it's earning its keep.
