const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { GifReader } = require('../../app/renderer/vendor/omggif/omggif');
const { Input, BufferSource, ALL_FORMATS } = require('mediabunny');
const { withApp, templates, snapshot, restore, select, action, setValue } =
  require('../support/editor-coverage');

test('both animation previews and native GIF/MP4 exports work offline without Store queries',
  { timeout: 120000 }, async (t) => {
    const edition = process.env.SOAPY_DEV_EDITION;
    const entitlement = process.env.SOAPY_DEV_ENTITLEMENT;
    process.env.SOAPY_DEV_EDITION = 'linux-community';
    // Legacy entitlement flags must not affect the standalone Linux edition.
    process.env.SOAPY_DEV_ENTITLEMENT = 'permanent';
    try {
      await withApp(t, async ({ app, page, profile }) => {
        assert.equal((await page.evaluate(() => window.electronApi.getStartupState()))
          .capabilities.storePurchasesEnabled, false);
        await app.evaluate(({ ipcMain, BrowserWindow }) => {
          global.animationOffline = { storeQueries: [], requests: [] };
          for (const channel of ['soapy:getMonetizationStatus', 'soapy:refreshMonetizationStatus']) {
            ipcMain.removeHandler(channel);
            ipcMain.handle(channel, () => {
              global.animationOffline.storeQueries.push(channel);
              throw new Error('Store is offline');
            });
          }
          const session = BrowserWindow.getAllWindows()[0].webContents.session;
          session.webRequest.onBeforeSendHeaders(
            { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
            (details, callback) => {
              global.animationOffline.requests.push(details.url);
              callback({ cancel: true });
            });
        });
        await page.context().setOffline(true);
        const { speech } = await templates(page, ['speech']);
        const data = await snapshot(page);
        data.bg = { ...data.bg, w: 320, h: 240, images: [], color: '#ffffff', opacity: 1 };
        data.bubbles = [{ ...speech, id: 'offline', x: 20, y: 20, w: 280, h: 180,
          text: 'Offline', font: 'Kalam', fontSize: 28,
          textAnimation: { effect: 'typewriter', charactersPerSecond: 20 } }];
        await restore(page, data);
        await select(page, 'offline');
        await action(page, '#textAnimationPreview');
        await page.waitForFunction(() => document.querySelector('#textAnimationCanvas').width === 320);
        await action(page, '#textAnimationClose');

        async function save(name, trigger) {
          const destination = path.join(profile, name);
          await app.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
          }, destination);
          await trigger();
          const deadline = Date.now() + 20000;
          let bytes;
          while (Date.now() < deadline) {
            try { bytes = await fs.readFile(destination); break; }
            catch (error) { if (error.code !== 'ENOENT') throw error; }
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          assert.ok(bytes?.length, `${name} must be saved offline`);
          await page.locator('#exportProgressOverlay').waitFor({ state: 'hidden' });
          if (name.endsWith('.gif')) {
            assert.ok(new GifReader(bytes).numFrames() > 1);
          } else {
            const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
            try { assert.ok(await input.computeDuration() > 0); }
            finally { input.dispose(); }
          }
        }
        await save('bubble.gif', () => action(page, '#mi-exp-gif'));
        await save('bubble.mp4', async () => {
          await action(page, '#mi-exp-mp4');
          await page.locator('#mp4ExportSettingsOverlay').waitFor({ state: 'visible' });
          await action(page, '[data-mp4-settings-export]');
        });
        await page.evaluate(data => window.SoapyPanels.debug.pages.restore(JSON.parse(JSON.stringify({
          version: 2, activePageId: 'one', savedStyles: [], pages: [
            { ...data, id: 'one', name: 'First' },
            { ...data, id: 'two', name: 'Second', bg: { ...data.bg, color: '#ccccff' },
              bubbles: data.bubbles.map(bubble => ({ ...bubble, id: bubble.id + '-two' })) },
          ],
        }))), data);
        await action(page, '#pageAnimate');
        await setValue(page, '#sequenceHold', 0.5);
        await action(page, '#sequencePlay');
        await page.waitForFunction(() => !document.querySelector('#sequenceSeek').disabled);
        await setValue(page, '#sequenceSeek', 500);
        await page.waitForFunction(() => document.querySelector('#sequenceCanvas').dataset.timeMs === '500');
        await save('pages.gif', () => action(page, '#sequenceExport'));
        await action(page, '#pageAnimate');
        await setValue(page, '#sequenceFormat', 'mp4');
        await save('pages.mp4', () => action(page, '#sequenceExport'));
        assert.deepEqual(await app.evaluate(() => global.animationOffline),
          { storeQueries: [], requests: [] });
      });
    } finally {
      if (edition === undefined) delete process.env.SOAPY_DEV_EDITION;
      else process.env.SOAPY_DEV_EDITION = edition;
      if (entitlement === undefined) delete process.env.SOAPY_DEV_ENTITLEMENT;
      else process.env.SOAPY_DEV_ENTITLEMENT = entitlement;
    }
  });
