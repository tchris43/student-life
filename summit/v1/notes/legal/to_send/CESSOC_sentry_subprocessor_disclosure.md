# Disclosure to Ben Burk, CES SOC — Sentry as a new subprocessor

**DRAFT as of 2026-09-19. NOT SENT.** Taylor sends it.

**Why this exists.** §7 of the artifacts PDF sent 2026-09-04 commits us to telling CES SOC
before a new subprocessor reaches a BYU course, and §3 of that document says there is no
analytics vendor. Background: `../14_Sentry_monitoring_subprocessor_note.md`.

**READY TO SEND as of 2026-09-19.** DPA accepted (Taylor, 2026-09-19), so the "Executed"
line is true. The tense below says Sentry is deployed but not yet collecting — which is
accurate right now, because the commit that switches it on is blocked behind an unrelated
red test and has not been pushed. **Send it while that is still true** and the §7
commitment is met on time rather than retroactively. If the switch-on happens first,
change that sentence to say it is running.

**Retention figures below are for the free Developer plan** — 30 days on every stream.
They change if the account is ever upgraded.

**How to send.** Body is everything between "Hi Ben," and the signature. No attachment.

---

Hi Ben,

One disclosure, under the §7 commitment in the artifacts document — that I would tell you
before a new subprocessor reaches a BYU course.

We are adding **Sentry** for error monitoring. It tells us when the application breaks: a
failed database write, a scan that never finished scoring, a payment webhook that errored.
The code is deployed but not yet collecting anything — I am sending this before switching
it on rather than after.

**It is not product analytics.** It does not track what students click, how long they stay,
or what they look at. I am flagging the wording directly because §3 of the document I sent
you says "there is no analytics vendor" — that remains true in the sense meant, but Sentry
is a new recipient of application data, so I would rather correct my own record than have
you find the discrepancy. That row will list Sentry as a monitoring subprocessor.

**What it receives.** Performance timings and stack traces; unhandled error messages; and a
filtered copy of our own operational logs. IP addresses and request headers are not
attached — that setting is off.

**What it does not receive.** No student-authored content: no typed answers, no
transcripts, no display names, no email addresses. The log stream passes through a single
filter with an explicit allowlist, so only operational categories — database failures,
stuck scoring, payment errors, startup problems — are forwarded. Everything logged inside a
student's tutoring session is excluded, with a content filter and a length cap behind that.
It is enforced in one place and covered by tests that fail if anyone widens it.

The forwarded lines do carry our own internal record IDs — random UUIDs for a session or an
account, meaningless without access to our database, and what makes a failure report
actionable at all. I would rather state that than claim the stream is identifier-free.

**Retention.** 30 days for all Sentry data on our plan, then deleted on their side.

**DPA.** Executed. Sentry's is at `sentry.io/legal/dpa/`; their own subprocessor list is at
`sentry.io/legal/subprocessors/`, with 30 days' notice before additions.

**One forward-looking question, so I can plan rather than surprise you later.** Summit does
not use product analytics today and this email is not a request to. But it is a normal
thing for a product to add, and I would rather know the rule in advance than guess at it.
If we later wanted something that does measure usage — which pages students visit, where
they drop out of a scan — what would that take on your side? Is a notification like this
one enough, or would it need a fresh review? Knowing the threshold tells me what to
budget for, and it means the next email can arrive with the right things already attached.

Nothing here changes what students see, what we collect, or how deletion works. Happy to
answer questions, and happy to leave it off until you have had a chance to look.

Thanks,
Taylor Christensen
Summit
support@summitproficiency.com

---

*Internal — do not paste below this rule.*

**If he asks why we need it:** all three failure modes have happened — transcript
persistence has silently lost sessions, scoring has stranded when a student closed the tab,
and roughly one source decomposition in three fails on identical input. Each was found by
hand, late. Monitoring makes it more reliable for the students in his care.

**If he asks for the allowlist:** send the table in `../14_Sentry_monitoring_subprocessor_note.md`,
not the code.

**If he wants it off pending review:** `SENTRY_ENABLED=0` in Render. Do not argue the point.

**Do not chase in this email:** his three outstanding answers (Anthropic as disclosed
subprocessor, SOC 2 path, what requiring-for-credit triggers).
