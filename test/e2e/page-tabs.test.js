const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');
async function ready(s) {
  await dismissStartupOverlays(s.page);
  await s.page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
  await s.page.evaluate(() => {
    const toggle = document.querySelector('#mi-toggle-pages');
    if (toggle.getAttribute('aria-pressed') !== 'true') toggle.click();
  });
}
const bubble = (page) =>
  page.evaluate(() =>
    document
      .querySelector('.add-bubble-option[data-bubble-type="speech"]')
      .click(),
  );
const info = (page) =>
  page.evaluate(() => window.SoapyPanels.debug.pages.inspect());
const capture = (page) =>
  page.evaluate(() => window.SoapyPanels.debug.pages.capture());
const activate = (page, id) =>
  page.evaluate((id) => window.SoapyPanels.debug.pages.activate(id), id);
const settled = (page) =>
  page.waitForFunction(
    () =>
      !window.SoapyPanels.debug.undo.captureState().historyRestoreActive &&
      !window.SoapyPanels.debug.pages.inspect().busy,
  );
async function save(page) {
  await page.evaluate(() => {
    window.__pagesSaved = null;
    window.showSaveFilePicker = async () => ({
      name: 'pages.soapy',
      queryPermission: async () => 'granted',
      createWritable: async () => ({
        write: async (b) => (window.__pagesSaved = await b.text()),
        close: async () => {},
      }),
    });
    document.querySelector('#mi-save-as').click();
  });
  await page.waitForFunction(
    () =>
      window.__pagesSaved && !document.querySelector('#mi-save-as').disabled,
  );
  return page.evaluate(() => JSON.parse(window.__pagesSaved));
}
test(
  'tabs preserve independent content/history, save all pages and export only the active page',
  { timeout: 90000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      const { page } = s;
      const first = (await info(page)).activeId;
      await bubble(page);
      const a = await capture(page);
      assert.equal(a.pages[0].bubbles.length, 1);
      await page.click('#pageAdd');
      await settled(page);
      const second = (await info(page)).activeId;
      assert.notEqual(first, second);
      await bubble(page);
      await bubble(page);
      await page.evaluate(() => window.SoapyPanels.debug.undo.undo());
      await settled(page);
      assert.equal((await capture(page)).pages[1].bubbles.length, 1);
      await activate(page, first);
      await page.evaluate(() => window.SoapyPanels.debug.undo.undo());
      await settled(page);
      assert.equal((await capture(page)).pages[0].bubbles.length, 0);
      await activate(page, second);
      assert.equal((await capture(page)).pages[1].bubbles.length, 1);
      await page.evaluate(() => window.SoapyPanels.debug.undo.redo());
      await settled(page);
      assert.equal((await capture(page)).pages[1].bubbles.length, 2);
      const saved = await save(page);
      assert.equal(saved.version, 2);
      assert.deepEqual(
        saved.pages.map((p) => p.bubbles.length),
        [0, 2],
      );
      assert.equal(
        await page.evaluate(
          () =>
            window.SoapyPanels.debug.video.getProjectSafetyState()
              .hasUnsavedChanges,
        ),
        false,
      );
      await activate(page, first);
      assert.equal(
        await page.evaluate(
          () =>
            window.SoapyPanels.debug.video.getProjectSafetyState()
              .hasUnsavedChanges,
        ),
        false,
      );
      await bubble(page);
      await activate(page, second);
      const png = await page.evaluate(() =>
        window.SoapyPanels.debug.video.exportImageDataUrl('png'),
      );
      assert.ok(png);
      assert.equal(
        await page.evaluate(
          () =>
            window.SoapyPanels.debug.video.getProjectSafetyState()
              .hasUnsavedChanges,
        ),
        true,
      );
      // Reload through the production file-open path, including discard confirmation.
      await page.evaluate(() => {
        window.showOpenFilePicker = async () => [
          {
            getFile: async () => new File([window.__pagesSaved], 'pages.soapy'),
          },
        ];
        document.querySelector('#mi-open').click();
      });
      await page.click('[data-project-safety-continue]');
      await page.waitForFunction(
        () =>
          !window.SoapyPanels.debug.video.getProjectSafetyState()
            .hasUnsavedChanges,
      );
      await settled(page);
      assert.deepEqual(
        (await capture(page)).pages.map((p) => p.bubbles.length),
        [0, 2],
      );
      await activate(page, first);
      await bubble(page);
      await page.evaluate(() => window.SoapyPanels.debug.undo.undo());
      await settled(page);
      assert.equal((await capture(page)).pages[0].bubbles.length, 0);
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
test(
  'page management, keyboard navigation, duplicate IDs, and canceled deletion',
  { timeout: 60000 },
  async () => {
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      const { page } = s;
      await bubble(page);
      const first = (await info(page)).activeId;
      const second = await page.evaluate(() =>
        window.SoapyPanels.debug.pages.add(true),
      );
      assert.notEqual(
        (await capture(page)).pages[0].bubbles[0].id,
        (await capture(page)).pages[1].bubbles[0].id,
      );
      await page.evaluate(
        (id) => window.SoapyPanels.debug.pages.rename(id, 'Chapter two'),
        second,
      );
      const beforeKeyboard = (await capture(page)).pages[1].bubbles[0];
      await page.evaluate(
        (id) => window.SoapyPanels.debug.undo.selectBubble(id),
        beforeKeyboard.id,
      );
      // Adding/renaming updates the document before the next navigator paint.
      // Wait for the intended tab, rather than focusing a stale selected node.
      await page.waitForFunction(id => {
        const tab = document.querySelector(`#pageTabs button[role="tab"][data-page-id="${id}"]`);
        return tab?.getAttribute('aria-selected') === 'true' && !tab.disabled;
      }, second);
      await page.locator(`#pageTabs button[role="tab"][data-page-id="${second}"]`).focus();
      await page.keyboard.press('ArrowLeft');
      await page.waitForFunction(id => window.SoapyPanels.debug.pages.inspect().activeId === id, first);
      await settled(page);
      assert.equal((await info(page)).activeId, first);
      assert.equal(
        (await capture(page)).pages[1].bubbles[0].x,
        beforeKeyboard.x,
      );
      await page.click('#pageMenuButton');
      await page.click('[data-page-action="delete"]');
      await page.locator('.page-dialog button[type="button"]').click();
      await page.locator('.page-dialog').waitFor({ state: 'detached' });
      assert.equal((await info(page)).pages.length, 2);
      await page.click('#pageMenuButton');
      await page.click('[data-page-action="delete"]');
      await page.locator('.page-dialog button[type="submit"]').click();
      await page.locator('.page-dialog').waitFor({ state: 'detached' });
      await page.waitForFunction(() => window.SoapyPanels.debug.pages.inspect().pages.length === 1);
      await settled(page);
      assert.equal((await info(page)).pages.length, 1);
      assert.equal((await info(page)).activeId, second);
      assert.equal(
        await page.evaluate(
          (id) => window.SoapyPanels.debug.pages.remove(id),
          second,
        ),
        false,
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
test(
  'crash recovery restores every page and the active tab',
  { timeout: 90000 },
  async () => {
    const profile = await fs.mkdtemp(
      path.join(os.tmpdir(), 'soapy-pages-recovery-'),
    );
    let s;
    try {
      s = await launchTestApp({ profile });
      await ready(s);
      await bubble(s.page);
      await s.page.evaluate(() => window.SoapyPanels.debug.pages.add());
      await bubble(s.page);
      await bubble(s.page);
      const expected = await capture(s.page);
      await s.page.evaluate(() => window.SoapyPanels.debug.recovery.flush());
      const proc = s.app.process();
      const exit = new Promise((resolve) => proc.once('exit', resolve));
      proc.kill('SIGKILL');
      await exit;
      s = null;
      s = await launchTestApp({ profile });
      await dismissStartupOverlays(s.page);
      await s.page.click('[data-recovery-action="recover"]');
      await s.page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
      await s.page.evaluate(() => {
        const toggle = document.querySelector('#mi-toggle-pages');
        if (toggle.getAttribute('aria-pressed') !== 'true') toggle.click();
      });
      await settled(s.page);
      const restored = await capture(s.page);
      assert.equal(restored.activePageId, expected.activePageId);
      assert.deepEqual(
        restored.pages.map((p) => p.defaultNameNumber),
        [1, 2],
      );
      assert.deepEqual(
        restored.pages.map((p) => p.bubbles.length),
        [1, 2],
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
      await fs.rm(profile, { recursive: true, force: true });
    }
  },
);
test(
  'switching preserves GIF and session video sources, dimensions, and clean saved state',
  { timeout: 90000 },
  async () => {
    const { makeGif, makeVideo } = require('../support/filter-preview');
    const { PNG } = require('pngjs');
    let s;
    try {
      s = await launchTestApp();
      await ready(s);
      const { page } = s;
      const first = (await info(page)).activeId;
      await page.evaluate(
        (data) =>
          window.SoapyPanels.debug.gif.addDataUrlAsBackground(data, {
            id: 'page-gif',
            canvasWidth: 640,
            canvasHeight: 360,
          }),
        makeGif(),
      );
      await page.waitForFunction(() =>
        window.SoapyPanels.debug.gif
          .getEntries()
          .some((e) => e.id === 'page-gif'),
      );
      await save(page);
      const second = await page.evaluate(() =>
        window.SoapyPanels.debug.pages.add(),
      );
      await page.evaluate(async () => {
        const d = window.SoapyPanels.debug.pages.capture();
        d.pages[1].bg.w = 320;
        d.pages[1].bg.h = 240;
        d.pages[1].bg.color = '#ff0000';
        d.pages[1].bg.opacity = 1;
        await window.SoapyPanels.debug.pages.restore(d);
      });
      await save(page);
      await activate(page, first);
      await activate(page, second);
      assert.equal(
        await page.evaluate(
          () =>
            window.SoapyPanels.debug.video.getProjectSafetyState()
              .hasUnsavedChanges,
        ),
        false,
      );
      const encoded = await page.evaluate(() =>
        window.SoapyPanels.debug.effects.exportImageDataUrl('png'),
      );
      const png = PNG.sync.read(Buffer.from(encoded.split(',')[1], 'base64'));
      assert.equal(png.width, 320);
      assert.equal(png.height, 240);
      assert.deepEqual([...png.data.subarray(0, 4)], [255, 0, 0, 255]);
      const video = await makeVideo(page, 160, 90);
      await page.evaluate(
        (src) =>
          window.SoapyPanels.debug.video.addDataUrlAsBackground(src, {
            id: 'session-video',
          }),
        video,
      );
      await activate(page, first);
      assert.equal(
        await page.evaluate(
          () =>
            window.SoapyPanels.debug.video.getProjectSafetyState().videoCount,
        ),
        1,
      );
      await activate(page, second);
      const entries = await page.evaluate(() =>
        window.SoapyPanels.debug.video.getEntries(),
      );
      assert.equal(entries.find((e) => e.id === 'session-video').paused, true);
      assert.equal(
        entries.find((e) => e.id === 'session-video').hasRuntime,
        true,
      );
      assert.equal(
        (await capture(page)).pages[1].bg.images.filter(
          (i) => i.mediaKind === 'video',
        ).length,
        0,
      );
      assert.deepEqual(s.errors, []);
    } finally {
      await closeTestApp(s);
    }
  },
);
