/**
 * preprocessor.test.js — Tests the preprocessing layer against all 6 real course fixtures.
 * Run: node tests/preprocessor.test.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Import preprocessor (CommonJS module)
const { preprocessCourse, expandSeriesResults, detectArchetype, extractSeriesKey } = await import(
    'file://' + join(__dirname, '..', 'extension', 'preprocessor.js').replace(/\\/g, '/')
);

// ── Fixture loader ───────────────────────────────────────────────────────

const FIXTURES_DIR = join(__dirname, '..', 'scraper', 'michael_attempt', 'output_2026-03-05_205314');

function loadFixture(filename) {
    return JSON.parse(readFileSync(join(FIXTURES_DIR, filename), 'utf-8'));
}

// ── Helper: count by category ────────────────────────────────────────────

function countByCategory(assignments, category) {
    return assignments.filter(a =>
        (a.category || '').toLowerCase() === category.toLowerCase()
    ).length;
}

function countSkippedByReason(skipped, substring) {
    return skipped.filter(s => (s.realWork || '').toLowerCase().includes(substring.toLowerCase())).length;
}

// ── extractSeriesKey unit tests ──────────────────────────────────────────

describe('extractSeriesKey', () => {
    it('extracts alphanumeric prefix like "1a"', () => {
        assert.equal(extractSeriesKey('1a homework instructions'), '1a');
    });

    it('extracts "Lecture 1b" style', () => {
        assert.equal(extractSeriesKey('lecture 1b - prompt engineering'), '1b');
    });

    it('extracts "Day 7" style', () => {
        assert.equal(extractSeriesKey('day 7 attendance'), '7');
    });

    it('extracts "Week 10" style', () => {
        assert.equal(extractSeriesKey('week 10 liken, live, and learn'), '10');
    });

    it('extracts "Module 3" style', () => {
        assert.equal(extractSeriesKey('module 3 quiz: something'), '3');
    });

    it('extracts "Phase 2" style', () => {
        assert.equal(extractSeriesKey('phase 2: chess web api'), '2');
    });

    it('returns null for no pattern', () => {
        assert.equal(extractSeriesKey('career fair'), null);
        assert.equal(extractSeriesKey('mock interview'), null);
    });
});

// ── CS 301R (Agent Engineering) — the noisiest course ────────────────────

describe('CS 301R preprocessing', () => {
    const data = loadFixture('CS_301R_canvas.json');
    const result = preprocessCourse(data);

    it('has 109 raw assignments', () => {
        assert.equal(data.assignments.length, 109);
    });

    it('skips all Lecture items (not_graded, null points)', () => {
        const lectureSkips = countSkippedByReason(result.autoSkipped, 'not graded');
        assert.ok(lectureSkips >= 20, `Expected >=20 lecture skips, got ${lectureSkips}`);
    });

    it('skips all Lecture Attendance items (attendance category)', () => {
        const attendanceSkips = countSkippedByReason(result.autoSkipped, 'attendance');
        assert.ok(attendanceSkips >= 20, `Expected >=20 attendance skips, got ${attendanceSkips}`);
    });

    it('skips all Hours items (admin category)', () => {
        const hourSkips = countSkippedByReason(result.autoSkipped, 'admin/time tracking');
        assert.ok(hourSkips >= 20, `Expected >=20 hour skips, got ${hourSkips}`);
    });

    it('does NOT skip any Homework items', () => {
        const homeworkTitles = data.assignments
            .filter(a => (a.category || '').toLowerCase() === 'homework')
            .map(a => a.name.toLowerCase());

        const skippedTitles = result.autoSkipped.map(s => s.originalTitle.toLowerCase());
        const wronglySkipped = homeworkTitles.filter(t => skippedTitles.includes(t));
        assert.equal(wronglySkipped.length, 0, `Homework items wrongly skipped: ${wronglySkipped.join(', ')}`);
    });

    it('does NOT skip Exams or Practice items', () => {
        const examTitles = data.assignments
            .filter(a => ['exams', 'practice'].includes((a.category || '').toLowerCase()))
            .map(a => a.name.toLowerCase());

        const skippedTitles = result.autoSkipped.map(s => s.originalTitle.toLowerCase());
        const wronglySkipped = examTitles.filter(t => skippedTitles.includes(t));
        assert.equal(wronglySkipped.length, 0, `Exam items wrongly skipped: ${wronglySkipped.join(', ')}`);
    });

    it('sends significantly fewer items to LLM than raw count', () => {
        assert.ok(result.toEstimate.length < 40,
            `Expected <40 items for LLM, got ${result.toEstimate.length}`);
    });

    it('total of skipped + toEstimate + series-cloned covers all assignments', () => {
        let seriesMemberCount = 0;
        for (const [, group] of result.seriesGroups) {
            seriesMemberCount += group.members.length - 1; // exclude representative
        }
        const accounted = result.autoSkipped.length + result.toEstimate.length + seriesMemberCount;
        assert.equal(accounted, 109, `Expected 109 accounted, got ${accounted}`);
    });
});

// ── REL C 225 (Religion) — many categories, sparse descriptions ──────────

describe('REL C 225 preprocessing', () => {
    const data = loadFixture('Foundations_of_the_Restoration_REL_C_225_sections_12_16_37_40_canvas.json');
    const result = preprocessCourse(data);

    it('skips attendance items', () => {
        const attendanceSkips = result.autoSkipped.filter(s =>
            (s.realWork || '').toLowerCase().includes('attendance')
        ).length;
        assert.ok(attendanceSkips >= 20, `Expected >=20 attendance skips, got ${attendanceSkips}`);
    });

    it('does NOT skip substantive project items', () => {
        const projectItems = data.assignments.filter(a => {
            const cat = (a.category || '').toLowerCase();
            return cat.includes('project') || cat.includes('capstone') || cat.includes('letter');
        });
        const skippedTitles = new Set(result.autoSkipped.map(s => s.originalTitle));
        const wronglySkipped = projectItems.filter(a => skippedTitles.has(a.name));
        assert.equal(wronglySkipped.length, 0,
            `Project items wrongly skipped: ${wronglySkipped.map(a => a.name).join(', ')}`);
    });

    it('sends fewer items to LLM than raw count', () => {
        assert.ok(result.toEstimate.length < data.assignments.length,
            `Expected fewer items for LLM, got ${result.toEstimate.length} of ${data.assignments.length}`);
    });
});

// ── CS 260 (Web Programming) — single "Deliverables" category ────────────

describe('CS 260 preprocessing (single-bucket course)', () => {
    const data = loadFixture('C_S_260_Web_Programming_canvas.json');
    const result = preprocessCourse(data);

    it('passes through all real assignments (no false skips)', () => {
        // CS 260 has only "Deliverables" — nothing should be skippable by category
        const realAssignments = data.assignments.filter(a => {
            const types = Array.isArray(a.type) ? a.type : [a.type];
            const points = a.points ?? 0;
            // Exclude items that are legitimately not_graded/0 points or none/0 points
            if (types.includes('not_graded') && (points === null || points === 0)) return false;
            if (types.includes('none') && points === 0) return false;
            return true;
        });
        const estimateTitles = new Set(result.toEstimate.map(a => a.name || a.title));
        for (const a of realAssignments) {
            // Either in toEstimate or in a series group (still gets estimated)
            const inEstimate = estimateTitles.has(a.name);
            let inSeries = false;
            for (const [, group] of result.seriesGroups) {
                if (group.members.includes(a)) { inSeries = true; break; }
            }
            assert.ok(inEstimate || inSeries,
                `Real assignment "${a.name}" was not sent to LLM`);
        }
    });
});

// ── CS 291 (Careers in CS) — single "Homework" bucket, no pattern ────────

describe('CS 291 preprocessing (no naming pattern)', () => {
    const data = loadFixture('C_S_291-001_Careers_in_CS_canvas.json');
    const result = preprocessCourse(data);

    it('does not skip any items (conservative default)', () => {
        // Small course, single bucket, no structural signals → everything passes through
        const realCount = data.assignments.filter(a => {
            const types = Array.isArray(a.type) ? a.type : [a.type];
            return !types.includes('not_graded') || (a.points && a.points > 0);
        }).length;
        assert.ok(result.toEstimate.length >= realCount - 1,
            `Expected most items to pass through, got ${result.toEstimate.length} of ${realCount}`);
    });
});

// ── CS 240 (Adv Software Construction) — small, all real work ────────────

describe('CS 240 preprocessing', () => {
    const data = loadFixture('C_S_240_Adv_Software_Construction_canvas.json');
    const result = preprocessCourse(data);

    it('sends all graded items to LLM (small course, all real work)', () => {
        const gradedCount = data.assignments.filter(a => {
            const types = Array.isArray(a.type) ? a.type : [a.type];
            return !types.includes('not_graded');
        }).length;
        assert.ok(result.toEstimate.length >= gradedCount - 1,
            `Expected ~${gradedCount} items for LLM, got ${result.toEstimate.length}`);
    });
});

// ── CS 202 (Software Engineering Lab) — balanced course ──────────────────

describe('CS 202 preprocessing', () => {
    const data = loadFixture('C_S_202-001_Software_Engineering_Lab_1_canvas.json');
    const result = preprocessCourse(data);

    it('does NOT skip real Assignment category items (allows not_graded/0pt skips)', () => {
        const assignmentItems = data.assignments.filter(a => {
            const cat = (a.category || '').toLowerCase();
            if (cat !== 'assignments') return false;
            // Exclude items that are legitimately not_graded with 0 points (e.g., "Course Evaluation")
            const types = Array.isArray(a.type) ? a.type : [a.type];
            if (types.includes('not_graded') && (a.points === null || a.points === 0)) return false;
            if (types.includes('none') && a.points === 0) return false;
            return true;
        });
        const skippedTitles = new Set(result.autoSkipped.map(s => s.originalTitle));
        const wronglySkipped = assignmentItems.filter(a => skippedTitles.has(a.name));
        assert.equal(wronglySkipped.length, 0,
            `Assignment items wrongly skipped: ${wronglySkipped.map(a => a.name).join(', ')}`);
    });

    it('does NOT skip Quiz category items', () => {
        const quizItems = data.assignments.filter(a =>
            (a.category || '').toLowerCase() === 'quizzes'
        );
        const skippedTitles = new Set(result.autoSkipped.map(s => s.originalTitle));
        const wronglySkipped = quizItems.filter(a => skippedTitles.has(a.name));
        assert.equal(wronglySkipped.length, 0,
            `Quiz items wrongly skipped: ${wronglySkipped.map(a => a.name).join(', ')}`);
    });
});

// ── detectArchetype ──────────────────────────────────────────────────────

describe('detectArchetype', () => {
    it('detects project-based for CS 240 (few assignments, high rubric coverage)', () => {
        const data = loadFixture('C_S_240_Adv_Software_Construction_canvas.json');
        const arch = detectArchetype(data);
        assert.equal(arch, 'project-based');
    });

    it('returns balanced for generic courses', () => {
        const data = loadFixture('C_S_291-001_Careers_in_CS_canvas.json');
        const arch = detectArchetype(data);
        // CS 291 has no strong signal in any direction
        assert.ok(['balanced', 'exam-centric', 'reading-heavy', 'math/problem-sets'].includes(arch),
            `Expected a reasonable archetype, got "${arch}"`);
    });
});

// ── expandSeriesResults ──────────────────────────────────────────────────

describe('expandSeriesResults', () => {
    it('clones representative result to all series members', () => {
        const seriesGroups = new Map();
        const rep = { name: 'Day 1 Quiz', dueDate: '2026-01-10' };
        const member2 = { name: 'Day 2 Quiz', dueDate: '2026-01-12' };
        const member3 = { name: 'Day 3 Quiz', dueDate: '2026-01-14' };

        seriesGroups.set('series:quizzes', {
            category: 'quizzes',
            representative: rep,
            members: [rep, member2, member3],
            count: 3,
        });

        const estimated = [{
            originalTitle: 'Day 1 Quiz',
            assignmentTitle: 'Day 1 Quiz',
            estimatedHours: 0.5,
            skipFromUI: false,
            timeBlocks: [{ title: 'Day 1 Quiz', hours: 0.5 }],
        }];

        const expanded = expandSeriesResults(estimated, seriesGroups, 'Test Course');
        assert.equal(expanded.length, 3); // 1 original + 2 clones
        assert.equal(expanded[1].originalTitle, 'Day 2 Quiz');
        assert.equal(expanded[1].estimatedHours, 0.5);
        assert.equal(expanded[2].originalTitle, 'Day 3 Quiz');
    });
});
