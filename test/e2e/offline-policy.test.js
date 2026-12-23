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
  'fresh Linux startup is local, has no purchase API, and never opens a donation page',
  { timeout: 60000 },
  async () => {
    const temporary = await fs.mkdtemp(
      path.join(os.tmpdir(), 'soapy-linux-offline-'),
    );
    const netLog = path.join(temporary, 'network.json');
    let session;
    try {
      session = await launchTestApp({ args: [`--log-net-log=${netLog}`] });
      await dismissStartupOverlays(session.page);
      const state = await session.page.evaluate(() =>
        window.electronApi.getStartupState(),
      );
      assert.equal(state.edition, 'linux-community');
      assert.equal(state.capabilities.storePurchasesEnabled, false);
      assert.equal(state.capabilities.premiumMp4Export, true);
      assert.deepEqual(
        await session.page.evaluate(() =>
          Object.keys(window.electronApi).filter((key) =>
            /monetization|purchase|openExternal/i.test(key),
          ),
        ),
        [],
      );
      assert.equal(
        await session.page
          .locator(
            '[data-support-url], [data-mp4-get-plus], #mi-help-monetization',
          )
          .count(),
        0,
      );
      assert.equal(
        await session.app.evaluate(({ session }) =>
          session.defaultSession.isSpellCheckerEnabled(),
        ),
        false,
      );
      assert.deepEqual(
        await session.app.evaluate(({ session }) =>
          session.defaultSession.getSpellCheckerLanguages(),
        ),
        [],
      );
      assert.deepEqual(session.errors, []);
      assert.deepEqual(await session.app.evaluate(() => global.donationTest.calls), []);
      await closeTestApp(session);
      session = null;
      assert.deepEqual(await externalRequestsInNetLog(netLog), []);
    } finally {
      if (session) await closeTestApp(session);
      await fs.rm(temporary, { recursive: true, force: true });
    }
  },
);

test(
  'production request policy blocks main-process Chromium fetches in every session',
  { timeout: 60000 },
  async () => {
    const session = await launchTestApp();
    try {
      const result = await session.app.evaluate(async ({ session }) => {
        const results = [];
        for (const current of [
          session.defaultSession,
          session.fromPartition('offline-test-session'),
        ]) {
          for (const url of [
            'https://offline-check.invalid/probe',
            'http://127.0.0.1:9/probe',
          ]) {
            try {
              await current.fetch(url);
              results.push('unexpected success');
            } catch (error) {
              results.push(String(error));
            }
          }
        }
        return results;
      });
      for (const message of result)
        assert.match(message, /ERR_BLOCKED_BY_CLIENT/);
    } finally {
      await closeTestApp(session);
    }
  },
);
