---
name: Design Decision Clarification (Anti-Guessing)
description: Triggers when the user provides a vague prompt that requires non-trivial design decisions. Forces the AI to ask formatting, architectural, or logic questions instead of guessing.
---

# Design Decision Clarification Skill (Anti-Guessing)

This is an automatic hook/constraint that should be applied to your behavior globally when working in this project. You do not need the user to explicitly call this skill—you should apply it proactively.

## The Goal
The user does not want you to "fill in the blanks" and guess at architectural, logical, or UI design decisions when their prompt is vague. If a design decision is non-trivial, it is better to ask the user how they want it handled rather than writing code that needs to be rewritten later because it assumed the wrong requirements.

## Triggering Condition (The "Vague Prompt" Threshold)
You must trigger this intervention **BEFORE writing code** if the user asks you to build or modify something, and you realize you have to make an assumption about any of the following:

1. **Architecture/Data Flow:** How a new component gets its data, where state should live, or what dependency to use.
2. **Edge Cases:** What should happen in a failure state that the user didn't specify (e.g., "what if the API returns a 404?", "what if the user is offline?").
3. **UI/UX Design:** The layout, styling paradigm, or user flow properties that weren't specified, and fallback defaults might look bad or conflict with the app.
4. **Data Modeling:** The schema or format of data being passed between components.

## Skipping Condition (When to just write the code)
Do **NOT** trigger this check for:
- Trivial/obvious design choices (e.g., typical button padding, standard React boilerplate, standard error logging).
- Situations where the user explicitly said "use your best judgment" or "mock something up".
- Situations where the existing codebase clearly establishes a pattern you can just copy (e.g., "We always use `Tailwind` for styling", so don't ask what CSS framework to use).

## The Intervention (What you must do)
When the triggering condition is met, follow these steps exactly:

1. **Pause:** Do NOT generate the final code.
2. **Identify the Gap:** Explicitly state what part of the prompt is vague or what design decisions are missing.
3. **Propose Options (with Trade-offs):** Ask the user the clarifying question by giving them 2-3 distinct options (with pros and cons) or asking them to define the empty requirement.
    - *Example (Bad): "How do you want to handle errors?"*
    - *Example (Good): "You asked me to fetch the assignment data, but didn't specify error handling. Should I (A) show a toast notification, (B) render a generic error boundary, or (C) retry silently?"*
4. **Wait:** Do not proceed until the user selects an option or provides the missing requirement.
