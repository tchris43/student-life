import unittest
from datetime import date, timedelta

# Temporary dummy implementation so tests can be written against the expected API
def schedule_assignment(assignment_name, due_date, estimated_hours):
    """
    Given an assignment due date, schedules the work backwards.
    - 1 sitting (<= 2 hours): sits on due date
    - Multiple blocks: buffer day added, due date artificially moved 1 day earlier.
    - Buffer day after every 2 consecutive days of work.
    """
    pass # Implementation goes here in Dark Factory mode

class TestSchedulingAlgorithm(unittest.TestCase):

    def test_single_sitting_assignment(self):
        # "If it can be completed in one sitting, then it can sit on the due date."
        due = date(2026, 3, 10)
        schedule = schedule_assignment("Math HW", due, 2.0)
        
        self.assertEqual(len(schedule), 1)
        self.assertEqual(schedule[0]["date"], due)
        self.assertEqual(schedule[0]["hours"], 2.0)

    def test_multi_block_assignment_adds_buffer(self):
        # "If it has to be broken up... artificially move the due date one day earlier"
        due = date(2026, 3, 10)
        schedule = schedule_assignment("History Essay", due, 4.0)
        
        # 4 hours -> 2 blocks of 2 hours
        self.assertEqual(len(schedule), 2)
        # The latest work day should be Mar 9 (one day before due date) because it triggers the buffer rule
        self.assertEqual(schedule[-1]["date"], date(2026, 3, 9))
        self.assertEqual(schedule[0]["date"], date(2026, 3, 8))

    def test_buffer_day_every_two_days(self):
        # "An assignment that has multiple time blocks can have one time block each day, 
        # but there should be a buffer day after every two days."
        due = date(2026, 3, 15)
        schedule = schedule_assignment("Big Project", due, 6.0)
        
        # 6 hours -> 3 blocks of 2 hours.
        # Latest work block on Mar 14 (due to buffer before due date rule)
        # Next work block on Mar 13.
        # BUFFER DAY on Mar 12.
        # First work block on Mar 11.
        self.assertEqual(len(schedule), 3)
        dates = [block["date"] for block in schedule]
        self.assertIn(date(2026, 3, 14), dates)
        self.assertIn(date(2026, 3, 13), dates)
        self.assertNotIn(date(2026, 3, 12), dates) # Buffer day, no work
        self.assertIn(date(2026, 3, 11), dates)

if __name__ == '__main__':
    unittest.main()
