# Oracles — the five highest-risk surfaces

**What an oracle is.** A statement of what *correct* means that lives **outside** the
implementation. Without one, a test can only assert that the code does what the code
does, and green stops meaning anything.

**Why these five.** They are the top-ranked `A` rows in
[risk_register.md](../risk_register.md) where a wrong answer is silent and expensive.

**What Taylor does with it.** Rule each property: **yes, that's what I meant** /
**no, I meant something else** / **not actually a rule**. A property you reject is the
valuable outcome — it means the code has been enforcing something you never chose.

**What these are NOT.** Not tests, not a spec, not a description of the code. Each one
is a sentence that must stay true no matter how the code is rewritten. Drafted from the
source, so where the code already documents its own intent the property quotes it —
those are the easy ones. The interesting ones are marked ⚠.

**Status key:** `held` = a named test pins it · `unpinned` = true today, nothing asserts
it · ⚠ `violated` = the property does not currently hold somewhere.

---

## 1 · The scorer — `lib/computed-score.js`

The best-documented surface in the repo; these were mostly readable straight off the
file. Scott's formula: `score = round(100 × [0.70 × (ΣK/ΣN) + 0.30 × (j/m)])`.

**S-1 · A score is never outside 0–100.**
Clamped after rounding. A number outside the range would reach a professor's report as
an impossible value and destroy trust in every other number on the page. — `held`,
`score-clamp.test.js`

**S-2 · A missing transfer problem lowers the score by nothing at all.**
When the session ends before the closing problem is posed, the transfer term does not
*exist* — it is not zero. Scoring it as 0/m would multiply every such score by 0.70 and
punish learners for running out of time. Scott: absent is "normal, not an error."
— `held`, `computed-score.test.js`

**S-3 · Unmeasurable is never zero.**
No `principle_scores`, an empty array, or a zero denominator returns *null* and falls
back to A4's typed number. Returning 0 would tell a learner they produced nothing when
the truth is nothing could be measured. — `held`

**S-4 · A malformed principle can only ever lower the score, never raise it.**
An entry with a non-integer `n` is counted as malformed, not skipped — skipping drops it
from the denominator too, which silently *inflates* the score of a learner who produced
nothing on that principle. A partly-readable array looks exactly like a short one.
— `held` (caught by intent-check 2026-08-25)

**S-5 · A row's rubric version records how *that row* was scored.**
Per row, never a global constant: a session that fell back to the legacy path keeps the
legacy version. Otherwise the bump labels rows that were never computed, destroying the
distinction it exists to draw. — `held`, `rubric-version-contract.test.js`

**S-6 · Two sessions of visibly different quality must not produce the same score.**
A4's own rule, and the reason the formula replaced the model's typed number — three
Isaiah sessions at 44%, 67% and 71% coverage all stored **62**. ✅ **Pinned 2026-09-08**
by `score-meaningfulness.test.js`: those three coverages now produce three different
numbers; the score is strictly monotonic in evidence; the ends are real (0 and 100, so
a compressed scale cannot hide); the transfer term actually moves the number; a session
that ran out of time outscores one that failed the transfer; and overshooting the
transfer clamps rather than inflates. Counter-example proven by removing the
renormalisation — three tests went red. — `held`

---

## 2 · The decompose gate — `lib/decompose-runner.js`, `specs/decompose_gate_spec.md`

**D-1 · No session starts on a project whose carve has not succeeded.**
Enforced server-side in the `/api/chat` dispatch. A hidden button is not a gate.
— `held`, `decompose-gate.test.js`

**D-2 · The gate applies only to projects with no `master_gameplan` yet.**
Every project created before #256 has no decomposition, so a blanket gate would lock
every existing learner out of their own course on the deploy that shipped it. — `held`

**D-3 · Every terminal outcome is recorded, including the ones nobody is watching.**
A run that *starts* writes `running`. That is what makes process loss visible: a
`running` row with an old `decompose_updated_at` lost its process and nobody will ever
finish it. Without the start-write, "in flight" and "dead" are indistinguishable
forever. — `held`, `decompose-reliability-contract.test.js`

**D-4 · A learner is never told their material is bad when the system broke.**
The three failure buckets exist to sort this. Transient failures auto-retry twice before
the learner sees anything; only the *actionable* bucket may say something about the
learner's own upload. — `held` for the bucketing

⚠ **D-5 · The same source carved twice produces the same carve.**
Not literally byte-identical — the same principles, the same count, the same order. The
decomposer currently fails on roughly 1 in 3 attempts against *identical* input, which
means this property does not hold and the failure is attributed to the learner's
material. This is register row **L2**. — `violated`

---

## 3 · The paywall — `lib/subscription-access.js`

**P-1 · A session that has begun is never re-gated.**
"Soft block" means never cutting someone off mid-session. The gate runs on the first
turn only; the cap takes effect at the *next* session start. Moving the check onto every
turn silently converts the soft block into a hard one. — `held`, `paywall-gate.test.js`

**P-2 · A subscriber never burns legacy credits.**
Subscription is checked before credits, so someone paying monthly who also holds an old
balance does not silently spend it. — `held`, `subscription-access.test.js`

**P-3 · Legacy credits are never metered against the spend cap.**
They were bought under the per-session model; metering them would retroactively change
what was sold. — `held`

**P-4 · A misconfigured cap never becomes a zero cap.**
A malformed `SUBSCRIPTION_SPEND_CAP_USD` falls back to the default. A 0 would lock out
every paying subscriber at once — the failure direction matters more than the value.
— `held`

**P-5 · An operator account cannot be locked out during an incident.**
Bypass is checked first, before anything below it can fail. — `held`

**P-6 · The cap measures all the money the user actually spent.**
✅ **FIXED 2026-09-04 by Taylor** (commit `59d7095`, migration 100): `token_usage.user_id`
is now written at the decompose call sites and `subscription_period_spend()` LEFT JOINs,
counting a row when its session belongs to the user **or** it names the user directly.
Re-measured 2026-09-08 over all session-less spend since Sept 5: **$0.5188 attributed,
$0.0201 not** — the `decompose-runner` money lands, and the residue is `triage_leaves` at
about 4% of session-less spend. ⚠ Still `unpinned`: no test asserts the LEFT JOIN, so a
future rewrite back to an INNER JOIN goes unnoticed. — `held in code, unpinned by test`

---

## 4 · Session state — `/api/probe/v2/start`

**T-1 · Same learner + same material + an unfinished scan returns the SAME session.**
Nothing new is minted. Before this, closing the tab and re-opening the professor's link
restarted at question 1 and orphaned the half-finished scan — 43 such rows in the live
DB, 31 of them duplicate pairs. — `held`, `probe-start-resume-contract.test.js`

**T-2 · A running session keeps the disclosure it was locked to at its own mint.**
A professor who raises a material's report mode mid-term must not retroactively widen
what an already-running scan discloses. The privacy half, and the silent-expensive one.
— `held`

**T-3 · A refresh never destroys work the learner can see.**
Anything streamed to the learner is persisted before the turn is acknowledged —
otherwise a refresh during the closing problem strands it. — `held`,
`close-response-persist.test.js`

**T-4 · A finished session is always scored, whether or not the learner comes back.**
Recovery used to fire only when the learner polled `/result`, so a closed tab stayed
unscored and nothing anywhere reported it. Closed 2026-09-15 by an unawaited boot
sweep at boot plus a 5-minute re-sweep over sessions quiet for 15 minutes (Taylor's
ruling), sharing the `/result` recovery's own spend ceiling. Armed on Render only —
off a production host the sweep deliberately does not run. — `held`,
`probe-stranded-scoring-sweep.test.js`

---

## 5 · Consent filtering — `profiles.consent_research`

⚠ The weakest of the five, and the one where a violation is unrecoverable.

**C-1 · Research consent is per account, and there is exactly one source of truth.**
`profiles.consent_research`. Any surface deciding what may be studied reads that column
and not a local flag. — ✅ `tests/unit/consent-boundary-contract.test.js` (2026-09-08)
pins the write path: an unsent flag is never overwritten, an explicit `false` always is,
the value is coerced to a real boolean, `consent_seen_at` stamps once, and a failed read
aborts rather than writing on a guess. Counter-example proven by dropping the
`!== undefined` guard in `db.js` — exactly one test went red.

**C-2 · A surface that cannot read consent must default to NOT consented.**
✅ **FIXED 2026-09-08** (Taylor's ruling, rulings ledger **#39**). `lib/fluency-drill.js`
now reads `profiles.consent_research` before opening SSE, mirroring `probe-chat.js:583`,
and still fails CLOSED on a read error. Pinned by four behavioral tests in
`fluency-drill.test.js` driving the real handler — consenting, non-consenting, failed
read, and a missing profile row; counter-example proven by restoring the literal.
The generalized rule from #39: **a hardcoded consent value is a bug even when the
hardcoded value is the safe one.** — `held`

⚠ **Forward-only, and worth knowing:** drill exchanges persisted before 2026-09-08 all
carry `consent = false` and were not backfilled. A consenting learner's older drill
transcripts stay outside research reach. That is the safe direction and matches how
`student_share_level` was handled, but it means drill data has a visible before/after
line in it.

**C-3 · Consent is a gate on what is *read*, never a filter applied afterward.**
A non-consenting learner's data must not reach a research query at all. Filtering
results after the fact means the data was already loaded, and one forgotten `.filter()`
becomes a breach. — ✅ **Pinned 2026-09-08**: all three `consenting_*` views are
asserted to carry `consent_research IS TRUE`, joined live from `profiles` rather than
snapshotted per row — which is also the mechanism behind C-5. Counter-example proven by
deleting the WHERE clause from one view; exactly that view's tests went red.

⚠ **C-4 · A learner's own words never cross to a professor.**
Only labels and aggregates, minimum cohort size enforced. — `held` for the
misconceptions rung, `class-misconceptions.spec.js`; `unpinned` as a general rule across
future professor-facing surfaces.

**C-5 · Withdrawing consent removes past data from research reach, not just future data.**
**Taylor ruled 2026-09-04: yes, this is intended** — withdrawal reaches backward.

✅ **And it already holds** — my draft said "could not find code implementing it", which was
wrong. I looked for a deletion routine; the mechanism is a live filter. All three research
views (`consenting_sessions`, `consenting_scores`, `consenting_memories`) filter on
`profiles.consent_research`, verified against prod 2026-09-04. Flipping the flag stops
past rows being returned **immediately**. The compliance packet says the same thing at
`CANONICAL_compliance_packet.md:133`, corrected earlier the same day: *"deletes nothing …
the effect is real … but it is NOT deletion."*

Two honest limits on the property, neither of which changes the ruling:

- **Data already extracted is beyond reach.** A CSV pulled before withdrawal sits outside
  every view, and no flag can claw it back. This is a property of exports, not of consent.
- ⚠ **The published privacy policy currently promises LESS than the system does.**
  `CANONICAL_privacy_policy.md:121` — *"You can withdraw this consent for future use"* —
  and `:124` — *"Withdrawing consent does not affect processing already…"*. The safe
  direction, so it is not a broken promise; it is an inaccurate one, and it understates a
  privacy protection Summit actually implements. Worth correcting the next time the policy
  is opened, not worth a special pass. **Priority: low, and Taylor called it low before
  any of this was checked.**

---

## What this exercise found

**Five properties did not hold when this was drafted**, all of them already register
rows: **S-6** (nothing checks that a score is meaningful), **D-5** (identical input,
different carve), **P-6** (the cap sees 22% of spend), **T-4** (a closed tab stays
unscored), and **C-2** (a second surface deciding consent for itself).

**Four of the five are now closed** — S-6 pinned by `score-meaningfulness.test.js`,
P-6 fixed by migration 100 and pinned by `spend-cap-attribution-contract.test.js`, and
C-2 fixed by Taylor's ruling #39 on 2026-09-08, and T-4 fixed 2026-09-15 by the
stranded-scoring boot sweep. **D-5 alone remains**, still named out loud in
`tests/unit/oracle-gaps.test.js` so every run reports it.

**C-5 came back clean.** It was the one candidate for a promise the code does not keep,
and checking it found the reverse: the system already does what a learner would assume,
and the published policy undersells it. Worth noting that the check was only prompted by
writing the property down — the behavior had never been stated anywhere as a rule, so
there was nothing to check it against.

*Drafted 2026-09-04 from the source. Every property traceable to a file or a written
ruling; none invented to fill a gap.*
