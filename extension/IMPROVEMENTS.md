# UX Improvements

1. **Class Visibility**: Assignments need to clearly display which class they belong to within the planner grid.
2. **Consistent Course Colors**: Color theming must be strictly by class, not assignment, and stay consistent across weeks (e.g., using a hash of the course name instead of order of appearance).
3. **Time Block Grouping**: Time blocks that belong to the same assignment should have an identical main title, with a specific subtitle indicating the block (e.g., "Part 1 of 3").
4. **Midnight Due Date Fix**: Assignments due at 11:59 PM or exactly at midnight should correctly display as due on the prior day at 11:59 PM rather than rolling over to the next day due to timezone or exact midnight parsing.
5. **Task Numbering**: Each task within a day should be clearly numbered to provide an easy reference.
6. **Cross-Week Block Visibility (Popup)**: Clicking on a task should open a small popup or modal displaying a quick schedule of all time blocks for that specific assignment, making it easy to see if earlier/later blocks are scheduled in different weeks.
7. **Course Toggles**: A sidebar section with minimalist toggle chips allows users to filter/hide specific courses from the active calendar view to reduce clutter.
8. **Condensed Task Cards**: Task cards should prioritize a tight, single-line format for Name, Subname, and Time. A dropdown expand button reveals extra metadata (Course, Due Date, Fragment paths).
9. **Course Icons:** Each unique course corresponds deterministically to a particular emoji icon to differentiate similar visual accent colors.
10. **Sidebar Organization**: Reduced padding on the Classes filter box. Removed the 'Coming Up' section entirely. The 'This Week' list is now compartmentalized and grouped distinctly by Course Name rather than a flat chronological list.
