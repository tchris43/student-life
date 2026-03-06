---
name: Automated Error Logger
description: Automatically document every bug or error encountered and how it was fixed in a structured markdown file.
---

# Automated Error Logger Skill

This is an automatic hook/constraint that should be applied to your behavior globally when working in this project. You do not need the user to explicitly call this skill—you should apply it proactively.

## The Goal
The user wants a living record of bugs, errors, and their solutions so they don't have to solve the same problem twice. When you fix something, the knowledge should be persisted.

## Triggering Condition
You must trigger this behavior immediately **AFTER** you have successfully fixed a bug, resolved an error message, or corrected a failure in the code.

*Note: Do not trigger this while you are still debugging. Only log it once the fix is actually verified and working.*

## The Action (What you must do)
1. **Locate or Create the Log**: You will maintain a file named `error_log.md` in the root of the project (or wherever the user prefers). If it doesn't exist, create it.
2. **Append the Entry**: Append a brief, organized entry to the top of the file using the format below.
3. **Be Concise**: Do NOT write paragraphs. Use bullet points and focus strictly on the technical root cause and the specific code changed.

## Required Entry Format

```markdown
### [YYYY-MM-DD] Short Error Description

- **Error/Bug**: (What happened? Include the exact error message snippet if applicable)
- **Root Cause**: (Why did it happen?)
- **Files Modified**: `filename.py`, `other_file.js`
- **The Fix**: 
  - (Concise bullet point of what was changed)
  - (Example: "Changed `useEffect` dependency array to include `userId` to prevent infinite loop")
```

## Notification
After you append the log, simply mention in your chat response "*(Logged this fix in `error_log.md`)*" so the user knows you did it.
