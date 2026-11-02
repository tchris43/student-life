# Test levels — cheapest first

Pick the cheapest level that answers the question. All commands run from `summit/v1`.
Times measured 2026-10-27 on Taylor's laptop unless marked (est.).

| Level | Command | Time | $ | Catches | Misses |
|---|---|---|---|---|---|
| 1. One verify file | `node --test tests/verify/<file>` | ~1s | 0 | the one bug that file names | everything else |
| 2. All verify tests | `npm run test:verify` | 12s | 0 | every reported bug staying fixed (298 tests) | anything never reported |
| 3. One unit/contract file | `node --test tests/unit/<file>` or `tests/contracts/<file>` | ~1s | 0 | one module's logic; contracts pin a shared surface | wiring between modules, the page |
| 4. Affected tests | `npm run test:affected` | (est.) <1 min | 0 | tests that import what you changed | coupling by string key or HTTP |
| 5. All unit + contracts | `npm run test:unit` | 43s | 0 | module logic across the repo (3,873 tests) | real server, real page, real model |
| 6. One browser spec | `npx playwright test tests/browser/<spec>` | (est.) 20–60s | 0 | the page with a stubbed server: clicks, layout, scroll | real server logic, real model |
| 7. One pilot flow | `npm run test:pilot -- -g "<name>"` | (est.) 1–2 min | 0 | a full student/prof path on a mock-model server | what the real model says |
| 8. Deploy gate | `npm test` | (est.) ~6 min | 0 | server bash tests + all unit; what pre-push runs | browser, pilot, real model |
| 9. Full pilot suite | `npm run test:pilot` | (est.) several min | 0 | every scripted path, mock model | real model |
| 10. Pilot with AI | `npm run test:pilot:ai` | (est.) minutes | **paid** — ask first | prompt behavior on the real model | variance (one run is one sample) |
| 11. Challenge eval | `node experiments/challenge/eval.js` | (est.) minutes | **paid** — ask first | interviewer/grader quality on personas | real students |
| 12. Live session | a real session on staging | 15–30 min | **paid** | what a learner actually sees | — save it as a replay fixture |

Rules of thumb:
- Run levels 1–3 while fixing; level 8 once before landing; 9 once before promoting.
- Anything marked **paid** needs Taylor's go first.
- A test that only passes in the main checkout is depending on an uncommitted file. Run
  suites from a clean worktree to catch it (see 2026-10-27: `challenge-decide.test.js`).
