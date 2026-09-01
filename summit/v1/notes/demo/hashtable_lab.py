"""
Lab 6 — Build a hash table
Intro programming, second half of the term.

You have had lists, loops, functions and recursion. You have not had classes
(the one below is written for you) and you have not had big-O notation beyond an
informal "fast" and "slow".

Read the whole file before you write anything. The comments marked QUESTION are
not rhetorical -- you will be asked about them.

Submit: this file, with every TODO implemented and every QUESTION answered in a
comment underneath it.
"""


# ---------------------------------------------------------------------------
# Part 0 -- the thing a hash table replaces
# ---------------------------------------------------------------------------
# This works. It is also slow in a specific way: to find the last record you
# walk past every earlier one. With three records nobody notices. With three
# hundred thousand, every single lookup walks three hundred thousand entries.

def find_by_id(records, target):
    for student_id, name in records:
        if student_id == target:
            return name
    return None


# QUESTION 0. A dictionary does not search for the answer. Say, in one sentence,
# what it does instead.


# ---------------------------------------------------------------------------
# Part 1 -- hashing
# ---------------------------------------------------------------------------

def naive_hash(key, table_size):
    """Turn a string key into a slot index in [0, table_size)."""
    total = 0
    for character in key:
        total = total + ord(character)
    return total % table_size


# QUESTION 1. Two properties matter here, and most people only remember the
# first:
#
#   (a) DETERMINISTIC -- the same key must always give the same slot.
#   (b) SPREAD OUT    -- different keys should land in different slots as often
#                        as possible.
#
# naive_hash satisfies (a). It is mediocre at (b). Give two different keys that
# it sends to the same slot, and say which property that violates.
#
# TODO 1. Rewrite naive_hash so that "abc" and "cba" land in different slots.
#         Explain in a comment which property your change improves.


# ---------------------------------------------------------------------------
# Part 2 -- collisions
# ---------------------------------------------------------------------------
# Two different keys landing in the same slot is a COLLISION. Collisions are not
# an error to be avoided. With more possible keys than slots they are guaranteed.
# The design question is only what to do when one happens.

class ChainedTable:
    """Collision strategy: every slot holds a list of (key, value) pairs."""

    def __init__(self, size=8):
        self.size = size
        self.slots = [[] for _ in range(size)]

    def put(self, key, value):
        index = naive_hash(key, self.size)
        bucket = self.slots[index]
        for position, (existing_key, _) in enumerate(bucket):
            if existing_key == key:
                bucket[position] = (key, value)
                return
        bucket.append((key, value))

    def get(self, key):
        index = naive_hash(key, self.size)
        for existing_key, value in self.slots[index]:
            if existing_key == key:
                return value
        raise KeyError(key)


# QUESTION 2. Look at what put() does BEFORE it appends: it scans the bucket for
# an existing key and overwrites it in place. Delete that loop and describe
# exactly what breaks -- not "it would be wrong", but what a caller would see
# happen. Be specific about which of the two entries get() would return.
#
# TODO 2. Add a method get_or_default(self, key, default) that returns default
#         instead of raising when the key is absent. State what must be true
#         about your bucket scan for it to be correct.


def probe_for_slot(slots, key, size):
    """Collision strategy: walk forward to the next free slot (open addressing)."""
    index = naive_hash(key, size)
    while slots[index] is not None and slots[index][0] != key:
        index = (index + 1) % size
    return index


# QUESTION 3. The `% size` is doing real work here. Say what goes wrong without
# it.
#
# TODO 3. Trace probe_for_slot by hand on a table of size 4 that already holds
#         keys in slots 1 and 2, inserting a key that hashes to slot 1. Write
#         the slot it lands in as a comment. Do not run the code to find out.


# ---------------------------------------------------------------------------
# Part 3 -- why we call this "constant time"
# ---------------------------------------------------------------------------
# If the hash function spreads keys well and the table is not too full, each
# bucket holds roughly one item, so a lookup does a fixed amount of work no
# matter how many items the table holds.
#
# "Constant time" does not mean instant and it does not mean fast. It means
# INDEPENDENT OF THE NUMBER OF ITEMS. The claim has conditions, and both of them
# can fail.

LOAD_FACTOR_LIMIT = 0.75


def needs_resize(item_count, table_size):
    return item_count / table_size > LOAD_FACTOR_LIMIT


def resize(old_slots, new_size):
    new_slots = [[] for _ in range(new_size)]
    for bucket in old_slots:
        for key, value in bucket:
            index = naive_hash(key, new_size)
            new_slots[index].append((key, value))
    return new_slots


# QUESTION 4. Name the two ways the constant-time claim fails. For the first
# one, say what ChainedTable degrades into -- and note that it has not stopped
# WORKING, it has stopped being FAST.
#
# QUESTION 5. resize() re-hashes every key rather than copying entries into the
# same slot positions. Explain why copying would be wrong. The answer is one
# line and it is visible in the code above.
#
# QUESTION 6. A student says: "dictionary lookup is constant time, so a program
# that does one lookup per item in a list of n items also runs in constant
# time." Find the error.


# ---------------------------------------------------------------------------
# Part 4 -- what may be used as a key
# ---------------------------------------------------------------------------

good = {("row", 3): "value"}
# bad = {["row", 3]: "value"}      # TypeError: unhashable type: 'list'


# QUESTION 7. A key must be hashable, which in practice means immutable. Tie
# this back to property (a) in Part 1: if you used a list as a key and then
# mutated it, what happens to the value already stored under it? Why is that
# worse than losing it outright?


if __name__ == "__main__":
    table = ChainedTable(size=4)
    table.put("s104", "Ana")
    table.put("s217", "Ben")
    table.put("s104", "Ana Maria")
    print(table.get("s104"))
    print(table.slots)
