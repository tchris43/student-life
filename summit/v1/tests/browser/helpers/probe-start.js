// Shared helper for the probe START SCREEN (2026-08-27).
//
// WHY IT EXISTS. Begin used to be a single unconditional button. It is now gated on
// the learner answering the NAME CHOICE — "put my name on it" (with a name typed) or
// "stay anonymous" — because a field that silently defaults to anonymous is not
// consent, and neither is one everybody drifts into naming themselves in. Every spec
// that starts a scan therefore has to make that choice first, exactly as a learner
// would.
//
// DELIBERATELY NOT A `page.evaluate` THAT UN-DISABLES THE BUTTON. The gate is the
// feature. A helper that reached past it would let a future regression that breaks
// the choice sail through every spec in the suite, which is the whole failure mode
// browser tests exist to catch. These helpers click what a human clicks.

/**
 * Choose "stay anonymous" and press Begin. The default for specs that are testing
 * something else entirely and just need the scan open.
 */
async function beginAnonymous(page) {
  await page.locator('#ncAnon').check();
  await page.locator('#beginBtn').click();
}

/**
 * Choose "put my name on it", type a name, and press Begin. Use in any spec that
 * asserts on what reaches the professor.
 */
async function beginNamed(page, name = 'Alex Whitmore') {
  await page.locator('#ncNamed').check();
  await page.locator('#testerNameInput').fill(name);
  await page.locator('#beginBtn').click();
}

module.exports = { beginAnonymous, beginNamed };
