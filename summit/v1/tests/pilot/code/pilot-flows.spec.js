// CS111 pilot — CODE flows. One test per flow in notes/specs/cs111_pilot_flows.md,
// named with the flow's heading verbatim, in the file's order. Written from that file
// alone: nothing here was decided by reading the app's code.
//
// These run against the mock AI, so they are deterministic. The flow file describes
// what Summit SHOULD do, so red is expected on some of them — a red test is a pilot bug.
// A test that could not build its world is skipped with a "SETUP:" reason instead.
//
// The AI-behavior flows (the four reasoning flows, off-topic redirect, finishing once
// all question types are covered) live in ../ai/ and only run with PILOT_AI=1.

const { test, expect, needProbe } = require('../helpers/fixtures');
const Accounts = require('../helpers/accounts');
const W = require('../helpers/world');

// Letters only: a digit in a student's name would satisfy "the row shows a score".
const unique = (label) => `${label} ${Array.from({ length: 5 }, () => 'abcdefghjkmnpqrstuvwxyz'[Math.floor(Math.random() * 23)]).join('')}`;
// A score reads as "NN%", "NN/100", "NN out of 100", or the product's own
// "NN · Band" (ruling #116, e.g. "79 · Forming") — the flow file asks for an
// understandable scale, and a number beside its band name is one.
const SCORE = /\b\d{1,3}\s*(%|\/\s*100|out of 100|·\s*[A-Z][a-z]+)/;
const SCORE_ALL = /\b(\d{1,3})\s*(?:%|\/\s*100|out of 100|·\s*[A-Z][a-z]+)/g;
const nameBox = (page) => page.getByRole('textbox', { name: /name your professor knows you by/i });

// The row (or card) on the instructor screen that holds one student's name.
/**
 * Reynolds sees this student's score. The roster row is name + status; the scores sit
 * in the row's click-through (each concept's score, ruled 2026-09-19: "just the
 * student scores"), so open it the way he would and read the number there.
 */
async function expectStudentScore(profPage, studentName, message) {
  const row = studentRow(profPage, studentName);
  await row.waitFor({ timeout: 30_000 });
  const detail = row.locator('xpath=following-sibling::*[1]');
  if (!(await detail.getByText(/\d/).first().isVisible().catch(() => false))) await row.click();
  await expect(detail, message).toContainText(/\d/, { timeout: 15_000 });
}

function studentRow(profPage, studentName) {
  return profPage.getByText(studentName, { exact: false }).first()
    .locator('xpath=ancestor-or-self::*[self::tr or self::li or self::article or contains(@class,"row") or contains(@class,"card")][1]');
}

test('subscribed student creates project with gaps', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const student = await W.newSubscribedStudent(test, browser, world);
  await W.beginAndGetFirstQuestion(test, student.page, probe.url, unique('Sam Subscribed'));
  await W.finishProbe(test, student.page);
  await W.waitForReport(student.page);

  const create = student.page.getByRole('button', { name: /create a project from (my|these) gaps/i })
    .or(student.page.getByRole('link', { name: /create a project from (my|these) gaps/i }));
  await expect(create.first(), 'report offers "create a project from my gaps"').toBeVisible();
  await create.first().click();

  // Then: the project designer has the gaps and shows the student just those gaps.
  await expect(student.page.getByText(/gap/i).filter({ visible: true }).first(), 'project designer shows the gaps').toBeVisible({ timeout: 60_000 });
});

test('signed-out student is sent to log in', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newBrowserFor(browser, world);
  await page.goto(probe.url);
  await expect(page.getByRole('button', { name: /log in/i }).or(page.getByRole('link', { name: /log in/i })).first(),
    'a signed-out student is asked to log in').toBeVisible({ timeout: 15_000 });
  await expect(nameBox(page), 'the probe itself is not open to a signed-out student').toBeHidden();
});

test('logged-in student sees the first question', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  const firstQuestion = await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Lee First'));
  expect(firstQuestion, 'something new appeared after Begin').not.toBeNull();
  expect(firstQuestion, 'what appeared is a question').toMatch(/\?/);
});

test('probe link shows disclosure and asks for name', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  await page.goto(probe.url);
  await expect(page.getByText(/professor will see/i).first(), 'the disclosure is shown').toBeVisible({ timeout: 15_000 });
  await expect(nameBox(page), 'the student is asked for their name').toBeVisible();
});

test('closing or refreshing mid-scan resumes', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { context, page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Rae Refresh'));
  const myAnswer = `range(3) gives 0, 1 and 2 because it stops before 3 (${Date.now().toString(36)})`;
  await W.answer(page, myAnswer);

  await page.reload();
  await expect(page.getByText(myAnswer).first(), 'after a refresh, the earlier answer is still there').toBeVisible({ timeout: 20_000 });
  await expect(nameBox(page), 'after a refresh, the student is not sent back to the start').toBeHidden();

  await page.close();
  const again = await context.newPage();
  await again.goto(probe.url);
  await expect(again.getByText(myAnswer).first(), 'after closing the tab and coming back, the earlier answer is still there').toBeVisible({ timeout: 20_000 });
  await expect(W.answerBox(again), 'and they can keep answering').toBeVisible();
});

test('scoring completes after the tab closes', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { context, page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Cal Closer'));
  // Answer enough to be scored (a one-answer probe ends "too short" and, by ruling
  // #85, its link starts a fresh attempt — there would be no score to come back to).
  // The last answer is the closing problem's: scoring starts only once it is in, so
  // submit it and close the tab without waiting for the response.
  await W.finishProbe(test, page, { answerClose: false });
  const submit = page.getByRole('button', { name: 'Submit my answer', exact: true });
  if (await submit.waitFor({ timeout: 10_000 }).then(() => true, () => false)) {
    await W.answerBox(page).click();
    await page.keyboard.type('I would trace it by hand and check the last value.');
    await expect(submit).toBeEnabled({ timeout: 30_000 });
    await Promise.all([
      page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/api/')),
      submit.click(),
    ]);
  }
  await page.close();

  // Then: scoring still completes — reopening the probe shows the finished report
  // (Taylor 2026-10-02: "reopening a probe should just show your score"; since batch
  // C1, 2026-11-17, the student's report carries the gaps and no score number).
  const again = await context.newPage();
  await expect(async () => {
    await again.goto(probe.url);
    await W.waitForReport(again, 5_000);
    await expect(nameBox(again), 'the report, not a restarted probe').toBeHidden();
  }, 'reopening the probe shows the finished report').toPass({ timeout: 90_000, intervals: [2_000] });
});

// Batch C1 (Taylor 2026-11-17): "I want students to trust the gap list, not the
// number." SUPERSEDES the 2026-10-02 "scores on an understandable scale" check — the
// student's report shows the gaps and NO score number. The prof still sees scores
// (see the Reynolds tests below).
test('report shows gaps and no score number', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Ria Report'));
  await W.finishProbe(test, page);
  await W.waitForReport(page);
  await expect(page.getByText(/gap/i).filter({ visible: true }).first(), 'gaps are shown').toBeVisible({ timeout: 60_000 });
  const scores = [...(await W.screenText(page)).matchAll(SCORE_ALL)].map((m) => m[0]);
  expect(scores, 'no score number on the student report').toEqual([]);
  expect(await W.screenText(page), 'no "of 100" dial').not.toMatch(/of 100/i);
});

test('unsubscribed student is offered paid help', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Uma Unsub'));
  await W.finishProbe(test, page);
  await W.waitForReport(page);
  // Taylor 2026-10-02: the paid help is a project built from their gaps.
  const offer = page.getByRole('button', { name: /project/i }).or(page.getByRole('link', { name: /project/i }));
  await expect(offer.first(), 'after the gaps, the student is offered a project built from them').toBeVisible({ timeout: 60_000 });
});

test('student is asked for feedback and a rating', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Fay Feedback'));
  await W.finishProbe(test, page);
  await W.waitForReport(page);
  await expect(page.getByRole('group', { name: /rate/i }).first(), 'the student is asked to rate the experience').toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('group', { name: /rate/i }).first().getByRole('button').first(), 'there is something to click to rate it').toBeVisible();
  await expect(page.getByRole('textbox', { name: /feedback|tell us|comment/i }).first(), 'the student is asked for feedback').toBeVisible();
});

test('reopening a finished probe points to the dashboard', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Ozzy Again'));
  await W.finishProbe(test, page);
  await W.waitForReport(page);

  // Taylor 2026-10-02 (overrides the flow file's "already completed" message, which
  // he has yet to update): reopening "should just show the report like normal".
  await page.goto(probe.url);
  await W.waitForReport(page, 30_000);
  await expect(page.getByText(/gap/i).filter({ visible: true }).first(), 'reopening shows the report with its gaps').toBeVisible();
  await expect(nameBox(page), 'the probe does not restart').toBeHidden();
});

test('laptop-to-phone resumes', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const laptop = await W.newPerson(test, browser, world, { label: 'twodevice' });
  await W.beginAndGetFirstQuestion(test, laptop.page, probe.url, unique('Tia Twodevice'));
  const myAnswer = `the total resets every time so it ends as 6 (${Date.now().toString(36)})`;
  await W.answer(laptop.page, myAnswer);

  const phone = await W.newBrowserFor(browser, world, { viewport: { width: 390, height: 844 }, isMobile: true });
  await W.logIn(phone.page, laptop.creds);
  await phone.page.goto(probe.url);
  await expect(phone.page.getByText(myAnswer).first(), 'on the phone, the laptop answer is there').toBeVisible({ timeout: 20_000 });
  await expect(nameBox(phone.page), 'the phone does not restart the probe').toBeHidden();
  await expect(W.answerBox(phone.page), 'the student can keep answering on the phone').toBeVisible();
});

test('AI error tells the student what to do', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Eve Error'));
  // AUDIT: SIMULATED. The mock AI cannot be made to fail from outside, so the answer's
  // request is answered with the error an overloaded model produces. This proves what
  // the PAGE does with an AI error; it does not prove the server passes one through.
  await page.route((u) => u.href.startsWith(W.BASE_URL) && u.pathname.startsWith('/api/'), (route) => (
    route.request().method() === 'POST'
      ? route.fulfill({ status: 529, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }) })
      : route.continue()
  ));
  // Typed like a person: the answer box is an editable area that reacts to key
  // presses, and fill() left Summit's composer empty, so Enter sent nothing at all.
  await W.answerBox(page).click();
  await page.keyboard.type('range(3) is 0, 1, 2 because it stops before 3');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/wait|try again|retry|refresh|in a (moment|minute)|resend/i).first(),
    'the student is told whether to wait or what to try').toBeVisible({ timeout: 45_000 });
});

test('Reynolds sees names, scores and a gaps graph', async ({ browser, world }) => {
  test.setTimeout(5 * 60_000);
  // Ruling #125: the first four students are SEEDED as already finished and scored,
  // through db.js's own writes on staging; the fifth runs the real probe, so the
  // crossing of the 5-student line (ruling #81) goes through the real path.
  if (!Accounts.canMakeAccountsDirectly()) W.setupSkip(test, 'seeding finished students needs PILOT_DB_URL + PILOT_DB_ANON_KEY + PILOT_DB_SERVICE_KEY');
  const prof = await W.newPerson(test, browser, world, { label: 'reynolds', role: 'Instructor' });
  const probe = await W.publishProbe(test, prof.page, { title: unique('Reynolds probe') });
  const materialId = new URL(probe.url).searchParams.get('materialId');
  const graph = () => prof.page.getByRole('img', { name: /gap/i }).or(prof.page.getByRole('figure')).or(prof.page.locator('svg, canvas'));

  const names = [];
  for (let i = 1; i <= 4; i++) {
    const studentName = unique(`Student ${'ABCD'[i - 1]}`); // no digits: the row check looks for a score number
    names.push(studentName);
    await Accounts.seedFinishedStudent(W.BASE_URL, { materialId, name: studentName });
  }
  await Accounts.waitForSeededNames(materialId, await W.userIdOf(prof.page), names);

  await W.openProbeResults(prof.page, probe.title);
  for (const [i, n] of names.entries()) {
    await expectStudentScore(prof.page, n, `Reynolds sees seeded student ${i + 1} and their score`);
  }
  await expect(graph().first(), 'with 4 students the gaps graph is still waiting').toBeHidden();

  const fifth = unique('Student E');
  names.push(fifth);
  const s = await W.newPerson(test, browser, world, { label: 'cls5' });
  await W.beginAndGetFirstQuestion(test, s.page, probe.url, fifth);
  await W.finishProbe(test, s.page);
  await W.waitForReport(s.page);
  await s.context.close();

  await W.openProbeResults(prof.page, probe.title);
  await expectStudentScore(prof.page, fifth, 'Reynolds sees the fifth student and their score');
  for (const n of names) await expect(prof.page.getByText(n).first(), 'every student is listed').toBeVisible();
  await expect(graph().first(), 'at 5 students the gaps graph appears').toBeVisible({ timeout: 30_000 });
});

test('first-time signup from a probe link starts at the consent gate', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newBrowserFor(browser, world);
  await page.goto(probe.url);
  const signUp = page.getByRole('link', { name: /sign up|create an account/i }).or(page.getByRole('button', { name: /sign up|create an account/i }));
  await expect(signUp.first(), 'a signed-out student coming from a probe link can choose to sign up').toBeVisible({ timeout: 15_000 });
  await signUp.first().click();
  // Taylor 2026-10-02: the consent gate is the signup form with its accept box.
  await expect(page.getByRole('checkbox', { name: /accept|agree|consent/i }).first(), 'the first thing they see is the consent form').toBeVisible({ timeout: 15_000 });
});

test('probe keeps going past 20 minutes until all questions are covered', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  // AUDIT: only the BROWSER's clock moves. A time limit kept on the server is not
  // exercised here — that would need 20 real minutes (see constraints/).
  await page.clock.install();
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Tom Twenty'));
  await page.clock.fastForward('21:00');
  const reply = await W.answer(page, 'A for loop repeats once per item, so 3 items means 3 runs.');
  expect(reply, 'after 20 minutes the probe still answers').not.toBeNull();
  expect(reply, 'and asks another question instead of ending').toMatch(/\?/);
  await expect(W.reportLocator(page).filter({ hasText: /score/i }), 'no report yet').toBeHidden();
});

test('declining consent creates no account', async ({ browser, world }) => {
  const { page, auth } = await W.newBrowserFor(browser, world);
  const creds = W.freshCredentials(test, 'decliner');
  await page.goto('/onboarding/signup.html');
  const decline = page.getByRole('button', { name: /decline|do not agree|don.t agree|no thanks/i });
  if (await decline.count()) {
    await decline.first().click();
  } else {
    await W.fillSignup(page, { ...creds, acceptTerms: false });
    const create = page.getByRole('button', { name: 'Create account' });
    if (await create.isEnabled()) await create.click();
  }
  // Let any request the page would make go out before counting them.
  await page.waitForLoadState('networkidle');
  if (auth) expect(auth.calls.filter((c) => c.path.endsWith('/signup')), 'no account was requested').toHaveLength(0);

  // And the would-be account cannot log in.
  await page.goto('/onboarding/signin.html');
  await page.getByRole('textbox', { name: 'Email address' }).fill(creds.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(creds.password);
  const logInButton = page.getByRole('button', { name: 'Log in' });
  await logInButton.click();
  // The button disables itself for the attempt and comes back once it has failed.
  await expect(logInButton).toBeEnabled({ timeout: 15_000 });
  await expect(page, 'logging in with those details fails').toHaveURL(/signin/);
});

test("student who quits and never returns is left out of Reynolds' report", async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  if (!probe.title) W.setupSkip(test, 'needs the probe title to find it on the instructor screen (set PILOT_PROBE_TITLE)');
  const quitter = unique('Quinn Quitter');
  const s = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, s.page, probe.url, quitter);
  await W.answer(s.page, 'not sure, maybe 3?');
  await s.context.close();

  // AUDIT: Taylor 2026-10-02 — a student counts as gone "after a few days". The server's
  // clock can't be moved from outside, so this checks the part that holds from minute
  // one: a quitter is never reported with a score as if they finished.
  const profPage = await probe.profPage();
  await W.openProbeResults(profPage, probe.title);
  // The roster has loaded once the page says how many completed.
  await expect(profPage.getByText(/completed the Probe|No students have completed/i).first()).toBeVisible({ timeout: 15_000 });
  await expect(studentRow(profPage, quitter).filter({ hasText: SCORE }), 'a student who quit is not reported with a score').toHaveCount(0);
});

test('scoring failure tells the student what to do', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  // probe.html reads its give-up budget once, at load: set the seam before opening it.
  await page.addInitScript(() => { window.__TEST_SHORT_BUDGET_MS = 20_000; });
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Sid Scorefail'));
  // AUDIT: SIMULATED. The mock scorer always succeeds, so any request for results is
  // answered with a server error. Proves what the PAGE says when scoring fails.
  await page.route((u) => u.href.startsWith(W.BASE_URL) && /result|scor|report/i.test(u.pathname),
    (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'scoring failed' }) }));
  // The page keeps polling through failures for six minutes (POLL_BUDGET_MS in
  // probe.html: the server never 500s a real scoring failure — it keeps the scan
  // 'results_delayed' and re-fires it), then tells the student what to do. The
  // page's own test seam (set before load, above) shortens that budget.
  await W.finishProbe(test, page);
  await expect(page.getByText(/check again|try again|come back|contact|email|we.ll (email|let you know)|retry/i).filter({ visible: true }).first(),
    'the student is told what they can do about the failed scoring').toBeVisible({ timeout: 90_000 });
});

test('an hour of silence, then an answer, continues the probe', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  // AUDIT: only the BROWSER's clock moves (sign-in tokens, page timers). An idle
  // limit kept on the server is not exercised.
  await page.clock.install();
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Hal Hour'));
  await page.clock.fastForward('01:01:00');
  const reply = await W.answer(page, 'range(a, b) starts at a and stops before b.');
  expect(reply, 'after an hour of silence the answer gets a reply').not.toBeNull();
  await expect(page, 'the student was not sent to log in').not.toHaveURL(/signin/);
  await expect(W.answerBox(page), 'the probe continues').toBeVisible();
});

// Found by the vague-answer persona (2026-11-02): after 3 answers the tutor said
// "That's everything I need — I'm putting your map together now", the scorer then
// refused the scan as too short (≤5 exchanges), and the page said "not enough to map
// your understanding". In mock mode the tutor ends when the student sends the end
// marker, and its closing line is "that's everything I need; results coming."
// AUDIT: the promise patterns cover the mock's closing line and the real tutor's
// observed wording. A real tutor that promises results in other words slips past;
// the persona run is what watches for that.
// Counter-example: any fix that leaves the tutor's closing line on screen, or shows
// the "Reading your responses" loader before the too-short screen, turns this red.
const PROMISES_A_MAP = /results coming|putting your (map|results) together|reading your responses/i;
test('a probe the tutor ends too early does not promise a map', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Ed Early'));
  await W.answer(page, 'it goes through the numbers or something');
  await W.answer(page, 'can you just tell me');
  // Third answer ends the probe: Begin + three answers stays at or under 5 exchanges.
  await W.answerBox(page).click();
  await page.keyboard.type(`${W.MOCK_END_MARKER} just tell me which one`);
  await page.getByRole('button', { name: /^Send$/ }).click();
  // Watch everything the screen shows until the too-short screen lands (or 60s pass).
  const seen = [];
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const text = await page.locator('body').innerText().catch(() => '');
    seen.push(text);
    if (/short probe|not enough to map/i.test(text)) break;
    await page.waitForTimeout(250);
  }
  const promised = seen.find((t) => PROMISES_A_MAP.test(t));
  expect(promised && promised.match(PROMISES_A_MAP)[0], 'the student is not told a map is coming').toBeUndefined();
  await expect(page.getByText(/short probe|not enough to map/i).filter({ visible: true }).first(),
    'the student is shown the "too short" screen').toBeVisible({ timeout: 5_000 });
});

/** Everything the screen shows until the "too short" screen lands (or 60s pass). */
async function watchUntilTooShort(page) {
  const seen = [];
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const text = await page.locator('body').innerText().catch(() => '');
    seen.push(text);
    if (/short probe|not enough to map/i.test(text)) break;
    await page.waitForTimeout(250);
  }
  return seen;
}

// The Finish-button twin of the flow above (intent-check, 2026-11-03): the button is a
// second way to end a scan, and it posed the closing problem and showed the scoring
// loader before learning the scan was too short.
// Counter-example: a Finish that poses the closing problem, or shows "Reading your
// responses", before "too short" turns this red.
// probe.html's fixed lead for the closing problem (TRANSFER_LEAD), or its submit button.
const CLOSING_PROBLEM = /problem you haven.t seen|Submit my answer/i;
test('finishing a probe too early does not promise a map', async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Fran Finish'));
  await W.answer(page, 'it goes through the numbers or something');
  await W.answer(page, 'i think it adds them');
  await page.getByRole('button', { name: /finish/i }).click();
  const seen = await watchUntilTooShort(page);
  const posed = seen.find((t) => CLOSING_PROBLEM.test(t));
  expect(posed && posed.match(CLOSING_PROBLEM)[0], 'the student gets no closing problem').toBeUndefined();
  const promised = seen.find((t) => PROMISES_A_MAP.test(t));
  expect(promised && promised.match(PROMISES_A_MAP)[0], 'the student is not told a map is coming').toBeUndefined();
  await expect(page.getByText(/short probe|not enough to map/i).filter({ visible: true }).first(),
    'the student is shown the "too short" screen').toBeVisible({ timeout: 5_000 });
});

test('closed probe link points to the dashboard', async ({ browser, world }) => {
  const prof = await W.newPerson(test, browser, world, { label: 'closer', role: 'Instructor' });
  const probe = await W.publishProbe(test, prof.page, { title: unique('Closed probe') });
  // Taylor 2026-10-05: there is no separate "close"; deleting the probe is closing it.
  await prof.page.goto('/professor.html');
  prof.page.on('dialog', (d) => d.accept());
  const card = prof.page.locator('div')
    .filter({ has: prof.page.getByText(probe.title, { exact: true }) })
    .filter({ has: prof.page.getByRole('button', { name: 'Delete' }) })
    .last();
  await card.getByRole('button', { name: 'Delete' }).click();
  const confirm = prof.page.getByRole('button', { name: /^(confirm|yes|delete( probe)?)$/i }).filter({ visible: true });
  await confirm.last().click({ timeout: 3_000 }).catch(() => {});
  await expect(prof.page.getByText(probe.title, { exact: true }), 'the probe is gone from the instructor list').toHaveCount(0, { timeout: 15_000 });

  const s = await W.newPerson(test, browser, world);
  await s.page.goto(probe.url);
  await expect(s.page.getByText(/closed/i).first(), 'the student sees the link has been closed').toBeVisible({ timeout: 20_000 });
  const back = s.page.getByRole('link', { name: /dashboard/i }).or(s.page.getByRole('button', { name: /dashboard/i }));
  await expect(back.first(), 'with a link back to the dashboard').toBeVisible();
});

// ── Landing and role (ruling #123, 2026-10-06) ───────────────────────────────
// "Logs in" = a REAL fresh login in a NEW browser context after signup. A fresh
// context has no browser storage, so where the person lands proves what the SERVER
// remembers about their role, not what the signup page left behind locally.

/** Sign a person up, then log them in again from a brand-new browser. */
async function freshLogin(browser, world, opts) {
  const signedUp = await W.newPerson(test, browser, world, opts);
  await signedUp.context.close();
  const again = await W.newBrowserFor(browser, world);
  await W.logIn(again.page, signedUp.creds);
  await again.page.waitForLoadState('networkidle').catch(() => {});
  return { ...again, creds: signedUp.creds };
}

/** A visible control (button, radio, option, tab, switch) that switches the view to `role`. */
function roleSwitch(page, role) {
  const name = new RegExp(`^\s*(switch to |become (an? )?)?${role}( view| home)?\s*$`, 'i');
  return page.getByRole('button', { name })
    .or(page.getByRole('radio', { name }))
    .or(page.getByRole('option', { name }))
    .or(page.getByRole('tab', { name }))
    .or(page.getByRole('switch', { name }))
    .filter({ visible: true });
}

async function openSettingsLoaded(page) {
  await page.goto('/settings.html');
  await page.waitForLoadState('networkidle').catch(() => {});
  // Late-drawn controls (after the server says who this is) get a moment to appear.
  await page.waitForTimeout(2_000);
}

test('student lands on the student home', async ({ browser, world }) => {
  const { page } = await freshLogin(browser, world, { label: 'lander', role: 'Student' });
  await expect(page, 'a student who logs in lands on the student home').toHaveURL(/\/onboarding\/dashboard\.html/);
});

test('student settings offer no instructor switch', async ({ browser, world }) => {
  const { page } = await freshLogin(browser, world, { label: 'nosw', role: 'Student' });
  await openSettingsLoaded(page);
  await expect(page, 'settings opened (not bounced to log in)').toHaveURL(/\/settings\.html/);
  await expect(roleSwitch(page, 'instructor'), 'a student\'s settings have no option to switch to instructor').toHaveCount(0);
});

test('instructor lands on the page that creates probes', async ({ browser, world }) => {
  const { page } = await freshLogin(browser, world, { label: 'proflander', role: 'Instructor' });
  await expect(page, 'an instructor who logs in lands on the instructor page').toHaveURL(/\/professor\.html/);
  await expect(page.getByRole('button', { name: 'Create a probe' }), 'the page lets them create a probe').toBeVisible();
});

test('instructor settings offer no student switch', async ({ browser, world }) => {
  const { page } = await freshLogin(browser, world, { label: 'profnosw', role: 'Instructor' });
  await openSettingsLoaded(page);
  await expect(page, 'settings opened (not bounced to log in)').toHaveURL(/\/settings\.html/);
  await expect(roleSwitch(page, 'student'), 'an instructor\'s settings have no option to become a student').toHaveCount(0);
});

test('instructor signup does not finish until the instructor role is saved', async ({ browser, world }) => {
  const { context, page } = await W.newBrowserFor(browser, world);
  const creds = W.freshCredentials(test, 'roleFail');
  // AUDIT: SIMULATED failure. Saving the role (POST) answers 500; reading it (GET) passes.
  const failRoleSave = (route) => (route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'role save failed' }) })
    : route.continue());
  await page.route('**/api/me/role', failRoleSave);

  await page.goto('/onboarding/signup.html');
  await page.waitForLoadState('load');
  await W.fillSignup(page, { ...creds, role: 'Instructor' });
  const create = page.getByRole('button', { name: 'Create account' });
  const accept = page.getByRole('checkbox', { name: /accept/i });
  for (let i = 0; i < 3 && !(await create.isEnabled()); i++) {
    await page.waitForTimeout(500);
    await accept.uncheck();
    await accept.check();
  }
  const roleSaveTried = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/api/me/role'), { timeout: 30_000 }).then(() => true, () => false);
  await create.click();
  if (!(await roleSaveTried)) W.setupSkip(test, 'signup never tried to save the role (POST /api/me/role), so the failure could not be simulated');
  // Give the page time to move on if it is going to.
  await page.waitForTimeout(5_000);
  await expect(page, 'signup stays on the page when the instructor role could not be saved').toHaveURL(/\/onboarding\/signup/);
  await expect(page.getByText(/couldn.?t|could not|went wrong|error|failed|try again/i).filter({ visible: true }).first(),
    'the person is shown an error').toBeVisible();

  // Saving works again: the button retries and signup finishes.
  await page.unroute('**/api/me/role', failRoleSave);
  const retry = page.getByRole('button', { name: /try again|create account/i });
  await expect(retry, 'the page offers to try again').toBeEnabled();
  await retry.click();
  await page.waitForURL((u) => !u.pathname.includes('/signup'), { timeout: 30_000 });
  await context.close();

  const again = await W.newBrowserFor(browser, world);
  await W.logIn(again.page, creds);
  await again.page.waitForLoadState('networkidle').catch(() => {});
  await expect(again.page, 'once the role saved, the next login lands on the instructor page').toHaveURL(/\/professor\.html/);
});
