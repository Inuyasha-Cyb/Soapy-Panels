const test = require('node:test');
const assert = require('node:assert/strict');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');
async function ready(s) {
  await dismissStartupOverlays(s.page);
  await s.page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
}
async function fixture(page, count = 8) {
  await page.evaluate(async (count) => {
    const pages = Array.from({ length: count }, (_, i) => ({
      id: 'p' + i,
      name: 'Page ' + (i + 1),
      bg: {
        w: 800,
        h: i % 2 ? 600 : 1000,
        color: ['#ff0000', '#00ff00', '#0000ff'][i % 3],
        opacity: 1,
        images: [],
        paintMask: { strokes: [] },
      },
      bubbles: [],
    }));
    await window.SoapyPanels.debug.pages.restore({
      version: 2,
      activePageId: 'p0',
      pages,
      savedStyles: [],
    });
  }, count);
}
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
for (const presentation of ['filmstrip', 'sidebar'])
  test(
    `${presentation} shares previews, activates pages and preserves canvas layout`,
    { timeout: 60000 },
    async () => {
      let s;
      try {
        s = await launchTestApp();
        await ready(s);
        await fixture(s.page);
        await s.page.evaluate(
          (presentation) =>
            window.SoapyPanels.debug.pages.presentation(presentation),
          presentation,
        );
        await s.page.waitForFunction(() =>
          document.querySelector(
            '#pageTabs [data-page-id="p1"] canvas:not([hidden])',
          ),
        );
        const initial = await s.page.evaluate(() => ({
          nav: window.SoapyPanels.debug.pages.navigator(),
          state: window.SoapyPanels.debug.pages.continuous(),
          pixel: Array.from(
            document
              .querySelector('#pageTabs [data-page-id="p1"] canvas')
              .getContext('2d')
              .getImageData(5, 5, 1, 1).data,
          ),
        }));
        assert.equal(initial.nav.presentation, presentation);
        assert.equal(initial.state.mode, 'single');
        assert.deepEqual(initial.pixel, [0, 255, 0, 255]);
        await s.page
          .locator('#pageTabs [role="tab"][data-page-id="p1"]')
          .click();
        await s.page.waitForFunction(
          () =>
            window.SoapyPanels.debug.pages.inspect().activeId === 'p1' &&
            !window.SoapyPanels.debug.pages.inspect().busy,
        );
        await s.page.selectOption('#pagesCanvasLayout', 'horizontal');
        await settle(s.page);
        await s.page.waitForFunction(() =>
          document.querySelector('.continuous-page canvas'),
        );
        assert.deepEqual(
          (
            await s.page.evaluate(() =>
              window.SoapyPanels.debug.pages.continuous(),
            )
          ).previewConsumers.sort(),
          ['continuous', 'navigator'],
        );
        assert.equal(
          await s.page
            .locator('#mi-layout-horizontal')
            .getAttribute('aria-pressed'),
          'true',
        );
        await s.page.selectOption('#pagesReadingDirection', 'ltr');
        assert.equal(
          await s.page.evaluate(
            () => window.SoapyPanels.debug.pages.continuous().direction,
          ),
          'ltr',
        );
        await s.page.selectOption('#pagesCanvasLayout', 'single');
        await settle(s.page);
        assert.deepEqual(
          (
            await s.page.evaluate(() =>
              window.SoapyPanels.debug.pages.continuous(),
            )
          ).previewConsumers,
          ['navigator'],
        );
        assert.ok(
          (await s.page.locator('#pageTabs canvas:not([hidden])').count()) > 0,
        );
        await s.page.evaluate(() =>
          window.SoapyPanels.debug.pages.showNavigator(false),
        );
        await settle(s.page);
        assert.equal(
          (
            await s.page.evaluate(() =>
              window.SoapyPanels.debug.pages.continuous(),
            )
          ).previewBytes,
          0,
        );
        assert.deepEqual(s.errors, []);
      } finally {
        await closeTestApp(s);
      }
    },
  );
test(
  'navigator virtualization, keyboard navigation, resize, drag reorder and cancellation',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page, 1000);
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.presentation('sidebar'),
      );
      await settle(s.page);
      assert.ok((await s.page.locator('#pageTabs [role="tab"]').count()) < 20);
      await s.page
        .locator('#pageTabs [role="tab"][aria-selected="true"]')
        .focus();
      await s.page.keyboard.press('End');
      await s.page.waitForFunction(
        () =>
          window.SoapyPanels.debug.pages.inspect().activeId === 'p999' &&
          !window.SoapyPanels.debug.pages.inspect().busy,
      );
      await s.page.keyboard.press('Home');
      await s.page.waitForFunction(
        () =>
          window.SoapyPanels.debug.pages.inspect().activeId === 'p0' &&
          !window.SoapyPanels.debug.pages.inspect().busy,
      );
      const handle = s.page.locator('.pages-resize');
      await handle.focus();
      await s.page.keyboard.press('ArrowRight');
      await settle(s.page);
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.navigator().sidebarWidth,
        ),
        250,
      );
      const from = await s.page
        .locator('#pageTabs .page-card[data-page-id="p1"] .page-drag')
        .boundingBox();
      const to = await s.page
        .locator('#pageTabs .page-card[data-page-id="p3"]')
        .boundingBox();
      await s.page.mouse.move(
        from.x + from.width / 2,
        from.y + from.height / 2,
      );
      await s.page.mouse.down();
      await s.page.mouse.move(to.x + 30, to.y + to.height - 3, { steps: 8 });
      await settle(s.page);
      await s.page.mouse.up();
      await settle(s.page);
      assert.deepEqual(
        await s.page.evaluate(() =>
          window.SoapyPanels.debug.pages
            .inspect()
            .pages.slice(0, 4)
            .map((p) => p.id),
        ),
        ['p0', 'p2', 'p3', 'p1'],
      );
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.inspect().activeId,
        ),
        'p0',
      );
      const before = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.inspect().pages.map((p) => p.id),
      );
      const again = await s.page
        .locator('#pageTabs .page-card[data-page-id="p2"] .page-drag')
        .boundingBox();
      await s.page.mouse.move(again.x + 8, again.y + 8);
      await s.page.mouse.down();
      await s.page.mouse.move(again.x + 8, again.y + 100, { steps: 5 });
      await s.page.keyboard.press('Escape');
      await s.page.mouse.up();
      assert.deepEqual(
        await s.page.evaluate(() =>
          window.SoapyPanels.debug.pages.inspect().pages.map((p) => p.id),
        ),
        before,
      );
      assert.ok(
        (
          await s.page.evaluate(() =>
            window.SoapyPanels.debug.pages.continuous(),
          )
        ).previewBytes <=
          64 * 1024 * 1024,
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'active thumbnails refresh after editing and undo without changing page or selection',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page, 3);
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.presentation('filmstrip'),
      );
      const read = () =>
        s.page.evaluate(() => {
          const c = document.querySelector(
            '#pageTabs [data-page-id="p0"] canvas',
          );
          return c.width
            ? Array.from(c.getContext('2d').getImageData(1, 1, 1, 1).data)
            : null;
        });
      await s.page.waitForFunction(() => {
        const c = document.querySelector(
          '#pageTabs [data-page-id="p0"] canvas',
        );
        return c?.width > 0;
      });
      assert.deepEqual(await read(), [255, 0, 0, 255]);
      await s.page.evaluate(() => {
        const color = document.querySelector('#bgColor');
        color.value = '#1122cc';
        color.dispatchEvent(new Event('input', { bubbles: true }));
        color.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await s.page.waitForFunction(() => {
        const c = document.querySelector(
          '#pageTabs [data-page-id="p0"] canvas',
        );
        return (
          c.width && c.getContext('2d').getImageData(1, 1, 1, 1).data[2] === 204
        );
      });
      assert.deepEqual(await read(), [17, 34, 204, 255]);
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.inspect().activeId,
        ),
        'p0',
      );
      await s.page.evaluate(() => window.SoapyPanels.debug.undo.undo());
      await s.page.waitForFunction(() => {
        const c = document.querySelector(
          '#pageTabs [data-page-id="p0"] canvas',
        );
        return (
          c.width && c.getContext('2d').getImageData(1, 1, 1, 1).data[0] === 255
        );
      });
      assert.deepEqual(await read(), [255, 0, 0, 255]);
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
test(
  'navigator size and presentation persist; locale, high DPI, overlay and hidden panels remain usable',
  { timeout: 60000 },
  async () => {
    const fs = require('node:fs/promises'),
      os = require('node:os'),
      path = require('node:path');
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-nav-'));
    let s;
    try {
      s = await launchTestApp({ profile });
      await ready(s);
      await fixture(s.page);
      await s.page.evaluate(() => {
        const p = window.SoapyPanels.debug.pages;
        p.presentation('sidebar');
        p.navigatorSize(300);
      });
      await settle(s.page);
      await s.page.evaluate(() => window.SoapyPanels.i18n.setLocale('es'));
      assert.equal(
        await s.page
          .locator('#pagesPresentation option[value="sidebar"]')
          .textContent(),
        'Barra lateral',
      );
      const cdp = await s.page.context().newCDPSession(s.page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 900,
        height: 700,
        deviceScaleFactor: 2,
        mobile: false,
      });
      await s.page.waitForFunction(
        () => window.SoapyPanels.debug.pages.navigator().overlay,
      );
      assert.ok(await s.page.locator('.pages-hide').isVisible());
      await s.page.locator('.pages-hide').click();
      await settle(s.page);
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.navigator().visible,
        ),
        false,
      );
      await cdp.detach();
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.showNavigator(true),
      );
      await settle(s.page);
      await closeTestApp(s);
      s = null;
      s = await launchTestApp({ profile });
      await ready(s);
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), false);
      await s.page.click('#menu-view');
      await s.page.click('#mi-toggle-pages');
      await settle(s.page);
      const nav = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.navigator(),
      );
      assert.equal(nav.visible, true);
      assert.equal(nav.presentation, 'sidebar');
      assert.equal(nav.sidebarWidth, 300);
      await s.page.evaluate(() => {
        const p = window.SoapyPanels.debug.pages;
        p.presentation('filmstrip');
        p.navigatorSize(200);
      });
      await settle(s.page);
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.navigator().filmstripHeight,
        ),
        200,
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
      await fs.rm(profile, { recursive: true, force: true });
    }
  },
);

test(
  'presentation changes preserve the canvas center; themes and ruler modes retain usable bounds',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page, 12);
      await s.page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages;
        p.layout('horizontal');
        await p.activate('p5');
        p.presentation('filmstrip');
      });
      await settle(s.page);
      const center = () =>
        s.page.evaluate(() => {
          const canvas = document
              .querySelector('#canvasInner')
              .getBoundingClientRect(),
            view = document.querySelector('#scroller').getBoundingClientRect(),
            z = window.SoapyPanels.debug.effects.getEditorState().zoom;
          return {
            x: (view.left + view.width / 2 - canvas.left) / z,
            y: (view.top + view.height / 2 - canvas.top) / z,
            z,
          };
        });
      const before = await center();
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.presentation('sidebar'),
      );
      await settle(s.page);
      const after = await center();
      assert.ok(
        Math.abs(before.x - after.x) < 2 && Math.abs(before.y - after.y) < 2,
        JSON.stringify({ before, after }),
      );
      assert.equal(before.z, after.z);
      for (const theme of [
        'theme-dark',
        'theme-studio',
        'theme-graphite',
        '',
      ]) {
        await s.page.evaluate((theme) => {
          document.body.classList.remove(
            'theme-dark',
            'theme-studio',
            'theme-graphite',
          );
          if (theme) document.body.classList.add(theme);
        }, theme);
        for (const mode of ['rulers-hidden', 'canvas-only', '']) {
          await s.page.evaluate((mode) => {
            if (
              document.body.classList.contains('canvas-only') !==
              (mode === 'canvas-only')
            )
              document.querySelector('#mi-canvas-only').click();
            document.body.classList.toggle(
              'rulers-hidden',
              mode === 'rulers-hidden',
            );
            window.dispatchEvent(new Event('resize'));
          }, mode);
          await settle(s.page);
          const bounds = await s.page.evaluate(() => {
            const nav = document
                .querySelector('#pageTabsBar')
                .getBoundingClientRect(),
              view = document
                .querySelector('#scroller')
                .getBoundingClientRect(),
              footer = document
                .querySelector('#canvasFooter')
                .getBoundingClientRect();
            return {
              navRight: nav.right,
              viewLeft: view.left,
              footerLeft: footer.left,
              footerVisible: footer.width > 0,
              width: view.width,
            };
          });
          assert.ok(
            bounds.viewLeft >= bounds.navRight - 1 &&
              (!bounds.footerVisible ||
                bounds.footerLeft >= bounds.navRight - 1) &&
              bounds.width > 200,
            JSON.stringify(bounds),
          );
        }
      }
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
