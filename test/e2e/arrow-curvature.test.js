const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');

async function setup() {
  const session = await launchTestApp(
    process.env.SOAPY_ARROW_APP
      ? { executablePath: path.resolve(process.env.SOAPY_ARROW_APP) }
      : {},
  );
  try {
    const { page } = session;
    page.setDefaultTimeout(12000);
    await dismissStartupOverlays(page);
    await page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
    await page.evaluate(async () => {
      document.querySelector('[data-bubble-type="arrow"]').click();
      const project = window.SoapyPanels.debug.effects.takeProjectSnapshot();
      const bubble = project.bubbles[0];
      Object.assign(bubble, {
        id: 'curved-arrow',
        x: 160,
        y: 150,
        w: 300,
        h: 150,
        text: '',
        rot: 0,
      });
      bubble.tail.enabled = false;
      project.bubbles = [bubble];
      project.bg.w = 800;
      project.bg.h = 600;
      await window.SoapyPanels.debug.effects.restoreProject(project);
      window.SoapyPanels.debug.undo.selectBubble('curved-arrow');
    });
    await page
      .locator('#dropHint .drop-message .drop-close-button')
      .click({ force: true });
    await page.click('[data-modern-docker="arrow"]:visible');
    if (process.env.SOAPY_ARROW_APP)
      assert.deepEqual(
        await session.app.evaluate(({ app, BrowserWindow }) => ({
          packaged: app.isPackaged,
          noSandbox: app.commandLine.hasSwitch('no-sandbox'),
          sandbox:
            BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
              .sandbox,
        })),
        { packaged: true, noSandbox: false, sandbox: true },
      );
    return session;
  } catch (error) {
    await closeTestApp(session);
    throw error;
  }
}
const bubble = (page) =>
  page.evaluate(
    () => window.SoapyPanels.debug.undo.captureState().selectedBubble,
  );
const snapshot = (page) =>
  page.evaluate(() => window.SoapyPanels.debug.effects.takeProjectSnapshot());
const field = (page, name) => page.locator(`[data-arrow-field="${name}"]`);
async function number(page, name, value) {
  await field(page, name).fill(String(value));
  await field(page, name).press('Tab');
}
async function applyHistory(page, operation) {
  await page.evaluate(
    (operation) => window.SoapyPanels.debug.undo[operation](),
    operation,
  );
  await page.waitForFunction(
    () => !window.SoapyPanels.debug.undo.captureState().historyRestoreActive,
  );
}
async function openEditor(page) {
  await page.click('[data-modern-docker="arrow"]:visible');
  if (
    (await page.locator('[data-arrow-edit]').getAttribute('aria-pressed')) !==
    'true'
  )
    await page.click('[data-arrow-edit]');
}

test(
  'arrow editing supports live handles, keyboard, undo, modes, invalid edits and reset',
  { timeout: 90000 },
  async () => {
    const session = await setup(),
      { page } = session;
    try {
      const original = await snapshot(page);
      await openEditor(page);
      await page.keyboard.press('Escape');
      assert.deepEqual(
        await snapshot(page),
        original,
        'Opening and closing must not alter the project',
      );
      await openEditor(page);
      const handle = page.locator('[data-arrow-handle="0"]').first();
      const box = await handle.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        box.x + box.width / 2,
        box.y + box.height / 2 - 45,
        { steps: 6 },
      );
      await page.mouse.up();
      const dragged = await bubble(page);
      assert.ok(dragged.arrowCurve.points[0].top < -0.1);
      assert.equal(
        dragged.arrowCurve.points[0].top,
        dragged.arrowCurve.points[0].bottom,
      );
      await applyHistory(page, 'undo');
      assert.equal(
        (await bubble(page)).arrowCurve,
        undefined,
        'A complete drag is one undo step',
      );
      await applyHistory(page, 'redo');
      assert.deepEqual((await bubble(page)).arrowCurve, dragged.arrowCurve);
      await openEditor(page);
      await number(page, 'offset', -60);
      assert.equal((await bubble(page)).arrowCurve.points[0].top, -0.6);
      await field(page, 'head').selectOption('follow');
      assert.equal((await bubble(page)).arrowHeadMode, 'follow');
      await page.locator('[data-arrow-handle="0"]').focus();
      await page.keyboard.press('ArrowUp');
      assert.ok((await bubble(page)).arrowCurve.points[0].top < -0.6);
      await page.keyboard.press('Escape');
      assert.equal(
        await page
          .locator('[data-arrow-edit]')
          .evaluate((el) => el === document.activeElement),
        true,
      );
      await openEditor(page);
      for (let i = 0; i < 4; i++) await page.click('[data-arrow-add]');
      assert.equal((await bubble(page)).arrowCurve.points.length, 5);
      assert.equal(await page.locator('[data-arrow-add]').isDisabled(), true);
      await page.click('[data-arrow-remove]');
      assert.equal((await bubble(page)).arrowCurve.points.length, 4);
      await field(page, 'override').check();
      await number(page, 'pointSmoothing', 15);
      assert.equal(
        (await bubble(page)).arrowCurve.points.some((p) => p.smoothing === 15),
        true,
      );
      await page.click('[data-arrow-reset]');
      assert.equal((await bubble(page)).arrowHeadMode, 'follow');
      assert.equal((await bubble(page)).arrowCurve.points.length, 1);
      assert.equal((await bubble(page)).arrowCurve.points[0].top, 0);
      assert.equal(
        (await bubble(page)).arrowShaftRatio,
        original.bubbles[0].arrowShaftRatio,
      );
      await field(page, 'head').selectOption('fixed');
      await field(page, 'independent').check();
      const beforeInvalid = await snapshot(page);
      await number(page, 'offset', 150);
      assert.deepEqual(await snapshot(page), beforeInvalid);
      assert.match(
        await page.locator('[data-arrow-status]').textContent(),
        /cross/,
      );
      await number(page, 'offset', -30);
      assert.equal((await bubble(page)).arrowCurve.points[0].bottom, 0);
      assert.equal(await page.locator('[data-arrow-handle]').count(), 2);
      const beforeCancel = await snapshot(page),
        top = await page.locator('[data-side="top"]').boundingBox();
      await page.mouse.move(top.x + 12, top.y + 12);
      await page.mouse.down();
      await page.mouse.move(top.x + 12, top.y - 20, { steps: 3 });
      await page.keyboard.press('Escape');
      await page.mouse.up();
      assert.deepEqual(await snapshot(page), beforeCancel);
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
    }
  },
);

test(
  'curved arrows survive recovery, save/reopen and all four export formats without editing handles',
  { timeout: 150000 },
  async () => {
    const session = await setup(),
      { page } = session;
    try {
      await openEditor(page);
      await number(page, 'offset', -70);
      await field(page, 'head').selectOption('follow');
      const curved = await bubble(page);
      const pngWithHandles = await page.evaluate(() =>
        window.SoapyPanels.debug.effects.exportImageDataUrl('png'),
      );
      if (process.env.SOAPY_ARROW_REPORT) {
        await fs.mkdir(process.env.SOAPY_ARROW_REPORT, { recursive: true });
        await page.screenshot({
          path: path.join(
            process.env.SOAPY_ARROW_REPORT,
            'arrow-curvature.png',
          ),
        });
      }
      await page.evaluate(() => window.SoapyPanels.debug.recovery.flush());
      assert.equal(
        await page.locator('#projectRecoveryStatus').textContent(),
        'Recovery copy updated',
      );
      const recoveryRoot = path.join(session.profile, 'project-recovery');
      const recovered = [];
      for (const id of await fs.readdir(recoveryRoot))
        for (const name of await fs.readdir(path.join(recoveryRoot, id))) {
          if (name.startsWith('snapshot-'))
            recovered.push(
              JSON.parse(
                await fs.readFile(path.join(recoveryRoot, id, name), 'utf8'),
              ),
            );
        }
      assert.ok(recovered.length > 0);
      assert.deepEqual(
        recovered.at(-1).project.pages[0].bubbles[0].arrowCurve,
        curved.arrowCurve,
      );
      await page.exposeFunction('saveArrowProject', (text) =>
        fs.writeFile(path.join(session.profile, 'arrow.soapy'), text),
      );
      await page.evaluate(() => {
        window.showSaveFilePicker = async () => ({
          name: 'arrow.soapy',
          queryPermission: async () => 'granted',
          createWritable: async () => ({
            write: async (blob) => window.saveArrowProject(await blob.text()),
            close: async () => {},
          }),
        });
        document.querySelector('#mi-save-as').click();
      });
      await page.waitForFunction(
        () =>
          !window.SoapyPanels.debug.video.getProjectSafetyState()
            .hasUnsavedChanges,
      );
      const saved = JSON.parse(
        await fs.readFile(path.join(session.profile, 'arrow.soapy'), 'utf8'),
      );
      assert.deepEqual(saved.pages[0].bubbles[0].arrowCurve, curved.arrowCurve);
      assert.equal(saved.pages[0].bubbles[0].arrowHeadMode, 'follow');
      await page.waitForFunction(() => !document.querySelector('#mi-save').disabled);
      await page.click('#menu-file');
      await page.click('#mi-new');
      await page.waitForFunction(
        () => window.SoapyPanels.debug.undo.captureState().bubbles.length === 0,
      );
      await page.evaluate(() => { window.showOpenFilePicker = undefined; });
      const chooser = page.waitForEvent('filechooser');
      await page.click('#menu-file');
      await page.click('#mi-open');
      await (await chooser).setFiles(path.join(session.profile, 'arrow.soapy'));
      await page.waitForFunction(
        () =>
          window.SoapyPanels.debug.undo.captureState().bubbles[0]
            ?.arrowHeadMode === 'follow',
      );
      await page.waitForTimeout(300);
      assert.deepEqual(
        (await snapshot(page)).bubbles[0].arrowCurve,
        curved.arrowCurve,
      );
      assert.equal(
        await page.evaluate(() =>
          window.SoapyPanels.debug.effects.exportImageDataUrl('png'),
        ),
        pngWithHandles,
      );
      for (const format of ['png', 'jpg', 'gif', 'mp4']) {
        const result = await page.evaluate(async (format) => {
          const debug = window.SoapyPanels.debug;
          const output =
            format === 'gif'
              ? await debug.gif.exportDataUrl()
              : format === 'mp4'
                ? await debug.video.exportMp4DataUrl({ quality: '720p' })
                : await debug.effects.exportImageDataUrl(format);
          return typeof output === 'string' ? output : output.dataUrl;
        }, format);
        const bytes = Buffer.from(result.split(',')[1], 'base64');
        assert.ok(bytes.length > 100);
        if (format === 'png')
          assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
        if (format === 'jpg') assert.equal(bytes.readUInt16BE(0), 0xffd8);
        if (format === 'gif')
          assert.match(bytes.subarray(0, 6).toString(), /^GIF8[79]a$/);
        if (format === 'mp4')
          assert.equal(bytes.subarray(4, 8).toString(), 'ftyp');
      }
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
    }
  },
);

test(
  'curved artwork remains selectable outside its original box, and duplication, zoom and resize retain its curve',
  { timeout: 90000 },
  async () => {
    const session = await setup(),
      { page } = session;
    try {
      await openEditor(page);
      await number(page, 'offset', -70);
      await field(page, 'head').selectOption('follow');
      await page.keyboard.press('Escape');
      const original = await bubble(page);
      const clickCanvas = async (x, y) => {
        const rect = await page.locator('#stage').boundingBox();
        await page.mouse.click(
          rect.x + (x * rect.width) / 800,
          rect.y + (y * rect.height) / 600,
        );
      };
      await clickCanvas(650, 450);
      assert.equal(await bubble(page), null);
      // At the middle control point, the shaft is centered above the old top (150).
      const sample = await page.evaluate(() =>
        window.SoapyPanels.debug.effects.getExportPixel(257, 120),
      );
      assert.ok(
        sample[3] > 200,
        'The bend outside the original rectangle must be rendered',
      );
      await clickCanvas(257, 120);
      assert.equal((await bubble(page)).id, original.id);
      await page.evaluate(() =>
        document.querySelector('#btnDuplicate').click(),
      );
      let all = (await snapshot(page)).bubbles;
      assert.equal(all.length, 2);
      assert.deepEqual(all[1].arrowCurve, original.arrowCurve);
      assert.notEqual(all[1].id, original.id);
      await openEditor(page);
      await number(page, 'offset', -30);
      all = (await snapshot(page)).bubbles;
      assert.deepEqual(
        all.find((b) => b.id === original.id).arrowCurve,
        original.arrowCurve,
      );
      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        document.querySelector('#mi-copy').click();
        document.querySelector('#mi-paste').click();
      });
      await page.waitForFunction(
        () =>
          window.SoapyPanels.debug.effects.takeProjectSnapshot().bubbles
            .length === 3,
      );
      const pasted = await bubble(page);
      assert.equal(pasted.arrowCurve.points[0].top, -0.3);
      assert.equal(pasted.arrowHeadMode, 'follow');
      await openEditor(page);
      for (const zoom of [50, 150]) {
        await page.locator('#zoom').evaluate((el, value) => {
          el.value = value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }, String(zoom));
        await page.locator('[data-arrow-handle="0"]').focus();
        await page.keyboard.press('ArrowUp');
      }
      assert.ok(
        Math.abs((await bubble(page)).arrowCurve.points[0].top + 0.32) < 1e-8,
      );
      await page.keyboard.press('Escape');
      await page.click('[data-modern-docker="transform"]:visible');
      await page.locator('#propW').fill('450');
      await page.locator('#propW').press('Tab');
      assert.equal((await bubble(page)).w, 450);
      assert.equal((await bubble(page)).arrowCurve.points[0].top, -0.32);
      await page.locator('#propRot').fill('35');
      await page.locator('#propRot').press('Tab');
      assert.equal((await bubble(page)).rot, 35);
      assert.equal((await bubble(page)).arrowCurve.points[0].top, -0.32);
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
    }
  },
);
