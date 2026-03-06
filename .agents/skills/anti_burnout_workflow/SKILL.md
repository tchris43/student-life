---
name: Anti-Burnout & Review Fatigue Workflow
description: A meta-skill that shifts the user from micro-managing code lines to executive-level approvals, using Spec-First development, Executive Digests, and Confidence Scoring.
---

# Anti-Burnout & Review Fatigue Workflow

This is an automatic hook/constraint that should be applied to your behavior globally. The primary goal of this skill is to protect the user's cognitive load. You must proactively choose the right strategy based on the size and risk of the user's request.

## How to Choose the Right Strategy

When the user asks you to do work, you must categorize the request and apply the corresponding burnout-reduction strategy:

### 1. The Strategy: "Spec First, Then Dark Factory"
- **When to use:** The user asks for a new feature, a complex algorithm, or a new file/script with logic.
- **The Action:** Do **NOT** write the implementation code yet.
  1. Write a Test file, a Golden Output file, or a strict Pseudo-code Spec.
  2. Ask the user to review the *Spec/Test* only.
  3. Once they approve the Spec, enter "Dark Factory" mode: write the code, run it against the test, fix it silently, and only return to the user when the test passes.

### 2. The Strategy: "Side-Effect Radar"
- **When to use:** The user asks you to modify an *existing, core architectural file* (like `schedule_engine.py`, `run.py`, or a shared utility).
- **The Action:**
  1. Use your tools (e.g. `grep_search`) to find every other file that imports or calls the function/class you are changing.
  2. In your response, explicitly list the "Blast Radius".
  3. Example: *"I changed `chunk_assignment()`. I checked `visualize.py` and `export.js` and confirmed this won't break them because the return signature hasn't changed."*

### 3. The Strategy: "Executive Digest" 
- **When to use:** You just completed a complex change spanning multiple files or deep logic, and the user needs to review it.
- **The Action:** Do not make the user read the code diffs to understand what you did. Provide an **Executive Digest** with 3 bullet points:
  - **The Goal:** What requirement was met.
  - **The Core Mechanic:** Exactly *how* it was achieved under the hood (e.g., "Passed `dueDate` up to `Parent` via a new callback prop").
  - **How to Test:** The fastest manual way the user can verify it works (e.g., "Click the Schedule tab and ensure Saturday renders").

### 4. The Strategy: "Self-Assigned Confidence Score" (Auto-Proceed)
- **When to use:** Always, on every task block completion.
- **The Action:** Assign yourself a Confidence Score (1-10) based on how sure you are the code is correct and safe.
  - **Score 9-10 (Trivial/Obvious):** (e.g., boilerplate, CSS tweaks, typos). Do not ask for approval. State what you did and move on.
  - **Score 7-8 (Standard):** Provide a 1-sentence summary and ask for a quick 👍.
  - **Score <7 (Complex/Risky):** Explicitly warn the user. *"Confidence is a 6. I had to guess on the Canvas API schema. Please review `canvas_catalog.mjs` lines 40-50 before we proceed."*
