// ── Configuration ───────────────────────────────────────────────────────
const DAILY_TARGET_HOURS = 8.0;

// ── Helpers ─────────────────────────────────────────────────────────────

function skipSundays(date, direction = 'forward') {
    const d = new Date(date);
    while (d.getDay() === 0) {
        d.setDate(d.getDate() + (direction === 'forward' ? 1 : -1));
    }
    return d;
}

function nextWorkday(date) {
    const d = new Date(date);
    d.setDate(d.getDate() + 1);
    return skipSundays(d, 'forward');
}

function previousWorkday(date) {
    const d = new Date(date);
    d.setDate(d.getDate() - 1);
    return skipSundays(d, 'backward');
}

function fmt(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

// Count workdays (non-Sunday) between two dates, exclusive of both endpoints
function countWorkdays(startDate, endDate) {
    let count = 0;
    const cursor = new Date(startDate);
    cursor.setDate(cursor.getDate() + 1);
    while (fmt(cursor) < fmt(endDate)) {
        if (cursor.getDay() !== 0) count++;
        cursor.setDate(cursor.getDate() + 1);
    }
    return count;
}

/**
 * Generate the day-by-day blueprint using Forward-Fill Slack-Priority scheduling.
 *
 * Algorithm:
 * 1. Parse and filter assignments, build time blocks
 * 2. Calculate "slack" for each assignment: workdays available minus blocks needed
 *    Low slack = urgent (must start soon). High slack = flexible.
 * 3. Sort by slack ascending (most urgent first), then due date ascending
 * 4. For each assignment, place blocks FORWARD from today into earliest open slots,
 *    but never past the day before due date
 * 5. Single-block assignments get placed on the day before due date (no early start needed)
 * 6. If no room found within the window, force-place on due date day (overflow — show honestly)
 *
 * @param {Array} data - The array of assignments from the estimator
 * @param {Date} mockDate - Optional. Inject a fake 'today' for deterministic testing.
 */
function generateBlueprint(data, mockDate = null) {
    const assignments = [];
    const dailyLoad = {}; // dateStr -> total hours scheduled so far

    // Determine the start date (Today)
    const now = mockDate || new Date();
    const todayStr = fmt(now);
    const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    // For today, cap hours based on remaining time until 10 PM
    const endOfWorkDay = new Date(now);
    endOfWorkDay.setHours(22, 0, 0, 0);
    const hoursLeftToday = Math.max(0, (endOfWorkDay - now) / (1000 * 60 * 60));
    const todayCap = Math.min(DAILY_TARGET_HOURS, hoursLeftToday);

    // ── 1. Pre-process ──────────────────────────────────────────────────
    for (const item of data) {
        if (item.error || item.skipFromUI || !item.dueDate) continue;

        let dueStr = item.dueDate;
        let dueDt = new Date(dueStr);

        // Midnight/11:59PM Fix:
        if (dueStr.includes('T00:00') || dueStr.includes('T23:59') || dueStr.includes('T06:59:00.000Z') || dueStr.includes('T05:59:00.000Z')) {
            if (dueStr.includes('T00:00')) {
                dueDt.setDate(dueDt.getDate() - 1);
            }
        }

        // Strip UTC timezone offsets locally before normalizing to Noon
        let localDateStr = dueDt.toISOString().split('T')[0];
        if (dueStr.includes('T05:') || dueStr.includes('T06:')) {
            localDateStr = dueStr.split('T')[0];
        } else {
            localDateStr = fmt(dueDt);
        }

        dueDt = new Date(localDateStr + 'T12:00:00');

        // Filter out past-due assignments
        if (localDateStr < todayStr) continue;

        // Sunday clamping: pull back to Saturday
        if (dueDt.getDay() === 0) {
            dueDt.setDate(dueDt.getDate() - 1);
            localDateStr = fmt(dueDt);
        }

        if (isNaN(dueDt.getTime())) continue;

        // AUDIT: originalTitle must be the human-readable assignment name, NOT realWork.
        // realWork is an LLM-generated action description that can be a parenthetical fragment.
        const originalTitle = item.originalTitle || item.assignmentTitle || item.name || item.title || 'Unknown';
        const courseName = item.courseName || 'Unknown';
        const itemId = item.id || (Math.random().toString(36).substring(7));

        let blocks = [];
        if (item.timeBlocks && item.timeBlocks.length > 0) {
            blocks = item.timeBlocks.map((b, idx) => ({
                title: b.title,
                hours: Math.round(b.hours * 10) / 10,
                index: idx + 1,
            }));
        } else {
            const totalHours = item.estimatedHours || 1.0;
            if (totalHours <= 3.0) {
                blocks = [{ title: originalTitle, hours: Math.round(totalHours * 10) / 10, index: 1 }];
            } else {
                let remaining = totalHours;
                let idx = 1;
                while (remaining > 0) {
                    const h = Math.min(3.0, remaining);
                    blocks.push({
                        title: `${originalTitle} (Part ${idx})`,
                        hours: Math.round(h * 10) / 10,
                        index: idx
                    });
                    remaining -= 3.0;
                    idx++;
                }
            }
        }

        // Calculate the deadline for scheduling: day before due date (skip Sundays)
        const deadline = skipSundays(previousWorkday(dueDt), 'backward');

        // AUDIT: Slack can go negative if deadline is today or past — means assignment is overdue/urgent
        const workdaysAvailable = countWorkdays(todayDate, dueDt) + 1; // +1 to include today
        const slack = workdaysAvailable - blocks.length;

        assignments.push({
            id: itemId,
            original: originalTitle,
            course: courseName,
            due: item.dueDate.slice(0, 10),
            dueDate: dueDt,
            deadline: deadline,
            blocks: blocks,
            slack: slack,
        });
    }

    // ── 2. Sort by slack (most urgent first), then by due date ───────────
    assignments.sort((a, b) => {
        if (a.slack !== b.slack) return a.slack - b.slack;
        return a.dueDate - b.dueDate;
    });

    const blueprint = {};

    function getLoadCap(dateStr) {
        return (dateStr === todayStr) ? todayCap : DAILY_TARGET_HOURS;
    }

    function placeBlock(task, block, dateStr) {
        if (!blueprint[dateStr]) blueprint[dateStr] = [];
        blueprint[dateStr].push({
            id: task.id,
            task: block.title,
            original: task.original,
            hours: block.hours,
            course: task.course,
            due: task.due,
            blockIndex: block.index,
            totalBlocks: task.blocks.length,
        });
    }

    // ── 3. Forward-fill placement ───────────────────────────────────────
    // Search forward from today for the earliest day with room, up to the deadline
    function findSpaceForward(startDate, deadlineDate, hours) {
        let cursor = skipSundays(new Date(startDate), 'forward');
        const deadlineStr = fmt(deadlineDate);

        while (fmt(cursor) <= deadlineStr) {
            const dateStr = fmt(cursor);
            const cap = getLoadCap(dateStr);

            if ((dailyLoad[dateStr] || 0) + hours <= cap) {
                return dateStr;
            }

            cursor = nextWorkday(cursor);
        }

        return null; // No room before deadline
    }

    for (const task of assignments) {
        const isSmall = task.blocks.length === 1;

        if (isSmall) {
            // ── Small tasks: place on the day before due date ────────────
            // They don't need early start, keep them close to the deadline
            const idealDateStr = fmt(task.deadline);
            const cap = getLoadCap(idealDateStr);

            if ((dailyLoad[idealDateStr] || 0) + task.blocks[0].hours <= cap) {
                // Fits on deadline day
                dailyLoad[idealDateStr] = (dailyLoad[idealDateStr] || 0) + task.blocks[0].hours;
                placeBlock(task, task.blocks[0], idealDateStr);
            } else {
                // Deadline day is full — search backward, then forward from today as fallback
                let placed = false;

                // Try backward from deadline
                let cursor = previousWorkday(task.deadline);
                while (fmt(cursor) >= todayStr) {
                    const dateStr = fmt(cursor);
                    const c = getLoadCap(dateStr);
                    if ((dailyLoad[dateStr] || 0) + task.blocks[0].hours <= c) {
                        dailyLoad[dateStr] = (dailyLoad[dateStr] || 0) + task.blocks[0].hours;
                        placeBlock(task, task.blocks[0], dateStr);
                        placed = true;
                        break;
                    }
                    cursor = previousWorkday(cursor);
                }

                // AUDIT: If completely full, force-place on deadline day (overflow — show honestly)
                if (!placed) {
                    dailyLoad[idealDateStr] = (dailyLoad[idealDateStr] || 0) + task.blocks[0].hours;
                    placeBlock(task, task.blocks[0], idealDateStr);
                }
            }
        } else {
            // ── Multi-block tasks: spread forward from today ─────────────
            // Place each block in order, searching forward for earliest open slot
            let searchStart = new Date(todayDate);

            for (let i = 0; i < task.blocks.length; i++) {
                const block = task.blocks[i];

                const dateStr = findSpaceForward(searchStart, task.deadline, block.hours);

                if (dateStr) {
                    dailyLoad[dateStr] = (dailyLoad[dateStr] || 0) + block.hours;
                    placeBlock(task, block, dateStr);

                    // Next block starts searching from the next workday after placement
                    const placedDate = new Date(dateStr + 'T12:00:00');
                    searchStart = nextWorkday(placedDate);
                } else {
                    // AUDIT: No room before deadline — force-place on deadline day (overflow)
                    // This keeps the task visible even when the week is overloaded
                    const fallbackStr = fmt(task.deadline);
                    dailyLoad[fallbackStr] = (dailyLoad[fallbackStr] || 0) + block.hours;
                    placeBlock(task, block, fallbackStr);
                }
            }
        }
    }

    // ── 4. Sort blueprint by date ───────────────────────────────────────
    const sorted = {};
    Object.keys(blueprint).sort().forEach(k => {
        sorted[k] = blueprint[k];
    });
    return sorted;
}

// Export for service worker
if (typeof self !== 'undefined') {
    self.generateBlueprint = generateBlueprint;
}

// Export for Node.js Testing
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { generateBlueprint };
}
