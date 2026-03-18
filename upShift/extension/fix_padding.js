const fs = require('fs');
let content = fs.readFileSync('estimator.js', 'utf8');

const targetStr = `Step 2 — Estimate BASE time: rigidly adhere to these maximum bounds before multipliers:
  - Micro task (reading check, syllabus quiz): 0.5h.
  - Quick task (short writing, simple homework): 1.0h
  - Medium task (moderate problem set, standard reading): 2.0h
  - Large task (research paper, major exam study, large project): 4.0h. DO NOT artificially inflate.
Step 3 — Sum = Base Time * Intensity Multiplier. Round to nearest 0.5. Examples:
  - A Medium task (2.0h) in a 1.2x intensity course = 2.5h. 
  - A Large task (4.0h) in a 1.5x intensity course = 6.0h.
CRITICAL: Do not add any extra padding beyond this mathematical calculation.`;

const replacementStr = `Step 2 — Estimate Total Hours: Scale these anchors using the syllabus intensity multiplier:
  - Micro task (reading check, syllabus quiz, single reading page): 0-0.5h.
  - Quick task (short writing, simple homework): 0.5-1.5h
  - Medium task (moderate problem set, standard reading): 1.5-3.0h
  - Large task (research paper, major exam study, large project): 3.0-5.0h.
CRITICAL OVERESTIMATION RULES: Do NOT create more than 2-3 timeblocks for a standard assignment unless it is explicitly described as a massive multi-week project (like a capstone). Typical assignments should rarely exceed 5 hours total.`;

content = content.replace(targetStr, replacementStr);

const schemaTarget = `"skipFromUI": {
                "type": "BOOLEAN",
                "description": "Set to true if this is a minor administrative task, simple survey, or trivial quick check that doesn't need scheduling. Use the syllabus context to decide; NEVER true for high-stakes quizzes, exams, or major deliverables."
            }`;

const schemaReplacement = `"skipFromUI": {
                "type": "BOOLEAN",
                "description": "Set to true ONLY if this is a minor administrative task, simple survey, or a 0-point informational reading page that does not require submission. Use the syllabus context to decide; NEVER set to true for actual quizzes, exams, or active deliverables."
            }`;

content = content.replace(schemaTarget, schemaReplacement);

fs.writeFileSync('estimator.js', content, 'utf8');
console.log('Fixed estimator.js prompt constraints');
