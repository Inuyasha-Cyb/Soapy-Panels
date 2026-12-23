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

async function launch(profile) {
  const session = await launchTestApp({
    profile,
    executablePath: process.env.SOAPY_LAYOUT_TEST_APPIMAGE,
  });
  session.page.setDefaultTimeout(10000);
  await dismissStartupOverlays(session.page);
  return session;
}
const ready = (page) =>
  page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
const state = (page) =>
  page.evaluate(() => {
    const d = window.SoapyPanels.debug;
    const { mode, direction, top, left, selectionPending } =
      d.pages.continuous();
    const { activeId, busy, pages } = d.pages.inspect();
    return {
      mode,
      direction,
      top,
      left,
      selectionPending,
      activeId,
      busy,
      count: pages.length,
      zoom: d.effects.getEditorState().zoom,
    };
  });
async function wheel(page, delta) {
  const r = await page.locator('#scroller').boundingBox();
  await page.mouse.move(r.x + r.width * 0.6, r.y + r.height * 0.4);
  await page.mouse.wheel(0, delta);
  await settle(page);
}
async function checkZoom(page, mode) {
  const before = await state(page);
  assert.equal(before.mode, mode);
  assert.equal(before.count, 1);
  await wheel(page, -100);
  const zoomed = await state(page);
  assert.ok(zoomed.zoom > before.zoom, JSON.stringify({ before, zoomed }));
  assert.equal(zoomed.selectionPending, false);
  assert.equal(zoomed.activeId, before.activeId);
  await wheel(page, 100);
  const after = await state(page);
  assert.ok(
    Math.abs(after.zoom - before.zoom) < 1e-6,
    JSON.stringify({ before, after }),
  );
  assert.equal(after.mode, mode);
}
async function select(page, trigger, option) {
  await page.click('#menu-view');
  await page.click(trigger);
  await page.click(option);
  assert.equal(await page.locator('#dropdown-view').isVisible(), false);
  assert.equal(await page.locator(option).getAttribute('aria-pressed'), 'true');
  await settle(page);
}
async function screenshot(page, name) {
  if (process.env.SOAPY_LAYOUT_REPORT)
    await page.screenshot({
      path: path.join(process.env.SOAPY_LAYOUT_REPORT, name + '.png'),
    });
}

test(
  'wheel zoom follows the document count across layouts, adding, deleting and file replacement',
  { timeout: 90000 },
  async () => {
    const s = await launch();
    const { page } = s;
    try {
      await ready(page);
      await checkZoom(page, 'single');
      for (const [mode, direction] of [
        ['continuous', 'rtl'],
        ['horizontal', 'rtl'],
        ['horizontal', 'ltr'],
      ]) {
        await page.evaluate(
          async ([mode, direction]) => {
            const p = window.SoapyPanels.debug.pages;
            const doc = p.capture();
            doc.pages = doc.pages.slice(0, 1);
            doc.activePageId = doc.pages[0].id;
            Object.assign(doc.pages[0].bg, {
              w: 1600,
              h: 2000,
              color: '#ffffff',
              opacity: 0,
              images: [],
            });
            doc.pages[0].bubbles = [];
            await p.restore(doc);
            p.direction(direction);
            p.layout(mode);
          },
          [mode, direction],
        );
        await settle(page);
        await checkZoom(page, mode);
        const second = await page.evaluate(() =>
          window.SoapyPanels.debug.pages.add(),
        );
        assert.ok(second);
        await settle(page);
        const two = await state(page);
        assert.equal(two.count, 2);
        assert.equal(two.direction, direction);
        await wheel(page, -120);
        const moved = await state(page);
        assert.equal(moved.zoom, two.zoom);
        const axis = mode === 'horizontal' ? 'left' : 'top';
        assert.notEqual(moved[axis], two[axis], JSON.stringify({ two, moved }));
        await page.waitForFunction(() => {
          const p = window.SoapyPanels.debug.pages;
          return !p.inspect().busy && !p.continuous().selectionPending;
        });
        assert.equal(
          await page.evaluate(
            (id) => window.SoapyPanels.debug.pages.remove(id),
            second,
          ),
          true,
        );
        await settle(page);
        await checkZoom(page, mode);
      }
      await page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages;
        window.layoutTestProject = JSON.stringify(p.capture());
        await p.add(true);
      });
      assert.equal((await state(page)).count, 2);
      await page.evaluate(() => {
        window.showOpenFilePicker = async () => [
          {
            getFile: async () =>
              new File([window.layoutTestProject], 'one.soapy', {
                type: 'application/json',
              }),
          },
        ];
        document.querySelector('#mi-open').click();
      });
      await page.click('[data-project-safety-continue]');
      await page.waitForFunction(() => {
        const p = window.SoapyPanels.debug.pages.inspect();
        return p.pages.length === 1 && !p.busy;
      });
      await checkZoom(page, 'horizontal');
      const old = (await state(page)).activeId;
      await page.click('#menu-file');
      await page.click('#mi-new');
      await page.waitForFunction(
        (old) => window.SoapyPanels.debug.pages.inspect().activeId !== old,
        old,
      );
      await checkZoom(page, 'horizontal');
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'View opens one submenu at a time, tracks Pages controls, and supports keyboard and narrow layouts',
  { timeout: 60000 },
  async () => {
    const s = await launch();
    const { page } = s;
    try {
      await ready(page);
      const visible = page.locator('.view-submenu:visible');
      const focused = () => page.evaluate(() => document.activeElement.id);
      await page.click('#menu-view');
      assert.equal(await visible.count(), 0);
      assert.deepEqual(
        await page.locator('#dropdown-view .submenu-trigger').allTextContents(),
        ['Page Layout', 'Reading Direction', 'Pages Presentation'],
      );
      await page.click('#pageLayoutLabel');
      assert.equal(await visible.count(), 1);
      const menu = await page.locator('#dropdown-view').boundingBox();
      const panel = await visible.boundingBox();
      assert.ok(panel.x >= menu.x + menu.width - 1);
      assert.equal(await focused(), 'mi-layout-single');
      await screenshot(page, 'layout');
      await page.click('#pageReadingDirectionLabel');
      assert.equal(await visible.count(), 1);
      assert.equal(
        await page.locator('#pageLayoutLabel').getAttribute('aria-expanded'),
        'false',
      );
      await page.click('#mi-direction-ltr');
      assert.equal((await state(page)).mode, 'single');
      assert.equal((await state(page)).direction, 'ltr');
      await select(page, '#pagesPresentationLabel', '#mi-pages-sidebar');
      assert.equal(await page.locator('#pageTabsBar').isVisible(), true);
      assert.equal(
        await page.locator('#pagesPresentation').inputValue(),
        'sidebar',
      );
      await page.click('#menu-view');
      await page.focus('#pageLayoutLabel');
      await page.keyboard.press('ArrowRight');
      assert.equal(await focused(), 'mi-layout-single');
      await page.keyboard.press('ArrowUp');
      assert.equal(await focused(), 'mi-layout-horizontal');
      await page.keyboard.press('ArrowLeft');
      assert.equal(await focused(), 'pageLayoutLabel');
      await page.keyboard.press('Enter');
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      assert.equal(await focused(), 'menu-view');
      assert.equal(
        await page.locator('#pagesCanvasLayout').inputValue(),
        'horizontal',
      );
      assert.equal(
        await page.locator('#pagesReadingDirection').inputValue(),
        'ltr',
      );
      await page.selectOption('#pagesReadingDirection', 'rtl');
      await page.selectOption('#pagesCanvasLayout', 'continuous');
      await page.selectOption('#pagesPresentation', 'filmstrip');
      // Presentation changes update the menu during the next layout frame.
      await settle(page);
      for (const id of [
        'mi-layout-continuous',
        'mi-direction-rtl',
        'mi-pages-filmstrip',
      ])
        assert.equal(
          await page.locator('#' + id).getAttribute('aria-pressed'),
          'true',
          id,
        );
      await page.click('#menu-view');
      await page.click('#pagesPresentationLabel');
      await page.keyboard.press('Escape');
      assert.equal(await focused(), 'pagesPresentationLabel');
      assert.equal(await visible.count(), 0);
      await page.keyboard.press('Escape');
      assert.equal(await focused(), 'menu-view');
      await page.click('#menu-view');
      await page.click('#pageLayoutLabel');
      await page.mouse.click(30, 120);
      assert.equal(await page.locator('#dropdown-view').isVisible(), false);
      await page.evaluate(() => window.SoapyPanels.i18n.setLocale('de'));
      await page.setViewportSize({ width: 760, height: 720 });
      await page.click('#menuToggle');
      await page.click('#menu-view');
      await page.click('#pageLayoutLabel');
      assert.equal(await visible.count(), 1);
      assert.equal(
        await visible.evaluate((n) => getComputedStyle(n).position),
        'static',
      );
      assert.ok(
        await page
          .locator('#menuDrawer')
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      await screenshot(page, 'mobile');
      await page.click('#pagesPresentationLabel');
      assert.equal(
        await visible.getAttribute('id'),
        'pages-presentation-options',
      );
      await page.click('#pageLayoutLabel');
      await page.click('#mi-layout-single');
      assert.equal((await state(page)).mode, 'single');
      assert.equal(await page.locator('#menuDrawer').isVisible(), false);
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'a recovered project starts in Single Page with Pages hidden and keeps the stored direction',
  { timeout: 60000 },
  async () => {
    const profile = await fs.mkdtemp(
      path.join(os.tmpdir(), 'soapy-layout-recovery-'),
    );
    let s;
    try {
      s = await launch(profile);
      await ready(s.page);
      await select(s.page, '#pageReadingDirectionLabel', '#mi-direction-ltr');
      await select(s.page, '#pagesPresentationLabel', '#mi-pages-sidebar');
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), true);
      // Seed a real saved preference before simulating a later crash. A
      // SIGKILL can discard Chromium's pending localStorage writes.
      await s.page.evaluate(() =>
        localStorage.setItem('soapy.pageLayout', 'horizontal'),
      );
      await closeTestApp(s);
      s = await launch(profile);
      await ready(s.page);
      assert.equal((await state(s.page)).mode, 'single');
      assert.equal((await state(s.page)).direction, 'ltr');
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), false);
      await s.page.click('#menu-view');
      await s.page.click('#mi-toggle-pages');
      await settle(s.page);
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), true);
      assert.equal(
        await s.page.locator('#pagesPresentation').inputValue(),
        'sidebar',
      );
      await select(s.page, '#pageLayoutLabel', '#mi-layout-horizontal');
      await s.page.evaluate(async () => {
        document
          .querySelector('.add-bubble-option[data-bubble-type="speech"]')
          .click();
        await window.SoapyPanels.debug.recovery.flush();
      });
      const proc = s.app.process();
      const exit = new Promise((resolve) => proc.once('exit', resolve));
      proc.kill('SIGKILL');
      await exit;
      s = null;
      s = await launch(profile);
      await s.page.click('[data-recovery-action="recover"]');
      await ready(s.page);
      await settle(s.page);
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), false);
      assert.equal((await state(s.page)).direction, 'ltr');
      assert.equal(
        await s.page.evaluate(
          () =>
            window.SoapyPanels.debug.pages.capture().pages[0].bubbles.length,
        ),
        1,
      );
      await checkZoom(s.page, 'single');
      await select(s.page, '#pageLayoutLabel', '#mi-layout-continuous');
      await checkZoom(s.page, 'continuous');
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
      await fs.rm(profile, { recursive: true, force: true });
    }
  },
);

test(
  'high DPI View submenus stay on screen near the right edge in a translated interface',
  { timeout: 60000 },
  async () => {
    const s = await launch();
    const { page } = s;
    try {
      await ready(page);
      await page.evaluate(() => window.SoapyPanels.i18n.setLocale('es'));
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 960,
        height: 575,
        deviceScaleFactor: 2,
        mobile: false,
      });
      await settle(page);
      await page.click('#menu-view');
      // Simulate a menu anchored near the right edge in a different window layout.
      await page.locator('#dropdown-view').evaluate((el) => {
        el.style.position = 'fixed';
        el.style.top = '60px';
        el.style.left = 'auto';
        el.style.right = '12px';
      });
      for (const selector of [
        '#pageLayoutLabel',
        '#pageReadingDirectionLabel',
        '#pagesPresentationLabel',
      ]) {
        await page.click(selector);
        const parent = await page.locator('#dropdown-view').boundingBox();
        const submenu = page.locator('.view-submenu:visible');
        const rect = await submenu.boundingBox();
        assert.ok(rect.x >= 0 && rect.x + rect.width <= parent.x);
        assert.ok(rect.y >= 0 && rect.y + rect.height <= 575);
        assert.equal(await submenu.locator('[aria-pressed="true"]').count(), 1);
        assert.equal(
          await submenu.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          true,
        );
      }
      await screenshot(page, 'left-high-dpi');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await cdp.detach();
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
