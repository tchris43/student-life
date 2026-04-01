/**
 * preprocessor.js — Deterministic assignment filtering and annotation.
 * Runs BEFORE the LLM sees any data. Removes structural noise from Canvas/LS
 * scraper output so the estimator receives only real student work.
 *
 * Design: Three-tier conservative classification.
 * - SKIP: high-confidence non-work items (never sent to LLM)
 * - ANNOTATE: sent to LLM with hints (e.g., "recurring quiz series")
 * - PASS_THROUGH: sent to LLM as-is (the safe default)
 *
 * Safety principle: false negatives (skipping real work) are catastrophic.
 * When in doubt, PASS_THROUGH.
 */

// ── Configuration ────────────────────────────────────────────────────────

// Minimum items in a category to trigger repetitive series detection
const SERIES_MIN_SIZE = 8;

// Category names that signal attendance tracking (case-insensitive).
// Only applied when points <= ATTENDANCE_POINTS_CAP.
const ATTENDANCE_CATEGORY_KEYWORDS = ['attendance', 'participation'];
const ATTENDANCE_POINTS_CAP = 15;

// Category names that signal time-logging / admin tracking.
// Only applied when points <= ADMIN_POINTS_CAP AND description is short.
const ADMIN_CATEGORY_KEYWORDS = ['hours', 'time log', 'hour submission', 'engagement report'];
const ADMIN_POINTS_CAP = 5;
const ADMIN_DESC_MAX_LENGTH = 200;

// Title-level admin keywords — used for ANNOTATE only (not skip)
const ADMIN_TITLE_KEYWORDS = [
    'homework hours', 'log hours', 'report hours', 'time log',
    'hour submission', 'reflection survey'
];

// Title-level keywords that trigger a SKIP (high-confidence non-work items).
// Only applied when points are low (≤ ADMIN_TITLE_SKIP_POINTS_CAP).
const ADMIN_TITLE_SKIP_KEYWORDS = ['attendance', 'engagement report'];
const ADMIN_TITLE_SKIP_POINTS_CAP = 15;

// ── Helpers ──────────────────────────────────────────────────────────────

function normalizeType(type) {
    // Canvas: array of strings like ["online_quiz"]. LS: plain string.
    if (Array.isArray(type)) return type.map(t => t.toLowerCase());
    if (typeof type === 'string') return [type.toLowerCase()];
    return [];
}

function getPoints(assignment) {
    const p = assignment.points ?? assignment.pointsPossible ?? null;
    return (p === null || p === undefined) ? null : Number(p);
}

function getDescription(assignment) {
    return (assignment.description || '').trim();
}

function getCategoryLower(assignment) {
    return (assignment.category || '').trim().toLowerCase();
}

function getTitleLower(assignment) {
    return (assignment.name || assignment.title || '').trim().toLowerCase();
}

/**
 * Detect numbered prefix pattern in a title.
 * Matches: "1a ...", "Lecture 1b", "Day 7 ...", "Week 10 ...", "Module 3 ...", "Phase 2 ...", "#5 ..."
 * Returns the extracted group key or null.
 */
function extractSeriesKey(title) {
    const patterns = [
        /^(\d+[a-z]?)\s/i,                    // "1a Homework", "3 Interview Questions"
        /^(?:lecture|day|week|module|phase|unit|chapter|lab|lesson)\s*(\d+[a-z]?)/i,
        /^#(\d+)/i,                            // "#5 ..."
    ];
    for (const p of patterns) {
        const m = title.match(p);
        if (m) return m[1].toLowerCase();
    }
    return null;
}

/**
 * Deterministic archetype detection from course structure.
 * Replaces the LLM profileCourse() call.
 */
function detectArchetype(courseData) {
    const assignments = courseData.assignments || [];
    const categories = {};
    let hasRubricCount = 0;
    let quizCount = 0;
    let totalPoints = 0;

    for (const a of assignments) {
        const cat = getCategoryLower(a);
        categories[cat] = (categories[cat] || 0) + 1;
        if (a.rubric) hasRubricCount++;
        const types = normalizeType(a.type);
        if (types.includes('online_quiz') || a.isQuiz) quizCount++;
        totalPoints += getPoints(a) || 0;
    }

    const catNames = Object.keys(categories);
    const rubricRatio = assignments.length > 0 ? hasRubricCount / assignments.length : 0;
    const quizRatio = assignments.length > 0 ? quizCount / assignments.length : 0;

    // Check for project-heavy: few assignments with high rubric coverage
    if (assignments.length <= 15 && rubricRatio > 0.5) return 'project-based';
    // Check for exam-centric: high quiz ratio
    if (quizRatio > 0.4) return 'exam-centric';
    // Check for reading-heavy: religion, humanities patterns
    if (catNames.some(c => c.includes('reading') || c.includes('prep quiz'))) return 'reading-heavy';
    // Check for math/problem sets
    if (catNames.some(c => c.includes('problem set') || c.includes('homework')) && assignments.length < 30) return 'math/problem-sets';

    return 'balanced';
}

// ── Core Preprocessing ──────────────────────────────────────────────────

/**
 * @param {Object} courseData — Raw scraper output with .assignments[], .syllabus, .course
 * @returns {{ toEstimate: Object[], autoSkipped: Object[], seriesGroups: Map, annotations: Map, archetype: string }}
 */
function preprocessCourse(courseData) {
    const assignments = courseData.assignments || [];
    const courseName = courseData.course || courseData.courseName || 'Unknown';

    const toEstimate = [];
    const autoSkipped = [];
    const annotations = new Map(); // assignmentName -> string hint
    const seriesGroups = new Map(); // seriesKey -> { category, representative, members[] }

    // ── Tier 1: Hard Structural Signals ──────────────────────────────

    const afterTier1 = [];

    for (const a of assignments) {
        const types = normalizeType(a.type);
        const points = getPoints(a);

        // Rule 1.1: not_graded with null/0 points
        if (types.includes('not_graded') && (points === null || points === 0)) {
            autoSkipped.push(makeSkipResult(a, courseName, 'Not graded, 0 points (lecture/info page)'));
            continue;
        }

        // Rule 1.2: type "none" with 0 points
        if (types.includes('none') && points === 0) {
            autoSkipped.push(makeSkipResult(a, courseName, 'No submission type, 0 points (admin placeholder)'));
            continue;
        }

        // Rule 1.3: unpublished
        if (a.published === false) {
            autoSkipped.push(makeSkipResult(a, courseName, 'Unpublished assignment'));
            continue;
        }

        afterTier1.push(a);
    }

    // ── Tier 2: Category-Name Semantics ──────────────────────────────

    const afterTier2 = [];

    for (const a of afterTier1) {
        const cat = getCategoryLower(a);
        const points = getPoints(a);

        // Rule 2.1: Attendance/participation category
        // Exact match (e.g., "attendance") skips regardless of points — it's never real work.
        // Partial match (e.g., "lecture attendance") requires low points as a safety check.
        // AUDIT: If a course uses "attendance" category for something that IS real work, this will incorrectly skip it.
        const isExactAttendance = ATTENDANCE_CATEGORY_KEYWORDS.some(kw => cat === kw);
        const isPartialAttendance = !isExactAttendance && ATTENDANCE_CATEGORY_KEYWORDS.some(kw => cat.includes(kw));
        if (isExactAttendance || (isPartialAttendance && points !== null && points <= ATTENDANCE_POINTS_CAP)) {
            autoSkipped.push(makeSkipResult(a, courseName, `Category "${a.category}" is attendance/participation tracking`));
            continue;
        }

        // Rule 2.2: Hours/time-log category with low points and short description
        const descLen = getDescription(a).length;
        if (ADMIN_CATEGORY_KEYWORDS.some(kw => cat === kw || cat.startsWith(kw + ' ') || cat.endsWith(' ' + kw)) && (points !== null && points <= ADMIN_POINTS_CAP) && descLen < ADMIN_DESC_MAX_LENGTH) {
            autoSkipped.push(makeSkipResult(a, courseName, `Category "${a.category}" is admin/time tracking`));
            continue;
        }

        // Rule 2.3: Title-level admin skip (e.g., "Attendance", "Engagement Report")
        const titleLower = getTitleLower(a);
        if (ADMIN_TITLE_SKIP_KEYWORDS.some(kw => titleLower === kw || titleLower.includes(kw)) && (points === null || points <= ADMIN_TITLE_SKIP_POINTS_CAP)) {
            autoSkipped.push(makeSkipResult(a, courseName, `Title "${a.name || a.title}" matches admin pattern`));
            continue;
        }

        afterTier2.push(a);
    }

    // ── Tier 3: Series Detection & Title Heuristics ──────────────────

    // Group remaining assignments by category
    const byCategory = new Map();
    for (const a of afterTier2) {
        const cat = getCategoryLower(a);
        if (!byCategory.has(cat)) byCategory.set(cat, []);
        byCategory.get(cat).push(a);
    }

    // Detect repetitive series within categories
    const seriesMembers = new Set(); // track which assignments are part of a series

    for (const [cat, items] of byCategory) {
        if (items.length < SERIES_MIN_SIZE) continue;

        // Check if most items have a numbered series key
        const keyed = items.map(a => ({ a, key: extractSeriesKey(getTitleLower(a)) }));
        const withKeys = keyed.filter(k => k.key !== null);

        if (withKeys.length < items.length * 0.7) continue; // Not enough items have keys

        // Check uniformity: same type across items (points can vary for quizzes)
        const typeSet = new Set(items.map(a => normalizeType(a.type).sort().join(',')));

        if (typeSet.size === 1 && withKeys.length >= SERIES_MIN_SIZE) {
            // This is a repetitive series — only include items that have a series key
            const seriesItems = withKeys.map(k => k.a);
            const representative = seriesItems[0];
            const groupKey = `series:${cat}`;

            seriesGroups.set(groupKey, {
                category: cat,
                representative,
                members: seriesItems,
                count: seriesItems.length,
            });

            for (const item of seriesItems) {
                seriesMembers.add(item);
                annotations.set(getTitleLower(item),
                    `Recurring series: 1 of ${seriesItems.length} items in "${item.category || cat}" with identical structure. Estimate once.`
                );
            }
        }
    }

    // ── Tier 3b: Series-sibling skip ──────────────────────────────
    // If a quiz/interview assignment shares a numbered prefix with a homework
    // assignment (e.g., "1a Interview Questions" + "1a Homework Instructions"),
    // skip the quiz since homework hours already include it.
    const SIBLING_QUIZ_KEYWORDS = ['interview questions', 'interview quiz'];
    const SIBLING_HW_KEYWORDS = ['homework', 'hw '];

    // Build a set of series prefixes that have a homework sibling
    const hwPrefixes = new Set();
    for (const a of afterTier2) {
        const titleLower = getTitleLower(a);
        const key = extractSeriesKey(titleLower);
        if (key && SIBLING_HW_KEYWORDS.some(kw => titleLower.includes(kw))) {
            hwPrefixes.add(key);
        }
    }

    const afterTier3b = [];
    for (const a of afterTier2) {
        const titleLower = getTitleLower(a);
        const key = extractSeriesKey(titleLower);
        if (key && hwPrefixes.has(key) && SIBLING_QUIZ_KEYWORDS.some(kw => titleLower.includes(kw))) {
            autoSkipped.push(makeSkipResult(a, courseName, `Quiz "${a.name || a.title}" bundled into sibling homework (${key})`));
            continue;
        }
        afterTier3b.push(a);
    }

    // Final pass: classify remaining items
    for (const a of afterTier3b) {
        const titleLower = getTitleLower(a);

        // Title-level admin annotations (ANNOTATE, not skip)
        if (ADMIN_TITLE_KEYWORDS.some(kw => titleLower.includes(kw))) {
            annotations.set(titleLower, 'Title suggests admin/tracking task — likely skipFromUI');
        }


        // If part of a detected series, only send the representative
        if (seriesMembers.has(a)) {
            // Check if this is the representative for its series
            let isRepresentative = false;
            for (const [, group] of seriesGroups) {
                if (group.representative === a) {
                    isRepresentative = true;
                    break;
                }
            }
            if (isRepresentative) {
                toEstimate.push(a);
            }
            // Non-representative series members will be cloned after estimation
            continue;
        }

        toEstimate.push(a);
    }

    const archetype = detectArchetype(courseData);

    return { toEstimate, autoSkipped, seriesGroups, annotations, archetype };
}

// ── Result Builders ─────────────────────────────────────────────────────

function makeSkipResult(assignment, courseName, reason) {
    const title = assignment.name || assignment.title || 'Unknown';
    let dueDate = assignment.dueDate || '';
    if (dueDate && dueDate.includes('T')) dueDate = dueDate.split('T')[0];

    return {
        originalTitle: title,
        assignmentTitle: title,
        courseName,
        dueDate,
        realWork: reason,
        estimatedHours: 0,
        type: 'admin',
        timeBlocks: [],
        skipFromUI: true,
        error: null,
        _preprocessorSkip: true,
    };
}

/**
 * After estimation, clone the representative's result to all series members.
 * @param {Object[]} estimatedResults — Results from the LLM for representatives
 * @param {Map} seriesGroups — From preprocessCourse()
 * @param {String} courseName
 * @returns {Object[]} — Full results array including cloned series members
 */
function expandSeriesResults(estimatedResults, seriesGroups, courseName) {
    const expanded = [...estimatedResults];

    for (const [, group] of seriesGroups) {
        const repTitle = (group.representative.name || group.representative.title || '').toLowerCase();
        const repResult = estimatedResults.find(r =>
            (r.originalTitle || r.assignmentTitle || '').toLowerCase() === repTitle
        );

        if (!repResult) continue;

        // Clone to non-representative members
        const repKey = extractSeriesKey(getTitleLower(group.representative));
        for (const member of group.members) {
            if (member === group.representative) continue;

            const memberTitle = member.name || member.title || 'Unknown';
            const memberKey = extractSeriesKey(getTitleLower(member));
            let dueDate = member.dueDate || '';
            if (dueDate && dueDate.includes('T')) dueDate = dueDate.split('T')[0];

            // Update block titles: swap the series prefix (e.g., "1a" → "2b")
            const updatedBlocks = (repResult.timeBlocks || []).map(b => ({
                ...b,
                title: (repKey && memberKey) ? b.title.replace(new RegExp(`\\b${repKey}\\b`, 'i'), memberKey) : b.title,
            }));

            expanded.push({
                ...repResult,
                originalTitle: memberTitle,
                assignmentTitle: memberTitle,
                dueDate,
                timeBlocks: updatedBlocks,
                _clonedFromSeries: true,
            });
        }
    }

    return expanded;
}

// ── Exports ─────────────────────────────────────────────────────────────

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { preprocessCourse, expandSeriesResults, detectArchetype, extractSeriesKey, SERIES_MIN_SIZE };
}

if (typeof self !== 'undefined') {
    self.preprocessCourse = preprocessCourse;
    self.expandSeriesResults = expandSeriesResults;
    self.detectArchetype = detectArchetype;
}
