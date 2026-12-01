# CS 111 - Practice: Team Roster
#
# Write a small console app that keeps a sports team's roster.
# Each player has a name and a jersey number.
#
# Rules:
#   - The roster is a dict from jersey number (int) to player name (str).
#   - Jersey numbers are whole numbers from 0 to 99.
#   - Two players can't share a jersey number.
#   - Names are stored with extra spaces trimmed off the ends.
#   - Do not use input() or print() inside the four functions below.
#     Only main() talks to the user.
#
# Run the tests with:  python test_roster.py


def add_player(roster, number, name):
    """Add a player. Return True if added, False if the number is taken,
    out of range, or the name is blank."""
    pass


def remove_player(roster, number):
    """Remove the player wearing this number. Return their name,
    or None if nobody wears it."""
    pass


def find_number(roster, name):
    """Return the jersey number for this name (ignore upper/lower case),
    or None if the name is not on the roster."""
    pass


def roster_lines(roster):
    """Return a list of lines like '7 - Ana', sorted by jersey number."""
    pass


def main():
    roster = {}
    # Menu: (a)dd, (r)emove, (f)ind, (s)how, (q)uit
    pass


if __name__ == "__main__":
    main()
