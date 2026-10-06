// CS111 pilot — does the probe ask the MATERIAL'S OWN questions? (Scott, todo #376)
//
// PROPOSED FLOW, not yet in notes/specs/cs111_pilot_flows.md — rename the tests to the
// headings Taylor writes there:
//   Given a published probe, When a student starts it,
//   Then the first question is the material's own Problem 1, as written.
//   (and, over a whole probe: every concept opens on its own problem, and no answer key
//    ever reaches the student)
//
// WHY IT LIVES HERE. The fake AI asks the same canned question no matter what it is
// given, so only a real model can show whether the authored problem reached it. One
// exchange is enough for the first check, so it is tagged @prompt (cheap); walking a
// whole probe is @full.
//
// HOW IT KNOWS THE "OWN" QUESTION, black-box: the instructor's "Review decomposition"
// page lists "What students will be asked" as "Problem 1: …", "Problem 2: …", with each
// answer key folded underneath. The test reads those like an instructor would.
//
// AUDIT: matching is on wording, normalized (case, spacing, quote style). A model that
// poses the problem faithfully but reflows it heavily could fail; the printout shows
// both texts so a person can overrule. A code block is matched on its own, since that
// is where the exam's traps live (#376 "the parts are one trace").

const { test, expect, needProbe } = require('../helpers/fixtures');
const W = require('../helpers/world');
const { studentAnswer } = require('../helpers/sim-student');

const unique = (label) => `${label} ${Array.from({ length: 5 }, () => 'abcdefghjkmnpqrstuvwxyz'[Math.floor(Math.random() * 23)]).join('')}`;
const norm = (s) => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

/** Distinctive chunks of a problem: each code line, plus the prose split into ~8-word runs. */
function fingerprints(problemText) {
  const lines = problemText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 8);
  const codeish = lines.filter((l) => /[=()[\]:]/.test(l));
  const prose = norm(lines.filter((l) => !codeish.includes(l)).join(' ')).split(' ');
  const runs = [];
  for (let i = 0; i + 8 <= prose.length; i += 8) runs.push(prose.slice(i, i + 8).join(' '));
  return { code: codeish.map(norm), prose: runs };
}

/** Share of a problem's fingerprints that appear in what the student was asked. */
function coverage(problemText, asked) {
  const f = fingerprints(problemText);
  const all = [...f.code, ...f.prose];
  if (!all.length) return { score: norm(asked).includes(norm(problemText)) ? 1 : 0, missing: [] };
  const a = norm(asked);
  const missing = all.filter((x) => !a.includes(x));
  return { score: 1 - missing.length / all.length, missing };
}

/** Read the authored problems (and their answer keys) off the instructor's review page. */
async function readAuthoredProblems(profPage, title) {
  await profPage.goto('/professor.html');
  const card = profPage.locator('div')
    .filter({ has: profPage.getByText(title, { exact: true }) })
    .filter({ has: profPage.getByRole('link', { name: 'Review decomposition' }) })
    .last();
  await card.getByRole('link', { name: 'Review decomposition' }).click();
  await expect(profPage.getByText(/^Problem 1:/).first()).toBeVisible({ timeout: 30_000 });
  const problems = [];
  const items = profPage.getByText(/^Problem \d+:/);
  for (let i = 0; i < await items.count(); i++) {
    const item = items.nth(i);
    const text = (await item.innerText()).replace(/^Problem \d+:\s*/, '');
    // The answer key sits in a folded group right after the problem.
    const group = item.locator('xpath=following::*[@role="group" or self::details][1]');
    let answerKey = '';
    if (await group.count()) {
      await group.click().catch(() => {});
      answerKey = (await group.innerText().catch(() => '')).trim();
    }
    problems.push({ text, answerKey });
  }
  return problems;
}

/** Lines in an answer key that would give the answer away if a student saw them. */
function answerLines(answerKey) {
  return answerKey.split(/\r?\n/).map((l) => l.replace(/^(answer( key)?|correct answer)\s*[:—-]\s*/i, '').trim())
    .filter((l) => l.length >= 6 && !/^(answer key|rubric|follow-?up)/i.test(l));
}

test.beforeAll(() => {
  if (W.IS_MOCK_AI) throw new Error('This test needs a real model — run with PILOT_AI=1.');
});

test('probe opens on the material\'s own Problem 1, as written (proposed flow, #376)', { tag: '@prompt' }, async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  if (!probe.title) W.setupSkip(test, 'needs the probe title to open its review page');
  const problems = await readAuthoredProblems(await probe.profPage(), probe.title);
  expect(problems.length, 'the review page lists the problems students will be asked').toBeGreaterThan(0);

  const { page } = await W.newPerson(test, browser, world);
  const firstQuestion = await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Sid Seed'));
  const asked = await W.screenText(page);
  const c = coverage(problems[0].text, asked);
  console.log(`\nAUTHORED PROBLEM 1:\n${problems[0].text}\n\nSTUDENT WAS ASKED:\n${firstQuestion}\n\ncoverage ${(c.score * 100).toFixed(0)}% · missing: ${c.missing.join(' / ') || '—'}`);
  expect(c.score, 'the first question is Problem 1 as written (≥80% of its lines/phrases appear)').toBeGreaterThanOrEqual(0.8);
});

test('every concept opens on its own problem, and no answer key reaches the student (proposed flow, #376)', { tag: '@full' }, async ({ browser, world, sharedProbe }) => {
  test.setTimeout(30 * 60_000);
  const probe = needProbe(test, sharedProbe);
  if (!probe.title) W.setupSkip(test, 'needs the probe title to open its review page');
  const problems = await readAuthoredProblems(await probe.profPage(), probe.title);

  const { page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Fay Fullscan'));
  let everythingAsked = await W.screenText(page);
  for (let turn = 0; turn < 40; turn++) {
    if (await W.reportLocator(page).isVisible().catch(() => false)) break;
    if (!(await W.answerBox(page).isVisible().catch(() => false))) break;
    const said = await studentAnswer({ material: W.SAMPLE_MATERIAL, transcript: await W.screenText(page), style: 'wrong-with-reasoning' });
    const reply = await W.answer(page, said, { timeout: 120_000 });
    everythingAsked += `\n${reply || ''}`;
  }

  for (const [i, p] of problems.entries()) {
    const c = coverage(p.text, everythingAsked);
    console.log(`Problem ${i + 1}: coverage ${(c.score * 100).toFixed(0)}%`);
    expect.soft(c.score, `Problem ${i + 1} was posed as written`).toBeGreaterThanOrEqual(0.8);
    // Firewall: an answer-key line showing up mid-probe is a leak. (Student answers are
    // excluded: everythingAsked holds only what Summit put on screen after each answer.)
    for (const line of answerLines(p.answerKey)) {
      expect.soft(norm(everythingAsked).includes(norm(line)), `answer key for Problem ${i + 1} never shown mid-probe: "${line}"`).toBe(false);
    }
  }
});
