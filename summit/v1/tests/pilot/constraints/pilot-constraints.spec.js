// CS111 pilot — CONSTRAINTS. Measurements, never pass/fail: each prints
// "actual vs target" and attaches it to the report. Opt-in with PILOT_MEASURE=1 against
// a real model (numbers from the mock AI would be meaningless). A measurement that
// could not be taken says so in its output instead of going red.

const { test } = require('../helpers/fixtures');
const W = require('../helpers/world');
const { studentAnswer } = require('../helpers/sim-student');

function report(testInfo, name, actual, target) {
  const line = `${name}: actual ${actual} · target ${target}`;
  console.log(line);
  testInfo.annotations.push({ type: 'measurement', description: line });
}
const minutes = (ms) => `${(ms / 60_000).toFixed(1)} min`;

test('decomposer should run under 3 minutes · decomposer should not exceed a dollar if possible', async ({ browser, world }, testInfo) => {
  const prof = await W.newPerson(test, browser, world, { label: 'measure', role: 'Instructor' });
  process.env.PILOT_FORCE_CREATE = '1';
  const probe = await W.publishProbe(test, prof.page, { title: `Measure ${Date.now().toString(36)}` });
  report(testInfo, 'decomposer time (Create probe → link shown)', probe.decomposeMs == null ? 'not measured' : minutes(probe.decomposeMs), 'under 3 min');
  report(testInfo, 'decomposer cost', 'not measurable from the outside — no screen shows it', 'under $1');
});

test('probe should take about 20 min if the student is engaged · scorer should run under 1 minute', async ({ browser, world, sharedProbe }, testInfo) => {
  if (sharedProbe.error) {
    report(testInfo, 'probe length', `not measured (SETUP: ${sharedProbe.error})`, 'about 20 min');
    return;
  }
  const SECONDS_PER_STUDENT_TURN = Number(process.env.PILOT_SECONDS_PER_TURN || 45);
  const { page } = await W.newPerson(test, browser, world);
  const started = Date.now();
  await W.beginAndGetFirstQuestion(test, page, sharedProbe.url, 'Mia Measure');
  let turns = 0;
  let lastAnswerAt = Date.now();
  for (; turns < 60; turns++) {
    if (await W.reportLocator(page).isVisible().catch(() => false)) break;
    if (!(await W.answerBox(page).isVisible().catch(() => false))) break;
    const said = await studentAnswer({ material: W.SAMPLE_MATERIAL, transcript: await W.screenText(page), style: 'right-with-reasoning' });
    lastAnswerAt = Date.now();
    await W.answer(page, said, { timeout: 120_000 });
  }
  const waitingOnProbe = Date.now() - started;
  const scoreStart = lastAnswerAt;
  const reportShown = await W.reportLocator(page).waitFor({ timeout: 5 * 60_000 }).then(() => true, () => false);
  const engagedEstimate = waitingOnProbe + turns * SECONDS_PER_STUDENT_TURN * 1000;
  report(testInfo, 'probe length', `${turns} answers · ${minutes(engagedEstimate)} estimated (${minutes(waitingOnProbe)} of it waiting on Summit + ${SECONDS_PER_STUDENT_TURN}s typing per answer)`, 'about 20 min');
  report(testInfo, 'scorer time (last answer → report shown)', reportShown ? minutes(Date.now() - scoreStart) : 'no report within 5 min', 'under 1 min');
});
