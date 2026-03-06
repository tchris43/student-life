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
let currentEfficiency = 1.0;
let checkedTasks = new Set();

// --- Initialization ---
document.addEventListener('DOMContentLoaded', () => {
    initDashboard();
});

function initDashboard() {
    // Load efficiency and checked tasks first
    chrome.storage.local.get(['efficiency', 'checkedTasks'], (res) => {
        if (res.efficiency) {
            currentEfficiency = res.efficiency;
            const slider = document.getElementById('efficiency-slider');
            const label = document.getElementById('efficiency-val');
            if (slider) slider.value = currentEfficiency;
            if (label) label.textContent = `${currentEfficiency}x`;
        }
        if (res.checkedTasks) {
            checkedTasks = new Set(res.checkedTasks);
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
                    dueDate: task.due,
                    id: task.id,
                };
            }
            assignmentTotals[key].totalHours += task.hours;

            if (date >= targetMonday && date <= targetSaturday) {
                const dayName = DAY_NAMES[date.getDay()];
                items.push({
                    id: `${task.id}-${dateStr}-${task.blockIndex || 0}`,
                    assignmentId: task.id,
                    title: task.task.includes(':') ? task.task.split(':').pop().trim() : task.task,
                    course: task.course,
                    estimate: task.hours,
                    day: dayName,
                    status: 'upcoming',
                    fragmentId: task.totalBlocks > 1 ? task.id : undefined,
                    dueDate: task.due || undefined,
                });
            }
        }
    }

    // Sidebar items
    for (const [key, info] of Object.entries(assignmentTotals)) {
        if (!info.dueDate) continue;
        const due = new Date(info.dueDate + 'T23:59:59');

        if (due >= targetMonday && due <= targetSaturday) {
            items.push({
                id: `sidebar-tw-${info.id}`,
                assignmentId: info.id,
                title: info.title,
                course: info.course,
                estimate: Math.round(info.totalHours * 10) / 10,
                dueDate: formatDueDate(due),
                sidebar: 'this-week',
            });
        } else if (due > targetSaturday && due <= nextWeekEnd) {
            items.push({
                id: `sidebar-cu-${info.id}`,
                assignmentId: info.id,
                title: info.title,
                course: info.course,
                estimate: Math.round(info.totalHours * 10) / 10,
                dueDate: formatDueDate(due),
                sidebar: 'coming-up',
            });
        }
    }

    return items;
}

// ── Rendering ───────────────────────────────────────────────────────────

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
        const dayTasks = data.filter(a => a.day === day);
        const totalHrs = dailyTotals[day];

        let icon = '';
        if (totalHrs > 0) {
            if (totalHrs === maxHrs) icon = totalHrs >= 8 ? '🔥🔥' : '🔥';
            else if (totalHrs === minHrs) icon = totalHrs <= 1 ? '❄️❄️' : '❄️';
        } else {
            icon = '🌴';
        }

        header.innerHTML = `${day} <span class="day-date">${dayDates[days.indexOf(day)]}</span> <span class="day-stats">${totalHrs} hrs ${icon}</span>`;

        container.innerHTML = dayTasks.map(task => {
            const colorIndex = colorMap[task.course];
            const isChecked = checkedTasks.has(task.id);
            const fragmentGroup = task.fragmentId ? fragments[task.fragmentId] : null;
            const isLinked = fragmentGroup && fragmentGroup.active;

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

            return `
        <div class="task-card c-${colorIndex} ${isChecked ? 'checked' : ''}"
             data-id="${task.id}"
             data-assignment-id="${task.assignmentId}"
             data-fragment="${isLinked ? task.fragmentId : ''}"
             title="${dueDateLabel ? 'Due: ' + dueDateLabel : ''}">
          <div class="task-title">${task.title}</div>
          ${dueDateLabel ? `<div class="task-due">📅 Due: ${dueDateLabel}</div>` : ''}
          <div class="task-meta">
            <span>(${task.estimate} hrs)</span>
            ${isLinked ? `
              <div class="fragment-indicator">
                <span class="link-dot fragment-color-${fragmentGroup.colorIndex}"></span>
                <span>Linked</span>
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
    const comingUpList = document.getElementById('coming-up-list');

    thisWeekList.innerHTML = data.filter(a => a.sidebar === 'this-week').map(renderSidebarItem).join('');
    comingUpList.innerHTML = data.filter(a => a.sidebar === 'coming-up').map(renderSidebarItem).join('');
}

function renderSidebarItem(item) {
    return `
    <div class="sidebar-item" data-assignment-id="${item.assignmentId}">
      <div class="item-info">
        <span class="item-title">${item.title}</span>
        <span class="item-sub">${item.course} (${item.dueDate})</span>
      </div>
      <span class="item-time">${item.estimate} hrs</span>
    </div>
  `;
}

function updateTotalHours(data) {
    const total = data.filter(a => a.day).reduce((sum, a) => sum + a.estimate, 0);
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
                s.style.transform = 'scale(1.05)';
                s.style.boxShadow = '0 0 15px rgba(255, 255, 255, 0.2)';
                s.style.zIndex = '10';
            });
        });

        card.addEventListener('mouseleave', () => {
            document.querySelectorAll(`.task-card[data-fragment="${fragmentId}"]`).forEach(s => {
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

        chrome.runtime.sendMessage({ action: 'sync', efficiency: currentEfficiency });
    });

    // ── Efficiency Slider ──────────────────────────────────────────────
    const slider = document.getElementById('efficiency-slider');
    const sliderVal = document.getElementById('efficiency-val');
    slider?.addEventListener('input', (e) => {
        currentEfficiency = parseFloat(e.target.value);
        if (sliderVal) sliderVal.textContent = `${currentEfficiency}x`;
    });
    slider?.addEventListener('change', () => {
        chrome.storage.local.set({ efficiency: currentEfficiency });
    });

    // ── Task Checkboxes (Delegated) ──────────────────────────────────────
    document.addEventListener('click', (e) => {
        const card = e.target.closest('.task-card');
        if (card) {
            const id = card.getAttribute('data-id');
            const isChecked = card.classList.toggle('checked');
            if (isChecked) {
                checkedTasks.add(id);
            } else {
                checkedTasks.delete(id);
            }
            chrome.storage.local.set({ checkedTasks: Array.from(checkedTasks) });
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

function buildCourseColorMap(data) {
    const courses = [...new Set(data.map(a => a.course))];
    const map = {};
    courses.forEach((course, index) => { map[course] = (index % 8) + 1; });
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

    let colorIndex = 0;
    Object.keys(groups).forEach(key => {
        if (groups[key].elements.length > 1) {
            groups[key].active = true;
            groups[key].colorIndex = colorIndex % 6;
            colorIndex++;
        } else {
            groups[key].active = false;
        }
    });

    return groups;
}
