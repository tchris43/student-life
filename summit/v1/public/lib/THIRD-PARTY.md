# Third-party code shipped to the browser

Everything in `public/lib/` that Summit serves to a visitor, with its upstream and
its license. This file exists to discharge the attribution obligations that
permissive licenses carry — MIT and BSD both require the copyright notice to
travel with copies of the software, and a minified build often strips it.

**Keep this current.** Adding a vendored file to `public/lib/` without a row here
is the failure mode: the file works, nothing errors, and the obligation is quietly
unmet. See CLAUDE.md § "UI design, borrowed styles, and licensing".

Last audited: 2026-08-20.

---

## Vendored third-party

| File | Upstream | License | Notice in file? |
|---|---|---|---|
| `marked.min.js` | [markedjs/marked](https://github.com/markedjs/marked) v14.1.4 | MIT | ✅ header intact |
| `driver.js.iife.js` | [kamranahmedse/driver.js](https://github.com/kamranahmedse/driver.js) | MIT | ✅ header restored 2026-08-20 |
| `driver.css` | [kamranahmedse/driver.js](https://github.com/kamranahmedse/driver.js) | MIT | ✅ header restored 2026-08-20 |

### marked

```
marked v14.1.4 - a markdown parser
Copyright (c) 2011-2024, Christopher Jeffrey. (MIT Licensed)
https://github.com/markedjs/marked
```

### driver.js

Used by `public/index.html` for the product tour. The minified IIFE build we
vendored had its copyright header stripped by the minifier; it was restored by
hand on 2026-08-20.

```
Copyright (c) 2020 Kamran Ahmed

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Loaded from a CDN, not redistributed by us

| Script | Upstream | License |
|---|---|---|
| `@supabase/supabase-js@2.105.1` | [supabase/supabase-js](https://github.com/supabase/supabase-js) | MIT |

The visitor's browser fetches this from jsDelivr; Summit never serves a copy, so
the redistribution clause does not attach. Listed anyway so the inventory is
complete.

> ⚠ Unrelated to licensing, but recorded here because this is where someone looks:
> this tag is **pinned to an exact version**, deliberately. An unpinned `@2` was the
> aggravator in the 2026-07-22 Safari login-loop, where write/read version drift left
> a stored auth token unhealable. Do not float it.

---

## Original to Summit — no third-party obligation

`qr.js` · `code-composer.js` · `mountain.js` · `summit-avatar.svg` ·
`probe-report-rows.js` · `probe-join.js` · `probe-progress.js` · `theme.css`

---

## Typefaces

**Summit loads no webfonts.** Every `font-family` in the product is a *system font
stack* — a list of faces the visitor's own device already has, with fallbacks. Naming
a font in CSS is not distributing it, so no font license attaches today.

This changes the moment a font file is self-hosted. If that happens, add it to the
vendored table above with its license, ship the license file next to it, and only
ever use a face under the **SIL Open Font License** or in the public domain.

---

## Design systems and visual inspiration

No third-party CSS, component library, or design-system code is copied into Summit —
all of its stylesheets are original. Where a published design system informs a
decision (spacing scales, form patterns, contrast rules), that is a pattern language,
which carries no attribution requirement. The systems referenced in design discussion:

| System | Status |
|---|---|
| [US Web Design System](https://designsystem.digital.gov/) + Public Sans | Public domain (US federal work) |
| [Radix Colors](https://www.radix-ui.com/colors) | MIT |
| [GitHub Primer](https://primer.style/) | MIT |

**The one live constraint** comes from USWDS and is about affiliation, not copying:
do not imply government or institutional endorsement. No US flag banner, no "official
website of the United States government" strip, no federal seals, no `.gov` styling
cues — and by the same principle, no real university's name, logo, or domain in
mockups, demos, or screenshots.
