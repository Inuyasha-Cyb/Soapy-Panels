const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');

async function launch() {
  const session = await launchTestApp({
    executablePath: process.env.SOAPY_LAYOUT_TEST_APPIMAGE,
  });
  await dismissStartupOverlays(session.page);
  await session.page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
  return session;
}
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );

async function fixture(page, opacity, mode, direction, zoom) {
  await page.evaluate(
    async ({ opacity, mode, direction, zoom }) => {
      const p = window.SoapyPanels.debug.pages;
      const image = document.createElement('canvas');
      image.width = 200;
      image.height = 160;
      const ctx = image.getContext('2d');
      ctx.fillStyle = 'rgba(30,195,174,.5)';
      ctx.fillRect(100, 0, 100, 160);
      p.layout('single');
      await p.restore({
        version: 2,
        activePageId: 'a',
        savedStyles: [],
        pages: ['a', 'b'].map((id) => ({
          id,
          name: id,
          bubbles: [],
          bg: {
            w: 200,
            h: 160,
            color: '#de762e',
            opacity: id === 'a' ? 1 : opacity,
            gradient:
              id === 'b' && opacity === 0.5
                ? {
                    type: 'linear',
                    angle: 30,
                    stops: [
                      { color: '#e44322', position: 0 },
                      { color: '#4548e2', position: 1 },
                    ],
                  }
                : null,
            paintMask: { strokes: [] },
            images:
              id === 'a'
                ? []
                : [
                    {
                      id: 'image',
                      src: image.toDataURL(),
                      x: 0,
                      y: 0,
                      width: 200,
                      height: 160,
                      naturalWidth: 200,
                      naturalHeight: 160,
                      opacity: 1,
                      rot: 0,
                    },
                  ],
          },
        })),
      });
      p.direction(direction);
      p.layout(mode);
      const slider = document.querySelector('#zoom');
      slider.value = zoom;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    },
    { opacity, mode, direction, zoom },
  );
  await settle(page);
  await page.evaluate(() => window.SoapyPanels.debug.pages.scroll(0, 0, false));
  await settle(page);
}

async function sample(page, rect) {
  const clip = {
    x: Math.ceil(rect.x) + 4,
    y: Math.ceil(rect.y) + 4,
    width: Math.floor(rect.width) - 8,
    height: Math.floor(rect.height) - 8,
  };
  return PNG.sync.read(await page.screenshot({ clip, scale: 'css' }));
}

// Compare interior pixels on both sides of the image. Exclude checker seams
// and the PNG edge, where the compositor can round fractional zoom differently.
function compare(before, after, label) {
  assert.equal(before.width, after.width);
  assert.equal(before.height, after.height);
  let peak = 0;
  for (let y = 8; y < 160; y += 16)
    for (let x = 8; x < 200; x += 16) {
      if (Math.abs(x - 100) <= 4) continue;
      const i =
        (Math.round((y * (before.height + 8)) / 160 - 4) * before.width +
          Math.round((x * (before.width + 8)) / 200 - 4)) *
        4;
      for (let c = 0; c < 3; c++)
        peak = Math.max(peak, Math.abs(before.data[i + c] - after.data[i + c]));
    }
  assert.ok(peak <= 4, label + ' maximum channel difference ' + peak);
}

test(
  'transparent previews retain the editor colors across themes, layouts and zoom levels',
  { timeout: 120000 },
  async () => {
    const s = await launch();
    try {
      const { page } = s;
      const themes = await page.evaluate(() =>
        window.SoapyPanels.ui.themes.getThemes(),
      );
      for (const [i, theme] of themes.entries()) {
        await page.evaluate(() =>
          document.querySelector('#mi-theme-chooser').click(),
        );
        const card = page.locator('[data-theme-option="' + theme.id + '"]');
        if (await card.evaluate((e) => e.classList.contains('is-locked'))) {
          await dismissStartupOverlays(page);
          continue;
        }
        await card.click();
        await dismissStartupOverlays(page);
        assert.equal(
          await page.locator('body').getAttribute('data-theme'),
          theme.id,
        );
        for (const [j, opacity] of [0, 0.25, 0.5, 0.75, 1].entries()) {
          const axis = (i + j) % 3;
          const mode = axis ? 'horizontal' : 'continuous';
          const direction = axis === 2 ? 'rtl' : 'ltr';
          const zoom = [80, 100, 125][(i + 2 * j) % 3];
          await fixture(page, opacity, mode, direction, zoom);
          const preview = page.locator('.continuous-page[data-page-id="b"]');
          await preview.locator('canvas').waitFor();
          const box = await preview.boundingBox();
          assert.ok(Math.abs(box.width - 2 * zoom) < 1);
          await page.mouse.move(box.x + 10, box.y + 10);
          const before = await sample(page, box);
          await page.mouse.click(box.x + 10, box.y + 10);
          await page.waitForFunction(
            () => window.SoapyPanels.debug.pages.inspect().activeId === 'b',
            null,
            { timeout: 5000 },
          );
          await settle(page);
          const editor = await page.locator('#canvasInner').boundingBox();
          assert.ok(
            Math.abs(editor.x - box.x) < 1 && Math.abs(editor.y - box.y) < 1,
          );
          compare(
            before,
            await sample(page, editor),
            [theme.id, mode, direction, opacity, zoom].join(' '),
          );
          if (opacity === 0) {
            const data = await page.evaluate(() =>
              window.SoapyPanels.debug.video.exportImageDataUrl('png'),
            );
            const png = PNG.sync.read(
              Buffer.from(data.split(',')[1], 'base64'),
            );
            assert.equal(png.data[3], 0);
            assert.ok(Math.abs(png.data[150 * 4 + 3] - 128) <= 1);
          }
        }
      }
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'Hide Pages stays labeled in both layouts and only hides the navigator',
  { timeout: 60000 },
  async () => {
    const s = await launch();
    try {
      const { page } = s;
      await fixture(page, 0.5, 'continuous', 'ltr', 100);
      const before = await page.evaluate(() =>
        window.SoapyPanels.debug.pages.capture(),
      );
      for (const [mode, size] of [
        ['sidebar', 200],
        ['sidebar', 360],
        ['filmstrip', 120],
        ['filmstrip', 260],
      ]) {
        await page.evaluate(
          ({ mode, size }) => {
            const p = window.SoapyPanels.debug.pages;
            p.presentation(mode);
            p.navigatorSize(size);
          },
          { mode, size },
        );
        await settle(page);
        for (const locale of [
          'de',
          'es',
          'fr',
          'id',
          'ja',
          'pt-br',
          'ru',
          'uk',
          'zh-hans',
          'en',
        ]) {
          const result = await page.evaluate((locale) => {
            const i = window.SoapyPanels.i18n;
            i.setLocale(locale);
            const hide = document.querySelector('.pages-hide');
            const rect = hide.getBoundingClientRect(),
              bar = document
                .querySelector('#pageTabsBar')
                .getBoundingClientRect();
            return {
              labeled:
                [i.t('menu.pages.hide'), i.t('pages.hideShort')].includes(
                  hide.innerText.trim(),
                ) &&
                hide.getAttribute('aria-label') === i.t('menu.pages.hide') &&
                hide.title === i.t('pages.hideHint'),
              fits:
                rect.right <= bar.right &&
                hide.scrollWidth <= hide.clientWidth + 1,
              actionsFit: [...document.querySelectorAll(".pages-actions button")].every(button => {
                const bounds = button.getBoundingClientRect();
                return button.scrollWidth <= button.clientWidth + 1
                  && bounds.left >= bar.left && bounds.right <= bar.right;
              }),
            };
          }, locale);
          assert.deepEqual(
            result,
            { labeled: true, fits: true, actionsFit: true },
            [mode, size, locale, JSON.stringify(result)].join(' '),
          );
        }
        const button = page.locator('.pages-hide');
        assert.equal(
          await button.innerText(),
          size === 200 ? 'Hide' : 'Hide Pages',
        );
        await button.click();
        await settle(page);
        assert.equal(await page.locator('#pageTabsBar').isVisible(), false);
        assert.equal(
          (await page.locator('#mi-toggle-pages').textContent()).trim(),
          'Show Pages',
        );
        assert.deepEqual(
          await page.evaluate(() => window.SoapyPanels.debug.pages.capture()),
          before,
        );
      }
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'single-page handoff and selected thumbnails preserve transparent artwork',
  { timeout: 60000 },
  async () => {
    const s = await launch();
    try {
      const { page } = s;
      for (const opacity of [0, 0.5]) {
        await fixture(page, opacity, 'single', 'ltr', 100);
        await page.evaluate(() =>
          window.SoapyPanels.debug.pages.presentation('filmstrip'),
        );
        const thumb = page.locator(
          '#pageTabs [data-page-id=b] canvas:not([hidden])',
        );
        await thumb.waitFor();
        await page.mouse.move(0, 0);
        const before = await thumb.screenshot();
        await page.evaluate(() => {
          const { media, debug } = window.SoapyPanels;
          const load = media.gif.loadImage;
          window.resumeDecode = null;
          media.gif.loadImage = async function (...args) {
            if (debug.pages.inspect().busy) {
              media.gif.loadImage = load;
              await new Promise((resolve) => (window.resumeDecode = resolve));
            }
            return load.apply(this, args);
          };
          document.querySelector('#pageTabs button[data-page-id=b]').click();
        });
        await page.waitForFunction(() => !!window.resumeDecode, null, {
          timeout: 6000,
        });
        const box = await page.locator('.page-switch-preview').boundingBox();
        const preview = await sample(page, box);
        await page.evaluate(() => window.resumeDecode());
        await page.waitForFunction(
          () => !window.SoapyPanels.debug.pages.inspect().busy,
        );
        await settle(page);
        const editor = await page.locator('#canvasInner').boundingBox();
        compare(preview, await sample(page, editor), 'single ' + opacity);
        const first = PNG.sync.read(before),
          second = PNG.sync.read(await thumb.screenshot());
        // The drag handle can cover the upper left of a selected thumbnail.
        const pixel = (im, x) =>
          im.data.subarray(
            (Math.floor(im.height / 2) * im.width + x) * 4,
            (Math.floor(im.height / 2) * im.width + x + 1) * 4,
          );
        for (const x of [7, first.width - 7])
          assert.deepEqual(pixel(first, x), pixel(second, x));
      }
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
