// Contract test: the subscription price is written in ONE place.
//
// WHY THIS EXISTS. Before 2026-09-15 the string "$7.99/month" was spelled out
// seven times across paywall.html and dashboard.html, plus once more on the
// probe report's CTA. Nothing kept them in sync. What a student is actually
// charged comes from the Stripe price object (STRIPE_PRICE_SUBSCRIPTION), so a
// half-done price edit shows one number on the button and bills another at
// checkout — a chargeback, and Stripe is live.
//
// WHAT IT PINS: no billing-facing page contains a literal price. They all read
// it from public/lib/pricing.js, which is the one file allowed to hold the
// figures.
//
// WHAT IT DOES NOT PIN — say this plainly rather than trusting the green:
//   1. It does not check the displayed price MATCHES Stripe. Nothing in the
//      browser can read the live price today (no endpoint exposes it), so
//      changing the Stripe price without changing pricing.js still lies to the
//      student. This test reduces seven places to miss down to one.
//   2. It matches a currency-shaped literal. A price written as "eight dollars"
//      or built from a variable elsewhere slips past.
//   3. It forbids a STATIC FALLBACK, deliberately. Markup could carry the
//      current price as placeholder text and degrade to a stale-but-plausible
//      number when JS fails; this test makes that a build failure, so a price
//      surface renders EMPTY rather than stale. That is the trade: an empty box
//      is visibly broken and a wrong number is invisibly wrong, and only one of
//      them can become a chargeback.
//   4. Rendering is a separate question — a page could import pricing.js and
//      never call it, showing an EMPTY price. That half is pinned in the
//      browser tier (tests/browser/pricing-single-source.spec.js), which asserts
//      the price is actually visible on the paywall.
//
// COUNTER-EXAMPLE (proven by running it): pasting "$7.99/month" back into
// paywall.html's Subscribe button turns the first case red.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', '..', 'public');

// Every page that names the price to a student. A new billing surface belongs
// on this list; that is the point of the list being explicit rather than a glob.
// success.html is deliberately NOT here: the post-purchase screen never names a
// price, so requiring it to load the module would be cargo cult.
const BILLING_PAGES = [
  'onboarding/paywall.html',
  'onboarding/dashboard.html',
  'probe.html',
];

const PRICING_MODULE = 'lib/pricing.js';

// A dollar figure: $ then digits, optionally cents. Deliberately broad — it
// catches "$7.99", "$7.99/month" and "$8" alike, because any of them appearing
// in a billing page is the drift this test is for.
const CURRENCY_LITERAL = /\$\d[\d,]*(\.\d{2})?/g;

function read(rel) {
  return fs.readFileSync(path.join(PUBLIC_DIR, rel), 'utf8');
}

// Strips HTML comments and JS line comments so a comment that MENTIONS a price
// (there are several, explaining this very history) is not a failure. Only text
// a student could read counts.
function stripComments(source) {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

for (const page of BILLING_PAGES) {
  test(`${page} contains no hardcoded price literal`, () => {
    const found = stripComments(read(page)).match(CURRENCY_LITERAL) || [];
    assert.deepEqual(
      found,
      [],
      `${page} spells out ${found.join(', ')}. Read the price from `
        + `public/lib/pricing.js instead — via a [data-su-price] element in markup, `
        + `or window.SummitPricing.label() in a string built by script.`,
    );
  });

  test(`${page} loads the pricing module`, () => {
    // A page that names the price but never loads the module renders an empty
    // box, which is a worse failure than the wrong number and would otherwise
    // pass the test above.
    assert.match(
      read(page),
      /<script[^>]+src="\/lib\/pricing\.js"/,
      `${page} must load /lib/pricing.js.`,
    );
  });
}

test('pricing.js holds the figures and they agree with each other', () => {
  const source = read(PRICING_MODULE);
  const amount = /amount:\s*'(\$[\d.]+)'/.exec(source);
  const period = /period:\s*'(\w+)'/.exec(source);
  const perPeriod = /perPeriod:\s*'(\$[\d.]+\/\w+)'/.exec(source);

  assert.ok(amount && period && perPeriod, 'pricing.js must define amount, period and perPeriod.');

  // perPeriod is a convenience built from the other two. If someone edits the
  // amount and forgets the combined form, the paywall headline and the
  // dashboard sentence disagree with each other — the ORIGINAL bug, just
  // relocated into the file that was supposed to end it.
  assert.equal(
    perPeriod[1],
    `${amount[1]}/${period[1]}`,
    'perPeriod must be amount + "/" + period.',
  );
});
