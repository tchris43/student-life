# Sentry — error monitoring as a new subprocessor

**Written 2026-09-19. Merged and LIVE the same day.**

**Sentry is ON in production.** Taylor ruled that monitoring runs and that the CES SOC
disclosure goes out alongside it rather than gating it. That is his call to make; this note
records it as a decision rather than an oversight, because the sequencing below was
written the other way round and a later reader would otherwise read the gap as a mistake.

**Kill switch:** `SENTRY_ENABLED=0` in the Render dashboard, effective on restart, no code
deploy. It is on by default precisely because it is unset everywhere, so `instrument.js`
deliberately does NOT use `lib/feature-flags.js` — `isFlagOn` treats unset as off, which
would silently disable monitoring in every environment. `tests/unit/sentry-kill-switch.test.js`
pins both halves.

**The disclosure email was SENT 2026-09-19**, before Sentry collected anything — the
switch-on was blocked behind an unrelated red test, which is what let the §7 commitment be
met on time rather than retroactively. Copy of what went out:
`to_send/CESSOC_sentry_subprocessor_disclosure.md`.

**Taylor cut the closing offer to hold the feature pending Ben's review.** So we disclosed
and turned it on, rather than disclosing and waiting. If Ben asks us to pause, that is a
fresh request, not a standing offer being taken up.

**STILL OPEN:** §3 of the packet still says there is no analytics vendor, and the
resolution-log line still reads as an unqualified "none". Both need the Sentry row. Ben has
also been asked what a future product-analytics vendor would require — his answer, when it
comes, belongs on this page.

---

## ⚠ Merging this contradicts a claim already filed with CES SOC

The artifacts PDF sent to Ben Burk on **2026-09-04** says, in two places:

- **Resolution log, "Analytics provider":** *"**None.** Verified in code — no GA/gtag,
  Plausible, PostHog, or Mixpanel anywhere."*
- **§3 Subprocessors:** a row reading *"Analytics | — | **None. There is no analytics
  vendor.**"*

Sentry is an error-monitoring and performance vendor. It receives data from the running
application. Whatever word is used for it, a reviewer reading §3 after this merges would
find a recipient of application data that the table says does not exist.

The same packet, §7, commits us to **telling CES SOC before a new subprocessor, or a new
category of student data, reaches a BYU course.** The covering email restates it: *"A
third-party analytics or feedback service would be a different matter, and the attached
document commits us to telling you before anything like that lands."*

**Three things are due, and Sentry is already running — so they are now owed rather than
pending:**

1. An email to `cessoc-riskmgt@byu.edu` disclosing Sentry, describing what it receives,
   and saying it is error monitoring rather than product analytics.
2. A new row in **§3 Subprocessors** of `reviewed/CANONICAL_compliance_packet.md`, and a
   correction to the resolution-log line, which currently reads as an unqualified "none."
3. A corresponding line in the published privacy policy if §3 is mirrored there.

§7 says *before it lands*. It has landed, so the honest description is that we are late on
a commitment rather than ahead of one — which is a reason to send item 1 promptly, not a
reason to soften it. The draft is written to say so plainly.

---

## What Sentry actually receives

Three separate streams, and they are worth distinguishing because they carry very
different data.

### 1. Traces and profiles

`instrument.js` sets `tracesSampleRate: 1.0` and `profileSessionSampleRate: 1.0`. Every
request produces a performance trace; profiling samples the Node process. These carry
timing, route templates, and stack frames. They do not carry request bodies.

`sendDefaultPii` is **not** enabled (it defaults to `false` on SDK 10.x), so IP addresses
and request headers are not attached.

### 2. Unhandled errors

`Sentry.setupExpressErrorHandler(app)` reports errors that reach Express's error path. In
practice most Summit handlers `try/catch` and return their own 500, so relatively few
errors take this route today. Those that do carry a stack trace and the exception message.

### 3. A filtered copy of operational logs — the deliberate part

This is the stream that needed a decision, and it is constrained at a single chokepoint in
`lib/ops-log.js`, contract-tested in `tests/unit/ops-log-allowlist.test.js`.

**The line drawn: forward evidence that the machine failed the learner. Never forward what
the learner said.**

Only console lines whose leading `[tag]` is on an explicit allowlist are copied. Every
allowlisted family has the same shape — `[tag] <operation> failed <ids>: err.message` —
identifiers plus an error string, with no prose and no model output. The families, and why
each one is there:

| Family | Why it is worth an alert |
|---|---|
| `[PERSIST-FAILURE]`, `[db]` | transcript persist drift has silently lost transcripts three times |
| `[sweep]`, `[runScoringTrigger]`, recovery-slot and lease tags | stranded scoring — a learner closes the tab and is never scored |
| `[curriculum-designer]`, `[concept-tagger]`, `[architect-mode2]` | decompose flakiness; roughly one carve in three fails on identical input |
| `[stripe/*]`, `[redeem-code]`, `[me/credits]` | money |
| `[boot]`, `[schema-check]`, `[access]` | booted against the wrong config or a missing migration |
| `[score]`, `[a5]`, `[GENERATION-FAILURE]` | scoring degraded quietly instead of failing loudly |

Everything else — including every tag that fires inside a learner turn, such as
`[probe-chat]`, `[fluency-drill]` and `[end_intake]` — is printed to the console and goes
no further.

Two further guards sit behind the allowlist, because a tag check alone would not survive
someone writing a new log line under an old tag:

- **Deny markers.** A line matching `raw=`, `transcript=`, or an email-address pattern is
  dropped even under an allowlisted tag. `raw=` is the shape of both known payload dumps
  (`lib/curriculum-designer.js:645`, `lib/fluency-drill.js:553`), which log raw model tool
  input and are *not* allowlisted, but which could be retagged by accident.
- **Hard caps.** Each argument is truncated at 200 characters and the assembled message at
  1000. An allowlisted line never approaches either; anything that does is not the shape
  that was vetted, so it is cut rather than forwarded whole.

Each guard has a demonstrated counter-example: removing the deny-marker check, the
truncation, or the allowlist check each turns specific named tests red. That was verified
by injecting all three, not asserted.

---

## The identifiers that DO go, and why they were kept

This is the part worth stating plainly rather than burying, because it is the honest
answer to "does any student data reach Sentry."

Allowlisted lines carry **identifiers**: session ids, project ids, material ids, and — in
the `[db]` family — `user=<Supabase UUID>`.

These are **pseudonymous**. They are not names, not email addresses, not student numbers,
and not anything a reader outside our database can resolve to a person. They are also what
makes an alert actionable at all: an error that does not say which session broke cannot be
investigated.

They are nonetheless identifiers that resolve to a student **inside our own database**,
which is the reason this is written down in the legal notes rather than left as a code
comment. If CES SOC asks whether student data reaches the monitoring vendor, the accurate
answer is: *no student-authored content and no direct identifiers; internal record ids
only, which are meaningless without access to our database.*

**Do not add an email address, a name, or any learner-authored text to a log line under an
allowlisted tag.** The deny markers catch the two obvious cases; they are a backstop, not
a substitute for the rule.

---

## Open items, not yet ruled on

1. **The disclosure email to Ben Burk has not been written or sent.** It is the gate on
   merging, per §7.
2. **Retention: 30 days, every stream.** ~~Open~~ — settled. The account is on the free
   **Developer** plan (Taylor, 2026-09-19), which is 30 days for error events,
   transactions, profiles and logs alike. There is no per-project retention setting, which
   is why looking for one finds nothing: Sentry fixes it by plan tier
   (`docs.sentry.io/security-legal-pii/security/data-retention-periods/`). **If the account
   is ever upgraded to Team or Business, error retention becomes 90 days** and both the
   packet and the disclosure email need updating.
3. ~~**The deploy gate ships telemetry to production Sentry.**~~ Fixed the same day. Both
   spawn sites — `tests/run-gate.js` and `playwright.config.js` — now set
   `SENTRY_ENABLED=0` for the server they start, so gate runs no longer mix CI traffic
   into the live project. **Any future harness that spawns `server.js` needs the same
   line**; Sentry defaults on, so forgetting it is silent.
4. **Sentry's DPA is published but not yet executed.** The drafted email asserts it IS
   executed, so this has to be true before sending or that sentence has to change. It is at `sentry.io/legal/dpa/`
   (version 5.1.0, effective 2024-05-29) and is **not** automatic — it has to be entered
   into, following the instructions on that page. Sentry's own subprocessor list is at
   `sentry.io/legal/subprocessors/`, with 30 days' notice before additions. Execute it
   before the disclosure email goes out, so the email can say it is done.

---

Related: `reviewed/CANONICAL_compliance_packet.md` §3 and §7,
`to_send/CESSOC_reply_draft.md`, `correspondence/2026-08-31_CES_SOC_Ben_Burk_reply.md`.
