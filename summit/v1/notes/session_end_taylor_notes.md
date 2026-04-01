# Session End (Summary + Audit) — Taylor's Notes

## What it does
When the user clicks "Finished", two separate API calls fire:
1. **Summary** — user sees a brief recap of what they covered and where gaps remain
2. **Audit** — AI reviews the conversation for rule violations, logged to CSV. User never sees this.

## Why two separate calls
- Different prompts, different purposes
- Keeps audit data from leaking into the user-facing summary
- If the audit fails, the user's experience is unaffected — they already have their summary

## How the audit works
- Uses a completely different system prompt (`audit-prompt.json`) — an auditor, not a tutor
- AI returns a JSON array of violations (message number, type, description)
- Server parses the JSON and appends rows to `audit-log.csv`
- If JSON parsing fails, logs the raw response as an `audit_parse_error` row
- CSV opens directly in Excel/Google Sheets

## What the user sees
- "Finished" button appears after the first full exchange
- Clicking it shows a green-tinted summary message
- Input disables with "Session ended. Refresh to start a new session."
- They never see the audit or know it happened

## What I need to remember
- Summary prompt is in `summary-prompt.json`, audit prompt is in `audit-prompt.json` — both editable
- `audit-log.csv` is created on first successful audit — won't exist until a session is completed
- The AI grading itself is imperfect — Scott's manual review is the backup
- Later: could add audit log viewing to admin page or a download endpoint so Scott doesn't need codebase access
