# Transcript — Taylor, maze project teaching session (2026-07-28)

**Session:** `7e13b1cb-cce9-4840-8359-91c01884f3aa` · project "Mazes" (`b85d094a`) · 214 messages ·
scored **42** · wall-clock 17:49→22:24 (275 min incl. idle) · learner asked for **one session, under
30 minutes**.

**Material:** `project3_recursive_backtrace_mazes.txt` — a real BYU intro-CS (CS 111-style) project
spec: recursive-backtracking maze solver + generator.

**Companion docs:** `professor_read_2026-07-28_maze_session.md` (professor-lens review),
`session_feedback_2026-07-28_taylor_maze_probe.md` (Taylor's raw feedback + probe-session notes).

**Stats:** 107 learner turns (avg 48 chars) / 107 Summit turns (avg 131 chars). **Summit emitted
exactly ONE fenced code block in the whole session** (the `enumerate` idiom demo). The learner wrote
every line of the program.

**Note on the ⟦n/8⟧ markers:** these are the internal principle-progress tags (UI-stripped in the
learner's client); they appear here because this is the raw persisted transcript.

---

**Learner:** Begin.

**Summit:** Last time you traced the solver through a maze and landed on something real — you said if a path hits a dead end, the dots erase, and only the correct route stays marked at the end. That's the heart of the whole algorithm.

Has that been sitting with you at all, or did it mostly stay in the session?

**Learner:** ugh idk

**Summit:** Fair enough — long week?

**Learner:** kinda, can we get to the lesson

**Summit:** Got it. Let's go.

Think about this: you're navigating a building looking for a specific room. You mark every door you walk through with chalk so you don't loop back. You hit a dead end — no way forward. So you erase your chalk marks on the way out and try a different corridor. You only leave marks on the path that actually reaches the room.

That's the same problem your solver has to solve. The session today is building the whole thing — solver and generator — from a blank file.

Where in that process do you think the trickiest decision is? What's the moment where the code could most easily go wrong?

**Learner:** probably knowing when to turn around and where to branch and move forward again

**Summit:** So what do you think the function actually needs to *check* at each cell to make that call?

**Learner:** if it has no options left, erase and move back a step, and then if it has any options that have not previously been visited, then it should move there in order. Otherwise it should erase and move back a step

**Summit:** So what do you think that "no options left" check actually looks like — what is the function testing at each step?

**Learner:** whether any of the adjacent spots are a space that doesn't have a dot or hasn't already been visited

**Summit:** *(empty turn — the "Building your gameplan / tailoring today's session" interstitial fired here)*

**Learner:** Begin.

**Summit:** ⟦1/8⟧ You've got a blank `maze_solver.py` open. First thing Python runs when someone calls your script from the terminal — what's the very first line of real logic at the bottom of the file?

**Learner:** I don't get what you are asking

**Summit:** ⟦1/8⟧ When you run `python3 maze_solver.py -s maze.txt` from the terminal — what's the first thing your script needs to do with that `-s` and `maze.txt`?

**Learner:** well it needs to verify that the size and maze file are both valid

**Summit:** ⟦1/8⟧ Before it can validate anything, it needs to *read* what was typed. Where do those arguments — `-s` and `maze.txt` — actually live in Python?

**Learner:** sys.argv

**Summit:** ⟦1/8⟧ Right. So `sys.argv[1]` is `-s` — what does your script do with that to decide whether to solve or generate?

**Learner:** well it checks if it is an s it solves, if it is a g it will generate

**Summit:** ⟦1/8⟧ Good. Write that out — what does that block look like at the bottom of your file?

**Learner:**
```
command = sys.argv[1]
if command == "-s":
    command = solve
else if command == "-g":
    command = generate
else:
    command = error
```

**Summit:** ⟦1/8⟧ Close — two things. `else if` isn't valid Python syntax, that's `elif`. Fix that.

More importantly: `command = solve` doesn't actually *call* solve. And solve needs something to work with. What does it need passed to it?

**Learner:** it needs to be solve(file)

**Summit:** ⟦1/8⟧ Right. And where does `file` come from?

**Learner:** sys.argv[2]

**Summit:** ⟦1/8⟧ Exactly. Write the corrected block with that in place.

**Learner:**
```
command = sys.argv[1]
if command == "-s":
    solve(sys.argv[2])
else if command == "-g":
    generate(sys.argv[3])
else:
    command = error
```

**Summit:** ⟦1/8⟧ Two things: `else if` still needs to be `elif`. And generate takes three arguments — width, height, and filename. Where do those sit in `sys.argv`?

**Learner:** I can't remember where they sit and noted on elif

**Summit:** ⟦1/8⟧ The command looks like this: `python3 maze_solver.py -g width height maze_file`

So `sys.argv[0]` is the script name. Walk me through what sits at indices 1, 2, 3, and 4.

**Learner:** ok so yeah to get width height and maze you would do sys.argv[] at 3, 4, and 1

**Summit:** ⟦1/8⟧ `sys.argv[1]` is already `-g`. Try again — what's at index 2?

**Learner:** or I mean 3, 4, and 5

**Summit:** ⟦1/8⟧ `sys.argv[0]` is the script, `sys.argv[1]` is `-g` — so what's at index 2?

**Learner:** file

**Summit:** ⟦1/8⟧ The command is: `python3 maze_solver.py -g width height maze_file`

Index 0 is `maze_solver.py`, index 1 is `-g`. So index 2 is width, 3 is height, 4 is the file. Write the generate call with those.

**Learner:** oh yeah generate(sys.arv[2], sys.arv[3], sys.arv[4])

**Summit:** ⟦1/8⟧ Right logic — just a typo: `sys.arv` should be `sys.argv`. One more thing: the spec says invalid args should print a usage message. What should your `else` branch actually do?

**Learner:** print, not store a value

**Summit:** ⟦1/8⟧ What should it print?

**Learner:** I can't remember

**Summit:** ⟦1/8⟧ The spec tells you exactly. It says the message must contain `Usage:` followed by each flag with its inputs. Write that print statement.

**Learner:** I don't get it

**Summit:** ⟦1/8⟧ From the spec: `Usage: python3 maze_solver.py [-s maze_file] [-g width height maze_file]`

That's the exact format. Write the print statement.

**Learner:** well you jsut print that

**Summit:** ⟦1/8⟧ Exactly. Put the whole block together now — clean version with the usage print and the typos fixed.

**Learner:** i don't want to. I get it. Move on

**Summit:** ⟦2/8⟧ Fair. Next piece — the maze file is a `.txt` full of characters like `#`, `S`, `E`, space, and `.`. How do you get that into memory as something your code can actually work with?

**Learner:** you put it into an array of chars

**Summit:** ⟦2/8⟧ What does that look like structurally — the maze is 2D, so how does the array reflect that?

**Learner:** each element in the array is a row and each element in the row is a column

**Summit:** ⟦2/8⟧ Right. So how do you actually build that from the file — walk me through the reading step.

**Learner:** well you read from left to right top to bottom and you add that element into the first element of the array and then once you get to the next line, you iterate up to the next element in the array

**Summit:** ⟦2/8⟧ Good. Write that as Python — open the file and build the 2D list.

**Learner:** I can't remember the exact python. I need some hlep

**Summit:** ⟦2/8⟧ You open a file with `open(filename, 'r')`. From there, how do you get each line out of it?

**Learner:** lines = filename.readlines()

**Summit:** ⟦2/8⟧ Almost — `filename` is a string. What variable holds the actual file object you can call `.readlines()` on?

**Learner:** the open? so I would have had to store file = open(filename, 'r')

and then do lines = file.readlines(0

**Summit:** ⟦2/8⟧ Exactly. Now `lines` is a list of strings like `"#######\n"`. What do you need to do to each line to turn it into a list of characters for your grid?

**Learner:** loop through each char and append it to the array

**Summit:** ⟦2/8⟧ Before you loop through chars — what's on the end of each line that you need to get rid of?

**Learner:** the /n

**Summit:** ⟦2/8⟧ Right. How do you strip it?

**Learner:** .strip(\n)

**Summit:** ⟦2/8⟧ Almost — it needs quotes: `.strip('\n')` or just `.strip()`. Now write the full read function — open file, read lines, strip each one, and turn it into the 2D list.

**Learner:**
```
maze = [[]]
file = open(filename, 'r')
lines = file.readlines()
for line in lines:
   line.strip()
   for char in line:
          maze[row][col] = char
```

**Summit:** ⟦2/8⟧ Two things. `line.strip()` doesn't modify `line` in place — what do you need to do to actually capture the stripped version?

And instead of tracking `row` and `col` manually, there's a simpler way to turn a string into a list of characters and append it as a row. What's that?

**Learner:** oh you have to store that as the new variable. I'm not sure

**Summit:** ⟦2/8⟧ `list("abc")` gives you `['a', 'b', 'c']`. How would you use that here?

**Learner:** oh, just maze[row] = list(line)

**Summit:** ⟦2/8⟧ Right idea — but you'd need to track `row` and pre-size the list. There's a simpler move: instead of indexing, just `append` each row. Write it that way.

**Learner:** maze.append(list(line))

**Summit:** ⟦2/8⟧ Exactly. Put the whole read function together cleanly now.

**Learner:** It takes too long. Don't make me put it all together again

**Summit:** ⟦3/8⟧ Got it. Next: once the grid is in memory, your solver needs to find `S`. How does your code locate it?

**Learner:** it searches every space in a loop and checks if it is S and saves position if so

**Summit:** ⟦3/8⟧ Write that as Python — return the `(x, y)` coordinates when you find it.

**Learner:**
```
for row in maze:
    for col in row:
          if col == "S":
               sRow = row
               sCol = col
```

**Summit:** ⟦3/8⟧ You're storing `sRow = row` but `row` is a list, not an index. You need the actual index numbers. How do you loop with access to the index in Python?

**Learner:** I could create a counter

**Summit:** ⟦3/8⟧ Or use `enumerate` — do you know how that works?

**Learner:** no

**Summit:** ⟦3/8⟧ `enumerate(row)` gives you both the index and the value at the same time. Like this:

```python
for i, val in enumerate(row):
```

`i` is the index, `val` is the character. Use that to rewrite your search.

**Learner:**
```
for r, row in enumerate(maze):
    for c, col in enumerate(row):
          if col == "S":
               sRow = r
               sCol = c
```

**Summit:** ⟦3/8⟧ Good. What does the function return?

**Learner:** what function

**Summit:** ⟦3/8⟧ The one that finds `S` — what does it hand back to the caller?

**Learner:** the location it returns the row and col

**Summit:** ⟦3/8⟧ Write the return statement.

**Learner:** return r, c

**Summit:** ⟦4/8⟧ Good. Now the solver itself. Your function gets called with the current `(x, y)` position. What's the very first thing it needs to check?

**Learner:** in bounds

**Summit:** ⟦4/8⟧ The outer walls are always `#`, so bounds are handled by that. What does the function check about the *value* at `(x, y)`?

**Learner:** if it is a wall or space

**Summit:** ⟦4/8⟧ Walk me through each possible value — `E`, `#`, `.`, `S`, and space — and what the function does for each one.

**Learner:** if E then the solution is found and prints. If wall then it moves to next spot, if . then it moves to next spot, if S then it looks for nextt spot, if space then it moves there

**Summit:** ⟦4/8⟧ Good. But this is a recursive function — it doesn't print or "move." It *returns* something. What does it return for `E`, and what does it return for `#` or `.`?

**Learner:** returns the solution for E, returns null for wall, and .

**Summit:** ⟦4/8⟧ In Python terms — returns `True` for `E`, returns `False` for `#` or `.`. Now what happens in the space case — what does the function do *before* it recurses?

**Learner:** it calls the solve function again

**Summit:** ⟦4/8⟧ Before it calls itself — what does it do to the cell first?

**Learner:** it marks with a dot

**Summit:** ⟦4/8⟧ Right. And after it marks, it recurses in four directions. If one of them returns `True`, what does it do?

**Learner:** return True

**Summit:** ⟦4/8⟧ And if *all four* return `False`?

**Learner:** then it is unsolvable and returns an error

**Summit:** ⟦4/8⟧ Not quite — that's only true if you're back at the very top of the call stack. From inside the recursion, if all four directions fail, what does the function do to the cell before returning `False`?

**Learner:** erases the dot

**Summit:** ⟦4/8⟧ Exactly — that's the backtrack step. Write the full recursive solve function now.

**Learner:**
```
def solve(x,y):
     spot = maze[x][y]
     if spot == "#" || spot == ".":
         return False
     elif spot == "E":
```

**Summit:** ⟦4/8⟧ Good start — one thing: Python uses `or`, not `||`. Keep going from `elif spot == "E":`.

**Learner:**
```
return True

else:
      if (solve(x+1, y) or solve(x,y+1) or solve(x-1,y) or solve(x, y-1)):
          return True
      else:
          return False
```

**Summit:** ⟦4/8⟧ Two things missing. Before you recurse, you need to mark the cell. And if all four directions fail, you need to unmark it before returning `False`. Where do those two lines go?

**Learner:** after the first else you say spot = "." and after the second else you say spot = " "

**Summit:** ⟦4/8⟧ Close — but `spot` is a local variable. Changing it doesn't change the grid. How do you actually write back to the maze?

**Learner:** oh you say maze[x][y]

**Summit:** ⟦4/8⟧ Right. Also — one more thing. The spec says the direction order must be East, West, South, North. What does that mean for `x` and `y`? Which direction is each?

**Learner:** oh I did east, south, west, norht

**Summit:** ⟦4/8⟧ Right — fix the order: East (`x+1`), West (`x-1`), South (`y+1`), North (`y-1`). Write the corrected recurse line.

**Learner:** no move one

**Summit:** ⟦5/8⟧ Good. After recursion finishes — two outcomes. Success: what do you print?

**Learner:** the solution. Don't tell me to show what prints

**Summit:** ⟦5/8⟧ What's the exact string the spec requires on the first line of output?

**Learner:** idk

**Summit:** ⟦5/8⟧ From the spec: `Success! The path is as follows:` — then the grid row by row. What does the no-solution print look like?

**Learner:** idk

**Summit:** ⟦5/8⟧ The spec says: print a message starting with `Error` containing the words `no solution`. Write both print statements.

**Learner:** no move on

**Summit:** ⟦6/8⟧ Generator. You get `width`, `height`, and `filename`. First thing — if width or height is even, what do you do?

**Learner:** you round to the next odd

**Summit:** ⟦6/8⟧ How do you check and fix that in Python?

**Learner:** if %2 == 0 then it is even. So if it is then you set it +1

**Summit:** ⟦6/8⟧ Good. After rounding, what's the minimum size check?

**Learner:** it has to at least be 3 x 5

**Summit:** ⟦6/8⟧ Write the condition — when do you print the error?

**Learner:**
```
if width not > 4 or height not > 2:
   print("ERROR")
```

**Summit:** ⟦6/8⟧ Almost — minimum is width ≥ 3 AND height ≥ 5. So the error fires when width < 3 *or* height < 5. Fix the condition.

**Learner:** well this would work too right? But yes it would be if width < 3 or height < 5:
print errro

**Summit:** ⟦6/8⟧ No — `not > 4` means `≤ 4`, which would incorrectly reject width=3, which is valid. `width < 3 or height < 5` is correct. Now — after the size check passes, how do you initialize the grid?

**Learner:** not sure

**Summit:** ⟦6/8⟧ You start with a grid full of walls. What does every cell start as?

**Learner:** #

**Summit:** ⟦6/8⟧ Right. How do you build a grid of `#` characters with the right dimensions in Python?

**Learner:** well you would keep adding to the array in a loop

**Summit:** ⟦6/8⟧ Write it out.

**Learner:**
```
for y in range(height):
    for x in range(width):
          maze[y][x] = "#"
```

**Summit:** ⟦6/8⟧ Same issue as the read function — you can't index into a list that doesn't exist yet. How do you build each row and append it?

**Learner:** not sure

**Summit:** ⟦6/8⟧ Each row is a list of `#` repeated `width` times. In Python: `['#'] * width`. How do you use that inside your loop?

**Learner:**
```
for y in range(height):
     maze[y] = ['#'] * width
```

**Summit:** ⟦6/8⟧ Still indexing into `maze` before it has anything. Use `append` instead.

**Learner:**
```
for y in range(height):
     maze.append(['#'] * width)
```

**Summit:** ⟦7/8⟧ Good. Now the carver. It starts at `(1, 1)`. What's the very first thing it does to that cell?

**Learner:** idk

**Summit:** ⟦7/8⟧ Think back to the solve function — when the solver visits a cell, it marks it. What does the carver do to a cell when it visits it?

**Learner:** it marks it S

**Summit:** ⟦7/8⟧ Not quite — `S` gets placed after carving is done. While carving, what does a visited cell become?

**Learner:** a space

**Summit:** ⟦7/8⟧ Right. So `maze[y][x] = ' '`. After marking, it builds a directions list — what's in it, and in what order?

**Learner:** then it gets x +1, y      x-1, y         x, y+1,      x,y-1

**Summit:** ⟦7/8⟧ Right — but remember those are stored as direction *deltas*, not coordinates. The spec says to store them as a list. And then what happens to that list before you loop through it?

**Learner:** not sure

**Summit:** ⟦7/8⟧ The spec says to use `random.shuffle()` on it. So the list gets shuffled before you iterate. Now — the key difference from the solver: how far do you move in each direction?

**Learner:** 2 spaces

**Summit:** ⟦7/8⟧ Right. So new position is `(x + 2*dx, y + 2*dy)`. What are the two conditions that have to be true before you carve that direction?

**Learner:** the new position must be in bounds and it must not be a space

**Summit:** ⟦7/8⟧ Right — it must still be `#` (unvisited). When those conditions pass, what's the step you can't skip before recursing?

**Learner:** marking it as a space

**Summit:** ⟦7/8⟧ Not just the new cell — what about the cell *between* your current position and the new position?

**Learner:** that one should be a space

**Summit:** ⟦7/8⟧ Exactly — that's the intermediate cell at `(x + dx, y + dy)`. You carve it open first, then recurse to the new position. Write the full carve function now.

**Learner:** idk how

**Summit:** ⟦7/8⟧ Build it piece by piece. You've got all the parts. Start with the function signature and the first line — mark the current cell.

**Learner:**
```
def carve(x, dx, y, dy):
      if (maze[x+dx][y+dy] == "#"):
          maze(intermediate) = " "
```

**Summit:** ⟦7/8⟧ The deltas don't belong in the signature — the function just takes the current position `(x, y)`. The directions are defined *inside* the function. Fix the signature, and add the first line that marks the current cell.

**Learner:**
```
def carve(x, y):
    maze[y][x] = " "
```

**Summit:** ⟦7/8⟧ Good. Now define the directions list and shuffle it.

**Learner:**
```
directions = [(x+1,y),(x-1,y),(x,y-1),(x,y+1)]
directions.shuffle()
```

**Summit:** ⟦7/8⟧ Two things: the list should hold *deltas* — `(1,0)`, `(-1,0)` etc. — not coordinates. And `random.shuffle(directions)`, not `directions.shuffle()`. Fix both.

**Learner:**
```
directions = [(1,0), (-1,0), (0,1), (0,-1)]
random.shuffle(directions)
```

**Summit:** ⟦7/8⟧ Now the loop — for each direction, calculate the new position two units away and the intermediate one unit away, check the conditions, and carve.

**Learner:** for direction in directions:
  but idk how to go two in each direction without knowing + or - and without writing a million if statements

**Summit:** ⟦7/8⟧ That's exactly why the deltas are stored as tuples. If direction is `(dx, dy)`, how do you pull `dx` and `dy` out of it?

**Learner:** direction[0] is dx

**Summit:** ⟦7/8⟧ Right — `direction[0]` is `dx`, `direction[1]` is `dy`. So new position is `(x + 2*dx, y + 2*dy)`. Write the loop body from there.

**Learner:**
```
oh yes for d in directions:
        if maze[y+d[1]*2][x + d[0]*2] == "#":
            maze[y+d[1][x + d[0]] = " "
```

**Summit:** ⟦7/8⟧ Good logic — fix the syntax on the intermediate: `maze[y + d[1]][x + d[0]] = ' '`. Then what are the two lines that come after that?

**Learner:** carve((y+d[1],x + d[0])

**Summit:** ⟦7/8⟧ The recursive call should go to the *new* position — two units away, not one. Fix that.

**Learner:** carve(y+d[1]*2,x + d[0]*2)

**Summit:** ⟦8/8⟧ Good. After carving finishes, two things left: place `S` and `E`, then write the grid to the file. Where does `S` go?

**Learner:** maze[1][1]= "S"
where does E go?

**Summit:** ⟦8/8⟧ Bottom right corner, inside the outer wall. What are those coordinates?

**Learner:** maze[height-2][width-2] = "E"

**Summit:** ⟦8/8⟧ Exactly. Now write the grid to the output file — how do you do that?

**Learner:** idk

**Summit:** ⟦8/8⟧ Each row in your grid is a list of characters. To write it as a line, you need to join them into a string first. How would you do that for one row?

**Learner:** .tostring()?

**Summit:** ⟦8/8⟧ Python uses `''.join(row)`. Now write the loop that writes every row to the file.

**Learner:**
```
for row in maze:
    file.join(row
```

**Summit:** ⟦8/8⟧ `join` belongs on the string, not the file. You need to write the joined string to the file. What's the write method?

**Learner:** .write()

**Summit:** ⟦8/8⟧ Right. Put it together — open the file for writing and write each row.

**Learner:**
```
file = open(filename, 'w')
for row in maze:
     file.write(
```

**Summit:** ⟦8/8⟧ Finish that line.

**Learner:**
```
file = open(filename, 'w')

string = ""
for row in maze:
     file.write(string.join(row))
```

**Summit:** ⟦8/8⟧ That works — `''.join(row)` is cleaner but same result. One thing missing: what goes at the end of each line you write?

**Learner:** \n

**Summit:** ⟦8/8⟧ Exactly — `file.write(''.join(row) + '\n')`.

You've now built the whole thing. Let's settle the bet from the start of the session. You came in saying the trickiest part was "knowing when to turn around and where to branch." Now that you've built it — was that right? What's the actual mechanism that handles that?

**Learner:** idk if that was the hardest part. Basically you just have to see if something returns False then you have to erase the dot and move back

**Summit:** ⟦8/8⟧ That's the whole backtrack mechanic in one sentence — and it's exactly right. The "knowing when" isn't a decision the function makes; it falls out automatically from the return value propagating up the call stack.

Time for one last problem — no help from me on this one.

---

**You've just inherited a codebase.** The previous dev wrote a recursive file-system searcher: given a folder, it finds a file by name. It works, but there's a bug — when it doesn't find the file in a subfolder, it keeps searching other branches even though the subfolder is already "marked" as visited in a set. Sometimes it returns the wrong path. Sometimes it returns nothing even when the file exists.

Describe how you'd fix it using the same backtracking pattern you built today. Write pseudocode for the corrected recursive function.

Your answer must include:
- The base cases and what each returns
- Where the "mark" and "unmark" steps go and why
- How success propagates back up without continuing to search

---

*(End of persisted transcript. The learner's answer to the transfer problem and the resulting score
of 42 followed.)*
