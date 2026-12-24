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
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
async function fixture(page, count = 4) {
  await page.evaluate(async (count) => {
    const pages = Array.from({ length: count }, (_, i) => ({
      id: 'p' + i,
      name: 'Page ' + i,
      bg: {
        w: 800,
        h: i === 1 ? 500 : 600,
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
for (const direction of ['rtl', 'ltr']) {
  test(
    `horizontal ${direction}: seams, preview activation, document order and cache reuse`,
    { timeout: 60000 },
    async () => {
      let s;
      try {
        s = await launchTestApp();
        await ready(s);
        // Font completion intentionally replaces preview bitmaps. Finish startup
        // font loading before asserting reuse across a direction-only change.
        await s.page.evaluate(async () => {
          await window.SoapyPanels.fonts.ensureReady();
          await Promise.all(window.localFonts.map(font => document.fonts.load(
            `${font.style || 'normal'} ${font.weight || '400'} 16px ${JSON.stringify(font.family)}`,
          )));
          await document.fonts.ready;
        });
        await fixture(s.page);
        const before = await s.page.evaluate(() =>
          window.SoapyPanels.debug.pages.capture(),
        );
        await s.page.evaluate((direction) => {
          const p = window.SoapyPanels.debug.pages;
          p.direction(direction);
          p.layout('horizontal');
        }, direction);
        // RTL's first camera reveal can upgrade the adjacent low-resolution
        // preview. Compare identities only after the visible bitmap is ready.
        await s.page.waitForFunction(() => {
          const canvas = document.querySelector(
            '.continuous-page[data-page-id="p1"] canvas',
          );
          const zoom = window.SoapyPanels.debug.effects.getEditorState().zoom;
          const size = window.SoapyPanels.project.pagePreviews.resolution(
            800,
            500,
            zoom,
            devicePixelRatio,
          );
          return canvas && canvas.width >= size.width;
        });
        const rects = await s.page.evaluate(() => {
          const rect = (el) => {
            const r = el.getBoundingClientRect();
            return {
              left: r.left,
              right: r.right,
              top: r.top,
              height: r.height,
            };
          };
          const preview = document.querySelector(
            '.continuous-page[data-page-id="p1"]',
          );
          window.__horizontalPreview = preview.firstChild;
          const canvas = preview.firstChild;
          return {
            a: rect(document.querySelector('#canvasInner')),
            b: rect(preview),
            color: Array.from(
              canvas.getContext('2d').getImageData(5, 5, 1, 1).data,
            ),
            order: Array.from(
              document.querySelectorAll('.continuous-page'),
              (n) => n.dataset.pageId,
            ),
          };
        });
        assert.ok(
          Math.abs(
            direction === 'rtl'
              ? rects.a.left - rects.b.right
              : rects.b.left - rects.a.right,
          ) < 1,
          JSON.stringify(rects),
        );
        assert.ok(
          Math.abs(
            rects.a.top + rects.a.height / 2 - rects.b.top - rects.b.height / 2,
          ) < 1,
        );
        assert.deepEqual(rects.color, [0, 255, 0, 255]);
        assert.deepEqual(rects.order, [...rects.order].sort());
        assert.deepEqual(
          await s.page.evaluate(() => window.SoapyPanels.debug.pages.capture()),
          before,
        );
        // Direction changes must retain the existing bitmap and active identity.
        await s.page.evaluate(
          (direction) =>
            window.SoapyPanels.debug.pages.direction(
              direction === 'rtl' ? 'ltr' : 'rtl',
            ),
          direction,
        );
        await settle(s.page);
        assert.equal(
          await s.page.evaluate(
            () =>
              document.querySelector(
                '.continuous-page[data-page-id="p1"] canvas',
              ) === window.__horizontalPreview,
          ),
          true,
        );
        await s.page.evaluate(
          (direction) => window.SoapyPanels.debug.pages.direction(direction),
          direction,
        );
        await settle(s.page);
        const camera = await s.page.evaluate(() =>
          window.SoapyPanels.debug.pages.continuous(),
        );
        const point = await s.page.evaluate(() => {
          const r = document
            .querySelector('.continuous-page[data-page-id="p1"]')
            .getBoundingClientRect();
          const v = document.querySelector('#scroller').getBoundingClientRect();
          return {
            x: (Math.max(r.left, v.left) + Math.min(r.right, v.right)) / 2,
            y: (Math.max(r.top, v.top) + Math.min(r.bottom, v.bottom)) / 2,
          };
        });
        await s.page.mouse.click(point.x, point.y);
        await s.page.waitForFunction(
          () =>
            window.SoapyPanels.debug.pages.inspect().activeId === 'p1' &&
            !window.SoapyPanels.debug.pages.inspect().busy,
        );
        const after = await s.page.evaluate(() => ({
          camera: window.SoapyPanels.debug.pages.continuous(),
          document: window.SoapyPanels.debug.pages.capture(),
        }));
        assert.equal(after.camera.left, camera.left);
        assert.equal(after.camera.top, camera.top);
        assert.deepEqual(after.document.pages, before.pages);
        await s.page.evaluate(() =>
          window.SoapyPanels.debug.pages.layout('single'),
        );
        assert.equal(
          await s.page.evaluate(
            () => window.SoapyPanels.debug.pages.continuous().previewBytes,
          ),
          0,
        );
        assert.deepEqual(s.errors, []);
      } finally {
        await closeTestApp(s);
      }
    },
  );
  test(
    `horizontal ${direction}: wheel, trackpad, zoom, last-page reveal and 1000-page virtualization`,
    { timeout: 60000 },
    async () => {
      let s;
      try {
        s = await launchTestApp();
        await ready(s);
        await fixture(s.page, 1000);
        await s.page.evaluate((direction) => {
          const p = window.SoapyPanels.debug.pages;
          p.direction(direction);
          p.layout('horizontal');
        }, direction);
        await settle(s.page);
        const initial = await s.page.evaluate(() =>
          window.SoapyPanels.debug.pages.continuous(),
        );
        const v = await s.page.locator('#scroller').boundingBox();
        await s.page.mouse.move(v.x + v.width / 2, v.y + v.height / 2);
        await s.page.mouse.wheel(0, 300);
        await settle(s.page);
        const advanced = await s.page.evaluate(() =>
          window.SoapyPanels.debug.pages.continuous(),
        );
        assert.ok(
          direction === 'rtl'
            ? advanced.left < initial.left
            : advanced.left > initial.left,
        );
        assert.equal(advanced.top, initial.top);
        const physical = await s.page.evaluate(async () => {
          const p = window.SoapyPanels.debug.pages;
          p.scroll(5000, 0, false);
          await new Promise(requestAnimationFrame);
          document.querySelector('#scroller').dispatchEvent(
            new WheelEvent('wheel', {
              deltaX: 120,
              deltaY: 15,
              bubbles: true,
              cancelable: true,
            }),
          );
          return p.continuous().left;
        });
        assert.equal(physical, 5120);
        const beforeZoom = await s.page.evaluate(
          () => window.SoapyPanels.debug.effects.getEditorState().zoom,
        );
        await s.page.keyboard.down('Control');
        await s.page.mouse.wheel(0, -100);
        await s.page.keyboard.up('Control');
        await settle(s.page);
        assert.ok(
          (await s.page.evaluate(
            () => window.SoapyPanels.debug.effects.getEditorState().zoom,
          )) > beforeZoom,
        );
        await s.page.evaluate(async () =>
          window.SoapyPanels.debug.pages.activate('p999'),
        );
        await settle(s.page);
        const last = await s.page.evaluate(() =>
          window.SoapyPanels.debug.pages.continuous(),
        );
        assert.equal(last.visible, true);
        assert.ok(last.mounted < 15, JSON.stringify(last));
        assert.ok(last.previewBytes <= 64 * 1024 * 1024);
        assert.equal(
          await s.page.evaluate(
            () => window.SoapyPanels.debug.pages.inspect().activeId,
          ),
          'p999',
        );
        assert.deepEqual(s.errors, []);
      } finally {
        await closeTestApp(s);
      }
    },
  );
}
for (const direction of ['rtl', 'ltr']) {
  test(
    `horizontal ${direction}: editing coordinates, undo, reorder and deletion`,
    { timeout: 60000 },
    async () => {
      let s;
      try {
        s = await launchTestApp();
        await ready(s);
        await fixture(s.page);
        await s.page.evaluate(async (direction) => {
          const p = window.SoapyPanels.debug.pages;
          p.direction(direction);
          p.layout('horizontal');
          await p.activate('p1');
        }, direction);
        await s.page.click('.add-bubble-option[data-bubble-type="speech"]');
        await settle(s.page);
        const first = await s.page.evaluate(
          () => window.SoapyPanels.debug.undo.captureState().bubbles[0],
        );
        const point = await s.page.evaluate((b) => {
          const r = document
            .querySelector('#canvasInner')
            .getBoundingClientRect();
          return {
            x: r.left + ((b.x + b.w / 2) * r.width) / 800,
            y: r.top + ((b.y + b.h / 2) * r.height) / 500,
            zoom: r.width / 800,
          };
        }, first);
        await s.page.mouse.move(point.x, point.y);
        await s.page.mouse.down();
        await s.page.mouse.move(point.x + 30, point.y + 20, { steps: 5 });
        await s.page.mouse.up();
        await settle(s.page);
        const moved = await s.page.evaluate(
          () => window.SoapyPanels.debug.undo.captureState().bubbles[0],
        );
        assert.ok(
          Math.abs(moved.x - first.x - 30 / point.zoom) < 3,
          JSON.stringify({ first, moved, point }),
        );
        assert.ok(Math.abs(moved.y - first.y - 20 / point.zoom) < 3);
        await s.page.evaluate(() => window.SoapyPanels.debug.undo.undo());
        await settle(s.page);
        assert.ok(
          Math.abs(
            (
              await s.page.evaluate(
                () => window.SoapyPanels.debug.undo.captureState().bubbles[0],
              )
            ).x - first.x,
          ) < 1,
        );
        await s.page.evaluate(async () => {
          const p = window.SoapyPanels.debug.pages;
          await p.activate('p0');
          p.move('p1', 1);
        });
        await settle(s.page);
        assert.deepEqual(
          await s.page.evaluate(() =>
            window.SoapyPanels.debug.pages.capture().pages.map((p) => p.id),
          ),
          ['p0', 'p2', 'p1', 'p3'],
        );
        assert.equal(
          await s.page.evaluate(
            () => window.SoapyPanels.debug.undo.captureState().bubbles.length,
          ),
          0,
        );
        await s.page.evaluate(async () => {
          const p = window.SoapyPanels.debug.pages;
          await p.activate('p3');
          window.__horizontalDeletion = p.remove('p3');
        });
        await s.page.locator('.page-dialog button[type="submit"]').click();
        await s.page.evaluate(() => window.__horizontalDeletion);
        await settle(s.page);
        const last = await s.page.evaluate(() => ({
          state: window.SoapyPanels.debug.pages.continuous(),
          ids: window.SoapyPanels.debug.pages.capture().pages.map((p) => p.id),
        }));
        assert.equal(last.state.visible, true);
        assert.ok(!last.ids.includes('p3'));
        assert.deepEqual(s.errors, []);
      } finally {
        await closeTestApp(s);
      }
    },
  );
}

test(
  'horizontal controls support high DPI and locale, restart retains direction only',
  { timeout: 60000 },
  async () => {
    const fs = require('node:fs/promises'),
      os = require('node:os'),
      path = require('node:path');
    const profile = await fs.mkdtemp(
      path.join(os.tmpdir(), 'soapy-horizontal-'),
    );
    let s;
    try {
      s = await launchTestApp({ profile });
      await ready(s);
      await fixture(s.page);
      const zoom = await s.page.evaluate(
        () => window.SoapyPanels.debug.effects.getEditorState().zoom,
      );
      await s.page.click('#menu-view');
      await s.page.click('#pageLayoutLabel');
      await s.page.click('#mi-layout-horizontal');
      await settle(s.page);
      assert.equal(
        await s.page
          .locator('#mi-layout-horizontal')
          .getAttribute('aria-pressed'),
        'true',
      );
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.continuous().direction,
        ),
        'rtl',
      );
      await s.page.click('#menu-view');
      await s.page.click('#pageReadingDirectionLabel');
      await s.page.click('#mi-direction-ltr');
      await settle(s.page);
      await s.page.evaluate(() => window.SoapyPanels.i18n.setLocale('es'));
      assert.equal(
        await s.page.locator('#mi-layout-horizontal').textContent(),
        'Continuo horizontal',
      );
      const cdp = await s.page.context().newCDPSession(s.page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1100,
        height: 780,
        deviceScaleFactor: 2,
        mobile: false,
      });
      await settle(s.page);
      const seam = await s.page.evaluate(
        () =>
          document
            .querySelector('.continuous-page[data-page-id="p1"]')
            .getBoundingClientRect().left -
          document.querySelector('#canvasInner').getBoundingClientRect().right,
      );
      assert.ok(Math.abs(seam) < 1);
      await cdp.detach();
      await s.page.evaluate(() => {
        const p = window.SoapyPanels.debug.pages;
        p.layout('continuous');
        p.layout('horizontal');
        p.layout('single');
      });
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.effects.getEditorState().zoom,
        ),
        zoom,
      );
      assert.equal(
        await s.page.locator('#page-reading-direction').getAttribute('hidden'),
        '',
      );
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.layout('horizontal'),
      );
      await closeTestApp(s);
      s = null;
      s = await launchTestApp({ profile });
      await ready(s);
      await s.page.evaluate(() => document.fonts.ready.then(() => true));
      await settle(s.page);
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.continuous().mode,
        ),
        'single',
      );
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.continuous().direction,
        ),
        'ltr',
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
      await fs.rm(profile, { recursive: true, force: true });
    }
  },
);

test(
  'horizontal tall pages allow vertical panning and cursor-centered zoom',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page);
      await s.page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages,
          d = p.capture();
        d.pages.forEach((r) => (r.bg.h = 4000));
        await p.restore(d);
        p.layout('horizontal');
        await p.activate('p1');
        const zoom = document.querySelector('#zoom');
        zoom.value = 100;
        zoom.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await settle(s.page);
      const v = await s.page.locator('#scroller').boundingBox();
      await s.page.mouse.move(v.x + v.width / 2, v.y + v.height / 2);
      const before = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.continuous(),
      );
      await s.page.keyboard.down('Shift');
      await s.page.mouse.wheel(0, 200);
      await s.page.keyboard.up('Shift');
      await settle(s.page);
      const after = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.continuous(),
      );
      assert.equal(after.left, before.left);
      assert.ok(after.top > before.top);
      // Use an interior document point so clamping cannot change zoom anchoring.
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.scroll(1500, 500, false),
      );
      await settle(s.page);
      const local = async () =>
        s.page.evaluate(
          ({ x, y }) => {
            const r = document
              .querySelector('#canvasInner')
              .getBoundingClientRect();
            const z = window.SoapyPanels.debug.effects.getEditorState().zoom;
            return { x: (x - r.left) / z, y: (y - r.top) / z };
          },
          { x: v.x + v.width / 2, y: v.y + v.height / 2 },
        );
      const old = await local();
      await s.page.keyboard.down('Control');
      await s.page.mouse.wheel(0, -100);
      await s.page.keyboard.up('Control');
      await settle(s.page);
      const next = await local();
      assert.ok(
        Math.abs(old.x - next.x) < 2 && Math.abs(old.y - next.y) < 2,
        JSON.stringify({ old, next }),
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'horizontal navigation and offscreen pages suspend video without losing playback intent',
  { timeout: 60000 },
  async () => {
    const { makeVideo } = require('../support/filter-preview');
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page);
      const data = await makeVideo(s.page, 320, 180);
      await s.page.evaluate(async (data) => {
        const debug = window.SoapyPanels.debug;
        await debug.video.addDataUrlAsBackground(data, {
          id: 'video',
          reset: true,
          canvasWidth: 1000,
          canvasHeight: 600,
        });
        debug.pages.layout('horizontal');
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
      }, data);
      await s.page.waitForFunction(
        () => {
          const video = window.SoapyPanels.debug.video.getEntries()[0];
          return video.paused && !video.firstFramePriming;
        },
      );
      await s.page.evaluate(() => window.SoapyPanels.debug.video.togglePlayback('video'));
      await s.page.waitForFunction(
        () => !window.SoapyPanels.debug.video.getEntries()[0].paused,
      );
      const paused = await s.page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages;
        p.scroll(p.continuous().left - 20, 0);
        await new Promise(requestAnimationFrame);
        return {
          actual: window.SoapyPanels.debug.video.getEntries()[0].paused,
          intent: p.capture().pages[0].bg.images[0]?.videoPaused,
          playback: p.continuous().playbackVisible,
        };
      });
      assert.equal(paused.actual, true);
      assert.equal(paused.playback, false);
      await s.page.waitForFunction(
        () => !window.SoapyPanels.debug.video.getEntries()[0].paused,
      );
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.scroll(0, 0, false),
      );
      await settle(s.page);
      await s.page.waitForFunction(
        () => !window.SoapyPanels.debug.pages.continuous().visible,
      );
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.video.getEntries()[0].paused,
        ),
        true,
      );
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.direction('ltr'),
      );
      await s.page.waitForFunction(
        () => !window.SoapyPanels.debug.video.getEntries()[0].paused,
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'horizontal resize anchors page-local position and busy gestures reject mode changes',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page);
      await s.page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages;
        p.layout('horizontal');
        await p.activate('p1');
      });
      await settle(s.page);
      const before = await s.page.evaluate(() => {
        const r = document
          .querySelector('#canvasInner')
          .getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          zoom: window.SoapyPanels.debug.effects.getEditorState().zoom,
        };
      });
      await s.page.evaluate(() => {
        const w = document.querySelector('#bgWidth');
        w.value = 900;
        w.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle(s.page);
      const after = await s.page.evaluate(() => {
        const r = document
          .querySelector('#canvasInner')
          .getBoundingClientRect();
        return { left: r.left, width: r.width };
      });
      assert.ok(
        Math.abs(after.left + after.width - before.left - 800 * before.zoom) <
          1,
        JSON.stringify({ before, after }),
      );
      assert.ok(Math.abs(after.width - 900 * before.zoom) < 1);
      await s.page.evaluate(() => window.SoapyPanels.debug.undo.undo());
      await settle(s.page);
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.effects.takeProjectSnapshot().bg.w,
        ),
        800,
      );
      await s.page.click('.add-bubble-option[data-bubble-type="speech"]');
      await settle(s.page);
      const point = await s.page.evaluate(() => {
        const b = window.SoapyPanels.debug.undo.captureState().bubbles[0],
          r = document.querySelector('#canvasInner').getBoundingClientRect();
        return {
          x: r.left + ((b.x + b.w / 2) * r.width) / 800,
          y: r.top + ((b.y + b.h / 2) * r.height) / 500,
        };
      });
      await s.page.mouse.move(point.x, point.y);
      await s.page.mouse.down();
      await s.page.mouse.move(point.x + 5, point.y + 5);
      assert.deepEqual(
        await s.page.evaluate(() => {
          const p = window.SoapyPanels.debug.pages;
          return [p.layout('continuous'), p.direction('ltr')];
        }),
        [false, false],
      );
      await s.page.mouse.up();
      await settle(s.page);
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.continuous().mode,
        ),
        'horizontal',
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
