# Handoff — the probe learner never gets asked for a name (consent UI)

*Paste everything below the line into the session that has been working the consent UI.*

---

## The problem, in plain terms

The professor's class list is supposed to show **who completed a scan, by name**. The learner
disclosure notice promises exactly that, before they click Begin:

> "Before you start: your professor will see your name and that you completed this scan — that
> part you can't take back."

**Today that sentence is false for almost every session.** The probe UI (`public/probe.html`)
never collects a name and never sends one. `tester_name` stays null, and
`shapeProfReport` falls back to `'Anonymous'`:

- `lib/probe-v2.js:2104` — `name: s.name || 'Anonymous'` (also `:2166`)
- `db.js:6504` — `name: r.tester_name`
- `lib/probe-chat.js:590` — reads `req.body.testerName`, which `probe.html` never sends
- Prod, 2026-08-27: **99 probe sessions, 7 with a name.** 92 show as "Anonymous."

The name that does exist comes from the *chat* homepage — `localStorage['summit_tester_name']`,
set in `public/index.html:1575/1935` and `public/settings.html:310-346`. The probe flow is a
different entry point and never touches it.

So there are two live defects at once: the disclosure copy promises something the payload does
not deliver (and per the FERPA checklist, **the copy is the promise and the payload is the
bug**), and the professor cannot award completion credit to anyone, which is the term the whole
Reynolds pilot rests on.

## What to build

Give the learner an **explicit, deliberate choice on the probe start screen, before Begin** —
not a blank field that silently defaults to anonymous:

1. **Put my name on it** — free text. Required if they want completion credit. This is the
   route a student takes when the professor is offering credit.
2. **Stay anonymous** — an equal, unpenalized option, stated as a real choice rather than an
   opt-out. Their gaps still feed the class-level aggregate; the professor sees "Anonymous" on
   the list and cannot give them credit.

Both consequences must be stated **at the point of choosing**, in the words they actually mean.
"Anonymous" must not read as "safer" or as "the coward's option," and naming yourself must not
read as the default everyone drifts into.

Then send it: `POST /api/probe/v2/start` (or the first `/api/probe/v2/chat` call) needs to carry
`testerName` so `db.js` persists it. Confirm which call site is the right one — `db.js:113`
preserves an existing name and only fills when empty, so a later call cannot overwrite it.

## The copy has a pin — read this before touching it

`DISCLOSURE_NOTICE` (`lib/probe-v2.js:1800-1821`) is a single ruled string, mirrored
character-for-character in `public/probe.html:1383` and asserted by
`tests/unit/probe-disclosure-notice.test.js:164`. Three copies must move together or the test
goes red.

**The current wording assumes the student is named.** With an anonymous route it is no longer
accurate as written — it needs a rewrite that covers both branches, or a branch of its own.
**Do not write that sentence and ship it.** Draft it, show Taylor the exact before → after
text, and let him rule. It is a privacy promise a professor is about to sign against.

## Contract test to add

The professor-facing roster is a shared surface with more than one consumer, and a silent
regression on it is expensive. Pin the invariant:

- A session with **no** `tester_name` renders as `'Anonymous'` on the roster — never as the
  account email, the `user_id`, the opaque `studentKey`, or an empty string.
- A session **with** a `tester_name` renders that name and nothing else.
- **Counter-example** (state it in the test, and run it once to watch it fail): change
  `lib/probe-v2.js:2104` to fall back to the account email or the user id instead of
  `'Anonymous'` — the test must go red.

`user_id` is read and dropped in `db.js` before `shapeProfReport` ever sees it. That is
load-bearing; the test should make it hard to undo by accident.

## The document this is keeping true

`summit/v1/notes/legal/reviewed/08_Reynolds_Pilot_Understanding_draft.md` §4 — a pilot
understanding Prof. Reynolds is about to sign. It now states both routes as real promises to
students. Read §4 before changing anything about what crosses to the professor.

Also relevant, do not weaken: `summit/v1/notes/legal/11_FERPA_non_involvement_checklist.md`
§§ D and F.

## Scope

In: the probe start screen, sending `testerName`, the disclosure copy rewrite (drafted, not
shipped), the roster contract test.

Out: the sharing ladder itself, `disclosed_mode`, `student_share_level`, the misconception
cohort gates, and anything in the aggregate payload. Those are ruled and stay as they are.
