# Fluency Mode — Cross-Project Priority Queue (PLAN)

*Plan layer (technical) · v1 · 2026-07-17. Author: Claude, from Taylor's locked decisions. Reviewed by: Taylor (approved in chat 2026-07-17).*

Modification of the existing single-scope Fluency drill. Skips the standalone SPEC
(behavior contract fits inline; risk is all in the HOW). **Architecture B:
domain-blocked walk** — reuses the single-scope drill runtime untouched; adds a
read-only PLANNER endpoint + a frontend orchestrator.

## Related docs
- Builds on: `lib/fluency-queue.js` (the comparator, reused), `lib/fluency-drill.js` (the per-domain drill, untouched), `lib/fluency-strength.js` (scores), migration 039 (logs), 036 (`fluency_nodes.user_id`).
- Single-scope drill plan: [`fluency_drill_runtime_plan.md`](./fluency_drill_runtime_plan.md)

## Decisions locked (Taylor 2026-07-17)
- Scope = ALL fluency nodes the user owns (projects + standalone sessions).
- Structure = domain-blocked: all of domain 1's due nodes, then advance to domain 2.
- "High priority today" = queue buckets 0/1/2 (Unknown, At-risk, Not-automatic); skip Done (3).
- Domain ordering = the EXISTING queue comparator (`fluency-queue.js`: bucket, then `withinKey`) applied to each domain's top due node. No new ranking logic.
- Advance signal = learner clicks "Next domain →" (v1). Agent may suggest; learner controls.
- NO merged queue → node_key collisions across scopes never arise (one domain's nodeIndex at a time).
- Domain LABELS resolved on the frontend from the cards it already loads (picker already fetches the user's projects + sessions). Backend returns scopeId + scopeType only.

## Acceptance (inline contract)
1. Given 3 projects, 2 with due nodes → plan returns those 2, ordered by top-node bucket; skips the empty one.
2. Given only 2 due nodes in domain 1 → drill those, then learner advances to domain 2.
3. Given nothing due anywhere → empty plan → "all caught up," no drill opens.
4. Given a domain with due nodes → the existing per-scope bucket ordering drives priority within it (unchanged).
5. Given two domains, one whose top is At-risk (bucket 1), one whose top is Not-automatic (bucket 2) → At-risk domain sorts first.

## Failure cases
6. Not entitled (FLUENCY_ENCODING_ENABLED off) → 402 at planner head, before any read.
7. Not signed in → 401.
8. User owns zero fluency scopes / brand-new / nothing due → empty plan (200, not an error) → client renders "run a Summit session first" / "all caught up."

## HOW

### New DB read (db.js) — listFluencyScopesForUser(userId)
- ONE query: `fluency_nodes` WHERE `user_id = userId` (user_id exists since migration 036 — NO migration). The `user_id` filter IS the ownership boundary for this read (no per-scope `ownsScope` in the planner).
- Group rows by `scope_id` in code → `[{ scopeId, scopeType, nodes[] }]`.
  `scopeType`: `project_id === scope_id` → `'project'`, else `'session'`.
- Returns grouped, NOT merged (keys stay scoped). Same per-node shape as `listFluencyNodes`.

### New module (lib/fluency-plan.js)
Two seams — a PURE ranker (testable with hand-made buckets, no scoring coupling) + the handler.

```
// PURE. entries: [{ scopeId, scopeType, queue }] where queue = buildQueue output
// ([{ node, retention, automaticity, bucket }], already sorted per scope).
rankPlan(entries):
    candidates = []
    for e in entries:
        due = e.queue.filter(q => q.bucket <= BUCKET.NOT_AUTOMATIC)   // 0/1/2, skip Done(3)
        if due.length:
            candidates.push({ scopeId: e.scopeId, scopeType: e.scopeType,
                              dueCount: due.length, top: due[0] })     // top = most-urgent due node
    candidates.sort((a,b) => (a.top.bucket - b.top.bucket)
                          || (withinKey(a.top) - withinKey(b.top)))     // SAME comparator
    return candidates.map(strip `top`)   // → [{ scopeId, scopeType, dueCount }]

handleFluencyPlan(req, res, deps):
    if !req.user_id            → 401 sign_in_required
    if !isFluencyEntitled()    → 402 not_entitled            // head, before any read (reused from fluency-drill)
    scopes = db.listFluencyScopesForUser(user_id)   // null on db error → treat as []
    allNodeIds = scopes.flatMap(s => s.nodes.map(n => n.id))
    [repsFlat, speedFlat] = Promise.all([                    // TWO reads total, not per-scope
        db.getFluencyRepsByNodeIds(allNodeIds),
        db.getFluencySpeedItemsByNodeIds(allNodeIds),
    ])
    repsByNode = groupByNodeId(repsFlat); speedByNode = groupByNodeId(speedFlat)
    entries = scopes.map(s => ({ scopeId: s.scopeId, scopeType: s.scopeType,
                                 queue: buildQueue(s.nodes, repsByNode, speedByNode, now()) }))
    return 200 { plan: rankPlan(entries) }                   // [] is valid
```

### Frontend orchestrator (fluency.html + drill.html)
- Add a "Drill everything" button on the picker (`fluency.html`).
- Click → `GET /api/fluency/plan`.
  - Empty plan → "All caught up — nothing due today." STOP (no drill).
  - Else map each `scopeId` → its label from the already-loaded project/session cards; store `{ plan, index: 0 }` in `sessionStorage` (key `fluencyWalk`); navigate to the drill for `plan[0]`.
- `drill.html`: when a `fluencyWalk` is active, show "Next domain →". Click → `index += 1`; if more domains, navigate to the next scope's drill; else clear `fluencyWalk` + show "Done — all domains reviewed today."

## API contract
```
GET /api/fluency/plan
  auth:        req.user_id required           → 401 { error: 'sign_in_required' }
  entitlement: FLUENCY_ENCODING_ENABLED='1'   → 402 { error: 'not_entitled' }
  no request body / params.
  200 → { plan: [ { scopeId, scopeType: 'project'|'session', dueCount } ] }   // ordered; [] valid
```

## Data model
No migration. Reuses `fluency_nodes.user_id` (036), `fluency_reps` / `fluency_speed_items` (039).
No new table → no new GRANT.

## Error handling → acceptance map
- F6 → 402 head-gate (mirror `handleFluencyDrill` :435, same `isFluencyEntitled`).
- F7 → 401 (mirror :424).
- F8 → empty plan, 200 (not an error) — client renders the nudge. `listFluencyScopesForUser` returning `null` (db error) is coerced to `[]` → empty plan, never a 500.

## Test strategy (node:test, mock db / hand-made buckets — mirrors existing fluency tests)
- **rankPlan (pure):** Done-only domain dropped; dueCount counts buckets 0-2 only; ordering At-risk-top domain before Not-automatic-top domain; within-bucket tiebreak via `withinKey`; empty entries → [].
- **handleFluencyPlan (mock db):** 401 no-user; 402 off-flag (before any db call); happy path (scopes with no logs → all Unknown → all due → plan ordered); zero scopes → `{ plan: [] }`; db read returns null → `{ plan: [] }` (no throw).
- **listFluencyScopesForUser (db.js, __setMockClient):** groups rows by scope_id; project vs session typing (`project_id === scope_id`); node mapping shape; empty → []; no client → null.

## Spec↔plan trace
| AC | Mechanism |
|---|---|
| AC1 | planner due-filter + skip-empty (`rankPlan`) |
| AC2 | frontend walk (sessionStorage index) |
| AC3 | empty plan → client nudge |
| AC4 | `buildDrillContext` / `buildQueue` per scope — UNCHANGED |
| AC5 | `rankPlan` sort via existing comparator |
| F6 | 402 head-gate |
| F7 | 401 |
| F8 | empty plan (200) + null-coercion |

## Untouched (reused as-is)
`handleFluencyDrill`, `ownsScope`, `buildDrillContext`, `buildQueue`, `withinKey`, `nodeIndex`/dispatch, migrations. The per-domain drill is the existing single-scope path called once per domain in the walk.
