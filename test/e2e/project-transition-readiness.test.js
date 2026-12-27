const test = require('node:test');
const assert = require('node:assert/strict');
const { withApp, templates, saveProjectFile, openProjectFile, snapshot, semanticSnapshot } = require('../support/editor-coverage');

test('New remains busy until recovery replacement finishes, then the saved project can reopen', { timeout: 60000 }, async t => {
  await withApp(t, async session => {
    const { app, page } = session;
    await templates(page, ['speech']);
    const before = await snapshot(page);
    const saved = await saveProjectFile(session, { saveAs: true });
    await app.evaluate(() => {
      global.recoveryTest.startGate = new Promise(resolve => { global.recoveryTest.releaseStart = resolve; });
    });
    try {
      await page.click('#menu-file');
      await page.click('#mi-new');
      await page.waitForFunction(() => window.SoapyPanels.debug.undo.captureState().bubbles.length === 0);
      // Recovery is deliberately held after the visible canvas has reset.
      assert.equal(await page.evaluate(() => window.SoapyPanels.debug.projectIO.isBusy()), true);
    } finally {
      await app.evaluate(() => {
        global.recoveryTest.releaseStart();
        delete global.recoveryTest.startGate;
      });
    }
    await page.waitForFunction(() => !window.SoapyPanels.debug.projectIO.isBusy());
    await openProjectFile(session, saved.filename, { newProject: false });
    assert.deepEqual(semanticSnapshot((await snapshot(page)).bubbles), semanticSnapshot(before.bubbles));
  });
});
