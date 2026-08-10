// Contract tests for lib/fluency-upload.js.
//
// The load-bearing invariant is the SCOPE PREFIX. Taylor's whole isolation
// ruling (2026-08-10) rests on an upload scope being unmistakable for a project
// or session scope: uploaded nodes are unbuilt by definition, so the drill's
// built-gate (lib/fluency-drill.js:323-339, the #124 generation->exposure fix)
// must relax for them — and confining them to their own scope kind is what keeps
// that relaxation from ever reaching a project/session queue.
//
// A regression there is SILENT and EXPENSIVE: nothing crashes, a scope lookup
// just quietly resolves to the wrong kind and cold nodes leak into a real queue.
// Hence a contract test at creation time rather than after a future fix.

const test = require('node:test');
const assert = require('node:assert');

const {
  isFluencyUploadEnabled,
  newUploadScopeId,
  isUploadScopeId,
  titleFromFilename,
  prepareUpload,
  UPLOAD_SCOPE_PREFIX,
} = require('../../lib/fluency-upload');

// Stand-ins for the two server.js collaborators. The real ones are covered by
// their own call sites; these pin THIS module's branching, not their parsing.
const deps = {
  extractText: async (buffer) => buffer.toString('utf-8'),
  unusableSourceReason: (text) => (text && text.trim() ? null : 'no readable text'),
};

// ---------------------------------------------------------------------------
// The isolation invariant
// ---------------------------------------------------------------------------

test('scope ids carry the fu_ prefix and are unique', () => {
  const a = newUploadScopeId();
  const b = newUploadScopeId();
  assert.ok(a.startsWith(UPLOAD_SCOPE_PREFIX), 'minted id must carry the prefix');
  assert.notStrictEqual(a, b, 'two mints must not collide');
});

// Counter-example: this fails the moment someone mints a bare uuid (dropping the
// prefix) or widens isUploadScopeId to a substring/regex match — either change
// lets an upload scope be mistaken for a project scope.
test('isUploadScopeId accepts ONLY upload scopes, never a project or session id', () => {
  assert.strictEqual(isUploadScopeId(newUploadScopeId()), true);

  // A project scope_id is a bare uuid::text (migration 036:74).
  assert.strictEqual(isUploadScopeId('3f2b1c4e-9a77-4f0d-8b21-6c5d4e3f2a10'), false);
  // A standalone scope_id is a session token.
  assert.strictEqual(isUploadScopeId('sess_abc123'), false);
  // The prefix must be a PREFIX, not "appears anywhere".
  assert.strictEqual(isUploadScopeId('proj-fu_not-an-upload'), false);

  for (const junk of [null, undefined, 42, {}, '']) {
    assert.strictEqual(isUploadScopeId(junk), false, `junk input ${String(junk)}`);
  }
});

// ---------------------------------------------------------------------------
// Entitlement — both flags, dark by default
// ---------------------------------------------------------------------------

test('upload requires BOTH the fluency flag and its own kill switch', () => {
  const saved = [process.env.FLUENCY_ENCODING_ENABLED, process.env.FLUENCY_UPLOAD_ENABLED];
  try {
    const cases = [
      ['0', '0', false],
      ['1', '0', false],   // mode on, feature still dark
      ['0', '1', false],   // feature on but no Fluency entitlement
      ['1', '1', true],
    ];
    for (const [enc, up, expected] of cases) {
      process.env.FLUENCY_ENCODING_ENABLED = enc;
      process.env.FLUENCY_UPLOAD_ENABLED = up;
      assert.strictEqual(isFluencyUploadEnabled(), expected, `enc=${enc} up=${up}`);
    }
  } finally {
    [process.env.FLUENCY_ENCODING_ENABLED, process.env.FLUENCY_UPLOAD_ENABLED] = saved;
    if (saved[0] === undefined) delete process.env.FLUENCY_ENCODING_ENABLED;
    if (saved[1] === undefined) delete process.env.FLUENCY_UPLOAD_ENABLED;
  }
});

// ---------------------------------------------------------------------------
// prepareUpload — happy path + every learner-caused refusal
// ---------------------------------------------------------------------------

test('prepareUpload returns a persistable row on the happy path', async () => {
  const row = await prepareUpload(
    { buffer: Buffer.from('# Contracts\nOffer, acceptance, consideration.'), filename: 'bar_outline.md' },
    deps,
  );
  assert.ok(isUploadScopeId(row.scopeId));
  assert.strictEqual(row.title, 'bar outline');
  assert.strictEqual(row.filename, 'bar_outline.md');
  assert.strictEqual(row.charCount, row.parsedText.length);
  assert.strictEqual(row.truncated, false);
});

// Every refusal must carry .userMessage — that is how the endpoint tells a
// learner-caused failure (surface the reason verbatim) from a server fault (500).
// Counter-example: fails if any branch throws a bare Error.
test('learner-caused failures refuse with a user-facing reason', async () => {
  const cases = [
    ['empty file', { buffer: Buffer.alloc(0), filename: 'a.md' }, deps],
    ['unsupported type', { buffer: Buffer.from('x'), filename: 'a.exe' }, deps],
    ['no readable text (scanned PDF shape)', { buffer: Buffer.from('   '), filename: 'a.pdf' }, deps],
    ['corrupt / mislabeled file', { buffer: Buffer.from('x'), filename: 'a.pdf' }, {
      extractText: async () => { throw new Error('parser blew up'); },
      unusableSourceReason: () => null,
    }],
  ];
  for (const [label, args, d] of cases) {
    await assert.rejects(
      () => prepareUpload(args, d),
      (e) => {
        assert.ok(e.userMessage, `${label}: refusal must carry .userMessage`);
        return true;
      },
      label,
    );
  }
});

test('oversized material is cut at a boundary and flagged truncated', async () => {
  const row = await prepareUpload(
    { buffer: Buffer.from('a'.repeat(5000)), filename: 'long.md' },
    deps,
    { maxChars: 1000 },
  );
  assert.strictEqual(row.truncated, true);
  assert.ok(row.charCount <= 1000, 'kept text must respect the cap');
  assert.strictEqual(row.charCount, row.parsedText.length, 'charCount must match what is stored');
});

test('a file exactly at the cap is NOT reported truncated', async () => {
  const row = await prepareUpload(
    { buffer: Buffer.from('a'.repeat(1000)), filename: 'exact.md' },
    deps,
    { maxChars: 1000 },
  );
  assert.strictEqual(row.truncated, false);
});

test('titleFromFilename never returns blank', () => {
  assert.strictEqual(titleFromFilename('my_notes.pdf'), 'my notes');
  assert.strictEqual(titleFromFilename('notes.md'), 'notes');
  assert.ok(titleFromFilename('').length > 0);
  assert.ok(titleFromFilename(null).length > 0);
});
