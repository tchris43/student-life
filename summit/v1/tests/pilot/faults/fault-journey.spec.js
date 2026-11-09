// One student, one whole session, under whatever FAIL_AT the server was started with.
// Driven by scripts/fault-matrix.js, which runs this once per cell and builds the table.
//
// WHAT IT RECORDS, per step: did the step's normal progress appear? If not, the text
// the student was looking at, then the recovery a student would try (a retry button,
// sending again, reloading) and whether that got them through. The JSON lands in
// test-results/faults/<FAIL_AT or baseline>.json.
//
// NOT A PASS/FAIL TEST. It always passes unless the harness itself breaks; the table
// is the output. A cell reads "stuck" when no recovery worked and "no report" when the
// student never reached a report.

const fs = require('fs');
const path = require('path');
const { test, needProbe } = require('../helpers/fixtures');
const W = require('../helpers/world');

const CELL = process.env.FAIL_AT || 'baseline';
const OUT_DIR = path.join(__dirname, '..', '..', '..', 'test-results', 'faults', `times-${process.env.FAIL_TIMES || '1'}`);
const FAILED_TURN = /lorem|\u{FFFD}|went wrong|busy right now|send that again|try again/iu;
const ERRORISH = /wrong|error|try again|retry|couldn'?t|unable|refresh|busy|wait|delayed|later|not enough|too short|�|lorem/i;

function excerpt(text, n = 220) {
  return (text || '').replace(/\s+/g, ' ').trim().slice(-n);
}

/** Lines of `after` that were not in `before` — what the student was just shown. */
function newLines(before, after) {
  const seen = new Set((before || '').split(/\r?\n/).map((l) => l.trim()));
  return (after || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !seen.has(l)).join(' | ');
}

test('student session under FAIL_AT', async ({ browser, world, sharedProbe }) => {
  test.setTimeout(9 * 60_000);
  const log = { cell: CELL, steps: [], reachedReport: false, reportState: null, project: null, harnessError: null };
  const step = (name, rec) => { log.steps.push({ step: name, ...rec }); console.log(`[fault ${CELL}] ${name}: ${JSON.stringify(rec)}`); };

  try {
    const probe = needProbe(test, sharedProbe);
    const student = await W.newSubscribedStudent(test, browser, world);
    const page = student.page;

    // --- 1. Begin → first question -------------------------------------------------
    {
      const before = await (async () => { await W.openProbe(page, probe.url); await page.getByRole('textbox', { name: /name your professor knows you by/i }).waitFor({ timeout: 30_000 }); return W.screenText(page); })();
      const replied = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/chat'), { timeout: 90_000 })
        .then((r) => r.finished().then(() => r.status())).catch(() => null);
      const t0 = Date.now();
      await W.begin(page, 'Fay Fault');
      const status = await replied;
      log.firstQuestionMs = Date.now() - t0;
      const fresh = await W.waitForNewText(page, before, { timeout: 15_000 });
      const ok = status && status < 400 && W.answerBox(page) && !ERRORISH.test(fresh || '');
      if (ok) step('first question', { ok: true, ms: log.firstQuestionMs });
      else {
        const shown = excerpt(fresh || newLines(before, await W.screenText(page)));
        // Recovery: reload the link (the page resumes or restarts the scan).
        await page.reload();
        await page.waitForTimeout(3_000);
        const nameBox = page.getByRole('textbox', { name: /name your professor knows you by/i });
        if (await nameBox.isVisible().catch(() => false)) await W.begin(page, 'Fay Fault');
        const boxUp = await W.answerBox(page).waitFor({ timeout: 30_000 }).then(() => true, () => false);
        step('first question', { ok: false, status, shown, recovery: 'reload', recovered: boxUp });
        if (!boxUp) throw Object.assign(new Error('stuck before the first question'), { stuck: true });
      }
    }

    // --- 2. Answer the scan ---------------------------------------------------------
    const answers = Number(process.env.PILOT_MOCK_ANSWERS || 6);
    const texts = Array.from({ length: answers }, (_, i) => `the loop stops before n, so range(3) is 0, 1, 2 (${i})`);
    texts.push(`${W.MOCK_END_MARKER} I think that covers it.`);
    for (const [i, text] of texts.entries()) {
      const before = await W.screenText(page);
      const t0 = Date.now();
      const reply = await W.answer(page, text, { timeout: 60_000 });
      const ms = Date.now() - t0;
      log.slowestAnswerMs = Math.max(log.slowestAnswerMs || 0, ms);
      const after = await W.screenText(page);
      const shown = newLines(before, after);
      // AUDIT: "error" alone matched the composer's own hint text ("…an error message
      // here") and logged a phantom failure on the first run. Match failure wording only.
      if (reply !== null && !FAILED_TURN.test(shown)) continue;
      // Something went wrong on this answer. Try what a student would: a retry button,
      // else send it again.
      const retryBtn = page.getByRole('button', { name: /try again|retry|resend/i }).first();
      let recovery = 'send again';
      let again;
      if (await retryBtn.isVisible().catch(() => false)) {
        recovery = 'retry button';
        const before2 = await W.screenText(page);
        await retryBtn.click();
        again = await W.waitForNewText(page, before2, { timeout: 45_000 });
      } else {
        again = await W.answer(page, text, { timeout: 60_000 });
      }
      const recovered = !!again && !FAILED_TURN.test(again || '');
      step(`answer ${i + 1}`, { ok: false, ms, reply: reply === null ? 'none/error status' : 'garbled', shown: excerpt(shown), recovery, recovered });
      // A student whose retry also failed is stuck; going on would only repeat this row.
      if (!recovered) throw Object.assign(new Error(`stuck on answer ${i + 1}`), { stuck: true });
    }
    step('scan answers', { ok: true, note: 'all answers sent (failures, if any, logged above)' });

    // --- 3. Closing problem ---------------------------------------------------------
    {
      const before = await W.screenText(page);
      const posed = await W.answerClosingProblem(page);
      const shown = newLines(before, await W.screenText(page));
      step('closing problem', { posed, shown: excerpt(shown) });
    }

    // --- 4. Report ------------------------------------------------------------------
    {
      const t0 = Date.now();
      // Scoring cells wait past recovery's five-minute spacing, so a give-up that
      // fires only once recovery is spent (ruling #176) can actually be seen.
      const deadline = Date.now() + (/^scoring/.test(CELL) ? 7.5 * 60_000 : 150_000);
      let reloaded = 0;
      let last = '';
      while (Date.now() < deadline) {
        last = await W.screenText(page);
        if (/create a project from/i.test(last) || /\b\d{1,3}\s*·\s*[A-Z][a-z]+/.test(last)) { log.reachedReport = true; break; }
        if (/too short|not enough to map/i.test(last)) { log.reportState = 'too short'; break; }
        if (/couldn.t finish scoring/i.test(last)) {
          // The give-up screen. Does its Try again button put them back on the wait?
          const again = page.getByRole('button', { name: /^try again$/i });
          log.reportState = 'gave up';
          log.tryAgainWorks = await again.click().then(() => page.locator('#resultSpinner').isVisible(), () => false);
          break;
        }
        await page.waitForTimeout(2_000);
        // A student who sees "results coming" for a minute reloads.
        if (Date.now() > deadline - 90_000 && reloaded === 0) { reloaded++; await page.reload(); }
      }
      log.reportState = log.reportState || (log.reachedReport ? 'report' : 'no report');
      log.reportMs = Date.now() - t0;
      step('report', { state: log.reportState, reloaded: reloaded > 0, shown: excerpt(last, 300) });
    }

    // --- 5. Project from the gaps → its first chat turn -----------------------------
    // Only cells that target the project (and the baseline) wait on the designer:
    // on the mock AI it has no reply to give, and that 60s wait was a third of every cell.
    if (log.reachedReport && /^(baseline|project-generation)/.test(CELL)) {
      const create = page.getByRole('button', { name: /create a project from (my|these) gaps/i })
        .or(page.getByRole('link', { name: /create a project from (my|these) gaps/i })).first();
      if (await create.isVisible().catch(() => false)) {
        await create.click();
        await page.waitForLoadState('domcontentloaded').catch(() => {});
        await page.waitForTimeout(8_000);
        const landed = page.url().replace(W.BASE_URL, '');
        const text = await W.screenText(page);
        step('project landed', { landed, shown: excerpt(text) });
        // The project page asks how to build it first; "Design with Summit" is the
        // model-driven path (project generation). Pick it.
        const design = page.getByText(/design with summit/i).first();
        if (await design.isVisible().catch(() => false)) { await design.click().catch(() => {}); await page.waitForTimeout(5_000); }
        let chat = null;
        let replied = null;
        const box = page.locator('textarea, [contenteditable="true"]').filter({ visible: true }).last();
        if (await box.isVisible().catch(() => false)) {
          const before = text;
          await box.click({ force: true, timeout: 5_000 }).catch(() => box.focus());
          await page.keyboard.type('I want to get better at loops.');
          await page.keyboard.press('Enter');
          const fresh = await W.waitForNewText(page, before, { timeout: 60_000 });
          chat = excerpt(fresh || '(nothing new in 60s)');
          // A reply = new text other than the student's own message, and not junk.
          // Seeing only their own message echoed back means no reply ever came.
          const reply = (fresh || '').split(' | ').filter((l) => l && !l.includes('I want to get better at loops.') && !/^Finished$/i.test(l)).join(' | ');
          replied = !!reply && !FAILED_TURN.test(reply);
        }
        log.project = { landed, shown: excerpt(text), chatReply: chat, replied };
        step('project', log.project);
      } else {
        step('project', { offered: false });
      }
    }
  } catch (err) {
    log.harnessError = err.stuck ? null : String(err && err.message || err).slice(0, 300);
    if (err.stuck) log.reportState = 'stuck';
    step('aborted', { error: String(err && err.message || err).slice(0, 300) });
  } finally {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, `${CELL.replace(/[^a-z0-9-]+/gi, '_')}.json`), JSON.stringify(log, null, 2));
  }
});
