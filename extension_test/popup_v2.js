// popup.js - Student Life Planner Dashboard Logic

// --- Configuration ---
const USE_MOCK_DATA = true; // Toggle for development

// --- Mock Data (Based on image.png) ---
const MOCK_ASSIGNMENTS = [
    // Monday
    { id: '1', title: 'Calculus HW1', course: 'Calculus', estimate: 3, day: 'Mon', status: 'upcoming', fragmentId: 'calc-hw1' },
    { id: '2', title: 'History Reading1', course: 'History', estimate: 2, day: 'Mon', status: 'upcoming', fragmentId: 'hist-r1' },

    // Tuesday
    { id: '3', title: 'Biology HW1', course: 'Biology', estimate: 3, day: 'Tues', status: 'upcoming' },
    { id: '4', title: 'Religion Rough draft', course: 'Religion', estimate: 2, day: 'Tues', status: 'upcoming', fragmentId: 'rel-paper' },

    // Wednesday
    { id: '5', title: 'Calculus Hw2', course: 'Calculus', estimate: 3, day: 'Wed', status: 'upcoming' },
    { id: '6', title: 'Biology Test Prep', course: 'Biology', estimate: 2, day: 'Wed', status: 'upcoming' },

    // Thursday
    { id: '7', title: 'History Reading2', course: 'History', estimate: 2, day: 'Thurs', status: 'upcoming' },
    { id: '8', title: 'Religion Polish draft', course: 'Religion', estimate: 1, day: 'Thurs', status: 'upcoming', fragmentId: 'rel-paper' },
    { id: '9', title: 'History Paper', course: 'History', estimate: 2, day: 'Thurs', status: 'upcoming', fragmentId: 'hist-paper' },

    // Friday
    { id: '10', title: 'Religion Finish Paper', course: 'Religion', estimate: 1, day: 'Fri', status: 'upcoming', fragmentId: 'rel-paper' },
    { id: '11', title: 'Biology Hw2', course: 'Biology', estimate: 3, day: 'Fri', status: 'upcoming' },
    { id: '12', title: 'History Paper', course: 'History', estimate: 1, day: 'Fri', status: 'upcoming', fragmentId: 'hist-paper' },

    // Saturday
    { id: '13', title: 'Biology Test Study', course: 'Biology', estimate: 1, day: 'Sat', status: 'upcoming' },
    { id: '14', title: 'Hist paper', course: 'History', estimate: 2, day: 'Sat', status: 'upcoming', fragmentId: 'hist-paper' },

    // Sidebar "This Week" (Sorting by due date soon)
    { id: 's1', title: 'Religion paper', course: 'Religion', estimate: 5, dueDate: 'Fri', sidebar: 'this-week' },
    { id: 's2', title: 'Biology Hw2', course: 'Biology', estimate: 3, dueDate: 'Fri', sidebar: 'this-week' },
    { id: 's3', title: 'Calculus Hw2', course: 'Calculus', estimate: 3, dueDate: 'Thurs', sidebar: 'this-week' },
    { id: 's4', title: 'History Reading2', course: 'History', estimate: 2, dueDate: 'Thurs', sidebar: 'this-week' },

    // Sidebar "Coming Up"
    { id: 'c1', title: 'Biology Test', course: 'Biology', estimate: 6, dueDate: 'Next Fri', sidebar: 'coming-up' },
    { id: 'c2', title: 'Hist. Paper', course: 'History', estimate: 8, dueDate: 'Next Wed', sidebar: 'coming-up' },
];

// --- initialization ---
document.addEventListener('DOMContentLoaded', () => {
    initDashboard();
});

async function initDashboard() {
    const data = USE_MOCK_DATA ? MOCK_ASSIGNMENTS : await loadFromStorage();

    const courseColorMap = buildCourseColorMap(data);
    const fragments = groupFragments(data);

    renderPlanner(data, courseColorMap, fragments);
    renderSidebar(data, courseColorMap);
    updateTotalHours(data);
    setupEventListeners();
}

/**
 * Maps unique courses to color indices (c-1 to c-8)
 */
function buildCourseColorMap(data) {
    const courses = [...new Set(data.map(a => a.course))];
    const map = {};
    courses.forEach((course, index) => {
        map[course] = (index % 8) + 1;
    });
    return map;
}

/**
 * Identifies assignments that are part of a fragment group
 * and assigns unique colors for groups with multiple connected tasks.
 */
function groupFragments(data) {
    const groups = {};
    data.forEach(a => {
        // Only count fragments that are scheduled in the Mon-Sat grid
        if (a.fragmentId && a.day) {
            if (!groups[a.fragmentId]) groups[a.fragmentId] = { elements: [] };
            groups[a.fragmentId].elements.push(a.id);
        }
    });

    // Assign distinct color indices for CSS classes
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

/**
 * Renders the Mon-Sat planner columns
 */
function renderPlanner(data, colorMap, fragments) {
    const days = ['Mon', 'Tues', 'Wed', 'Thurs', 'Fri', 'Sat'];

    // Pre-calculate daily totals to find heaviest/lightest days
    const dailyTotals = {};
    days.forEach(day => {
        dailyTotals[day] = data.filter(a => a.day === day).reduce((sum, task) => sum + task.estimate, 0);
    });

    const activeTotals = Object.values(dailyTotals).filter(from => from > 0);
    const maxHrs = activeTotals.length > 0 ? Math.max(...activeTotals) : 0;
    const minHrs = activeTotals.length > 0 ? Math.min(...activeTotals) : 0;

    days.forEach(day => {
        const column = document.querySelector(`.day-column[data-day="${day}"]`);
        if (!column) return;

        const container = column.querySelector('.task-list');
        const header = column.querySelector('.day-header');

        const dayTasks = data.filter(a => a.day === day);
        const totalHrs = dailyTotals[day];

        // Determine the icon dynamically based on relative workload
        let icon = '';
        if (totalHrs > 0) {
            if (totalHrs === maxHrs) {
                icon = totalHrs >= 8 ? '🔥🔥' : '🔥'; // Double for extreme heavy
            } else if (totalHrs === minHrs) {
                icon = totalHrs <= 1 ? '❄️❄️' : '❄️'; // Double for extreme light
            }
        } else if (totalHrs === 0) {
            icon = '🌴'; // Free day icon
        }

        // Update the header
        header.innerHTML = `${day} <span class="day-stats">${totalHrs} hrs ${icon}</span>`;

        container.innerHTML = dayTasks.map(task => {
            const colorIndex = colorMap[task.course];
            const fragmentGroup = task.fragmentId ? fragments[task.fragmentId] : null;
            const isLinked = fragmentGroup && fragmentGroup.active;

            return `
        <div class="task-card c-${colorIndex}"
             data-id="${task.id}"
             data-fragment="${isLinked ? task.fragmentId : ''}">
          <div class="task-title">${task.title}</div>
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

/**
 * Renders the "This Week" and "Coming Up" sidebars
 */
function renderSidebar(data, colorMap) {
    const thisWeekList = document.getElementById('this-week-list');
    const comingUpList = document.getElementById('coming-up-list');

    const thisWeekItems = data.filter(a => a.sidebar === 'this-week');
    const comingUpItems = data.filter(a => a.sidebar === 'coming-up');

    thisWeekList.innerHTML = thisWeekItems.map(item => renderSidebarItem(item)).join('');
    comingUpList.innerHTML = comingUpItems.map(item => renderSidebarItem(item)).join('');
}

function renderSidebarItem(item) {
    return `
    <div class="sidebar-item">
      <div class="item-info">
        <span class="item-title">${item.title}</span>
        <span class="item-sub">${item.course} (${item.dueDate})</span>
      </div>
      <span class="item-time">${item.estimate} hrs</span>
    </div>
  `;
}

/**
 * Calculates and updates total weekly hours
 */
function updateTotalHours(data) {
    // Only count hours for items scheduled in the Mon-Sat planner
    const total = data
        .filter(a => a.day)
        .reduce((sum, a) => sum + a.estimate, 0);

    document.getElementById('total-hours').textContent = total;
}

/**
 * Setup hover effects for fragment highlighting
 */
function setupEventListeners() {
    document.querySelectorAll('.task-card[data-fragment]').forEach(card => {
        const fragmentId = card.dataset.fragment;
        if (!fragmentId) return;

        card.addEventListener('mouseenter', () => {
            document.querySelectorAll(`.task-card[data-fragment="${fragmentId}"]`).forEach(sibling => {
                sibling.style.transform = 'scale(1.05)';
                sibling.style.boxShadow = '0 0 15px rgba(255, 255, 255, 0.2)';
                sibling.style.zIndex = '10';
            });
        });

        card.addEventListener('mouseleave', () => {
            document.querySelectorAll(`.task-card[data-fragment="${fragmentId}"]`).forEach(sibling => {
                sibling.style.transform = '';
                sibling.style.boxShadow = '';
                sibling.style.zIndex = '';
            });
        });
    });
}

/**
 * Load real data from storage (placeholder for later)
 */
async function loadFromStorage() {
    return new Promise((resolve) => {
        chrome.storage.local.get(['assignments'], (result) => {
            resolve(result.assignments || []);
        });
    });
}
