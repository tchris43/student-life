// Serve public/lib/pricing.js with the sales switch flipped ON.
//
// Sales are closed in production (pricing.js SELLING = false, 2026-09-30), so
// the Subscribe card is hidden by default. The checkout-flow specs still guard
// real code — the click handler, the Authorization header, the error resets —
// that comes back the moment sales reopen, so they run against an opened copy
// rather than being deleted.
//
// AUDIT: this rewrites the exact text `var SELLING = false;`. If that line is
// renamed, the replace is a no-op and every opened-sales spec goes red on a
// hidden #stripe-card — loud, which is the intended failure.
async function openSales(page) {
  await page.route('**/lib/pricing.js', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('var SELLING = false;', 'var SELLING = true;');
    await route.fulfill({ response, body });
  });
}

module.exports = { openSales };
