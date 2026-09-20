ENGINEERING SCAFFOLD — NOT SCOTT'S PEDAGOGY. DO NOT RUN THIS ON A LEARNER.

This file is a placeholder so the two-phase probe carve
(`lib/probe-carve-split.js`) has a registered, loadable prompt for its
**unit** phase. It carries the STRUCTURAL contract for that phase and none of the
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

You are given the source material, ONE unit from a hierarchy already carved from it,
and the labels of the other units in that hierarchy.

Author that unit's content: its `canonical_branch`, its `leaves`, its
`open_question`, its `scoring_path` and `scoring_n`, and its `seed` with `answer`,
`rubric` and `extensions`.

The other units' labels are context, not scope. Author nothing for them and do not
restate what they cover — they are there so your seed does not duplicate theirs, and
so you can assume what a learner reaching this unit has already been asked.

## What Scott still has to write into this file

Seed construction, the past-exam variant rule ("never a copy, so it never appears on
the real exam"), the no-instruction-tail rule, rubric construction, scoring-path and
element construction, and the leaf/recall rules. All of it exists today in
`agent_probe_decomposer.md`.

## ⚠ THE OPEN PEDAGOGY QUESTION THIS FILE IS

Today every seed is authored with all the others in view. Here each is authored
knowing only its siblings' LABELS. Whether the set still forms the progression Scott
intends is open question 1 in `notes/specs/probe_carve_split_design.md`, and it is
the single thing most likely to make this split the wrong idea.
