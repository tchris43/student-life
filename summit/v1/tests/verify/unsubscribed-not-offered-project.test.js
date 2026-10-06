// @covers M8
//
// BUG (pilot suite, 2026-10-06): "unsubscribed student is offered paid help" is
// red. A student without access finishes a standalone probe and the offer under
// their gaps reads "Want to close these gaps? … Continue with Summit →". Nothing
// on it says what they would get.
//
// THE CONTRACT (ruling #76, Taylor 2026-10-02): "sales will be open soon so it
// should show they can create project based on their gaps"; subscribed = access
// code now, payment later. So the unsubscribed offer IS "create a project from
// your gaps" — and, because they have no access yet, it still goes through the
// paywall page (which carries the access-code path). The subscribed path
// (seedCta, M8's original fix) is untouched.
//
//   C1  the unsubscribed card's button offers a project built from the gaps
//   C2  that button still goes to /onboarding/paywall.html (access is still gated)
//   C3  the report's bottom "next" button says the same thing on that branch
//
// RED BEFORE GREEN: today the button and the end-of-notes label both read
// "Continue with Summit →", so C1 and C3 fail on their assertions.
//
// HOW THIS READS THE REAL CODE: the #emailCta block and showReportCta are lifted
// out of the shipped public/probe.html as text. NOT COVERED: that the block is
// actually revealed for a non-paying viewer — that is chooseReportCta, pinned by
// subscribed-still-sold.test.js, and the pilot flow drives it in a browser.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PROBE_HTML = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8').replace(/\r\n/g, '\n');

function between(src, startMark, endMark) {
  const a = src.indexOf(startMark);
  if (a === -1) throw new Error(`could not find ${startMark} in probe.html`);
  const b = src.indexOf(endMark, a);
  if (b === -1) throw new Error(`could not find the end of ${startMark}`);
  return src.slice(a, b);
}

const CARD = between(PROBE_HTML, '<div id="emailCta"', '<!-- Always-present escape');
const BUTTON = (CARD.match(/<a[^>]*id="subscribeCtaBtn"[^>]*>([^<]*)<\/a>/) || [])[1] || '';
const SHOW_CTA = between(PROBE_HTML, '\n    async function showReportCta(', '\n    function renderIncomplete(');
const SUBSCRIBE_BRANCH = SHOW_CTA.slice(SHOW_CTA.lastIndexOf('} else {'));

test('C1: the unsubscribed offer is a project built from their gaps', () => {
  assert.match(BUTTON, /project/i, `the offer button must offer a project (it reads "${BUTTON.trim()}")`);
  assert.match(BUTTON, /gap/i, `the offer button must say the project is built from their gaps (it reads "${BUTTON.trim()}")`);
});

test('C2: the offer still goes through the paywall page, where the access code is', () => {
  assert.match(CARD, /id="subscribeCtaBtn"[^>]*href="\/onboarding\/paywall\.html"|href="\/onboarding\/paywall\.html"[^>]*id="subscribeCtaBtn"/);
});

test('C3: the end-of-report "next" button says the same thing on the unsubscribed branch', () => {
  const label = (SUBSCRIBE_BRANCH.match(/label:\s*'([^']*)'/) || [])[1] || '';
  assert.match(label, /project.*gap/i, `the end-of-report button must offer a project from the gaps (it reads "${label}")`);
  assert.match(SUBSCRIBE_BRANCH, /\/onboarding\/paywall\.html/, 'and still go to the paywall page');
});
