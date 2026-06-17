# Summit Probe Mode — Engineering Responsibilities (Taylor)

*Running note. Division of labor: Scott owns the behavior of each agent and the contracts between them — the natural-language rules and what data flows where. This file is the implementation side: the system Probe runs inside. It will be updated as behavior decisions get locked, since some of them add or sharpen requirements here.*

*Context: "Probe Mode" is Summit's free, mandated diagnostic tier. An AI agent runs a diagnostic conversation against a course's material, finds where a learner's understanding ends, and refuses to fill the gap. The agent's behavior lives in the Probe system prompt (Scott's lane). Everything below is the surrounding system that the prompt assumes exists.*

*Repo cross-refs: prompt = [../prompts/agent_prober.md](../prompts/agent_prober.md) · prompt gap-analysis = [probe_prompt_gap_analysis.md](probe_prompt_gap_analysis.md) · spec = [specs/probe_scoring_report_spec.md](specs/probe_scoring_report_spec.md) · plan = [plans/probe_scoring_report_plan.md](plans/probe_scoring_report_plan.md).*

---

## 1. Agent 2 — Probe-mode output (the contract into Probe)
Agent 2 decomposes the professor's source material and hands Probe, as its first message, a structured payload containing:
- the **principle hierarchy** for the material;
- a **conceptual-vs-recall tag** on each principle;
- one or more **exam-style seed problems** — variants in the professor's style, never verbatim exam items;
- the **correct answer + a reasoning rubric** for each seed problem (see #2);
- a **depth target** — the exam-relevant ceiling, so Probe knows how deep "enough" is;
- each seed must be an **extensible scenario** — one that can be evolved by adding conditions to reach adjacent concepts in the cluster (consumer surplus → impose a 10% tax → tax incidence), with the **answer + rubric supplied for each extension state**, not just the opening problem;
- each seed must be **workable in a text chat** — nothing requiring artifacts the chat can't capture (heavy multi-step computation, drawn diagrams), since the learner works it conversationally.

Scott will finalize the exact fields; this is the build requirement. *(Upstream half of behavior gaps 8, 4, 13, 12, 23, 26.)*

## 2. Ground-truth answer + rubric per seed problem
Called out separately because it's load-bearing. Probe cannot judge correctness or reveal the outcome at the close without the correct answer and a reasoning rubric for each seed. Agent 2 (or the professor) must supply it; otherwise Probe would be judging from its own priors, which the prompt forbids. Where possible, extend the rubric a step above the exam-relevant level — or explicitly mark where rubric coverage ends — so Probe knows when it has climbed past grounded territory (above which it shifts from grading to eliciting). *(Behavior gap 13.)*

## 3. The scoring / report agent (separate agent)
Probe produces only the transcript and stays neutral to the end — it never reveals correctness. **The reveal is this agent's job.** A separate agent reads the transcript after the session and produces two outputs:
- a **learner-facing** report that withholds the missing content (never tells the student the gap). This *is* the close the learner experiences — what they produced, where it ran out, the "right answer but couldn't reconstruct why" moment, what's next. It's triggered by Probe's end-of-session handoff signal (#4) and is where the felt experience lands.
- a **professor/principal-facing** report that names the content gap.

This two-audience firewall is the core of the product's trust model. Scott designs the report behavior and the firewall (it will be its own system prompt); Taylor builds the agent and its trigger. It must also evaluate **expert-tier reasoning where no rubric exists** — when Probe climbs a strong learner above the exam level (novel application, multiple perspectives, limits), the scoring agent judges that captured reasoning on its own merits, since there's no answer key that high. *(Behavior gaps 5 and 6 — the largest unbuilt piece.)*

> **Note (2026-06-10, Taylor):** the spec reframes this to **two symmetric fields** (`student_report` / `prof_report`) — Scott's prompt sets the content of each (the student report may include more than the prof report). The *architecture* is audience-symmetric: two separate fields, each endpoint serves only its own. See spec § Scorer / firewall.

## 4. Session-end signal / handoff
Probe needs a concrete end-of-session signal — a tool call analogous to Agent 3's `end_loop` — that closes the session and triggers the scoring agent (#3). Scott defines the end conditions and the payload passed; Taylor builds the mechanism. *(Behavior gap 21.)*

## 5. Cross-session state / persistence
Decide and build whether per-learner Probe state persists across sessions (e.g., a student re-running before the next exam). Storage + retrieval. Scott decides whether and how Probe uses prior state; Taylor builds persistence. **Pause/resume (required):** a session must be pausable and resumable — a learner who steps away returns to the *same in-progress session*, not a fresh snapshot (free Probe is one session). This is distinct from re-running a new diagnostic later; it's continuity of an unfinished session. *(Behavior gap 24.)*

## 6. Completion tracking + reporting
For the participation mandate: track whether and how much a student completed, against a minimum-completion threshold, and surface it to the professor. Scott/product defines the threshold; Taylor builds the tracking and reporting. *(Behavior gap 22.)*

## 7. Conversion / free-run / billing
The free full Summit run (capped — one per student, ever), per-usage paid resolution, and the longer-term tiered model (free trial → conversion measured across an exam → institution covers the shortfall). Product/Scott decides the model; Taylor builds it. *(Behavior gap 7 + the pricing model.)*

## 8. Access gating
Tie Probe access to enrolled cohorts — a class/course token — rather than open signup, to bound the free-tier cost surface. Product sets the policy; Taylor builds the gate.

## 9. Agent 1 bypass in Probe Mode
Probe has no intake. Ensure the pipeline routes straight into Probe with Agent 2's decomposition, skipping Agent 1's intake flow. *(Implementation side of behavior gap 2.)*

## 10. Seed-problem quality control
Probe now has a behavioral fallback for a bad or mismatched seed (the "When the seed doesn't fit" rule — it flags a suspected mismatch and falls back to in-scope principles rather than writing a false floor). Upstream quality is the engineering half: ensure Agent 2's seed problems are valid, on-topic, and matched to the studied material, so Probe isn't handed a broken diagnostic in the first place. *(Upstream half of behavior gap 23.)*

## 11. Real-time laundering — detection or accepted limitation
Decide whether to attempt detecting a student piping Probe's questions into another LLM in real time. Likely infra-heavy; may be accepted as a v1 limitation. Product/infra decision; not solvable in the prompt. *(Behavior gap 27.)*

## 12. Privacy / consent / FERPA + data handling
The consent flow, data handling, and disclosure mechanics for surfacing named student performance to professors. **Decision (Scott):** disclosure is handled at the consent/platform layer (signup), *not* in Probe's opening — the diagnostic's opening stays clean, same logic as keeping the crisis floor out of the prompt. Product/legal + Taylor own the consent flow and disclosure mechanics. *(Behavior gap 29.)*

## 13. Codebase hygiene — naming collision
Rename to disambiguate Agent 1's internal "Probe" phase from the product "Probe Mode." *(Behavior gap 9.)*
