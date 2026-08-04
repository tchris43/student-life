# Session feedback — professor → student flow + probe run (2026-08-03, Taylor)

Raw source: Taylor's live notes walking the professor setup flow, the decomposition
review screen, and then taking the probe himself on the Mazes (DFS/recursive
backtracking) source material.

---

## 1. Professor setup flow — copy + surface

**1.1 "Set up your class" is the wrong noun.**
Should say **"create your session"** (or similar). Courses aren't a real object yet;
the copy promises a structure that doesn't exist.

**1.2 "How many areas should it scan?" is leaking outside Quick Probe.**
The auto option — *"Auto — based on the material / Leave blank and Summit picks a
number from how deep the material goes"* — should render **only** in the quick-probe
path, not in the full setup.

**1.3 The decomposition review screen is unreviewable.**
> "I feel like this is a lot to look at. The prof won't really know what to actually review."

The screen dumps, in full prose: 11 concepts each with type tag + `builds on:` chains,
2 diagnostic problems each with full correct answer + reasoning rubric + 3 "if the
problem evolves" variants, plus the depth target. Then asks "Review the breakdown
above. When it looks right, publish it."

The ask is real (the prof IS the ground-truth check) but the artifact gives no
attention routing — no sense of what a prof should actually rule on vs. skim.

**1.4 The mode-picker image is ugly and permanent.**
(Screenshot: consent/sharing prompt — "Share my results" / "Just my completion".)
Once chosen the first time, hide it behind a **settings icon** rather than leaving it
on the page.

---

## 2. Student entry

**2.1 Skip courses — take students straight into joining a probe.**
> "For now for students, I wonder if we should just take them straight to joining a
> probe since currently courses aren't really a thing."

---

## 3. Probe problem format — the biggest friction

**3.1 Coordinate entry is exhausting.**
The maze trace problem asks the learner to name every dotted cell. Taylor:
> "This is just a lot of coordinates to write."
> "That'll take forever."
> "I mean I guess it isn't that bad. Maybe that is just how it is. Just annoying to type."

Candidate directions he floated: multiple choice but still show work; **click the dots
on a rendered grid**; something other than free prose.

**3.2 The response format is never stated — hand the learner a skeleton.**
> "We need to make it more clear what format the response needs to come in. I have an
> idea. It would be nice if the format was given to them. Rather than just writing
> prose, they have to fill in a skeleton that is handed to them."

This is the fix he was most confident about, and it partly dissolves 3.1: a
pre-drawn grid to fill in beats "list the coordinates."

---

## 4. Probe conversation posture — re-asking answered work

Repeated across the whole run. Taylor's answers were substantively correct and
complete on the first pass, and the tutor kept re-eliciting the same content.

- > "I can't believe it wants me to reason again. I already gave it great reasoning in
  > my first answer" — after a full, correct verbal trace of the East/West/South/North
  > walk + both (a) and (b).
- > "wait I totally did already." — when asked to trace the first few moves after
  > having drawn the grid.
- > "again. This is so obvious" / "I kinda feel like I am just reanswering questions."
- > "it is kinda feeling like I will be doing this problem forever. I wish it would feel
  > like I did the problem, it got my reasoning, and I can move on."

**4.1 Prose answer not credited toward the grid answer (and vice versa).**
He described the traversal in words, then drew the grid. Each was treated as not
answering the other. The tutor asked him to re-derive the grid from the prose and then
to re-derive the prose from the grid.

**4.2 Stall handling is too patient — "Are you stuck, or are you thinking?"**
> "Shouldn't it just let me move on quicker? Rather than waiting for me endlessly to
> get it?"

On "I'm not sure" the tutor should advance/tell, not hold.

**4.3 …and then it walked him all the way to the answer anyway.**
> "Like it walked me all the way to the answer" — the long-corridor hint chain
> ("You walk forward marking dots. Then you hit a wall. You try to go back, but the
> cell behind you is a dot. What does the algorithm do?") is a full statement of the
> answer posed as a question. Worst of both: slow AND gives it away.

**4.4 Depth was miscalibrated on a hole he'd already closed.**
Part (a)/(b) follow-ups kept drilling after correct answers ("In this specific maze,
does any dead-end cell ever need to be reused as part of a different path?" — the
answer was already given).

---

## 5. Session resume

**5.1 A refresh mid-probe (forced by a redeploy) restarted the probe.**
> "I refreshed in the middle because I got stuck from the redeploy, and it made me
> restart."

Probe sessions do not resume. Relevant to the in-flight `public/session-resume.js`
work.
