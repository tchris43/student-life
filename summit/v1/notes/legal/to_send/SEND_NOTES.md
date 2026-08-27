# What to send, to whom, and what to say

**Written 2026-08-27.** Everything in this folder is ready to go out. Nothing here
is sent automatically — Taylor sends it.

---

## ⚠ Read before sending anything to Reynolds

`REYNOLDS_pilot_understanding.html` is generated from
`../reviewed/08_Reynolds_Pilot_Understanding_draft.md`. Open it in a browser and
print to PDF; that is the sending format.

**Two things to fix in the source first — both would confuse him:**

1. **The "Drafting note — keep it one page" blockquote is an internal note to
   ourselves.** It says to "ask counsel whether a signed letter of understanding is
   the right instrument." No counsel is coming, and a professor reading it will
   reasonably wonder who the lawyer is. Delete it from `08` and re-run
   `node scripts/legal-md-to-html.js`.
2. **The header still says "(DRAFT)"** and the page prints "Effective: Draft".
   Decide whether he is signing a draft or a final. If final, drop the word and give
   it a date.

Also cosmetic: the generated page carries a "Back to Summit" link, which is
harmless on screen and invisible in print.

---

## TO REYNOLDS

**Send:** the printed PDF of `REYNOLDS_pilot_understanding.html`.

**Do NOT send:** the privacy policy or terms as attachments — they are live at
`summitproficiency.com/legal/privacy.html` and `/legal/terms.html`, and a link is
better than a file because it stays current.

### Suggested message

> Hi Michael,
>
> Thanks for talking to the faculty about Summit — and sorry again about the demo
> signup going unanswered for so long.
>
> Attached is a one-page written understanding of what the fall pilot is. It is not
> a contract and it is not a university procurement document. It exists so the scope
> lives on paper instead of in our memories, and so you can hand it to a colleague
> or a chair who asks what you are doing.
>
> The parts worth your attention:
>
> - **Students use it voluntarily and nothing Summit measures is graded.** You can
>   offer credit for *completing* a scan, as long as you also offer an alternative
>   assignment worth the same credit for students who would rather not use it. The
>   simplest alternative is whatever you would have assigned anyway.
> - **Students choose what you see.** Everyone who participates shows up on your
>   completion list; beyond that, each student decides whether to share their gaps
>   anonymously into the class picture, or by name. You do not set that for them.
> - **A student can choose to stay anonymous**, and an anonymous completion cannot
>   be credited, because there is no way to tell whose it is. Worth saying up front
>   when you announce it.
> - **Summit sells a paid version to students.** The scan in this pilot is free and
>   stays free, and nothing anyone pays for is ever required, assigned, or graded.
>   That is section 2.4 and it is there so you can say it out loud to anyone.
>
> It covers CS111, CS393, and CS452 — run it in whichever of those you want.
>
> One thing I would still like your read on: when a student skips a concept because
> they already demonstrated the harder one above it, should that count as covered in
> your coverage line?
>
> Taylor

**Why it is framed that way:** the four bullets are the terms that actually constrain
*him*, surfaced so he does not have to find them. The apology is first because a
five-week silence is the thing he actually experienced. The question at the end is
real and has been waiting since the first walk.

---

## TO SCOTT

**Channel:** a `shared_todos` row, third-person relay per the messaging rule — Claude
writes as a conduit, "Taylor" and "Scott", not "I" and "you".

**Send:** nothing as a file. Point him at the repo paths; he has access.

### Suggested todo

> **Title:** Legal package is finished and live — what changed, and the two things
> still on Scott
>
> The pilot's legal work is done and deployed. Taylor wanted the whole picture in one
> place rather than across five conversations.
>
> **What shipped.** The live privacy policy and terms at summitproficiency.com were
> still dated 2026-05-21 and never mentioned a professor. Both are now replaced,
> generated from reconciled canonical sources so they cannot drift again
> (`summit/v1/notes/legal/reviewed/CANONICAL_*.md`, rendered by
> `scripts/legal-md-to-html.js`).
>
> **Scott's drafts were the base for both**, and they were substantially more
> complete than what existed on Taylor's side — subprocessors, retention, EU/UK and
> California rights, COPPA, cookies, international transfers all came from his
> versions. What changed: his sections describing enrollment, rosters, and
> instructor-set visibility described a product Summit does not implement. Those were
> rewritten around what the code actually does. Three facts he did not have are now
> stated — the professor sees the name a student gives, revocation takes effect on
> next load rather than instantly, and a student who began while a scan shared
> nothing stays permanently invisible.
>
> **Decisions Taylor made** that Scott should know rather than rediscover: no
> attorney is being engaged for the pilot, the defense is scope rather than paperwork
> (voluntary, results ungraded, no roster, student-controlled sharing); the OIT
> inquiry is not being sent; arbitration and the class-action waiver stay, with a
> 30-day opt-out; retention is 30 days; there is no third-party analytics.
>
> **Two things sit with Scott:**
>
> 1. **The BYU → LLC software assignment is still unsigned.** It is circulating for
>    BYU approvals pending the invention disclosure. Until it is signed the LLC does
>    not cleanly own Summit, and the founders' own IP assignment does not fix that —
>    it is the other half of the chain. Taylor would also like the two primaries that
>    only exist on Scott's machine: the assignment `.docx` Dave Brown sent 2026-08-17
>    and the filled disclosure PDF for #2026-144.
> 2. **`support@summitproficiency.com` now forwards to both founders** and is the
>    contact address printed in the terms, the privacy policy, and the Reynolds
>    agreement. Worth Scott knowing that mail sent there reaches him too.
>
> **The founder agreement is deliberately NOT in this list.** Taylor wants to work
> through it in person rather than over a todo, and it is on the agenda for when they
> next meet.

**Why it is framed that way:** Scott's contribution is named first and specifically,
because his drafts genuinely carried the package and the changes could otherwise read
as corrections. The two asks are last and both are things only he can do.

---

## Verification, so nobody has to take this on faith

- Live pages regenerate from source: `node summit/v1/scripts/legal-md-to-html.js`
- The generator refuses to publish a page still holding an unfilled `[PLACEHOLDER]`
- Pushed in `3aecb2b` and `cef81db`; deploy gate green at 2345 tests
- Check the deploy landed: `summitproficiency.com/legal/privacy.html` should read
  **Effective: 2026-08-28** and mention a professor. If it still says 2026-05-21,
  Render has not finished.
