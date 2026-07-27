// Regression tests for buildDesignContextBlock's source-PRESENCE signal.
//
// Bug 2026-07-22: the Master-Intake agent was given source_material=null AND no
// signal that a file existed, so when the learner said "just the one I uploaded"
// it fabricated "the upload didn't come through — I'm not seeing anything
// attached" — even though the file was attached to the project and the Architect
// designed against it. Fix: expose filename-only presence metadata to the Intake
// (raw content still Architect-only, per the transport ruling).
//
// Run: node --test tests/unit/design-context-source-presence.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildDesignContextBlock } = require('../../lib/curriculum-designer.js');

// Minimal db mock. Only the methods buildDesignContextBlock calls are stubbed;
// each test overrides listProjectSourceFiles to drive the presence branch.
// `now` (optional) pins the injected date via the deps.now test seam.
function mockDeps({ files = null, sourceText = null, throwOnList = false, now = null } = {}) {
  const deps = {
    db: {
      getProject: async () => ({ scopeDescription: 'Personal finance fundamentals' }),
      getProjectSourceText: async () => sourceText,
      listProjectMemories: async () => [],
      listProjectSourceFiles: async () => {
        if (throwOnList) throw new Error('simulated DB error');
        return files;
      },
    },
  };
  if (now) deps.now = () => now;
  return deps;
}

// Parse the JSON payload back out of the --- DESIGN CONTEXT --- block.
function parseContext(block) {
  const m = block.match(/--- DESIGN CONTEXT ---\n([\s\S]*?)\n--- END OF DESIGN CONTEXT ---/);
  assert.ok(m, 'design context block must contain a JSON payload');
  return JSON.parse(m[1]);
}

// ---------------------------------------------------------------------------
// AC1 — Intake, file present → truthful presence signal, NO raw content, and a
// directive telling the model never to deny the upload.
// Counter-example: reverting to "source_material=null with no presence field"
// (the bug) fails `source_material_present === true` and the never-deny assertion.
// ---------------------------------------------------------------------------
test('AC1 intake + file present: presence=true, filenames listed, no raw content, never-deny directive', async () => {
  const deps = mockDeps({ files: [{ filename: 'budget.pdf' }, { filename: 'ramsey-notes.docx' }] });
  const block = await buildDesignContextBlock(deps, {
    userId: 'u1', projectId: 'p1', priorDraft: null, includeSource: false,
  });
  const ctx = parseContext(block);

  assert.equal(ctx.source_material_present, true);
  assert.deepEqual(ctx.source_filenames, ['budget.pdf', 'ramsey-notes.docx']);
  assert.equal(ctx.source_material, null, 'Intake must NOT receive raw source (transport ruling)');
  // The behavioral fix: an explicit instruction not to fabricate a failed upload.
  assert.match(block, /NEVER tell/);
  assert.match(block, /did not come through/);
  assert.match(block, /budget\.pdf/);
});

// ---------------------------------------------------------------------------
// AC2 — Intake, NO file → presence=false, empty filenames, and the intake reads
// exactly as before (no acknowledgment note appended).
// Counter-example: a fix that hard-codes presence=true (over-acknowledging)
// would fail here and make the agent claim a file that isn't there.
// ---------------------------------------------------------------------------
test('AC2 intake + no file: presence=false, no acknowledgment note', async () => {
  const deps = mockDeps({ files: [] });
  const block = await buildDesignContextBlock(deps, {
    userId: 'u1', projectId: 'p1', priorDraft: null, includeSource: false,
  });
  const ctx = parseContext(block);

  assert.equal(ctx.source_material_present, false);
  assert.deepEqual(ctx.source_filenames, []);
  assert.doesNotMatch(block, /NEVER tell/, 'no false-denial note when there is genuinely nothing attached');
});

// ---------------------------------------------------------------------------
// AC3 — Architect path unchanged: still gets the raw source_material, and also
// carries the presence signal (harmless).
// Counter-example: dropping the raw dump from the Architect would fail
// `source_material === <text>` and regress design quality.
// ---------------------------------------------------------------------------
test('AC3 architect + file present: raw source_material preserved alongside presence signal', async () => {
  const deps = mockDeps({
    files: [{ filename: 'budget.pdf' }],
    sourceText: 'Chapter 1: cash flow. Chapter 2: emergency fund.',
  });
  const block = await buildDesignContextBlock(deps, {
    userId: 'u1', projectId: 'p1', priorDraft: null, includeSource: true,
  });
  const ctx = parseContext(block);

  assert.equal(ctx.source_material, 'Chapter 1: cash flow. Chapter 2: emergency fund.');
  assert.equal(ctx.source_material_present, true);
  assert.deepEqual(ctx.source_filenames, ['budget.pdf']);
});

// ---------------------------------------------------------------------------
// F1 — listProjectSourceFiles throws → treated as "none" (safe-degrade). The
// Intake must NOT assert a file is present off a transient read error, and must
// NOT crash the turn.
// Counter-example: removing the try/catch around the list call would throw here.
// ---------------------------------------------------------------------------
test('F1 intake + DB error on list: safe-degrades to presence=false, no throw', async () => {
  const deps = mockDeps({ throwOnList: true });
  const block = await buildDesignContextBlock(deps, {
    userId: 'u1', projectId: 'p1', priorDraft: null, includeSource: false,
  });
  const ctx = parseContext(block);

  assert.equal(ctx.source_material_present, false);
  assert.deepEqual(ctx.source_filenames, []);
  assert.doesNotMatch(block, /NEVER tell/);
});

// ---------------------------------------------------------------------------
// W25(a) — today's date is injected as `todays_date` (ISO YYYY-MM-DD) for the
// Architect's deadline fit-check math. ARCHITECT-ONLY: the Intake is answer-blind
// and forbidden from date math, so it must NOT receive the field.
// Counter-example (architect): removing todays_date, or emitting the "Month DD"
// tag-date shape instead of ISO, fails the equality.
// Counter-example (intake): injecting on both stages (the reverted design) fails
// the absence assertion below.
// ---------------------------------------------------------------------------
test('W25a: todays_date injected as ISO YYYY-MM-DD on the architect stage', async () => {
  const deps = mockDeps({
    files: [{ filename: 'budget.pdf' }],
    sourceText: 'Ch1',
    now: new Date('2026-07-25T18:30:00Z'),
  });
  const block = await buildDesignContextBlock(deps, {
    userId: 'u1', projectId: 'p1', priorDraft: null, includeSource: true,
  });
  const ctx = parseContext(block);

  assert.equal(ctx.todays_date, '2026-07-25');
});

test('W25a: todays_date NOT injected on the answer-blind intake stage', async () => {
  const deps = mockDeps({ files: [], now: new Date('2026-07-25T18:30:00Z') });
  const block = await buildDesignContextBlock(deps, {
    userId: 'u1', projectId: 'p1', priorDraft: null, includeSource: false,
  });
  const ctx = parseContext(block);

  assert.equal('todays_date' in ctx, false, 'Intake is forbidden date math — must not receive today');
});
