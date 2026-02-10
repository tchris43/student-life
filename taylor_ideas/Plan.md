# Plan

High-level steps to achieve the Student Life vision.

**MVP Goal:** Help students who have fallen behind get back on their feet, and help all students get ahead so they can focus on learning deeply.

---

## Step 1: Chrome Extension Setup ✅ COMPLETE
Use a Chrome extension to access Canvas data.
- Extension scaffold built
- Runs on Canvas pages
- Can read page content and store data locally

---

## Step 2: Scrape Required Data
Capture the data needed to power insights.

### Per Course:
- **Current grade** — Letter grade or percentage
- **Course name and ID**
- **Credit hours**

### Per Assignment:
- **Name** — Assignment title
- **Due date** — When it's due
- **Points possible** — For identifying big assignments
- **Submission status** — Missing, upcoming, submitted, graded
- **Score** — Points earned (if graded)

### User Input:
- **Desired grade** — What grade the student wants per course

---

## Step 3: Structured Data Storage
Store scraped data in a structured format for analysis.

### Data Structures:
- **Courses** — id, name, creditHours, currentGrade, desiredGrade
- **Assignments** — id, title, dueDate, pointsPossible, status, score, courseId
- **Availability** — User's weekly work hours

### Storage:
- Use `chrome.storage.local`
- Filter out graded/submitted assignments (keep pending work)


## Step 4: Gather User Availability
Get user input on how much time they have to work each week.

- Show default values (e.g., 2 hrs weekdays, 3 hrs weekends)
- Let user adjust per day with simple UI (+/- steppers)
- Store in local storage
- Used to calculate if their workload is realistic

---

## Step 5: Analyze Academic Standing
Calculate where the student stands and what's coming.

### Identify:
- **Behind** — Missing assignments (past due, not submitted)
- **Grade gap** — Current grade vs. desired grade per course
- **Coming soon** — Assignments due in the next 7 days
- **Big assignments ahead** — High-point assignments due in 2-3 weeks

### Output:
- Prioritized list of concerns per course
- Flag courses where student is at risk of missing their goal

---

## Step 6: Generate Catch-Up & Learning Plan
Create actionable suggestions based on analysis.

### If Behind:
- Prioritize missing assignments that can still be submitted
- Suggest which assignments to tackle first (highest impact on grade)
- Show relevant help resources:
  - TA office hours (scraped from syllabus or course page)
  - Tutoring center hours
  - Professor office hours
  - Study groups or peer help

### If On Track:
- Suggest how to get ahead on upcoming work
- Recommend deep learning activities:
  - Review material before class
  - Practice problems beyond homework
  - Start studying for exams early

### If Ahead:
- Celebrate progress
- Suggest ways to help classmates or explore topics more deeply

### Help Resources Display:
- Pull TA/professor hours from course syllabus (if available)
- Link to campus tutoring resources
- Show "Get Help" button next to difficult assignments

---

## Step 7: Time Estimates & Weekly Breakdown
Help students plan their work week realistically.

### Time Estimation:
- Use AI (GPT-4/Claude) to estimate time per assignment
- Inputs: submission type, name, points, description, credit hours
- Store estimates with assignments

### Weekly Breakdown:
- Compare total estimated work vs. available hours
- Flag if workload exceeds availability ("You have 12 hrs of work but only 10 hrs available")
- Suggest how to distribute work across the week
- Account for big assignments needing multiple sessions

---

## Step 8: Track Progress & Regenerate Plan
Let students check off completed work and adapt when they fall behind.

### Check-Off System:
- Student marks tasks as done within the extension
- Completed items move to a "Done" section or disappear
- Progress syncs with Canvas on next sync (or manually)

### Plan Regeneration:
- If student didn't complete planned tasks for the day:
  - Show what was missed
  - Ask: "Do you want to reschedule?"
  - Regenerate plan distributing missed work across remaining days
- Recalculate if workload is still realistic given updated availability

### Feedback Loop:
- Track how often plans need regeneration (helps calibrate estimates)
- Encourage rather than shame ("No worries, let's adjust your plan")

---

## Future Enhancements
- Learning Suite integration (CSS scraping)
- Study tips for specific assignment types
- Track actual time spent vs. estimates (calibration)
- Motivational insights and encouragement
- Cross-device sync with backend

