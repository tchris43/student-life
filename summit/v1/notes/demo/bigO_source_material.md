# Algorithmic Efficiency and Big-O Notation

*Original demo source material — written for Summit demos. Generic CS content, no external source. Safe to upload/screen-record. Decomposes into the 6 principles used by the class-gap-map demo.*

---

When we say one program is "faster" than another, we rarely mean it finished in fewer seconds on a particular laptop. Seconds depend on the machine, the language, and what else the computer was doing. What we actually care about is how the amount of work an algorithm does **grows as its input grows**. That growth is the property that survives a faster processor, and it is what Big-O notation captures.

**1. Running time means counting operations, not seconds.** To reason about an algorithm independent of hardware, we count the number of basic steps it performs — comparisons, additions, assignments — as a function of the input size *n*. A loop that runs once per element does about *n* steps. A pair of nested loops does about *n × n* steps. We describe the algorithm by that step-count function, not by a stopwatch.

**2. Big-O describes how the work grows.** Big-O is an **upper bound on the growth rate** of that step-count as *n* gets large. Writing an algorithm as O(*n*) is a claim about its shape: double the input and the work roughly doubles. O(*n²*) means doubling the input roughly quadruples the work. Big-O is about the *trend* as the input scales, not the exact count on any one input.

**3. Drop the constants and the lower-order terms.** Because Big-O is about growth as *n* gets large, constant factors and smaller terms stop mattering. A function that does 3*n* + 7 steps is O(*n*): the 3 and the 7 are dwarfed by *n* once *n* is big. A function that does *n²* + 100*n* steps is O(*n²*): for large *n* the *n²* term dominates. We keep only the fastest-growing term, and we drop its coefficient.

**4. A handful of growth classes cover most algorithms.** In practice you meet the same few shapes over and over, from fastest to slowest: **O(1)** constant — the work doesn't grow with the input (looking up an array index); **O(log n)** logarithmic — the work grows very slowly, one step per doubling of the input (binary search); **O(n)** linear — one pass over the input (a single loop); **O(n log n)** — the best general sorting algorithms; and **O(n²)** quadratic — a nested loop over the input. Recognizing which class an algorithm falls into is most of the skill.

**5. Compare algorithms by which class they fall into.** When two algorithms solve the same problem, the one in the slower-growing class wins at scale, even if it looks more complicated on small inputs. An O(*n* log *n*) sort beats an O(*n²*) sort — not on ten items, but decisively on ten million. Big-O lets you predict which algorithm will still be usable when the data gets large, without running either one.

**6. We usually quote the worst case.** An algorithm can behave differently on different inputs of the same size — a search might get lucky and find its target first, or unlucky and scan everything. Unless we say otherwise, Big-O refers to the **worst case**: the most work the algorithm could do on any input of size *n*. Worst-case is the guarantee — it's what lets you promise the program won't blow up on the input you didn't anticipate.

---

**Why it matters.** Big-O is how programmers talk about whether a solution will *scale*. It turns "this feels slow" into a precise, machine-independent claim you can reason about before you ever run the code.
