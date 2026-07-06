# Summit dev-prompt draft kit (for Scott)

Author a prompt draft in Claude Code and push it to the running Summit site,
visible **only in your own browser**. You **cannot** publish to live and cannot
touch anything else in Summit — that's by design. When a draft is ready to go
live for everyone, ping Taylor.

This folder is **standalone** — it is not a clone of the Summit repo. Keep it
anywhere; open it in Claude Code / VS Code.

## One-time setup

1. Make sure you have Node 18+ (`node --version`).
2. Copy `.env.summit-draft.example` → `.env.summit-draft` and paste the two
   values Taylor sends you privately (the Summit URL + your **draft** password).
3. Add the "show drafts" bookmarklet to your browser (name it e.g. *Summit drafts*):

   ```
   javascript:document.cookie="summit_draft_optin=1;path=/";location.reload()
   ```

   Click it once on the Summit site to opt your browser into seeing drafts.
   (Click it again anytime with a fresh page to re-set; to stop seeing drafts,
   clear the `summit_draft_optin` cookie.)

## The loop

```
node push-draft.js <agent> --pull     # get the current live prompt into drafts/<agent>.md
# ...edit drafts/<agent>.md (or ask Claude Code to)...
node push-draft.js <agent>            # push it as a draft
# reload Summit in your opted-in browser to test
```

Or just tell Claude Code: **"pull the agent_fluency_drill prompt"**, edit it, then
**"push the draft for agent_fluency_drill."**

## Agents you can draft

`agent1` `agent2` `agent3` `agent4` `agent5`
`agent_fluency_drill` `agent_master_architect` `agent_master_intake`

## Coordination

There is **one draft slot per agent, shared with Taylor.** If you both edit the
same agent at once you'll overwrite each other — say which agent you're taking first.

## Going live

This kit can't publish. When a prompt is ready for all learners, message Taylor
and he'll publish it.
