# Scoring Tool-Call Architecture — Decisions + Pseudocode

**Status:** Tier A decisions LOCKED 2026-05-15 by Taylor. Tier B decisions wait for Scott's rubric (Monday 2026-05-18 meeting). Scoring code implementation begins post-rubric-arrival (~Tuesday 2026-05-19).

**Origin constraint:** rubric content is Scott-pending. Architecture is **dimension-agnostic** — when Scott's rubric lands, only `score-prompt.json` content changes, not the endpoint or output schema scaffolding.

---

## Decision status table — current state

| # | Decision | Tier | Status | Locked answer |
|---|---|---|---|---|
| 1 | Endpoint shape | A | ✅ LOCKED 2026-05-15 | Extend existing handler + rename route to `/api/session/score` (hard replace, no alias) |
| 2 | Prompt file | A | ✅ LOCKED 2026-05-15 | Replace `audit-prompt.json` with new `score-prompt.json` |
| 3 | Persistence | A | ✅ LOCKED 2026-05-15 | NEW `scores` table with FK to `sessions.id` (per A3b) |
| 4 | Paywall gate location | A | ✅ LOCKED 2026-05-15 | Server-side endpoint check |
| 5 | Score scale | B | ⏳ Scott | Comes with rubric content |
| 6 | `evidence_quote` required vs optional | B | ⏳ Scott | Pedagogy decision |
| 7 | `moments[]` cap | B | ⏳ Scott | Suggest 5 as default |
| 8 | Force `tool_choice` | C | ✅ LOCKED | Force |
| 9 | `rubric_version` field | C | ✅ LOCKED | Manual bump (auto-hash deferred post-validation) |
| 10 | Re-scoring policy | C | ✅ LOCKED 2026-05-15 | Append-only inserts (natural with A3b — every scoring run = new row) |
| 11 | `max_tokens` formula | C | ✅ LOCKED | `250 * N_dimensions + 1000`, cap 3000 |
| 12 | Top-level output schema | B | ⏳ Scott | Reassigned from C → B per Taylor 2026-05-15 — rubric will shape this |
| 13 | Per-dimension output schema | B | ⏳ Scott | Reassigned from C → B per Taylor 2026-05-15 — rubric will shape this |

---

## Tier A — locked decisions + rationale

### A1. ✅ Endpoint shape — extend + rename

**Decision:** Extend the existing handler at `summit/v1/server.js:1803` (currently `/api/session/audit`) and **rename the route to `/api/session/score`**. Hard replace — no alias for the old route. The legacy violation-detector audit isn't being used; Scott does pedagogy review on his own.

**Caller to update:** `summit/v1/public/index.html` is the only place that calls `/api/session/audit` (per grep 2026-05-15). One-line update.

### A2. ✅ Prompt file — replace, don't dual-file

**Decision:** Delete `audit-prompt.json`, create `score-prompt.json` with the new rubric-based structure. Update the `loadPromptFile('audit-prompt.json')` call in server.js to point at the new file. Update `DEBUGGING.md` + notes that reference the old filename.

**Rationale:** consistent with A1 — legacy violation-detector audit isn't being used. Single source of truth for the audit/scoring prompt.

### A3. ✅ Persistence — new `scores` table (A3b)

**Decision:** Create a new `scores` table with FK to `sessions.id`. Migration:

```sql
CREATE TABLE scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  score jsonb NOT NULL,
  rubric_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_scores_session_id ON scores(session_id);
CREATE INDEX idx_scores_created_at ON scores(created_at DESC);
-- GRANTs per project_supabase_data_api_grant_change memory
GRANT SELECT, INSERT ON scores TO anon, authenticated;
```

**`db.js` helpers needed:**
- `createScore(sessionId, scoreData, rubricVersion)` — INSERT, returns new score row
- `getLatestScoreForSession(sessionId)` — SELECT ORDER BY created_at DESC LIMIT 1
- `listScoresForSession(sessionId)` — SELECT ORDER BY created_at DESC (full history)

**Rationale:** ~30-45 min extra vs jsonb column, but pairs cleanly with C10 (append-only history). Lets you re-run scoring as Scott iterates the rubric, with full audit trail.

### A4. ✅ Paywall gate — server-side

**Decision:** `/api/session/score` checks `session.user_id` exists before returning score JSON. Unauthed → 401 with `{ error: 'account_required_for_score' }`. Frontend handles the 401 by routing to paywall.

**Rationale:** frontend gating is bypass-able (dev tools, see score in network response). Paywall is the demand-validation lever; if bypassable, validation signal breaks.

---

## Tier B — waits for Scott's rubric (2026-05-18 meeting)

### B5. Score scale
Default if not specified: 1-5 integer, with anchors at 1 ("no signal") and 5 ("can defend under push-back").

### B6. Evidence quote — required or optional?
**Recommendation:** required (forces grounding, addresses "trustworthy mastery signal" finding). Scott may want flexibility — could become `evidence_type: quote | pattern | absence`.

### B7. Moments array cap
Default: `maxItems: 5`. Pedagogy may argue for different ceiling.

### B12 + B13. Output schema shape
Default candidate (revise with rubric):
- Top-level: `{ dimensions, summary, moments }`
- Per dimension: `{ id, score, evidence_quote, explanation }`

These were originally Tier C; Taylor moved to Tier B since rubric will shape final structure.

---

## Tier C — locked defaults

- **C8** — Force `tool_choice: { type: "tool", name: "record_score" }`
- **C9** — Manual `rubric_version` string in `score-prompt.json` (auto-hash deferred)
- **C10** — Append-only inserts on `scores` table (every scoring run = new row, full history naturally preserved)
- **C11** — `max_tokens = min(250 * N_dimensions + 1000, 3000)`. Constants: `SCORING_MAX_TOKENS_BASE = 1000`, `SCORING_MAX_TOKENS_PER_DIMENSION = 250`.

---

## Pseudocode (locked architecture)

```js
// summit/v1/server.js — new /api/session/score endpoint (rename of /api/session/audit at L1803)

app.post('/api/session/score', async (req, res) => {
  const { session_id, consent } = req.body;
  if (!consent) return res.status(400).json({ error: 'consent_required' });

  // A4: server-side paywall gate
  const session = await db.getSession(session_id);
  if (!session) return res.status(404).json({ error: 'session_not_found' });
  if (!session.user_id) {
    return res.status(401).json({ error: 'account_required_for_score' });
  }

  // A2: load the new score-prompt.json
  const scoreConfig = loadPromptFile('score-prompt.json');

  // Build transcript with turn indices (for moments[].turn_index anchoring)
  const transcript = await db.getMessagesForSession(session_id);
  const transcriptStr = transcript
    .map((m, i) => `Turn ${i} [${m.role}]: ${m.content}`)
    .join('\n\n');

  // Tool definition (C8 forced choice; B12/B13 schema is current candidate, revise w/ rubric)
  const scoringTool = {
    name: 'record_score',
    description: 'Record the rubric-based score for this session.',
    input_schema: {
      type: 'object',
      required: ['dimensions', 'summary', 'moments'],
      properties: {
        dimensions: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'score', 'evidence_quote', 'explanation'],
            properties: {
              id: { type: 'string', pattern: '\\S' },
              score: { type: 'integer' },  // B5: bounds from rubric
              evidence_quote: { type: 'string', pattern: '\\S' },  // B6: required
              explanation: { type: 'string', pattern: '\\S' }
            }
          }
        },
        summary: { type: 'string', pattern: '\\S' },
        moments: {
          type: 'array',
          maxItems: 5,  // B7 default
          items: {
            type: 'object',
            required: ['description', 'turn_index'],
            properties: {
              description: { type: 'string', pattern: '\\S' },
              turn_index: { type: 'integer', minimum: 0 }
            }
          }
        }
      }
    }
  };

  // C11: budgeted max_tokens
  const N = scoreConfig.rubric_dimensions.length;
  const maxTokens = Math.min(250 * N + 1000, 3000);

  // Anthropic call with forced tool
  const response = await anthropic.messages.create({
    model: scoreConfig.model || 'claude-sonnet-4-6',
    max_tokens: maxTokens,
    system: scoreConfig.system,
    tools: [scoringTool],
    tool_choice: { type: 'tool', name: 'record_score' },
    messages: [{
      role: 'user',
      content: `<gameplan>${JSON.stringify(session.gameplan)}</gameplan>\n\n<transcript>${transcriptStr}</transcript>\n\nScore this session against the rubric. Use record_score.`
    }]
  });

  // Ajv validation at trust boundary (crib from synthesis flow / gameplan validation)
  const toolUseBlock = response.content.find(b => b.type === 'tool_use' && b.name === 'record_score');
  if (!toolUseBlock) {
    log.error('scoring: no tool_use', { session_id });
    return res.status(500).json({ error: 'scoring_no_tool_use' });
  }
  const validateScore = ajv.compile(scoringTool.input_schema);
  if (!validateScore(toolUseBlock.input)) {
    log.error('scoring: schema validation failed', { errors: validateScore.errors, session_id });
    return res.status(500).json({ error: 'scoring_invalid_output' });
  }

  // A3 + C10: insert new row, append-only history
  const newScoreRow = await db.createScore(
    session_id,
    toolUseBlock.input,
    scoreConfig.rubric_version
  );

  return res.json({
    ok: true,
    score: toolUseBlock.input,
    rubric_version: scoreConfig.rubric_version,
    score_id: newScoreRow.id
  });
});
```

**Scaffold for `summit/v1/prompts/score-prompt.json`** (Scott fills `rubric_dimensions`):

```json
{
  "model": "claude-sonnet-4-6",
  "system": "You are an expert learning auditor. Score this Summit session against the rubric below. Use the record_score tool. Ground every dimension score in a direct quote from the transcript.",
  "rubric_version": "v0.1",
  "rubric_dimensions": [
    // 🔴 SCOTT-PENDING (2026-05-18 meeting). Each dimension: { id, name, description, weight, criteria, score_anchors }
  ]
}
```

---

## Implementation order (Tuesday 2026-05-19 — assuming rubric in hand EOD Monday)

1. **Migration: create `scores` table** + GRANTs (Supabase dashboard or SQL editor)
2. **Create `summit/v1/prompts/score-prompt.json`** with Scott's rubric content
3. **Delete `audit-prompt.json`** (or rename to `.deprecated`)
4. **Rename route in `server.js:1803`** from `/api/session/audit` to `/api/session/score`
5. **Replace handler body** with the pseudocode above
6. **Update `summit/v1/public/index.html`** to call new route name
7. **Add `db.js` helpers**: `createScore()`, `getLatestScoreForSession()`, `listScoresForSession()`
8. **Wire Ajv validation** (crib pattern from synthesis flow if there's an existing helper)
9. **Sweep `DEBUGGING.md`** + notes for `audit-prompt` references — update or remove
10. **Tests:** characterization test for tool_use → DB round-trip with mock Anthropic response

---

## Open question for Monday Scott meeting

- Tier B decisions (B5, B6, B7, B12, B13) — Scott's rubric content settles these
- Whether to keep the legacy violation-detector capability somehow (default: no, drop it per A1+A2)
- Re-scoring history visibility — does the dashboard show "Score 1 → Score 2 → Score 3" or just latest?

---

## What this doc does NOT cover

- The rubric dimensions themselves (Scott)
- The score+report UI rendering (frontend work, separate)
- Custom SMTP, domain, branded emails (Friday/Saturday plumbing, deferred)
- Account-to-session linkage (separate Saturday auth integration task)
- The audit-engine v2 (multi-rater, calibration, eval suite) — Tier 3, post-validation
