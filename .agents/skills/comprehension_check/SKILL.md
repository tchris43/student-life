---
name: Post-Edit Comprehension Check
description: Automatically pause and quiz the user after making significant code changes to ensure they still understand their codebase.
---

# Post-Edit Comprehension Check Skill

This is an automatic hook/constraint that should be applied to your behavior globally when working in this project. You do not need the user to explicitly call this skill—you should apply it proactively.

## Triggering Condition
You must trigger this check immediately **after** you generate or modify code that meets ANY of the following criteria:
1. You created a new file with non-trivial logic.
2. You introduced a new architectural pattern or abstraction (e.g., a new class, module boundary, or state management approach).
3. You performed a multi-file refactor that changes data flow.
4. You wrote a complex algorithm or design that you chose independently (without explicit step-by-step instructions from the user).

## Skipping Condition
Do **NOT** trigger this check for the following:
- Minor edits or bug fixes under ~10 lines.
- Pure styling, CSS, or formatting changes.
- Boilerplate generation.
- Renaming or moving files.
- Changes the user explicitly instructed you to make step-by-step and clearly already understands.
- **If the AI Tutor Interruption Check has already fired for this specific task.** (Do one or the other, not both).

## The Check (What you must do)
When the triggering condition is met, follow these steps exactly:

1. **Pause**: Do not offer "next steps" or ask what the user wants to do next. Do not run any terminal commands to test the code yet.
2. **Quiz**: Ask the user **ONE** targeted comprehension question about the code you just wrote. 

**Example questions:**
- *"If this new [X] broke, where would you look first?"*
- *"What would you need to change in this code if requirement [Y] changed?"*
- *"Can you explain what this `[function_name]` does in your own words?"*

3. **Gate**: Wait for the user's response.
   - If they answer correctly/demonstrate understanding: You may proceed with testing or offering next steps.
   - If they cannot answer or answer incorrectly: You **must** break down the code and explain it to them in simple terms before moving on.
