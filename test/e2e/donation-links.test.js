const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');
const { externalRequestsInNetLog } = require('../../tools/testing/network-log');

test(
  'donations require a real click, use fixed URLs, and never attach project data',
  { timeout: 60000 },
  async () => {
    const temporary = await fs.mkdtemp(
      path.join(os.tmpdir(), 'soapy-donations-'),
    );
    const netLog = path.join(temporary, 'network.json');
    let s;
    try {
      const executablePath = process.env.SOAPY_DONATION_TEST_EXECUTABLE;
      s = await launchTestApp({
        ...(executablePath
          ? { executablePath: path.resolve(executablePath) }
          : {}),
        args: [`--log-net-log=${netLog}`],
      });
      if (executablePath) {
      assert.deepEqual(await s.app.evaluate(({ app, BrowserWindow }) => ({
        packaged: app.isPackaged,
        sandbox: BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences().sandbox,
        noSandbox: app.commandLine.hasSwitch('no-sandbox'),
      })), { packaged: true, sandbox: true, noSandbox: false });
        // Source tests instrument the shell before startup; packaged tests replace
        // only the OS handoff after startup. Neither opens an actual website.
        await s.app.evaluate(({ shell }) => {
          global.donationTest = { calls: [], fail: false };
          shell.openExternal = async (...args) => {
            global.donationTest.calls.push(args);
            if (global.donationTest.fail)
              throw new Error('Injected browser failure');
          };
        });
      }
      await dismissStartupOverlays(s.page);
      assert.deepEqual(
        await s.app.evaluate(() => global.donationTest.calls),
        [],
      );
      await s.page.click('#menu-help');
      await s.page.click('#mi-help-about');
      assert.equal(await s.page.locator('[data-donation-id]').count(), 2);
      // Locale refresh rebuilds the dialog. It must remain completely local.
      for (const locale of [
        'en',
        'es',
        'de',
        'fr',
        'id',
        'ja',
        'pt-br',
        'ru',
        'uk',
        'zh-hans',
      ]) {
        await s.page.evaluate(
          (locale) => window.SoapyPanels.i18n.setLocale(locale),
          locale,
        );
        assert.equal(
          await s.page.locator('[data-donation-id="kofi"]').textContent(),
          await s.page.evaluate(() =>
            window.SoapyPanels.i18n.t('help.supportKofi'),
          ),
        );
      }
      await s.page.evaluate(() => {
        window.SoapyPanels.i18n.setLocale('en');
        document.querySelector('[data-donation-id="patreon"]').click();
      });
      assert.deepEqual(
        await s.app.evaluate(() => global.donationTest.calls),
        [],
      );
      const before = await s.page.evaluate(() =>
        window.SoapyPanels.debug.video.takeProjectSnapshot(),
      );
      await s.page.locator('[data-donation-id="patreon"]').click();
      await s.page.locator('[data-donation-id="kofi"]').focus();
      await s.page.keyboard.press('Enter');
      await s.page.waitForFunction(
        () => !document.querySelector('[data-donation-id="kofi"]').disabled,
      );
      assert.deepEqual(await s.app.evaluate(() => global.donationTest.calls), [
        ['https://www.patreon.com/cw/SoapyPanels'],
        ['https://ko-fi.com/soapypanels'],
      ]);
      assert.deepEqual(
        await s.page.evaluate(() =>
          window.SoapyPanels.debug.video.takeProjectSnapshot(),
        ),
        before,
      );
      for (const id of [
        'https://example.com',
        'constructor',
        'kofi?project=secret',
      ]) {
        assert.equal(
          (
            await s.page.evaluate(
              (id) => window.electronApi.openDonationPage(id),
              id,
            )
          ).ok,
          false,
        );
      }
      assert.equal(
        await s.app.evaluate(() => global.donationTest.calls.length),
        2,
      );
      // No general browser-opening API or Store API is exposed.
      assert.deepEqual(
        await s.page.evaluate(() =>
          Object.keys(window.electronApi).filter((key) =>
            /openExternal|monetization|purchase/i.test(key),
          ),
        ),
        [],
      );
      await s.app.evaluate(() => {
        global.donationTest.fail = true;
      });
      const alert = s.page.waitForEvent('dialog');
      const click = s.page.locator('[data-donation-id="kofi"]').click();
      const dialog = await alert;
      assert.equal(dialog.message(), 'Unable to open the donation page.');
      await dialog.dismiss();
      await click;
      await s.page.waitForFunction(
        () => !document.querySelector('[data-donation-id="kofi"]').disabled,
      );
      assert.deepEqual(s.errors, []);
      await closeTestApp(s);
      s = null;
      assert.deepEqual(await externalRequestsInNetLog(netLog), []);
    } finally {
      if (s) await closeTestApp(s);
      await fs.rm(temporary, { recursive: true, force: true });
    }
  },
);
