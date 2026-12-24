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
async function fixture(page, count = 3) {
  await page.evaluate(async (count) => {
    const pages = Array.from({ length: count }, (_, i) => ({
      id: 'p' + i,
      name: 'Page ' + i,
      bg: {
        w: i === 1 ? 800 : 1000,
        h: 600,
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

test(
  'continuous pages render cold previews, touch seamlessly, activate in place, and preserve artwork',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page);
      const before = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.capture(),
      );
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.layout('continuous'),
      );
      await s.page.waitForFunction(() =>
        document.querySelector('.continuous-page[data-page-id="p1"] canvas'),
      );
      const geometry = await s.page.evaluate(() => {
        const active = document
          .querySelector('#canvasInner')
          .getBoundingClientRect();
        const other = document
          .querySelector('.continuous-page[data-page-id="p1"]')
          .getBoundingClientRect();
        const canvas = document.querySelector(
          '.continuous-page[data-page-id="p1"] canvas',
        );
        return {
          seam: other.top - active.bottom,
          center: (active.left + active.right - other.left - other.right) / 2,
          pixel: Array.from(
            canvas.getContext('2d').getImageData(20, 20, 1, 1).data,
          ),
        };
      });
      assert.ok(Math.abs(geometry.seam) < 1, JSON.stringify(geometry));
      assert.ok(Math.abs(geometry.center) < 1, JSON.stringify(geometry));
      assert.deepEqual(geometry.pixel, [0, 255, 0, 255]);
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.scroll(0, 300, false),
      );
      await settle(s.page);
      const position = await s.page.evaluate(
        () => window.SoapyPanels.debug.pages.continuous().top,
      );
      await s.page
        .locator('.continuous-page[data-page-id="p1"]')
        .click({ position: { x: 30, y: 40 } });
      await s.page.waitForFunction(
        () =>
          !window.SoapyPanels.debug.pages.inspect().busy &&
          window.SoapyPanels.debug.pages.inspect().activeId === 'p1',
      );
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.continuous().top,
        ),
        position,
      );
      const after = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.capture(),
      );
      assert.deepEqual(after.pages, before.pages);
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.layout('single'),
      );
      assert.equal(await s.page.locator('.continuous-page').count(), 0);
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
  'wheel selects the centered page, Ctrl-wheel zooms, long documents mount only nearby pages',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page, 1000);
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.layout('continuous'),
      );
      const rect = await s.page.locator('#scroller').boundingBox();
      await s.page.mouse.move(
        rect.x + rect.width / 2,
        rect.y + rect.height / 2,
      );
      const initial = await s.page.evaluate(
        () => window.SoapyPanels.debug.effects.getEditorState().zoom,
      );
      // A fixed wheel delta can skip page 1 on tall displays.
      const delta = Math.ceil(900 * initial - rect.height / 2);
      await s.page.mouse.wheel(0, delta);
      await s.page.waitForFunction(() => {
        const p = window.SoapyPanels.debug.pages;
        return (
          p.inspect().activeId === 'p1' &&
          !p.inspect().busy &&
          !p.continuous().selectionPending
        );
      });
      assert.ok(
        await s.page.evaluate(
          (delta) => window.SoapyPanels.debug.pages.continuous().top >= delta,
          delta,
        ),
      );
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.inspect().activeId,
        ),
        'p1',
      );
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.effects.getEditorState().zoom,
        ),
        initial,
      );
      await s.page.keyboard.down('Control');
      await s.page.mouse.wheel(0, -100);
      await s.page.keyboard.up('Control');
      await settle(s.page);
      assert.ok(
        await s.page.evaluate(
          (z) => window.SoapyPanels.debug.effects.getEditorState().zoom > z,
          initial,
        ),
      );
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.scroll(0, 1e9),
      );
      await s.page.waitForFunction(() => {
        const p = window.SoapyPanels.debug.pages;
        return (
          p.inspect().activeId === 'p999' &&
          !p.inspect().busy &&
          !p.continuous().selectionPending
        );
      });
      const info = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.continuous(),
      );
      assert.ok(info.mounted < 15, JSON.stringify(info));
      assert.equal(info.visible, true);
      assert.ok(info.previewBytes <= 64 * 1024 * 1024);
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.activate('p999'),
      );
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

test(
  'cold filtered-image and GIF previews preserve composition and never hydrate the inactive editor',
  { timeout: 60000 },
  async () => {
    const { makeGif } = require('../support/filter-preview');
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await s.page.click('.add-bubble-option[data-bubble-type="speech"]');
      await s.page.evaluate(
        async (gif) => {
          const debug = window.SoapyPanels.debug;
          const bubble = debug.pages.capture().pages[0].bubbles[0];
          const c = document.createElement('canvas');
          c.width = 400;
          c.height = 400;
          const g = c.getContext('2d');
          g.fillStyle = '#ff0000';
          g.fillRect(0, 0, 400, 400);
          const blank = () => ({
            w: 400,
            h: 400,
            color: '#0000ff',
            opacity: 1,
            images: [],
            paintMask: { strokes: [] },
          });
          const bg = blank();
          bg.images = [
            {
              id: 'image',
              src: c.toDataURL(),
              x: 0,
              y: 0,
              width: 400,
              height: 400,
              naturalWidth: 400,
              naturalHeight: 400,
              opacity: 1,
              colorEffect:
                window.SoapyPanels.images.effects.defaultsForType('grayscale'),
            },
          ];
          const animated = blank();
          animated.images = [
            {
              id: 'gif',
              src: gif,
              mediaKind: 'gif',
              x: 0,
              y: 0,
              width: 400,
              height: 400,
              naturalWidth: 120,
              naturalHeight: 120,
              opacity: 1,
            },
          ];
          await debug.pages.restore({
            version: 2,
            activePageId: 'a',
            savedStyles: [],
            pages: [
              { id: 'a', name: 'A', bg: blank(), bubbles: [] },
              {
                id: 'b',
                name: 'B',
                bg,
                bubbles: [
                  {
                    ...bubble,
                    id: 'bubble',
                    x: 100,
                    y: 100,
                    w: 150,
                    h: 100,
                    text: 'Preview',
                  },
                ],
              },
              { id: 'c', name: 'C', bg: animated, bubbles: [] },
            ],
          });
          window.__continuousBefore = debug.pages.capture();
          debug.pages.layout('continuous');
        },
        makeGif(120, 120),
      );
      await s.page.waitForFunction(
        () =>
          document.querySelector('.continuous-page[data-page-id="b"] canvas') ||
          window.SoapyPanels.debug.pages.continuous().previewFailures,
      );
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.continuous().previewFailures,
        ),
        0,
        JSON.stringify(
          await s.page.evaluate(() =>
            window.SoapyPanels.debug.pages.continuous(),
          ),
        ),
      );
      const cold = await s.page.evaluate(() => {
        const c = document.querySelector(
          '.continuous-page[data-page-id="b"] canvas',
        );
        return {
          width: c.width,
          height: c.height,
          points: [
            [10, 10],
            [175, 150],
          ].map(([x, y]) =>
            Array.from(
              c
                .getContext('2d')
                .getImageData((x * c.width) / 400, (y * c.height) / 400, 1, 1)
                .data,
            ),
          ),
        };
      });
      assert.equal(cold.points[0][0], cold.points[0][1]);
      assert.equal(cold.points[0][1], cold.points[0][2]);
      assert.equal(cold.points[0][3], 255);
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.inspect().activeId,
        ),
        'a',
      );
      assert.equal(
        await s.page.evaluate(
          () =>
            JSON.stringify(window.__continuousBefore) ===
            JSON.stringify(window.SoapyPanels.debug.pages.capture()),
        ),
        true,
      );
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.scroll(0, 500, false),
      );
      await s.page.waitForFunction(() =>
        document.querySelector('.continuous-page[data-page-id="c"] canvas'),
      );
      assert.equal(
        await s.page.evaluate(
          () => window.SoapyPanels.debug.pages.inspect().decodedPages,
        ),
        0,
      );
      await s.page.evaluate(() => window.SoapyPanels.debug.pages.activate('b'));
      const exported = await s.page.evaluate(async (cold) => {
        const src =
          await window.SoapyPanels.debug.effects.exportImageDataUrl('png');
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = reject;
          image.src = src;
        });
        const bitmap = await createImageBitmap(image);
        const c = document.createElement('canvas');
        c.width = cold.width;
        c.height = cold.height;
        const g = c.getContext('2d');
        g.drawImage(bitmap, 0, 0, c.width, c.height);
        bitmap.close();
        return [
          [10, 10],
          [175, 150],
        ].map(([x, y]) =>
          Array.from(
            g.getImageData((x * c.width) / 400, (y * c.height) / 400, 1, 1)
              .data,
          ),
        );
      }, cold);
      assert.deepEqual(cold.points, exported);
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'editing coordinates, independent undo, resizing and reorder remain correct in continuous mode',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page);
      await s.page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages;
        p.layout('continuous');
        await p.activate('p1');
      });
      await s.page.click('.add-bubble-option[data-bubble-type="speech"]');
      await settle(s.page);
      const first = await s.page.evaluate(
        () => window.SoapyPanels.debug.undo.captureState().bubbles[0],
      );
      const before = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.capture(),
      );
      const point = await s.page.evaluate((b) => {
        const r = document
          .querySelector('#canvasInner')
          .getBoundingClientRect();
        return {
          x: r.left + ((b.x + b.w / 2) * r.width) / 800,
          y: r.top + ((b.y + b.h / 2) * r.height) / 600,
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
      await s.page.evaluate(() => window.SoapyPanels.debug.undo.undo());
      await settle(s.page);
      const undone = await s.page.evaluate(
        () => window.SoapyPanels.debug.undo.captureState().bubbles[0],
      );
      assert.ok(Math.abs(undone.x - first.x) < 1);
      await s.page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages;
        await p.activate('p0');
        p.move('p1', 1);
      });
      const after = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.capture(),
      );
      assert.deepEqual(
        after.pages.find((p) => p.id === 'p0'),
        before.pages.find((p) => p.id === 'p0'),
      );
      assert.deepEqual(
        after.pages.map((p) => p.id),
        ['p0', 'p2', 'p1'],
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'failed activation restores the prior page and camera; exiting cancels pending previews',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page);
      const result = await s.page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages;
        p.layout('continuous');
        p.scroll(0, 180, false);
        await new Promise(requestAnimationFrame);
        const before = p.capture(),
          top = p.continuous().top;
        const original = CanvasRenderingContext2D.prototype.drawImage;
        let injected = false;
        CanvasRenderingContext2D.prototype.drawImage = function (...args) {
          if (!injected) {
            injected = true;
            throw new Error('Injected preview capture failure');
          }
          return original.apply(this, args);
        };
        let rejected = false;
        try {
          await p.activate('p1');
        } catch {
          rejected = true;
        } finally {
          CanvasRenderingContext2D.prototype.drawImage = original;
        }
        const equal = JSON.stringify(before) === JSON.stringify(p.capture());
        const restored = p.continuous().top;
        p.scroll(0, 700);
        p.layout('single');
        await new Promise((resolve) => setTimeout(resolve, 300));
        return {
          rejected,
          equal,
          top,
          restored,
          active: p.inspect().activeId,
          cache: p.continuous().previewBytes,
          busy: p.inspect().busy,
        };
      });
      assert.equal(result.rejected, true);
      assert.equal(result.equal, true);
      assert.equal(result.active, 'p0');
      assert.equal(result.top, result.restored);
      assert.equal(result.cache, 0);
      assert.equal(result.busy, false);
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'restart ignores legacy vertical layout and high-DPI mode changes preserve the single-page camera',
  { timeout: 60000 },
  async () => {
    const fs = require('node:fs/promises'),
      os = require('node:os'),
      path = require('node:path');
    const profile = await fs.mkdtemp(
      path.join(os.tmpdir(), 'soapy-continuous-'),
    );
    let s;
    try {
      s = await launchTestApp({ profile });
      await ready(s);
      await fixture(s.page);
      const before = await s.page.evaluate(() =>
        window.SoapyPanels.debug.effects.getEditorState(),
      );
      await s.page.click('#menu-view');
      await s.page.click('#pageLayoutLabel');
      await s.page.click('#mi-layout-continuous');
      await settle(s.page);
      const cdp = await s.page.context().newCDPSession(s.page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1100,
        height: 780,
        deviceScaleFactor: 2,
        mobile: false,
      });
      await settle(s.page);
      const geometry = await s.page.evaluate(() => {
        const a = document
          .querySelector('#canvasInner')
          .getBoundingClientRect();
        const b = document
          .querySelector('.continuous-page[data-page-id="p1"]')
          .getBoundingClientRect();
        return {
          seam: b.top - a.bottom,
          ruler: document.querySelector('#rulerTop').width,
          dpr: devicePixelRatio,
        };
      });
      assert.ok(Math.abs(geometry.seam) < 1);
      assert.equal(geometry.dpr, 2);
      await cdp.detach();
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.layout('single'),
      );
      const after = await s.page.evaluate(() =>
        window.SoapyPanels.debug.effects.getEditorState(),
      );
      assert.equal(after.zoom, before.zoom);
      await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.layout('continuous'),
      );
      assert.equal(
        await s.page.evaluate(() => localStorage.getItem('soapy.pageLayout')),
        null,
      );
      await s.page.evaluate(() =>
        localStorage.setItem('soapy.pageLayout', 'continuous'),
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
        await s.page.locator('#mi-layout-single').getAttribute('aria-pressed'),
        'true',
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
      await fs.rm(profile, { recursive: true, force: true });
    }
  },
);

test(
  'navigation and offscreen pages suspend video without losing playback intent',
  { timeout: 60000 },
  async () => {
    const { makeVideo } = require('../support/filter-preview');
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await fixture(s.page, 6);
      const data = await makeVideo(s.page, 320, 180);
      await s.page.evaluate(async (data) => {
        const debug = window.SoapyPanels.debug;
        await debug.video.addDataUrlAsBackground(data, {
          id: 'video',
          reset: true,
          canvasWidth: 1000,
          // Keep the midpoint on the video page during the small pan.
          canvasHeight: 1200,
        });
        debug.pages.layout('continuous');
      }, data);
      // Initial frame preparation briefly plays the video. Wait for that work
      // to finish before issuing the single user Play action under test.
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
        p.scroll(0, 20);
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
        window.SoapyPanels.debug.pages.scroll(0, 1e9, false),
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
        window.SoapyPanels.debug.pages.scroll(0, 0, false),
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
  'continuous page accessible names follow live language changes',
  { timeout: 30000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await s.page.evaluate(async () => {
        const pages = window.SoapyPanels.debug.pages;
        await pages.add();
        await pages.add();
        pages.layout('continuous');
        pages.scroll(0, 0, false);
      });
      await settle(s.page);
      await s.page.evaluate(() => window.SoapyPanels.i18n.setLocale('es'));
      await settle(s.page);
      const names = await s.page
        .locator('.continuous-page')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('aria-label')),
        );
      assert.ok(names.length > 0);
      assert.ok(
        names.every((name) => /^Editar Página \d+$/.test(name)),
        JSON.stringify(names),
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'entering continuous mode reveals a narrow active page in a much wider document',
  { timeout: 30000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      await s.page.evaluate(async () => {
        const page = (id, w) => ({
          id,
          name: id,
          bg: {
            w,
            h: 500,
            color: '#eeeeff',
            opacity: 1,
            images: [],
            paintMask: { strokes: [] },
          },
          bubbles: [],
        });
        const pages = window.SoapyPanels.debug.pages;
        await pages.restore({
          version: 2,
          activePageId: 'narrow',
          pages: [page('wide', 16384), page('narrow', 400)],
          savedStyles: [],
        });
        pages.layout('continuous');
      });
      await settle(s.page);
      const geometry = await s.page.evaluate(() => {
        const a = document
          .querySelector('#canvasInner')
          .getBoundingClientRect();
        const viewport = document
          .querySelector('#scroller')
          .getBoundingClientRect();
        return {
          visible: window.SoapyPanels.debug.pages.continuous().visible,
          left: a.left - viewport.left,
          right: a.right - viewport.right,
        };
      });
      assert.equal(geometry.visible, true, JSON.stringify(geometry));
      assert.ok(
        geometry.left >= 0 && geometry.right <= 0,
        JSON.stringify(geometry),
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
