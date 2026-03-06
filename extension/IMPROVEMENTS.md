# UpShift — Improvement Notes

## Estimation Accuracy (High Priority)
- **Estimates are inflated** — rubric context causes the model to over-estimate. Schedule looks like 8+ hrs/day.
- Try lower temperature (0.1 instead of 0.2)
- Add calibration prompt: "Assume moderately experienced student. Most assignments take 30-60% of max time."
- Post-estimation 0.7x global scaling factor
- Daily hour cap in scheduler (~4-5 hrs/day, spread overflow to earlier days)
- User-adjustable difficulty slider: "How fast do you work?" (1x, 1.5x, 2x)

## UI Polish
- Show course names in sidebar items
- Color-code sidebar items by course
- Handle courses with 0 assignments gracefully
- Week nav should show date range in header ("Mar 3 – Mar 8")
- Week nav arrows could use keyboard shortcuts (← →)

## Future Features
- Completion tracking (mark tasks done, persist in storage)
- Export schedule to Google Calendar / .ics
- Multi-week overview / semester heatmap
- Dark/light theme toggle
