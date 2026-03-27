window.__PIPELINE_LATEST = {
  "course": "SWELL 139 – Running",
  "timestamp": "2026-03-27T03:33:38.463Z",
  "rawAssignmentCount": 2,
  "preprocessing": {
    "archetype": "balanced",
    "skippedCount": 0,
    "sentToLLMCount": 2,
    "seriesCount": 0,
    "autoSkipped": [],
    "toEstimate": [
      {
        "name": "Attendance",
        "category": "Attendance",
        "points": 28
      },
      {
        "name": "Running Exam",
        "category": "Exams",
        "points": 50
      }
    ],
    "seriesGroups": []
  },
  "prompt": "You are an expert at estimating student workload for university courses.\n\nYour goal is to look at the following batch of 2 assignments for the course \"SWELL 139 – Running\" and, using the syllabus as context, determine the ACTUAL WORK required in order to help the students understand how much work they will need to put in and when.\n\nNOTE: Administrative items (attendance, time logging, lecture placeholders) have already been filtered out. Every assignment below requires real student work.\n\nOUTPUT SCHEMA:\nReturn a JSON array of exactly 2 objects matching this schema:\n{\n  \"assignmentTitle\": \"exact assignment name\",\n  \"realWork\": \"brief description of the actual deliverables\",\n  \"estimatedHours\": 3.0,\n  \"type\": \"completion | study | admin\",\n  \"timeBlocks\": [{ \"title\": \"Assignment 1: Build the app\", \"hours\": 1.5 }],\n  \"skipFromUI\": false\n}\n\nType definitions:\n  - \"completion\": Student must produce and submit a deliverable (code, essay, project, homework).\n  - \"study\": Preparation with no graded deliverable (exam review, practice quiz, reading).\n  - \"admin\": Course logistics (setup, surveys, enrollment tasks).\n\nESTIMATION METHOD (for each assignment, follow these steps in order):\nStep 1 — Identify deliverables: What concrete things must the student produce or submit?\nStep 2a — Check for syllabus-stated hours FIRST. If the syllabus explicitly states how long a category of work should take (e.g., \"3 hours per homework\", \"expect 2 hours of reading per week\"), use that number as the estimate. Do not override it with the anchors below.\nStep 2b — Otherwise, estimate using these anchors for a prepared student — not the fastest possible, not the struggling case:\n  - Micro task (reading check, weekly quiz, simple survey): 0-0.5h. If under 30 minutes, set 'skipFromUI' to true. DO NOT set to true if it's a high-stakes quiz.\n  - Quick task (short writing, simple homework): 0.5-1.5h\n  - Medium task (essay draft, moderate problem set, weekly reading block): 1.5-3h\n  - Large task (research paper, major exam study, large project): 3-5h+ (For exams, cap at 4-5 hours total. For large projects, cap at 10 hours unless the syllabus explicitly requires more.)\n  - Retakeable quizzes: If a quiz is retakeable/unlimited attempts AND its content overlaps with an exam, treat it as \"study\" type (0.5-1h). These function as self-assessment tools, not just a checkbox.\nStep 3 — Sum = estimatedHours (round to nearest 0.5)\nStep 4 — Create timeBlocks: Split the work into logical 1-3 hour chunks.\n  Each block title MUST include the assignment name or identifier (e.g., \"Assignment 1: Draft Section 1\").\n  If the syllabus specifies a fixed duration for this type of work, use that exact duration as a SINGLE block (do not split it).\n  IMPORTANT: The sum of all timeBlock hours MUST equal estimatedHours exactly.\n\nSYLLABUS CONTEXT (course structure, grading, assignment descriptions):\n\n\nASSIGNMENTS TO ESTIMATE:\n\n--- ASSIGNMENT 1: Attendance ---\n\n\n--- ASSIGNMENT 2: Running Exam ---\n\n\nTASK:\nEvaluate each assignment above using the estimation method and return the JSON array described in the output schema.\n",
  "llmResponse": [
    {
      "assignmentTitle": "Attendance",
      "realWork": "Participate in a required running session.",
      "estimatedHours": 1.5,
      "type": "completion",
      "timeBlocks": [
        {
          "title": "Attendance: Running Session",
          "hours": 1.5
        }
      ],
      "skipFromUI": false
    },
    {
      "assignmentTitle": "Running Exam",
      "realWork": "Prepare for and complete the running exam, which may include demonstrating practical running skills or knowledge of running theory.",
      "estimatedHours": 4,
      "type": "study",
      "timeBlocks": [
        {
          "title": "Running Exam: Study Session 1",
          "hours": 2
        },
        {
          "title": "Running Exam: Study Session 2",
          "hours": 2
        }
      ],
      "skipFromUI": false
    }
  ],
  "expandedResults": [
    {
      "title": "Attendance",
      "estimatedHours": 1.5,
      "type": "completion",
      "skipFromUI": false,
      "timeBlocks": [
        {
          "title": "Attendance: Running Session",
          "hours": 1.5
        }
      ],
      "cloned": false,
      "dueDate": "2026-04-15 23:59:00"
    },
    {
      "title": "Running Exam",
      "estimatedHours": 4,
      "type": "study",
      "skipFromUI": false,
      "timeBlocks": [
        {
          "title": "Running Exam: Study Session 1",
          "hours": 2
        },
        {
          "title": "Running Exam: Study Session 2",
          "hours": 2
        }
      ],
      "cloned": false,
      "dueDate": "2026-04-14 23:59:00"
    }
  ]
};