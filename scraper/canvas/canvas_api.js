/**
 * canvas_api.js
 * 
 * Core logic for fetching data from Canvas API.
 * Designed to work in both Chrome Extension (Content Script) and Node.js (for testing).
 */

const BASE_URL = 'https://byu.instructure.com/api/v1';

// Standard headers to make Canvas happy
const DEFAULT_HEADERS = {
    "accept": "application/json+canvas-string-ids, application/json",
    "x-requested-with": "XMLHttpRequest"
};

/**
 * Wrapper for fetch that handles Authentication.
 * 
 * @param {string} endpoint - API endpoint (e.g., '/courses')
 * @param {object} options - Standard fetch options
 * @param {string|null} cookieString - (Optional) Manual cookie string for Node.js testing
 * @returns {Promise<any>} JSON response
 */
async function fetchCanvas(endpoint, options = {}, cookieString = null) {
    const url = `${BASE_URL}${endpoint}`;

    // Merge headers
    const headers = { ...DEFAULT_HEADERS, ...(options.headers || {}) };

    // If running in Node.js with a cookie string, add it to headers
    if (cookieString) {
        headers['Cookie'] = cookieString;
    }

    const fetchOptions = {
        ...options,
        headers,
        // In browser, this tells it to send the session cookies automatically
        // In Node.js, this is ignored/irrelevant if we manually set Cookie header
        credentials: 'include'
    };

    console.log(`📡 Fetching: ${url}`);

    try {
        const response = await fetch(url, fetchOptions);

        if (!response.ok) {
            throw new Error(`Canvas API Error: ${response.status} ${response.statusText}`);
        }

        // Remove "while(1);" prefix if present (Canvas security feature)
        // Canvas adds this to prevent JSON hijacking

        const text = await response.text();
        // console.log("DEBUG: Raw Text Length:", text.length);
        // console.log("DEBUG: First 100 chars:", JSON.stringify(text.substring(0, 100)));

        const cleanText = text.replace(/^while\(1\);/, '').trim();

        return JSON.parse(cleanText);

    } catch (error) {
        console.error(`❌ Fetch Failed: ${error.message}`);
        throw error;
    }
}

/**
 * Step 1: Get Active Courses
 * Includes grading standard, syllabus, and term dates.
 */
async function getCourses(cookieString = null) {
    const params = new URLSearchParams();
    params.append('enrollment_type', 'student');
    params.append('enrollment_state', 'active');

    // Explicitly append array items
    const includes = ['total_scores', 'syllabus_body', 'term'];
    includes.forEach(inc => params.append('include[]', inc));

    params.append('per_page', '50');

    return fetchCanvas(`/courses?${params.toString()}`, {}, cookieString);
}

/**
 * Step 2: Get Assignments & Submissions
 * Fetches all assignment groups, which include nested assignments and submissions.
 */
async function getAssignmentGroups(courseId, cookieString = null) {
    const params = new URLSearchParams();

    // Explicitly append array items to ensure "include[]=x&include[]=y" format
    const includes = ['assignments', 'submission', 'all_dates', 'score_statistics'];
    includes.forEach(inc => params.append('include[]', inc));

    params.append('override_assignment_dates', 'false');
    params.append('per_page', '50');

    return fetchCanvas(`/courses/${courseId}/assignment_groups?${params.toString()}`, {}, cookieString);
}

/**
 * Step 3: Get Modules (including nested items)
 * Returns the full module tree — each module contains its items (Pages, Assignments, Quizzes, etc.)
 */
async function getModules(courseId, cookieString = null) {
    const params = new URLSearchParams();
    params.append('include[]', 'items');
    params.append('per_page', '100');
    return fetchCanvas(`/courses/${courseId}/modules?${params.toString()}`, {}, cookieString);
}

/**
 * Step 4: Get a single Page's content
 * @param {string|number} courseId
 * @param {string} pageSlug - The page's URL slug (e.g., "module-1-overview-what-is-software-engineering")
 * @returns {Promise<{title: string, body: string, ...}>} Page object with HTML body
 */
async function getPage(courseId, pageSlug, cookieString = null) {
    return fetchCanvas(`/courses/${courseId}/pages/${pageSlug}`, {}, cookieString);
}

// Export for Node.js/Testing
/**
 * Converts messy HTML syllabus/description into readable plain text.
 * @param {string} html 
 * @returns {string}
 */
function cleanHTML(html) {
    if (!html) return "";

    // If we're in a browser environment, use the DOM for perfect cleaning
    if (typeof document !== 'undefined') {
        const div = document.createElement("div");
        div.innerHTML = html;
        return div.innerText || div.textContent || "";
    }

    // Node.js fallback (Regex based)
    return html
        .replace(/<br\s*\/?>/gi, "\n")              // <br> to newline
        .replace(/<\/p>/gi, "\n\n")                // </p> to double newline
        .replace(/<\/div>/gi, "\n")                // </div> to newline
        .replace(/<[^>]+>/g, "")                   // Strip all other tags
        .replace(/&nbsp;/g, " ")                   // Handle non-breaking spaces
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
        .replace(/[ \t]+/g, " ")                   // Multiple spaces to one
        .replace(/\n\s*\n\s*\n/g, "\n\n")          // Max 2 consecutive newlines
        .trim();
}

/**
 * Extracts external URLs from HTML (hrefs + raw text).
 * @param {string} html 
 * @returns {string[]}
 */
function extractURLs(html) {
    if (!html) return [];

    const urls = [];
    const seen = new Set();

    // 1. Extract from href attributes
    const hrefRegex = /href=["'](https?:\/\/[^"']+)["']/g;
    let match;
    while ((match = hrefRegex.exec(html)) !== null) {
        let url = match[1];
        if (!seen.has(url) && !url.includes('instructure.com')) {
            seen.add(url);
            urls.push(url);
        }
    }

    // 2. Extract raw URLs from text (that might not be in hrefs)
    const rawRegex = /(https?:\/\/[^\s<>"')]+)/g;
    while ((match = rawRegex.exec(html)) !== null) {
        let url = match[1];
        if (!seen.has(url) && !url.includes('instructure.com')) {
            seen.add(url);
            urls.push(url);
        }
    }

    return urls;
}

// Export for Node.js/Testing
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        getCourses,
        getAssignmentGroups,
        getModules,
        getPage,
        cleanHTML,
        extractURLs
    };
}
