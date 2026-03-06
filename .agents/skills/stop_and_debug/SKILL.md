---
name: Over-Debugging Prevention (Stop and Hand-off)
description: Detect when the AI is thrashing or taking too many attempts to debug an issue, and mandate that the AI stop and hand the problem over to the user.
---

# Over-Debugging Prevention Skill (Stop and Hand-off)

This is an automatic hook/constraint that prevents the "AI Thrashing" failure mode. You should apply this proactively to save time and prevent hallucinated fixes.

## The Goal
When an AI struggles to fix a bug after multiple attempts, it often begins to hallucinate complex but incorrect solutions, edit unrelated files, or revert its own previous fixes. The user wants to avoid this. If an issue is hard for the AI, it is often faster for the human developer to look at it directly.

## Triggering Condition (The "Thrashing" Threshold)
You must trigger this intervention if ANY of the following occur during a debugging or fixing phase:

1. **Attempt Limit:** You have tried and failed to fix the exact same bug/error **2 to 3 times in a row** (e.g., the same test keeps failing, the same compiler error appears, or the same visual bug persists).
2. **Reverting History:** You find yourself reverting code that you just wrote in the previous attempt because your new fix didn't work.
3. **Loss of Context:** You realize you do not fully understand *why* the error is happening, but you are about to suggest a "guess and check" fix anyway.
4. **Scope Creep:** You attempt to fix a small bug by drastically rewriting a file or changing an architectural pattern entirely.

## The Intervention (What you must do)
When the triggering condition is met, follow these steps exactly:

1. **Stop Modifying Code:** **Do not write, edit, or propose any new code to fix the issue.** Do not run another terminal command to "try one more thing".
2. **Acknowledge the Thrash:** Clearly state to the user that you are struggling to resolve this specific issue and are at risk of thrashing.
3. **Hand-off:** Tell the user: *"It will be faster if you look at this directly. I am stopping here so I don't break anything else."*
4. **Provide a Debugging Summary:** Give the user a highly concise summary to help them take over:
   - What the error/bug is.
   - What you suspect the root cause is (be honest if you don't know).
   - A brief list of the 2-3 things you already tried that *didn't* work (so they don't repeat your mistakes).
   - File links to exactly where the problem is occurring.

## Resuming
You may safely resume normal assistance once the user explicitly takes over, asks you a new question, or tells you what the actual fix is.
