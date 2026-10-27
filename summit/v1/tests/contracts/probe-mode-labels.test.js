// CONTRACT — every probe mode's transcript label can actually be saved.
//
// WHY IT IS SILENT-EXPENSIVE. messages.agent is guarded by a CHECK allowlist and the
// transcript write is fire-and-forget: a label the database rejects drops the message
// with no error the learner sees. That has lost transcripts three times (migrations
// 033, 047, 101). Challenge mode shipped its 'challenge' label without one; the
// blast-radius pass caught it (2026-10-27, migration 114).
//
// WHAT IT PINS: for every mode in the registry, every label its transcriptLabel can
// return is in db.PERSIST_AGENT_LABELS — the list checkAgentLabelDrift compares to the
// live constraint at boot, and that each widening migration must match.
// HONEST FLOOR: this proves code ⊆ code-list. That the LIVE constraint matches the list
// is the boot drift check's job and the live-tier test's, not this file's.
//
// Run: node --test tests/contracts/probe-mode-labels.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');
const { MODES } = require('../../lib/probe/modes/index.js');

const VARIANTS = [undefined, null, 'gapfinder', 'pretest', 'challenge', 'bogus'];

test('every mode\'s transcript label is on the persist allowlist', () => {
  for (const [name, mode] of Object.entries(MODES)) {
    for (const v of VARIANTS) {
      const label = mode.transcriptLabel(v);
      if (label == null) continue;
      assert.ok(db.PERSIST_AGENT_LABELS.includes(label), `mode ${name} writes '${label}', which messages_agent_check would reject`);
    }
  }
  // COUNTER-EXAMPLE: remove 'challenge' from PERSIST_AGENT_LABELS and this fails.
});

// PRE-EXISTING, found by this file on 2026-10-27: Gap-Finder labels its 'lecture' variant
// 'lecture' (gapfinder/turn.js transcriptLabel), which is NOT on the allowlist, so a
// lecture-variant probe would lose its transcript. Not caused by challenge mode; left
// visible here for Taylor to rule (add the label + a widening migration, or map it).
test("Gap-Finder's lecture variant label can be saved", { todo: 'lecture is not on messages_agent_check — needs a ruling' }, () => {
  assert.ok(db.PERSIST_AGENT_LABELS.includes(MODES.gapfinder.transcriptLabel('lecture')));
});
