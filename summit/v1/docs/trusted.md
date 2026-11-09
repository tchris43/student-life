# Trusted tests

A test lives in `tests/trusted/` only if Taylor named it (given / when / then), it was
seen failing for the right reason before the fix, and it runs in the pre-push gate
(its own TRUSTED tier, every push) on mock AI with no paid calls. One line per test.

| Test | Date | How it was seen to fail | Made green by |
|---|---|---|---|
| `scoring-keeps-failing.spec.js` — given scoring keeps failing, when the student finishes the scan, then they see the two-stage message instead of waiting forever | 2026-11-09 | On today's code: at ~90s it showed "Don't refresh, it's still going…", not the leave-page line. With the line fixed: both recoveries fired, then the leave-page line polled 33 more times and "We couldn't finish scoring" never came. | 07eb52d |
