"""
Test the backward scheduling algorithm.
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))

from datetime import datetime
from schedule_engine import _schedule_assignment_backward, _skip_sundays_backward, generate_blueprint


def test_single_block():
    """Single block should land on the day before the due date."""
    # Due Friday March 13
    due = datetime(2026, 3, 13)
    dates = _schedule_assignment_backward(due, 1)
    assert len(dates) == 1
    assert dates[0] == datetime(2026, 3, 12), f"Expected Thu Mar 12, got {dates[0]}"
    print("✅ test_single_block passed")


def test_two_blocks():
    """Two blocks: both fit before buffer kicks in."""
    # Due Friday March 13
    due = datetime(2026, 3, 13)
    dates = _schedule_assignment_backward(due, 2)
    assert len(dates) == 2
    # Block 2 on Thu Mar 12, Block 1 on Wed Mar 11
    assert dates[1] == datetime(2026, 3, 12), f"Expected Thu Mar 12, got {dates[1]}"
    assert dates[0] == datetime(2026, 3, 11), f"Expected Wed Mar 11, got {dates[0]}"
    print("✅ test_two_blocks passed")


def test_three_blocks_with_buffer():
    """Three blocks: after 2 work days, insert buffer, then 1 more."""
    # Due Friday March 13
    due = datetime(2026, 3, 13)
    dates = _schedule_assignment_backward(due, 3)
    assert len(dates) == 3
    # Working backward from Thu Mar 12:
    #   Thu Mar 12: Block 3 (work day 1)
    #   Wed Mar 11: Block 2 (work day 2 → buffer after this)
    #   Tue Mar 10: BUFFER
    #   Mon Mar  9: Block 1
    assert dates[2] == datetime(2026, 3, 12), f"Expected Thu Mar 12, got {dates[2]}"
    assert dates[1] == datetime(2026, 3, 11), f"Expected Wed Mar 11, got {dates[1]}"
    assert dates[0] == datetime(2026, 3, 9),  f"Expected Mon Mar 9, got {dates[0]}"
    print("✅ test_three_blocks_with_buffer passed")


def test_five_blocks():
    """Five blocks with multiple buffer insertions."""
    # Due Friday March 13
    due = datetime(2026, 3, 13)
    dates = _schedule_assignment_backward(due, 5)
    assert len(dates) == 5
    # Working backward from Thu Mar 12:
    #   Thu Mar 12: Block 5 (work 1)
    #   Wed Mar 11: Block 4 (work 2 → buffer)
    #   Tue Mar 10: BUFFER
    #   Mon Mar  9: Block 3 (work 1)
    #   Sat Mar  7: Block 2 (work 2 → buffer) [Sun Mar 8 skipped]
    #   Fri Mar  6: BUFFER
    #   Thu Mar  5: Block 1
    assert dates[4] == datetime(2026, 3, 12), f"Block 5: expected Mar 12, got {dates[4]}"
    assert dates[3] == datetime(2026, 3, 11), f"Block 4: expected Mar 11, got {dates[3]}"
    assert dates[2] == datetime(2026, 3, 9),  f"Block 3: expected Mar 9, got {dates[2]}"
    assert dates[1] == datetime(2026, 3, 7),  f"Block 2: expected Mar 7, got {dates[1]}"
    assert dates[0] == datetime(2026, 3, 5),  f"Block 1: expected Mar 5, got {dates[0]}"
    print("✅ test_five_blocks passed")


def test_no_sundays():
    """Ensure no blocks are ever placed on a Sunday."""
    # Due Monday March 9 — backward should skip Sunday March 8
    due = datetime(2026, 3, 9)
    dates = _schedule_assignment_backward(due, 3)
    for d in dates:
        assert d.weekday() != 6, f"Block placed on Sunday: {d}"
    print("✅ test_no_sundays passed")


def test_due_date_never_used():
    """The due date itself should never have a block on it (it's the buffer)."""
    due = datetime(2026, 3, 13)
    for n in range(1, 8):
        dates = _schedule_assignment_backward(due, n)
        assert due not in dates, f"Due date was used for {n} blocks"
    print("✅ test_due_date_never_used passed")


def test_generate_blueprint_mock():
    """Test generate_blueprint with mock data."""
    mock_data = [
        {
            "originalTitle": "Quick Quiz",
            "courseName": "CS 101",
            "dueDate": "2026-03-13",
            "estimatedHours": 1.5,
            "type": "completion",
            "timeBlocks": [],
        },
        {
            "originalTitle": "Big Project",
            "courseName": "CS 260",
            "dueDate": "2026-03-13",
            "estimatedHours": 9.0,
            "type": "completion",
            "timeBlocks": [
                {"title": "Research", "hours": 3.0},
                {"title": "Code", "hours": 3.0},
                {"title": "Test & Submit", "hours": 3.0},
            ],
        },
    ]

    bp = generate_blueprint(ref_date=datetime(2026, 3, 8), data=mock_data)

    # Quick Quiz: 1.5h → 1 block → Mar 12
    assert any(
        t["original"] == "Quick Quiz"
        for t in bp.get("2026-03-12", [])
    ), "Quick Quiz should be on Mar 12"

    # Big Project: 3 blocks → Mar 12, Mar 11, Mar 9 (buffer on Mar 10)
    big_project_dates = set()
    for date_str, tasks in bp.items():
        for t in tasks:
            if t["original"] == "Big Project":
                big_project_dates.add(date_str)

    assert "2026-03-12" in big_project_dates, "Big Project block on Mar 12"
    assert "2026-03-11" in big_project_dates, "Big Project block on Mar 11"
    assert "2026-03-09" in big_project_dates, "Big Project block on Mar 9"
    assert "2026-03-10" not in big_project_dates, "Mar 10 should be a buffer"

    print("✅ test_generate_blueprint_mock passed")


if __name__ == "__main__":
    test_single_block()
    test_two_blocks()
    test_three_blocks_with_buffer()
    test_five_blocks()
    test_no_sundays()
    test_due_date_never_used()
    test_generate_blueprint_mock()
    print("\n🎉 All tests passed!")
