const fs = require('fs');
const schedulerStr = fs.readFileSync('scheduler.js', 'utf8');
const popupStr = fs.readFileSync('popup_v3.js', 'utf8');

// Strip out existing let/const from the global scope to prevent duplicate declarations
let safePopup = popupStr
    .replace(/const USE_MOCK_DATA/g, 'var USE_MOCK_DATA')
    .replace(/let currentWeekOffset/g, 'var currentWeekOffset')
    .replace(/let cachedBlueprint/g, 'var cachedBlueprint')
    .replace(/let checkedTasks/g, 'var checkedTasks')
    .replace(/let hiddenCourses/g, 'var hiddenCourses')
    .replace(/const DAY_NAMES/g, 'var DAY_NAMES')
    .replace(/const MOCK_ASSIGNMENTS/g, 'var MOCK_ASSIGNMENTS');

const testCode = `
var document = { addEventListener: () => {}, getElementById: () => null, querySelectorAll: () => [] }; 
var window = {};
var chrome = { storage: { local: { get: () => {}, set: () => {} } }, runtime: { onMessage: { addListener: () => {} }, sendMessage: () => {} } };

${schedulerStr}
${safePopup}

const d = new Date();
d.setDate(d.getDate() + 1);

const testData = [
    {
      id: 'test-assign-1',
      originalTitle: 'Squeezed Task',
      courseName: 'CS 101',
      dueDate: d.toISOString(),
      estimatedHours: 20.0,
      timeBlocks: [
         {title: 'Part 1', hours: 3, index: 1},
         {title: 'Part 2', hours: 3, index: 2},
         {title: 'Part 3', hours: 3, index: 3},
         {title: 'Part 4', hours: 3, index: 4},
         {title: 'Part 5', hours: 3, index: 5},
         {title: 'Part 6', hours: 3, index: 6},
         {title: 'Part 7', hours: 2, index: 7}
      ],
      skipFromUI: false
    }
];

const bp = generateBlueprint(testData);
console.log('--- BLUEPRINT ---');
console.log(JSON.stringify(bp, null, 2));

console.log('\\n--- POPUP ---');
const items = transformBlueprint(bp);
console.log(JSON.stringify(items, null, 2));
`;

fs.writeFileSync('temp_test.js', testCode);
