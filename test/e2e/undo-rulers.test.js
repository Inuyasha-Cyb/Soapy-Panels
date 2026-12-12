const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { launchTestApp, dismissStartupOverlays, closeTestApp } = require('../support/electron-app');

async function setup() {
  const s = await launchTestApp();
  await dismissStartupOverlays(s.page);
  await s.page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
  // Sample artwork, excluding the translucent selection highlight.
  await s.page.addStyleTag({ content: "#overlay { visibility: hidden !important; }" });
  return s;
}
async function addImage(page, color) {
  return page.evaluate(async (color) => {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
    return window.SoapyPanels.debug.effects.addDataUrlAsBackground(c.toDataURL(), { canvasWidth: 1280, canvasHeight: 720 });
  }, color);
}
async function pixel(page) {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations()
      .filter(a => a.effect?.getComputedTiming().iterations !== Infinity)
      .map(a => a.finished.catch(() => {})));
  });
  await settle(page);
  const rect = await page.locator('#stage').boundingBox();
  const png = PNG.sync.read(await page.screenshot({ clip: { x: Math.floor(rect.x + rect.width * 0.8), y: Math.floor(rect.y + rect.height * 0.7), width: 1, height: 1 } }));
  return [...png.data];
}
async function settle(page) {
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test('bubble undo preserves the background node and never reloads media; rapid commands stay ordered', { timeout: 60000 }, async () => {
  let s;
  try {
    s = await setup(); const { page } = s;
    await addImage(page, '#2040dd'); await settle(page);
    await page.evaluate(() => {
      window.__background = document.querySelector('#canvasBackground img');
      const media = window.SoapyPanels.media.gif;
      const load = media.loadImage;
      window.__loads = 0;
      media.loadImage = function (...args) { window.__loads++; return load.apply(this, args); };
      for (let i = 0; i < 3; i++) document.querySelector('.add-bubble-option[data-bubble-type="speech"]').click();
    });
    await page.evaluate(async () => {
      const undo = window.SoapyPanels.debug.undo;
      await Promise.all([undo.undo(), undo.undo(), undo.redo(), undo.undo()]);
    });
    assert.deepEqual(await page.evaluate(() => ({
      loads: window.__loads,
      same: window.__background === document.querySelector('#canvasBackground img'),
      connected: window.__background.isConnected,
      bubbles: window.SoapyPanels.debug.undo.captureState().bubbles.length,
    })), { loads: 0, same: true, connected: true, bubbles: 1 });
    assert.deepEqual(await pixel(page), [32, 64, 221, 255]);
    assert.deepEqual(s.errors, []);
  } finally { await closeTestApp(s); }
});

test('delayed and failed restores retain visible pixels and a retryable history position', { timeout: 60000 }, async () => {
  let s;
  try {
    s = await setup(); const { page } = s;
    await addImage(page, '#2040dd'); await addImage(page, '#ee3311');
    await page.evaluate(() => window.SoapyPanels.debug.undo.undo()); await settle(page);
    assert.deepEqual(await pixel(page), [32, 64, 221, 255]);
    await page.evaluate(() => {
      const media = window.SoapyPanels.media.gif; const load = media.loadImage;
      window.__originalLoad = load;
      media.loadImage = async function (...args) {
        await new Promise((resolve, reject) => { window.__releaseLoad = resolve; window.__rejectLoad = reject; });
        return load.apply(this, args);
      };
      window.__restore = window.SoapyPanels.debug.undo.redo();
    });
    await page.waitForFunction(() => !!window.__releaseLoad);
    for (let i = 0; i < 3; i++) assert.deepEqual(await pixel(page), [32, 64, 221, 255]);
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.pages.add()), false);
    await page.evaluate(async () => { window.__rejectLoad(new Error('Injected decode failure')); await window.__restore; });
    assert.deepEqual(await pixel(page), [32, 64, 221, 255]);
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.effects.getEntries().length), 1);
    await page.evaluate(async () => {
      window.SoapyPanels.media.gif.loadImage = window.__originalLoad;
      await window.SoapyPanels.debug.undo.redo();
    });
    await settle(page);
    assert.deepEqual(await pixel(page), [238, 51, 17, 255]);
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.effects.getEntries().length), 2);
    assert.deepEqual(s.errors, []);
  } finally { await closeTestApp(s); }
});

test('a failed render rolls back artwork and history, and save waits for the successful retry', { timeout: 60000 }, async () => {
  let s;
  try {
    s = await setup(); const { page } = s;
    await addImage(page, '#2040dd'); await addImage(page, '#ee3311');
    await page.evaluate(() => window.SoapyPanels.debug.undo.undo());
    await page.evaluate(async () => {
      const c = document.querySelector('#bgStage').getContext('2d');
      const clear = c.clearRect;
      window.__renderFailed = false;
      c.clearRect = function (...args) {
        if (!window.__renderFailed && window.SoapyPanels.debug.effects.getEntries().length === 2) {
          window.__renderFailed = true;
          throw new Error('Injected render failure');
        }
        return clear.apply(this, args);
      };
      await window.SoapyPanels.debug.undo.redo();
      c.clearRect = clear;
    });
    assert.equal(await page.evaluate(() => window.__renderFailed), true);
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.effects.getEntries().length), 1);
    assert.deepEqual(await pixel(page), [32, 64, 221, 255]);
    await page.evaluate(() => {
      const media = window.SoapyPanels.media.gif, load = media.loadImage;
      media.loadImage = async function (...args) {
        await new Promise(resolve => { window.__releaseLoad = resolve; });
        return load.apply(this, args);
      };
      window.__saved = null;
      window.showSaveFilePicker = async () => ({
        name: 'history.soapy', queryPermission: async () => 'granted',
        createWritable: async () => ({ write: async b => { window.__saved = JSON.parse(await b.text()); }, close: async () => {} }),
      });
      window.__restore = window.SoapyPanels.debug.undo.redo();
    });
    await page.waitForFunction(() => !!window.__releaseLoad);
    await page.evaluate(() => document.querySelector('#mi-save-as').click());
    assert.equal(await page.evaluate(() => window.__saved), null);
    await page.evaluate(async () => { window.__releaseLoad(); await window.__restore; });
    await page.waitForFunction(() => !!window.__saved);
    assert.equal(await page.evaluate(() => window.__saved.pages[0].bg.images.length), 2);
    assert.deepEqual(await pixel(page), [238, 51, 17, 255]);
    assert.deepEqual(s.errors, []);
  } finally { await closeTestApp(s); }
});

test('rulers draw during zoom without backing canvas resets and fit the tab layout', { timeout: 60000 }, async () => {
  let s;
  try {
    s = await setup(); const { page } = s;
    await settle(page);
    const result = await page.evaluate(async () => {
      const top = document.querySelector('#rulerTop');
      const left = document.querySelector('#rulerLeft');
      const context = top.getContext('2d'); const clear = context.clearRect;
      let draws = 0, resets = 0;
      context.clearRect = function (...args) { draws++; return clear.apply(this, args); };
      const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width');
      Object.defineProperty(top, 'width', { configurable: true, get() { return descriptor.get.call(this); }, set(v) { resets++; descriptor.set.call(this, v); } });
      for (let i = 0; i < 12; i++) {
        const z = document.querySelector('#zoom'); z.value = 40 + i * 3;
        z.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(requestAnimationFrame);
      }
      context.clearRect = clear; delete top.width;
      const wrap = document.querySelector('.canvas-wrap').getBoundingClientRect();
      return { draws, resets, overflow: left.getBoundingClientRect().bottom - wrap.bottom };
    });
    assert.equal(result.draws, 12);
    assert.equal(result.resets, 0);
    assert.ok(result.overflow <= 1 && result.overflow >= -2, JSON.stringify(result));
    await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 780));
    await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => {
      const r = document.querySelector('#rulerLeft').getBoundingClientRect();
      const w = document.querySelector('.canvas-wrap').getBoundingClientRect();
      return Math.abs(r.bottom - w.bottom) <= 2;
    }));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 780, deviceScaleFactor: 2, mobile: false });
    await page.waitForFunction(() => {
      const top = document.querySelector('#rulerTop');
      return devicePixelRatio === 2 && top.width === Math.round(parseFloat(top.style.width) * 2);
    });
    assert.equal(await page.evaluate(async () => {
      document.querySelector('#mi-toggle-rulers').click();
      const c = document.querySelector('#rulerTop').getContext('2d'), clear = c.clearRect;
      let draws = 0;
      c.clearRect = function (...args) { draws++; return clear.apply(this, args); };
      const z = document.querySelector('#zoom'); z.value = 90;
      z.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 250));
      c.clearRect = clear;
      document.querySelector('#mi-toggle-rulers').click();
      return draws;
    }), 0);
    await cdp.detach();
    assert.deepEqual(s.errors, []);
  } finally { await closeTestApp(s); }
});

test('filter undo prepares pixels before switching between DOM and canvas backgrounds', { timeout: 60000 }, async () => {
  let s;
  try {
    s = await setup(); const { page } = s;
    const { id } = await addImage(page, '#2040dd');
    const { selectEffect } = require('../support/filter-preview');
    await selectEffect(page, id, 'grayscale');
    await page.click('#btnImageEffectsApply');
    await page.evaluate(id => window.SoapyPanels.debug.effects.waitForIdle(id), id);
    const filtered = await pixel(page);
    assert.notDeepEqual(filtered, [32, 64, 221, 255]);
    await page.evaluate(() => window.SoapyPanels.debug.undo.undo());
    assert.deepEqual(await pixel(page), [32, 64, 221, 255]);
    await page.evaluate(() => window.SoapyPanels.debug.undo.redo());
    assert.deepEqual(await pixel(page), filtered);
    assert.deepEqual(s.errors, []);
  } finally { await closeTestApp(s); }
});

test('bubble history reuses GIF and video media and deleted media can be restored', { timeout: 90000 }, async () => {
  let s;
  try {
    s = await setup(); const { page } = s;
    const { makeGif, makeVideo } = require('../support/filter-preview');
    await page.evaluate(data => window.SoapyPanels.debug.gif.addDataUrlAsBackground(data, { id: 'history-gif', canvasWidth: 1280, canvasHeight: 720 }), makeGif(320, 180));
    const video = await makeVideo(page, 320, 180);
    await page.evaluate(data => window.SoapyPanels.debug.video.addDataUrlAsBackground(data, { id: 'history-video', canvasWidth: 1280, canvasHeight: 720 }), video);
    await page.evaluate(() => {
      const media = window.SoapyPanels.media.gif; const load = media.loadImage;
      window.__loads = 0;
      media.loadImage = function (...args) { window.__loads++; return load.apply(this, args); };
      document.querySelector('.add-bubble-option[data-bubble-type="speech"]').click();
    });
    await page.evaluate(async () => {
      await window.SoapyPanels.debug.undo.undo();
      await window.SoapyPanels.debug.undo.redo();
      await window.SoapyPanels.debug.undo.undo();
    });
    assert.equal(await page.evaluate(() => window.__loads), 0);
    // Undo the video import, then restore it from the session-owned source.
    await page.evaluate(() => window.SoapyPanels.debug.undo.undo());
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.video.getEntries().filter(e => e.mediaKind === 'video').length), 0);
    await page.evaluate(() => window.SoapyPanels.debug.undo.redo());
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.video.getEntries().filter(e => e.mediaKind === 'video').length), 1);
    assert.equal(await page.evaluate(async () => {
      const original = HTMLMediaElement.prototype.load;
      let loads = 0;
      HTMLMediaElement.prototype.load = function (...args) { loads++; return original.apply(this, args); };
      try {
        document.querySelector('.add-bubble-option[data-bubble-type="speech"]').click();
        await window.SoapyPanels.debug.undo.undo();
        await window.SoapyPanels.debug.undo.redo();
        return loads;
      } finally { HTMLMediaElement.prototype.load = original; }
    }), 0, 'a restored video is still reused by subsequent bubble history');
    assert.deepEqual(s.errors, []);
  } finally { await closeTestApp(s); }
});

test('canvas resizing is undoable without reloading unchanged artwork', { timeout: 60000 }, async () => {
  let s;
  try {
    s = await setup(); const { page } = s;
    await addImage(page, '#2040dd');
    await page.evaluate(() => {
      const width = document.querySelector('#bgWidth');
      width.value = 1600; width.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.effects.takeProjectSnapshot().bg.w), 1600);
    await page.evaluate(() => window.SoapyPanels.debug.undo.undo());
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.effects.takeProjectSnapshot().bg.w), 1280);
    assert.deepEqual(await pixel(page), [32, 64, 221, 255]);
    await page.evaluate(() => window.SoapyPanels.debug.undo.redo());
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.effects.takeProjectSnapshot().bg.w), 1600);
    assert.deepEqual(s.errors, []);
  } finally { await closeTestApp(s); }
});

test('painted canvases reuse unchanged background sources without preparing unused DOM images', { timeout: 60000 }, async () => {
  let s;
  try {
    s = await setup(); const { page } = s;
    await addImage(page, '#2040dd');
    await page.evaluate(async () => {
      const d = window.SoapyPanels.debug.effects.takeProjectSnapshot();
      d.bg.paintMask = { strokes: [{ size: 20, strength: 1, color: '#ff0000', points: [{ nx: 0.1, ny: 0.1 }, { nx: 0.2, ny: 0.2 }] }] };
      await window.SoapyPanels.debug.effects.restoreProject(d);
      document.querySelector('.add-bubble-option[data-bubble-type="speech"]').click();
    });
    const result = await page.evaluate(async () => {
      const decode = HTMLImageElement.prototype.decode;
      let decodes = 0;
      HTMLImageElement.prototype.decode = function (...args) { decodes++; return decode.apply(this, args); };
      try {
        await window.SoapyPanels.debug.undo.undo();
        return { decodes, bubbles: window.SoapyPanels.debug.undo.captureState().bubbles.length };
      } finally { HTMLImageElement.prototype.decode = decode; }
    });
    assert.deepEqual(result, { decodes: 0, bubbles: 0 });
    assert.deepEqual(await pixel(page), [32, 64, 221, 255]);
    assert.deepEqual(s.errors, []);
  } finally { await closeTestApp(s); }
});
