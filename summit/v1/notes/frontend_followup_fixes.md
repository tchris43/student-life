# Frontend Follow-up Fixes (Day 5)

Bugs + UX gaps surfaced during Day 5 verify-AI-code project smoke testing (2026-05-27). All three have workarounds; not pilot-blocking. Fix in next frontend session.

---

## 1. Dashboard new-project modal — file input doesn't accumulate

**Bug:** `<input type="file" multiple>` only holds the most recent selection. If the user clicks "Choose files," picks one, then re-clicks to add another, the new selection REPLACES the previous instead of accumulating across rounds.

**Where:** `summit/v1/public/onboarding/dashboard.html` — `#project-files` input + the submit handler at the bottom of the file that reads `files = Array.from(document.getElementById('project-files').files)`.

**Workaround:** multi-select all files in ONE file-picker open (Ctrl + click on Windows, Cmd + click on Mac, or drag-and-drop multiple files at once).

**Fix sketch:**
```js
// Track accumulated files outside the input element
let accumulatedFiles = [];

document.getElementById('project-files').addEventListener('change', (e) => {
  for (const f of e.target.files) {
    accumulatedFiles.push(f);
  }
  // Optional: show running list of selected files in modal so user sees state
});

// Reset when modal opens so prior selections don't leak between projects
document.getElementById('open-new-project').addEventListener('click', () => {
  accumulatedFiles = [];
  // ... existing reset (modalForm.reset, progressEl hide, etc.)
});

// In submit handler, use accumulatedFiles instead of reading input.files
const files = accumulatedFiles;
```

**Optional UX add:** render the running list of selected filenames below the input so user can see what's accumulated and remove items individually.

---

## 2. Chat page — no "Dashboard" link in header

**Bug:** When learner is in a session (`/?projectId=X` or `/?sessionId=Y`), there's no affordance to navigate back to the dashboard. The project indicator link goes to project detail, but nothing goes to dashboard.

**Where:** `summit/v1/public/index.html` — `.header-actions` section around line 110.

**Fix sketch:** Add a Dashboard link to `.header-actions`, using the same `.header-link` class already used for "About":
```html
<a href="/onboarding/dashboard.html" class="header-link">Dashboard</a>
```
Place between "+ New Session" / History buttons and the About link. The existing header CSS handles spacing.

---

## 3. Project detail page — no "+ Upload another source" affordance

**Bug:** Once a project is created, there's no UI to add more source files. `project.html` shows existing source files with delete buttons but no upload entry point. Users who want to add source iteratively can't.

**Where:** `summit/v1/public/onboarding/project.html` — the source files section, where `renderSourceList()` outputs the list.

**Workaround:** delete the project and recreate, OR upload via API directly (only useful for power users).

**Fix sketch:** Either (a) inline button + hidden file input at the top of the source list, or (b) a small modal that mirrors the dashboard's file-upload pattern.

Inline approach:
```html
<input type="file" id="add-source" multiple accept=".pdf,.docx,.pptx,.txt,.md" hidden>
<button class="secondary" id="add-source-btn">+ Upload another source</button>
```
```js
document.getElementById('add-source-btn').addEventListener('click', () =>
  document.getElementById('add-source').click());

document.getElementById('add-source').addEventListener('change', async (e) => {
  for (const f of e.target.files) {
    const fd = new FormData();
    fd.append('file', f);
    await authedFetch('/api/projects/' + projectId + '/source', {
      method: 'POST', body: fd,
    });
  }
  await loadProject();  // re-render with new file list
});
```

---

---

## 4. Standalone session WITHIN a project (shares memory, not curriculum)

**Feature request** (not a bug):

A learner inside a project may want to run a one-off session that doesn't follow the project's curriculum but DOES share memories. Example: "I'm working through this AI-verification curriculum, but today I want to drill on a specific Summit bug I'm chasing — use what you know about me from previous sessions, but don't pull from the curriculum/decomposed_source for today."

**Current state:** sessions either belong to a project (project_id set → A2 reads master + memories + gaps, refines from curriculum) OR are fully standalone (project_id null → no memory share, no curriculum). No middle ground.

**Proposed shape:**

- Add `bypass_curriculum` boolean column to sessions table (default false), OR
- Add a query param `?standalone=1` to `/?projectId=X` that the server reads and sets a flag on the session

When set:
- `buildA2ProjectContextBlock()` should pass memories but NOT the master_gameplan/curriculum/decomposed_source_material — A2 builds a fresh topic-driven gameplan
- Memory writes still go to `learner_memories.project_id = X` (memories accumulate)
- A1 still uses agent1_returning.md (learner is known)

**Project detail page UX:** add a third button under the project hero, alongside "Resume in-progress session" and "Start a fresh session":
- "Start a standalone session in this project" → navigates with `?projectId=X&standalone=1`

Priority: P2. Useful but not pilot-blocking. Origin: Taylor 2026-05-27 — wanted to run a session outside curriculum while still building learner-context memory.

---

## 5. Resume after close: session card on project page → blank chat

**Bug:** clicking a session row on project detail (e.g. "Session 1" after it closed) navigated to `/?sessionId=X` but the chat page didn't read the URL param. Page opened blank with a fresh sessionId from sessionStorage or a new UUID.

**Fix (already shipped 2026-05-27):** index.html now reads `?sessionId=` from URL on boot and calls `loadSession(id)` after window.load so the chat populates with that session's history.

---

## Priority

All three are P2 — not pilot-blocking, but degrade UX during real use.

| # | Cost to fix | UX impact if unfixed |
|---|------------|----------------------|
| 2 | ~5 min | User can't get back to dashboard from chat (must use URL bar) |
| 1 | ~15 min | Every project with multiple sources has annoying upload flow |
| 3 | ~20 min | Can't iterate on a project's source material |

Suggested order: #2 → #1 → #3 (cheapest to most expensive, ascending impact).
