// Tests for the #257 Intake decomposition summary — "Intake opens with the
// decomposition in hand" (Scott, shared-todo #257).
//
// Scott's published Intake prompt declares this as YOUR INPUT: "the conceptual-node
// and leaf counts, and the shape of the material — its arcs, its links, its fluency
// deck" (agent_master_intake.md:31), and its depth conversation computes plan options
// from the counts at ~1 conceptual node / 12 minutes (:59-66). Before this block, that
// arithmetic ran against nothing.
//
// The two properties that matter:
//   1. Intake gets COUNTS + LABELS, never the whole carve. It authors nothing
//      structural and must not be able to read the decomposition back at the learner.
//   2. PRESENT-ONLY-WHEN-REAL. A not-yet-carved project omits the key entirely rather
//      than sending zeros — "0 nodes" in the prompt is a negative claim an Intake can
//      repeat to the learner as "your material holds nothing."
//
// Run: node --test tests/unit/design-context-decomposition-summary.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildDesignContextBlock } = require('../../lib/curriculum-designer.js');

const DECOMP = [
  {
    unit_id: 'p1',
    label: 'Reversal of reputation',
    depends_on: [],
    canonical_branch: { label: 'Reversal', canonical_text: 'the boast becomes the indictment' },
    leaves: [
      { leaf_key: 'p1.a', label: 'the boast', kind: 'conceptual' },
      { leaf_key: 'p1.b', label: 'Nisroch', kind: 'recall' },
      { leaf_key: 'p1.c', label: 'unmarked leaf' },   // no kind → reads as conceptual
    ],
  },
  {
    unit_id: 'p2',
    label: 'Deliverance',
    depends_on: ['p1'],
    canonical_branch: { label: 'Deliverance', canonical_text: 'rescue from outside' },
    leaves: [{ leaf_key: 'p2.a', label: 'the angel', kind: 'conceptual' }],
  },
];

function mockDeps({ decomp = DECOMP, links = null, decompThrows = false } = {}) {
  return {
    decomposeSplitEnabled: true,
    db: {
      getProject: async () => ({ scopeDescription: 'Isaiah 36-39' }),
      getProjectSourceText: async () => 'SOURCE',
      listProjectMemories: async () => [],
      listProjectSourceFiles: async () => [{ filename: 'isaiah.md' }],
      getProjectDecomposition: async () => {
        if (decompThrows) throw new Error('read replica lag');
        return decomp;
      },
      getProjectDecompositionLinks: async () => links,
    },
  };
}

function parseContext(block) {
  const m = block.match(/--- DESIGN CONTEXT ---\n([\s\S]*?)\n--- END OF DESIGN CONTEXT ---/);
  assert.ok(m, 'design context block must contain a JSON payload');
  return JSON.parse(m[1]);
}

const INTAKE = {
  userId: 'u1', projectId: 'p1', priorDraft: null,
  includeSource: false, includeDecompositionSummary: true,
};

test('Intake receives the counts, the fluency deck split, and the arcs by name', async () => {
  const ctx = parseContext(await buildDesignContextBlock(mockDeps(), INTAKE));
  const s = ctx.decomposition_summary;
  assert.ok(s, 'decomposition_summary must be present');
  assert.equal(s.conceptual_nodes, 2);
  assert.equal(s.leaves, 4);
  // The unmarked leaf counts as conceptual — the same default the drill applies at
  // read time, so the deck Intake describes matches the deck the learner gets.
  assert.deepEqual(s.fluency_deck, { conceptual: 3, recall: 1 });
  assert.deepEqual(s.arcs, ['Reversal of reputation', 'Deliverance']);
});

// CE: fails the moment the whole carve is handed to Intake. It authors nothing
// structural (agent_master_intake.md:21) and must not be able to teach from this —
// canonical text and leaf detail are exactly what would let it.
test('Intake never receives canonical text, leaves, or the raw decomposition', async () => {
  const block = await buildDesignContextBlock(mockDeps(), INTAKE);
  const ctx = parseContext(block);
  assert.equal(ctx.decomposition, undefined, 'the raw decomposition is Architect-only');
  assert.equal(block.includes('the boast becomes the indictment'), false, 'canonical text leaked');
  assert.equal(block.includes('leaf_key'), false, 'leaf-level detail leaked');
  assert.equal(block.includes('Nisroch'), false, 'a leaf label leaked');
});

// CE: fails if absence is ever sent as zeros. "conceptual_nodes: 0" is a negative
// claim in the prompt of every not-yet-carved project, and an Intake that reads it can
// tell the learner their material holds nothing.
test('no carve yet → the key is OMITTED, not zeroed', async () => {
  const ctx = parseContext(await buildDesignContextBlock(mockDeps({ decomp: null }), INTAKE));
  assert.equal(ctx.decomposition_summary, undefined);
});

test('a READ ERROR omits the key rather than degrading to zeros', async () => {
  const ctx = parseContext(await buildDesignContextBlock(mockDeps({ decompThrows: true }), INTAKE));
  assert.equal(ctx.decomposition_summary, undefined);
});

// Links are COUNTED, never quoted — Intake offers scope, it does not preview the
// connections the build session exists to make the learner produce.
test('structured links are counted, never quoted', async () => {
  const links = [{ from_unit_id: 'p1', to_unit_id: 'p2', statement: 'the boast is what the deliverance answers' }];
  const block = await buildDesignContextBlock(mockDeps({ links }), INTAKE);
  const ctx = parseContext(block);
  assert.equal(ctx.decomposition_summary.links, 1);
  assert.equal(block.includes('the boast is what the deliverance answers'), false, 'a link statement leaked');
});

// While Scott's Decomposer emits links as prose (#264) there is no structured link
// layer. CE: fails if that absence starts reporting `links: 0`, which an Intake can
// read as "this material has no connections" — false, and the opposite of the truth.
test('no structured links → the links key is absent, never 0', async () => {
  const ctx = parseContext(await buildDesignContextBlock(mockDeps({ links: null }), INTAKE));
  assert.equal('links' in ctx.decomposition_summary, false);
});

// The Architect side of #257: it gets the WHOLE decomposition, and the structured
// links alongside it when they exist.
test('the Architect receives the whole decomposition plus structured links', async () => {
  const links = [{ from_unit_id: 'p1', to_unit_id: 'p2', statement: 's' }];
  const ctx = parseContext(await buildDesignContextBlock(mockDeps({ links }), {
    userId: 'u1', projectId: 'p1', priorDraft: null,
    includeSource: true, includeStoredDecomposition: true,
  }));
  assert.equal(ctx.decomposition.length, 2);
  assert.deepEqual(ctx.links, links);
  assert.equal(ctx.decomposition_summary, undefined, 'the summary is Intake-only');
});
