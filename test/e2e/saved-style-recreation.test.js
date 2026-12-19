const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { gradient } = require('../support/bubble-fixtures');
const { withApp, templates, snapshot, selected, select, action, setValue, restore, applyHistory,
  saveReopen, saveProjectFile, exportPng, comparePixels, artifactDirectory, semanticSnapshot, settle } = require('../support/editor-coverage');

async function recreate(page, id) {
  await page.locator(`[data-style-id="${id}"]`).evaluate(el => el.click());
  await settle(page);
}

for (const style of ['regular', 'wavy', 'cloud', 'connector']) {
  test(`saved ${style} bubble recreates gradients and multiple tails independently and survives save/reopen`, { timeout: 90000 }, async t => {
    await withApp(t, async session => {
      const { page } = session;
      const { speech } = await templates(page, ['speech']);
      const data = await snapshot(page);
      Object.assign(speech, { id: 'original', x: 300, y: 180, w: 240, h: 160, text: '', rot: 35,
        fillGradient: gradient('radial'), strokeGradient: gradient(), fillA: 0.65, strokeW: 6 });
      Object.assign(speech.tail, { style, connectorSolo: style === 'connector', endTargetId: null, id: 'first-tail' });
      const second = structuredClone(speech.tail);
      Object.assign(second, { id: 'active-tail', lx: -100, ly: 170 });
      speech.tails = [speech.tail, second]; speech.tail = second; speech.activeTailId = second.id;
      data.bg.w = 1000; data.bg.h = 800; data.bg.opacity = 0; data.bubbles = [speech]; data.savedStyles = [];
      await restore(page, data); await select(page, 'original');
      const original = await selected(page);
      const beforePixels = await exportPng(page);
      await setValue(page, '#savedStyleName', `Café ${style} 日本`);
      await action(page, '#btnSaveStyle');
      const savedStyle = (await snapshot(page)).savedStyles.at(-1);
      assert.equal(savedStyle.name, `Café ${style} 日本`);
      await recreate(page, savedStyle.id);
      const copy = await selected(page);
      assert.notEqual(copy.id, original.id);
      for (const key of ['type', 'rot', 'font', 'fontSize', 'fillA', 'fillGradient', 'strokeGradient', 'strokeW']) {
        assert.deepEqual(copy[key], original[key], key);
      }
      assert.equal(copy.tails.length, 2); assert.equal(copy.activeTailId, copy.tails[1].id);
      assert.ok(copy.tails.every(tail => !original.tails.some(old => old.id === tail.id)));
      assert.ok(copy.tails.every(tail => tail.endTargetId == null));
      assert.deepEqual(copy.mergedWith, []);
      const count = (await snapshot(page)).bubbles.length;
      await applyHistory(page, 'undo'); assert.equal((await snapshot(page)).bubbles.length, count - 1);
      await applyHistory(page, 'redo'); assert.equal((await snapshot(page)).bubbles.length, count);
      await select(page, copy.id);
      await setValue(page, '#propW', 350);
      assert.equal((await snapshot(page)).bubbles.find(b => b.id === original.id).w, original.w);
      assert.equal((await snapshot(page)).savedStyles.at(-1).bubble.w, original.w);
      await applyHistory(page, 'undo');
      const before = await snapshot(page);
      await saveReopen(session);
      const reopened = await snapshot(page);
      assert.deepEqual(reopened.savedStyles, before.savedStyles);
      assert.deepEqual(semanticSnapshot(reopened.bubbles), semanticSnapshot(before.bubbles));
      // Compare recreated artwork at the original position, excluding IDs and selection handles.
      const isolated = structuredClone(reopened);
      isolated.bubbles = [Object.assign(structuredClone(copy), { x: original.x, y: original.y })];
      await restore(page, isolated);
      await comparePixels(await exportPng(page), beforePixels, artifactDirectory(t.name), 'recreated-style');
    });
  });
}

test('valid style codes, duplicate Unicode names, invalid versions and deletion persist across restart', { timeout: 120000 }, async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-style-restart-'));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  let expected;
  await withApp(t, async ({ page }) => {
    await templates(page, ['speech']);
    await setValue(page, '#savedStyleName', 'Café 日本'); await action(page, '#btnSaveStyle');
    await setValue(page, '#savedStylesCodeSelect', (await snapshot(page)).savedStyles[0].id);
    await action(page, '#btnExportStyleCode');
    const code = await page.locator('#styleCodeText').inputValue();
    assert.match(code, /^SPSTYLE:1:/);
    const payload = JSON.parse(Buffer.from(code.split(':').slice(2).join(':'), 'base64').toString('utf8'));
    assert.equal(payload.name, 'Café 日本'); assert.equal(payload.v, 1);
    await page.keyboard.press('Escape');
    for (const raw of [code, JSON.stringify(payload)]) {
      await action(page, '#btnImportStyleCode'); await page.locator('#styleCodeText').fill(raw);
      await action(page, '#btnStyleCodeApply'); await page.keyboard.press('Escape');
      const imported = (await snapshot(page)).savedStyles;
      await applyHistory(page, 'undo');
      assert.deepEqual((await snapshot(page)).savedStyles, imported.slice(0, -1));
      await applyHistory(page, 'redo');
      assert.deepEqual((await snapshot(page)).savedStyles, imported);
    }
    let styles = (await snapshot(page)).savedStyles;
    assert.equal(styles.length, 3); assert.equal(new Set(styles.map(s => s.name)).size, 3);
    for (const invalid of ['', 'SPSTYLE:99:e30=', 'SPSTYLE:1:not-base64', JSON.stringify({ type: 'sp-style', v: 1 })]) {
      await action(page, '#btnImportStyleCode'); await page.locator('#styleCodeText').fill(invalid);
      await action(page, '#btnStyleCodeApply');
      assert.equal(await page.locator('#styleCodeError').isVisible(), true);
      assert.deepEqual((await snapshot(page)).savedStyles, styles);
      await page.keyboard.press('Escape');
    }
    await setValue(page, '#savedStylesCodeSelect', styles.at(-1).id);
    await action(page, '#btnDeleteStyle');
    assert.equal((await snapshot(page)).savedStyles.length, 2);
    styles = (await snapshot(page)).savedStyles;
    expected = styles.map(s => ({ name: s.name, bubble: s.bubble }));
  }, { profile });
  await withApp(t, async ({ page }) => {
    const styles = (await snapshot(page)).savedStyles;
    assert.deepEqual(styles.map(s => ({ name: s.name, bubble: s.bubble })), expected);
    await recreate(page, styles[0].id);
    assert.equal((await snapshot(page)).bubbles.length, 1);
    await setValue(page, '#savedStyleName', ''); await action(page, '#btnSaveStyle');
    assert.ok((await snapshot(page)).savedStyles.at(-1).name.trim());
  }, { profile });
});

test('saved-style deletion is restored by project undo and removed again by redo', { timeout: 60000 }, async t => {
  await withApp(t, async ({ page }) => {
    await templates(page, ['speech']);
    await setValue(page, '#savedStyleName', 'Undo this style');
    await action(page, '#btnSaveStyle');
    const before = (await snapshot(page)).savedStyles;
    await setValue(page, '#savedStylesCodeSelect', before[0].id);
    await action(page, '#btnDeleteStyle');
    assert.equal((await snapshot(page)).savedStyles.length, 0);
    await page.evaluate(() => document.activeElement?.blur());
    await applyHistory(page, 'undo');
    assert.deepEqual((await snapshot(page)).savedStyles, before);
    await applyHistory(page, 'redo');
    assert.equal((await snapshot(page)).savedStyles.length, 0);
  });
});

test('saved-style undo preserves ordering, storage, dirty state and File Save/Open through restart', { timeout: 120000 }, async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-style-undo-'));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  let expected;
  await withApp(t, async session => {
    const { page } = session;
    await templates(page, ['speech']);
    for (const name of ['First', 'Café 日本', 'Last']) {
      await setValue(page, '#savedStyleName', name); await action(page, '#btnSaveStyle');
    }
    expected = (await snapshot(page)).savedStyles;
    // Saving a style itself is a single reversible action.
    await applyHistory(page, 'undo');
    assert.deepEqual((await snapshot(page)).savedStyles, expected.slice(0, -1));
    await applyHistory(page, 'redo');
    assert.deepEqual((await snapshot(page)).savedStyles, expected);
    await saveProjectFile(session, { saveAs: true });
    const dirty = () => page.evaluate(() => window.SoapyPanels.debug.video.getProjectSafetyState().hasUnsavedChanges);
    assert.equal(await dirty(), false);
    await setValue(page, '#savedStylesCodeSelect', expected[1].id);
    await action(page, '#btnDeleteStyle');
    assert.equal(await dirty(), true);
    for (const command of ['undo', 'redo', 'undo']) {
      await applyHistory(page, command);
      const wanted = command === 'undo' ? expected : [expected[0], expected[2]];
      assert.deepEqual((await snapshot(page)).savedStyles, wanted);
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('sp.savedStyles'))), wanted);
      assert.equal(await dirty(), command === 'redo');
      assert.deepEqual(await page.locator('#savedStylesCodeSelect option').evaluateAll(options =>
        options.map(option => option.value).filter(Boolean)), wanted.map(entry => entry.id));
      assert.equal(await page.locator(`[data-style-id="${expected[1].id}"]`).count(), command === 'undo' ? 1 : 0);
    }
    await saveReopen(session);
    assert.deepEqual((await snapshot(page)).savedStyles, expected);
  }, { profile });
  await withApp(t, async ({ page }) => {
    assert.deepEqual((await snapshot(page)).savedStyles, expected);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('sp.savedStyles'))), expected);
  }, { profile });
});

test('style undo stays on its page and preserves other-page styles and artwork', { timeout: 90000 }, async t => {
  await withApp(t, async ({ page }) => {
    await templates(page, ['speech']);
    await setValue(page, '#savedStyleName', 'Shared original'); await action(page, '#btnSaveStyle');
    const original = await snapshot(page), entry = original.savedStyles[0];
    await page.evaluate(async data => {
      await window.SoapyPanels.debug.pages.restore({ version: 2, activePageId: 'page-a', savedStyles: data.savedStyles,
        pages: [{ id: 'page-a', name: 'A', bg: data.bg, bubbles: data.bubbles },
          { id: 'page-b', name: 'B', bg: structuredClone(data.bg), bubbles: [] }] });
    }, original);
    await settle(page);
    const artworkA = (await snapshot(page)).bubbles;
    await setValue(page, '#savedStylesCodeSelect', entry.id); await action(page, '#btnDeleteStyle');
    await page.evaluate(() => window.SoapyPanels.debug.pages.activate('page-b'));
    await templates(page, ['speech']);
    await setValue(page, '#savedStyleName', 'Made on B'); await action(page, '#btnSaveStyle');
    const fromB = (await snapshot(page)).savedStyles[0];
    const beforeX = (await selected(page)).x;
    await setValue(page, '#propX', beforeX + 80);
    const artworkB = (await snapshot(page)).bubbles;
    await page.evaluate(() => window.SoapyPanels.debug.pages.activate('page-a'));
    await applyHistory(page, 'undo');
    assert.deepEqual((await snapshot(page)).savedStyles, [entry, fromB]);
    await applyHistory(page, 'redo');
    assert.deepEqual((await snapshot(page)).savedStyles, [fromB]);
    await applyHistory(page, 'undo');
    await page.evaluate(() => window.SoapyPanels.debug.pages.activate('page-b'));
    assert.deepEqual((await snapshot(page)).bubbles, artworkB);
    await applyHistory(page, 'undo');
    assert.equal((await selected(page)).x, beforeX);
    assert.deepEqual((await snapshot(page)).savedStyles, [entry, fromB]);
    await applyHistory(page, 'undo');
    assert.deepEqual((await snapshot(page)).savedStyles, [entry]);
    // A new action abandons only page B's redo branch.
    await setValue(page, '#savedStyleName', 'B replacement'); await action(page, '#btnSaveStyle');
    const branched = (await snapshot(page)).savedStyles;
    await applyHistory(page, 'redo');
    assert.deepEqual((await snapshot(page)).savedStyles, branched);
    await page.evaluate(() => window.SoapyPanels.debug.pages.activate('page-a'));
    assert.deepEqual((await snapshot(page)).bubbles, artworkA);
    assert.deepEqual((await snapshot(page)).savedStyles, branched);
  });
});

test('a failed saved-style restore leaves storage and history retryable', { timeout: 90000 }, async t => {
  await withApp(t, async ({ page }) => {
    await templates(page, ['speech']);
    await setValue(page, '#savedStyleName', 'Restore atomically'); await action(page, '#btnSaveStyle');
    const before = await snapshot(page);
    await setValue(page, '#savedStylesCodeSelect', before.savedStyles[0].id); await action(page, '#btnDeleteStyle');
    const pixels = await exportPng(page);
    await page.evaluate(async () => {
      const prototype = CanvasRenderingContext2D.prototype;
      const clear = prototype.clearRect;
      window.styleHistoryFailureInjected = false;
      prototype.clearRect = function (...args) {
        if (!window.styleHistoryFailureInjected && window.SoapyPanels.debug.effects.takeProjectSnapshot().savedStyles.length) {
          window.styleHistoryFailureInjected = true;
          throw new Error('Injected saved-style history render failure');
        }
        return clear.apply(this, args);
      };
      try { await window.SoapyPanels.debug.undo.undo(); }
      finally { prototype.clearRect = clear; }
    });
    assert.equal(await page.evaluate(() => window.styleHistoryFailureInjected), true);
    assert.deepEqual((await snapshot(page)).savedStyles, []);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('sp.savedStyles'))), []);
    assert.deepEqual((await snapshot(page)).bubbles, before.bubbles);
    await comparePixels(await exportPng(page), pixels, artifactDirectory(t.name), 'style-rollback');
    await applyHistory(page, 'undo');
    assert.deepEqual((await snapshot(page)).savedStyles, before.savedStyles);
    await applyHistory(page, 'redo');
    assert.deepEqual((await snapshot(page)).savedStyles, []);
  });
});
