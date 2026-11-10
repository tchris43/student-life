# Probe materials, by hand

1. A material is `{ "title", "mode": "pretest" | "gapfinder", "material" }`; `material` is exactly what the Probe Decomposer emits (`lib/probe-decompose-tool.js`). `example.json` is a real one, exported from staging.
2. To write one from a handout, ask Claude Code: *"Read `<handout>`, `lib/probe-decompose-tool.js` and `materials/example.json`. Write `materials/<name>.json` in the same format: one unit per principle the handout teaches, each with a seed problem, its answer, a rubric and a scoring path."*
3. Answer keys are facts, not model output. When a seed has code, run it and paste the real output into `seed.answer`.
4. Check it offline. Nothing is published: `node tools/material-cli.js validate materials/<name>.json`. Each error names the unit and the field.
5. Publish it (staging by default; `MATERIAL_API_BASE` picks another server): `node tools/material-cli.js manual materials/<name>.json --owner <professor user id>`. It prints the student link.
6. To fix a live material in place (same link, same units): `export <id> out.json`, edit, `validate`, then `manual out.json --replace <id>`.
7. To have Summit carve it instead: `decompose <handout.txt> --title "…" --mode pretest`, then `status <job id>` until it prints the link.
8. `report_mode` is not settable. Every professor material uses the fixed default (a consent ruling).
9. Every command needs `ADMIN_PASSWORD` (from the environment or `summit/v1/.env`). A 401 means the deployed password differs.
10. Rules and error meanings: `lib/admin-materials.js`. Tests: `tests/unit/admin-materials.test.js`.
