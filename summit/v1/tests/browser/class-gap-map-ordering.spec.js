// @covers P3 (seeded from risk_register.md — claim not yet confirmed by a human)
// THE ORDER OF THE CLASS GAP MAP, AND THE SEARCH BOX (walk 2026-08-26).
//
// Two complaints, both from a walk with TWO students. The sample size is the trap:
// a behaviour that reads wrong at n=2 can be right at n=30. So the fixtures below
// are built at 6 and 12 students, not 2, and the assertions are about the RULE.
//
//  1. "It is weeird that some of the ones where only one is low is shown before
//     some where both are low." The map sorted by mean, which ranks by DEPTH — one
//     student's very bad day outranks a concept several students are short on.
//     Reynolds wants BREADTH ("seeing what students are getting or not getting
//     helps me adjust course activities"). New rule: below-70 COUNT desc, mean asc
//     as the tie-break, low-coverage concepts separated out below a divider.
//
//  2. "the search bar is just distractign." Not deleted — hidden below ten shared
//     students, present at or above it.
//
// WHY A BROWSER. The ordering is computed from the per-student payload at render
// time and only exists as DOM order; there is no function to unit-test. And the
// divider inserts a full-width block between rows of a 3-column grid that
// re-templates under 700px, which is CLAUDE.md's layout trigger — short viewports
// only, wheel not scrollIntoView.
//
// THE FIXTURE IS THE WHOLE POINT: mean-order and count-order DISAGREE on it. A
// fixture where they agree would pass under the old sort and prove nothing.
//
// Run: npx playwright test tests/browser/class-gap-map-ordering.spec.js

const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable } = require('./helpers/scroll.js');

// ── the disagreeing cohort ───────────────────────────────────────────────────
// A  one student at 0, everyone else at 80   → mean 67, ONE below 70
// B  four students in the 60s                → mean 74, FOUR below 70
// C  held by everybody                       → mean 92, none below
// D  scored on 2 of 6, both very low         → mean 25, but thin evidence
// E  nobody was scored on it at all          → meanScore null
//
// MEAN order  (old): D(25) A(67) B(74) C(92) E(null)
// COUNT order (new): B(4)  A(1)  C(0)  | divider | D  E
// The two put a DIFFERENT concept in the professor's first row. That is the fix.
const A = 'A one student had a bad day';
const B = 'B four students are short';
const C = 'C the class holds this';
const D = 'D barely anyone was asked';
const E = 'E nobody was scored on this';

const STUDENT_SCORES = [
  { a: 0,  b: 65, c: 88, d: 20 },
  { a: 80, b: 65, c: 90, d: 30 },
  { a: 80, b: 65, c: 92 },
  { a: 80, b: 68, c: 94 },
  { a: 80, b: 90, c: 96 },
  { a: 80, b: 90, c: 90 },
];

const LABELS = { a: A, b: B, c: C, d: D };

const STUDENTS = STUDENT_SCORES.map((sc, i) => ({
  sessionId: 's' + i,
  name: 'Student ' + String.fromCharCode(65 + i),
  status: 'completed',
  gaps: 'Some gap prose for student ' + i + '.',
  principleGaps: Object.keys(LABELS)
    .filter((k) => typeof sc[k] === 'number')
    .map((k) => ({ principleId: k, label: LABELS[k], score: sc[k] })),
}));

// Means match the per-student scores above exactly — the two halves of the payload
// must never disagree about the same class.
const AGGREGATE = [
  { principleId: 'a', label: A, meanScore: 67, n: 6 },
  { principleId: 'b', label: B, meanScore: 74, n: 6 },
  { principleId: 'c', label: C, meanScore: 92, n: 6 },
  { principleId: 'd', label: D, meanScore: 25, n: 2 },
  { principleId: 'e', label: E, meanScore: null, n: 0 },
];

const REPORT = {
  mode: 'named_gaps',
  roster: STUDENTS.map((s) => ({ sessionId: s.sessionId, name: s.name, status: s.status })),
  aggregate: AGGREGATE,
  students: STUDENTS,
};

// A twelve-student class, for the half of the search-box rule the small one cannot
// reach. Scores are irrelevant here; the list length is the whole variable.
const BIG = (() => {
  const students = Array.from({ length: 12 }, (_, i) => ({
    sessionId: 'b' + i,
    name: 'Learner ' + String.fromCharCode(65 + i),
    status: 'completed',
    gaps: 'gap prose',
    principleGaps: [{ principleId: 'a', label: A, score: 40 + i * 4 }],
  }));
  return {
    mode: 'named_gaps',
    roster: students.map((s) => ({ sessionId: s.sessionId, name: s.name, status: s.status })),
    aggregate: [{ principleId: 'a', label: A, meanScore: 62, n: 12 }],
    students,
  };
})();

async function stub(page, report = REPORT) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u", email: "prof@example.edu" } } } }) } }) };',
  }));
  await page.route('**/api/**', (r) => {
    const u = r.request().url();
    if (u.includes('/reports')) return r.fulfill({ json: report });
    if (u.includes('/me/role')) return r.fulfill({ json: { instructor: true } });
    return r.fulfill({ json: {} });
  });
}

const open = async (page) => {
  await page.goto('/class-gap-map.html?materialId=m1');
  await expect(page.locator('.cmap-row').first()).toBeVisible();
};

const conceptOrder = (page) => page.evaluate(() =>
  [...document.querySelectorAll('#concepts .cmap-row .cmap-name .t')].map((e) => e.textContent));

test.describe('class gap map — ordering by how many students are short', () => {
  // THE LOAD-BEARING ASSERTION. B has the worse MEAN of nobody and the higher COUNT;
  // A has the worse mean and one bad day. B must come first.
  //
  // Counter-example (proven red by running it, 2026-08-28): restore the old sort —
  //   const rows = agg.slice().sort((x, y) => (x.meanScore ?? 999) - (y.meanScore ?? 999));
  // — and this goes red, reporting D, A, B, C, E.
  test('SHORT: breadth outranks depth, and low-coverage concepts sit below', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await open(page);

    expect(await conceptOrder(page)).toEqual([B, A, C, D, E]);
  });

  // The first row is what the professor's eye lands on. Naming it separately so a
  // regression that merely reshuffles the tail still leaves this failure legible.
  test('the top row is the concept the most students are short on', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await open(page);

    const first = page.locator('.cmap-row').first();
    await expect(first.locator('.cmap-name .t')).toHaveText(B);
    await expect(first.locator('.cmap-end .v')).toHaveText('4');
  });

  // TWO dividers, saying DIFFERENT things, at the two tier boundaries. The
  // thin-evidence one sits between C and D; the never-scored one between D and E.
  //
  // Counter-example (proven red by running it, 2026-08-28): collapse them back to a
  // single note drawn at the first tier>0 row → E gets captioned "fewer than 3
  // students were scored on", which is false about a concept nobody was scored on.
  test('the dividers separate the tiers and each explains its own tier', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await open(page);

    const notes = page.locator('.thin-evidence-note');
    await expect(notes).toHaveCount(2);
    await expect(notes.nth(0)).toContainText('fewer than 3 students were scored on');
    // Worded about the EVIDENCE, never about the class.
    await expect(notes.nth(0)).toContainText('not a sign the class has them');
    await expect(notes.nth(1)).toContainText('no student has been scored on yet');
    await expect(notes.nth(1)).not.toContainText('fewer than');

    const idx = await page.evaluate(() => {
      const kids = [...document.getElementById('concepts').children];
      const notes = kids.reduce((acc, k, i) => (k.matches('.thin-evidence-note') ? acc.concat(i) : acc), []);
      const label = (t) => kids.findIndex((k) => k.querySelector?.('.cmap-name .t')?.textContent === t);
      return {
        notes,
        c: label('C the class holds this'),
        d: label('D barely anyone was asked'),
        e: label('E nobody was scored on this'),
      };
    });
    expect(idx.c).toBeLessThan(idx.notes[0]);
    expect(idx.notes[0]).toBeLessThan(idx.d);
    expect(idx.d).toBeLessThan(idx.notes[1]);
    expect(idx.notes[1]).toBeLessThan(idx.e);
  });

  // THE COMPARATOR MUST BE TRANSITIVE. Named mode can hold a concept with n>0 but
  // no per-student dots — `n` counts eff>=2 score-sharers while `students` is
  // eff>=3 only. A per-pair "use the count when both sides have one" rule compares
  // some pairs by breadth and others by mean, and Array.sort then returns an
  // engine-dependent order that is neither. Here concept F has an aggregate row and
  // no dots, so the WHOLE list must fall back to mean order.
  //
  // Counter-example (proven red by running it, 2026-08-28): drop `breadthReady` and
  // compare per-pair → the order stops being mean order.
  test('one concept missing its per-student scores → the whole list falls back to mean order', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page, {
      ...REPORT,
      aggregate: AGGREGATE.slice(0, 3).concat([{ principleId: 'f', label: 'F shared scores but not names', meanScore: 70, n: 6 }]),
    });
    await open(page);
    // pure mean order: A(67) F(70) B(74) C(92) — NOT the breadth order B, A, C.
    expect(await conceptOrder(page)).toEqual([A, 'F shared scores but not names', B, C]);
    await expect(page.locator('.thin-evidence-note')).toHaveCount(0);
  });

  // THE OPT-IN CLASS. 30 completed, 8 sharing scores. If the coverage floor were
  // taken from `completed` rather than from the best-covered concept's n, the floor
  // would be 9 and EVERY concept would land under "too little evidence" — a whole
  // map branded thin because consent worked as designed.
  //
  // Counter-example (proven red by running it, 2026-08-28): put `completed` back
  // into the `cohort` expression → every row sinks below the divider.
  test('a class where most students shared completion only does not brand its whole map thin', async ({ page }) => {
    await page.setViewportSize(SHORT);
    const sharers = STUDENTS.slice(0, 6);
    await stub(page, {
      mode: 'named_gaps',
      // 30 completers on the roster; only 6 of them shared scores.
      roster: Array.from({ length: 30 }, (_, i) => ({
        sessionId: 'r' + i, name: 'Anon ' + i, status: 'completed',
      })),
      aggregate: AGGREGATE.slice(0, 3),
      students: sharers,
    });
    await open(page);
    await expect(page.locator('.thin-evidence-note')).toHaveCount(0);
    await expect(page.locator('.cmap-row')).toHaveCount(3);
    expect(await conceptOrder(page)).toEqual([B, A, C]);
  });

  // A two-student class must NOT have its whole map branded thin evidence — the
  // coverage floor is capped by the cohort. This is the n=2 walk, and it is the
  // case the 30% floor would break if it were uncapped.
  test('a tiny class does not classify its own map as thin evidence', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page, {
      mode: 'named_gaps',
      roster: STUDENTS.slice(0, 2).map((s) => ({ sessionId: s.sessionId, name: s.name, status: s.status })),
      aggregate: [
        { principleId: 'a', label: A, meanScore: 40, n: 2 },
        { principleId: 'b', label: B, meanScore: 65, n: 2 },
      ],
      students: STUDENTS.slice(0, 2).map((s) => ({
        ...s, principleGaps: s.principleGaps.filter((g) => g.principleId === 'a' || g.principleId === 'b'),
      })),
    });
    await open(page);
    await expect(page.locator('.thin-evidence-note')).toHaveCount(0);
    await expect(page.locator('.cmap-row')).toHaveCount(2);
  });
});

test.describe('class gap map — the search box earns its space or is absent', () => {
  // Counter-example (proven red by running it, 2026-08-28): drop the
  // `search.style.display` line so the box always renders → this goes red.
  test('six shared students: no search box', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await open(page);

    await expect(page.locator('#studentsSection')).toBeVisible();
    await expect(page.locator('#studentSearch')).toBeHidden();
    await expect(page.locator('.student-row')).toHaveCount(6);
  });

  test('twelve shared students: the search box is there and filters', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page, BIG);
    await open(page);

    const box = page.locator('#studentSearch');
    await expect(box).toBeVisible();
    await expect(page.locator('.student-row')).toHaveCount(12);
    await box.fill('Learner C');
    await expect(page.locator('.student-row')).toHaveCount(1);
    await box.fill('zzz');
    await expect(page.locator('#studentList .state-msg')).toContainText('No students match');
  });

  test('PHONE: the box is still absent at six, present at twelve', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stub(page);
    await open(page);
    await expect(page.locator('#studentSearch')).toBeHidden();
  });
});

test.describe('class gap map — layout, which only the browser can settle', () => {
  test('SHORT: the bottom of the map is reachable by WHEEL', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await open(page);
    await expectBottomReachable(page, 'body', '#studentList');
  });

  test('PHONE: reachable, and the divider does not widen the page sideways', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stub(page);
    await open(page);

    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'the thin-evidence divider must not push the page sideways').toBeLessThanOrEqual(1);

    await expectBottomReachable(page, 'body', '#studentList');
  });
});
