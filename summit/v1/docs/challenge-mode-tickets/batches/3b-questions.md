# Batch 3b — question sheet (started early)

CM-04 + CM-13 + CM-14. CM-04's section was written for Batch 1a on 2026-10-26 and moved here
when ring 1 switched to a walking skeleton. Re-check its "Today" before answering; CM-13 and
CM-14 get their sections when the batch starts.

Write your answer under each **Answer:**.

---

## CM-04 · The registry picks the mode from the session (STEER)

**Is "Today" still accurate?** Partly. `modeFor` already takes the session's locked pedagogy
(#141) and the validator is picked per mode (`lib/probe/wiring.js:66`). What's still true: no
start path tells the mint which pedagogy to stamp, so every session is stamped `gapfinder`
(`db.js:6971`), and when the material's config read fails mid-turn, the browser's `probeMode` wins
(`lib/probe/modes/gapfinder/index.js:94`, fed by `lib/probe/engine.js:1027`).

1. **RULING (decision 2):** Where should a material say it's a challenge material, and what
   should the existing `probe_config.mode` key keep meaning?
   **Answer:**

2. If the material's config can't be read **when the session is minted**, what gets stamped? The
   stamp is permanent (#141), so a bad read during a challenge start would lock that student into
   Gap-Finder for the whole session.
   **Answer:**

3. A session stamped with a pedagogy name the registry doesn't know (a typo, or a mode that was
   removed) silently runs Gap-Finder today (`lib/probe/modes/index.js:42`). Once challenge exists,
   that would grade an interview with the Gap-Finder grader. What should happen instead?
   **Answer:**

**Test names: Taylor writes.** Suggested:
- "given a material configured as challenge, when a session is minted, then it is stamped challenge"
- "given a failed config read mid-turn, then the base Prober runs, never the browser's value"
- "given a session stamped with an unknown pedagogy, then <your answer to 3>"

**Your test names:**

---

