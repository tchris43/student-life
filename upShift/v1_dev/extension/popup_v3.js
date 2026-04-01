// popup_v3.js — UpShift Dashboard (Serverless)
// Reads blueprint from chrome.storage.local, triggers sync via background.js

// --- Configuration ---
const USE_MOCK_DATA = false;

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
let currentQuickSyncCourse = null;
let feedbackLog = {}; // keyed by assignmentId → { direction, suggestedHours, ... }

function toCourseTag(courseName) {
    const name = String(courseName || 'course').toLowerCase();
    const match = name.match(/[a-z]{2,}\s*\d{2,4}[a-z]?/i);
    if (match) return match[0].replace(/\s+/g, '');
    return name.split('-')[0].trim().replace(/\s+/g, '').slice(0, 10) || 'course';
}

async function loadLastCourses() {
    return new Promise((resolve) => {
        chrome.storage.local.get(['lastCourses'], (res) => {
            resolve(Array.isArray(res.lastCourses) ? res.lastCourses : []);
        });
    });
}

async function renderQuickSyncButtons() {
    const container = document.getElementById('quick-sync-list');
    if (!container) return;

    const courses = await loadLastCourses();
    if (!courses.length) {
        container.innerHTML = '<span class="item-sub">Run full sync once to load course buttons.</span>';
        return;
    }

    container.innerHTML = courses.map(c => {
        const label = `Sync ${toCourseTag(c.name)}`;
        const safeId = String(c.id || '').replace(/"/g, '&quot;');
        const safeName = String(c.name || '').replace(/"/g, '&quot;');
        return `<button class="sync-btn quick-sync-btn" data-course-id="${safeId}" data-course-name="${safeName}">${label}</button>`;
    }).join('');

    container.querySelectorAll('.quick-sync-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const courseId = btn.getAttribute('data-course-id');
            const courseName = btn.getAttribute('data-course-name');
            const syncBtn = document.getElementById('sync-btn');
            const statusDot = document.querySelector('.status-dot');

            currentQuickSyncCourse = {
                id: courseId,
                name: courseName
            };

            syncBtn && (syncBtn.disabled = true);
            statusDot?.classList.add('syncing');
            statusDot?.classList.remove('error');

            container.querySelectorAll('.quick-sync-btn').forEach(b => b.disabled = true);
            btn.textContent = `⟳ ${toCourseTag(courseName)}...`;
            updateStatusText(`Starting sync for ${courseName}...`);

            chrome.runtime.sendMessage({ action: 'sync', targetCourse: courseId || courseName });
        });
    });
}

// --- Initialization ---
document.addEventListener('DOMContentLoaded', () => {
    initDashboard();
});

function initDashboard() {
    // Load checked tasks and hidden courses first
    chrome.storage.local.get(['checkedTasks', 'hiddenCourses', 'feedbackLog'], (res) => {
        if (res.checkedTasks) {
            checkedTasks = new Set(res.checkedTasks);
        }
        if (res.hiddenCourses) {
            hiddenCourses = new Set(res.hiddenCourses);
        }
        if (res.feedbackLog) {
            feedbackLog = res.feedbackLog;
        }

        // Check for auth tokens before loading data
        checkTokensAndSync();
    });
}

function checkTokensAndSync() {
    chrome.runtime.sendMessage({ action: 'checkTokens' }, (response) => {
        if (chrome.runtime.lastError || !response) {
            // Can't check tokens — just load normally
            loadDataAndRender();
            renderQuickSyncButtons();
            return;
        }

        const authContainer = document.getElementById('auth-buttons');
        const canvasBtn = document.getElementById('sync-canvas-btn');
        const lsBtn = document.getElementById('sync-ls-btn');
        const syncBtn = document.getElementById('sync-btn');

        const missingCanvas = !response.hasCanvas;
        const missingLS = !response.hasLS;

        if (missingCanvas || missingLS) {
            // Show auth buttons for missing tokens
            authContainer.style.display = 'flex';
            canvasBtn.style.display = missingCanvas ? '' : 'none';
            lsBtn.style.display = missingLS ? '' : 'none';

            canvasBtn.addEventListener('click', () => {
                chrome.tabs.create({ url: 'https://byu.instructure.com' });
            });
            lsBtn.addEventListener('click', () => {
                chrome.tabs.create({ url: 'https://learningsuite.byu.edu' });
            });

            if (missingCanvas) {
                updateStatusText('Sign in to Canvas and/or Learning Suite to sync');
            } else {
                updateStatusText('Sign in to Learning Suite to sync all courses');
            }

            // Still load any existing data
            loadDataAndRender();
            renderQuickSyncButtons();
        } else {
            // Both tokens present — hide auth buttons, auto-sync
            authContainer.style.display = 'none';
            syncBtn.disabled = true;
            syncBtn.textContent = '⟳ Syncing...';
            document.querySelector('.status-dot')?.classList.add('syncing');
            updateStatusText('Auto-syncing...');

            chrome.runtime.sendMessage({ action: 'sync' });

            loadDataAndRender();
            renderQuickSyncButtons();
        }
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
        clearRenderedScheduleUI();
        updateStatusText('No schedule yet — click Sync Now');
        setupNavListeners();
        return;
    }

    const allCourses = getAllCoursesFromBlueprint();
    const courseColorMap = buildCourseColorMap(data, allCourses);
    const fragments = groupFragments(data);

    renderFilters(data, courseColorMap);
    renderPlanner(data, courseColorMap, fragments);
    renderSidebar(data, courseColorMap);
    updateTotalTasks(data);
    setupFragmentListeners();
    setupHighlightListeners();
    setupNavListeners();
}

function clearRenderedScheduleUI() {
    document.querySelectorAll('.day-column .task-list').forEach((container) => {
        container.innerHTML = '';
    });

    const thisWeekList = document.getElementById('this-week-list');
    if (thisWeekList) {
        thisWeekList.innerHTML = '<div style="color: var(--text-secondary); font-size: 0.8rem;">No assignments due this week.</div>';
    }

    const filterContainer = document.getElementById('course-filters');
    if (filterContainer) {
        filterContainer.innerHTML = '';
    }

    const totalHours = document.getElementById('total-hours');
    if (totalHours) {
        totalHours.textContent = '0';
    }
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
    targetSaturday.setHours(23, 59, 59, 999);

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
                };
            }
            assignmentTotals[key].totalHours += task.hours;

            if (date >= targetMonday && date <= targetSaturday) {
                assignmentTotals[key].hoursThisWeek += task.hours;

                const rawTaskName = task.task || '';
                // The user wants to strip the redundant class prefix (anything before the first colon)
                // because it's already in the course badge.
                let extractedTitle = rawTaskName;
                const colonIndex = rawTaskName.indexOf(':');
                if (colonIndex > 0) {
                    extractedTitle = rawTaskName.substring(colonIndex + 1).trim();
                }

                // Store the original title for the hover tooltip
                const originalFullTitle = rawTaskName;

                const dayName = DAY_NAMES[date.getDay()];

                items.push({
                    id: `${task.id}-${dateStr}-${task.blockIndex || 0}`,
                    assignmentId: task.id,
                    title: extractedTitle,
                    originalTitle: task.original || task.task,
                    course: task.course,
                    estimate: Math.round(task.hours * 10) / 10,
                    day: dayName,
                    status: 'upcoming',
                    fragmentId: task.totalBlocks > 1 ? task.id : undefined,
                    dueDate: task.due || undefined,
                    blockIndex: task.blockIndex || 0,
                    totalBlocks: task.totalBlocks || 1,
                });
            }
        }
    }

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

        header.innerHTML = `${day} <span class="day-date">${dayDates[days.indexOf(day)]}</span>`;

        // Extract keyword from parentheses for compact display
        function extractKeyword(title) {
            const match = title.match(/\(([^)]+)\)\s*$/);
            return match ? match[1] : title;
        }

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
            // Strip any leftover "(Part X)" directly from the parent task name just in case
            let mainTitle = task.originalTitle || task.title;
            mainTitle = mainTitle.replace(/\s*\(Part \d+\)$/, '');

            let subTitle = '';
            // If the extracted task description is different from the parent assignment name
            if (task.title && task.title !== task.originalTitle) {
                subTitle = task.title.replace(/\s*\(Part \d+\)$/, '');
            }

            // Only format the part tags if this is a multi-block assignment
            if (task.totalBlocks && task.totalBlocks > 1 && task.blockIndex) {
                // Formatting: "Read Chapter 1 (Part 1 of 3)" or just "Part 1 of 3"
                if (subTitle && subTitle !== `Part ${task.blockIndex}`) {
                    subTitle = `${subTitle} (Part ${task.blockIndex} of ${task.totalBlocks})`;
                } else {
                    subTitle = `Part ${task.blockIndex} of ${task.totalBlocks}`;
                }
                taskNumHtml = `<span class="task-number">${task.blockIndex}.</span>`;
            } else {
                // Fallback for older data that natively embedded "(Part X)" in the string,
                // but only if it's considered part of a larger whole.
                // We'll trust the totalBlocks > 1 check primarily now.
                const partMatch = task.title.match(/\(Part (\d+)\)$/);
                if (partMatch) {
                    if (subTitle && subTitle !== `Part ${partMatch[1]}`) {
                        subTitle = `${subTitle} (Part ${partMatch[1]})`;
                    } else {
                        subTitle = `Part ${partMatch[1]}`;
                    }
                    taskNumHtml = `<span class="task-number">${partMatch[1]}.</span>`;
                }
            }

            return `
        <div class="task-card c-${cProps.colorIndex} ${isChecked ? 'checked' : ''}"
             draggable="true"
             data-id="${task.id}"
             data-assignment-id="${task.assignmentId}"
             data-fragment="${isLinked ? task.fragmentId : ''}"
             data-day="${day}">
          <div class="task-header">
             <div class="task-header-main">
               <input type="checkbox" class="task-checkbox" ${isChecked ? 'checked' : ''} title="Mark as done">
               ${taskNumHtml}
               <div class="task-title-inline" title="${task.originalTitle || task.title || ''}">
                 ${extractKeyword(mainTitle)} ${subTitle ? `<span class="task-subtitle-inline">(${subTitle})</span>` : ''}
               </div>
             </div>
             <div class="task-header-right">
               ${(task.totalBlocks || 1) > 1 ? `<span class="task-block-fraction">${task.blockIndex || 1}/${task.totalBlocks}</span>` : ''}
               <button class="delete-task-btn" data-id="${task.id}" title="Delete task">×</button>
             </div>
          </div>
        </div>
      `;
        }).join('');

        // Add the "+" button at the bottom of each day column
        const addBtn = document.createElement('button');
        addBtn.className = 'add-task-btn';
        addBtn.textContent = '+';
        addBtn.title = 'Add a new task';
        addBtn.addEventListener('click', () => addNewTask(day, column, colorMap));
        container.appendChild(addBtn);
    });

    // Set up drag-and-drop after rendering
    setupDragAndDrop();
    // Set up double-click title editing after rendering
    setupInlineEditListeners();
    // Set up check-off listeners
    setupCheckboxListeners();
}

// ── Check-off ───────────────────────────────────────────────────────────

function setupCheckboxListeners() {
    document.querySelectorAll('.task-checkbox').forEach(checkbox => {
        checkbox.addEventListener('change', (e) => {
            e.stopPropagation(); // Don't trigger card click/modal
            const card = checkbox.closest('.task-card');
            const taskId = card.dataset.id;

            if (checkbox.checked) {
                checkedTasks.add(taskId);
                card.classList.add('checked');
            } else {
                checkedTasks.delete(taskId);
                card.classList.remove('checked');
            }

            // Persist to Chrome storage
            chrome.storage.local.set({ checkedTasks: [...checkedTasks] });
        });
    });
}

// ── Drag and Drop ───────────────────────────────────────────────────────

function setupDragAndDrop() {
    const dayColumns = document.querySelectorAll('.day-column');

    // AUDIT: dragstart data is stored in dataTransfer as text — if the task id format
    // changes (e.g., no longer contains dateStr), the move logic in handleDrop will break.
    document.querySelectorAll('.task-card[draggable]').forEach(card => {
        card.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/plain', card.dataset.id);
            e.dataTransfer.effectAllowed = 'move';
            card.classList.add('dragging');
        });
        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            dayColumns.forEach(col => col.classList.remove('drag-over'));
        });
    });

    dayColumns.forEach(col => {
        col.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            col.classList.add('drag-over');
        });
        col.addEventListener('dragleave', () => {
            col.classList.remove('drag-over');
        });
        col.addEventListener('drop', (e) => {
            e.preventDefault();
            col.classList.remove('drag-over');
            const taskId = e.dataTransfer.getData('text/plain');
            const targetDay = col.dataset.day;
            handleTaskDrop(taskId, targetDay);
        });
    });
}

/**
 * Move a task to a different day by updating the cached blueprint in memory.
 * AUDIT: This only updates the in-memory cachedBlueprint and chrome.storage.
 * A full re-sync from background.js will overwrite these manual moves.
 */
function handleTaskDrop(taskId, targetDay) {
    if (!cachedBlueprint) return;

    // Parse the task id format: "{assignmentId}-{dateStr}-{blockIndex}"
    // AUDIT: This parsing assumes the id format from transformBlueprint. If that format
    // changes, this split logic will silently fail and not move the task.
    const parts = taskId.split('-');
    if (parts.length < 4) return; // need at least id-YYYY-MM-DD-blockIndex

    const blockIndex = parseInt(parts[parts.length - 1], 10);
    const oldDateStr = parts.slice(parts.length - 4, parts.length - 1).join('-');
    const assignmentId = parts.slice(0, parts.length - 4).join('-');

    // Calculate the new date from the target day name
    const monday = getMonday(new Date());
    monday.setDate(monday.getDate() + (currentWeekOffset * 7));
    const dayMap = { 'Mon': 0, 'Tues': 1, 'Wed': 2, 'Thurs': 3, 'Fri': 4, 'Sat': 5 };
    const dayOffset = dayMap[targetDay];
    if (dayOffset === undefined) return;

    const newDate = new Date(monday);
    newDate.setDate(newDate.getDate() + dayOffset);
    const newDateStr = fmt(newDate);

    // Don't move if same day
    if (oldDateStr === newDateStr) return;

    // Find the task — verify it exists before removing
    if (!cachedBlueprint[oldDateStr]) {
        console.warn('Drop failed: no blueprint entry for', oldDateStr);
        return;
    }
    const taskIndex = cachedBlueprint[oldDateStr].findIndex(
        t => t.id === assignmentId && (t.blockIndex || 0) === blockIndex
    );
    if (taskIndex === -1) {
        console.warn('Drop failed: task not found in blueprint', { assignmentId, blockIndex, oldDateStr });
        return;
    }

    const [task] = cachedBlueprint[oldDateStr].splice(taskIndex, 1);

    // Clean up empty date entries
    if (cachedBlueprint[oldDateStr].length === 0) {
        delete cachedBlueprint[oldDateStr];
    }

    // Add to the new date
    if (!cachedBlueprint[newDateStr]) cachedBlueprint[newDateStr] = [];
    cachedBlueprint[newDateStr].push(task);

    // Persist the updated blueprint
    chrome.storage.local.set({ blueprint: cachedBlueprint });

    // Re-render
    reloadWeek();
}

function fmt(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

// ── Inline Title Editing ────────────────────────────────────────────────

function setupInlineEditListeners() {
    document.querySelectorAll('.task-card .task-title-inline').forEach(titleEl => {
        titleEl.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            startInlineEdit(titleEl);
        });
    });
}

function startInlineEdit(titleEl) {
    // Don't start editing if already editing
    if (titleEl.querySelector('input')) return;

    const card = titleEl.closest('.task-card');
    if (!card) return;

    const currentText = titleEl.textContent.trim();
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'inline-title-input';
    input.value = currentText;

    // Replace title content with input
    titleEl.textContent = '';
    titleEl.appendChild(input);
    input.focus();
    input.select();

    function commitEdit() {
        const newTitle = input.value.trim() || currentText;
        titleEl.textContent = newTitle;
        titleEl.title = newTitle;

        // Update the cached blueprint in memory
        // AUDIT: This updates the display title (task.task and task.original) in the blueprint.
        // A re-sync will overwrite these edits with server data.
        const taskId = card.dataset.id;
        updateTaskTitleInBlueprint(taskId, newTitle);
    }

    input.addEventListener('blur', commitEdit);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            input.removeEventListener('blur', commitEdit);
            commitEdit();
        }
        if (e.key === 'Escape') {
            input.removeEventListener('blur', commitEdit);
            titleEl.textContent = currentText;
        }
    });
}

function updateTaskTitleInBlueprint(taskId, newTitle) {
    if (!cachedBlueprint) return;

    // Parse task id: "{assignmentId}-{dateStr}-{blockIndex}"
    const parts = taskId.split('-');
    if (parts.length < 4) return;

    const blockIndex = parseInt(parts[parts.length - 1], 10);
    const dateStr = parts.slice(parts.length - 4, parts.length - 1).join('-');
    const assignmentId = parts.slice(0, parts.length - 4).join('-');

    if (!cachedBlueprint[dateStr]) return;

    const task = cachedBlueprint[dateStr].find(
        t => t.id === assignmentId && (t.blockIndex || 0) === blockIndex
    );
    if (task) {
        task.task = newTitle;
        task.original = newTitle;
        chrome.storage.local.set({ blueprint: cachedBlueprint });
    }
}

// ── Add New Task ────────────────────────────────────────────────────────

function addNewTask(dayName, column, colorMap) {
    if (!cachedBlueprint) return;

    // Calculate the date for this day
    const monday = getMonday(new Date());
    monday.setDate(monday.getDate() + (currentWeekOffset * 7));
    const dayMap = { 'Mon': 0, 'Tues': 1, 'Wed': 2, 'Thurs': 3, 'Fri': 4, 'Sat': 5 };
    const dayOffset = dayMap[dayName];
    if (dayOffset === undefined) return;

    const targetDate = new Date(monday);
    targetDate.setDate(targetDate.getDate() + dayOffset);
    const dateStr = fmt(targetDate);

    // Generate a unique id for the new task
    const newId = 'manual-' + Date.now().toString(36);

    const newTask = {
        id: newId,
        task: 'New Task',
        original: 'New Task',
        hours: 1.0,
        course: 'Manual',
        due: dateStr,
        blockIndex: 1,
        totalBlocks: 1,
        squeezedHours: 0,
    };

    // AUDIT: Manually added tasks use course "Manual" which won't match any
    // real course color. buildCourseColorMap will assign a hash-based color,
    // but the color won't appear until the next reloadWeek().
    if (!cachedBlueprint[dateStr]) cachedBlueprint[dateStr] = [];
    cachedBlueprint[dateStr].push(newTask);

    // Persist
    chrome.storage.local.set({ blueprint: cachedBlueprint });

    // Re-render, then immediately start inline editing the new task
    reloadWeek();

    // The new task's popup id will be "{newId}-{dateStr}-1"
    const newPopupId = `${newId}-${dateStr}-1`;
    setTimeout(() => {
        const newCard = document.querySelector(`.task-card[data-id="${newPopupId}"]`);
        if (newCard) {
            const titleEl = newCard.querySelector('.task-title-inline');
            if (titleEl) startInlineEdit(titleEl);
        }
    }, 50);
}

// ── Delete Task ─────────────────────────────────────────────────────────

function deleteTask(popupTaskId) {
    if (!cachedBlueprint) return;

    // Parse the popup id: "{assignmentId}-{dateStr}-{blockIndex}"
    const parts = popupTaskId.split('-');
    if (parts.length < 4) return;

    const blockIndex = parseInt(parts[parts.length - 1], 10);
    const dateStr = parts.slice(parts.length - 4, parts.length - 1).join('-');
    const assignmentId = parts.slice(0, parts.length - 4).join('-');

    if (!cachedBlueprint[dateStr]) return;

    const taskIndex = cachedBlueprint[dateStr].findIndex(
        t => t.id === assignmentId && (t.blockIndex || 0) === blockIndex
    );
    if (taskIndex === -1) return;

    cachedBlueprint[dateStr].splice(taskIndex, 1);

    if (cachedBlueprint[dateStr].length === 0) {
        delete cachedBlueprint[dateStr];
    }

    chrome.storage.local.set({ blueprint: cachedBlueprint });
    reloadWeek();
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
            <div class="sidebar-course-title c-${cProps.colorIndex}">${cProps.symbol}</div>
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
        <span class="item-sub">${item.estimate}h est.</span>
      </div>
      <div class="item-right">
        <span class="item-due">${item.dueDate}</span>
      </div>
    </div>
  `;
}

function updateTotalTasks(data) {
    const total = data.filter(a => a.day && !hiddenCourses.has(a.course)).length;
    document.getElementById('total-tasks').textContent = total;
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
                s.classList.add('link-active');
            });
        });
        card.addEventListener('mouseleave', () => {
            document.querySelectorAll(`.task-card[data-fragment="${fragmentId}"]`).forEach(s => {
                s.classList.remove('link-active');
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

    // ── Reset button ─────────────────────────────────────────────────
    document.getElementById('reset-btn')?.addEventListener('click', () => {
        if (!confirm('Reset all changes? This will undo dismissals, check-offs, and manual moves.')) return;
        // Clear user modifications from storage and reload from last sync
        checkedTasks.clear();
        chrome.storage.local.remove(['checkedTasks', 'blueprintOverrides'], () => {
            // Re-render from the original cached blueprint
            chrome.storage.local.get('blueprint', (res) => {
                if (res.blueprint) {
                    cachedBlueprint = res.blueprint;
                    renderWeek(cachedBlueprint);
                }
            });
        });
    });

    // ── Help button ──────────────────────────────────────────────────
    document.getElementById('help-btn')?.addEventListener('click', () => {
        document.getElementById('help-modal').classList.add('active');
    });
    document.getElementById('help-modal-close')?.addEventListener('click', () => {
        document.getElementById('help-modal').classList.remove('active');
    });
    document.getElementById('help-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'help-modal') {
            document.getElementById('help-modal').classList.remove('active');
        }
    });

    // ── Sync Now button ──────────────────────────────────────────────
    const syncBtn = document.getElementById('sync-btn');
    const statusDot = document.querySelector('.status-dot');

    syncBtn?.addEventListener('click', () => {
        syncBtn.disabled = true;
        syncBtn.textContent = '⟳ Syncing...';
        statusDot?.classList.add('syncing');
        statusDot?.classList.remove('error');
        document.querySelectorAll('.quick-sync-btn').forEach(b => b.disabled = true);
        updateStatusText('Starting pipeline...');

        chrome.runtime.sendMessage({ action: 'sync' });
    });

    // ── Task Clicks (Delegated) ──────────────────────────────────────
    document.addEventListener('click', (e) => {
        // Delete task button
        const deleteBtn = e.target.closest('.delete-task-btn');
        if (deleteBtn) {
            e.stopPropagation();
            const card = deleteBtn.closest('.task-card');
            if (card) deleteTask(card.dataset.id);
            return;
        }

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

        // Task card clicks — no longer open modal (removed for simplicity)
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
                // Hide auth buttons on successful sync
                const authContainer = document.getElementById('auth-buttons');
                if (authContainer) authContainer.style.display = 'none';

                // Reload fresh data from storage
                cachedBlueprint = null;
                loadFromStorage().then(data => {
                    if (data && data.length > 0) {
                        const allCourses = getAllCoursesFromBlueprint();
                        const courseColorMap = buildCourseColorMap(data, allCourses);
                        const fragments = groupFragments(data);
                        renderFilters(data, courseColorMap);
                        renderPlanner(data, courseColorMap, fragments);
                        renderSidebar(data, courseColorMap);
                        updateTotalTasks(data);
                        setupFragmentListeners();
                        setupHighlightListeners();
                    }
                });
                renderQuickSyncButtons();
            }

            if (syncBtn) {
                syncBtn.disabled = false;
                syncBtn.textContent = '⟳ Sync Now';
            }
            document.querySelectorAll('.quick-sync-btn').forEach(b => {
                b.disabled = false;
                const courseName = b.getAttribute('data-course-name');
                b.textContent = `Sync ${toCourseTag(courseName)}`;
            });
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
                    <div class="task-meta">Block ${blocks.indexOf(b) + 1} of ${blocks.length}</div>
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

    const allCourses = getAllCoursesFromBlueprint();
    const courseColorMap = buildCourseColorMap(data, allCourses);
    const fragments = groupFragments(data);
    renderFilters(data, courseColorMap);
    renderPlanner(data, courseColorMap, fragments);
    renderSidebar(data, courseColorMap);
    updateTotalTasks(data);
    updateFeedbackCount();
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
    // Strip semester/year noise so it doesn't get matched as a course code
    const cleaned = name.replace(/\b(Winter|Spring|Summer|Fall|Autumn)\s*\d{4}\b/gi, '').trim();

    // Match course code patterns: "CS 301R", "C S 240", "REL C 225", "SWELL 139"
    // Group 1: dept letters, Group 2: optional second dept word, Group 3: number, Group 4: optional suffix letter
    const match = cleaned.match(/\b([A-Z]{1,6})\s+([A-Z]{1,4}\s+)?(\d{3,4})([A-Z]?)\b/i);
    if (match) {
        let abbr = match[1].toUpperCase();
        if (match[2]) abbr += ' ' + match[2].trim().toUpperCase();
        abbr += ' ' + match[3];
        if (match[4]) abbr += match[4].toUpperCase();
        return abbr;
    }

    // Fallback acronym generator
    const parts = name.trim().split(/[\s-]+/);
    if (parts.length === 1) {
        return parts[0].substring(0, 3).toUpperCase();
    }
    return (parts[0][0] + parts[1][0]).toUpperCase();
}

function getAllCoursesFromBlueprint() {
    if (!cachedBlueprint) return [];
    const courses = new Set();
    for (const tasks of Object.values(cachedBlueprint)) {
        for (const t of tasks) {
            if (t.course) courses.add(t.course);
        }
    }
    return [...courses];
}

function buildCourseColorMap(data, allCourses) {
    // Use allCourses (from full blueprint) if provided, otherwise fall back to current week's data
    const fromData = data.map(a => a.course);
    const courses = [...new Set([...(allCourses || []), ...fromData])];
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

// ── Feedback Export ─────────────────────────────────────────────────────

function updateFeedbackCount() {
    const el = document.getElementById('feedback-count');
    if (!el) return;
    const count = Object.keys(feedbackLog).length;
    el.textContent = count > 0 ? `${count} item${count > 1 ? 's' : ''} flagged` : '';
}

function setupExportButton() {
    const btn = document.getElementById('export-feedback-btn');
    if (!btn) return;

    btn.addEventListener('click', () => {
        btn.disabled = true;
        btn.textContent = '⟳ Packaging...';

        chrome.runtime.sendMessage({ action: 'buildExportBundle' }, (response) => {
            if (chrome.runtime.lastError || !response?.ok) {
                btn.textContent = 'Export failed';
                console.error('Export error:', chrome.runtime.lastError || response?.error);
                setTimeout(() => { btn.textContent = '📦 Export Feedback'; btn.disabled = false; }, 2000);
                return;
            }

            const bundle = response.bundle;
            // Merge latest feedbackLog from popup state (most up-to-date)
            bundle.feedbackLog = feedbackLog;

            const json = JSON.stringify(bundle, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);

            const date = new Date().toISOString().slice(0, 10);
            const a = document.createElement('a');
            a.href = url;
            a.download = `upshift-feedback-${date}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            btn.disabled = false;
            btn.textContent = '📦 Export Feedback';
        });
    });
}
