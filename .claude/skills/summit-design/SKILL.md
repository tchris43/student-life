---
name: summit-design
description: >
  Summit's visual design system — the su- token set, component classes, and the
  non-negotiables behind them, all shipped in summit/v1/public/summit-ui.css.
  Squared panels and hard rules over a near-white ground, brand navy for actions
  only, a separate gap/shaky/held state scale, serif headlines and mono numerals.
  Invoke when building, restyling, or reviewing ANY Summit page or component —
  new screen, CSS work, "make this look right", or a design review of a diff.
  Do NOT use for Momentum (see momentum-design) or any non-Summit project.
---

# Summit Design System

**The source of truth is [`summit/v1/public/summit-ui.css`](../../../summit/v1/public/summit-ui.css).**
It carries the full rationale in its comments — why the accent stopped being green,
why each state band ships two steps, why the hairline and the control boundary are
different values. Read it when a rule here needs justification. This skill is the
operational summary so the system gets applied even when that file is not open.

Deeper background: `summit/v1/notes/probe_taste_first_design.md` and
`summit/v1/notes/ui_design_ai_source_material.md`.

## The direction in one paragraph

Summit reads as **infrastructure a department already trusts**. Squared corners,
hard rules, a heavy top band, forms that state plainly what they want, content
left-aligned and dense. Nothing decorative. The STRUCTURE is borrowed from the US
Web Design System (public domain) — spacing scale, form patterns, contrast and
hit-target rules. The IDENTITY is Summit's own: the brand navy, the gap/shaky/held
vocabulary, and the serif carried over from the probe report.

## Non-negotiables — these ARE the system

1. **Accent is for actions only.** `--su-accent` appears on what you press. State
   color is a *separate scale* and never doubles as the accent. This is the one
   rule that broke when the accent was briefly green.
2. **The state trio is Summit's vocabulary.** gap / shaky / held. Each band ships
   **two steps** — a `text` value (clears 4.5:1) and a `-fill` value (clears 3:1
   as a mark). Meters and bars take `-fill`; numerals and words take the text
   value. One value cannot do both jobs.
3. **Color is never the only channel.** Every state ships with its WORD and a
   bordered enclosure (`.su-badge`, `.su-score`). Survives a colorblind reader and
   a washed-out projector.
4. **Panels squared (`--su-radius: 2px`), controls rounded (`--su-r-control: 6px`).**
   A 0px input beside a 0px button is the harshest thing on a form; a stack of
   soft-rounded cards is a generated-look tell. Both are avoided deliberately.
5. **Content is LEFT-ALIGNED.** There is no centered-hero utility and none gets added.
6. **Serif headlines, mono numerals** — type carries hierarchy instead of size alone.
7. **Whitespace and rules over shadows.** No card shadows anywhere in the system.
8. **No institution name, logo, or domain** in Summit's chrome. A course code is the
   right level of specificity in the band. No federal seals or `.gov` cues either —
   USWDS structure must not imply government endorsement.
9. **Spacing comes off the 4px scale.** A gap not on the scale is a mistake, not a
   decision.
10. **Focus is restyled, never removed.** 3px accent outline, 2px offset.

## Adoption rule (ruled by Taylor 2026-09-01)

**Every learner-facing, professor-facing, and demo/marketing page links
`summit-ui.css` and composes with `su-` classes.** Page-local `<style>` blocks may
add page-specific rules but **must never redefine an `su-` class** — when a local
rule starts fighting one in the system, the rule belongs in the system file.

**Explicitly exempt** — internal surfaces, kept as-is on purpose:
`public/admin.html` · `public/auth/test.html` · `public/legal/*.html`

**Fully adopted as of 2026-09-01** — every in-scope page links `summit-ui.css`. The
one page still carrying a design debt is `intro.html`: it is colour-migrated but
keeps a centered hero and a decorative mountain above the CTA, which is the biggest
generated-look tell in the product. Its fix is layout, not colour, and it is the
public landing page — Drive-tier by the pitch-surface test, so Taylor owns it.

Everything else in `public/` is in scope. As of 2026-09-01 only 5 pages had adopted
it (`probe.html`, `professor.html`, `class-gap-map.html`, `probe-text-review.html`,
`onboarding/dashboard.html`); the rest are a migration backlog, not a precedent.

## Tokens (all `--su-` prefixed, defined on `:root`)

**Ground** `--su-bg` #FFFFFF · `--su-bg-alt` #FAFCFF · `--su-bg-sunk` #EFF5FF

**Lines** `--su-rule` #1A1A3E (heavy 2px structural) · `--su-hair` #D9E2F0
(decorative separators ONLY) · `--su-line-strong` #7D8FA8 (control boundaries —
an input edge you cannot see is not soft design)

**Ink** `--su-ink` #0F1B2D · `--su-mid` #4A5568 · `--su-mute` #68758A (4.67:1 —
the floor for small text)

**Identity** `--su-accent` #2A2A52 · `--su-accent-deep` #1A1A3E ·
`--su-accent-soft` #ECEDF5 · `--su-on-accent` #FFFFFF

**State** — text / fill / wash per band:
gap #8E2A20 / #A32E24 / #F7E6E3 · shaky #7A5410 / #D19412 / #FAF0DA ·
held #0A5E45 / #08825E / #E0F0EA

**Type** `--su-serif` (Iowan Old Style → Palatino → Georgia) · `--su-sans` (system
stack) · `--su-mono`. **Summit ships NO webfonts**, so no font license attaches —
keep it that way unless adopting Public Sans (public domain; the CSS documents the
exact steps).

**Transcript** `--su-r-bubble` 12px · `--su-code-bg` #1E1E2E · `--su-code-ink` #E6E6F0
— the `.su-transcript` / `.su-msg` component. **This is the ONE place the squared
rule bends, deliberately and by name:** a bubble is a speech act, not a panel, and
the rounding is what makes a transcript read as turns. `.su-msg.me` takes the accent
(the learner authored it); `.su-msg.them` is the sunk ground with a hairline. Code
keeps a dark ground and scrolls itself rather than widening the page. Live workbench:
`public/demo/transcript-proof.html`.

**Liveness** `--su-live` #D4A745 — the ONE warm colour, meaning exactly *the model
is working right now*. Only the streaming caret and the thinking dots. Not the
accent (nothing pressable), not a state (says nothing about how the learner is
doing), not `--su-progress` (progress measures distance; a caret just says alive).
If it turns up on a button or a heading again, that is the drift this stops.

**On dark** `--su-accent-on-dark` #4A4A7A — the accent's counterpart for anything
drawn ON `--su-accent-deep` (band hovers, the menu dropdown), where `--su-accent`
*is* the background and would render invisible. **Not a second accent** — nothing
on light ground ever takes it.

**Progress** `--su-progress` #4A5568 — a filled bar is neither an action nor a
state, so it takes its own neutral token. Never the accent (not pressable), never
`--su-shaky-fill` (shaky means *wobbling*; normal progress is not a warning).

**⚠ In `theme.css`, use the fallback form** — `var(--su-progress, #4A5568)`.
`theme.css` is linked by 29 pages and only 5 link `summit-ui.css`, so a bare
`var()` there resolves to nothing on 24 of them.

**Retired** `#e85d4a` coral — kept on the logo and favicon ONLY (Taylor,
2026-09-01). It was the primary button *and* the progress bar at once. Also
retired in its `#d04a37` hover and `rgba(232,93,74,…)` forms. Gold `#d4a745` is
likewise retired from buttons, links, taglines and bullets — it survives ONLY as
`--su-live`.

**Spacing** `--su-1` 4 · `--su-2` 8 · `--su-3` 12 · `--su-4` 16 · `--su-5` 24 ·
`--su-6` 32 · `--su-7` 48 · `--su-8` 64

**Shape** `--su-radius` 2px (panels) · `--su-r-control` 6px (controls) ·
`--su-tap` 44px (touch floor — half a pilot cohort opens Summit on a phone)

## Classes — reach for these before writing new CSS

| Class | Use |
| --- | --- |
| `.su` | wrapper; sets ground, ink, sans, 16px/1.5 |
| `.su-band` | top strip: identity + context, nothing actionable. `<b>` carries the mountain mark |
| `.su-pagehead` | title + 2px navy rule — the signature |
| `.su-label` | uppercase section label |
| `.su-cols` / `.su-cell` | two-column grid; second cell is inset + hairline-separated |
| `.su-panel` | hairline-bordered block |
| `.su-end` | closing rule + room, so a page doesn't read as cut off |
| `.su-field` / `.su-input` / `.su-help` / `.su-error` | forms. Help text goes ABOVE the input |
| `.su-btn` / `.su-btn-secondary` / `.su-link` | actions |
| `.su-rows` / `.su-row` | the workhorse list (name · sub · date · end) |
| `.su-score` / `.su-badge` | state, bordered — takes the TEXT step |
| `.su-meter` | bar — takes the FILL step |
| `.su-transcript` / `.su-msg.me` / `.su-msg.them` | the conversation surface; `.su-caret` for streaming |
| `.su-empty` | this list happens to be empty |
| `.su-firstrun` | brand-new account; the ONE decorative mountain, earned by appearing once |
| `.su-sr` | screen-reader-only |

## Checks before calling a Summit surface done

- Links `summit-ui.css`; no page-local rule redefines an `su-` class.
- Every gap is on the 4px scale.
- Accent appears only on pressables; state color nowhere near it.
- Every state has its word AND its enclosure, not just color.
- Interactive targets clear 44px; inputs are 16px (stops iOS zoom).
- Focus ring intact.
- **Layout claims need a browser.** Per CLAUDE.md, any edit touching overflow,
  height, position, flex/grid sizing, or viewport units is not done until driven
  at a short viewport (1280x480 and 390x620) with a real wheel event.

## Known gaps — don't paper over these

- **No dark mode.** `summit-ui.css` defines light values only; there is no
  `prefers-color-scheme` block. Do not invent one ad-hoc in a page — if dark mode
  is wanted, it is a system-level ruling for Taylor.
- `prefers-contrast: more` is handled; that is the only preference block.
