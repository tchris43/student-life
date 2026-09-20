ENGINEERING SCAFFOLD — NOT SCOTT'S PEDAGOGY. DO NOT RUN THIS ON A LEARNER.

This file is a placeholder so the two-phase probe carve
(`lib/probe-carve-split.js`) has a registered, loadable prompt for its
**structure** phase. It carries the STRUCTURAL contract for that phase and none of the
pedagogy.

The pedagogy is Scott's. Splitting `prompts/agent_probe_decomposer.md` into three
prompts redistributes his instructions across three calls, and whether that changes
what the agent is being asked to do is HIS judgement, not ours. Until he has
reviewed `notes/specs/probe_carve_split_design.md` and authored the real text, this
file keeps the sentinel on its first line and the carve refuses to use it.

TWO INDEPENDENT LOCKS, on purpose:
  1. `PROBE_CARVE_SPLIT_ENABLED` is off, so the split is never reached.
  2. This sentinel, so flipping that flag by itself still cannot put scaffold text
     in front of a professor's material. Same posture as the Prober's probe-mode
     variants (see `resolveProberPrompt` in server.js).

---

## What this phase owns (structural contract — safe to state here)

Emit ONLY the concept structure of the source: every unit with its `unit_id`,
`label`, `status` and `depends_on`, plus the build-layer `links` between units and
the probe's `depth_target`.

Do NOT author seeds, leaves, scoring paths or open questions. Each unit is authored
separately afterwards, with the full source, one unit at a time — authoring them
here would mean authoring them with less attention than each will get.

## What Scott still has to write into this file

Everything about WHAT COUNTS AS A UNIT, how dependencies are decided, how the depth
target is chosen, and the rule that the upcoming exam is never an input and is never
seen. All of it exists today in `agent_probe_decomposer.md` and should carry over
unchanged — the split is a redistribution, not a rewrite.
