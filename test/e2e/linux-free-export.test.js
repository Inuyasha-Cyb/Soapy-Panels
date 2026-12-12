const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Input, BufferSource, ALL_FORMATS } = require('mediabunny');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');
const executablePath =
  process.env.SOAPY_FREE_EXPORT_APP &&
  path.resolve(process.env.SOAPY_FREE_EXPORT_APP);
async function launch(profile) {
  const session = await launchTestApp({
    ...(executablePath ? { executablePath } : {}),
    ...(profile ? { profile } : {}),
  });
  try {
    session.page.setDefaultTimeout(15000);
    await dismissStartupOverlays(session.page);
    await session.page.evaluate(() =>
      window.SoapyPanels.debug.recovery.ready(),
    );
    if (executablePath)
      assert.deepEqual(
        await session.app.evaluate(({ app, BrowserWindow }) => ({
          packaged: app.isPackaged,
          noSandbox: app.commandLine.hasSwitch('no-sandbox'),
          sandbox:
            BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
              .sandbox,
        })),
        { packaged: true, noSandbox: false, sandbox: true },
      );
    return session;
  } catch (error) {
    await closeTestApp(session);
    throw error;
  }
}
async function openMp4(page) {
  await page.click('#menu-file');
  await page.click('#mi-exp-mp4');
  await page.locator('#mp4ExportSettingsOverlay').waitFor({ state: 'visible' });
}

test(
  'Linux MP4 options have no Plus branding or locks in any language, and all themes are available',
  { timeout: 90000 },
  async () => {
    const session = await launch(),
      { page } = session;
    try {
      assert.equal(
        (await page.evaluate(() => window.electronApi.getStartupState()))
          .capabilities.premiumMp4Export,
        true,
      );
      for (const locale of [
        'en',
        'es',
        'de',
        'fr',
        'id',
        'ja',
        'ru',
        'uk',
        'zh-hans',
        'pt-br',
      ]) {
        await page.evaluate(
          (locale) => window.SoapyPanels.i18n.setLocale(locale),
          locale,
        );
        await openMp4(page);
        const dialog = page.locator('#mp4ExportSettingsOverlay');
        // French "plus" means "more"; check the product branding, not ordinary words.
        assert.doesNotMatch(await dialog.innerText(), /Soapy Plus|\bPlus\b/);
        assert.equal(
          await dialog
            .locator(
              '.mp4-export-plus-badge:visible, [data-mp4-plus-callout]:visible, .is-locked',
            )
            .count(),
          0,
        );
        for (const resolution of ['1080p', '1440p', '4k'])
          for (const fps of [30, 60]) {
            const size = dialog.locator(
              `[data-mp4-resolution="${resolution}"]`,
            );
            const rate = dialog.locator(`[data-mp4-fps="${fps}"]`);
            await size.click();
            await rate.click();
            assert.equal(await size.getAttribute('aria-disabled'), 'false');
            assert.equal(await rate.getAttribute('aria-disabled'), 'false');
            assert.equal(await size.getAttribute('aria-checked'), 'true');
            assert.equal(await rate.getAttribute('aria-checked'), 'true');
            assert.equal(await size.getAttribute('title'), null);
            assert.equal(await rate.getAttribute('title'), null);
          }
        await dialog.locator('[data-mp4-settings-cancel]').click();
      }
      await page.evaluate(() => window.SoapyPanels.i18n.setLocale('en'));
      const themes = await page.evaluate(() =>
        window.SoapyPanels.ui.themes.getThemes(),
      );
      for (const theme of themes) {
        await page.evaluate(() =>
          document.querySelector('#mi-theme-chooser').click(),
        );
        const card = page.locator(`[data-theme-option="${theme.id}"]`);
        assert.doesNotMatch(await card.innerText(), /Plus/);
        assert.equal(
          await card.evaluate((el) => el.classList.contains('is-locked')),
          false,
        );
        await card.click();
        assert.equal(
          await page.evaluate(
            (id) => document.body.classList.contains(id),
            theme.className,
          ),
          true,
        );
      }
      assert.equal(
        await page.locator('#mi-help-monetization').isVisible(),
        false,
      );
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
    }
  },
);

test(
  'Linux exports real 1440p and 4K MP4 files at both 30 and 60 FPS',
  { timeout: 180000 },
  async () => {
    const session = await launch(),
      { page } = session;
    try {
      await page.evaluate(async () => {
        const project = window.SoapyPanels.debug.effects.takeProjectSnapshot();
        project.bg.w = 3840;
        project.bg.h = 2160;
        project.bg.color = '#123456';
        project.bg.opacity = 1;
        await window.SoapyPanels.debug.effects.restoreProject(project);
      });
      for (const resolutionId of ['1440p', '4k'])
        for (const fps of [30, 60]) {
          const result = await page.evaluate(
            async ({ resolutionId, fps }) => {
              const quality =
                window.SoapyPanels.media.video.resolveMp4ExportQuality({
                  resolutionId,
                  fps,
                  canvasWidth: 3840,
                  canvasHeight: 2160,
                  hasPremiumMp4Export: true,
                });
              return window.SoapyPanels.debug.video.exportMp4DataUrl({
                ...quality,
                stillDurationMs: 100,
              });
            },
            { resolutionId, fps },
          );
          const bytes = Buffer.from(result.dataUrl.split(',')[1], 'base64');
          const input = new Input({
            source: new BufferSource(bytes),
            formats: ALL_FORMATS,
          });
          try {
            const track = await input.getPrimaryVideoTrack();
            assert.equal(
              track.displayWidth,
              resolutionId === '4k' ? 3840 : 2560,
            );
            assert.equal(
              track.displayHeight,
              resolutionId === '4k' ? 2160 : 1440,
            );
            const stats = await track.computePacketStats();
            assert.ok(Math.abs(stats.averagePacketRate - fps) < 0.02);
            assert.equal(stats.packetCount, fps / 10);
            console.log(
              `${resolutionId} ${fps} FPS: ${track.displayWidth}x${track.displayHeight}, ${stats.packetCount} frames, ${bytes.length} bytes`,
            );
            if (process.env.SOAPY_FREE_EXPORT_REPORT) {
              await fs.mkdir(process.env.SOAPY_FREE_EXPORT_REPORT, {
                recursive: true,
              });
              await fs.writeFile(
                path.join(
                  process.env.SOAPY_FREE_EXPORT_REPORT,
                  `${resolutionId}-${fps}.mp4`,
                ),
                bytes,
              );
            }
          } finally {
            input.dispose();
          }
        }
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
    }
  },
);

test(
  'Linux export confirmation avoids subscription checks and preserves quality and theme after restart',
  { timeout: 90000 },
  async () => {
    const profile = await fs.mkdtemp(
      path.join(os.tmpdir(), 'soapy-free-export-'),
    );
    let session;
    try {
      session = await launch(profile);
      let page = session.page;
      await page.evaluate(() => document.querySelector('#mi-theme-chooser').click());
      await page.locator('[data-theme-option="sakura"]').click();
      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        window.SoapyPanels.debug.export.useMockSaveTarget(true);
        window.__subscriptionStatus = [];
        new MutationObserver(() => {
          const text = document.querySelector(
            '[data-mp4-settings-status]',
          ).textContent;
          if (/Plus/i.test(text)) window.__subscriptionStatus.push(text);
        }).observe(document.querySelector('[data-mp4-settings-status]'), {
          childList: true,
          subtree: true,
        });
      });
      await openMp4(page);
      await page.click('[data-mp4-resolution="4k"]');
      await page.click('[data-mp4-fps="60"]');
      if (process.env.SOAPY_FREE_EXPORT_REPORT) {
        await fs.mkdir(process.env.SOAPY_FREE_EXPORT_REPORT, {
          recursive: true,
        });
        await page
          .locator('#mp4ExportSettingsOverlay')
          .screenshot({
            path: path.join(
              process.env.SOAPY_FREE_EXPORT_REPORT,
              'mp4-options.png',
            ),
          });
      }
      await page.click('[data-mp4-settings-export]');
      await page.waitForFunction(
        () =>
          window.SoapyPanels.debug.export.getWrites().length === 1 &&
          !window.SoapyPanels.debug.export.getProgressState().visible,
        null,
        { timeout: 60000 },
      );
      assert.deepEqual(
        await page.evaluate(() => window.__subscriptionStatus),
        [],
      );
      assert.deepEqual(session.errors, []);
      await closeTestApp(session);
      session = await launch(profile);
      page = session.page;
      assert.equal(
        await page.evaluate(() =>
          document.body.classList.contains('theme-sakura'),
        ),
        true,
      );
      await openMp4(page);
      assert.equal(
        await page
          .locator('[data-mp4-resolution="4k"]')
          .getAttribute('aria-checked'),
        'true',
      );
      assert.equal(
        await page.locator('[data-mp4-fps="60"]').getAttribute('aria-checked'),
        'true',
      );
      assert.doesNotMatch(
        await page.locator('#mp4ExportSettingsOverlay').innerText(),
        /Plus/i,
      );
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
      await fs.rm(profile, { recursive: true, force: true });
    }
  },
);

test(
  'Windows edition still displays Plus badges and restricts unpaid quality options',
  { timeout: 60000, skip: !!executablePath },
  async () => {
    const previous = process.env.SOAPY_DEV_EDITION;
    process.env.SOAPY_DEV_EDITION = 'windows-store';
    let session;
    try {
      session = await launch();
      const { page } = session;
      await page.evaluate(() => document.querySelector('#mi-exp-mp4').click());
      await page.locator('#mp4ExportSettingsOverlay').waitFor({ state: 'visible' });
      assert.equal(
        await page.locator('.mp4-export-plus-badge:visible').count(),
        3,
      );
      assert.equal(
        await page
          .locator('[data-mp4-resolution="4k"]')
          .getAttribute('aria-disabled'),
        'true',
      );
      assert.equal(
        await page.locator('[data-mp4-fps="60"]').getAttribute('aria-disabled'),
        'true',
      );
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
      if (previous === undefined) delete process.env.SOAPY_DEV_EDITION;
      else process.env.SOAPY_DEV_EDITION = previous;
    }
  },
);
