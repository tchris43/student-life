# AI System Upgrades

Practical upgrades to move from Stage 2 → Stage 3 based on where your system is right now.

---

## Where You Are Now (Stage 2)

Your `run.py` experiment runner is solid — it snapshots prompts, calls Gemini, saves results with diffs, and organizes trials. You're manually reviewing every output to judge quality. **You are the bottleneck.**

---

## 🚀 Ship V1 Fast: What to Lock Down vs. What Can Change Later

Your goal is to publish v1 as soon as possible. That means you need to know **when to start building the extension** — specifically, what's hard to change once the extension exists, and what you can safely keep iterating on.

### Decisions — Locked In

| Decision | Your Call | Notes |
|----------|-----------|-------|
| **Data schema** | **Simplified — calendar + syllabus focused.** You mainly use calendar and syllabus data, so you likely don't need the full `course_content.json` fragment schema with modules, pages, schedule items, etc. Lock in a simpler schema that covers: syllabus text, calendar/schedule events, and assignment metadata. You can always add fragment types later without breaking existing ones. | If you're not using module pages or content tab resources for v1, don't design around them yet. |
| **Scraper → extension boundary** | **Extension scrapes directly** via content script, using the user's active browser cookies. | No Python backend needed for v1 scraping. The extension runs on Canvas/LS pages and pulls data from the DOM or API using the user's session. |
| **Auth flow** | **Extension-injected session** — the extension piggybacks on the user's existing authenticated browser session. | No login flow to build. The user is already logged into Canvas/LS. The content script just reads the page. If the user isn't logged in, the extension shows a "please log in" message. |
| **Storage** | **Local storage for v1**, backend later. | Use `chrome.storage.local` for now. When you add a backend, the extension sends data to it instead. To make this migration easier: keep a thin `storage.js` abstraction so you swap the backend in one place later. Request `storage` permission now in `manifest.json` — this won't change when you add a backend (you'd add `https://yourapi.com/*` to host permissions, which is additive). |

### Safe to keep iterating on AFTER the extension ships

| Thing | Why it's safe |
|-------|---------------|
| **Prompt templates** (`prompt.md`) | These live in config or local storage — no extension update needed to tweak prompts. |
| **Scraper parsing logic** (CSS selectors, `clean_html`, JS variable extraction) | As long as the output shape stays the same, changes to how you parse the DOM are just extension updates. |
| **Estimation model/temperature** | Config values, invisible to the user. |
| **UI polish** | Extension popup/sidebar styling can ship ugly and improve later. |
| **Which courses are supported** | Just add more scraper targets — no schema change needed. |
| **Migrating from local storage → backend** | Additive permission change, not a breaking one, if you use a `storage.js` abstraction. |

### The trigger to start building the extension

You're ready when you can say yes to all of these:

1. ✅ Your content script can pull **calendar + syllabus data** from at least 2-3 courses on Canvas and/or LS
2. ✅ The scraped data shape is stable enough that `run.py` can consume it end-to-end
3. ✅ You've tested that the extension-injected session works (content script can read the page while the user is logged in)
4. ✅ Basic structural checks pass (no empty fragments, assignments have dates)

You do NOT need to wait for perfect scraping, perfect prompts, or full course coverage. Those iterate after v1.

---

## Upgrade 1: Add Example Outputs (Golden Files) 🚩 `[DO NOW FOR MVP]`

**Why**: Right now you look at a result and mentally decide "is this good?" That doesn't scale across 5+ trials and multiple assignments. Golden files turn your judgment into something automated.

**How**:
1. Create a `golden/` folder inside each assignment experiment (e.g., `analyze_ReactP2/golden/`)
2. After a run produces output you're happy with, copy the key fields into a golden file:
   ```json
   // golden/react_p2.json
   {
     "estimatedHours": 12.0,
     "type": "completion",
     "targetWeek": 7,
     "dueDate": "2026-02-26",
     "timeBlocks_count": 6,
     "skipFromUI": false
   }
   ```
3. You don't need exact match on everything — pick the fields where correctness matters (hours range, type, week, due date)

**This directly answers your question**: Yes, you should write example outputs. They become the **acceptance criteria** the lecture talked about.

---

## Upgrade 2: Write Lightweight Tests 🚩 `[DO NOW FOR MVP]`

**Why**: Tests let the AI verify itself. You stop reading every JSON blob. This is the single most impactful Stage 3 upgrade from your notes — *"tests might be the differentiator to just let the AI make sure it's doing what you want."*

**How**: Add a `check.py` next to `run.py` that runs after every experiment:

```python
# Checks to automate (start with these)
def check_result(result, golden):
    errors = []

    # 1. Structural: did it return valid JSON with all required fields?
    for field in ["realWork", "estimatedHours", "type", "timeBlocks", "dueDate"]:
        if field not in result:
            errors.append(f"Missing field: {field}")

    # 2. Sanity: are the hours reasonable?
    hours = result.get("estimatedHours", 0)
    if hours < 0.5 or hours > 40:
        errors.append(f"Unreasonable hours: {hours}")

    # 3. Consistency: do timeBlock hours sum to estimatedHours?
    block_sum = sum(b["hours"] for b in result.get("timeBlocks", []))
    if abs(block_sum - hours) > 0.5:
        errors.append(f"Block sum {block_sum} != estimatedHours {hours}")

    # 4. Golden match: does it land in the right ballpark?
    if golden:
        if abs(hours - golden["estimatedHours"]) > 3:
            errors.append(f"Hours drifted from golden: {golden['estimatedHours']} → {hours}")
        if result.get("type") != golden.get("type"):
            errors.append(f"Type changed: {golden['type']} → {result.get('type')}")

    return errors
```

**Start small** — even 3-4 checks save you from reading every result. Add more checks as you find failure modes.

---

## Upgrade 3: Auto-Run Checks Inside `run.py` 🚩 `[DO NOW FOR MVP]`

Wire the checks directly into the experiment pipeline so they run automatically after every API call.

**Add to the end of `run.py`'s `main()` function:**
- Load golden file if it exists
- Run checks against the result
- Print PASS/FAIL summary
- Save check results into `result.json`

This means every run is **self-verifying**. You only review when something fails.

---

## Upgrade 4: Track Quality Across Trials

**Why**: You have 5 trials but no way to compare them without opening each `result.json` manually.

**How**: Add a `compare.py` script that reads all `trials/*/runs/*/result.json` and outputs a table:

```
Trial  | Run        | Hours | Type       | Blocks | Checks | Drift
trial1 | run_0226   | 10.0  | completion | 4      | 3/3 ✓  | —
trial3 | run_0226   | 12.0  | completion | 6      | 4/4 ✓  | +2.0h
trial5 | run_0226   | 12.0  | completion | 6      | 4/4 ✓  | +2.0h
```

This gives you a dashboard instead of manually digging through folders.

---

## Upgrade 5: Improve Your Feedback Loop

Your `feedback.md` has one note ("ics file contains lots of noise"). This file is underused.

**Upgrade it into a structured log:**
```markdown
## 2026-02-26 — trial5
- ✅ Hours estimate (12h) feels right for React P2
- ❌ timeBlock titles are too generic ("Implement basic state management")
- 🔧 Next: add rubric criteria to prompt so blocks map to graded items

## 2026-02-26 — trial4
- ❌ dueDate was wrong — pulling from calendar instead of assignment metadata
- 🔧 Fixed by adding explicit due date to config
```

This structured feedback becomes a **decision log** for why you changed the prompt between trials.

---

## Upgrade 6: Your Personal Pseudo-Code Idea — Validated ✓

From your notes:
> *Think in high level architecture plans → make specific decisions → write pseudo code files → give to AI*

**This works and has a name: spec-driven development.** Your notes already say *"invest in the spec."* Your pseudo-code files ARE the spec. The key refinement:

- Your pseudo-code files should define **what the output looks like**, not just what the code does
- Include acceptance criteria in the spec (connects back to tests)
- Example: instead of "make a script that checks results," write:
  ```
  check.py
  - loads result.json and golden.json
  - checks: valid JSON, required fields, hours 0.5-40, block sum matches total
  - prints PASS/FAIL with reasons
  - exits with code 1 on failure (so CI can catch it)
  ```

---

## Upgrade 7: Iterating on the Scraper Without Breaking Things

Your scraper is split across two platforms (Canvas via `canvas_catalog.mjs`, LS via `ls_catalog.py`) and then unified by `unify_content.py`. Each piece has its own failure modes — LS redirects, Canvas 403s, stale cookies, missing tabs, changed DOM structure. Here's how to keep iterating confidently:

### 7a. Snapshot the "Known Good" Output 🚩 `EXTENSION GATE: scraper output is stable`

Right now your scraper produces `ls_content.json`, `canvas_content.json`, and `course_content.json`. Before making any scraper changes:

1. Create a `snapshots/` folder in `super_scraper/`
2. Copy your current working outputs there with a date:
   ```
   super_scraper/
     snapshots/
       2026-03-03/
         ls_content.json
         canvas_content.json
         course_content.json
   ```
3. After any scraper change, run `unify_content.py` and diff the new output against the snapshot:
   ```bash
   python -c "
   import json
   def core_count(c): return len([f for f in c['fragments'] if f['type'] in ('syllabus', 'schedule_item', 'assignment')])
   old = json.load(open('snapshots/2026-03-03/course_content.json'))
   new = json.load(open('course_content.json'))
   for o, n in zip(old, new):
       o_cnt = core_count(o)
       n_cnt = core_count(n)
       if o_cnt != n_cnt:
           print(f'⚠️  {n[\"courseName\"]}: core items {o_cnt} → {n_cnt}')
       else:
           print(f'✅ {n[\"courseName\"]}: core items {n_cnt} (unchanged)')
   "
   ```

This catches the most common scraper bug: a change that accidentally drops content from one course while fixing another.

### 7b. Add Structural Checks to `unify_content.py` 🚩 `EXTENSION GATE: no empty fragments, assignments have dates`

Your `unify_content.py` already prints fragment counts, but it doesn't catch data quality issues. Add checks at the end of `main()`:

```python
# Checks to add
def check_unified(courses):
    errors = []
    for c in courses:
        # Every course should have at least a syllabus or assignments
        types = {f["type"] for f in c["fragments"]}
        if not types.intersection({"syllabus", "assignment"}):
            errors.append(f'{c["courseName"]}: no syllabus or assignments found')

        # No empty text fragments (these are useless for RAG)
        empty = [f for f in c["fragments"] if not f.get("text", "").strip()]
        if empty:
            errors.append(f'{c["courseName"]}: {len(empty)} fragments with empty text')

        # Assignments should have due dates
        assignments = [f for f in c["fragments"] if f["type"] == "assignment"]
        missing_dates = [a for a in assignments if not a["metadata"].get("dueDate")]
        if missing_dates:
            errors.append(f'{c["courseName"]}: {len(missing_dates)} assignments missing due dates')

    return errors
```

### 7c. Guard Against Platform Gotchas 🚩 `EXTENSION GATE: session works on live Canvas/LS pages`

Your `SCRAPING_GUIDE.md` already documents real landmines (LS subsession rotation, Canvas `while(1);` prefix, hanging connections). Turn those findings into automated guards:

| Gotcha | Check |
|--------|-------|
| LS subsession expired | If response body contains `location.href`, log a warning and abort instead of saving empty data |
| Canvas 403 | Count how many modules returned 403 — if > 50%, the cookie is probably stale |
| LS "no content" tab | Verify tab discovery ran before scraping content — if `discover_tabs()` returned 0 tabs, don't save an empty course |
| Empty fragments | After `clean_html()`, check if the result is empty or just whitespace — skip instead of saving garbage |

### 7d. The Scraper Iteration Loop

```
1. Make a change to ls_catalog.py or canvas_catalog.mjs
2. Run the scraper on ONE course first (add a --course flag if you don't have one)
3. Diff against the snapshot → did fragment count stay the same or grow?
4. Run unify_content.py → check for structural errors
5. If clean, run on all courses
6. Update the snapshot
```

The key principle from your notes applies here too: **don't manually verify every scrape run.** Build the checks into the pipeline so you only intervene when something fails.

---

## Upgrade 8: Implement "Skills" and "Hooks" (Stage 3 Autonomy)

In your `notes.md`, you mentioned two concepts for Stage 3 AI: **skills** (loading specific context) and **hooks** (triggered events). Here is exactly how to build those into your system:

### 8a. Building a "Skill" (Tool Calling)

Right now, your `prompt.md` takes the *entire* syllabus and calendar and dumps it in as a big text string. This is prone to noise and burns tokens.

A **skill** is an actual Python function that you provide to the Gemini API using "Tool Calling" (or Function Calling). Instead of giving Gemini all the text, you give it the ability to *search* the text.

**Example Skill Implementation:**
```python
def get_course_assignments_by_week(course_id: str, week_num: int) -> list:
    """Skill for the AI to query specific assignments for a given week."""
    # Reads course_content.json and returns just that week's data
    pass

# When calling Gemini, you pass the skill in:
response = client.models.generate_content(
    model="gemini-2.5-flash",
    contents="Estimate the React P2 assignment.",
    tools=[get_course_assignments_by_week] # <-- This is the Skill!
)
```
**Why this matters**: As your system scales, you can't put everything into the prompt. Skills let the AI say, *"I need context about week 3 to estimate this assignment, let me use my `get_course_assignments_by_week` skill to find it."*

### 8b. Building a "Hook" (Auto-Retry Loop)

You noted: *"hooks can run on triggered events... force it to run all tests"*. You also noted about the Dark Factory: *"iterate until it passes certain acceptance criteria"*.

A hook is when your `run.py` script catches a failure from `check.py` (Upgrade 2) and **automatically asks the AI to fix it**, without you ever seeing the failure.

**Example Hook Implementation in `run.py`:**
```python
MAX_RETRIES = 3

for attempt in range(MAX_RETRIES):
    # 1. Call Gemini
    result = call_gemini(prompt, config)
    
    # 2. Run your criteria tests (the Hook)
    errors = check_result(result, golden)
    
    if not errors:
        print("✅ Passed all checks!")
        save_and_exit(result)
        break
        
    print(f"⚠️ Attempt {attempt+1} failed checks: {errors}. Retrying...")
    
    # 3. Auto-Retry: Tell the AI what it got wrong
    prompt += f"\n\nERROR IN PREVIOUS ATTEMPT:\nYou failed these checks: {errors}. Please fix your output."
```
**Why this matters**: This is the literal definition of taking the human (you) out of the loop. If the AI forgets to include "timeBlocks", it gets an error from the hook, realizes its mistake, and regenerates the response perfectly before you ever open `result.json`.

### 8c. Building an "AI Tutor" Hook & Skill

From your notes: *"Know what is worth learning... Have AI teach you the principles that matter. Even build a hook and a skill that teaches you the best way to learn something."*

This is a powerful pattern where you give the AI permission to interrupt you. Instead of just writing code for you when you ask for it, the AI recognizes a core concept and hits the brakes to teach you.

**The Hook (The Trigger):**
Define a system prompt rule that tells the AI to watch out for specific "core topics" you are actively trying to learn (like Chrome Extension architecture).

```markdown
# System Rules
learning_mode: active
core_topics: ["React reactivity", "OAuth flows", "Chrome Extension messaging"]

HOOK INSTRUCTION: If I ask you to write code related to a core_topic, DO NOT write the code immediately. Instead, trigger the `launch_tutor_session` skill.
```

**The Skill (The Teacher):**
Provide a tool that the AI can call to initiate a structured teaching session.

```python
def launch_tutor_session(topic: str, prerequisite_knowledge: list) -> str:
    """Skill called by the AI when the user hits a core concept they should learn."""
    print(f"\n🛑 AI TUTOR INTERRUPTION 🛑")
    print(f"You asked me to write code for {topic}, but this is a core concept you need to learn.")
    print("Let's build this together. I will not give you the final code yet.")
    print(f"First, what is your understanding of {prerequisite_knowledge[0]}?")
    
    # Send this instruction back to the AI so it starts the Socratic teaching flow
    return f"Tutor session started for {topic}. Start by asking the user a question to gauge their understanding."
```

**Why this matters**: As a junior/mid-level dev using AI, the biggest trap is having the AI solve things you don't understand, leading to unmaintainable bugs later. This hook acts as your guardrail, forcing you to slow down on the architectures that actually matter, while letting the AI do the grunt work (like styling buttons) untouched.

### 8d. Building a "Post-Edit Comprehension Check" Hook

While the AI Tutor hook interrupts *before* the AI generates code, the **Post-Edit Comprehension Check** hook fires *after* major AI-assisted edits to ensure you still own the codebase.

**When to trigger vs. skip:**

| Trigger ✅ | Skip 🚫 |
|---|---|
| New file with non-trivial logic | Renaming / moving files |
| New architectural pattern (new abstraction layer, new module boundary) | Bug fixes under ~10 lines |
| Multi-file refactor that changes data flow | Styling / formatting / boilerplate |
| Algorithm or design the AI chose independently | Changes you explicitly asked for step-by-step and already understand |

**The Check (The Quality Gate):**
After a triggering change, the AI pauses and asks **one** targeted question before offering next steps. If you can't answer, it walks you through the code first.

Example questions:
- *"If X broke, where would you look first?"*
- *"What would you change if requirement Y changed?"*
- *"Can you explain what this function does in your own words?"*

**Global Rule — paste this into Settings → Custom Rules to apply to every conversation:**

```
After making a significant code change (new file with non-trivial logic, new architectural pattern, or multi-file refactor that changes data flow), pause before offering next steps. Ask me ONE targeted comprehension question about the code you just wrote — e.g. "If this broke, where would you look first?" or "What would you change if requirement X changed?" If I can't answer, walk me through the code before moving on. Skip this for: minor edits (<10 lines), bug fixes, renaming/moving, styling/formatting, boilerplate, and changes I explicitly asked for step-by-step.
```

**Why this matters**: It prevents your codebase from becoming a black box. If you blindly accept a 50-line AI change, you will be helpless when a bug occurs there next week. This hook forces you to ingest the knowledge immediately while context is fresh.

---

## Priority Order

| Priority | Upgrade | Effort | Impact |
|----------|---------|--------|--------|
| 🥇 | Golden files + basic checks | 30 min | Stops you from reading every result |
| 🥈 | Wire checks into `run.py` | 15 min | Every run is self-verifying |
| 🥉 | Structured feedback log | 5 min | Tracks why prompts changed |
| 4 | Scraper snapshot + structural checks | 30 min | Catch scraper regressions before they corrupt data |
| 5 | AI Auto-Retry Hooks | 45 min | Fixes simple AI mistakes automatically |
| 6 | AI Skills (Tool Calling) | 2 hours | Massive context reduction, allows cross-course queries |
| 7 | AI Tutor Skill/Hook | 1 hour | Prevents you from outsourcing core learning to AI |
| 8 | Post-Edit Comprehension Check | 30 min | Ensures you still own the code after major changes |
| 9 | Trial comparison dashboard | 45 min | See trends across experiments |
| 10 | Spec-driven pseudo-code workflow | Ongoing | Better AI output quality |

**The answer to your core question**: Yes — write example outputs (golden files) and yes — write tests. Together they are the single gate that moves you from Stage 2 (you review everything) to Stage 3 (verification is automated).

---

### Stage 3 Complete: Global AI Protocol

All custom hooks (Tutor, Comprehension, Debugging, Design, Burnout) have been consolidated into the [Global AI Protocol](file:///c:/Users/taych/projects/student-life/design/aiSystem/GLOBAL_PROTOCOL.md). 

**Automatic Activation**: Any agent that respects the `.agents/skills` folder will trigger these behaviors automatically.
**Manual Activation**: For external agents, add this one line to their system prompt: *"Follow the protocols in `design/aiSystem/GLOBAL_PROTOCOL.md`."*
