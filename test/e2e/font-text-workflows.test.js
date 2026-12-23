const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { withApp, templates, snapshot, selected, select, action, setValue, restore, applyHistory,
  saveReopen, exportPng, comparePixels, artifactDirectory, settle } = require('../support/editor-coverage');

test('font search, favorites, weight and bubble selection stay synchronized through save and restart', { timeout: 120000 }, async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-font-workflow-'));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  let favorites;
  await t.test('picker selection and project round-trip', async child => withApp(child, async session => {
    const { page } = session;
    const { speech } = await templates(page, ['speech']);
    const data = await snapshot(page);
    data.bg.w = 900; data.bg.h = 700;
    data.bubbles = [Object.assign(speech, { id: 'text-a', x: 100, y: 100, text: 'Café example', fontSize: 28, textBold: false }),
      Object.assign(structuredClone(speech), { id: 'text-b', x: 100, y: 350, font: 'Kalam, Arial, sans-serif' })];
    await restore(page, data); await select(page, 'text-a');
    await page.click('[data-modern-docker="text"]:visible');
    await page.waitForFunction(() => [...document.querySelector('#propFont').options].some(o => o.textContent === 'Changa'));
    await page.click('#fontPickerToggle');
    await page.locator('#fontPickerPanel .font-picker-search input[type="text"]').fill('Changa');
    const row = page.locator('#fontPickerPanel .font-picker-option').filter({ hasText: 'Changa' }).first();
    await row.locator('.font-picker-option-button').click();
    assert.match((await selected(page)).font, /Changa/);
    await page.evaluate(() => document.fonts.load('28px Changa'));
    await page.click('#fontPickerFavoriteToggle');
    favorites = await page.evaluate(() => JSON.parse(localStorage.getItem('sp.fontFavorites')));
    assert.ok(favorites.includes('family:changa'));
    await page.locator('#propFontWeight').selectOption('500');
    assert.equal((await selected(page)).fontWeight, '500');
    await select(page, 'text-b'); assert.match(await page.locator('#fontPickerLabel').innerText(), /Kalam/);
    await select(page, 'text-a'); assert.match(await page.locator('#fontPickerLabel').innerText(), /Changa/);
    assert.equal(await page.locator('#propFontWeight').inputValue(), '500');
    await page.evaluate(() => Promise.all([document.fonts.load('500 28px Changa'), document.fonts.load('28px Kalam')]));
    await settle(page);
    const before = await snapshot(page), png = await exportPng(page);
    await select(page, 'text-b');
    await comparePixels(await exportPng(page), png, artifactDirectory(t.name), 'font-selection-independent');
    await select(page, 'text-a');
    await saveReopen(session);
    assert.deepEqual((await snapshot(page)).bubbles, before.bubbles);
    await comparePixels(await exportPng(page), png, artifactDirectory(t.name), 'font-save-reopen');
  }, { profile }));
  await t.test('favorites survive restart', async child => withApp(child, async ({ page }) => {
    assert.ok(favorites, 'the first session must have saved favorites');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('sp.fontFavorites'))), favorites);
  }, { profile }));
});

test('export waits for local font readiness and stays stable after saving and reopening', { timeout: 60000 }, async t => {
  await withApp(t, async session => {
    const { page } = session;
    await templates(page, ['speech']);
    const reference = await exportPng(page);
    await page.evaluate(() => {
      const original = document.fonts.load.bind(document.fonts);
      window.fontGate = { calls: 0, done: false };
      const ready = new Promise(resolve => { window.fontGate.release = resolve; });
      document.fonts.load = (...args) => {
        window.fontGate.calls++;
        return ready.then(() => original(...args));
      };
      window.fontGate.restore = () => { document.fonts.load = original; };
      window.fontGate.export = window.SoapyPanels.debug.effects.exportImageDataUrl('png')
        .then(value => { window.fontGate.done = true; return value; });
    });
    await page.waitForFunction(() => window.fontGate.calls > 0);
    assert.equal(await page.evaluate(() => window.fontGate.done), false);
    await page.evaluate(async () => { window.fontGate.release(); await window.fontGate.export; window.fontGate.restore(); });
    await comparePixels(await exportPng(page), reference, artifactDirectory(t.name), 'delayed-font-export');
    await saveReopen(session);
    await comparePixels(await exportPng(page), reference, artifactDirectory(t.name), 'delayed-font-reopen');
  });
});

test('text editor cancellation, composition events, Unicode content and undo preserve layout and exports', { timeout: 90000 }, async t => {
  await withApp(t, async session => {
    const { page } = session;
    await templates(page, ['speech']);
    await page.click('[data-modern-docker="text"]:visible');
    const original = await selected(page);
    await action(page, '#btnOpenTextEditor');
    await page.locator('#textEditorInput').fill('discard this');
    await action(page, '#btnTextEditorCancel');
    assert.equal((await selected(page)).text, original.text);
    await action(page, '#btnOpenTextEditor');
    const text = 'Café e\u0301 👩‍👩‍👧‍👦\n日本語「文章」\nlongwordwithoutspaces';
    await page.locator('#textEditorInput').evaluate((el, text) => {
      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      el.value = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: text, isComposing: true }));
      el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: text }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }, text);
    await setValue(page, '#textEditorFontSize', 28);
    await action(page, '#btnTextEditorSave'); await settle(page);
    const edited = await selected(page);
    assert.equal(edited.text, text); assert.equal(edited.fontSize, 28);
    await applyHistory(page, 'undo'); assert.equal((await selected(page)).text, original.text);
    await applyHistory(page, 'redo'); assert.equal((await selected(page)).text, text);
    const png = await exportPng(page);
    await saveReopen(session);
    assert.equal((await snapshot(page)).bubbles[0].text, text);
    await comparePixels(await exportPng(page), png, artifactDirectory(t.name), 'unicode-save-reopen');
    await select(page, (await snapshot(page)).bubbles[0].id);
    await setValue(page, '#propFontSize', 36);
    assert.equal((await selected(page)).fontSize, 36);
  });
});

test('Electron text wrapping does not strand Japanese opening punctuation on a narrow line', { timeout: 60000 }, async t => {
  await withApp(t, async ({ page }) => {
    const lines = await page.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d'); c.font = '20px sans-serif';
      return window.SoapyPanels.text.wrapping.wrapLines(c, '「日本語」、文章。', c.measureText('日本語').width, 0, 0);
    });
    assert.equal(lines.join(''), '「日本語」、文章。');
    for (const line of lines) { assert.doesNotMatch(line, /「$/); assert.doesNotMatch(line, /^[」、。]/); }
  });
});

for (const mode of ['delayed', 'already loaded', 'failed', 'closed while loading']) {
  test(`font picker preserves interaction when coverage is ${mode}`, { timeout: 60000 }, async t => {
    await withApp(t, async ({ page }) => {
      await templates(page, ['speech']);
      await page.click('[data-modern-docker="text"]:visible');
      await page.waitForFunction(() => document.querySelector('#propFont').options.length > 5);
      await page.evaluate(mode => {
        const loader = window.SoapyPanels.fontCoverage;
        window.coverageTest = { calls: 0 };
        if (mode === 'already loaded') {
          window.localFontCoverageManifest = { version: 1, byFontId: {} };
          return;
        }
        delete window.localFontCoverageManifest;
        loader.ensureLoaded = () => {
          window.coverageTest.calls++;
          return new Promise((resolve, reject) => {
            window.coverageTest.finish = () => {
              if (mode === 'failed') reject(new Error('Simulated unavailable coverage'));
              else {
                window.localFontCoverageManifest = { version: 1, byFontId: {} };
                resolve(window.localFontCoverageManifest);
              }
            };
          });
        };
      }, mode);
      // Keyboard opening must focus the rebuilt search even with cached coverage.
      await page.locator('#fontPickerToggle').focus();
      await page.keyboard.press('ArrowDown');
      const search = page.locator('#fontPickerPanel .font-picker-search input[type="text"]');
      await page.waitForFunction(() => document.activeElement === document.querySelector('#fontPickerPanel input[type="text"]'));
      await search.fill('a');
      await settle(page);
      const before = await search.evaluate(el => {
        el.focus();
        el.setSelectionRange(0, 1, 'backward');
        const panel = document.querySelector('#fontPickerPanel');
        panel.scrollTop = 94;
        window.coverageTest.oldSearch = el;
        return { scroll: panel.scrollTop, value: el.value };
      });
      assert.ok(before.scroll > 0, 'exercise a genuinely scrolled font list');
      if (mode === 'closed while loading') await page.click('#fontPickerToggle');
      await page.evaluate(mode => {
        if (mode === 'already loaded') {
          // Exercise the shared refresh path after the cached-coverage opening.
          window.dispatchEvent(new Event('soapy:locale-change'));
        } else window.coverageTest.finish();
      }, mode);
      await settle(page);
      if (mode === 'closed while loading') {
        assert.equal(await page.locator('#fontPickerPanel').isVisible(), false);
        assert.equal(await search.evaluate(el => document.activeElement === el), false);
        await page.locator('#fontPickerToggle').focus();
        await page.keyboard.press('Enter');
        await settle(page);
        assert.equal(await search.evaluate(el => document.activeElement === el), true);
      } else {
        const after = await search.evaluate(el => ({
          value: el.value, start: el.selectionStart, end: el.selectionEnd,
          direction: el.selectionDirection, focused: document.activeElement === el,
          replaced: window.coverageTest.oldSearch !== el,
          scroll: document.querySelector('#fontPickerPanel').scrollTop,
        }));
        assert.deepEqual(after, { value: before.value, start: 0, end: 1, direction: 'backward',
          focused: true, replaced: true, scroll: before.scroll });
        // A collapsed caret survives the same refresh too.
        await search.evaluate(el => {
          el.setSelectionRange(0, 0);
          window.dispatchEvent(new Event('soapy:locale-change'));
        });
        await settle(page);
        assert.equal(await search.evaluate(el => el.selectionStart), 0);
        assert.equal(await search.evaluate(el => el.selectionEnd), 0);
      }
      if (mode === 'failed') {
        await page.click('#fontPickerToggle');
        await page.click('#fontPickerToggle');
        assert.equal(await page.evaluate(() => window.coverageTest.calls), 2, 'failed coverage can retry');
        await page.evaluate(() => window.coverageTest.finish());
        await settle(page);
      }
    });
  });
}

test('narrow Japanese bubble retains corrected wrapping and export after File Save/Open', { timeout: 90000 }, async t => {
  await withApp(t, async session => {
    const { page } = session;
    const { speech } = await templates(page, ['speech']);
    const data = await snapshot(page);
    const text = '「日本語」、文章。\n『「日本」』';
    data.bg.w = 700; data.bg.h = 700;
    data.bubbles = [Object.assign(speech, { id: 'japanese-wrap', x: 150, y: 150,
      w: 110, h: 350, text, fontSize: 28, font: 'sans-serif' })];
    await restore(page, data);
    await settle(page);
    const before = await snapshot(page), png = await exportPng(page);
    const checkWrapping = () => page.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d');
      c.font = '28px sans-serif';
      const api = window.SoapyPanels.text.wrapping;
      return [1, c.measureText('日本語').width].map(width => api.wrapLines(c, '「日本語」、文章。', width, 0, 0));
    });
    const lines = await checkWrapping();
    for (const sample of lines) {
      assert.equal(sample.join(''), '「日本語」、文章。');
      for (const line of sample) {
        assert.doesNotMatch(line, /「$/);
        assert.doesNotMatch(line, /^[」、。]/);
      }
    }
    await saveReopen(session);
    assert.deepEqual((await snapshot(page)).bubbles, before.bubbles);
    assert.deepEqual(await checkWrapping(), lines);
    await comparePixels(await exportPng(page), png, artifactDirectory(t.name), 'japanese-save-reopen');
  });
});
