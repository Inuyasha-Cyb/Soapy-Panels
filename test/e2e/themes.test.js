const test = require('node:test');
const assert = require('node:assert/strict');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');

function luminance(rgb) {
  const [r, g, b] = rgb
    .match(/\d+/g)
    .map(Number)
    .map((v) => v / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test(
  'Graphite starts by default and native Pages options have opaque contrasting colors in every theme',
  { timeout: 60000 },
  async () => {
    const s = await launchTestApp({
      executablePath: process.env.SOAPY_LAYOUT_TEST_APPIMAGE,
    });
    const { page } = s;
    try {
      await dismissStartupOverlays(page);
      await page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
      assert.equal(
        await page.locator('body').getAttribute('data-theme'),
        'graphite',
      );
      await page.click('#menu-view');
      await page.click('#mi-toggle-pages');
      await page.selectOption('#pagesCanvasLayout', 'horizontal');
      const themes = await page.evaluate(() =>
        window.SoapyPanels.ui.themes.getThemes(),
      );
      for (const theme of themes) {
        await page.evaluate(() =>
          document.querySelector('#mi-theme-chooser').click(),
        );
        const button = page.locator('[data-theme-option="' + theme.id + '"]');
        if (await button.evaluate((el) => el.classList.contains('is-locked'))) {
          await dismissStartupOverlays(page);
          continue;
        }
        await button.click();
        await dismissStartupOverlays(page);
        assert.equal(
          await page.locator('body').getAttribute('data-theme'),
          theme.id,
        );
        const options = await page
          .locator('#pageTabsBar select option')
          .evaluateAll((elements) =>
            elements.map((el) => {
              const style = getComputedStyle(el);
              return [el.textContent, style.color, style.backgroundColor];
            }),
          );
        assert.equal(options.length, 7);
        for (const [label, fg, bg] of options) {
          const detail = [theme.id, label, fg, bg].join(' ');
          assert.match(bg, /^rgb\(/, detail);
          const a = luminance(fg),
            b = luminance(bg);
          assert.ok(
            (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5,
            detail,
          );
        }
      }
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
