const test = require('node:test');
const assert = require('node:assert/strict');
const { shapes, makeScene } = require('../support/shape-matrix');
const { withApp, templates, restore, snapshot, select, selected, action, setValue, applyHistory, settle, saveReopen } = require('../support/editor-coverage');

function assertIndependentGroup(original, copies) {
  assert.equal(copies.length, original.length);
  const oldIds = new Set(original.map(b => b.id)), newIds = new Set(copies.map(b => b.id));
  assert.equal(newIds.size, copies.length);
  for (let i = 0; i < copies.length; i++) {
    const b = copies[i];
    assert.ok(!oldIds.has(b.id));
    for (const key of ['rot', 'fill', 'fillA', 'fillGradient', 'strokeGradient']) assert.deepEqual(b[key], original[i][key], key);
    for (const id of b.mergedWith) assert.ok(newIds.has(id));
    for (const tail of b.tails) {
      assert.ok(!original.flatMap(b => b.tails).some(old => old.id === tail.id));
      if (tail.enabled && tail.endTargetId) assert.ok(newIds.has(tail.endTargetId), 'pasted connector must point inside the copy');
    }
  }
}

for (const topology of ['merged3', 'chain', 'cycle']) {
  test(`${topology}: duplicate, menu and keyboard copy/paste preserve gradients and remap links across pages`, { timeout: 120000 }, async t => {
    await withApp(t, async session => {
      const { page } = session;
      const catalog = await templates(page, shapes);
      await restore(page, makeScene(catalog, { topology, variant: 'current', tailStyle: 'connector', rotation: 45, appearance: 'radial', alpha: 0.5 }));
      const originals = (await snapshot(page)).bubbles;
      await select(page, originals[0].id);
      await action(page, '#btnDuplicate');
      let all = (await snapshot(page)).bubbles;
      assertIndependentGroup(originals, all.slice(originals.length));
      const duplicateId = (await selected(page)).id;
      await setValue(page, '#propW', 210);
      assert.deepEqual((await snapshot(page)).bubbles.slice(0, originals.length), originals);
      await applyHistory(page, 'undo');
      await applyHistory(page, 'undo'); assert.equal((await snapshot(page)).bubbles.length, originals.length);
      await applyHistory(page, 'redo'); assert.ok((await snapshot(page)).bubbles.some(b => b.id === duplicateId));
      await select(page, originals[0].id);
      await page.click('#menu-edit'); await page.click('#mi-copy');
      await page.click('#menu-edit'); await page.click('#mi-paste');
      all = (await snapshot(page)).bubbles;
      assertIndependentGroup(originals, all.slice(-originals.length));
      await applyHistory(page, 'undo');
      await select(page, originals[0].id);
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('Control+c');
      await page.evaluate(() => {
        const toggle = document.querySelector('#mi-toggle-pages');
        if (toggle.getAttribute('aria-pressed') !== 'true') toggle.click();
      });
      await page.click('#pageAdd');
      await page.waitForFunction(() => !window.SoapyPanels.debug.pages.inspect().busy);
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('Control+v'); await settle(page);
      assertIndependentGroup(originals, (await snapshot(page)).bubbles);
      await page.keyboard.press('Control+v'); await settle(page);
      const pasted = (await snapshot(page)).bubbles;
      assert.equal(new Set(pasted.map(b => b.id)).size, originals.length * 2);
      assertIndependentGroup(originals, pasted.slice(-originals.length));
      const allPages = await page.evaluate(() => window.SoapyPanels.debug.pages.capture());
      await saveReopen(session);
      assert.deepEqual(await page.evaluate(() => window.SoapyPanels.debug.pages.capture()), allPages);
    });
  });
}

test('merging, unmerging and deleting a duplicate leave original bubbles intact and are undoable', { timeout: 90000 }, async t => {
  await withApp(t, async ({ page }) => {
    const catalog = await templates(page, shapes);
    const scene = makeScene(catalog, { topology: 'merged2', tailStyle: 'regular', appearance: 'linear' });
    for (const b of scene.bubbles) b.mergedWith = [];
    await restore(page, scene); await select(page, 'a');
    await action(page, '#btnMerge2');
    let originals = (await snapshot(page)).bubbles;
    assert.deepEqual(originals[0].mergedWith, ['b']); assert.deepEqual(originals[1].mergedWith, ['a']);
    await applyHistory(page, 'undo'); assert.deepEqual((await snapshot(page)).bubbles[0].mergedWith, []);
    await applyHistory(page, 'redo'); originals = (await snapshot(page)).bubbles;
    await select(page, 'a'); await action(page, '#btnDuplicate');
    const duplicateId = (await selected(page)).id;
    await action(page, '#btnUnmerge');
    assert.deepEqual((await selected(page)).mergedWith, []);
    assert.deepEqual((await snapshot(page)).bubbles.slice(0, 2), originals);
    await applyHistory(page, 'undo');
    await select(page, duplicateId); await action(page, '#btnDelete');
    assert.ok(!(await snapshot(page)).bubbles.some(b => b.id === duplicateId));
    assert.deepEqual((await snapshot(page)).bubbles.slice(0, 2), originals);
    await applyHistory(page, 'undo'); assert.ok((await snapshot(page)).bubbles.some(b => b.id === duplicateId));
  });
});

test('typing a text size in the modal edits the numeric field without inserting digits into bubble text', { timeout: 60000 }, async t => {
  await withApp(t, async ({ page }) => {
    await templates(page, ['speech']); await action(page, '#btnOpenTextEditor');
    await page.locator('#textEditorInput').fill('Keep this text');
    await page.locator('#textEditorFontSize').fill('28');
    await action(page, '#btnTextEditorSave');
    assert.equal((await selected(page)).text, 'Keep this text');
    assert.equal((await selected(page)).fontSize, 28);
  });
});
