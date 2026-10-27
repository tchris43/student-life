# Third-party code Summit runs on the server

Notable third-party code that runs inside Summit's server and is worth an explicit
license record (beyond the ordinary `package.json` dependency list). Browser-served
files have their own inventory in `public/lib/THIRD-PARTY.md`.

**No GPL/AGPL** anywhere in this list. Add a row in the same commit as the dependency.

| Package | Upstream | License | Used by |
|---|---|---|---|
| `skulpt` 1.2.0 (npm, pinned exact) | [skulpt/skulpt](https://github.com/skulpt/skulpt) | MIT (portions PSF, see below) | `lib/python-sandbox-worker.js` — runs generated Python (CM-11b, ruling #164) |
| `jsbi` 3.x (dependency of skulpt) | [GoogleChromeLabs/jsbi](https://github.com/GoogleChromeLabs/jsbi) | Apache-2.0 | pulled in by skulpt for big integers |

Skulpt is installed from npm, not vendored: its `LICENSE` ships with it in
`node_modules/skulpt/LICENSE`, and Summit does not redistribute it to browsers. The
prototype (`prototype/interview/`) loads the same version from jsDelivr.

### skulpt

```
Copyright (c) 2009-2016 Scott Graham and contributors to the Skulpt Project

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

Portions of the code were written with the benefit of viewing code that's in
the official "CPython" and "pypy" distribution and/or translated from code that's in the
official "CPython" and "pypy" distribution. As such, they are:

    Copyright (c) 2001 -- 2016 Python Software
    Foundation; All Rights Reserved"
```
