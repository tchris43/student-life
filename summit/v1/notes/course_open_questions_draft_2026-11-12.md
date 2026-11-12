# Draft: code in the opening questions (CS 111 Exam 3 Review course)

**Status:** DRAFT. Nothing saved. For Taylor's review on 2026-11-12 morning.
**Templates:** Trees `d0004216`, Linked Lists `09ec6d0a`. Each has 4 opening questions (`master_gameplan.decomposition[i].open_question`).

## What changes, in one line

Scott's world paragraph stays word for word. Only his closing question changes: it becomes a short snippet in the course's own classes, plus a "what does this give back?" question. Every snippet was run in Python, and the answers below are the real output.

## The one call for you

**Scott's closing question gets replaced, not kept alongside the code.** Keeping both would put two questions in one turn, and the tutor prompt says one question at a time. His question is still what the principle's walk builds toward. The only change is that it stops being the opener.

New student copies pick up the new questions. The one existing copy, `b719a02d` (Trees), keeps the old plan unless it is updated too.

---

# Trees

### 1 · A tree is a label and a list of smaller trees

**Kept:** "The office manager opens the shared drive. … The branches are held in an ordinary Python list, positions counted from zero."

**Was:** "What is a tree?"

**Now:**

> Here's part of her drive in the course's code:
> ```python
> work = Tree('Work', [Tree('Archive', [Tree('Old'), Tree('Tax')]),
>                      Tree('Clients', [Tree('Acme')]),
>                      Tree('Templates')])
> ```
> What do `work.branches[1].label`, `work.branches[1]` and `work.branches[2].is_leaf()` each give back?

*Answers:* `'Clients'`; the whole Clients tree (a `Tree`, not a word); `True`.

### 2 · A question about the whole is the same question about each branch

**Kept:** "The office manager needs the total number of files anywhere under Work … when she tries to picture every level at once she runs out of room by the third."

**Was:** "What is going on here, and what does it let her do with a question about the whole drive?"

**Now:**

> Same drive. `files` says how many files sit directly in each folder:
> ```python
> files = {'Work': 2, 'Archive': 3, 'Old': 2, 'Tax': 5,
>          'Clients': 1, 'Acme': 40, 'Templates': 0}
>
> def total(t):
>     if t.is_leaf():
>         return files[t.label]
>     return files[t.label] + sum([total(b) for b in t.branches])
> ```
> What does `total(work)` return?

*Answer:* `53`

### 3 · Some work gathers from every branch; other work chooses one and descends

**Kept:** "Two jobs on the same drive. … And note that to rank the branches at a level she may need a total for each one."

**Was:** "Compare the two jobs. What are they, and what distinguishes them?"

**Now:**

> Both jobs in code, using `total` from before:
> ```python
> def count_folders(t):
>     return 1 + sum([count_folders(b) for b in t.branches])
>
> def route(t):
>     if t.is_leaf():
>         return [t.label]
>     return [t.label] + route(max(t.branches, key=total))
> ```
> What do `count_folders(work)` and `route(work)` each return?

*Answers:* `7`; `['Work', 'Clients', 'Acme']`

### 4 · The rule that ranks the branches is a part that can be swapped

**Kept:** "The descent you just built said 'step into the folder that ranks highest' … a function can be passed around as an ordinary value."

**Was:** "What is the structure of the descent, then, and what does changing the ranking show about it?"

**Now:**

> The descent with the ranking handed in from outside:
> ```python
> def descend(t, score):
>     if t.is_leaf():
>         return [t.label]
>     return [t.label] + descend(max(t.branches, key=score), score)
>
> def biggest(t):
>     return max([files[t.label]] + [biggest(b) for b in t.branches])
> ```
> What do `descend(work, lambda b: files[b.label])` and `descend(work, biggest)` each return?

*Answers:* `['Work', 'Archive', 'Tax']`; `['Work', 'Clients', 'Acme']`. These are the two different paths described in Scott's source text.

---

# Linked Lists

### 1 · First and rest

**Kept:** "Here is the stage manager's stack of cue cards … there is no way to get to the fifth card except first, then rest, then rest again."

**Was:** "Given all of that: what IS a running order — say exactly what one is, what the nothing behind the last card is, and what a person is holding when they are handed the third card?"

**Now:**

> Tonight's lengths, in the course's code:
> ```python
> evening = Link(10, Link(25, Link(15, Link(20))))
> ```
> What do `evening.rest.first`, `evening.rest.rest` and `evening.rest.rest.rest.rest` each give back?

*Answers:* `25`; the rest of the evening from the 15-minute act on (`Link(15, Link(20))`); `Link.empty`

### 2 · Walking a list

**Kept:** "The stage manager wants to look through the evening without disturbing the stack … one finger resting on nothing and the other on a leftover part of one of the stacks."

**Was:** "Work out what is going on here: what a walker is … and what the answer to 'which is longer' actually is."

**Now:**

> The two-finger walk:
> ```python
> show_a = Link(10, Link(25, Link(15)))
> show_b = Link(20, Link(5))
> a, b = show_a, show_b
> while a is not Link.empty and b is not Link.empty:
>     a, b = a.rest, b.rest
> print(a.first, b is Link.empty, show_a.first)
> ```
> What does the last line print?

*Answer:* `15 True 10`

### 3 · Recursion on a list, and building a new one

**Kept:** "The stage manager wants the total running time of the evening … no clip has been undone and no card has been rewritten."

**Was:** "Say what is going on in both of these: … and what the second request produces and leaves behind."

**Now:**

> Both requests:
> ```python
> def total_minutes(s):
>     if s is Link.empty:
>         return 0
>     return s.first + total_minutes(s.rest)
>
> def keep_long(s):
>     if s is Link.empty:
>         return Link.empty
>     kept = keep_long(s.rest)
>     if s.first >= 10:
>         return Link(s.first, kept)
>     return kept
>
> evening = Link(25, Link(5, Link(15, Link(8))))
> trimmed = keep_long(evening)
> print(total_minutes(evening), total_minutes(trimmed), evening.rest.first)
> ```
> What does this print?

*Answer:* `53 40 5`. The last value shows the original stack untouched.

### 4 · Include it or skip it (tree recursion on a list)

**Kept:** "The festival's last slot has a fixed length in minutes … a manager who passes on the twenty-five gets both the ten and the fifteen in."

**Was:** "Work out the method the stack demands here: … and what the thirty-minute run proves about doing anything less."

**Now:**

> The method, run on that thirty-minute slot:
> ```python
> def length(s):
>     return 0 if s is Link.empty else 1 + length(s.rest)
>
> def best_fit(s, slot):
>     if s is Link.empty:
>         return Link.empty
>     without = best_fit(s.rest, slot)
>     if s.first > slot:
>         return without
>     with_it = Link(s.first, best_fit(s.rest, slot - s.first))
>     if length(with_it) > length(without):
>         return with_it
>     return without
>
> best = best_fit(Link(25, Link(10, Link(15, Link(20)))), 30)
> print(length(best), best.first)
> ```
> What does this print?

*Answer:* `2 10`. The second act isn't asked: 10+15 and 10+20 both fit 30, and the code keeps 10+20, which Scott's story doesn't mention. Asking for it would contradict the scene.

---

## Assumptions to check

- [ASSUMED] The course's classes follow the CS 61A shapes: `Tree(label, branches=[])` with `.is_leaf()` as a method, and `Link(first, rest=Link.empty)`. The templates' source text names `label`, `branches`, `is_leaf`, `first`, `rest` and `Link.empty`, but contains no class definitions. If CS 111 writes `is_leaf(t)` as a function, the Trees snippets change one call each.
- Questions ask for values, never for how a `Link` prints, because `str()` and `repr()` of a `Link` differ between course versions.
