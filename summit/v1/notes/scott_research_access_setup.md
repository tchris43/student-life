# Setting up your Summit research connection in Claude

This gives you a **private, read-only connection** so you can ask Claude
questions about Summit's research data — directly in a chat, the same way
you've been using Claude. It only ever shows data from learners who consented
to research; everything else is blocked automatically, so you don't have to
think about it.

Setup is a one-time thing and takes about 5 minutes.

---

## What Taylor will send you separately
- A file called **`scott-claude-config.json`**.

⚠️ **Keep that file private** — it contains a password that connects to the
research database. Don't forward it or post it anywhere.

---

## Before you start — two quick things to have installed

**1. The Claude Desktop app** (not the website in a browser — the website
can't do this).
- Download: https://claude.ai/download → install → sign in with your account.

**2. Node.js** (a small free program the connection runs on top of).
- Download the "LTS" version: https://nodejs.org → install with all the
  default options. You won't ever open it directly; it just needs to be there.

*(If you've used a Claude database/MCP connection before, you likely already
have Node.js and can skip step 2.)*

---

## Setup steps

**Step 1 — Open your Claude config folder.**
- **Windows:** Open File Explorer, click the address bar at the top, type this
  and press Enter:
  ```
  %APPDATA%\Claude
  ```
- **Mac:** Open Finder, then from the top menu choose **Go → Go to Folder**,
  paste this and press Enter:
  ```
  ~/Library/Application Support/Claude
  ```

**Step 2 — Put the file in that folder.**
- Move (or save) the `scott-claude-config.json` file Taylor sent you into the
  folder you just opened.
- **Rename it to exactly:** `claude_desktop_config.json`
  (If a file with that name is already there, replace it.)

**Step 3 — Fully restart Claude Desktop.**
- This matters: closing the window isn't enough.
- **Windows:** find the Claude icon near the clock (bottom-right, you may need
  to click the little `^` arrow), right-click it → **Quit**. Then reopen Claude.
- **Mac:** press **⌘Q** to quit completely, then reopen Claude.

**Step 4 — Wait about 15 seconds** after it opens the first time (it sets the
connection up in the background). You should see **summit-research** listed in
the tools/connectors icon near the message box.

---

## Check that it's working

In a new chat, ask Claude these two things:

1. **"How many rows are in consenting_sessions?"**
   → Claude should reply with a number. ✅ The connection works.

2. **"Now run: SELECT count(\*) FROM sessions;"**
   → Claude should say something like **"permission denied for table sessions."**
   ✅ This is **good** — it confirms you can only see the consented research
   data and nothing else.

If you get a number on the first and a "permission denied" on the second,
you're all set.

---

## What you can ask

You have read-only access to three things:
- **`consenting_sessions`** — the learning-session transcripts (consented only)
- **`consenting_scores`** — the scoring output
- **`consenting_memories`** — the saved cross-session learner notes

Just ask Claude in plain English ("how many sessions covered supply and
demand?", "show me the scores from last week", etc.) — it writes and runs the
queries for you. You can't change or delete anything; it's read-only by design.

---

## If something doesn't work

- **You don't see "summit-research" / it shows a red error:** Node.js may be
  missing, or Claude wasn't fully restarted. Quit Claude completely (see Step 3),
  reopen, and wait 20 seconds. If it's still red, send Taylor the exact error
  text you see.
- **"permission denied for table sessions":** that's not an error — it's the
  system working correctly.
- **Anything else:** copy the message you see and send it to Taylor.
