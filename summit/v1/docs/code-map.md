# Summit Code Map

For Taylor. Written 2026-10-05 against `main` at `0739fdb`. Step 2 of `docs/development-plan.md`.

Line numbers drift. Treat every `file:line` as a lookup handle, not a promise: if it is off,
grep the function name next to it. All paths are relative to `summit/v1/`.

---

## 1. The big picture

A browser page (plain HTML + inline JS in `public/`) calls a JSON or streaming endpoint on one
Express server (`server.js`). The route does the request checks itself and hands the real work
to a helper in `lib/`. Helpers never talk to the database on their own: the route passes them
`db` (or a bundle of small functions called `deps`), and every read and write goes through
`db.js`, which is the only file that talks to Supabase. The model calls, Stripe, email and
Sentry are also reached from `server.js`, not from the helpers.

```mermaid
flowchart LR
  subgraph Browser["Browser pages (public/*.html)"]
    P[probe.html<br/>student scan]
    PR[professor.html<br/>class + materials]
    IX[index.html<br/>full tutoring session]
    OB[onboarding/*.html<br/>dashboard, project, signup]
    FL[fluency/*.html]
    OPS[admin.html / ops.html]
  end
  Browser -->|fetch + SSE streaming| S[server.js<br/>~130 routes]
  S --> L[lib/*.js<br/>~90 helpers]
  S --> D[db.js<br/>~230 functions]
  L -. gets db passed in .-> D
  D --> SB[(Supabase<br/>Postgres + Auth)]
  S --> AN[Anthropic models]
  S --> ST[Stripe]
  S --> RE[Resend email]
  S --> SE[Sentry]
  R[Render hosting<br/>main → staging, production → prod] -. runs .-> S
```

Three facts that shape everything below:

- **`db.js` really is the only database door.** No route in `server.js` and no `lib/` helper calls
  Supabase directly. The one exception is the prompt-replay tooling
  (`lib/replay-worker.js`, `lib/replay-decompose-diff.js`), which talks to a second project.
- **`lib/` helpers get the database handed to them** (`deps.db`, or functions like
  `getPayload: db.getProbePayload`). This is good news for the split: route modules can keep
  passing the same functions.
- **The sign-in check runs on every request** (`server.js:304`). It turns a Supabase login token
  into `req.user_id`. If the token is missing or bad, the request goes on with
  `req.user_id = null` and each route decides whether that is allowed.

---

## 2. The areas

Each block: what it does, its pages, its routes (`server.js` line ranges), its `lib/` helpers,
its `db.js` functions, and the tables it owns.

### Probe — the student's scan

A student opens a professor's link, has a short diagnostic conversation with the Prober, and
gets a report of where their understanding has gaps.

| | |
|---|---|
| Pages | `probe.html` (start screen, chat, scoring wait, report) |
| Routes | start `10973` · each chat turn rides `/api/chat` and is handed off at `3337` · finish, closing problem, transcript, result, progress `10664–10755` |
| Older probe | a first-generation probe and "taste" flow, still reachable from `/api/chat` (`3323`, `3583`) and two routes `10185–10292`. Whether real users still land here is unclear. |
| lib | `probe-v2.js` (the turn handler, `handleProbeV2Chat` at `1942`) · `probe-chat.js` (older probe, plus the shared streaming helper) · `probe-spine.js` · `transfer-close.js` · `close-detector.js` · `model-stream.js` |
| db.js | `mintProbeV2Session` `6854` · `getActiveProbeSessionForMaterial` `6907` · `getProbeState`/`saveProbeState` `6283` · `countProbeExchanges` `7111` · `setProbeTransfer` `6355` |
| Tables | rows in `sessions` (phase `probe_v2_*`, plus many `probe_*` columns) and `messages` |

### Carve — turning a professor's material into a probe

A professor uploads notes or slides. The decomposer ("carve") turns them into a hierarchy of
principles and questions. The professor reviews it and publishes.

| | |
|---|---|
| Pages | `professor.html` (upload, list, publish) · `probe-text-review.html` (fix scanned text) · `decomposition-view.html` (review the carve) · `probe-design.html` (build a probe by chatting) |
| Routes | upload + start `11672` · scanned-text review stop `11893–12016` · list, status, rename, move course, review payload, edit one question, publish, delete `12057–12338` |
| The carve job | `runDecomposeJob` lives in `server.js` itself (`11226–11611`), runs un-awaited after the upload returns |
| Design-by-chat | rides `/api/chat` with a `materialId`, handed off at `3346–3365` |
| lib | `probe-carve.js` (`runProbeCarve` `136`) · `probe-carve-split.js` (large sources) · `probe-carve-validate.js` · `concept-tagger.js` · `ocr.js` · `source-truncate.js` · `probe-recarve.js`, `scoped-recarve.js`, `recarve-drain.js` · `probe-design-chat.js`, `probe-design-*.js` · `probe-v2.js` (`runDecomposer` `696`, the older fallback carve) |
| db.js | `createProbeMaterial` `7318` through `getProbeMaterialStatusById` `7769` · carve cache `3315–3460` · `sweepStrandedDecomposes` `7648` |
| Tables | `probe_materials`, `probe_carve_cache`, `probe_carve_outcomes` |

### Probe scoring and reports

When a scan ends, the scorer reads the transcript, writes a student report and a professor
report, and the professor sees a class-level picture.

| | |
|---|---|
| Pages | `probe.html` report (`renderReport` `3814`) · `class-gap-map.html` · `professor.html` completion counts |
| Routes | student result `10699` · professor class report `12339` · completion counts `12100` |
| Scoring setup | `buildProbeScoringDeps` in `server.js` `10313–10462` wires the scorer to `db` and the models |
| lib | `probe-v2.js`: `runScoringTrigger` `154`, `runScorer` `544`, `handleProbeV2Result` `925`, `sweepStrandedScorings` `1203`, `shapeProfReport` `2764` · `misconception-cards.js` · `transfer-read.js` · `computed-score.js` · `public/learner-scale.js` (score bands, shared by pages) |
| db.js | `beginScoring` `6301` · `persistProbeReports` `6315` · `getProbeResult` `7022` · `getProbeReportsForMaterial` `7846` · `getProbeCompletionCounts` `7974` |
| Tables | report columns on `sessions` (`probe_student_report`, `probe_prof_report`, `probe_principle_gaps`, ...). There is no separate reports table. |

### Full tutoring session (the original Summit)

The three-agent tutor: intake (agent 1) → gameplan (agent 2) → teaching loop (agent 3) →
scoring and memory (agents 4 and 5).

| | |
|---|---|
| Pages | `index.html` |
| Routes | the body of `/api/chat` `3370–5868` · in-session file upload `2330–2460` · summary, continue, score `7668–7965` |
| Big helpers in server.js | `scoreSession` `7047–7665` · project context builders `2462–2900` · model tool definitions `1431–1584` |
| lib | `three-agent.js` · `close-detector.js` · `gameplan-display.js` · `master-gameplan-schema.js` · `outbound-writes.js` · `encoding-record.js` · `thinking-stripper.js` · `verbatim-guard.js` · `supplied-content.js` |
| db.js | `recordChatExchange` `257` (writes through `_writeExchange` `67`) · `insertSessionStub` `1901` · `updateSessionPhase` `320` · `createScore` `2187` · memories `3885–4116` |
| Tables | `sessions`, `messages`, `scores`, `learner_memories`, `learner_style_nodes`, `token_usage` |

### Projects, the course designer, and project decompose

A learner's long-running study container: upload sources, get a decomposed curriculum, approve
a plan, run sessions against it.

| | |
|---|---|
| Pages | `onboarding/dashboard.html` · `onboarding/project.html` · `course-map.html` |
| Routes | `/api/projects*` `8481–9636` (create, list, read, edit, delete, sources, plan edits, approve, form intake, attach a probe) |
| lib | `decompose-runner.js` (project decompose, separate from the carve above) · `curriculum-designer.js` · `project-track.js` · `probe-on-project.js` · `seed-carry.js` · `plan-overrides.js` · `leaf-triage.js` · `lecture-*.js` · `tier-ladder.js` |
| db.js | `createProject` `2543` through `setProjectStage` `3703` · `project_source_files` `2847–2935` |
| Tables | `projects`, `project_source_files` |

### Courses

A professor creates a course with a join code; students join and get their own copy of each
course item.

| | |
|---|---|
| Pages | `onboarding/course.html` · `onboarding/course-student.html` · `onboarding/welcome.html` · `professor.html` |
| Routes | `9638–10092` |
| db.js | `createCourse` `5323` through `getCohortForUser` `5971` |
| Tables | `courses`, `course_enrollments`. **Course items are rows in `projects`** (a template row plus one copy per student, `getOrCreateStudentCopy` `5751`). |

### Fluency

Drills, flash cards and speed rounds on the facts a learner needs to know cold.

| | |
|---|---|
| Pages | `fluency.html` · `fluency/drill.html` · `fluency/cards.html` · `fluency/speed-round.html` |
| Routes | `10755–10972` (each one is a one-line hand-off to a `lib/` handler) · encoding status `2217` |
| lib | `fluency-*.js` (14 files) · `encoding-record.js` |
| db.js | `upsertFluencyNode` `4117` through `getFluencyTracesByNodeIds` `5268` |
| Tables | `fluency_nodes`, `fluency_reps`, `fluency_node_traces`, `fluency_speed_items`, `fluency_sentence_bank`, `fluency_uploads`, `canonical_nodes` |

### Accounts, sign-in, consent and legal

| | |
|---|---|
| Pages | `onboarding/signup.html`, `signin.html`, `account-success.html` · `settings.html` · `legal/*.html` |
| Sign-in | middleware `304` (turns the token into `req.user_id`) |
| Routes | `/api/me/*` `8018–8350` · past sessions `/api/my-sessions*` `8352–8480` |
| lib | `legal-versions.js` · `landing.js` · `menu.js` |
| db.js | profile functions `1277–1500` · terms `1500–1574` · `deleteAccount` `787–1002` |
| Tables | `profiles`, `terms_acceptances` |

### Billing and access

| | |
|---|---|
| Pages | `onboarding/paywall.html` · `onboarding/success.html` |
| Routes | Stripe checkout, billing portal, webhook `12870–13370` · credits `8018` · access codes `10111` · free taste ("why Summit") `11033–11150` · public demo `11094–11126` |
| The gate itself | inside `/api/chat`, not its own route (`3654`, using `lib/subscription-access.js`) |
| db.js | `atomicDecrementCredit` `1575` · subscriptions `1634–1754` · free session `1755–1810` · `atomicGrantCredits` `2003` · `atomicStripeRefund` `2042` · `atomicRedeemCode` `2129` |
| Tables | `subscriptions`, `processed_stripe_events`, `bypass_codes`, `free_full_session_claims`, plus the credit balance on `profiles` |

### Ops, admin, prompts and feedback

| | |
|---|---|
| Pages | `admin.html` (prompt editor, session log) · `ops.html` (is anything wrong right now) |
| Routes | prompt editor `5871–6222` · admin session list, version, token usage, scoring test `6224–6640` · ops `6345–6474` · guarantees `6475` · feedback, rating, interest `12704–12870` · alert emails `12477–12700` |
| Background jobs | started in `app.listen` `13418–13620`: stranded-carve sweep, stranded-scoring sweep, ops alert emails, replay worker |
| lib | `ops-alerts.js` · `ops-log.js` · `generation-failures.js` · `replay-*.js` · `feature-flags.js` |
| db.js | prompt drafts `8030–8104` · ops snapshot and alerts `8105–end` |
| Tables | `prompt_drafts`, `ops_alert_watermark`, `ops_dismissals`, `user_reports`, `token_usage`, `generation_failures`, `empty_turn_diagnostics`, `experiment_events` |

---

## 3. Who owns which data

"Writes" counts direct `db.js` writes plus the database functions (RPCs) they call.

| Table | Written by | Read by | Seam? |
|---|---|---|---|
| `sessions` | probe, scoring, tutoring, projects (designer), fluency (drill sessions, encoding), billing (free taste, demo), accounts (rename, delete) | almost everything, including ops | **Hardest seam.** One row type for every kind of conversation; `phase` says which kind. ~60 references in `db.js`. |
| `projects` | projects, project decompose, designer, courses (items + student copies), probe (attach a probe, seed from probe, `setProjectStage` after scoring `server.js:10440`) | tutoring, fluency, carve, ops | **Hard seam.** ~50 references. Holds learner projects, course items, decompose job status and progress, the gameplan, and a recarve queue. |
| `probe_materials` | carve, projects (`/api/projects/:id/probe` `9528`), free taste (`11127` area) | probe, scoring, reports, tutoring (`/api/chat` looks up a course's probe), past-sessions list, ops | **Seam.** |
| `profiles` | accounts (role, onboarding, consent), billing (credits via RPCs), access codes, experiment cohort | everyone (consent, role, credits) | **Seam.** Mostly read-heavy, but billing and accounts both write it. |
| `messages` | tutoring (`recordChatExchange`), probe (through `probe-chat.js` `persistProbeExchange` `196`), designer chats | scoring, transcripts, admin CSV export, replay | Seam: one writer function, many callers |
| `learner_memories` | tutoring scoring (`outbound-writes.js`), probe scoring (`server.js:10431`), seed-from-probe (`seed-carry.js`) | tutoring | Seam |
| `fluency_nodes` | fluency, designer approve (`/curriculum/approve` `9068`), tutoring (`encoding-record.js`) | fluency, projects | Seam |
| `scores` | tutoring scoring | past sessions, ops | single owner |
| `courses`, `course_enrollments` | courses | accounts (landing), tutoring | single owner |
| `subscriptions`, `processed_stripe_events`, `bypass_codes` | billing | accounts, ops | single owner |
| `project_source_files` | projects | carve (project probe), tutoring context | single owner |
| `prompt_drafts`, `ops_*`, `user_reports` | ops/admin | ops/admin | single owner |

---

## 4. Three request walk-throughs

### (a) A student opens a probe link, presses Begin, answers one question

1. `probe.html` reads the material id from the link and shows the start screen. Begin stays
   disabled until a name is typed (`probe.html:1597`).
2. Begin calls `begin()` (`probe.html:4323`) → `POST /api/probe/v2/start`.
3. The route (`server.js:10973`) requires sign-in, then **resumes before it creates**: if this
   student already has an unfinished scan for this material, it hands that back
   (`db.getActiveProbeSessionForMaterial`, `db.js:6907`).
4. Otherwise it checks the material is published (`db.getProbePayload`, `db.js:6759`) and creates
   the session with the privacy level locked in (`db.mintProbeV2Session`, `db.js:6854`). There
   is no course-enrollment check yet: a `TODO(real-entry-gate)` at `server.js:11016`.
5. The page pushes the hidden opener `"Begin."` and streams a turn (`probe.html:4355`) to
   `POST /api/chat` (`probe.html:2486`). The student's answers go the same way (`sendTurn`
   `probe.html:2620`).
6. `/api/chat` (`server.js:3179`) validates the message list, loads the session row
   (`db.getSessionMeta`), checks the session belongs to this user, sees a `probe_v2_*` phase
   and hands off to `probeV2.handleProbeV2Chat` (`server.js:3337`). This happens **before** the
   paywall check at `3654`, so probes cost students nothing.
7. The handoff bundle is `buildProberDeps` (`server.js:10525`): payload, probe config, saved
   scan state, prompt loader, model stream, and a `persist` function.
8. In `lib/probe-v2.js`: re-checks ownership and phase (`1952–1956`), loads the payload, picks
   the Prober prompt (`2003`), builds the model messages with the sealed question payload
   (`buildProberMessages` `1795`), streams the model (`2073`) back to the browser as server-sent
   events.
9. After the turn: saves the transcript (`persist` → `probe-chat.js:196` →
   `db.recordChatExchange`, fire-and-forget) at `probe-v2.js:2231`, and updates which areas have
   been covered (`saveProbeState` `2131`).
10. If the Prober decided the scan is over, the server either sends a closing problem
    (`transfer_problem`, `2332`) or switches the page to scoring (`phase_transition`, `2336`) and
    starts scoring **inside the same request** (`2338`).

### (b) An instructor uploads material and a probe gets built ("carve")

1. `professor.html:1695` posts the file to `POST /api/probe/v2/configure` (`server.js:11672`).
   The shared upload middleware (`handleUpload`, `server.js:2318`) holds the file in memory.
2. Text comes out via `extractText` (`server.js:946`). For scanned PDFs, OCR runs
   (`ocr.extractSelectedPages`, `server.js:11766`) and the material is **parked** for the
   professor to check the text (`status: 'awaiting_text'`, `server.js:11841`,
   `probe-text-review.html`).
3. Otherwise a `probe_materials` row is created (`db.createProbeMaterial`, `db.js:7318`), the
   route answers `202 decomposing` right away, and `runDecomposeJob` runs un-awaited
   (`server.js:11879`).
4. `runDecomposeJob` (`server.js:11226`):
   - checks the carve cache for this owner and source (`11313`);
   - runs the probe carve (`probe-carve.js:136`, which splits large sources through
     `probe-carve-split.js:274`), retrying some declines (`11381`);
   - if the carve declines, falls back to the older decomposer (`probe-v2.js:696`, `11432`);
   - tags concepts (`concept-tagger.js`, `11552`);
   - saves the payload and moves the material to `ready` (`db.setProbePayload`, `11562`).
     Learner-made materials publish automatically; professor materials wait.
5. `professor.html` and `decomposition-view.html` poll `GET …/material/:id/status`
   (`server.js:12134`) and show the result from `…/payload` (`12215`). The professor can edit one
   question (`12300`) and then publishes (`12267` → `db.publishProbeMaterial`, `db.js:7492`).
6. Safety net: if the server restarts mid-carve, a sweep marks stuck materials `failed` at boot
   and every few minutes (`server.js:13439`, `13458`; `db.sweepStrandedDecomposes`, `db.js:7648`).

### (c) A probe finishes, gets scored, and the student report renders

1. The scan ends one of three ways: the Prober ends it during a turn (walk-through (a), step 10),
   the student presses finish (`POST /api/probe/v2/finish`, `server.js:10664`), or the student
   answers the closing problem (`POST /api/probe/v2/transfer`, `server.js:10678` →
   `probe-v2.js:844`).
2. All three call `runScoringTrigger` (`probe-v2.js:154`) with the bundle from
   `buildProbeScoringDeps` (`server.js:10313`):
   - 5 exchanges or fewer → marked incomplete, no score (`MIN_EXCHANGES_TO_SCORE`,
     `probe-v2.js:31`);
   - claims the scoring job atomically so it can't run twice (`db.beginScoring`, `db.js:6301`,
     a database function);
   - runs the scorer prompt (`runScorer`, `probe-v2.js:544`, prompt `agent_scorer`);
   - builds misconception cards (`misconception-cards.js`) and a closing-problem read
     (`transfer-read.js`);
   - writes both reports onto the session row and sets phase `probe_v2_report`
     (`db.persistProbeReports`, `db.js:6315`);
   - if the probe belongs to a project, writes a learner memory and moves the project on
     (`onScored`, `server.js:10408–10440`).
3. If scoring fails, the session is marked "results delayed" and the stranded-scoring sweep
   retries it later (`server.js:13517`, `probe-v2.js:1203`).
4. `probe.html` polls the result (`pollResult`, `probe.html:4087`) →
   `GET /api/probe/v2/:id/result` (`server.js:10699`) → `handleProbeV2Result`
   (`probe-v2.js:925`) → `db.getProbeResult` (`db.js:7022`). Scores are converted to the
   learner-facing scale before they leave the server (`toLearnerGaps`, `probe-v2.js:1014`).
   If scoring looks dead, this read re-fires it.
5. The page draws the report (`renderReport`, `probe.html:3814`) using the shared score bands
   (`public/learner-scale.js`) and row builder (`public/probe-report-rows.js`).
6. The professor's class view reads the same session rows through
   `db.getProbeReportsForMaterial` (`db.js:7846`) and `shapeProfReport` (`probe-v2.js:2764`),
   at `server.js:12339`.

---

## 5. Where the mess is

### `/api/chat` is one 2,700-line function that does five jobs

It is the front door for the probe, the older probe, both design chats, and the whole tutoring
session, and the paywall and credit charges live inside it (`server.js:3179–5868`; paywall
`3654`; credit charged at `3851`, `5278`, `5451`). Splitting it means first separating "which
kind of chat is this" from "run the tutoring session".

### Two tables carry every area's data

`sessions` holds every kind of conversation, told apart only by a `phase` string, with probe,
scoring, fluency-drill and encoding columns side by side. `projects` holds learner projects,
course items and their per-student copies, and decompose job status. About 110 of the
`db.js` references hit one of these two tables. Splitting `db.js` by area will leave these
two tables with several owners unless you decide who owns which columns.

### Shared tools live inside server.js

> **Update (branch `ai-gateway`, refactor step 1, 2026-10-05):** model calls now live in
> `lib/ai-gateway.js` and prompt loading in `lib/prompt-registry.js`; file reading
> (`extractText`, `handleUpload`) is still in server.js. Six older call sites still reach the
> raw vendor client through `legacyRawClient()` (named in the gateway's header).

Every area needs things that only exist in `server.js`: the model calls (`callModel` `1250`,
`streamModel` `1382`, `callModelWithTool` `1585–2186`, 600 lines), prompt loading and the
admin draft cache (`492–661`), and file reading (`extractText` `946`, `handleUpload` `2318`).
Any route module pulled out first will have to import these from somewhere, so they need a
home before the routes move. There is also in-memory state that a split must keep in one
place: uploaded tutoring files (`sessionFiles`, `806`; lost on restart) and carve progress
(`decomposeProgress`, `11218`).

### The same job is built twice

- **Two carve pipelines:** probe materials (`runDecomposeJob`, `server.js:11226`) and projects
  (`lib/decompose-runner.js`). Different tables, retry rules and status columns.
- **Two scorers:** tutoring (`scoreSession`, `server.js:7047`, 620 lines) and probe
  (`runScorer`, `probe-v2.js:544`).
- **Two probe chat handlers:** `lib/probe-chat.js` (older) and `lib/probe-v2.js`.
- **Model calls that skip the shared door:** direct SDK calls at `server.js:6587`, `7237`,
  `7699`, `7776`, plus `lib/ocr.js` and the replay tooling.

### Consent is read two different ways (privacy, worth knowing before a move)

The tutoring path records the consent flag **sent by the browser** (`server.js:5620–5623`).
The probe path looks it up **on the user's profile** (`server.js:10619–10622`). A split that
merges the two transcript writers has to pick one, and that is a consent decision for you,
not a refactor detail.

### Long-running work happens inside requests and the web process

Probe scoring runs inside the student's request (`probe-v2.js:2338`, `844`). The carve runs
un-awaited in the web process, and the sweeps, alert emails and replay worker all start in
`app.listen` (`server.js:13418–13620`). Moving routes is safe; moving these needs care because
they assume a single long-lived server.

### Smaller notes

- The terms re-acceptance gate is only checked on the landing route (`server.js:8160`), not on
  every route.
- There is a local-file transcript path for when Supabase is off (`server.js:5630–5635`,
  `457–490`). It looks like dev and test only; unclear if anything else relies on it.
- There is already a proposed target ("stations" per feature, one file per outside service)
  in `../detailedREADME.md` "Target Architecture Map" (2026-09-26). The order below is
  consistent with it.

---

## 6. Suggested split order for server.js (for you to rule on)

Least tangled first. Each step is one route module plus its tests.

0. **Shared kit first (not a route module).** Move the model calls, prompt loading and file
   reading out of `server.js` (`492–661`, `946–1120`, `1219–2186`, `2318`). Without this,
   every later module imports from `server.js`.
1. **Fluency** (`10755–10972`). Already one-line hand-offs to `lib/`, no paywall, touches only
   its own tables.
2. **Prompts, ops, admin and feedback** (`5871–6640`, `12704–12870`). Writes only its own
   tables. The admin-password check (`checkAdminPassword` `5877`) moves with it, so pin it with
   a test first.
3. **Courses** (`9638–10092`). Self-contained routes with their own ownership checks. Watch
   the access-code redemption at `10053` (paywall) and that items are `projects` rows.
4. **Probe and carve** (`10170–10755`, `10973–11032`, `11153–12385`). Most handlers already live
   in `lib/probe-v2.js`. Leave the chat-turn hand-off in `/api/chat` for now. This is the
   pilot's main path, so it waits until the pilot tests exist.
5. **Accounts and billing** (`8007–8480`, `10093–10168`, `11033–11150`, `12870–13370`). Login,
   consent and payment gates: each one pinned before it moves.
6. **Projects and designer** (`8481–9636`). Shares `projects` and `sessions` with nearly
   everything.
7. **`/api/chat` and tutoring last** (`3179–5868`, `6641–7965`). Biggest and most tangled.

Open questions I could not settle from the code:
- Does any real user still reach the older probe (`lib/probe-chat.js`)? If not, it can be
  deleted rather than moved.
- Which area should own the `sessions` and `projects` columns? That decision has to come before
  the `db.js` split.
