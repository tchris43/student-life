# PLAN — Project-mode A1/A2 cut

Companion to `project_mode_a1a2_cut_spec.md`. Tracking: shared_todos #305 (Scott's ask),
#308 (the four pedagogy questions back to him).

This is a **decision list plus a build order**, not pseudocode — per CLAUDE.md's
intent-verification protocol, the load-bearing HOW-forks were surfaced and Taylor ruled
each one. His rulings are recorded below so a later reader can see what was decided rather
than inferring it from the code.

---

## Taylor's rulings (2026-08-20)

**1. Where `episode` and `world_state` live → two new columns on `projects`.**
The `master_gameplan` JSON would accept both without a migration
(`schemas/master_gameplan.json` is `additionalProperties: true` at both levels). Rejected
anyway: A5 writes `world_state` and the Architect writes `episode` seconds apart in the same
post-session chain, so sharing one JSON column is read-modify-write with two writers — a
silent data-loss shape. Separate columns give each writer its own surface. One migration is
cheap; a lost `world_state` is not.

**2. Architect Mode 2 trigger → fire-and-forget after A5, retry on next visit.**
Mirrors the pattern already working in `lib/encoding-record.js:5-16` rather than
introducing job-queue infrastructure mid-cutover. The retry-on-next-visit weakness does not
bite here: the only consumer of the episode is the learner returning, so the heal happens
exactly when it is needed. Marked *"for now"* — revisit if the Architect's 30-200s call
proves flaky in this position.

**3. Gameplan transport into Agent 3 → system context.**
Not a synthetic first user message. The deciding factor is transcript pollution, not cost:
the same transcripts feed A4's scoring and Scott's consent-filtered research views, and a
synthetic learner turn at position one distorts both. Prompt caching is a secondary win.

**4. Deploy gating → none. Ship it all.**
The recommendation was one flag scoped to the switch-over (routing + the A4/A5 split + the
Mode 2 trigger), leaving the additive two-thirds unflagged. Taylor overrode: Summit has no
users, and standalone sessions are unaffected by every item here, so the only thing a
broken project session can cost is Scott's own testing time. **Consequence, stated
explicitly:** publishing the five 2026-08-19 prompts becomes a prerequisite for using
project mode at all, not a follow-up. Communicated on #308.

**5. Project-vs-standalone discriminator → one helper, four callers.**
Lift the existing master-gameplan-presence test at `server.js:1795` into a named helper and
call it from every new branch. A second, independently-written check is how the two tracks
drift apart — the failure being a session where Agent 1 is skipped but A4 still writes
memory, which is silent.

---

## What is already done (verified against the repo, not assumed)

- **Item 1, the phase parser.** There is nothing to build. No code in `server.js` or `lib/`
  branches on phase values — that was #242's own closing finding, re-verified in
  `tests/unit/posture-slot-kn.test.js:6-11`. Coherence rides free for both Agent 3
  variants, and the standalone backport needs no backend change.
- **Item 2, the routing discriminator.** The test exists (`server.js:1795`); what is
  missing is only its reuse at the new branch points — see step 2 below.
- **The contract schema question.** No `master_gameplan` migration is needed for either new
  token; ruling 1 moves them out of that blob for a different reason.

---

## Build order

Each step lands independently and leaves the tree green.

**Step 1 — migration: `episode` and `world_state` columns on `projects`.**
Both nullable; absent is the normal first-session state. Include the GRANT block (new
tables/columns on Summit's Supabase need explicit grants or supabase-js returns 42501).

**Step 2 — the discriminator helper.**
Extract the `server.js:1795` test into a named, exported helper. Refactor the existing call
site to use it *first*, with no behavior change, so the helper is proven before anything new
depends on it.

**Step 3 — contract validation for both tokens.**
Ajv validators mirroring the shapes in the SPEC, plus the two invariants Ajv cannot express:
every `episode.unit_id` is a kept node in that session's curriculum set, and every fact
reconciles against `world_state`. Same double-validate structure as
`lib/master-gameplan-schema.js`. Validate at WRITE time so a bad episode is caught before a
learner opens on it.

**Step 4 — project Agent 3 input assembly.**
Build the system-context payload (ruling 3): spine, `curriculum[session_index]`,
`mastery_archetype`, decomposition, `episode`, cross-session record. Route project sessions
straight to Agent 3 — no Agent 1, no Agent 2, no `end_intake`.
*Blocked on Scott for F1 only* (what happens when the episode is missing) — build the happy
path, leave the missing-episode branch behind an explicit TODO rather than guessing.

**Step 5 — A4 project branch.**
In project mode A4 emits score / starting point / reasoning / gaps only. Standalone A4 is
byte-identical. Both existing call sites need the branch — the `end_loop` path and the
`awaiting_close` path (`server.js:5383-5412` is the shared tool schema).

**Step 6 — A5 outbound writes.**
A5 gains `memory_summary`, `learner_style_ops`, `fluency_gaps`, and `world_state` in project
mode. Same tables, same shapes, same consumers as when A4 wrote them. **Steps 5 and 6 ship
together** — shipping 5 alone means nobody writes continuity memory, which is silent.
While here, confirm A5's existing retry path covers the three relocated fields and not just
the encoding record (SPEC F6).

**Step 7 — Architect Mode 2 trigger.**
Post-session, server-side, fired after A5 (ruling 2). No learner display. Authors the
`episode` for `session_index + 1` off `world_state` + carried gaps + score.

---

## Protocol notes for the build

- **Contract tests at creation time, not later.** Steps 3, 5, and 6 each create or change a
  surface with more than one consumer, and each regresses silently. The A4/A5 relocation is
  the sharpest: its failure mode is "continuity memory stops being written and nothing
  errors." Pin the invariant when the surface is made.
- **Blast-radius pass on step 5/6.** The three relocated fields have readers beyond the
  write site (cross-session record assembly, node due-ness, `learner_style_nodes`). Grep
  every reader before moving the writer.
- **Intent-check on steps 4, 5, 6, 7.** All four sit in the silent-expensive slice —
  session state and scoring.
- **Scott's four open questions** (#308) touch F1, F2, F3, F4 in the SPEC. Steps 1, 2, 3, 5,
  6, 7 proceed against the recommendations; the missing-episode branch in step 4 waits.
