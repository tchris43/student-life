
 
const window = {}; 
const document = { addEventListener: () => {}, getElementById: () => null, querySelectorAll: () => [] }; 
const chrome = { storage: { local: { get: () => {}, set: () => {} } }, runtime: { onMessage: { addListener: () => {} }, sendMessage: () => {} } };

// ── Configuration ───────────────────────────────────────────────────────
const DAILY_TARGET_HOURS = 8.0;

// ── Helpers ─────────────────────────────────────────────────────────────

function skipSundaysBackward(date) {
    const d = new Date(date);
    while (d.getDay() === 0) d.setDate(d.getDate() - 1);
    return d;
}

function previousWorkday(date) {
    const d = new Date(date);
    d.setDate(d.getDate() - 1);
    return skipSundaysBackward(d);
}

function fmt(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Generate the day-by-day blueprint using Aggressive Spilling.
 */
function generateBlueprint(data) {
    const assignments = [];
    const dailyLoad = {}; // dateStr -> total hours scheduled so far

    // Determine the start date (Today)
    const now = new Date();
    const todayStr = fmt(now);
    const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    // For today, we might only have a fraction of hours left.
    // Let's assume a workday ends at 10 PM (22:00). 
    // If it's 2 PM, we have 8 hours left. If it's 10 PM, 0 hours.
    const endOfWorkDay = new Date(now);
    endOfWorkDay.setHours(22, 0, 0, 0);
    const hoursLeftToday = Math.max(0, (endOfWorkDay - now) / (1000 * 60 * 60));
    const todayCap = Math.min(DAILY_TARGET_HOURS, hoursLeftToday);

    // 1. Pre-process and Sort
    for (const item of data) {
        if (item.error || item.skipFromUI || !item.dueDate) continue;

        let dueStr = item.dueDate; // e.g., '2026-03-10T23:59:00Z'
        let dueDt = new Date(dueStr);

        // Midnight/11:59PM Fix:
        // If the date includes a time component that is 11:59 PM or exactly midnight
        // then we should consider it due on the day before the rollover.
        // Even simpler: Since the user just wants the date visually correct, and date math handles
        // 23:59 as late in the day, we just parse using T12:00:00 to avoid timezone rollovers.
        // However, if the scraper gives "2026-03-10T00:00:00Z" (midnight), that actually means due on 3-09 at 11:59 PM.
        if (dueStr.includes('T00:00') || dueStr.includes('T23:59') || dueStr.includes('T06:59:00.000Z') || dueStr.includes('T05:59:00.000Z')) {
            // For midnight or late night GMT times that generally equal 11:59 PM local, 
            // Just drop the time and use the previous day if it's 00:00.
            if (dueStr.includes('T00:00')) {
                dueDt.setDate(dueDt.getDate() - 1); // Shift back 1 day
            }
        }

        let localDateStr = fmt(dueDt);
        dueDt = new Date(localDateStr + 'T12:00:00'); // Normalize to noon for sorting

        // Filter out completely past-due assignments
        if (dueDt < todayDate) continue;

        // Weekend Clamping:
        // If the final parsed due date falls on a Sunday (0), pull it back to Saturday (6).
        // This ensures the task appears on the visible 6-day dashboard column.
        if (dueDt.getDay() === 0) {
            dueDt.setDate(dueDt.getDate() - 1);
        }

        if (isNaN(dueDt.getTime())) continue;

        const originalTitle = item.originalTitle || item.realWork || 'Unknown';
        const courseName = item.courseName || 'Unknown';
        const itemId = item.id || (Math.random().toString(36).substring(7)); // Fallback ID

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
                blocks = [{ title: item.realWork || originalTitle, hours: Math.round(totalHours * 10) / 10, index: 1 }];
            } else {
                let remaining = totalHours;
                let idx = 1;
                while (remaining > 0) {
                    const h = Math.min(3.0, remaining);
                    blocks.push({
                        title: `${item.realWork || originalTitle} (Part ${idx})`,
                        hours: Math.round(h * 10) / 10,
                        index: idx
                    });
                    remaining -= 3.0;
                    idx++;
                }
            }
        }

        assignments.push({
            id: itemId,
            original: originalTitle,
            course: courseName,
            due: item.dueDate.slice(0, 10),
            dueDate: dueDt,
            blocks: blocks,
        });
    }

    // Sort by due date (earliest due first to be processed later? No, backward scheduling means
    // we should process latest-due first so they can spill into early weeks without blocking early-due tasks.)
    // Actually, processing Earliest-Due first is better because they have less "slack" to spill backward.
    assignments.sort((a, b) => a.dueDate - b.dueDate);

    const blueprint = {};

    function getLoadCap(date) {
        return (fmt(date) === todayStr) ? todayCap : DAILY_TARGET_HOURS;
    }

    function findSpaceBackward(targetDate, hours, earliestAllowed = null, maxLookbackDate = null) {
        let cursor = skipSundaysBackward(targetDate);

        // If the target is already in the past, cannot schedule
        if (cursor < todayDate) return null;

        while (true) {
            const dateStr = fmt(cursor);
            const cap = getLoadCap(cursor);

            if ((dailyLoad[dateStr] || 0) + hours <= cap) {
                return cursor;
            }

            cursor = previousWorkday(cursor);

            // 1. Global Constraint: Never schedule in the past
            // If we run out of valid days, we RETURN NULL to trigger the drop logic.
            if (cursor < todayDate) {
                return null;
            }

            // 2. Safety break: maxLookbackDate (Option 1)
            if (maxLookbackDate && cursor < maxLookbackDate) {
                return null;
            }

            // 3. Earliest allowed (for dependencies) (Option 3)
            if (earliestAllowed && cursor < earliestAllowed) {
                return null;
            }

            // Fallback safety break if no maxLookbackDate is provided
            if (!maxLookbackDate) {
                const dayDiff = (targetDate - cursor) / (1000 * 86400);
                if (dayDiff > 30) {
                    return null;
                }
            }
        }
    }

    function placeBlock(task, block, date) {
        const dateStr = fmt(date);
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
            squeezedHours: block.squeezedHours || 0,
        });
        dailyLoad[dateStr] = (dailyLoad[dateStr] || 0) + block.hours;
    }

    // 2. Process Assignments
    for (const task of assignments) {
        const finalDates = [];
        let lastPlacedDate = previousWorkday(task.dueDate);

        // Option 1: Dynamic Lookback Window from Due Date
        const totalHours = task.blocks.reduce((sum, b) => sum + b.hours, 0);
        // Afford at least 5 days, max 21 days, scaling at 1.0 day/hour
        const maxLookbackDays = Math.min(21, Math.max(5, Math.ceil(totalHours * 1.0)));
        let maxLookbackDate = new Date(task.dueDate);
        maxLookbackDate.setDate(maxLookbackDate.getDate() - maxLookbackDays);
        maxLookbackDate = skipSundaysBackward(maxLookbackDate);

        // Option 3: Enforce maximum block-to-block gap
        let earliestAllowed = null;

        // For multi-block, we go backwards from the end
        let unscheduledHours = 0;
        const placedBlocks = [];

        for (let i = task.blocks.length - 1; i >= 0; i--) {
            const block = task.blocks[i];

            // Ideal start point for this block
            let searchStart = lastPlacedDate;

            // Find space backward
            const validDate = findSpaceBackward(searchStart, block.hours, earliestAllowed, maxLookbackDate);

            if (validDate) {
                placedBlocks.unshift({ block, date: validDate });

                // For the next block (Part i-1), it MUST be at least one workday earlier
                lastPlacedDate = previousWorkday(validDate);

                // Option 3: Next block backwards cannot be more than 4 days earlier than this one
                let nextEarliest = new Date(validDate);
                nextEarliest.setDate(nextEarliest.getDate() - 4);
                earliestAllowed = skipSundaysBackward(nextEarliest);
            } else {
                // Drop the block and tally the lost hours
                unscheduledHours += block.hours;
            }
        }

        // Guarantee at least one block exists to show the user the assignment.
        // If entirely unschedulable, force Part 1 onto the day before it's due, ignoring constraints.
        if (placedBlocks.length === 0 && task.blocks.length > 0) {
            let forcedDate = skipSundaysBackward(previousWorkday(task.dueDate));
            if (forcedDate < todayDate) forcedDate = todayDate; // absolute minimum

            placedBlocks.push({ block: task.blocks[0], date: forcedDate });

            // Re-calculate the dropped hours since we rescued one block
            unscheduledHours = task.blocks.slice(1).reduce((sum, b) => sum + b.hours, 0);
        }

        // Output placed blocks to the blueprint, bubbling up the unscheduled hours warning to the FIRST visible block
        if (placedBlocks.length > 0 && unscheduledHours > 0) {
            placedBlocks[0].block.squeezedHours = unscheduledHours;
        }

        placedBlocks.forEach(p => placeBlock(task, p.block, p.date));
    }

    // Final Sort by Date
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

// Export for service worker
if (typeof self !== 'undefined') {
    self.generateBlueprint = generateBlueprint;
}

// popup_v3.js — UpShift Dashboard (Serverless)
// Reads blueprint from chrome.storage.local, triggers sync via background.js

// --- Configuration ---


// --- Mock Data (fallback for offline dev) ---
const MOCK_ASSIGNMENTS = [
    { id: '1', title: 'Calculus HW1', course: 'Calculus', estimate: 3, day: 'Mon', status: 'upcoming', fragmentId: 'calc-hw1' },
    { id: '2', title: 'History Reading1', course: 'History', estimate: 2, day: 'Mon', status: 'upcoming', fragmentId: 'hist-r1' },
    { id: '3', title: 'Biology HW1', course: 'Biology', estimate: 3, day: 'Tues', status: 'upcoming' },
    { id: 's1', title: 'Religion paper', course: 'Religion', estimate: 5, dueDate: 'Fri', sidebar: 'this-week' },
    { id: 'c1', title: 'Biology Test', course: 'Biology', estimate: 6, dueDate: 'Next Fri', sidebar: 'coming-up' },
];

const DAY_NAMES = ['Sun', 'Mon', 'Tues', 'Wed', 'Thurs', 'Fri', 'Sat'];

// --- State ---
let currentWeekOffset = 0;
let cachedBlueprint = null;
let checkedTasks = new Set();
let hiddenCourses = new Set();

// --- Initialization ---
document.addEventListener('DOMContentLoaded', () => {
    initDashboard();
});

function initDashboard() {
    // Load checked tasks and hidden courses first
    chrome.storage.local.get(['checkedTasks', 'hiddenCourses'], (res) => {
        if (res.checkedTasks) {
            checkedTasks = new Set(res.checkedTasks);
        }
        if (res.hiddenCourses) {
            hiddenCourses = new Set(res.hiddenCourses);
        }

        // Now continue with data loading
        loadDataAndRender();
    });
}

async function loadDataAndRender() {
    updateStatusText('Loading...');
    let data;
    if (USE_MOCK_DATA) {
        data = MOCK_ASSIGNMENTS;
        updateStatusText('Using mock data');
    } else {
        data = await loadFromStorage();
    }

    if (!data || data.length === 0) {
        updateStatusText('No schedule yet — click Sync Now');
        setupNavListeners();
        return;
    }

    const courseColorMap = buildCourseColorMap(data);
    const fragments = groupFragments(data);

    renderFilters(data, courseColorMap);
    renderPlanner(data, courseColorMap, fragments);
    renderSidebar(data, courseColorMap);
    updateTotalHours(data);
    setupFragmentListeners();
    setupHighlightListeners();
    setupNavListeners();
}

/**
 * Load blueprint from chrome.storage.local.
 */
async function loadFromStorage() {
    return new Promise((resolve) => {
        chrome.storage.local.get(['blueprint', 'lastSync'], (result) => {
            if (!result.blueprint) {
                resolve([]);
                return;
            }

            cachedBlueprint = result.blueprint;
            const data = transformBlueprint(result.blueprint);

            if (result.lastSync) {
                const ago = timeSince(new Date(result.lastSync));
                updateStatusText(`Synced ${ago} ago • ${data.filter(i => i.day).length} blocks this week`);
            }

            resolve(data);
        });
    });
}

/**
 * Transform blueprint into popup's flat array format.
 */
function transformBlueprint(blueprint) {
    const items = [];
    const now = new Date();

    const targetMonday = getMonday(now);
    targetMonday.setDate(targetMonday.getDate() + (currentWeekOffset * 7));

    const targetSaturday = new Date(targetMonday);
    targetSaturday.setDate(targetSaturday.getDate() + 5);

    const nextWeekEnd = new Date(targetMonday);
    nextWeekEnd.setDate(nextWeekEnd.getDate() + 13);

    const assignmentTotals = {};

    for (const [dateStr, tasks] of Object.entries(blueprint)) {
        const date = new Date(dateStr + 'T12:00:00');

        for (const task of tasks) {
            const key = task.original || task.task;
            if (!assignmentTotals[key]) {
                assignmentTotals[key] = {
                    title: task.original || task.task,
                    course: task.course,
                    totalHours: 0,
                    hoursThisWeek: 0,
                    dueDate: task.due,
                    id: task.id,
                    squeezedHours: 0 // Track unscheduled hours at the assignment level
                };
            }
            assignmentTotals[key].totalHours += task.hours;

            // If any part of this assignment triggered a squeeze warning, track it globally for the assignment
            if (task.squeezedHours > 0) {
                assignmentTotals[key].squeezedHours += task.squeezedHours;
            }

            if (date >= targetMonday && date <= targetSaturday) {
                assignmentTotals[key].hoursThisWeek += task.hours;

                const dayName = DAY_NAMES[date.getDay()];
                items.push({
                    id: `${task.id}-${dateStr}-${task.blockIndex || 0}`,
                    assignmentId: task.id,
                    title: task.task.includes(':') ? task.task.split(':').pop().trim() : task.task,
                    originalTitle: task.original || task.task,
                    course: task.course,
                    estimate: Math.round(task.hours * 10) / 10,
                    day: dayName,
                    status: 'upcoming',
                    fragmentId: task.totalBlocks > 1 ? task.id : undefined,
                    dueDate: task.due || undefined,
                    squeezedHours: task.squeezedHours || 0,
                });
            }
        }
    }

    // Pass the global assignment-level squeezedHours down to the visible blocks 
    // so the warning icon ALWAYS displays on screen if they are behind, even if Part 1 (the original flag holder) 
    // was scheduled last week and isn't visible right now.
    items.forEach(item => {
        const key = item.originalTitle || item.title;
        if (assignmentTotals[key] && assignmentTotals[key].squeezedHours > 0) {
            // Only attach the warning to block index 1, OR if block index 1 isn't visible, attach it to whatever block is on screen
            // For simplicity, let's just ensure if it has squeezedHours globally, the block we render shows it 
            // to guarantee the user sees the warning.
            item.squeezedHours = assignmentTotals[key].squeezedHours;
        }
    });

    // Sidebar items
    for (const [key, info] of Object.entries(assignmentTotals)) {
        if (!info.dueDate) continue;

        // Only display tasks in the 'This Week' sidebar if they actually have real work hours 
        // scheduled to be executed *within* this visible week. 
        if (info.hoursThisWeek > 0) {
            const due = new Date(info.dueDate + 'T23:59:59');
            items.push({
                id: `sidebar-tw-${info.id}`,
                assignmentId: info.id,
                title: info.title,
                course: info.course,
                estimate: Math.round(info.totalHours * 10) / 10,
                dueDate: formatDueDate(due),
                sidebar: 'this-week',
            });
        }
    }

    return items;
}

// ── Rendering ───────────────────────────────────────────────────────────

function renderFilters(data, colorMap) {
    const filterContainer = document.getElementById('course-filters');
    if (!filterContainer) return;

    const courses = Object.keys(colorMap).sort();

    filterContainer.innerHTML = courses.map(course => {
        const cProps = colorMap[course];
        const isHidden = hiddenCourses.has(course);
        return `
            <div class="course-chip c-${cProps.colorIndex} ${isHidden ? 'inactive' : ''}" data-course="${course}" title="${course}">
                <div class="chip-checkbox"></div>
                ${cProps.symbol}
            </div>
        `;
    }).join('');
}

function renderPlanner(data, colorMap, fragments) {
    const days = ['Mon', 'Tues', 'Wed', 'Thurs', 'Fri', 'Sat'];

    const monday = getMonday(new Date());
    monday.setDate(monday.getDate() + (currentWeekOffset * 7));
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dayDates = days.map((_, i) => {
        const d = new Date(monday);
        d.setDate(d.getDate() + i);
        return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
    });

    const dailyTotals = {};
    days.forEach(day => {
        dailyTotals[day] = data.filter(a => a.day === day).reduce((sum, t) => sum + t.estimate, 0);
    });

    const activeTotals = Object.values(dailyTotals).filter(t => t > 0);
    const maxHrs = activeTotals.length > 0 ? Math.max(...activeTotals) : 0;
    const minHrs = activeTotals.length > 0 ? Math.min(...activeTotals) : 0;

    days.forEach(day => {
        const column = document.querySelector(`.day-column[data-day="${day}"]`);
        if (!column) return;

        const container = column.querySelector('.task-list');
        const header = column.querySelector('.day-header');

        // Filter out hidden courses
        const dayTasks = data.filter(a => a.day === day && !hiddenCourses.has(a.course));
        const totalHrs = Math.round(dayTasks.reduce((sum, t) => sum + t.estimate, 0) * 10) / 10;

        let icon = '';
        if (totalHrs > 0) {
            if (totalHrs === maxHrs) icon = totalHrs >= 8 ? '🔥🔥' : '🔥';
            else if (totalHrs === minHrs) icon = totalHrs <= 1 ? '❄️❄️' : '❄️';
        } else {
            icon = '🌴';
        }

        header.innerHTML = `${day} <span class="day-date">${dayDates[days.indexOf(day)]}</span> <span class="day-stats">${totalHrs} hrs ${icon}</span>`;

        container.innerHTML = dayTasks.map((task) => {
            const cProps = colorMap[task.course];
            const isChecked = checkedTasks.has(task.id);
            const fragmentGroup = task.fragmentId ? fragments[task.fragmentId] : null;
            const isLinked = fragmentGroup && fragmentGroup.active;

            // Determine task number (only if part of a multi-time block assignment)
            let taskNumHtml = '';

            // Format due date for display
            let dueDateLabel = '';
            if (task.dueDate) {
                const d = new Date(task.dueDate + 'T23:59:59');
                if (!isNaN(d)) {
                    dueDateLabel = formatDueDate(d);
                } else {
                    dueDateLabel = task.dueDate; // fallback: use raw string
                }
            }

            // Force MAIN title to be the parent assignment name. 
            // Subtitle should be the specific sub-task or break-down block name.
            let mainTitle = task.originalTitle || task.title;
            // Strip any leftover "(Part X)" directly from the parent task name just in case
            mainTitle = mainTitle.replace(/\s*\(Part \d+\)$/, '');

            let subTitle = '';

            // If the specific task or block name is different from the parent assignment name
            if (task.title && task.title !== task.originalTitle) {
                subTitle = task.title.replace(/\s*\(Part \d+\)$/, ''); // Strip "(Part X)" from subtitle if we handle numbering below
            }

            const partMatch = task.title.match(/\(Part (\d+)\)$/);
            if (task.totalBlocks && task.blockIndex) {
                // Formatting: "Read Chapter 1 (Part 1 of 3)" or just "Part 1 of 3"
                if (subTitle && subTitle !== `Part ${task.blockIndex}`) {
                    subTitle = `${subTitle} (Part ${task.blockIndex} of ${task.totalBlocks})`;
                } else {
                    subTitle = `Part ${task.blockIndex} of ${task.totalBlocks}`;
                }
                taskNumHtml = `<span class="task-number">${task.blockIndex}.</span>`;
            } else if (partMatch) {
                if (subTitle && subTitle !== `Part ${partMatch[1]}`) {
                    subTitle = `${subTitle} (Part ${partMatch[1]})`;
                } else {
                    subTitle = `Part ${partMatch[1]}`;
                }
                taskNumHtml = `<span class="task-number">${partMatch[1]}.</span>`;
            }

            const squeezedHtml = task.squeezedHours > 0
                ? `<span class="squeezed-warning" title="Warning: ${task.squeezedHours}h could not be scheduled because your daily 8-hour limit is full.">⚠️ +${task.squeezedHours}h unscheduled</span>`
                : '';

            return `
        <div class="task-card c-${cProps.colorIndex} ${isChecked ? 'checked' : ''}"
             data-id="${task.id}"
             data-assignment-id="${task.assignmentId}"
             data-fragment="${isLinked ? task.fragmentId : ''}">
             
          <div class="task-header">
             <div class="task-header-main">
               ${taskNumHtml} 
               <div class="task-title-inline">
                 ${mainTitle} ${squeezedHtml} ${subTitle ? `<span class="task-subtitle-inline">(${subTitle})</span>` : ''}
               </div>
             </div>
             <div class="task-header-right">
               <span class="task-course-badge" title="${task.course}">${cProps.symbol}</span>
               <span class="task-time-inline">${task.estimate}h</span>
             </div>
          </div>

          <div class="task-details">
             <div class="task-course">${cProps.symbol} [${task.course}]</div>
             ${dueDateLabel ? `<div class="task-due">📅 Due: ${dueDateLabel}</div>` : ''}
             ${isLinked ? `
               <div class="fragment-indicator">
                 <span class="link-dot fragment-color-${fragmentGroup.colorIndex}"></span>
                 <span>Linked Fragment</span>
               </div>
             ` : ''}
          </div>
        </div>
      `;
        }).join('');
    });
}

function renderSidebar(data, colorMap) {
    const thisWeekList = document.getElementById('this-week-list');

    // Group all active sidebar items by course
    const activeTasks = data.filter(a => a.sidebar === 'this-week' && !hiddenCourses.has(a.course));

    const byCourse = {};
    activeTasks.forEach(task => {
        if (!byCourse[task.course]) {
            byCourse[task.course] = [];
        }
        byCourse[task.course].push(task);
    });

    if (Object.keys(byCourse).length === 0) {
        thisWeekList.innerHTML = '<div style="color: var(--text-secondary); font-size: 0.8rem;">No assignments due this week.</div>';
        return;
    }

    let html = '';

    // Render each course block
    for (const [course, items] of Object.entries(byCourse)) {
        const cProps = colorMap[course];
        html += `<div class="sidebar-course-group">
            <div class="sidebar-course-title c-${cProps.colorIndex}">${cProps.symbol} ${course}</div>
            <div class="sidebar-course-items">`;

        html += items.map(renderSidebarItem).join('');

        html += `</div></div>`;
    }

    thisWeekList.innerHTML = html;
}

function renderSidebarItem(item) {
    return `
    <div class="sidebar-item" data-assignment-id="${item.assignmentId}">
      <div class="item-info">
        <span class="item-title">${item.title}</span>
        <span class="item-sub">Due: ${item.dueDate}</span>
      </div>
      <span class="item-time">${item.estimate}h</span>
    </div>
  `;
}

function updateTotalHours(data) {
    const total = data.filter(a => a.day && !hiddenCourses.has(a.course)).reduce((sum, a) => sum + a.estimate, 0);
    document.getElementById('total-hours').textContent = Math.round(total * 10) / 10;
}

// ── Event Listeners ─────────────────────────────────────────────────────

function setupHighlightListeners() {
    const planner = document.getElementById('planner-columns');
    planner?.addEventListener('mouseover', (e) => {
        const card = e.target.closest('.task-card');
        if (card) {
            const assignmentId = card.getAttribute('data-assignment-id');
            if (assignmentId) {
                document.querySelectorAll(`.sidebar-item[data-assignment-id="${assignmentId}"]`).forEach(el => {
                    el.classList.add('highlight');
                });
            }
        }
    });

    planner?.addEventListener('mouseout', (e) => {
        const card = e.target.closest('.task-card');
        if (card) {
            const assignmentId = card.getAttribute('data-assignment-id');
            if (assignmentId) {
                document.querySelectorAll(`.sidebar-item[data-assignment-id="${assignmentId}"]`).forEach(el => {
                    el.classList.remove('highlight');
                });
            }
        }
    });
}

function setupFragmentListeners() {
    document.querySelectorAll('.task-card[data-fragment]').forEach(card => {
        const fragmentId = card.dataset.fragment;
        if (!fragmentId) return;

        card.addEventListener('mouseenter', () => {
            document.querySelectorAll(`.task-card[data-fragment="${fragmentId}"]`).forEach(s => {
                s.classList.add('expanded');
                s.style.transform = 'scale(1.05)';
                s.style.boxShadow = '0 0 15px rgba(255, 255, 255, 0.2)';
                s.style.zIndex = '10';
            });
        });

        card.addEventListener('mouseleave', () => {
            document.querySelectorAll(`.task-card[data-fragment="${fragmentId}"]`).forEach(s => {
                s.classList.remove('expanded');
                s.style.transform = '';
                s.style.boxShadow = '';
                s.style.zIndex = '';
            });
        });
    });
}

function setupNavListeners() {
    document.getElementById('prev-week')?.addEventListener('click', () => {
        currentWeekOffset--;
        reloadWeek();
    });

    document.getElementById('next-week')?.addEventListener('click', () => {
        currentWeekOffset++;
        reloadWeek();
    });

    // ── Sync Now button ──────────────────────────────────────────────
    const syncBtn = document.getElementById('sync-btn');
    const statusDot = document.querySelector('.status-dot');

    syncBtn?.addEventListener('click', () => {
        syncBtn.disabled = true;
        syncBtn.textContent = '⟳ Syncing...';
        statusDot?.classList.add('syncing');
        statusDot?.classList.remove('error');
        updateStatusText('Starting pipeline...');

        chrome.runtime.sendMessage({ action: 'sync' });
    });

    // ── Task Clicks (Delegated) ──────────────────────────────────────
    document.addEventListener('click', (e) => {
        // Course Toggle Chips
        const chip = e.target.closest('.course-chip');
        if (chip) {
            const course = chip.getAttribute('data-course');
            if (hiddenCourses.has(course)) {
                hiddenCourses.delete(course);
            } else {
                hiddenCourses.add(course);
            }
            chrome.storage.local.set({ hiddenCourses: Array.from(hiddenCourses) });
            reloadWeek();
            return;
        }

        // Handle close modal
        if (e.target.closest('#modal-close')) {
            document.getElementById('assignment-modal').classList.remove('active');
            return;
        }

        // Handle modal backdrop click
        if (e.target.id === 'assignment-modal') {
            document.getElementById('assignment-modal').classList.remove('active');
            return;
        }

        const card = e.target.closest('.task-card');
        if (card) {
            // Checkmark logic (only if clicking near the right edge or a specific checkbox area? 
            // For now, let's say shift-click or double-click to check? Or maybe clicking checking is fine as before, 
            // but the user wants to click to see the popup. Let's make left click open popup, right click check?
            // Actually, we'll retain click for both, but ideally the user asked: "if you click on it, it should have a small popup".
            // Let's toggle check state AND open the modal, or maybe just open modal on click?
            // Let's change checking to require a specific action if needed, or just do both. Let's just open the modal.

            // To preserve check functionality, let's say checking only happens if the element clicked has a certain class, 
            // but currently the whole card is clickable. Let's separate it:
            // For now, toggle check if they click, AND open modal.
            const id = card.getAttribute('data-id');
            const assignmentId = card.getAttribute('data-assignment-id');

            // If they click the card, we want to open the modal
            if (assignmentId) {
                openAssignmentModal(assignmentId);
            }
        }
    });

    // Listen for live status updates from background
    chrome.runtime.onMessage.addListener((msg) => {
        if (msg.type !== 'statusUpdate') return;

        updateStatusText(msg.progress || msg.stage || 'Running...');

        if (!msg.running) {
            const syncBtn = document.getElementById('sync-btn');
            const statusDot = document.querySelector('.status-dot');

            statusDot?.classList.remove('syncing');

            if (msg.stage === 'error') {
                statusDot?.classList.add('error');
                updateStatusText(`Error: ${msg.error}`);
            } else if (msg.stage === 'done') {
                // Reload fresh data from storage
                cachedBlueprint = null;
                loadFromStorage().then(data => {
                    if (data && data.length > 0) {
                        const courseColorMap = buildCourseColorMap(data);
                        const fragments = groupFragments(data);
                        renderFilters(data, courseColorMap);
                        renderPlanner(data, courseColorMap, fragments);
                        renderSidebar(data, courseColorMap);
                        updateTotalHours(data);
                        setupFragmentListeners();
                        setupHighlightListeners();
                    }
                });
            }

            if (syncBtn) {
                syncBtn.disabled = false;
                syncBtn.textContent = '⟳ Sync Now';
            }
        }
    });
}

function openAssignmentModal(assignmentId) {
    if (!cachedBlueprint) return;

    // Find all blocks corresponding to this assignmentId
    const blocks = [];
    let courseName = '';
    let mainTitle = '';
    let dueDateStr = '';

    for (const [dateStr, tasks] of Object.entries(cachedBlueprint)) {
        for (const task of tasks) {
            if (task.id === assignmentId) {
                blocks.push({
                    date: new Date(dateStr + 'T12:00:00'),
                    dateStr: dateStr,
                    task: task.task,
                    hours: task.hours,
                    isDone: checkedTasks.has(`${task.id}-${dateStr}-${task.blockIndex || 0}`)
                });

                if (!courseName) courseName = task.course;
                if (!mainTitle) mainTitle = task.original || task.task.split(':')[0] || task.task;
                if (!dueDateStr) dueDateStr = task.due;
            }
        }
    }

    if (blocks.length === 0) return;

    // Sort blocks by date
    blocks.sort((a, b) => a.date - b.date);

    // Format UI
    const modal = document.getElementById('assignment-modal');
    document.getElementById('modal-title').textContent = mainTitle;

    let dueFormatted = dueDateStr;
    if (dueDateStr) {
        const d = new Date(dueDateStr + 'T23:59:59');
        if (!isNaN(d)) dueFormatted = formatDueDate(d);
    }

    document.getElementById('modal-meta').innerHTML = `
        <span><strong>Course:</strong> ${courseName}</span>
        <span><strong>Due:</strong> ${dueFormatted || 'No Date'}</span>
    `;

    const timelineHtml = blocks.map(b => {
        const isPast = b.date < new Date(new Date().setHours(0, 0, 0, 0));
        return `
            <div class="modal-timeline-item">
                <div class="timeline-date">${formatDueDate(b.date)}</div>
                <div class="timeline-dot-path">
                    <div class="timeline-dot ${b.isDone || isPast ? 'past' : ''}"></div>
                    <div class="timeline-line"></div>
                </div>
                <div class="timeline-content">
                    <div class="task-title">${b.task}</div>
                    <div class="task-meta">${b.hours} hrs</div>
                </div>
            </div>
        `;
    }).join('');

    document.getElementById('modal-timeline').innerHTML = timelineHtml;
    modal.classList.add('active');
}

async function reloadWeek() {
    let data;
    if (USE_MOCK_DATA) {
        data = MOCK_ASSIGNMENTS;
    } else if (cachedBlueprint) {
        data = transformBlueprint(cachedBlueprint);
    } else {
        data = await loadFromStorage();
    }
    if (!data) return;

    const courseColorMap = buildCourseColorMap(data);
    const fragments = groupFragments(data);
    renderFilters(data, courseColorMap);
    renderPlanner(data, courseColorMap, fragments);
    renderSidebar(data, courseColorMap);
    updateTotalHours(data);
    setupFragmentListeners();
    setupHighlightListeners();
}

// ── Utilities ───────────────────────────────────────────────────────────

function getMonday(d) {
    const date = new Date(d);
    const day = date.getDay();
    const diff = date.getDate() - day + (day === 0 ? -6 : 1);
    date.setDate(diff);
    date.setHours(0, 0, 0, 0);
    return date;
}

function formatDueDate(date) {
    const days = ['Sun', 'Mon', 'Tues', 'Wed', 'Thurs', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${days[date.getDay()]}, ${months[date.getMonth()]} ${date.getDate()}`;
}

function updateStatusText(text) {
    const el = document.getElementById('status-text');
    if (el) el.textContent = text;
}

function timeSince(date) {
    const seconds = Math.floor((new Date() - date) / 1000);
    if (seconds < 60) return 'just now';
    const mins = Math.floor(seconds / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h`;
    const days = Math.floor(hrs / 24);
    return `${days}d`;
}

function hashString(str) {
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
    }
    return Math.abs(hash);
}

function getCourseAbbreviation(name) {
    if (!name) return '??';
    // Look anywhere in the string for a course-code like pattern (e.g., "CS 240", "REL C 225", "M COM 320", "C S 240")
    const match = name.trim().match(/\b([A-Za-z]{1,4})\s*([A-Za-z]{0,4})\s*(\d{3,4})\b/);
    if (match) {
        let abbr = match[1].toUpperCase();
        if (match[2]) abbr += ' ' + match[2].toUpperCase();
        abbr += ' ' + match[3];
        return abbr;
    }

    // Fallback acronym generator
    const parts = name.trim().split(/[\s-]+/);
    if (parts.length === 1) {
        return parts[0].substring(0, 3).toUpperCase();
    }
    return (parts[0][0] + parts[1][0]).toUpperCase();
}

function buildCourseColorMap(data) {
    const courses = [...new Set(data.map(a => a.course))];
    const map = {};

    courses.forEach((course) => {
        const hash = hashString(course);
        map[course] = {
            colorIndex: (hash % 8) + 1,
            symbol: getCourseAbbreviation(course)
        };
    });
    return map;
}

function groupFragments(data) {
    const groups = {};
    data.forEach(a => {
        if (a.fragmentId && a.day) {
            if (!groups[a.fragmentId]) groups[a.fragmentId] = { elements: [] };
            groups[a.fragmentId].elements.push(a.id);
        }
    });

    Object.keys(groups).forEach(key => {
        if (groups[key].elements.length > 1) {
            groups[key].active = true;
            // Use hash of fragmentId (assignment id) for a consistent 0-5 text color index
            groups[key].colorIndex = hashString(key) % 6;
        } else {
            groups[key].active = false;
        }
    });

    return groups;
}

    const bp = generateBlueprint([{"id":"test-assign-1","originalTitle":"Squeezed Task","courseName":"CS 101","dueDate":"2026-03-11T00:03:27.396Z","estimatedHours":20,"timeBlocks":[{"title":"Part 1","hours":3,"index":1},{"title":"Part 2","hours":3,"index":2},{"title":"Part 3","hours":3,"index":3},{"title":"Part 4","hours":3,"index":4},{"title":"Part 5","hours":3,"index":5},{"title":"Part 6","hours":3,"index":6},{"title":"Part 7","hours":2,"index":7}],"skipFromUI":false}]);
    console.log('Blueprint: ', JSON.stringify(bp, null, 2));
    
    // Simulate what popup does
    let currentWeekOffset = 0;
    const items = transformBlueprint(bp);
    console.log('Popup Items: ', JSON.stringify(items, null, 2));
