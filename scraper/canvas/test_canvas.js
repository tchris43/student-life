/**
 * test_canvas.js
 * 
 * Node.js runner to test the Canvas Scraper logic locally.
 * Requires `scraper/canvas_cookies.txt` to exist with valid cookies.
 */

const fs = require('fs');
const path = require('path');
const { getCourses, getAssignmentGroups, cleanHTML, extractURLs } = require('./canvas_api');

// Path to validity cookies
const COOKIE_FILE = path.join(__dirname, '..', 'canvas_cookies.txt');

async function runTest() {
    console.log("🚀 Starting Canvas Scraper Test...");

    // 1. Read Cookies
    if (!fs.existsSync(COOKIE_FILE)) {
        console.error("❌ Cookie file not found!");
        console.error(`👉 Please create: ${COOKIE_FILE}`);
        console.error("   Paste your 'canvas_session' and '_csrf_token' cookies there.");
        process.exit(1);
    }

    const cookieString = fs.readFileSync(COOKIE_FILE, 'utf8').trim();
    console.log("✅ Cookies loaded.");

    try {
        // 2. Fetch Courses
        console.log("\n📚 Fetching Courses...");
        const courses = await getCourses(cookieString);

        // console.log("DEBUG: Response Type:", typeof courses);
        // console.log("DEBUG: Response Value:", JSON.stringify(courses, null, 2).substring(0, 500)); // Log first 500 chars

        if (!Array.isArray(courses)) {
            console.error("❌ Expected an array of courses, but got:", courses);
            return;
        }

        console.log(`✅ Found ${courses.length} courses.`);

        if (courses.length === 0) {
            console.log("⚠️ No active courses found. Check enrollment_state or term.");
            return;
        }

        // Print Course List
        courses.forEach(c => console.log(`   - [${c.id}] ${c.name} (${c.term?.name || 'No Term'})`));

        // 3. Fetch Assignments for ALL courses (Sequential to avoid rate limits)
        let fullData = [];

        for (const course of courses) {
            console.log(`\n📝 Fetching Assignments for: ${course.name} (${course.id})...`);
            try {
                const groups = await getAssignmentGroups(course.id, cookieString);

                let assignmentCount = 0;
                if (Array.isArray(groups)) {
                    groups.forEach(g => {
                        if (g.assignments) {
                            assignmentCount += g.assignments.length;
                            // Add cleaned text versions for assignments
                            g.assignments.forEach(a => {
                                a.description_text = cleanHTML(a.description);
                            });
                        }
                    });
                }

                console.log(`   ✅ Found ${groups.length} groups with ${assignmentCount} assignments.`);

                fullData.push({
                    course: {
                        id: course.id,
                        name: course.name,
                        code: course.course_code,
                        syllabus_text: cleanHTML(course.syllabus_body),
                        syllabus_links: extractURLs(course.syllabus_body)
                    },
                    assignmentGroups: groups
                });

            } catch (err) {
                console.error(`   ❌ Failed to fetch assignments for ${course.name}:`, err.message);
            }
        }

        // Save full dump for inspection
        const dumpPath = path.join(__dirname, 'canvas_dump.json');
        const dump = {
            timestamp: new Date().toISOString(),
            data: fullData
        };

        fs.writeFileSync(dumpPath, JSON.stringify(dump, null, 2));
        console.log(`\n💾 Saved FULL JSON dump to: ${dumpPath}`);

    } catch (error) {
        console.error("\n❌ Test Failed!");
        console.error("Error Message:", error.message);
        if (error.cause) console.error("Cause:", error.cause);
        // console.error("Stack:", error.stack); 
    }
}

runTest();
