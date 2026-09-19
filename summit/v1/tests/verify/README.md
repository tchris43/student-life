# tests/verify — one file per reported bug

These are not the permanent suite. Each file here pins **one bug Taylor reported**, so
that "the fix landed" stops being something Claude says and becomes something the
runner shows. They live together because triage starts from a symptom, and because
they should be easy to delete as a group once the fixes are trusted long-term.

The protocol is in `../../../CLAUDE.md` → *"Verification tests — one file per bug, red
before green."* The short version:

1. **One small file per bug, named for the SYMPTOM** — `repeat-problem.test.js`, not
   `problem-selector.test.js`.
2. **A `// @covers <id>` line in the first 40 lines**, even with an invented id
   (`@covers PV1`). Without it the test is invisible to `npm run guarantees` and
   passes or fails where nobody is looking.
3. **Red before green.** Run it against the broken code FIRST and confirm it fails for
   the assertion's reason — not a crash, not a bad import, not a missing fixture. A
   test never seen failing has proven nothing. A test that cannot be made to fail gets
   deleted, not kept.
4. **Spot-check per tier, not per bug.** One real manual click-through per tier before
   the final smoke test, to confirm the assertion matches the screen.

## Running them

```
npm run test:verify      # just this folder, seconds
npm test                 # full deploy gate — runs these too, in the unit tier
npm run guarantees       # dashboard; @covers rows from here appear alongside the rest
```

## Wiring (why a new folder was not enough)

Four places had to learn about this directory, or it would have passed silently
forever. They all read it from `tests/test-dirs.js`:

| Consumer | What it would have missed |
|---|---|
| `tests/run-unit.js` | the files never run in the gate |
| `tests/guarantees/run-suite.js` | no pass/fail status on the dashboard |
| `tests/guarantees/build.js` | the `@covers` claims count for nothing |
| `tests/guarantees/locate.js` | dashboard rows with no source to check them against |

`run-suite.js`'s cache fingerprint also watches this directory — without that, edits
here would not bust the cache and the dashboard would serve yesterday's greens.

**Filenames must be unique across `tests/unit/` and `tests/verify/`.** Results are
attributed by basename everywhere; `test-dirs.js` throws on a collision rather than
let two files merge into one dashboard row.
