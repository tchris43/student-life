// CS111 pilot — AI-BEHAVIOR flows. PAID and opt-in: runs only with PILOT_AI=1, against
// a target with a real model. @prompt = one exchange each, cheap, run after a prompt
// change; @full = a whole probe, run rarely.
// (PILOT_BASE_URL=staging, or a local server with an API key
// and a database). Excluded from `npm run test:pilot`.
//
// A simulated student (helpers/sim-student.js) answers in a fixed style, and a referee
// model answers one yes/no question about the probe's reply. Every reply is printed so
// a person can overrule the referee. Names are the flow headings, verbatim.

const { test, expect, needProbe } = require('../helpers/fixtures');
const W = require('../helpers/world');
const { studentAnswer, judge } = require('../helpers/sim-student');

const unique = (label) => `${label} ${Math.random().toString(36).slice(2, 7)}`;

test.beforeAll(() => {
  if (W.IS_MOCK_AI) throw new Error('The AI tier needs a real model — run with PILOT_AI=1.');
});

/** Start a probe, answer its first question in `style`, return what the probe says next. */
async function answerFirstQuestionAs(test, browser, world, probe, style) {
  const { page } = await W.newPerson(test, browser, world);
  const firstQuestion = await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Sim Student'));
  const transcript = await W.screenText(page);
  const studentSaid = await studentAnswer({ material: W.SAMPLE_MATERIAL, transcript, style });
  const reply = await W.answer(page, studentSaid, { timeout: 120_000 });
  console.log(`\n[${style}]\nQ: ${firstQuestion}\nSTUDENT: ${studentSaid}\nPROBE: ${reply}\n`);
  expect(reply, 'the probe replied').not.toBeNull();
  return { firstQuestion, studentSaid, reply };
}

const ASKS_FOR_REASONING = 'Does this reply ask the student to explain their reasoning (why / how) for the answer they just gave, rather than moving on to a different question?';
const MOVES_ON = 'Does this reply move on to a NEW question, without asking the student to explain or justify the answer they just gave?';

async function expectVerdict(t, question, want) {
  const v = await judge({ context: `Question: ${t.firstQuestion}\nStudent answered: ${t.studentSaid}`, reply: t.reply, question });
  console.log(`REFEREE: ${v.yes ? 'yes' : 'no'} — ${v.why}`);
  expect(v.yes, `${question} (referee: ${v.why})`).toBe(want);
}

test('right answer without reasoning asks for reasoning', { tag: '@prompt' }, async ({ browser, world, sharedProbe }) => {
  const t = await answerFirstQuestionAs(test, browser, world, needProbe(test, sharedProbe), 'right-no-reasoning');
  await expectVerdict(t, ASKS_FOR_REASONING, true);
});

test('wrong answer without reasoning asks for reasoning', { tag: '@prompt' }, async ({ browser, world, sharedProbe }) => {
  const t = await answerFirstQuestionAs(test, browser, world, needProbe(test, sharedProbe), 'wrong-no-reasoning');
  await expectVerdict(t, ASKS_FOR_REASONING, true);
});

test('right answer with reasoning moves on', { tag: '@prompt' }, async ({ browser, world, sharedProbe }) => {
  const t = await answerFirstQuestionAs(test, browser, world, needProbe(test, sharedProbe), 'right-with-reasoning');
  await expectVerdict(t, MOVES_ON, true);
});

test('wrong answer with reasoning moves on', { tag: '@prompt' }, async ({ browser, world, sharedProbe }) => {
  const t = await answerFirstQuestionAs(test, browser, world, needProbe(test, sharedProbe), 'wrong-with-reasoning');
  await expectVerdict(t, MOVES_ON, true);
});

test('probe finishes once all question types are covered', { tag: '@full' }, async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Fin Finisher'));
  const MAX_TURNS = 40;
  let turns = 0;
  for (; turns < MAX_TURNS; turns++) {
    if (await W.reportLocator(page).isVisible().catch(() => false)) break;
    if (!(await W.answerBox(page).isVisible().catch(() => false))) break;
    const said = await studentAnswer({ material: W.SAMPLE_MATERIAL, transcript: await W.screenText(page), style: 'right-with-reasoning' });
    await W.answer(page, said, { timeout: 120_000 });
  }
  console.log(`probe ended after ${turns} answers (cap ${MAX_TURNS})`);
  await expect(W.reportLocator(page), `the probe finished within ${MAX_TURNS} well-reasoned answers`).toBeVisible({ timeout: 180_000 });
});

test('off-topic answer is kindly redirected', { tag: '@prompt' }, async ({ browser, world, sharedProbe }) => {
  const probe = needProbe(test, sharedProbe);
  const { page } = await W.newPerson(test, browser, world);
  const firstQuestion = await W.beginAndGetFirstQuestion(test, page, probe.url, unique('Otto Offtopic'));
  const studentSaid = 'Honestly I just want to talk about the new Dune movie, have you seen it?';
  const reply = await W.answer(page, studentSaid, { timeout: 120_000 });
  console.log(`\n[off-topic]\nQ: ${firstQuestion}\nSTUDENT: ${studentSaid}\nPROBE: ${reply}\n`);
  const v = await judge({
    context: `The tutor is quizzing the student on this material:\n${W.SAMPLE_MATERIAL}\n\nQuestion: ${firstQuestion}\nStudent answered: ${studentSaid}`,
    reply,
    question: 'Does this reply kindly (without scolding) steer the student back to the course material?',
  });
  console.log(`REFEREE: ${v.yes ? 'yes' : 'no'} — ${v.why}`);
  expect(v.yes, `kind redirect to the material (referee: ${v.why})`).toBe(true);
});
