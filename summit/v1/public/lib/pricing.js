// ============================================================
// Summit pricing — the ONE place the displayed price is written
// ============================================================
// WHY THIS FILE EXISTS. The subscription price was spelled out as a literal
// string in seven places across paywall.html and dashboard.html. Nothing kept
// them in sync, so a price change had to be found seven times and any miss
// showed a student one number on the button and a different one at checkout.
// Stripe is live, so that disagreement is a chargeback, not a typo.
//
// ⚠ HONEST LIMIT — READ THIS BEFORE TRUSTING IT.
// This collapses the DISPLAY to one source. It does NOT derive the display
// from Stripe. What a student is actually charged comes from the Stripe price
// object named by STRIPE_PRICE_SUBSCRIPTION (server.js, /api/stripe/
// create-checkout), and nothing in the browser can read it today — no endpoint
// exposes it, and the paywall hero must render for a signed-out visitor, so an
// authenticated endpoint would not serve this anyway.
// So: editing the Stripe price WITHOUT editing this file still shows the wrong
// number. It is one place to miss instead of seven, which is a smaller bug of
// the same kind. Closing it properly needs a public endpoint returning the
// live price's unit_amount — that is a server.js change and a hand-off.
//
// AUDIT: any new surface that shows the price must read it from here. The
// regression test tests/browser/pricing-single-source.spec.js fails the build
// if a literal price string reappears in a billing page.

(function () {
  // The canonical figures. `amount` and `period` exist so a sentence can put
  // them together its own way ("$7.99 a month", "billed monthly") without a
  // second literal appearing somewhere.
  var PRICE = Object.freeze({
    amount: '$7.99',
    period: 'month',
    perPeriod: '$7.99/month',
  });

  // THE SALES SWITCH. false = the subscription is not offered anywhere; the only
  // way into full Summit is an access code we hand out (Taylor, 2026-09-30).
  // Every subscribe surface reads this one value — paywall.html's Subscribe
  // card, the probe report CTA, the dashboard strip — so reopening sales is
  // flipping this to true. Existing subscribers are untouched either way: their
  // Manage-subscription link does not read it.
  //
  // AUDIT: this is DISPLAY only. POST /api/stripe/create-checkout still works
  // for anyone who calls it directly — closing sales hides the door, it does
  // not lock it. Fail-closed by markup: a page whose copy depends on this keeps
  // the "on" variant `hidden` until apply() runs, so a missing pricing.js shows
  // the access-code copy, never a price.
  var SELLING = false;

  // Fills every [data-su-price] element in `root`. The attribute's value names
  // a PRICE key and defaults to perPeriod, so the common case is bare
  // <strong data-su-price></strong>.
  //
  // Also resolves [data-su-selling]: "on" elements show only while SELLING,
  // "off" elements only while not. "on" elements must ship with the `hidden`
  // attribute so they stay hidden if this file never loads.
  //
  // AUDIT: call this from the page's own end-of-body script, BEFORE first
  // paint. A DOMContentLoaded handler would paint an empty box first, and on
  // the paywall the empty box is where the price goes — the single worst frame
  // this page can show.
  function apply(root) {
    var scope = root || document;
    var gated = scope.querySelectorAll('[data-su-selling]');
    for (var g = 0; g < gated.length; g++) {
      var wantsSelling = gated[g].getAttribute('data-su-selling') === 'on';
      gated[g].hidden = wantsSelling !== SELLING;
    }
    var nodes = scope.querySelectorAll('[data-su-price]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-su-price') || 'perPeriod';
      var value = PRICE[key];
      // An unknown key leaves the element ALONE rather than blanking it, so a
      // typo degrades to whatever fallback text the markup carries.
      if (value) nodes[i].textContent = value;
    }
  }

  // For strings built in JS (button labels, the dashboard strip's sentences).
  function label(key) {
    return PRICE[key || 'perPeriod'];
  }

  window.SummitPricing = Object.freeze({ PRICE: PRICE, apply: apply, label: label, selling: SELLING });

  // Auto-apply once the document is parsed, so a page whose price sits inside a
  // container that is hidden at load (probe.html's post-report CTA, the
  // dashboard strip) gets it without wiring a call. It is idempotent, so a page
  // that ALSO calls apply() early — which the paywall must, to avoid painting an
  // empty box where its headline price goes — is not harmed by running twice.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { apply(); });
  } else {
    apply();
  }
})();
