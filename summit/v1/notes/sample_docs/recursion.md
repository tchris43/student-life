# How Recursion Works

## What recursion is

Recursion is when a function solves a problem by calling itself on a smaller version of the same problem. Instead of writing a loop that repeats steps, you describe the problem in terms of itself: "the answer for a big input is built from the answer for a slightly smaller input."

Every recursive function needs two things:

1. **A base case** — the smallest version of the problem that can be answered directly, without any further recursion. This is what stops the function from calling itself forever.
2. **A recursive case** — the rule that breaks the problem into a smaller subproblem and calls the function again on that smaller piece.

If you forget the base case, the function keeps calling itself until the program runs out of memory and crashes. This is called infinite recursion, and it usually shows up as a "stack overflow" error.

## A first example: factorial

The factorial of a number `n` (written `n!`) is the product of all whole numbers from `1` up to `n`. So `4! = 4 × 3 × 2 × 1 = 24`.

Notice that `4!` is really just `4 × 3!`. And `3!` is `3 × 2!`. Each factorial is defined in terms of a smaller factorial. That self-reference is the hint that recursion fits naturally.

```
function factorial(n):
    if n == 0:            # base case
        return 1
    else:                 # recursive case
        return n * factorial(n - 1)
```

The base case says `0! = 1` (defined that way by convention, and it makes the math work out). The recursive case says `n! = n × (n-1)!`.

When you call `factorial(3)`, here's what unfolds:

```
factorial(3)
= 3 * factorial(2)
= 3 * (2 * factorial(1))
= 3 * (2 * (1 * factorial(0)))
= 3 * (2 * (1 * 1))
= 3 * (2 * 1)
= 3 * 2
= 6
```

The function keeps going *deeper* (each call waits on a smaller call) until it hits the base case. Then the answers flow back *up*, each level multiplying its piece in.

## The call stack

To understand recursion you have to understand the **call stack**. Every time a function is called, the computer creates a small record called a *stack frame* that holds that call's local variables and remembers where to return when the call finishes. These frames are stacked on top of each other.

With recursion, calling `factorial(3)` stacks up four frames before any of them finish:

```
factorial(0)   <- top of stack, runs first to completion (returns 1)
factorial(1)   <- waiting for factorial(0)
factorial(2)   <- waiting for factorial(1)
factorial(3)   <- bottom, the original call, finishes last
```

The deepest call (the base case) completes first, and then each frame above it can finish and return its result. This "last in, first out" order is exactly why it's called a stack.

Because each pending call takes up memory, recursion that goes too deep — say, millions of nested calls — can exhaust the stack and crash. This is the practical limit on how deep recursion can go.

## A second example: summing a list

Recursion isn't just for numbers. Any problem that breaks into "a small piece plus the same problem on the rest" fits.

To sum a list of numbers, you can say: the sum of a list is its first element plus the sum of everything after it. An empty list sums to `0`.

```
function sumList(list):
    if list is empty:              # base case
        return 0
    else:                          # recursive case
        return list[0] + sumList(rest of list)
```

For `[5, 2, 8]`:

```
sumList([5, 2, 8])
= 5 + sumList([2, 8])
= 5 + (2 + sumList([8]))
= 5 + (2 + (8 + sumList([])))
= 5 + (2 + (8 + 0))
= 15
```

Same shape as factorial: shrink toward the base case on the way down, combine results on the way back up.

## How to think about writing a recursive function

A reliable mental recipe:

1. **Find the base case.** Ask: what is the simplest input where I already know the answer without doing any work? (Empty list → 0. Zero → 1. A tree with no children → just itself.)
2. **Assume the recursion already works.** This is the leap of faith that trips people up. Trust that `factorial(n - 1)` correctly returns `(n-1)!`, *without* mentally tracing every level. You only need to write the one step that combines the smaller answer into the bigger one.
3. **Make sure each call moves toward the base case.** The argument must get "smaller" in some way every time — a smaller number, a shorter list, a closer-to-done state. If it doesn't shrink, you get infinite recursion.

The leap of faith in step 2 is the key skill. You do *not* keep the whole call stack in your head. You write the rule for one level and trust the same rule handles the rest.

## Recursion vs. iteration

Anything you can do with recursion you can also do with a loop (iteration), and vice versa. They're equally powerful. The choice is usually about which one expresses the problem more clearly.

- **Loops** are often more memory-efficient because they don't stack up frames. Summing a list with a `for` loop uses constant memory; the recursive version uses memory proportional to the list's length.
- **Recursion** shines when the problem is itself recursively structured — trees, nested folders, navigating a maze, or any "divide and conquer" algorithm. Writing those with loops often requires manually managing your own stack, which is more awkward than just letting the call stack do it.

A classic case where recursion is natural: walking a folder tree on your computer. A folder contains files and *other folders*, each of which contains files and other folders. The structure refers to itself, so the code that processes it naturally does too.

## Common mistakes

- **Missing or unreachable base case** → infinite recursion → stack overflow crash. Always write the base case first.
- **The recursive call doesn't shrink the problem** → e.g. calling `factorial(n)` instead of `factorial(n - 1)`. The input never reaches the base case.
- **Doing the combine step in the wrong order** → for subtraction or list-building, the order in which you combine the recursive result matters, unlike with addition.
- **Forgetting to return the recursive call's result** → the function computes the answer deeper down but throws it away instead of passing it back up.

## The one-sentence summary

Recursion solves a problem by reducing it to a smaller version of itself, stopping at a base case it can answer directly — and the call stack quietly keeps track of all the half-finished work until the answers can flow back up.
