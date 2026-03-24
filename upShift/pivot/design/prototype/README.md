# Momentum Prototype — How It Works

## Overview

This is a single-file HTML prototype (`index.html`) for testing the upShift momentum workflow. It runs entirely in the browser with no server, no dependencies, and no build step. All data persists in `localStorage`.

The purpose is to manually test the core momentum loop — **check off a task → schedule the next block → keep moving** — before investing in a full system.

## Opening the Prototype

Double-click `index.html` or open it in any browser. That's it.

## Core Workflow

### 1. Start with a Block Schedule

When you first open the prototype (or after a reset), it loads a set of hardcoded initial tasks distributed across the days of the current week. These represent your **momentum blocks** — short tasks across different life/academic areas designed to keep all plates spinning.

The initial tasks are defined in the `INITIAL_TASKS` array at the top of the `<script>` block (~line 518). To customize them:

```js
const INITIAL_TASKS = [
    { title: "260 DB ramp-up",        day: "Mon" },
    { title: "240 Phase 5 ramp-up",   day: "Mon" },
    { title: "301R 3a ramp-up",       day: "Mon" },
    { title: "REL reading",           day: "Tue" },
    { title: "291",                   day: "Fri" },
    { title: "202",                   day: "Sat" },
];
```

Each task needs a `title` and a `day` (Sun/Mon/Tue/Wed/Thu/Fri/Sat). An optional `duration` field can be added (e.g., `duration: "1hr"`).

**Important:** These initial tasks only load on first use or after pressing "Reset all data." Once loaded, all state lives in localStorage and edits to `INITIAL_TASKS` have no effect until a reset.

### 2. Check Off a Task

Click the checkbox next to any task. This opens the **"Schedule next block"** modal with three options:

- **Schedule** — Enter a title for the next block (e.g., "260 — finish DB exercises"), pick which day to schedule it on (today or any remaining day this week), and optionally set a duration. The completed task is removed, the new block appears on the chosen day.

- **Just done** — The task is removed and logged as completed, with no follow-up block scheduled. Use this when a task is truly finished and doesn't need continuation.

- **Cancel** — Nothing happens, the task stays where it is.

This is the core momentum mechanic: completing work immediately prompts you to decide **what's next** and **when**, keeping forward motion.

### 3. Add Tasks Manually

Each day column has a "+ add task" button at the bottom. Click it to add a new task to any day. This is useful for:
- Adding tasks that come up during the week
- Scheduling non-academic blocks (exercise, scripture study, family time)
- Moving work forward that you didn't anticipate

### 4. Drag and Drop

Tasks can be dragged between days or reordered within a day. Grab a task and drop it on another day column or on top of another task (inserts before it). This lets you reorganize your week as priorities shift.

### 5. Completed Log

Every checked-off task appears as a chip at the bottom of the page with a timestamp. This gives you a visual record of momentum built throughout the week.

### 6. Stats

The top of the page shows two numbers:
- **Completed** — total tasks checked off
- **Remaining** — tasks still on the board

### 7. Reset

The "Reset all data" button at the bottom clears localStorage and reloads from `INITIAL_TASKS`. Use this to start a fresh week or after editing the initial tasks array.

## Data Persistence

All state is stored in `localStorage` under the key `momentum_state`. The data structure:

```json
{
    "tasks": {
        "2026-03-23": [
            {
                "id": "uuid",
                "title": "260 DB ramp-up",
                "duration": "",
                "done": false
            }
        ],
        "2026-03-24": [ ... ],
        ...
    },
    "completed": [
        {
            "title": "260 DB ramp-up",
            "completedAt": "3/23 13:45"
        }
    ],
    "weekStart": "2026-03-23"
}
```

This means:
- Refreshing the page preserves everything
- Closing and reopening the browser preserves everything
- Clearing browser data (or a different browser) starts fresh
- Each week gets its own set of date keys (Mon-Sun of that week)

## Keyboard Shortcuts

- **Enter** — Confirms the active modal (schedule or add)
- **Escape** — Closes the active modal
- Clicking the dark overlay behind a modal also closes it

## What This Prototype Does NOT Do

- No automatic task generation from Canvas/LearningSuite data
- No momentum assessment algorithm (you decide what needs attention)
- No priority ordering (you manually arrange via drag-and-drop)
- No artificial due-date advancement
- No cross-week persistence (each week is independent based on the current date)
- No mobile optimization (works but not designed for small screens)

These are all features for the full system. The prototype tests only the core interaction loop: **see tasks → do work → check off → schedule next → repeat**.

## Design Decisions

**Why hardcoded initial tasks?** Speed. The goal is to test the momentum *workflow*, not the task *generation*. Editing a JS array takes 10 seconds. If the workflow validates, we build the pipeline to generate these automatically.

**Why no time estimates required?** The original upShift design required AI-generated time estimates, which were unreliable and created false precision. The momentum approach treats duration as optional context, not a scheduling constraint. You work until you're done, then decide what's next.

**Why weekly scope?** Matches natural student planning rhythms. A week is long enough to distribute momentum blocks but short enough to feel manageable.

**Why localStorage over a server?** Zero setup, zero friction. This is a 2-3 day test. If the idea validates, data moves to a proper backend.
