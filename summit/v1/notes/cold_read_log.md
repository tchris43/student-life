# Cold-Read Log

The running log of AI-written code queued for (or completed) cold-reading. Separate from `cold_read_debt.md` (the older debt tracker) — this is the new canonical cold-read log going forward. Surfaced at session start; anything `queued` >7 days is a drift-risk flag.

**Format:** `<date> · <tier> · <files/sections> — <description> · STATUS [queued | done <date>] · focus: <what to look at>`

---

## Probe master-spec rework

- **2026-06-29 · Drive-design/Watch-mechanism · `lib/probe-v2.js` (`sealProberPayload` + `buildProberMessages` chokepoint) + `tests/unit/probe-v2-prober.test.js` (answer-seal security test)** — Batch 1 of the probe master-spec rework: the answer-seal (AC2). Prober payload now strips every seed/extension `answer`; Scorer keeps the full payload. Allowlist projection so new answer-bearing fields can't silently leak. 146/146 probe-v2 tests green. · **STATUS: queued** · focus: (1) `sealProberPayload` is an allowlist — confirm you're comfortable that a future Decomposer schema field is dropped-by-default rather than forwarded; (2) the rubric is intentionally KEPT on the Prober (spec AC2) even though Scott's rubrics can be answer-adjacent — the one intent call worth re-confirming; (3) the seal lives at the single `buildProberMessages` chokepoint, so no call site can forget. Taylor drove the 3 design calls + watched it land → light pass, not a full audit.
