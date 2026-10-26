# Ticket setup — read once, skip the hunting

Everything the first ticket sessions looked up by hand before they could start. Checked
2026-10-26. **Line numbers drift; grep the function name, don't trust the number.** If
something here is wrong, fix it in this file the same turn.

## Where to run

All paths in the tickets are relative to `summit/v1/`. Run shell commands from there
(`cd /c/Users/taych/projects/student-life/summit/v1 && ...`).

## Tools to load — one ToolSearch call

```
select:mcp__task-timer__plan,mcp__task-timer__step,mcp__task-timer__done,mcp__supabase-todos__execute_sql
```

## Rulings ledger (shared-todos project)

Columns: `id, seam, question, ruling, rule, why, scope, source, ruled_by, ruled_on,
superseded_by, notes, created_at, search, plain`. There is **no `context` column**. Inserts: `ruled_by` is lowercase `'taylor'`/`'scott'`, `scope` is `'summit'` or `'all'` (check constraints).

```sql
select id, seam, left(rule,200) rule from rulings
where superseded_by is null and (rule ilike '%<word>%' or seam ilike '%<word>%')
order by id;
```

Already in force for challenge mode (check for newer ones with the query above):

| id | In one line |
|---|---|
| 87 | A material's owner always gets a fresh preview; resume/report routing is for students |
| 111 | Refactor toward Design B: one probe engine, modes as plug-ins |
| 128, 132 | Professor report: 5-completer gate covers class-wide views only; named rows follow the disclosure |
| 133 | Design challenge for both entry paths; professor-assigned path is primary |
| 134 | A new pedagogy with the one-sitting / scored-once lifecycle is a MODE of the engine |
| 135, 136 | Anything downstream code acts on is a shared fixed-vocabulary field every mode fills |
| 137 | Small slips are corrected directly; real misunderstandings still get probed |
| 138 | A genuine learner question is always answered, before whatever else the turn does |
| 139 | Only a wrong approach (Approach/Optimize) earns one check-it probe |
| 140 | A slip correction never costs a turn; it rides inside the chosen move |

## Code map — the probe seams

| What | Where (grep this name) |
|---|---|
| Start or resume a scan | `startOrResume` — `lib/probe/engine.js` |
| One learner turn: gates + save in `runTurn` (engine.js); the turn itself in `takeTurn` | `lib/probe/modes/gapfinder/index.js` |
| Scoring, once per session | `runScoringTrigger` — `lib/probe/engine.js` |
| Result poll + stranded-score recovery | `handleProbeV2Result`, `sweepStrandedScorings` — `lib/probe/engine.js` |
| Pick a mode from probe config (only file naming modes) | `modeFor` — `lib/probe/modes/index.js` |
| Gap-Finder mode | `lib/probe/modes/gapfinder/` (`turn.js`, `grading.js`, `report.js`, `student-view.js`) |
| Challenge policy (ring 0) | `lib/probe/modes/challenge/policy.js`, tests `tests/unit/challenge-policy.test.js` |
| Engine wiring / deps | `lib/probe/wiring.js` |
| Create a probe session row | `mintProbeV2Session` — `db.js` |
| Find a student's session for a material | `getOwnProbeSessionForMaterial` — `db.js` |
| Save scoring output (the six fixed fields) | `persistProbeReports` — `db.js` |
| Chat hand-off into the engine | `app.post('/api/chat'` — `server.js` |
| Probe HTTP routes | `app.post('/api/probe/v2/start'`, `.../v2/:sessionId/result` — `server.js` |
| Border contract tests | `tests/contracts/probe-engine-{start,turn,scoring,result}.test.js`, `probe-mode-gapfinder.test.js` |
| Interview prototype (behavior reference) | `prototype/interview/template.html`, `prototype/interview/test/` |

## Commands

| Need | Command |
|---|---|
| One test file | `node --test tests/unit/<file>.test.js` |
| Tests a change can break | `npm run test:affected` |
| Verify tests | `npm run test:verify` |
| Full gate (once, at the end) | `npm test` |
| Mutation score on the policy | `npx stryker run stryker-challenge-policy.json` (~15 s); copy it and change `mutate` / `testFiles` for another module |
| Line counts for the log | `wc -l server.js db.js <module>` |

## Traps already hit

- `git commit -a -- <paths>` fails ("paths with -a does not make sense"). Use `git commit -m ... -- <paths>`.
- New tables/columns on Summit need explicit GRANTs or supabase-js returns 42501. Migrations go to staging AND prod.
- The engineering log entry leaves Problem / Options / Choice / Learned blank for Taylor (`CLAUDE.md` §3).
