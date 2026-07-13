# Confirmation email for the demo form — plan (NOT built)

**Goal:** when a prof submits the demo form (`public/demo.html` → `POST /api/interest`),
send them a one-line confirmation email. Nothing here is wired into production yet —
this is the plan + exact seam.

---

## 1. Does Summit send any email today?

**No.** Verified 2026-07-06:
- No email dependency in `package.json` (10 deps total; no nodemailer / resend /
  sendgrid / postmark / mailgun / ses / smtp).
- No `sendEmail` / SMTP / transport code anywhere in `server.js` or `db.js`.
- The only reference is a deferred note in
  `notes/scoring_tool_call_architecture_pseudocode.md` ("Custom SMTP, domain,
  branded emails — deferred").

So this is greenfield: adding email is purely additive, no existing sender to reuse.

---

## 2. Recommended provider

**Resend.** Simple REST API (`POST https://api.resend.com/emails` with a Bearer
key + JSON body), generous free tier (3,000 emails/mo, 100/day), no SMTP setup,
official Node SDK but a plain `fetch` works fine. For a solo founder validating,
it's the least ceremony to a working send.

- Alternative: **SendGrid** — also has a free tier, but more account/setup
  friction (sender identity, heavier dashboard) than the validation stage needs.
- Either way the wiring below is provider-agnostic (one helper, one env var);
  swapping providers later means editing only `lib/send-email.js`.

---

## 3. Wiring sketch (when Taylor decides to build it)

### a) Env var (Render + local `.env`)
```
RESEND_API_KEY=re_...            # secret; never commit
DEMO_FROM_EMAIL="Summit <hello@yourverifieddomain.com>"   # must be a VERIFIED sender
```

### b) New helper — `lib/send-email.js`
Thin wrapper around the provider so the call site stays clean and the provider is
swappable in one place. No-ops (logs + returns) when the key is unset, so local
dev and the deploy-gate tests never try to send.

```js
// lib/send-email.js  (sketch)
async function sendEmail({ to, subject, text }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.log('[email] skipped (no RESEND_API_KEY):', to); return { skipped: true }; }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.DEMO_FROM_EMAIL, to, subject, text }),
  });
  if (!res.ok) throw new Error(`email send failed: ${res.status}`);
  return res.json();
}
module.exports = { sendEmail };
```

### c) Fire-and-forget call site — inside `POST /api/interest`
The handler is at `server.js:6365`. It already records the signup via
`db.addInterestSignup(...)` (`server.js:6380`) and then returns 200 at
`server.js:6403`. Hook the email in **after the signup records, only on the
email-submit (non-decline) path, and do NOT await it** so a mail failure can
never break or delay the response the prof sees.

```js
// after: const result = await db.addInterestSignup({...});
//        ...success check + logging...
// and BEFORE: return res.status(200).json({...});

if (!isDecline && email) {
  // fire-and-forget: never blocks or fails the 200 response
  sendEmail({
    to: email,
    subject: 'Thanks for your interest in Summit',
    text: "Thanks for your interest in Summit — we'll be in touch to set up a demo for your class.",
  }).catch((e) => console.error('[interest] confirmation email failed:', e.message));
}
```

Notes:
- `.catch()` on the un-awaited promise is required — an unhandled rejection would
  otherwise surface as a process-level warning/crash.
- Keep it strictly after `addInterestSignup` succeeds so we never email someone
  whose signup didn't actually record.
- Guard on `!isDecline && email` — declines carry a null email.

### d) Template (plain text is enough for validation)
> Subject: **Thanks for your interest in Summit**
>
> Thanks for your interest in Summit — we'll be in touch to set up a demo for
> your class.

(HTML/branded version is a later polish; plain text avoids deliverability and
rendering gotchas at the validation stage.)

---

## 4. What Taylor must do (the human steps Claude can't)

1. **Pick the provider** (recommendation: Resend) and create the account.
2. **Verify a sending domain / from-address** in the provider dashboard — this is
   the load-bearing deliverability step. Without a verified domain, mail lands in
   spam or is rejected. (A verified single sender works to start; a verified
   domain with SPF/DKIM is better once there's a real domain.)
3. **Add `RESEND_API_KEY` + `DEMO_FROM_EMAIL` to the Render environment** (and to
   local `.env`, which is gitignored). Never commit the key.
4. Then greenlight the ~3-file build: `lib/send-email.js`, the fire-and-forget
   hook in `/api/interest`, and a small test (mock `sendEmail`, assert it's called
   on submit and NOT on decline, and that a send failure still returns 200).

---

*Status: PLAN ONLY — no provider wired, no production code changed. Written 2026-07-06.*
