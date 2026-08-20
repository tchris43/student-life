# Element substrate — contract terms (backend side)

**#276 item 7.** The five net-new tokens the element-substrate cutover introduced, defined
once, with the one overload spelled out.

> **Which copy is canonical.** `Summit_Contract_Terms_Reference.md` is Scott's and is not in
> this repo — #276 says the tokens were "confirmed absent" from it, so he has read it. This
> file is the **backend-side** reference: what the code actually accepts, stores and reads.
> If the two ever disagree, Scott's is the contract and this one is the bug. Flagged to him
> on #298.

---

## The tokens

### `scoring_path`
An ordered array on each **decomposition unit**, authored once by the Master Decomposer at
decompose time. It is the element set a principle is built out of — the thing Agent 3
descends against and Agent 4 scores over.

Carried, never re-derived. The Architect forward-copies it, the session brief forward-copies
it, and no downstream agent re-grains it. *(Substrate spec R7: "A3 and A4 count against the
same fixed set, authored once, re-grained by no one.")*

Each entry is a **step**:

| field | on | meaning |
|---|---|---|
| `step_key` | all | unique + stable, disjoint from every `unit_id` **and** `leaf_key` |
| `kind` | all | `derivable` \| `input` |
| `prompt` | all | what the step asks |
| `canonical` | derivable — **required** | the correctness-gate answer key for this step |
| `builds_on` | derivable | prior `step_key`s / `leaf_key`s this rests on |
| `leaf_ref` | input only | the `leaf_key` this given points at |

### `scoring_n`
Integer on the unit: the count of steps whose `kind` is `derivable`. It is the **denominator**
of the posture fraction, which is why a wrong one is expensive — see the drift note below.

### `step_key`
A step's identifier. Shares **one namespace** with `unit_id` and `leaf_key`; a collision is
rejected at master-write time (`master-gameplan-schema.js`), because the three are used
interchangeably as references in `builds_on` and `leaf_ref`.

### step-level `canonical`
The answer key for a single derivable step. Distinct from a unit's `canonical_branch.canonical_text`
(the whole principle's kernel, which is what **Fluency** drills) and from a leaf's
`canonical_text` (a flash-card answer). Three different canonicals at three grains — this one
is the finest, and only Agent 4 reads it.

### `k/n`
The **posture** fraction. `n` = total elements in the principle, `k` = how many the learner has
produced unaided. Every learner opens at `n/n`. A step counts toward `k` only when its own
relation is produced — **no credit by elimination**.

---

## ⚠ The one overload: two different `n`s

Two fractions ride in the head of the same Agent 3 turn, and they mean different things.

| slot | shape | `n` means | `N` / denominator means |
|---|---|---|---|
| hidden progress marker | `⟦n/N⟧` | the principle being built **now** | total principles in the gameplan |
| posture slot | `k/n` | *(numerator is `k`)* | total **elements** in this principle |

**They cannot collide at runtime**, and it is the bracket that guarantees it: the progress
parser (`LOOP_MARKER_RE`, `public/index.html`) requires `⟦ ⟧`, so a bare `3/7` posture can
never drive the progress bar. That property is pinned by
`tests/unit/posture-slot-kn.test.js` — relaxing the regex to accept an unbracketed fraction
would make every posture advance the learner's progress bar, wrongly and silently.

Doc-clarity only, per #276 item 7. But the test is what keeps it that way.

---

## What the backend does and does not enforce

**Accepted, not required** (Scott's ruling, 2026-08-18): a unit with no `scoring_path` is
valid. Every master carved before v13c stays promotable.

**Rejected:** a `scoring_path` with **no** `scoring_n`. Agent 4 would read `n` as undefined
and the k/n signal the whole loop runs on becomes `NaN` with no bad value for anyone to notice.

**⚠ Open (2026-08-20):** a `scoring_n` that **disagrees** with the derivable count is currently
a hard `scoring_n_mismatch` that fails promotion. Scott ruled the opposite — *"do NOT
hard-validate `scoring_n === count(derivable)` yet — the count drifts run-to-run, so do not
reject on mismatch"* — because the drift is the measurement that decides whether the rule can
be tightened. Surfaced on #298; unresolved at time of writing.

**Not enforced anywhere:** the *quality* of a carve's grain. Scott's granularity test (two Opus
decomps of the same chapter, does `scoring_n` match node-by-node) is the reliability risk, and
it is a measurement, not a validator.

---

## Settled adjacent questions

- **Inter-node links do NOT enter session `k/n`.** Posture is within-principle only. A produced
  link is scored later, as a within-principle element when its second principle is taught, and
  integration also shows in the transfer problem. *(Scott, #290.)* No wiring needed.
- **`kind` is overloaded across two different objects** — a **leaf**'s `kind` is
  `conceptual | recall`, a **step**'s `kind` is `derivable | input`. Same key, different enums,
  different objects. Scott's #276 note miscalls the leaf enum `reasoned|recall`; `reasoned` was
  retired in the v7.0 drill cutover and is now rejected. Whether to rename one is still open.
