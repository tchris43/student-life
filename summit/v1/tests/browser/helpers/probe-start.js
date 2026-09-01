// Shared helper for the probe START SCREEN.
//
// REWRITTEN 2026-09-01 for AUTO-REPORT. Begin used to be gated on a CHOICE between
// "put my name on it" and "stay anonymous". The anonymous route is gone: a completed
// probe reports the learner's name and gaps to their professor automatically, so the
// name is simply REQUIRED and Begin opens once one is typed.
//
// `beginAnonymous` IS DELETED rather than aliased to `beginNamed`. An alias would let
// a spec keep asserting an anonymous start while silently exercising a named one,
// which is exactly the kind of test that passes after the behaviour it named is gone.
// Every caller had to be looked at, and was.
//
// DELIBERATELY NOT A `page.evaluate` THAT UN-DISABLES THE BUTTON. The gate is the
// feature: a blank-accepting name field would be the removed anonymous route wearing
// a different label. A helper that reached past it would let that regression sail
// through every spec in the suite. These helpers click what a human clicks.

/**
 * Type a name and press Begin. The name is required, so this is the only way in.
 */
async function beginNamed(page, name = 'Alex Whitmore') {
  await page.locator('#testerNameInput').fill(name);
  await page.locator('#beginBtn').click();
}

module.exports = { beginNamed };
