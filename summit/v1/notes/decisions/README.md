# Summit decision logs

One file per IP-defining decision: **what** was decided, **what alternatives** were considered, **why** this choice. These are the IP-defense artifact — they document Taylor's creative contribution under the Thaler v. Perlmutter standard (purely AI-generated work has no copyright; you must show human creative input).

## Who writes what

Per CLAUDE.md § "IP documentation discipline" (item 7 of "How to own AI-written code efficiently"):

- **Claude scaffolds:** template, index, supporting facts (date, files involved, related memory references).
- **Taylor writes the rationale.** WHY / ALTERNATIVES / TRADEOFFS sections MUST be Taylor-written. Otherwise the log defeats its own legal purpose.

> ⚠ If you (Claude) are reading this and considering filling in the WHY / ALTERNATIVES / TRADEOFFS sections of a decision log — **STOP**. Surface the question to Taylor instead. The legal value of the log depends on him answering it. Even "first draft" or "summary of what you said" defeats the purpose — paraphrasing through an AI still counts as AI-mediated authorship.

## How to use

1. Read `INDEX.md` — list of decisions that need logs (historical + new).
2. Pick one. Copy `_TEMPLATE.md` to `<YYYY-MM-DD>-<short-topic>.md`.
3. Fill in WHAT / DATE / FILES / RELATED-MEMORY (Claude can help with all of these — they're facts).
4. Taylor fills WHY / ALTERNATIVES / TRADEOFFS.
5. Update INDEX.md status checkbox.

## Scope — what to log

Decisions worth logging (IP-defining):
- Scoring / audit-engine architecture
- Prompt content (`prompt.json`, `audit-prompt.json`)
- Pedagogy logic in any agent
- Multi-agent architecture choices
- Anything a prof, dept chair, or investor would ask about in a pitch

Decisions NOT worth logging (plumbing — use code comments + `summit/detailedREADME.md` instead):
- DB migration mechanics
- Test infrastructure
- Deploy gate config
- CSS / admin UI
- Persistence wiring (`db.js` internals)

## Pitch use

When defending a choice in front of Bean / Reynolds / a prof, the decision log answers the *"why this and not the alternative?"* half of the defend-check (CLAUDE.md item 5) without you having to reconstruct reasoning mid-pitch.
