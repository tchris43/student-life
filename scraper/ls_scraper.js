/**
 * LearningSuite Scraper Prototype
 * ================================
 * Fetches assignment data from LearningSuite using provided cookies.
 * Parses the embedded JSON (categories + assignments + scores) from the HTML.
 *
 * Usage: node ls_scraper.js
 */

const fs = require("fs");

// ── Cookies: read from cookies.txt (one line, gitignored) ──────────────
if (!fs.existsSync("cookies.txt")) {
    console.error("Missing cookies.txt! Paste your LS cookies into scraper/cookies.txt (one line).");
    process.exit(1);
}
const COOKIES = fs.readFileSync("cookies.txt", "utf8").trim();

const BASE = "https://learningsuite.byu.edu";

const HEADERS = {
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "en-US,en;q=0.9",
    cookie: COOKIES,
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/144.0.0.0",
};

// ── Helpers ────────────────────────────────────────────────────────────

async function fetchPage(url) {
    const res = await fetch(url, { headers: HEADERS, redirect: "follow" });
    if (!res.ok) throw new Error("HTTP " + res.status + " for " + url);
    return res.text();
}

function extractJSON(html, key) {
    const re = new RegExp("datastore\\." + key + "\\.reset\\((\\[.*?\\])\\);", "s");
    const m = html.match(re);
    if (!m) return [];
    try { return JSON.parse(m[1]); }
    catch (e) { console.error("  x parse " + key + ":", e.message); return []; }
}

function extractVar(html, name) {
    const m = html.match(new RegExp(name + "\\s*=\\s*['\"]([^'\"]+)['\"]"));
    return m ? m[1] : null;
}

// ── Step 1: Discover courses ──────────────────────────────────────────

async function getCourses() {
    // First fetch the base URL to get redirected and find the subsession
    console.log("Fetching base URL to get subsession...");
    const baseHtml = await fetchPage(BASE);

    // Check for CAS redirect
    if (baseHtml.includes("Central Authentication") || baseHtml.includes("#byuSignInButton")) {
        console.error("x  Cookies expired -- got CAS login page.");
        process.exit(1);
    }

    // Find subsession from the page
    const subMatch = baseHtml.match(/\.([A-Za-z0-9]{4})\//);
    const subsession = subMatch ? subMatch[1] : null;
    console.log("Subsession:", subsession);

    // Now fetch the top page with the subsession
    let topHtml = baseHtml;
    if (subsession) {
        const topUrl = BASE + "/." + subsession + "/student/top";
        console.log("Fetching course list:", topUrl);
        topHtml = await fetchPage(topUrl);
    }

    // Parse courses from the page
    const courses = new Map();
    const re = /href="\.([A-Za-z0-9]{4})\/cid-([A-Za-z0-9_-]{12})\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = re.exec(topHtml)) !== null) {
        const sub = m[1], id = m[2], rawName = m[3].replace(/<[^>]+>/g, "").trim();
        if (rawName.length > 2) {
            const existing = courses.get(id);
            if (!existing || rawName.length > existing.name.length) {
                courses.set(id, { courseID: id, subsession: sub, name: rawName });
            }
        }
    }

    return Array.from(courses.values());
}

// ── Step 2: Scrape one course ──────────────────────────────────────────

async function scrapeCourse(course) {
    const url = BASE + "/." + course.subsession + "/cid-" + course.courseID + "/student/home/assignments";
    console.log("  Fetching:", url);
    const html = await fetchPage(url);

    const categories = extractJSON(html, "categories");
    const assignments = extractJSON(html, "assignments");
    const scores = extractJSON(html, "scores");

    const catMap = {};
    for (const c of categories) catMap[c.id] = c;

    console.log("  Found " + categories.length + " categories, " + assignments.length + " assignments, " + scores.length + " scores");

    // Build score lookup by assignment gradebook ID
    const scoreMap = {};
    for (const s of scores) {
        scoreMap[s.gbAssignmentID || s.assignmentID] = s;
    }

    return {
        course: course.name,
        courseID: course.courseID,
        termStart: extractVar(html, "global_firstDayOfPeriod"),
        termEnd: extractVar(html, "global_lastDayOfPeriod"),
        categories: categories.map(function (c) {
            return {
                id: c.id, title: c.title, weight: c.weight,
                extraCredit: c.extraCredit, lowScoresToDrop: c.lowScoresToDrop,
            };
        }),
        assignments: assignments.map(function (a) {
            const cat = catMap[a.categoryID] || {};
            const score = scoreMap[a.gbAssignmentID] || null;
            return {
                id: a.id,
                name: a.name,
                dueDate: a.dueDate,
                fullDueTime: a.fullDueTime,
                points: a.points,
                weight: a.weight,
                categoryWeight: cat.weight || null,
                category: cat.title || a.categoryID,
                description: a.description,
                extraCredit: a.extraCredit,
                allowLateSubmission: a.allowLateSubmission,
                latePenalty: a.latePenalty,
                onlineSubmission: a.onlineSubmission,
                type: a.type,
                score: score,
            };
        }),
    };
}

// ── Main ───────────────────────────────────────────────────────────────

async function main() {
    console.log("=== LearningSuite Scraper ===\n");

    const courses = await getCourses();
    console.log("\nFound " + courses.length + " course(s):");
    for (const c of courses) console.log("  - " + c.name);

    if (courses.length === 0) {
        console.error("No courses found. Check cookies.");
        process.exit(1);
    }

    const allData = { courses: courses.map(function (c) { return { name: c.name, courseID: c.courseID }; }), courseData: [] };

    for (const course of courses) {
        console.log("\n== Scraping: " + course.name + " ==");
        try {
            allData.courseData.push(await scrapeCourse(course));
        } catch (e) {
            console.error("  x Error: " + e.message);
        }
    }

    // Save
    fs.writeFileSync("ls_data_taylor.json", JSON.stringify(allData, null, 2));

    var total = 0;
    for (const d of allData.courseData) total += d.assignments.length;
    console.log("\n=== Done! Saved to ls_data_taylor.json ===");
    console.log("Total: " + total + " assignments across " + courses.length + " course(s)");
}

main().catch(function (e) { console.error("Fatal:", e); process.exit(1); });
