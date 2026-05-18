# Scott — Supabase MCP setup for Summit session analysis

**Purpose:** lets Scott ask Claude Desktop questions about Summit's session data in plain English — Claude queries the Supabase database via MCP and answers.

**Privacy scope (decided 2026-05-16):** Scott has full read access to all session data. Current tester pool is friends/family who consented to "Summit team can review." When the pool expands beyond friends/family, revisit (queued in `project_summit_pilot_risks.md` — "stop storing names" item).

---

## Part 1 — For Taylor (do these first, 5-10 min)

### Step 1: Generate a read-only Personal Access Token (PAT)

1. Go to **https://supabase.com/dashboard/account/tokens**
2. Click **"Generate new token"**
3. Name it: `Scott Summit MCP` (or similar — something memorable so you can revoke it later if needed)
4. Click Generate
5. **Copy the token immediately** — Supabase shows it once and never again. Paste it somewhere temporary (NOT into git, NOT into a public chat).

### Step 2: Send the setup info to Scott

Send Scott:
- A link to this doc (or paste Part 2 into a message)
- The PAT you just generated (treat like a password — DM or encrypted channel, not email if avoidable)
- The Supabase project ref: `fqrbvnmkwabruuxeeyge`

### Step 3: Verify Scott has Node.js (or tell him to install it)

The MCP server runs via `npx` which needs Node.js. Quick check Scott can run in terminal:

```
node --version
```

If he gets "command not found," he needs to install Node.js from https://nodejs.org (LTS is fine).

---

## Part 2 — For Scott (your setup, 10-15 min)

### What you need first

- **Claude Desktop installed.** Download from https://claude.ai/download if you don't have it.
- **Node.js installed.** Check with `node --version` in terminal. If not installed, get it from https://nodejs.org (LTS version).
- **The Personal Access Token Taylor sent you.** Treat like a password — don't paste in public chats or commit to git.

### Step 1: Find your Claude Desktop config file

The file is at:
- **Mac:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json` (full path: `C:\Users\<your-username>\AppData\Roaming\Claude\claude_desktop_config.json`)

If the file doesn't exist yet, create it. If it exists with other MCP servers configured, you'll merge (see Step 2 note).

### Step 2: Add this to the config

```json
{
  "mcpServers": {
    "supabase-summit": {
      "command": "npx",
      "args": [
        "-y",
        "@supabase/mcp-server-supabase@latest",
        "--read-only",
        "--project-ref=fqrbvnmkwabruuxeeyge",
        "--features=database,docs"
      ],
      "env": {
        "SUPABASE_ACCESS_TOKEN": "PASTE_YOUR_PAT_HERE"
      }
    }
  }
}
```

Replace `PASTE_YOUR_PAT_HERE` with the token Taylor sent you.

**If you already have other MCP servers:** merge `"supabase-summit": { ... }` into your existing `mcpServers` object — don't replace the whole file.

### Step 3: Save the file and restart Claude Desktop

Fully quit Claude Desktop (not just close the window — actually quit, like ⌘+Q on Mac or right-click tray → Exit on Windows), then reopen.

### Step 4: Verify it works

Open a new chat in Claude Desktop and ask:

> "Using the Summit Supabase MCP, what tables are in the database?"

Claude should respond with a list including `sessions`, `messages`, and probably some others. If Claude responds without referencing tables (or says it can't find the MCP), the config isn't loading — check:
- File is saved at the right location
- JSON is valid (no missing commas, brackets balanced)
- Claude Desktop was fully quit and restarted
- The PAT is correct (no extra whitespace, no quotes around it in the JSON value)

---

## Part 3 — Useful queries Scott can try

Once set up, here are example questions that play to MCP's strengths:

### Quick orientation queries
- *"What tables are in the Summit database and what do they each store?"*
- *"Show me the schema of the sessions table."*
- *"How many sessions are in the database total? How many are from the last 7 days?"*

### Reviewing specific sessions
- *"Pull the full transcript for session 65218e3d (my Chrome extension session). Format it as turn-by-turn for easy reading."*
- *"Show me the gameplan for session 65218e3d and walk me through the principle hierarchy."*
- *"What were the longest sessions in the last 2 weeks? Show me topic and turn count."*

### Pedagogy red-teaming
- *"Find sessions where Agent 3 used the same analogy more than 3 times in a row."*
- *"Look at the last 10 sessions. Which ones ended before turn 8? Pull a one-line summary of why each ended early."*
- *"Show me sessions where the user asked 'just tell me' or 'give me the answer' and tell me how Agent 3 responded each time."*
- *"Find any session where Rule 1 might have fired too aggressively — look for moments where the user asked a reasonable scaffolding question and got refused."*

### Pattern analysis
- *"What are the most common topics users have picked across all sessions?"*
- *"Of the sessions with verified domains in the gameplan, what domains are most frequent?"*
- *"Show me sessions where the synthesis took longer than 30 seconds — anything common about them?"*

### Note on style
You don't need to write SQL — just ask in plain English. Claude will write the SQL for you, run it via MCP, and respond. If a query returns too much, ask for it narrower or summarized.

---

## Troubleshooting

**Claude doesn't seem to see the MCP after restart:**
- Quit Claude Desktop completely (not just close window) and reopen
- Check the config file path is right for your OS
- Validate the JSON at https://jsonlint.com — common error is a trailing comma

**"Authentication failed" or similar:**
- The PAT might have a leading/trailing space — re-paste it cleanly
- The token might have been regenerated by Taylor — ask for a fresh one

**Claude responds with SQL errors:**
- The MCP is loading but a specific query failed. Show the error to Taylor — might be a table that doesn't exist, or RLS getting in the way.

**Slow responses on big queries:**
- Sessions table has full transcripts as jsonb. Asking for "all sessions" pulls a lot. Narrow with date filters or specific session IDs.

---

## When to ping Taylor

- You can't get past the verify step (Step 4)
- Claude responds with weird permission errors
- You see PII you didn't expect to see (we should know if data exposure isn't what we expected)
- You want a saved query or recurring pattern automated — that's an MCP enhancement Taylor can build

---

## What this MCP can't do (by design)

- **Cannot write.** `--read-only` means SELECT/QUERY only. Scott can't accidentally delete a session.
- **Cannot access other Taylor projects.** `--project-ref` constrains to Summit's Supabase project only.
- **Cannot trigger app behaviors.** Reading sessions only — won't restart, deploy, or change anything in the running Summit app.
