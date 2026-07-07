# Recursion

*Demo source material — written for Summit demos. Generic CS content, no external source. Safe to upload/screen-record. Decomposes into the 6 concepts used by the class-gap-map demo.*

---

Some problems are easiest to solve by noticing that they contain smaller copies of themselves. Summing a nested list, walking a folder tree, computing a factorial — in each case the whole is built out of the same kind of thing, just smaller. **Recursion** is the technique of writing a function that solves such a problem by calling itself on those smaller copies, and it is one of the first ideas where students can recite the definition perfectly and still have no idea what actually happens when the code runs.

The example this walkthrough uses throughout is computing a factorial:

```python
def factorial(n):
    if n <= 1:                    # base case
        return 1
    return n * factorial(n - 1)   # recursive case
```

**1. Recursion is a function that calls itself.** A recursive function solves a problem by referring to itself on a smaller version of the same problem. `factorial(n)` is defined in terms of `factorial(n-1)`; a function that sums a list is defined in terms of summing a shorter list. This is legal and normal — the function does not need to be "finished" being defined before it can mention its own name. The whole idea rests on the problem being *self-similar*: solvable in terms of a smaller instance of itself.

**2. The base case stops the recursion.** Every recursive function needs at least one input it can answer **without** calling itself — the **base case**. For `factorial` it is `n <= 1 → return 1`; for summing a list it is the empty list → `0`. The base case is the floor the recursion stands on. Remove it, and the function calls itself forever on ever-smaller inputs that never bottom out: the program runs until it exhausts memory and crashes with a **stack overflow**. A recursion with no reachable base case is not a slow program — it is a broken one.

**3. The recursive case must move toward the base case.** Having a base case is not enough; every recursive call has to make **progress** toward it. `factorial(n)` calls `factorial(n-1)` — the argument shrinks by one each time, so it is guaranteed to reach `n <= 1`. If the recursive call does not shrink the problem — if `factorial(n)` called `factorial(n)`, or summed the *same* list instead of a shorter one — the base case exists but is never reached, and you still overflow the stack. Correct recursion is a base case plus a recursive case that provably marches toward it.

**4. The call stack holds each suspended call.** When one function calls another, the caller pauses — its half-finished work is frozen and set aside — until the call it made returns. Recursion does this to *itself*: `factorial(4)` calls `factorial(3)` and suspends, `factorial(3)` calls `factorial(2)` and suspends, and so on. These paused calls pile up on the **call stack**, each one waiting on the call directly beneath it. At the deepest point of `factorial(4)` there are four frames stacked up, only the bottom one (the base case) able to actually return.

**5. The unwind carries values back up the stack.** This is the step most students cannot trace, and it is the heart of recursion. Once the base case returns a value, the call above it — which had been frozen mid-calculation — wakes up, plugs that value in, finishes its own work, and returns *its* result to the call above it. The values propagate **back up** the stack: `factorial(1)` returns 1, which lets `factorial(2)` return 2, which lets `factorial(3)` return 6, which lets `factorial(4)` return 24. The calls were made top-down but the answers are assembled bottom-up. Being able to follow a value on its way *down* into the calls and then *back up* through the returns is what separates memorizing recursion from understanding it.

**6. Recursion versus iteration — knowing when it fits.** Anything recursion can do, a loop can also do, and for flat, linear work a loop is usually simpler and cheaper — no stack frames, constant extra memory. Recursion earns its keep when the *data itself* is nested or branching to an unknown depth: trees, nested lists, folder hierarchies, "a thing that contains more things of the same kind." There a loop would need you to hand-manage your own stack to remember where you were at each level — which is exactly the bookkeeping recursion does for you automatically. The skill is recognizing which shape you are facing and reaching for the matching tool.

---

**Why it matters.** Recursion is how programmers tame problems whose structure repeats inside itself. Once you can trace the calls down to the base case and the values back up the stack, a whole family of otherwise-tangled problems — search, sorting, parsing, anything tree-shaped — becomes a few lines that read almost like their own definition.
