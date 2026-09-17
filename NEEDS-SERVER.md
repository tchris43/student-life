# NEEDS-SERVER — the three hunks `pretest-door-flag` could not apply itself

Branch `pretest-door-flag`, 2026-09-17. `summit/v1/server.js` is owned by
`billing-polish` today, so this branch did not touch it. Everything else is done and
green.

## Read this first: the branch is SAFE TO MERGE WITHOUT THESE HUNKS

Both client pages treat a missing answer as **off**. With `server.js` untouched the
server never sends `doorFlags` and never lists `pretest`, so the professor sees exactly
one door and exactly one probe mode — byte-for-byte today's behavior. The doors test
proves that case explicitly (`with no word from the server, exactly one door`).

What is missing without these hunks is only the **on** switch: setting
`PRE_TEST_DOOR_ENABLED=1` in Render would do nothing. The flags are real and tested;
they just have no delivery path to the browser until `server.js` carries them.

Apply these when `billing-polish` lands, in one pass. All three are additive.

## Hunks 2 and 3 go together or not at all

`PRE_TEST_DOOR_ENABLED` covers two surfaces of ONE product decision: the probe mode a
professor can create (hunk 2) and the dress-rehearsal door in the design chat (hunk 3).
Applying only one half-opens Pre-Test — a professor offered a dress rehearsal in the
design chat for a mode he cannot create, or the reverse. Take both or neither. Hunk 1 is
a prerequisite for both.

## Turning a flag back OFF needs a restart, not just a dashboard edit

`DOOR_FLAGS` is read once at boot, matching `LECTURE_MODE_ENABLED` and every other flag
in `server.js`. Clearing the env var closes the door for new processes and new page
loads; a tab already open keeps its button until it reloads. If a door ever has to be
shut mid-pilot, that is a redeploy, not a toggle.

---

## Hunk 1 — the flag values, next to the Lecture Mode flag

`server.js`, at line 1 (the existing require):

```js
const { isFlagOn, isFlagOff } = require('./lib/feature-flags.js');  // one flag reader: 1/true/yes/on all mean on
const { doorFlags, extraProbeModes } = require('./lib/door-flags.js');
```

`server.js`, immediately after `const LECTURE_MODE_ENABLED = isFlagOn('LECTURE_MODE_ENABLED');`
(currently line 141):

```js
// The two doors that are not ready for the fall pilot (2026-09-17). Read ONCE at boot,
// like every other flag here, so a door cannot open halfway through a process's life.
// Both default OFF. See lib/door-flags.js for which flag covers which surface.
const DOOR_FLAGS = doorFlags();
```

## Hunk 2 — Pre-Test becomes creatable when its flag is on

`server.js`, in `GET /api/probe/v2/materials` (currently line ~11477). Replace:

```js
    const availableModes = ['gapfinder'];
    if (LECTURE_MODE_ENABLED) availableModes.push('lecture');
```

with:

```js
    const availableModes = ['gapfinder'];
    // 'pretest' is no longer unconditionally absent — it returns while
    // PRE_TEST_DOOR_ENABLED is on (2026-09-17). extraProbeModes() is [] with the flag
    // off, so this line is a no-op today and the comment below still holds.
    availableModes.push(...extraProbeModes());
    if (LECTURE_MODE_ENABLED) availableModes.push('lecture');
```

**Also update the comment three lines above it.** It currently reads "'pretest' is
deliberately absent: hidden from the UI, still runs for the one material that already
uses it." The second half stays true; the first half becomes "absent unless
PRE_TEST_DOOR_ENABLED is on."

**Do NOT touch the two mode-validation branches** (currently lines ~9127 and ~11131).
Both accept `'pretest'` unconditionally and must keep doing so — that is the 2026-08-17
ruling standing, and narrowing it would break the one already-published Pre-Test
material. The flag gates the UI offer, not the runtime.

## Hunk 3 — the doors reach probe-design.html

`server.js`, in `GET /api/probe/v2/material/:materialId/payload` (currently line ~11660).
Replace:

```js
    return res.status(200).json({ payload: view, status: cfg.status, reportMode: cfg.reportMode, designable, title: cfg.title });
```

with:

```js
    // doorFlags rides this response because the design page already awaits it before the
    // first turn, so no new round trip and no new failure mode. ADDITIVE: an older cached
    // page ignores the field, and a page that never receives it shows one door.
    return res.status(200).json({ payload: view, status: cfg.status, reportMode: cfg.reportMode, designable, title: cfg.title, doorFlags: DOOR_FLAGS });
```

---

## After applying

1. `node --test summit/v1/tests/unit/door-flags.test.js summit/v1/tests/unit/probe-design-doors.test.js`
   — still green; these hunks do not change the off path.
2. Manual on-check, once: set `PRE_TEST_DOOR_ENABLED=1` locally, open a probe-design
   page, confirm the dress-rehearsal button appears; unset, confirm it goes. No automated
   test drives the real browser here — see the honest floor in the doors test.
