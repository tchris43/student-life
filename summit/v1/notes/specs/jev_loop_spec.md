# Jev loop — scorer (#378), Prober (#379), Agent 3 (#380)

Scott-originated. Full specs: shared_files `summit/v1/prompts/2026-10-2{7,8}/_TAYLOR_Jev_*`.
Scott's standing note (2026-10-28): **build the skeleton, treat the rest as data; no cutover
until Scott signs the replay.** Order: #378 → #379 → #380.

## Skeleton parts (Scott's list) and status

| Part | Status |
|---|---|
| Jev client + logging | EXISTS — `lib/jev.js` (CM-07, rulings #152/#153). Logs count + ms only; #378 wants request_id, model, p, θ per answer → **todo** |
| Scorer arithmetic (k/n, bands, blend, omission, lecture mean) | BUILT, dark — `lib/probe/jev-scorer.js`, tests `tests/unit/jev-scorer.test.js` |
| Question bank as data | BUILT with placeholder — `prompts/jev/probe_scorer_bank.json`. Only `step` is Scott's wording |
| Per-principle transcript slicing | BUILT — `lib/probe/jev-slice.js`; prober rows tagged after each turn (`db.tagTurnPrinciple`, migration 115, NOT APPLIED). Ruling #178 |
| step_verdicts table | row builder BUILT; migration 116 written, NOT APPLIED |
| Reader/bouncer call sites, move-line injection, drafts storage | #379/#380 — not started |
| Replay harness | **todo**; replay over real student sessions is a [TAYLOR] privacy stop |

## Premise that moved

Scott: "You already segment by principle for the Gap-Finder marks; reuse that." **Not true.**
The Prober's per-turn principle is classified after each turn (`lib/probe/modes/gapfinder/turn.js`)
but only the *current* principle is kept (`sessions.probe_state`). No message records which
principle it belonged to, so past sessions (Creighton 10-06, 393 10-17, CS111 V3) cannot be
sliced from stored data.

## Tags

- RULED #178: store principle_id on the prober row going forward; an untagged learner turn goes
  into EVERY principle's slice (an all-untagged old session = whole transcript per principle).
- [TAYLOR] Replay sends real students' transcripts to TypeSafe. Ruling #153 deferred TypeSafe's
  retention answer "until first real student" (A3 still open).
- [SCOTT] The real question bank (on Scott's machine) — `extension_bullet`, `term_gap`,
  `seed_posed` wording are placeholders.
- [SCOTT] Which extension counts as "posed and answered", and who decides (a Jev Noul? the Prober's state?).
- [SCOTT] gap_classes "one entry per probed principle" vs. a fully produced principle with no
  term gap having no class → built as *no entry*.
- [SCOTT] n = scoring_n (his text) vs. the derivable count → built as derivable count (they agree
  on every valid carve; differ only on a #300 drift).
- [ASSUMED] Rubric bullets = one per line of `extension.rubric`; an unbroken rubric is one bullet.
- [ASSUMED] term_gap asked once per principle, not per step.

## 2026-11-24 — built to Scott's #389 answers (#392)

- Links read the WHOLE session's learner turns by default (`JEV_LINK_SCOPE=whole|slice`).
- Term question is one atomic yes/no (`term_used`); class = concept (k < n) | term (k = n AND
  term_used < θ) | none. Every probed principle gets an entry.
- No extension on the probe: score = k/n. `extension_bullet` removed from the bank.
- n = derivable links; a disagreeing `scoring_n` is logged and returned as `nMismatch`.
- Seed never posed → link rows `not_asked` (p null), out of the score; `not_asked` list carries
  the professor and student labels. Needs migration 121 (NOT APPLIED).
- [ASSUMED] seed posed is asked once per session with the FULL conversation (prober + learner);
  the old code sent learner turns only, so every seed would have looked unasked.
- Model pin jev-1.14.0. Every field sent to Jev is de-identified at the door (`lib/jev-deidentify.js`).
- Bank wording for `term_used` and `seed_posed` is still a PLACEHOLDER — Scott's file replaces it.
- Planted look-alike cases: `experiments/jev-scorer/planted-cases.js`, stored as replay_cases
  agent='jev_scorer' (shared-todos). Run with `scripts/jev-scorer-replay.js --planted`.

## 2026-12-04 — project coach on Scott's #397 bank (WATCH ONLY)

#397 supersedes the #380 state machine. Built dark: `lib/coach/project-coach.js` (pure rules),
`lib/coach/project-coach-watch.js` (shell), questions in `prompts/jev/project_coach_bank.json`,
numbers in `prompts/jev/project_coach_rules.json`, log table `project_coach_turns` (migration 124).
Flag `PROJECT_COACH_WATCH=1` runs it after the reply is sent; the student sees nothing new.

- [SCOTT] engaged scores 0.52–0.70 (Jev noise band): count / ignore / half — built as a setting, default half.
- [SCOTT] Which pace thresholds the speed button moves — placeholder rows in the rules file.
- [SCOTT] The "maintain / descend / ascend to peak" cascade from the engaged count — not specified; counts are logged on every move.
- [ASSUMED] First element in play = first derivable step; challenge before re-presenting an unengaged element.
- [ASSUMED] Binding: learner words and drafts go in Jev's de-identified `problem` field, labelled with Scott's names; element/canonical/principle text is appended to the question.
- [ASSUMED] ⟦n/N⟧ indexes curriculum_this_session.units.
- B1 (states an unproduced link) is in the bank but `enabled: false` until Scott approves it.
