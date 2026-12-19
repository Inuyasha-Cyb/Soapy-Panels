const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch');
const { launchTestApp, dismissStartupOverlays, closeTestApp } = require('./electron-app');

const snapshot = page => page.evaluate(() => window.SoapyPanels.debug.effects.takeProjectSnapshot());
const selected = page => page.evaluate(() => window.SoapyPanels.debug.undo.captureState().selectedBubble);
const select = async (page, id) => {
  assert.equal(await page.evaluate(id => window.SoapyPanels.debug.undo.selectBubble(id), id), true);
  await settle(page);
};
const settle = page => page.evaluate(() => document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
const action = async (page, selector) => {
  await page.locator(selector).evaluate(el => {
    if (el.disabled) throw new Error(`${el.id} is disabled`);
    el.click();
  });
  await settle(page);
};

async function setValue(page, selector, value) {
  await page.locator(selector).evaluate((el, value) => {
    if (el.disabled) throw new Error(`${el.id} is disabled`);
    el.value = String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await settle(page);
}

async function restore(page, data) {
  // Project files are JSON trees; Playwright otherwise preserves shared object references.
  await page.evaluate(data => window.SoapyPanels.debug.effects.restoreProject(data), JSON.stringify(data));
  await settle(page);
}

async function applyHistory(page, operation) {
  await page.evaluate(operation => window.SoapyPanels.debug.undo[operation](), operation);
  await page.waitForFunction(() => !window.SoapyPanels.debug.undo.captureState().historyRestoreActive);
  await settle(page);
}

async function templates(page, types) {
  const result = await page.evaluate(types => {
    const result = {};
    for (const type of types) {
      document.querySelector(`[data-bubble-type="${type}"]`).click();
      result[type] = window.SoapyPanels.debug.undo.captureState().selectedBubble;
    }
    return result;
  }, types);
  await settle(page);
  return result;
}

async function exportPng(page) {
  const url = await page.evaluate(() => window.SoapyPanels.debug.effects.exportImageDataUrl('png'));
  return PNG.sync.read(Buffer.from(url.split(',')[1], 'base64'));
}

async function comparePixels(actual, expected, artifactDir, label, maxRatio = 0) {
  assert.equal(actual.width, expected.width); assert.equal(actual.height, expected.height);
  const diff = new PNG({ width: actual.width, height: actual.height });
  const count = pixelmatch(actual.data, expected.data, diff.data, actual.width, actual.height, { threshold: 0.1, includeAA: false });
  if (count / (actual.width * actual.height) > maxRatio) {
    await fs.mkdir(artifactDir, { recursive: true });
    await Promise.all([
      fs.writeFile(path.join(artifactDir, `${label}-actual.png`), PNG.sync.write(actual)),
      fs.writeFile(path.join(artifactDir, `${label}-expected.png`), PNG.sync.write(expected)),
      fs.writeFile(path.join(artifactDir, `${label}-diff.png`), PNG.sync.write(diff)),
    ]);
    assert.fail(`${label}: ${count} different pixels; artifacts: ${artifactDir}`);
  }
}

function artifactDirectory(name) {
  return path.resolve('out/editor-coverage', name.replace(/[^a-z0-9-]+/gi, '-').slice(0, 180));
}

async function diagnose(session, name, parameters, run) {
  try { return await run(); }
  catch (error) {
    const dir = artifactDirectory(name);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'failure.json'), JSON.stringify({ parameters, error: error.stack }, null, 2));
    try { await fs.writeFile(path.join(dir, 'project.json'), JSON.stringify(await snapshot(session.page), null, 2)); } catch { /* Preserve original failure. */ }
    try { await session.page.screenshot({ path: path.join(dir, 'window.png'), timeout: 5000 }); } catch { /* Renderer may be closed. */ }
    throw error;
  }
}

async function withApp(t, run, options = {}) {
  const session = await launchTestApp(options);
  try {
    session.page.setDefaultTimeout(10000);
    await dismissStartupOverlays(session.page);
    await session.page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
    await session.page.evaluate(() => document.querySelector('#dropHint .drop-message .drop-close-button')?.click());
    await diagnose(session, t.name, {}, async () => {
      await run(session);
      assert.deepEqual(session.errors, [], 'renderer must not emit uncaught errors');
    });
  } finally { await closeTestApp(session); }
}

async function saveProjectFile(session, { saveAs = false, expectExistingHandle = false } = {}) {
  const { page, profile } = session;
  const filename = path.join(profile, 'coverage.soapy');
  if (!session.coverageWriter) {
    await page.exposeFunction('writeCoverageProject', text => fs.writeFile(filename, text));
    session.coverageWriter = true;
  }
  await page.evaluate(expectExistingHandle => {
    window.coverageSaveDone = false;
    window.showSaveFilePicker = async () => {
      if (expectExistingHandle) throw new Error('Save should reuse its existing file handle');
      return { name: 'coverage.soapy', queryPermission: async () => 'granted',
        createWritable: async () => ({ write: async blob => { await window.writeCoverageProject(await blob.text()); }, close: async () => { window.coverageSaveDone = true; } }) };
    };
  }, expectExistingHandle);
  await page.click('#menu-file');
  await page.click(saveAs ? '#mi-save-as' : '#mi-save');
  try {
    await page.waitForFunction(() => window.coverageSaveDone && !window.SoapyPanels.debug.video.getProjectSafetyState().hasUnsavedChanges);
  } catch {
    assert.fail(`Save did not finish cleanly: ${JSON.stringify(await page.evaluate(() => ({ written: window.coverageSaveDone, safety: window.SoapyPanels.debug.video.getProjectSafetyState() })))}`);
  }
  await page.waitForFunction(() => !window.SoapyPanels.debug.projectIO.isBusy() && !window.SoapyPanels.debug.pages.inspect().busy);
  await settle(page);
  return { filename, data: JSON.parse(await fs.readFile(filename, 'utf8')) };
}

async function openProjectFile(session, filename, { newProject = true } = {}) {
  const { page } = session;
  if (newProject) {
    await page.click('#menu-file');
    await page.click('#mi-new');
    await page.waitForFunction(() => window.SoapyPanels.debug.undo.captureState().bubbles.length === 0 && !window.SoapyPanels.debug.projectIO.isBusy());
  }
  await page.evaluate(() => { window.showOpenFilePicker = undefined; });
  const chooser = page.waitForEvent('filechooser');
  await page.click('#menu-file');
  await page.click('#mi-open');
  await (await chooser).setFiles(filename);
  await page.waitForFunction(() => window.SoapyPanels.debug.undo.captureState().bubbles.length > 0 &&
    !window.SoapyPanels.debug.projectIO.isBusy() && !window.SoapyPanels.debug.pages.inspect().busy);
  await settle(page);
}

async function saveReopen(session) {
  const saved = await saveProjectFile(session, { saveAs: true });
  await openProjectFile(session, saved.filename);
  return saved.data;
}

function semanticSnapshot(value) {
  const result = JSON.parse(JSON.stringify(value));
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    // The loader materializes an empty mask; absent and empty both mean no painted pixels.
    if (node.paintMask && !node.paintMask.strokes?.length) delete node.paintMask;
    for (const child of Object.values(node)) visit(child);
  }
  visit(result);
  return result;
}

module.exports = { withApp, snapshot, selected, select, settle, action, setValue, restore, applyHistory, templates, exportPng, comparePixels, artifactDirectory, diagnose, saveProjectFile, openProjectFile, saveReopen, semanticSnapshot };
