# DRAFT reply todo for Scott — #361 (awaiting Taylor's approval to send)

Not sent. Taylor approves or edits, then it goes to `shared_todos` as ONE row.

- **task:** `#361 decompose timeout — diagnosed, partly fixed; three things for Scott`
- **owner:** `Scott`
- **created_by:** `Claude (relaying for Taylor)`

---

## notes (the body as it would be sent)

From Taylor (via Claude), 2026-09-11. Follow-up on #361. Scott's report was right that
Isaiah 53 could not decompose, and the rows confirmed every detail he logged. The CAUSE
turned out to be different from both fixes he proposed, so the useful part of this reply
is the correction, plus three things only Scott can settle.

=== WHAT WAS ACTUALLY WRONG ===

Not a size problem and not a budget problem. There is no per-decompose time limit to
raise — the only timer on that path is an IDLE timer that gives up when the model sends
nothing at all for 90 seconds. On Isaiah 53 the model streamed for about three and a half
minutes, went completely silent, and the watchdog killed a generation that was still
alive. A carve that SUCCEEDED the day before ran 5 minutes 44 seconds, longer than any of
the failures — which is how we know nothing was hitting a ceiling.

Chunking would not have helped either: it only triggers above 85,000 characters, and
Isaiah 53 is 17,500. Every failed run shows it was handled as a single chunk. The
map-reduce chunking Scott asked for has been built since August; it has simply never
fired on anything he has uploaded.

DONE: the idle window is now 180 seconds instead of 90, and each failure records how long
it actually streamed before going quiet, so the next one is diagnosable instead of
looking like the previous nineteen.

ALREADY TRUE for the case Scott hit, no work needed: he asked that a decompose which
cannot finish must fail CLEANLY and never write a partial master_decomposition. On the
fresh-carve path — the one every failure in #361 took — it already cannot. The
decomposition is written in a single atomic statement that only runs after every
validation gate passes, and a truncated response arrives as a MISSING result rather than
a half-built one.

One caveat Taylor wants stated rather than glossed: there is a SECOND writer of that
column, the re-carve drain, which grafts a single node into an existing carve without
touching the prose. Each of its writes is atomic too, but whether a re-carve that fails
part-way can leave a partly-grafted decomposition has NOT been checked — it is a
different path from the one Scott's failures took, and nobody has audited it for this.
Flagging it rather than claiming a guarantee that was only verified on one path.

ALSO WORTH KNOWING: the retry ceilings Scott asked about already exist — 3 automatic
attempts, only 2 for a stalled stream specifically, and 9 across a project's lifetime.
The ~19 attempts came from five separate projects each spending its own budget, not from
one runaway loop. Taylor's call today was to keep 2 automatic attempts on a stall rather
than cutting to 1, so a temporary glitch does not present as a permanent failure.

=== THREE THINGS FOR SCOTT ===

**1. Should dense material be chunked even when it is small enough to fit in one pass?**
Claude's recommendation: NO, not yet. Wait for one more Isaiah 53 run against the wider
window first. Chunking a 17,500-character chapter would cut it into pieces well under the
40,000-character minimum the reconcile stitch was designed around, and on verse-by-verse
scriptural material the cross-referencing that makes it hard is exactly what would be
split across the seam. If the wider window does not fix it, this becomes the next lever
and Scott gets to say how small a piece may get before the carve degrades.
→ Scott: agree to wait, or override and chunk now?

**2. Should the decomposer think less hard on dense material so it stalls less?**
Claude's recommendation: NO. It currently runs Opus 5 at medium effort. Lowering it would
stall less and carve worse, and the carve is what every downstream agent builds on.
Raising it is not proposed either. This stays as-is unless the first two fixes both fail.
→ Scott: agree, or is there material where a faster, shallower carve is the right trade?

**3. How urgent is this?** Scott's own row said "[Scott to confirm product priority]" and
left it open. Reynolds' fall pilot runs on the probe path, which this does not touch — so
nothing pilot-facing is blocked. What IS blocked is Scott authoring the densest back-half
chapters at all.
→ Scott: is this ahead of #357 (creator-facing carve editor) and #356 (server-authoritative
scoring), or behind them?

=== ONE THING SCOTT DOES NOT NEED TO ANSWER ===

Whether re-running an identical source should skip the model call. It currently does not,
which is why repeat uploads cost full price. Taylor is holding that as its own item — every
repeat in this incident was a repeat of a FAILURE, and a cache would have blocked exactly
the retries Scott wanted.

Cross-refs: #361 (this), #357, #356.
