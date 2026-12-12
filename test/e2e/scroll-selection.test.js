const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');
const launch = () =>
  launchTestApp(
    process.env.SOAPY_SCROLL_TEST_APPIMAGE
      ? { executablePath: process.env.SOAPY_SCROLL_TEST_APPIMAGE }
      : {},
  );
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
async function ready(s, mode = 'continuous', direction = 'ltr') {
  await dismissStartupOverlays(s.page);
  await s.page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
  await s.page.evaluate(
    async ({ mode, direction }) => {
      const p = window.SoapyPanels.debug.pages,
        c = document.createElement('canvas');
      c.width = c.height = 400;
      c.getContext('2d').fillStyle = '#ff0000';
      c.getContext('2d').fillRect(0, 0, 400, 400);
      await p.restore({
        version: 2,
        activePageId: 'p0',
        savedStyles: [],
        pages: Array.from({ length: 5 }, (_, i) => ({
          id: 'p' + i,
          name: 'Page ' + i,
          bg: {
            w: 800,
            h: 800,
            color: i ? '#00ff00' : '#ffffff',
            opacity: 1,
            paintMask: { strokes: [] },
            images: i
              ? []
              : [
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
                  },
                ],
          },
          bubbles: [],
        })),
      });
      p.showNavigator(true);
      p.direction(direction);
      p.layout(mode);
    },
    { mode, direction },
  );
  await settle(s.page);
}
async function waitSelected(page, id) {
  await page.waitForFunction((id) => {
    const p = window.SoapyPanels.debug.pages;
    return (
      p.inspect().activeId === id &&
      !p.inspect().busy &&
      !p.continuous().selectionPending
    );
  }, id);
  const selected = await page
    .locator(`[data-page-id="${id}"][aria-selected="true"]`)
    .count();
  assert.equal(selected, 1);
}
for (const [mode, direction] of [
  ['continuous', 'ltr'],
  ['horizontal', 'ltr'],
  ['horizontal', 'rtl'],
]) {
  test(
    `${mode} ${direction}: wheel selects centered pages in both directions without snapping`,
    { timeout: 60000 },
    async () => {
      let s;
      try {
        s = await launch();
        await ready(s, mode, direction);
        const view = await s.page.locator('#scroller').boundingBox();
        await s.page.mouse.move(
          view.x + view.width / 2,
          view.y + view.height / 2,
        );
        const before = await s.page.evaluate(() => ({
          camera: window.SoapyPanels.debug.pages.continuous(),
          zoom: window.SoapyPanels.debug.effects.getEditorState().zoom,
          document: window.SoapyPanels.debug.pages.capture(),
        }));
        const step = 800 * before.zoom;
        await s.page.mouse.wheel(0, step);
        await waitSelected(s.page, 'p1');
        const after = await s.page.evaluate(() => ({
          camera: window.SoapyPanels.debug.pages.continuous(),
          zoom: window.SoapyPanels.debug.effects.getEditorState().zoom,
          document: window.SoapyPanels.debug.pages.capture(),
        }));
        const axis = mode === 'continuous' ? 'top' : 'left',
          sign = mode === 'horizontal' && direction === 'rtl' ? -1 : 1;
        assert.ok(
          Math.abs(after.camera[axis] - before.camera[axis] - sign * step) < 1,
        );
        assert.equal(after.zoom, before.zoom);
        assert.deepEqual(after.document.pages, before.document.pages);
        await s.page.mouse.wheel(0, step);
        await waitSelected(s.page, 'p2');
        await s.page.mouse.wheel(0, -step);
        await waitSelected(s.page, 'p1');
        await s.page.keyboard.down('Control');
        await s.page.mouse.wheel(0, -100);
        await s.page.keyboard.up('Control');
        await settle(s.page);
        assert.equal(
          await s.page.evaluate(
            () => window.SoapyPanels.debug.pages.inspect().activeId,
          ),
          'p1',
        );
        assert.deepEqual(s.errors, []);
      } finally {
        await closeTestApp(s);
      }
    },
  );
}
test(
  'offscreen image layers cannot overlap previews during a blocked switch; selection resumes on release',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launch();
      await ready(s);
      await s.page.click('.add-bubble-option[data-bubble-type="speech"]');
      await settle(s.page);
      const point = await s.page.evaluate(() => {
        const b = window.SoapyPanels.debug.undo.captureState().bubbles[0],
          r = document.querySelector('#canvasInner').getBoundingClientRect();
        return {
          x: r.left + ((b.x + b.w / 2) * r.width) / 800,
          y: r.top + ((b.y + b.h / 2) * r.height) / 800,
        };
      });
      await s.page.mouse.move(point.x, point.y);
      await s.page.mouse.down();
      await s.page.mouse.move(point.x + 10, point.y + 10);
      await s.page.mouse.wheel(0, 1600);
      await settle(s.page);
      const state = await s.page.evaluate(() => {
        const p = window.SoapyPanels.debug.pages,
          n = document.querySelector('#canvasSizer');
        return {
          active: p.inspect().activeId,
          visible: p.continuous().visible,
          pending: p.continuous().selectionPending,
          opacity: getComputedStyle(n).opacity,
          inert: n.inert,
        };
      });
      assert.deepEqual(state, {
        active: 'p0',
        visible: false,
        pending: true,
        opacity: '0',
        inert: true,
      });
      const image = PNG.sync.read(
        await s.page.locator('#scroller').screenshot(),
      );
      let red = 0;
      for (let i = 0; i < image.data.length; i += 4)
        if (
          image.data[i] > 240 &&
          image.data[i + 1] < 15 &&
          image.data[i + 2] < 15
        )
          red++;
      assert.equal(
        red,
        0,
        'Outgoing red image must not appear anywhere over the viewport',
      );
      await s.page.mouse.up();
      await s.page.waitForFunction(() => {
        const p = window.SoapyPanels.debug.pages;
        return (
          p.inspect().activeId !== 'p0' &&
          !p.inspect().busy &&
          !p.continuous().selectionPending
        );
      });
      const result = await s.page.evaluate(() => {
        const p = window.SoapyPanels.debug.pages;
        return {
          active: p.inspect().activeId,
          pages: p.capture().pages,
          opacity: getComputedStyle(document.querySelector('#canvasSizer'))
            .opacity,
        };
      });
      assert.equal(result.opacity, '1');
      assert.equal(result.pages[0].bubbles.length, 1);
      assert.ok(result.pages.slice(1).every((p) => p.bubbles.length === 0));
      assert.deepEqual(s.errors, []);
    } finally {
      if (s) await s.page.mouse.up().catch(() => {});
      await closeTestApp(s);
    }
  },
);

test(
  'scrollbar selection uses the midpoint for mixed page sizes and preserves page edits and undo',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launch();
      await ready(s);
      const seam = await s.page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages,
          d = p.capture();
        d.pages[1].bg.w = 500;
        d.pages[1].bg.h = 1200;
        d.pages[2].bg.h = 200;
        await p.restore(d);
        const z = window.SoapyPanels.debug.effects.getEditorState().zoom;
        return (
          24 + 800 * z - document.querySelector('#scroller').clientHeight / 2
        );
      });
      const scroll = async (value) => {
        await s.page.evaluate((value) => {
          const bar = document.querySelector('.continuous-scrollbar.vertical');
          bar.value = String(value);
          bar.dispatchEvent(new Event('input', { bubbles: true }));
        }, value);
        await s.page.waitForFunction(
          () =>
            !window.SoapyPanels.debug.pages.continuous().selectionPending &&
            !window.SoapyPanels.debug.pages.inspect().busy,
        );
      };
      await scroll(Math.floor(seam - 10));
      await waitSelected(s.page, 'p0');
      await scroll(Math.ceil(seam + 10));
      await waitSelected(s.page, 'p1');
      await s.page.click('.add-bubble-option[data-bubble-type="speech"]');
      await settle(s.page);
      const captured = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.capture(),
      );
      assert.equal(captured.pages[1].bubbles.length, 1);
      assert.equal(captured.pages[0].bubbles.length, 0);
      await scroll(0);
      await waitSelected(s.page, 'p0');
      await scroll(Math.ceil(seam + 10));
      await waitSelected(s.page, 'p1');
      await s.page.evaluate(() => window.SoapyPanels.debug.undo.undo());
      await settle(s.page);
      assert.equal(
        await s.page.evaluate(
          () =>
            window.SoapyPanels.debug.pages.capture().pages[1].bubbles.length,
        ),
        0,
      );
      await s.page.evaluate(() => window.SoapyPanels.debug.undo.redo());
      await settle(s.page);
      const restored = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.capture(),
      );
      assert.equal(restored.pages[1].bubbles.length, 1);
      await s.page.evaluate(
        (d) => window.SoapyPanels.debug.pages.restore(d),
        restored,
      );
      const reopened = await s.page.evaluate(() =>
        window.SoapyPanels.debug.pages.capture(),
      );
      // Hydration supplies the optional empty paint mask on a new bubble.
      const normalized = (pages) =>
        pages.map((p) => ({
          ...p,
          bubbles: p.bubbles.map((b) => ({
            ...b,
            paintMask: b.paintMask || { strokes: [] },
          })),
        }));
      assert.deepEqual(normalized(reopened.pages), normalized(restored.pages));
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'wheel reversal during image loading keeps the latest viewport and exports its centered page',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launch();
      await ready(s);
      const { page } = s;
      const step = await page.evaluate(async () => {
        const { debug, media } = window.SoapyPanels;
        const pages = debug.pages,
          doc = pages.capture();
        doc.pages[1].bg.images.push({
          ...structuredClone(doc.pages[0].bg.images[0]),
          id: 'delayed',
        });
        doc.pages[2].bg.color = '#0000ff';
        await pages.restore(doc);
        const original = media.gif.loadImage;
        media.gif.loadImage = async function (...args) {
          if (pages.inspect().busy) {
            media.gif.loadImage = original;
            await new Promise((resolve) => {
              window.releasePageImage = resolve;
            });
          }
          return original.apply(this, args);
        };
        return 800 * debug.effects.getEditorState().zoom;
      });
      const view = await page.locator('#scroller').boundingBox();
      await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
      const initial = await page.evaluate(
        () => window.SoapyPanels.debug.pages.continuous().top,
      );
      await page.mouse.wheel(0, step);
      await page.waitForFunction(() => !!window.releasePageImage);
      await page.mouse.wheel(0, step * 2);
      await page.mouse.wheel(0, -step);
      await settle(page);
      const paused = await page.evaluate(() => {
        const p = window.SoapyPanels.debug.pages;
        const editor = document.querySelector('#canvasSizer');
        return {
          busy: p.inspect().busy,
          top: p.continuous().top,
          hidden: editor.inert && getComputedStyle(editor).opacity === '0',
        };
      });
      assert.ok(paused.busy && paused.hidden);
      assert.ok(Math.abs(paused.top - initial - step * 2) < 1);
      await page.evaluate(() => window.releasePageImage());
      await waitSelected(page, 'p2');
      const result = await page.evaluate(async () => ({
        top: window.SoapyPanels.debug.pages.continuous().top,
        png: await window.SoapyPanels.debug.video.exportImageDataUrl('png'),
      }));
      assert.equal(result.top, paused.top);
      const png = PNG.sync.read(
        Buffer.from(result.png.split(',')[1], 'base64'),
      );
      assert.deepEqual([...png.data.subarray(0, 4)], [0, 0, 255, 255]);
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'replacing the document cancels queued wheel selection even when page IDs are reused',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launch();
      await ready(s);
      const { page } = s;
      await page.evaluate(async () => {
        const p = window.SoapyPanels.debug.pages,
          doc = p.capture();
        doc.pages[0].name = 'Replacement';
        document.querySelector('#scroller').dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: 1400,
            bubbles: true,
            cancelable: true,
          }),
        );
        await p.restore(doc);
      });
      await settle(page);
      await waitSelected(page, 'p0');
      const state = await page.evaluate(() => {
        const p = window.SoapyPanels.debug.pages;
        return {
          visible: p.continuous().visible,
          name: p.inspect().pages[0].name,
        };
      });
      assert.deepEqual(state, { visible: true, name: 'Replacement' });
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

for (const mode of ['continuous', 'single']) {
  test(
    `${mode}: a cached destination stays visible through delayed decoding and the editor handoff`,
    { timeout: 60000 },
    async () => {
      let s;
      try {
        s = await launch();
        await ready(s, mode);
        const { page } = s;
        await page.evaluate(async () => {
          const p = window.SoapyPanels.debug.pages;
          p.presentation('filmstrip');
          await p.activate('p1');
        });
        await page.waitForFunction(() =>
          document.querySelector(
            '#pageTabs [data-page-id="p0"] canvas:not([hidden])',
          ),
        );
        await page.evaluate(() => {
          const { media, debug } = window.SoapyPanels;
          const p = debug.pages;
          const original = media.gif.loadImage;
          media.gif.loadImage = async function (...args) {
            if (p.inspect().busy) {
              media.gif.loadImage = original;
              await new Promise((resolve) => {
                window.resumeDecode = resolve;
              });
            }
            return original.apply(this, args);
          };
          window.switchFrames = [];
          document.querySelector('#pageTabs button[data-page-id="p0"]').click();
          requestAnimationFrame(function sample() {
            const editor = document.querySelector('#canvasSizer');
            const preview = document.querySelector(
              '.continuous-page[data-page-id="p0"] canvas, .page-switch-preview[data-page-id="p0"] canvas',
            );
            const state = p.inspect();
            const visible = preview && preview.width && preview.height;
            window.switchFrames.push(
              state.busy
                ? visible
                  ? 'preview'
                  : 'blank'
                : state.activeId === 'p0' &&
                    !visible &&
                    getComputedStyle(editor).opacity === '1'
                  ? 'editor'
                  : 'wrong',
            );
            if (state.busy) requestAnimationFrame(sample);
          });
        });
        await page.waitForFunction(() => !!window.resumeDecode);
        const box = await page
          .locator(
            '.continuous-page[data-page-id="p0"] canvas, .page-switch-preview[data-page-id="p0"] canvas',
          )
          .boundingBox();
        const clip = {
          x: Math.round(box.x + box.width / 4),
          y: Math.round(box.y + box.height / 4),
          width: 4,
          height: 4,
        };
        async function checkArtwork() {
          const png = PNG.sync.read(await page.screenshot({ clip }));
          assert.deepEqual([...png.data.subarray(0, 4)], [255, 0, 0, 255]);
        }
        await checkArtwork();
        await page.evaluate(() =>
          document
            .querySelector('.add-bubble-option[data-bubble-type="speech"]')
            .click(),
        );
        await checkArtwork();
        await page.evaluate(() => window.resumeDecode());
        await waitSelected(page, 'p0');
        await settle(page);
        await checkArtwork();
        const frames = await page.evaluate(() => window.switchFrames);
        assert.ok(frames.length >= 3);
        assert.equal(frames.at(-1), 'editor');
        assert.ok(
          frames.slice(0, -1).every((frame) => frame === 'preview'),
          JSON.stringify(frames),
        );
        assert.equal(
          await page.evaluate(
            () =>
              window.SoapyPanels.debug.pages
                .capture()
                .pages.flatMap((p) => p.bubbles).length,
          ),
          0,
        );
        assert.deepEqual(s.errors, []);
      } finally {
        await closeTestApp(s);
      }
    },
  );
}

test(
  'thumbnail clicks supersede a pending switch and failed preparation preserves artwork and history',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launch();
      await ready(s);
      const { page } = s;
      await page.evaluate(async () => {
        const { debug, media } = window.SoapyPanels;
        const p = debug.pages;
        p.presentation('filmstrip');
        await p.activate('p1');
        const load = media.gif.loadImage;
        media.gif.loadImage = async function (...args) {
          if (!p.inspect().busy) return load.apply(this, args);
          media.gif.loadImage = load;
          window.heldSignal = args[1].signal;
          await new Promise((resolve) => {
            window.releaseHeld = resolve;
          });
          return load.apply(this, args);
        };
      });
      await page.click('#pageTabs button[data-page-id="p0"]');
      await page.waitForFunction(() => !!window.releaseHeld);
      await page.click('#pageTabs button[data-page-id="p2"]');
      assert.equal(await page.evaluate(() => window.heldSignal.aborted), true);
      await page.evaluate(() => window.releaseHeld());
      await waitSelected(page, 'p2');
      const result = await page.evaluate(async () => {
        const { debug, media } = window.SoapyPanels;
        const p = debug.pages;
        document
          .querySelector('.add-bubble-option[data-bubble-type="speech"]')
          .click();
        const saved = p.capture();
        const load = media.gif.loadImage;
        media.gif.loadImage = async () => {
          throw Error('injected decode failure');
        };
        let message;
        try {
          await p.activate('p0');
        } catch (error) {
          message = error.message;
        } finally {
          media.gif.loadImage = load;
        }
        const unchanged = JSON.stringify(saved) === JSON.stringify(p.capture());
        await debug.undo.undo();
        return {
          message,
          unchanged,
          selected: p.inspect().activeId,
          remaining: p.capture().pages[2].bubbles.length,
        };
      });
      assert.equal(result.message, 'injected decode failure');
      assert.equal(result.unchanged, true);
      assert.equal(result.selected, 'p2');
      assert.equal(result.remaining, 0);
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);

test(
  'failed frame commit rolls back the editor, selection and camera',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launch();
      await ready(s);
      const result = await s.page.evaluate(async () => {
        const { pages, undo } = window.SoapyPanels.debug;
        document
          .querySelector('.add-bubble-option[data-bubble-type="speech"]')
          .click();
        await new Promise(requestAnimationFrame);
        const saved = pages.capture(),
          selected = undo.captureState().selectedId;
        const before = pages.continuous().top;
        const original = CanvasRenderingContext2D.prototype.drawImage;
        let error;
        CanvasRenderingContext2D.prototype.drawImage = function (...args) {
          if (
            this.canvas.id === 'stage' &&
            pages.inspect().switchingTo === 'p1'
          ) {
            CanvasRenderingContext2D.prototype.drawImage = original;
            throw Error('Injected frame failure');
          }
          return original.apply(this, args);
        };
        try {
          await pages.activate('p1');
        } catch (e) {
          error = e.message;
        } finally {
          CanvasRenderingContext2D.prototype.drawImage = original;
        }
        return {
          error,
          page: pages.inspect().activeId,
          same: JSON.stringify(saved) === JSON.stringify(pages.capture()),
          selection: !!selected && selected === undo.captureState().selectedId,
          camera: before === pages.continuous().top,
          busy: pages.inspect().busy,
        };
      });
      assert.deepEqual(result, {
        error: 'Injected frame failure',
        page: 'p0',
        same: true,
        selection: true,
        camera: true,
        busy: false,
      });
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
