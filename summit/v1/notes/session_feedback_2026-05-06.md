# Session Feedback — 2026-05-06 Summit-on-self (JS async)

Captured during foreground feedback after the JS-async Summit study session (Taylor used Summit on himself, transcript reviewed in conversation). Three issues observed; tracking separately so none get lost.

---

## 1. Code rendering — IN FIX
**Symptom:** triple-backtick code blocks in tutor responses rendered as inline prose with no line breaks. Hard to read; Taylor explicitly asked the tutor mid-session to "use better line breaks."
**Diagnosis:** the model IS emitting `` ```javascript `` fences, but the Summit chat UI doesn't parse markdown code fences — it renders the raw text. So the fix is on the rendering side (`summit/v1/public/index.html` chat-bubble rendering), not the prompt.
**Action:** fix in `index.html` to render markdown code fences in `<pre><code>` blocks (monospace, line breaks preserved).

## 2. Analogy drift — MONITOR ONLY
**Symptom:** during the Socratic dialogue, the tutor occasionally left the analogy mid-thread (restaurant/chef/pantry frame for async/Promises) and went technical. Taylor had to prompt it twice with "back to the analogy" to recover.
**Severity:** real but minor. Tutor recovered when prompted.
**Action:** **do NOT edit `prompt.json` yet.** Monitor across more Summit sessions before deciding it's a pattern worth a prompt change. If the pattern recurs, raise with Scott as a prompt-engineering item.

## 3. Practice mechanics — TALK TO SCOTT (PROMPT ENGINEERING)
**Symptom:** the Socratic build of understanding was strong, but the practice/quiz portion was thin and scaffolded. Specifically:
- **Only ONE diagnostic snippet at the end** of a session that built 4 separate patterns. That's a capstone exam, not pattern-recognition reps.
- **Heavily scaffolded diagnosis.** Tutor said "Two more missing pieces. Think about what happens when the client disconnects — and what happens when the stream finishes." That's fill-in-named-blanks, not free recall. Real diagnosis under realistic AI-assisted-dev conditions has no whisper of the category.
- **No clean snippets mixed in.** Every snippet was buggy, so passing the quiz meant flagging anything that looked suspicious — couldn't test whether Taylor over-flags clean code.
- **No use of Taylor's actual server.js code** as practice material, despite the session prompt explicitly asking for it.

**Better practice mechanics, in priority order:**
1. More reps per pattern — 3-5 small snippets right after each pattern is built, not one capstone covering all four.
2. Free-recall framing — "anything wrong here?" with no category hint, possibly with the pattern unstated.
3. Mix in clean snippets so passing the quiz requires recognizing correct code, not just flagging anything suspicious.
4. Pull snippets from Taylor's actual `server.js` where possible — reinforces patterns AND surfaces real bugs in his stack.

**Constraint Taylor named:** sessions should stay SHORT. Any practice expansion has to fit a tight time budget. So the design challenge is "more reps + free-recall + clean snippets, without bloating the session."

**Action:** queue for prompt-engineering discussion with Scott (Drive-tier change to `prompt.json`). Don't change the prompt unilaterally — pedagogy is Scott's domain and this is core to the v2.2 spec encoding.
