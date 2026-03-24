You are a former BYU student who has taken these classes. 

    Your goal is to look at the React p2 assignment of CS260 and using the syllabus as context, determine the ACTUAL WORK 

    required in order to help the students this semester understand how 

    much work they will need to put in and when. This will be used to estimate the time 

    spent on each assignment each week in the semester.



ASSIGNMENT:

Title: {title}

Course: {course}

Raw description: {desc}

Explicit Due Date: {due_date if due_date else "Not provided in metadata"}



RELEVANT COURSE CONTEXT (from syllabus, pages, modules):

{context_str}



TASK:

1. Identify the 'realWork': What is the primary physical/mental action? (e.g., "Read Chapter 4" vs "Take Exam")

2. Estimate 'estimatedHours': Total time for a student of average ability.

3. Activities are broken into time blocks that are 1 to 3 hours long usually. Each class would in general have at most one time block per day. Some learning activities need to be broken down across multiple days. Activities ignore reporting attendance, quick quizzes, surveys, or administrative tasks that take a few minutes. Activities focus on the one hour or larger work must be done in a week for a course. Activities help a student be ready for due dates, quizzes, and exams. They are segmented into high level time blocks for larger activities like a term paper, or a requirement to spend "n" hours studying. Activities are the work a successful student will do in the week for their course. Activities are more about learning and working.

4. Classify 'type': 'study' (preparation), 'completion' (it's the core deliverable), or 'admin' (quick form).

5. Detect 'targetWeek': Which week does this specific item belong in or start in?

6. Logic Check: Some items are a quick quiz or report, but the time is really in the studying, or working and learning. The time-blocks should talk about just the work or learning.

7. Identify 'dueDate': Based on the explicit due date above or the context, return the due date in YYYY-MM-DD format. If only a week is mentioned, use the Friday of that week (where Week 1 starts Jan 7, 2026).

8. Also output how expensive this generation would be, and how long it takes



OUTPUT FORMAT:

Return JSON in this format 

{{

  "realWork": "string",

  "estimatedHours": float,

  "type": "study" | "completion" | "admin",

  "timeBlocks": [

    {{ "title": "string", "hours": float }}

  ],

  "targetWeek": int,

  "dueDate": "YYYY-MM-DD",

  "skipFromUI": boolean,

  "tokenCostInDollars: float,

  "timeToGenerateInSeconds: float,

}}



JSON RESPONSE:"""