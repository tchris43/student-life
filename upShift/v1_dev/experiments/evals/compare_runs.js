/**
 * compare_runs.js — Print a comparison table of eval runs from eval_history.jsonl.
 * Run: node experiments/evals/compare_runs.js
 */
import fs from 'fs';
import path from 'path';

const historyPath = path.join(process.cwd(), 'experiments/evals/reports/eval_history.jsonl');

if (!fs.existsSync(historyPath)) {
    console.log('No eval history found. Run eval_estimator.js first.');
    process.exit(0);
}

const lines = fs.readFileSync(historyPath, 'utf-8').trim().split('\n').filter(Boolean);
const runs = lines.map(line => JSON.parse(line));

if (runs.length === 0) {
    console.log('No eval runs recorded yet.');
    process.exit(0);
}

// Collect all test case IDs seen across all runs
const allTestIds = new Set();
for (const run of runs) {
    for (const id of Object.keys(run.scores || {})) {
        allTestIds.add(id);
    }
}
const testIds = [...allTestIds].sort();

// Print header
console.log('\n  upShift Estimator — Eval History\n');
console.log(
    '  ' +
    'Version'.padEnd(10) +
    'Date'.padEnd(22) +
    'Score'.padEnd(10) +
    'Time'.padEnd(8) +
    'Mode'.padEnd(10) +
    'Regressions'
);
console.log('  ' + '─'.repeat(90));

let prevScores = null;

for (const run of runs) {
    const date = run.timestamp ? new Date(run.timestamp).toLocaleString() : '?';
    const score = `${run.passedCases}/${run.totalCases}`;
    const time = `${run.elapsedSeconds}s`;

    // Find regressions compared to previous run
    const regressions = [];
    if (prevScores) {
        for (const id of testIds) {
            const prev = prevScores[id];
            const curr = run.scores?.[id];
            if (prev && curr && curr.score < prev.score) {
                regressions.push(id);
            }
        }
    }

    const regText = regressions.length === 0 ? 'none' : regressions.join(', ');

    console.log(
        '  ' +
        (run.promptVersion || '?').padEnd(10) +
        date.padEnd(22) +
        score.padEnd(10) +
        time.padEnd(8) +
        (run.mode || '?').padEnd(10) +
        regText
    );

    prevScores = run.scores || {};
}

// Per-test breakdown of latest run
const latest = runs[runs.length - 1];
if (latest.scores && Object.keys(latest.scores).length > 0) {
    console.log('\n  Latest run breakdown:');
    for (const [id, s] of Object.entries(latest.scores)) {
        const icon = s.score === s.max ? '  PASS' : '  FAIL';
        console.log(`  ${icon}  ${id} (${s.score}/${s.max})`);
    }
}

console.log('');
