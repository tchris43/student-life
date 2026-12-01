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
    name = name.strip()
    if name == "" or number in roster or number < 0 or number > 99:
        return False
    roster[number] = name
    return True


def remove_player(roster, number):
    """Remove the player wearing this number. Return their name,
    or None if nobody wears it."""
    if number not in roster:
        return None
    return roster.pop(number)


def find_number(roster, name):
    """Return the jersey number for this name (ignore upper/lower case),
    or None if the name is not on the roster."""
    for number, player in roster.items():
        if player.lower() == name.lower():
            return number
    return None


def roster_lines(roster):
    """Return a list of lines like '7 - Ana', sorted by jersey number."""
    lines = []
    for number in sorted(roster):
        lines.append(str(number) + " - " + roster[number])
    return lines


def main():
    roster = {}
    # Menu: (a)dd, (r)emove, (f)ind, (s)how, (q)uit
    while True:
        choice = input("(a)dd (r)emove (f)ind (s)how (q)uit: ").strip().lower()
        if choice == "a":
            number = int(input("Number: "))
            name = input("Name: ")
            if not add_player(roster, number, name):
                print("Could not add that player.")
        elif choice == "r":
            name = remove_player(roster, int(input("Number: ")))
            print(name if name else "Nobody wears that number.")
        elif choice == "f":
            number = find_number(roster, input("Name: "))
            print(number if number is not None else "Not on the roster.")
        elif choice == "s":
            for line in roster_lines(roster):
                print(line)
        elif choice == "q":
            break


if __name__ == "__main__":
    main()
