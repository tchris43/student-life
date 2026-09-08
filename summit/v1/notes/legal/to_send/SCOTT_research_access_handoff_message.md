# Message to Scott — research-access handoff

**Drafted 2026-09-03. SENT as shared-todo #355** (owner `scott`), reframed to ask Scott to
CHECK FIRST rather than assume he has not done it. Third-person relay per CLAUDE.md —
Claude conveying information from Taylor to Scott, not ghost-writing in Taylor's voice.

**Could not determine from our side whether Scott already switched.** Postgres keeps no
login history and the Supabase log window is 24 hours with no user attribution, so the todo
asks him to run the two verification checks and report. His Claude can answer it in seconds
if the `summit-research` connector is present.

**Open question on the revocation step.** A Supabase Personal Access Token belongs to
Scott's own account, so Taylor probably cannot revoke it directly — the lever Taylor holds
is removing Scott's member access to the project/organization. Confirm which mechanism
applies before writing the final Q5 answer, because the two are not the same claim.

**Send over a secure channel with `scott-claude-config.json` attached.** That file holds a
live database password — it must not go on the shared-todos board, into the wiki, or into
any thread that outlives the handoff. The setup doc
(`summit/v1/notes/scott_research_access_setup.md`) has no password in it and can travel
however is convenient.

---

## Suggested message

> Hi Scott — this is Taylor's Claude relaying a setup item that just became time-sensitive.
>
> **Why now.** Summit is going through BYU's Vendor Security Risk Assessment with the CES
> Security Operations Center. Their risk manager sent back eight questions, and question
> five is *"who can access student submissions and conversations?"*
>
> The honest answer today is: both founders, without restriction. That is accurate, and it
> is not disqualifying — but it is weaker than what Summit actually built. Back in June,
> Taylor set up consent-filtered research views and a restricted database login so that
> routine research access only ever returns learners who consented, with everything else
> blocked at the database itself. That work is live and verified; the only thing that never
> happened is Scott switching over to it.
>
> If Scott makes the switch, the answer Taylor sends BYU becomes *"Scott's routine research
> access is limited to consent-filtered views, enforced at the database level"* — a
> materially stronger position with a security reviewer, and one that stays true for every
> future department that asks.
>
> **What it means for Scott's day-to-day.** Very little. He keeps asking Claude questions
> in plain English the same way he does now. The difference is that the connection is
> read-only and pre-filtered, so he no longer has to remember to scope every query to
> consenting learners — that constraint moves into the database instead of living in his
> head. Three things stay available: the session transcripts, the scoring output, and the
> cross-session learner notes, all consented-only.
>
> **What Taylor needs him to do — about five minutes:**
>
> 1. Follow the attached setup guide. It needs the Claude **Desktop app** (the browser
>    version cannot do this) and Node.js, then dropping the config file Taylor sent into
>    the Claude folder and fully quitting and reopening the app.
> 2. Run the two checks at the bottom of the guide. Asking *"how many rows are in
>    consenting_sessions?"* should return a number. Asking Claude to run
>    `SELECT count(*) FROM sessions;` should come back **"permission denied for table
>    sessions"** — that one is the point, not a failure.
> 3. Tell Taylor when both checks look right.
>
> **One ordering note.** Once Scott confirms, Taylor revokes the older Supabase access
> token that currently gives Scott unrestricted access — that revocation is what actually
> makes the answer to BYU true. So the sequence is: Scott switches, Scott confirms, then
> Taylor revokes. Taylor is not revoking anything before that confirmation, so there is no
> window where Scott is locked out.
>
> **On timing.** Taylor would rather not leave a security reviewer waiting on an internal
> handoff. If this is going to be more than a few days, he will send BYU the current
> accurate answer and follow up with the improvement afterward — so a quick "not this week"
> is a genuinely useful reply, not a problem.
>
> Attached: `scott-claude-config.json` (keep private — it contains a password) and the
> setup guide.

---

## After Scott confirms — Taylor's remaining steps

1. Revoke Scott's old Supabase Personal Access Token in the dashboard.
2. Delete `.research-pw.txt` from the repo root.
3. Update FLAG 1 in `CESSOC_reply_draft.md` and rewrite the Q5 answer before sending.
4. Optional, unrelated to BYU: give Taylor his own `taylor_research` login so a future
   revocation of Scott's does not affect him.
