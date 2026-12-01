# CS 111 - Practice: Team Roster - tests. Run: python test_roster.py
from roster import add_player, remove_player, find_number, roster_lines

r = {}
assert add_player(r, 7, "Ana") is True
assert add_player(r, 7, "Ben") is False          # number taken
assert add_player(r, 100, "Cy") is False         # out of range
assert add_player(r, -1, "Cy") is False          # out of range
assert add_player(r, 3, "   ") is False          # blank name
assert add_player(r, 12, "  Dee  ") is True
assert r == {7: "Ana", 12: "Dee"}                # name trimmed

assert find_number(r, "ana") == 7                # case ignored
assert find_number(r, "Zed") is None

assert roster_lines(r) == ["7 - Ana", "12 - Dee"]   # sorted by number
assert roster_lines({}) == []

assert remove_player(r, 7) == "Ana"
assert remove_player(r, 7) is None
assert r == {12: "Dee"}

print("All tests passed.")
