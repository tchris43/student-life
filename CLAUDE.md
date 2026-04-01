# Summit AI — Development Guidelines

## Development Process

### Taylor Makes the Decisions
- **Explain before writing.** Before writing any major component, explain what it does, why it's structured that way, and what decisions need to be made. Do NOT write code until Taylor understands the approach and gives the green light.
- **Stop and ask on decisions.** If a design decision comes up mid-build (architecture choices, how to handle edge cases, tradeoffs), stop and present the options to Taylor rather than making the call silently.
- **No surprise complexity.** If a component is going to be more complex than expected, flag it and explain why before proceeding.

### Understanding Checks
- After completing a major component, ask Taylor if he wants a /thinkDeep session to verify he understands the code before moving on. Don't skip ahead — Taylor needs to understand each piece to maintain and debug it later.
- After an understanding check, save what Taylor learned to `summit/v1/notes/<filename>_taylor_notes.md`. These capture Taylor's understanding of each component in his own terms — what it does, why it's built that way, and key details he needs to remember.

### Architecture Documentation
- When architecture decisions are discussed or made, update `summit/detailedREADME.md` with what was decided and why. This file should explain how things work in plain language so Taylor or a new developer can understand the system without reading every line of code.

### Project Structure
- Do NOT move node_modules, package.json, or package-lock.json from their default locations. Every Node.js tool and hosting platform expects them at the project root. Moving them breaks tooling.
- Keep the file structure standard and conventional so other developers (or future Taylor) can navigate it immediately.
- Day-to-day working files: `server.js`, `public/`, `prompt.json`. Everything else is config that rarely changes.

## Code Quality Rules

### AUDIT Comments
When writing or modifying code, add `// AUDIT:` comments at any point where something could break, behave unexpectedly, or become a maintenance issue. These should explain WHAT could go wrong and WHY, not just flag the line. Examples:

```js
// AUDIT: Context window could exceed limit here if session is long — need compression before this point
// AUDIT: If Anthropic changes streaming format, this parser will break — tied to current SSE spec
// AUDIT: This timeout is hardcoded at 30s — may need adjustment for Opus which responds slower
```

### DEBUGGING.md
After writing or modifying a component, update the relevant DEBUGGING.md with symptom → cause mappings:
- **Summit**: `summit/v1/DEBUGGING.md`
- **upShift**: `upShift/v1_dev/DEBUGGING.md`

Format:

```
## [Component Name]
- If [symptom]: check [file:location] — [likely cause]
```

This file is the FIRST thing to read when diagnosing a bug. Keep entries short and specific. Each component should have 2-3 entries covering the most likely failure modes.

### General
- Keep code simple. Prefer clarity over cleverness.
- Use descriptive variable and function names — the code should read like documentation.
- Abstract the LLM API call behind a single function (`callModel`) so the model can be swapped easily.
