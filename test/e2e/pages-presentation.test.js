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
async function ready(s) {
  s.page.setDefaultTimeout(15000);
  await dismissStartupOverlays(s.page);
  await s.page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
}
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
async function toggle(page) {
  await page.evaluate(() => document.querySelector('#mi-toggle-pages').click());
  await settle(page);
}

test(
  'Pages starts hidden on every launch, even with a saved visible preference',
  { timeout: 90000 },
  async () => {
    const profile = await fs.mkdtemp(
      path.join(os.tmpdir(), 'soapy-pages-visibility-'),
    );
    let s;
    try {
      s = await launchTestApp({ profile });
      await ready(s);
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), false);
      assert.equal(
        await s.page
          .locator('#mi-toggle-pages')
          .textContent()
          .then((t) => t.trim()),
        'Show Pages',
      );
      assert.equal(
        await s.page.evaluate(
          () =>
            window.SoapyPanels.debug.video.getProjectSafetyState()
              .hasUnsavedChanges,
        ),
        false,
      );
      const before = await s.page.locator('#scroller').boundingBox();
      await s.page.click('#menu-view');
      await s.page.click('#mi-toggle-pages');
      await settle(s.page);
      const after = await s.page.locator('#scroller').boundingBox();
      const panel = await s.page.locator('#pageTabsBar').boundingBox();
      assert.ok(panel.height > 0);
      assert.equal(after.y - before.y, panel.height);
      assert.equal(before.height - after.height, panel.height);
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), true);
      assert.equal(
        await s.page.evaluate(
          () =>
            window.SoapyPanels.debug.video.getProjectSafetyState()
              .hasUnsavedChanges,
        ),
        false,
      );
      assert.equal(
        await s.page.evaluate(() => localStorage.getItem('soapy.pagesVisible')),
        null,
      );
      // Simulate upgrading from a version that remembered the open panel.
      await s.page.evaluate(() =>
        localStorage.setItem('soapy.pagesVisible', '1'),
      );
      await closeTestApp(s);
      s = null;
      s = await launchTestApp({ profile });
      await ready(s);
      await settle(s.page);
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), false);
      assert.equal(
        await s.page.locator('#mi-toggle-pages').getAttribute('aria-pressed'),
        'false',
      );
      assert.equal(await s.page.locator('#pageTabs [role=tab]').count(), 0);
      assert.deepEqual(await s.page.locator('#scroller').boundingBox(), before);
      await s.page.click('#menu-view');
      await s.page.click('#mi-toggle-pages');
      await settle(s.page);
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), true);
      await s.page.click('#pageMenuButton');
      await toggle(s.page);
      assert.equal(await s.page.locator('#pageMenu').isVisible(), false);
      assert.equal(
        await s.page
          .locator('#menu-view')
          .evaluate((e) => e === document.activeElement),
        true,
      );
      await closeTestApp(s);
      s = null;
      s = await launchTestApp({ profile });
      await ready(s);
      assert.equal(await s.page.locator('#pageTabsBar').isVisible(), false);
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
      await fs.rm(profile, { recursive: true, force: true });
    }
  },
);

test(
  'Pages controls use the bubble button style and keep focus separate from selection',
  { timeout: 60000 },
  async () => {
    const s = await launchTestApp({
      executablePath: process.env.SOAPY_LAYOUT_TEST_APPIMAGE,
    });
    try {
      await ready(s);
      const { page } = s;
      await toggle(page);
      await page.evaluate(async () => {
        const pages = window.SoapyPanels.debug.pages;
        pages.rename(pages.inspect().activeId, 'A long page name '.repeat(5));
        pages.layout('horizontal');
        await document.fonts.ready;
      });
      const selected = page.locator('#pageTabs [aria-selected=true]');
      for (const mode of ['filmstrip', 'sidebar']) {
        await page.evaluate((mode) => {
          const pages = window.SoapyPanels.debug.pages;
          pages.presentation(mode);
          pages.navigatorSize(mode === 'filmstrip' ? 120 : 200);
          document.body.classList.remove('theme-graphite');
          document.body.classList.toggle('theme-dark', mode === 'sidebar');
        }, mode);
        await settle(page);
        await page.click('#pageMenuButton');
        await page.mouse.move(0, 0);
        const result = await page.evaluate(() => {
          const find = (selector) => document.querySelector(selector);
          const style = (selector) => getComputedStyle(find(selector));
          const speech = style('.add-bubble-option[data-bubble-type="speech"]');
          const controls = [
            '#pageAdd',
            '#pageMenuButton',
            '.pages-hide',
            '#pageMenu button',
            '#pagesPresentation',
            '#pagesCanvasLayout',
            '#pagesReadingDirection',
          ];
          const name = find('.page-name');
          const add = find('#pageAdd');
          return {
            mismatches: controls.filter((selector) => {
              const css = style(selector);
              return (
                !/^"?Kalam"?[ ,]/.test(css.fontFamily) ||
                css.borderRadius !== speech.borderRadius ||
                css.backgroundImage !== speech.backgroundImage ||
                css.color !== speech.color
              );
            }),
            nameFont: style('.page-name').fontFamily,
            truncated:
              name.scrollWidth > name.clientWidth &&
              style('.page-name').textOverflow === 'ellipsis',
            addFits: add.scrollWidth <= add.clientWidth,
            actionsAligned: (() => {
              const buttons = [...document.querySelectorAll('.pages-heading button')];
              const hide = find('.pages-hide');
              if (find('#pageTabsBar').dataset.presentation === 'sidebar') {
                return buttons.filter(button => button !== hide).every(button => button.offsetTop === add.offsetTop)
                  && hide.offsetTop >= add.offsetTop + add.offsetHeight
                  && hide.clientWidth >= find('.pages-actions').clientWidth - 2;
              }
              return buttons.every(button => button.offsetTop === add.offsetTop);
            })(),
          };
        });
        assert.deepEqual(result.mismatches, []);
        assert.match(result.nameFont, /^"?Kalam"?[ ,]/);
        assert.ok(
          result.truncated && result.actionsAligned && result.addFits,
          JSON.stringify(result),
        );
        await page.keyboard.press('Escape');
        await page.keyboard.press('Tab');
        await selected.focus();
        const focus = await selected.evaluate((el) => {
          const css = getComputedStyle(el);
          return { outline: css.outlineStyle, selection: css.boxShadow };
        });
        assert.equal(focus.outline, 'solid');
        assert.match(focus.selection, /inset/);
      }
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'visibility preserves artwork, zoom and media; rulers align in every layout and at high DPI',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      const { page } = s;
      await page.evaluate(async () => {
        const c = document.createElement('canvas');
        c.width = 1280;
        c.height = 720;
        const g = c.getContext('2d');
        g.fillStyle = '#2040dd';
        g.fillRect(0, 0, c.width, c.height);
        await window.SoapyPanels.debug.effects.addDataUrlAsBackground(
          c.toDataURL(),
          { canvasWidth: 1280, canvasHeight: 720 },
        );
        document.querySelector('#zoom').value = 130;
        document
          .querySelector('#zoom')
          .dispatchEvent(new Event('input', { bubbles: true }));
      });
      await settle(page);
      await page.evaluate(() => {
        window.__pagesBefore = window.SoapyPanels.debug.pages.capture();
        window.__pagesZoom =
          window.SoapyPanels.debug.effects.getEditorState().zoom;
        window.__pagesBg = document.querySelector('#canvasBackground img');
        window.__pagesLoads = 0;
        const media = window.SoapyPanels.media.gif,
          load = media.loadImage;
        media.loadImage = function (...args) {
          window.__pagesLoads++;
          return load.apply(this, args);
        };
      });
      const view = () =>
        page.evaluate(() => {
          const stage = document
            .querySelector('#stage')
            .getBoundingClientRect();
          const viewport = document
            .querySelector('#scroller')
            .getBoundingClientRect();
          return {
            x: stage.left - viewport.left - viewport.width / 2,
            y: stage.top - viewport.top - viewport.height / 2,
          };
        });
      const originalView = await view();
      await toggle(page);
      const shownView = await view();
      assert.ok(
        Math.abs(shownView.x - originalView.x) < 1 &&
          Math.abs(shownView.y - originalView.y) < 1,
        JSON.stringify({ originalView, shownView }),
      );
      await toggle(page);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1100,
        height: 780,
        deviceScaleFactor: 2,
        mobile: false,
      });
      await settle(page);
      for (const mode of ['normal', 'rulers-hidden', 'canvas-only']) {
        await page.evaluate((mode) => {
          document.body.classList.toggle('canvas-only', mode === 'canvas-only');
          const hidden = document.body.classList.contains('rulers-hidden');
          if (hidden !== (mode === 'rulers-hidden'))
            document.querySelector('#mi-toggle-rulers').click();
        }, mode);
        for (const shown of [true, false]) {
          await toggle(page);
          const geometry = await page.evaluate(() => {
            const wrap = document
              .querySelector('.canvas-wrap')
              .getBoundingClientRect();
            const scroller = document
              .querySelector('#scroller')
              .getBoundingClientRect();
            const left = document
              .querySelector('#rulerLeft')
              .getBoundingClientRect();
            const top = document.querySelector('#rulerTop');
            return {
              panelHeight: document
                .querySelector('#pageTabsBar')
                .getBoundingClientRect().height,
              offset:
                scroller.top -
                wrap.top -
                document.querySelector('.canvas-wrap').clientTop,
              leftBottom: left.bottom - wrap.bottom,
              dpr: devicePixelRatio,
              backing: top.width,
              css: parseFloat(top.style.width),
            };
          });
          assert.equal(
            geometry.offset,
            (shown ? geometry.panelHeight : 0) + (mode === 'normal' ? 24 : 0),
            JSON.stringify({ mode, shown, geometry }),
          );
          if (mode === 'normal') {
            assert.ok(Math.abs(geometry.leftBottom) <= 2);
            assert.equal(
              geometry.backing,
              Math.round(geometry.css * geometry.dpr),
            );
          }
        }
      }
      assert.deepEqual(
        await page.evaluate(() => ({
          loads: window.__pagesLoads,
          same:
            window.__pagesBg ===
            document.querySelector('#canvasBackground img'),
          zoom:
            window.__pagesZoom ===
            window.SoapyPanels.debug.effects.getEditorState().zoom,
          artwork:
            JSON.stringify(window.__pagesBefore) ===
            JSON.stringify(window.SoapyPanels.debug.pages.capture()),
        })),
        { loads: 0, same: true, zoom: true, artwork: true },
      );
      await cdp.detach();
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'page labels, open menus and dialogs translate live while custom names and drafts survive',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      const { page } = s;
      await toggle(page);
      await page.click('#pageAdd');
      await page.waitForFunction(
        () =>
          !window.SoapyPanels.debug.pages.inspect().busy &&
          window.SoapyPanels.debug.pages.inspect().pages.length === 2,
      );
      await page.evaluate(() => {
        const pages = window.SoapyPanels.debug.pages;
        pages.rename(pages.inspect().pages[0].id, 'My comic');
        window.__namesBefore = pages.capture();
      });
      await page.click('#pageMenuButton');
      for (const locale of [
        'en',
        'es',
        'fr',
        'de',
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
        await settle(page);
        const mismatches = await page.evaluate(() => {
          const i18n = window.SoapyPanels.i18n;
          const expected = i18n.t('pages.numbered', { number: 2 });
          const failures = [];
          if (
            document
              .querySelector('#pageTabs button[aria-selected="true"]')
              .getAttribute('aria-label') !== expected
          )
            failures.push('automatic name');
          if (
            document.querySelector('#pageAdd').getAttribute('aria-label') !==
            i18n.t('pages.add')
          )
            failures.push('add accessible label');
          if (
            document.querySelector('#pageTabs').getAttribute('aria-label') !==
            i18n.t('pages.title')
          )
            failures.push('tablist label');
          for (const button of document.querySelectorAll(
            '[data-page-action]',
          )) {
            if (
              button.textContent !==
              i18n.t(
                'pages.' +
                  ({ left: 'earlier', right: 'later' }[
                    button.dataset.pageAction
                  ] || button.dataset.pageAction),
              )
            )
              failures.push(button.dataset.pageAction);
          }
          return failures;
        }, locale);
        assert.deepEqual(mismatches, [], locale);
      }
      await page.evaluate(() => window.SoapyPanels.i18n.setLocale('es'));
      await settle(page);
      assert.deepEqual(
        await page
          .locator('#pageTabs [role=tab]')
          .evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute('aria-label')),
          ),
        ['My comic', 'Página 2'],
      );
      assert.equal(
        await page.locator('[data-page-action="rename"]').textContent(),
        'Renombrar',
      );
      assert.equal(
        await page
          .locator('#mi-toggle-pages')
          .textContent()
          .then((t) => t.trim()),
        'Ocultar páginas',
      );
      assert.equal(
        await page.locator('#pageAdd').getAttribute('title'),
        'Añadir página',
      );
      assert.equal(
        await page.evaluate(
          () =>
            JSON.stringify(window.__namesBefore) ===
            JSON.stringify(window.SoapyPanels.debug.pages.capture()),
        ),
        true,
      );
      await page.click('[data-page-action="rename"]');
      await page.locator('.page-dialog input').fill('Draft 名');
      await page.evaluate(() => window.SoapyPanels.i18n.setLocale('ja'));
      assert.equal(
        await page.locator('.page-dialog input').inputValue(),
        'Draft 名',
      );
      assert.equal(
        await page.locator('.page-dialog button[type="submit"]').textContent(),
        await page.evaluate(() => window.SoapyPanels.i18n.t('pages.rename')),
      );
      await page.locator('.page-dialog button[type="submit"]').click();
      await page.waitForFunction(
        () =>
          window.SoapyPanels.debug.pages.inspect().pages[1].name === 'Draft 名',
      );
      await page.evaluate(() => window.SoapyPanels.i18n.setLocale('en'));
      await settle(page);
      assert.deepEqual(
        await page
          .locator('#pageTabs [role=tab]')
          .evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute('aria-label')),
          ),
        ['My comic', 'Draft 名'],
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
