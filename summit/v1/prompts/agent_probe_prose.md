ENGINEERING SCAFFOLD — NOT SCOTT'S PEDAGOGY. DO NOT RUN THIS ON A LEARNER.

This file is a placeholder so the two-phase probe carve
(`lib/probe-carve-split.js`) has a registered, loadable prompt for its
**prose** phase. It carries the STRUCTURAL contract for that phase and none of the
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

Emit `decomposed_source_material`: the teaching material for this source — the
facts, terms, worked examples and analogies a tutor teaches from. Prose only; the
structure and the per-unit content are produced by other calls.

## Why this is its own call, and why that is a real decision

This is the one remaining large output, and the Prober reads it every session as its
context on the material (`_formatProberPayload` in `lib/probe-v2.js` stringifies the
whole payload, so this text travels with it). Folding it into the structure call
would re-create the output-size problem the split exists to remove; assembling it
from per-unit fragments instead would change it from one written document into a
concatenation. That is open question 2 in the design doc — Scott's call.
