# Alpha Launch Plan

## Current State (2026-03-27)
- Regression tests: **15/17 passing** across 8 courses
- 2 remaining failures are minor (CS 202 mini lab overestimate, REL C 225 quiz skipFromUI)
- Preprocessor fixes working: admin title skipping, series-sibling bundling
- Prompt improvements: syllabus-stated hours priority, type definitions, timeBlock sum constraint, retakeable quiz guidance, schema-first ordering

## Estimator Issues Accepted for Alpha
- REL C 225 prep quizzes: reading time (45min) hidden behind quiz — data limitation, not estimator bug
- CS 202 Checkstyle mini lab: 2h vs expected 1h — LLM overestimate, minor
- REL C 225 Discipleship Quiz: skipFromUI not firing — LLM not applying threshold consistently
- Time blocks across days (CS 240, CS 260): correct hours, scheduling is a UI concern not estimation

## Push Priority Order
1. **Push to Chrome Web Store now** — core week view is working
2. **Add adjust/dismiss UI** — let users adjust hours and dismiss assignments. This is a product feature AND a feedback mechanism
3. **Wire up lightweight backend endpoint** — collect user overrides automatically
   - Options: Cloudflare Worker, Vercel edge function, or Google Apps Script → Google Sheet
   - Payload: `{ course, assignment, estimatedHours, userHours, action: "adjust"|"dismiss" }`
   - Maps directly to existing feedback JSON format (expectedHours, skipFromUI)
4. **Process feedback into regression tests** — same workflow as current annotated_jsons

## Feedback Strategy
- User overrides (adjust hours, dismiss) ARE the feedback — no separate feedback UI needed
- Save overrides locally in Chrome storage so user's view stays customized
- POST deltas to backend in background — user doesn't need to "submit" anything
- For alpha (3-5 testers): simple disclosure that assignment data + adjustments are sent to improve estimates
- For scale (50+ users): proper privacy disclosure needed

## Testers
- Wife, Scott, maybe 2-3 others at BYU
- All use Canvas
- Non-technical — feedback must be frictionless (adjust a number, dismiss an item)
