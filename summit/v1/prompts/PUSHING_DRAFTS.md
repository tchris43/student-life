# Pushing prompt drafts to Summit (for prompt iteration)

This is the workflow for testing a changed agent prompt on the running Summit
site **without** going through the admin panel and **without** publishing it to
everyone.

> **For Claude Code:** when the user asks to "push the <agent> draft to Summit",
> run `node summit/v1/scripts/push-draft.js <agent>` from the repo root. Do NOT
> edit `prompts/<agent>.md` (the live prompt) or call the publish endpoint —
> pushing a draft only affects opted-in browsers, publishing is reserved for Taylor.

## One-time setup

Create `summit/v1/.env.summit-draft` with the two values Taylor sends you. This
file is gitignored — never commit it.

```
SUMMIT_URL=https://your-summit-host
SUMMIT_ADMIN_PW=the-admin-password
```

## Each time you want to test a prompt

1. Write your draft into `summit/v1/prompts/<agent>.dev.md` (e.g. `agent4.dev.md`).
   The live prompt `<agent>.md` stays untouched.
2. Push it:
   ```
   node summit/v1/scripts/push-draft.js agent4
   ```
   (Or just tell Claude Code: "push the agent4 draft to Summit.")
3. Open Summit in your browser with the draft-test bookmark Taylor gave you
   clicked once. You'll get your draft; everyone else still gets the live prompt.
4. Iterate: edit the `.dev.md`, push again, refresh.

## Going live

When a draft is ready for all users, **message Taylor** — he reviews and
publishes. Publishing is the one step reserved for Taylor.

## Agents you can draft

`agent1`, `agent2`, `agent3`, `agent4`, plus the probe/demo variants
(`agent_prober`, `agent_decomposer`, `agent_scorer`, `agent1_returning`,
`agent1_why_summit`, etc.). The push script accepts any agent the server knows;
if you get a "must be agent1…" error, the name is off.
