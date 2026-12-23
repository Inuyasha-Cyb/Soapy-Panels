const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch');
const { makeScene } = require('../support/shape-matrix');
const { withApp, templates, restore, snapshot, select, setValue, settle, exportPng,
  comparePixels, artifactDirectory, saveProjectFile, openProjectFile } = require('../support/editor-coverage');

const cases = [
  { name: 'speech triples with half opacity', shape: 'speech', topology: 'merged3', rotation: 180,
    appearance: 'matching', alpha: 0.5, outline: 'broken', zoom: 100, bend: 30 },
  { name: 'wavy triples with a linear gradient', shape: 'wavy', topology: 'merged3', rotation: 135,
    appearance: 'linear', alpha: 0.5, outline: 'solid', zoom: 100, bend: 30 },
  { name: 'wavy pairs with contrasting colors', shape: 'wavy', topology: 'merged2', rotation: 135,
    appearance: 'contrasting', alpha: 1, outline: 'broken', zoom: 200, bend: 0 },
  { name: 'square pairs with a radial gradient', shape: 'square', topology: 'merged2', rotation: 225,
    appearance: 'radial', alpha: 0.5, outline: 'double', zoom: 50, bend: 0 },
].map(row => ({ ...row, variant: 'current', tailStyle: 'connector' }));

async function capture(page, zoom) {
  await setValue(page, '#zoom', zoom);
  await page.mouse.move(0, 0);
  await settle(page);
  const stage = PNG.sync.read(Buffer.from((await page.locator('#stage').evaluate(canvas => canvas.toDataURL('image/png'))).split(',')[1], 'base64'));
  return { data: await snapshot(page), stage, png: await exportPng(page) };
}

async function retain(dir, label, captured) {
  await fs.mkdir(dir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(dir, `${label}.json`), JSON.stringify(captured.data, null, 2)),
    fs.writeFile(path.join(dir, `${label}.png`), PNG.sync.write(captured.png)),
    fs.writeFile(path.join(dir, `${label}-stage.png`), PNG.sync.write(captured.stage)),
  ]);
}

async function matches(page, expected, settings, dir, label) {
  const actual = await capture(page, settings.zoom);
  await retain(dir, label, actual);
  assert.deepEqual(actual.data, expected.data, `${label}: persisted artwork`);
  await comparePixels(actual.png, expected.png, dir, `${label}-export`);
  await comparePixels(actual.stage, expected.stage, dir, `${label}-stage`);
}

function assertSpeechSeams(png, alpha) {
  // Both positions are inside overlapping bodies, at internal connector bases.
  // Text-only passes must not repaint these seams or double their opacity.
  for (const x of [348, 438]) for (const y of [350, 360, 370]) {
    const pixel = [...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4)];
    assert.ok(Math.abs(pixel[3] - Math.round(alpha * 255)) <= 2, `seam ${x},${y}: alpha ${pixel}`);
    assert.ok(pixel[0] > 245 && pixel[1] < 10 && pixel[2] < 10, `seam ${x},${y}: red fill ${pixel}`);
  }
}

for (const settings of cases) {
  test(`${settings.name}: restore, File Save/Open, edited save and restart preserve rendering`, { timeout: 120000 }, async t => {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-render-restore-'));
    t.after(() => fs.rm(profile, { recursive: true, force: true }));
    const dir = artifactDirectory(t.name);
    let edited, filename;
    await withApp(t, async session => {
      const { page } = session;
      const catalog = await templates(page, [settings.shape]);
      await restore(page, makeScene(catalog, settings));
      const original = await capture(page, settings.zoom);
      await retain(dir, 'before', original);
      if (settings.shape === 'speech') assertSpeechSeams(original.png, settings.alpha);
      for (let cycle = 1; cycle <= 2; cycle++) {
        await restore(page, original.data);
        await matches(page, original, settings, dir, `restore-${cycle}`);
      }
      const saved = await saveProjectFile(session);
      filename = saved.filename;
      await fs.copyFile(filename, path.join(dir, 'original.soapy'));
      await matches(page, original, settings, dir, 'after-save');
      await openProjectFile(session, filename);
      await matches(page, original, settings, dir, 'after-open');

      await select(page, original.data.bubbles[0].id);
      await setValue(page, '#propFillA', 75);
      edited = await capture(page, settings.zoom);
      assert.equal(edited.data.bubbles[0].fillA, 0.75);
      assert.ok(pixelmatch(original.png.data, edited.png.data, null, original.png.width, original.png.height,
        { threshold: 0.1, includeAA: false }) > 0, 'the appearance edit must change the artwork');
      if (settings.shape === 'speech') assertSpeechSeams(edited.png, 0.75);
      await retain(dir, 'edited', edited);
      await saveProjectFile(session);
      // A second Save uses the already established destination, without another picker.
      await saveProjectFile(session, { expectExistingHandle: true });
      await fs.copyFile(filename, path.join(dir, 'edited.soapy'));
      await matches(page, edited, settings, dir, 'after-edited-save');
      await openProjectFile(session, filename);
      await matches(page, edited, settings, dir, 'after-edited-open');
    }, { profile });
    await withApp(t, async session => {
      await openProjectFile(session, filename, { newProject: false });
      await matches(session.page, edited, settings, dir, 'after-restart');
    }, { profile });
  });
}

test('multipage File Save/Open and restart preserve all four connector scenes when switching pages', { timeout: 180000 }, async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-render-pages-'));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  const dir = artifactDirectory(t.name), expected = [];
  let filename, savedPages;
  async function activate(page, index) {
    const id = `restore-page-${index}`;
    await page.evaluate(() => { const pages = window.SoapyPanels.debug.pages; pages.showNavigator(true); pages.presentation('sidebar'); });
    await page.locator(`#pageTabs [role="tab"][data-page-id="${id}"]`).click();
    await page.waitForFunction(id => window.SoapyPanels.debug.pages.inspect().activeId === id &&
      !window.SoapyPanels.debug.pages.inspect().busy, id);
    await settle(page);
  }
  async function checkPages(page, label) {
    for (const index of [3, 1, 0, 2, 3]) {
      await activate(page, index);
      await matches(page, expected[index], cases[index], dir, `${label}-page-${index}`);
    }
    const captured = await page.evaluate(() => window.SoapyPanels.debug.pages.capture());
    assert.deepEqual(captured.pages, savedPages.pages);
  }
  await withApp(t, async session => {
    const { page } = session;
    const catalog = await templates(page, ['speech', 'wavy', 'square']);
    const pages = [];
    for (const [i, settings] of cases.entries()) {
      // Normalize each authored scene through the normal loader before arranging
      // it into pages; inactive pages can otherwise retain legacy fixture defaults.
      await restore(page, makeScene(catalog, settings));
      const scene = await snapshot(page);
      const id = value => `page-${i}-${value}`;
      for (const bubble of scene.bubbles) {
        bubble.id = id(bubble.id);
        bubble.mergedWith = bubble.mergedWith.map(id);
        bubble.activeTailId = id(bubble.activeTailId);
        for (const tail of bubble.tails) {
          tail.id = id(tail.id);
          if (tail.endTargetId) tail.endTargetId = id(tail.endTargetId);
        }
        bubble.tail = bubble.tails.find(tail => tail.id === bubble.activeTailId);
      }
      pages.push({ id: `restore-page-${i}`, name: settings.name, bg: scene.bg, bubbles: scene.bubbles });
    }
    await restore(page, { version: 2, activePageId: pages[0].id, pages, savedStyles: [] });
    for (let i = 0; i < cases.length; i++) {
      await activate(page, i);
      expected.push(await capture(page, cases[i].zoom));
      await retain(dir, `before-page-${i}`, expected[i]);
    }
    const saved = await saveProjectFile(session);
    filename = saved.filename; savedPages = saved.data;
    await fs.copyFile(filename, path.join(dir, 'multipage.soapy'));
    await openProjectFile(session, filename);
    await checkPages(page, 'opened');
  }, { profile });
  await withApp(t, async session => {
    await openProjectFile(session, filename, { newProject: false });
    await checkPages(session.page, 'restarted');
  }, { profile });
});
