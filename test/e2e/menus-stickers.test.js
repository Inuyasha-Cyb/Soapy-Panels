const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { launchTestApp, dismissStartupOverlays, closeTestApp } = require('../support/electron-app');
async function setup() {
  const session = await launchTestApp({
    ...(process.env.SOAPY_MENU_STICKER_APP ? { executablePath: path.resolve(process.env.SOAPY_MENU_STICKER_APP) } : {}),
    args: process.env.SOAPY_TEST_SCALE_FACTOR ? [`--force-device-scale-factor=${process.env.SOAPY_TEST_SCALE_FACTOR}`] : [],
  });
  try {
    session.page.setDefaultTimeout(15000);
    await dismissStartupOverlays(session.page);
    await session.page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
    if (process.env.SOAPY_MENU_STICKER_APP) assert.deepEqual(await session.app.evaluate(({ app, BrowserWindow }) => ({
      packaged: app.isPackaged, noSandbox: app.commandLine.hasSwitch('no-sandbox'),
      sandbox: BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences().sandbox,
    })), { packaged: true, noSandbox: false, sandbox: true });
    return session;
  } catch (error) { await closeTestApp(session); throw error; }
}
async function screenshot(page, selector, name) {
  if (!process.env.SOAPY_MENU_STICKER_REPORT) return;
  await fs.mkdir(process.env.SOAPY_MENU_STICKER_REPORT, { recursive: true });
  await page.locator(selector).screenshot({ path: path.join(process.env.SOAPY_MENU_STICKER_REPORT, name + '.png') });
}
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

test('header menus use flat handwritten rows in every theme and remain keyboard accessible', { timeout: 90000 }, async () => {
  const session = await setup(), { page } = session;
  try {
    const themes = await page.evaluate(() => window.SoapyPanels.ui.themes.getThemes());
    for (const theme of themes) {
      await page.evaluate(theme => {
        const definitions = window.SoapyPanels.ui.themes.getThemes();
        for (const definition of definitions) document.body.classList.remove(definition.className);
        document.body.classList.add(theme.className);
        document.body.classList.toggle('theme-dark', theme.mode === 'dark');
      }, theme);
      for (const menu of ['file', 'edit', 'view', 'help']) {
        const trigger = page.locator('#menu-' + menu);
        await trigger.focus();
        await page.keyboard.press('ArrowDown');
        assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
        const styles = await page.locator('#dropdown-' + menu + ' .mi:visible').first().evaluate(el => {
          const s = getComputedStyle(el);
          return { image: s.backgroundImage, font: s.fontFamily, height: el.getBoundingClientRect().height, shadow: s.boxShadow };
        });
        assert.equal(styles.image, 'none'); assert.equal(styles.shadow, 'none');
        assert.match(styles.font, /Kalam/); assert.ok(styles.height >= 34);
        assert.equal(await page.evaluate(id => document.getElementById(id).contains(document.activeElement), 'dropdown-' + menu), true);
        await page.keyboard.press('End'); await page.keyboard.press('Home');
        assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid');
        if (menu === 'file' && ['studio', 'graphite', 'light', 'dark'].includes(theme.id)) {
          await screenshot(page, '#dropdown-file', 'menu-' + theme.id);
        }
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#dropdown-' + menu).isVisible(), false);
        assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
      }
    }
    await page.evaluate(() => window.SoapyPanels.i18n.setLocale('de'));
    await page.setViewportSize({ width: 760, height: 720 });
    await page.click('#menuToggle');
    await page.click('#menu-help');
    await page.locator('#alignmentGuidesMenu summary').click();
    await page.locator('[data-alignment-mode]').first().focus();
    await page.keyboard.press('ArrowDown');
    const overflow = await page.locator('#dropdown-help').evaluate(el => el.scrollWidth > el.clientWidth + 1);
    assert.equal(overflow, false, 'Translated menu must fit the mobile drawer');
    await screenshot(page, '#menuDrawer', 'menu-narrow-german');
    await page.keyboard.press('Escape');
    assert.deepEqual(session.errors, []);
  } finally { await closeTestApp(session); }
});

test('sticker downsampling preserves averaged detail and transparent edges without poisoning larger previews', { timeout: 90000 }, async () => {
  const session = await setup(), { page } = session;
  try {
    const result = await page.evaluate(() => {
      const policy = window.SoapyPanels.images.stickerPreview;
      const cache = policy.createCache();
      const source = document.createElement('canvas'); source.width = source.height = 512;
      const ctx = source.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = '#000'; for (let x = 0; x < 512; x += 7) ctx.fillRect(x, 0, 3, 512);
      const original = ctx.getImageData(0, 0, 512, 512).data;
      const errors = [];
      for (const width of [8, 16, 32, 64]) {
        const reduced = cache.select('stripes', source, 1, width / 512);
        const pixels = reduced.getContext('2d').getImageData(0, 0, width, width).data;
        const block = 512 / width;
        let error = 0;
        for (let x = 0; x < width; x++) {
          let expected = 0;
          for (let i = 0; i < block; i++) expected += original[(x * block + i) * 4];
          error += Math.abs(pixels[x * 4] - expected / block);
        }
        errors.push(error / width);
      }
      const enlargedOriginal = cache.select('stripes', source, 1, 2) === source;
      ctx.clearRect(0, 0, 512, 512);
      ctx.fillStyle = '#ff0000'; ctx.beginPath(); ctx.arc(256, 256, 220, 0, 2 * Math.PI); ctx.fill();
      const circle = cache.select('stripes', source, 2, 24 / 512);
      const p = circle.getContext('2d').getImageData(0, 0, circle.width, circle.height).data;
      let edgePixels = 0, fringe = 0;
      for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 0 && p[i + 3] < 255) {
        edgePixels++; if (p[i] < 250 || p[i + 1] || p[i + 2]) fringe++;
      }
      const retained = cache.inspect(); cache.clear();
      return { errors, enlargedOriginal, edgePixels, fringe, retained, released: cache.inspect() };
    });
    assert.ok(result.errors.every(error => error < 3), JSON.stringify(result));
    assert.equal(result.enlargedOriginal, true);
    assert.ok(result.edgePixels > 0); assert.equal(result.fringe, 0);
    assert.ok(result.retained.bytes <= result.retained.budget);
    assert.equal(result.released.bytes, 0);
    assert.deepEqual(session.errors, []);
  } finally { await closeTestApp(session); }
});

test('real canvas stickers stay smooth through resize, undo, zoom, save/reopen and export', { timeout: 120000 }, async () => {
  const session = await setup(), { page } = session;
  try {
    await page.evaluate(async () => {
      const image = document.createElement('canvas'); image.width = image.height = 512;
      const c = image.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, 512, 512);
      c.fillStyle = '#000'; for (let x = 0; x < 512; x += 7) c.fillRect(x, 0, 3, 512);
      await window.SoapyPanels.debug.effects.addDataUrlAsBackground(image.toDataURL(), {
        id: 'tiny-sticker', reset: true, isSticker: true, width: 16, height: 16,
        x: 64, y: 64, canvasWidth: 512, canvasHeight: 512,
      });
    });
    await settle(page);
    const error = await page.evaluate(() => {
      const pixels = document.querySelector('#bgStage').getContext('2d').getImageData(64, 70, 16, 1).data;
      let error = 0;
      for (let x = 0; x < 16; x++) {
        let expected = 0;
        for (let i = x * 32; i < (x + 1) * 32; i++) expected += i % 7 < 3 ? 0 : 255;
        error += Math.abs(pixels[x * 4] - expected / 32);
      }
      return error / 16;
    });
    assert.ok(error < 3, `Actual canvas aliasing error: ${error}`);
    const hint = page.locator('#dropHint .drop-message > .drop-close-button');
    if (await hint.isVisible()) await hint.click();
    await screenshot(page, '#stage', 'tiny-sticker-canvas');
    const snapshot = () => page.evaluate(() => window.SoapyPanels.debug.effects.takeProjectSnapshot());
    const original = await snapshot();
    // Resize through the actual bottom-right canvas handle, preserving source pixels.
    const box = await page.locator('#stage').boundingBox();
    const scale = box.width / 512;
    await page.mouse.move(box.x + 84 * scale, box.y + 84 * scale);
    await page.mouse.down();
    await page.mouse.move(box.x + 196 * scale, box.y + 196 * scale, { steps: 10 });
    await page.mouse.up();
    await page.waitForFunction(() => window.SoapyPanels.debug.effects.takeProjectSnapshot().bg.images[0].width > 100);
    const enlarged = await snapshot();
    assert.equal(enlarged.bg.images[0].src, original.bg.images[0].src);
    await page.evaluate(() => window.SoapyPanels.debug.undo.undo());
    await page.waitForFunction(() => window.SoapyPanels.debug.effects.takeProjectSnapshot().bg.images[0]?.width === 16);
    await page.evaluate(() => window.SoapyPanels.debug.undo.redo());
    await page.waitForFunction(() => window.SoapyPanels.debug.effects.takeProjectSnapshot().bg.images[0]?.width > 100);
    for (const zoom of [25, 100, 200]) {
      await page.locator('#zoom').evaluate((el, value) => {
        el.value = String(value); el.dispatchEvent(new Event('input', { bubbles: true }));
      }, zoom);
      await settle(page);
      assert.equal((await snapshot()).bg.images[0].src, original.bg.images[0].src);
    }
    await page.locator('#zoom').evaluate(el => { el.value = '100'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    const savedPath = path.join(session.profile, 'stickers.soapy');
    await page.exposeFunction('saveStickerProject', text => fs.writeFile(savedPath, text));
    await page.evaluate(() => {
      window.showSaveFilePicker = async () => ({ name: 'stickers.soapy', queryPermission: async () => 'granted',
        createWritable: async () => ({ write: async blob => window.saveStickerProject(await blob.text()), close: async () => {} }) });
      document.querySelector('#mi-save-as').click();
    });
    await page.waitForFunction(() => !window.SoapyPanels.debug.video.getProjectSafetyState().hasUnsavedChanges);
    const saved = JSON.parse(await fs.readFile(savedPath, 'utf8'));
    assert.equal(saved.pages[0].bg.images[0].src, original.bg.images[0].src);
    await page.evaluate(data => window.SoapyPanels.debug.effects.restoreProject(data), saved);
    assert.equal((await snapshot()).bg.images[0].src, original.bg.images[0].src);
    // Rotate/flip and use a filtered sticker: neither path may reuse stale pixels.
    const transformed = structuredClone(saved);
    transformed.pages[0].bg.images[0].rot = 25; transformed.pages[0].bg.images[0].flipX = true;
    await page.evaluate(data => window.SoapyPanels.debug.effects.restoreProject(data), transformed);
    await page.evaluate(() => window.SoapyPanels.debug.effects.openEditor('tiny-sticker'));
    await page.click('#imageEffectModeToggle');
    await page.click('#imageEffectModeMenu [data-value="grayscale"]');
    await page.waitForFunction(() => document.querySelector('#imageEffectsStatus').dataset.state === 'success');
    await page.click('#btnImageEffectsApply');
    await settle(page);
    assert.equal((await snapshot()).bg.images[0].colorEffect.type, 'grayscale');
    for (const format of ['png', 'jpg']) {
      const dimensions = await page.evaluate(async format => {
        const url = await window.SoapyPanels.debug.effects.exportImageDataUrl(format);
        const image = new Image(); image.src = typeof url === 'string' ? url : url.dataUrl; await image.decode();
        return { width: image.naturalWidth, height: image.naturalHeight };
      }, format);
      assert.deepEqual(dimensions, { width: 512, height: 512 });
    }
    const masked = structuredClone(original);
    masked.bg.images[0].width = masked.bg.images[0].height = 64;
    masked.bg.images[0].paintMask = { strokes: [{ size: 0.12, strength: 1, color: '#ff0000', points: [{ nx: 0.25, ny: 0.25 }] }] };
    masked.bg.images[0].eraseMask = { strokes: [{ size: 0.12, strength: 1, points: [{ nx: 0.75, ny: 0.75 }] }] };
    await page.evaluate(data => window.SoapyPanels.debug.effects.restoreProject(data), masked);
    await settle(page);
    const maskPixels = await page.evaluate(async () => ({
      painted: Array.from(document.querySelector('#bgStage').getContext('2d').getImageData(80, 80, 1, 1).data),
      erased: Array.from(document.querySelector('#bgStage').getContext('2d').getImageData(112, 112, 1, 1).data),
      exportedPaint: await window.SoapyPanels.debug.effects.getExportPixel(80, 80),
      exportedErase: await window.SoapyPanels.debug.effects.getExportPixel(112, 112),
    }));
    assert.deepEqual(maskPixels.painted, [255, 0, 0, 255]);
    assert.equal(maskPixels.erased[3], 0);
    assert.deepEqual(maskPixels.exportedPaint, maskPixels.painted);
    assert.equal(maskPixels.exportedErase[3], 0);
    const cache = await page.evaluate(() => window.SoapyPanels.debug.effects.inspectStickerPreviews());
    assert.ok(cache.bytes <= cache.budget);
    await page.click('#menu-file'); await page.click('#mi-new');
    if (await page.locator('[data-project-safety-continue]').isVisible()) await page.click('[data-project-safety-continue]');
    await page.waitForFunction(() => window.SoapyPanels.debug.effects.takeProjectSnapshot().bg.images.length === 0);
    assert.equal(await page.evaluate(() => window.SoapyPanels.debug.effects.inspectStickerPreviews().bytes), 0);
    assert.deepEqual(session.errors, []);
  } finally { await closeTestApp(session); }
});
