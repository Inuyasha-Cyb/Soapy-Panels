#!/usr/bin/env node
// Exercise production startup. Only OS file pickers are automated; app IPC,
// serialization, recovery and encoders run from the packaged app.asar.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { _electron: electron } = require('playwright');
const { PNG } = require('pngjs');
const { root, version, artifactPath, validateArtifact } = require('../packaging/linux-artifact');
const { sanitizeElectronEnvironment } = require('../development/start-electron');
const { dismissStartupOverlays } = require('../../test/support/electron-app');
const { externalRequestsInNetLog } = require('./network-log');
const { verifyWaylandEnvironment, verifyWaylandSurface } = require('./wayland-evidence');

function bounded(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

async function main() {
  const mode = process.argv[2] || 'unpacked';
  assert.ok(['unpacked', 'appimage', 'extracted'].includes(mode), 'Usage: smoke-linux.js [unpacked|appimage|extracted]');
  assert.equal(process.platform, 'linux');
  const checksum = await validateArtifact();
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-linux-smoke-'));
  const profile = path.join(temporary, 'profile');
  const reportDir = path.join(path.resolve(root, process.env.SOAPY_LINUX_REPORT_DIR || 'out/linux-validation'), mode);
  await fs.mkdir(profile, { mode: 0o700 });
  await fs.mkdir(reportDir, { recursive: true });
  const report = { version, mode, sha256: checksum.split(/\s/)[0],
    platform: `${os.platform()} ${os.release()} ${os.arch()}`, passed: [], errors: [],
    filePickers: 'simulated selections; native desktop dialogs require manual validation' };
  if (process.env.SOAPY_TEST_OZONE_PLATFORM === 'wayland') report.wayland = verifyWaylandEnvironment();
  let app;
  let page;
  let child;
  let log = '';
  const networkLogs = [];
  let executablePath = path.join(path.dirname(artifactPath), 'linux-unpacked/soapy-panels');
  if (mode === 'appimage') executablePath = artifactPath;

  async function launch() {
    const env = sanitizeElectronEnvironment({
      XDG_CONFIG_HOME: path.join(temporary, 'config'),
      XDG_CACHE_HOME: path.join(temporary, 'cache'),
      SOAPY_DEV_EDITION: 'windows-store', // Packaged metadata must win.
    });
    delete env.APPIMAGE_EXTRACT_AND_RUN;
    delete env.APPIMAGE;
    delete env.APPDIR;
    const args = [`--user-data-dir=${profile}`];
    const netLog = path.join(reportDir, `network-${networkLogs.length + 1}.json`);
    networkLogs.push(netLog);
    args.push(`--log-net-log=${netLog}`);
    if (process.env.SOAPY_TEST_OZONE_PLATFORM) {
      assert.ok(['wayland', 'x11'].includes(process.env.SOAPY_TEST_OZONE_PLATFORM));
      args.push(`--ozone-platform=${process.env.SOAPY_TEST_OZONE_PLATFORM}`);
    }
    if (process.env.SOAPY_TEST_SCALE_FACTOR) {
      assert.ok(['1', '1.5', '2'].includes(process.env.SOAPY_TEST_SCALE_FACTOR));
      args.push(`--force-device-scale-factor=${process.env.SOAPY_TEST_SCALE_FACTOR}`);
    }
    if (process.env.SOAPY_LINUX_SETUP_APPARMOR === '1') {
      // Explicit opt-in on disposable CI hosts. Authorize only the executable
      // being tested; leave the global namespace restriction and sandbox intact.
      const target = mode === 'extracted'
        ? path.join(path.dirname(executablePath), 'soapy-panels') : executablePath;
      const setupArgs = ['-n', '/usr/bin/python3', path.join(root, 'packaging/linux/install-sandbox-profile.py')];
      if (mode === 'extracted') setupArgs.push('--temporary');
      setupArgs.push(target);
      console.log(execFileSync('sudo', setupArgs, { encoding: 'utf8', timeout: 30000 }));
      report.appArmorAuthorization = 'per-executable';
    }
    app = await electron.launch({ executablePath, args, env, timeout: 45000 });
    child = app.process();
    child.stdout?.on('data', data => { log += data; });
    child.stderr?.on('data', data => { log += data; });
    page = await app.firstWindow();
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => report.errors.push(error.message));
    await page.waitForFunction(() => !!window.SoapyPanels?.debug?.recovery);
    await dismissStartupOverlays(page);
    const metadata = await app.evaluate(({ app, BrowserWindow }) => ({
      packaged: app.isPackaged, version: app.getVersion(), profile: app.getPath('userData'),
      sandbox: BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences().sandbox,
      noSandbox: app.commandLine.hasSwitch('no-sandbox'),
    }));
    assert.equal(metadata.packaged, true);
    assert.equal(metadata.version, version);
    assert.equal(metadata.profile, profile, 'Smoke test must use an isolated profile');
    assert.equal(metadata.sandbox, true);
    assert.equal(metadata.noSandbox, false, 'Release launcher must preserve the sandbox');
    report.sandbox = { enabled: metadata.sandbox, noSandbox: metadata.noSandbox };
    if (report.wayland) {
      const display = await page.evaluate(() => ({ scale: devicePixelRatio, width: innerWidth, height: innerHeight }));
      assert.equal(display.scale, report.wayland.scale, 'Observed scale must match compositor output');
      report.wayland.observedScale = display.scale;
    }
  }

  async function saveProject() {
    // The picker adapter writes real bytes to disk through the test harness.
    await page.exposeFunction('smokeWriteProject', text => fs.writeFile(path.join(temporary, 'smoke.soapy'), text));
    await page.evaluate(() => {
      window.showSaveFilePicker = async () => ({
        name: 'smoke.soapy', queryPermission: async () => 'granted',
        createWritable: async () => ({ write: async blob => window.smokeWriteProject(await blob.text()), close: async () => {} }),
      });
      document.querySelector('#mi-save-as').click();
    });
    await page.waitForFunction(() => !document.querySelector('#mi-save').disabled && !window.SoapyPanels.debug.video.getProjectSafetyState().hasUnsavedChanges);
    const saved = JSON.parse(await fs.readFile(path.join(temporary, 'smoke.soapy'), 'utf8'));
    assert.equal(saved.version, 2);
    assert.equal(saved.pages.length, 1);
    const savedPage = saved.pages.find(entry => entry.id === saved.activePageId);
    assert.ok(savedPage, 'Saved active page must exist');
    assert.equal(savedPage.bubbles.length, 1);
    assert.equal(savedPage.bubbles[0].arrowCurve.points[0].top, -.4);
    assert.equal(savedPage.bubbles[0].arrowHeadMode, 'follow');
    assert.equal(savedPage.bg.images.length, 1);
  }

  try {
    await bounded((async () => {
      if (mode === 'extracted') {
        execFileSync(artifactPath, ['--appimage-extract'], { cwd: temporary, timeout: 60000, stdio: 'pipe' });
        const extracted = path.join(temporary, 'squashfs-root');
        execFileSync(process.execPath, [path.join(root, 'tools/checks/check-package.js'), 'linux', extracted, '--appimage'], { timeout: 30000 });
        executablePath = path.join(extracted, 'AppRun');
      }
      await launch();
      report.passed.push('packaged startup, isolated profile, version and sandbox');
      if (report.wayland) {
        const maximizedWidth = await page.evaluate(() => innerWidth);
        await page.click('#winMaximize');
        // Wayland configure/ack is asynchronous. Resize only after the restore
        // has actually reached the renderer, as separate user actions would.
        await page.waitForFunction(previous => innerWidth < previous, maximizedWidth);
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 780));
        await page.waitForFunction(() => innerWidth >= 1000 && innerWidth <= 1200);
        const width = await page.evaluate(() => innerWidth);
        await page.click('#winMaximize');
        await page.waitForFunction(previous => innerWidth > previous, width);
        await page.click('#winMaximize');
        await page.waitForFunction(previous => innerWidth === previous, width);
        await page.click('#menu-file');
        const menu = page.locator('#dropdown-file');
        await menu.waitFor({ state: 'visible' });
        const bounds = await menu.boundingBox();
        const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
        assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 &&
          bounds.x + bounds.width <= viewport.width && bounds.y + bounds.height <= viewport.height,
        'Open File menu must fit inside the restored window');
        await page.keyboard.press('Escape');
        await page.click('#winMaximize');
        await page.waitForFunction(previous => innerWidth > previous, width);
        report.passed.push('native Wayland resize, maximize/restore and menu interaction');
      }
      if (process.env.SOAPY_TEST_OZONE_PLATFORM === 'x11') {
        const windowId = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readUInt32LE(0));
        const properties = execFileSync('xprop', ['-id', String(windowId), '-len', '5000000', '-f', '_NET_WM_ICON', '32c', 'WM_CLASS', '_NET_WM_ICON'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 10000 });
        assert.match(properties, /WM_CLASS.*com\.soapy\.panels/);
        assert.match(properties, /_NET_WM_ICON\(CARDINAL\) = [1-9]\d*, [1-9]\d*, \d/);
        const pixels = properties.split('_NET_WM_ICON(CARDINAL) = ')[1].trim().split(',').map(Number);
        const [width, height] = pixels;
        assert.ok(pixels.length >= 2 + width * height, 'Native icon must contain all pixels');
        const expected = PNG.sync.read(await fs.readFile(path.join(root, 'packaging/assets/icons/icon.png')));
        assert.equal(width, 128);
        assert.equal(height, 128);
        const center = Math.floor(height / 2) * width + Math.floor(width / 2);
        const sourceCenter = Math.floor(expected.height / 2) * expected.width + Math.floor(expected.width / 2);
        const [r, g, b, a] = expected.data.subarray(sourceCenter * 4, sourceCenter * 4 + 4);
        assert.equal(pixels[center + 2], ((a << 24) | (r << 16) | (g << 8) | b) >>> 0);
        await fs.writeFile(path.join(reportDir, 'window-properties.json'), JSON.stringify({ wmClass: properties.split('\n')[0], width, height, centerArgb: pixels[center + 2] }, null, 2));
        report.passed.push('X11 window identity and native icon property');
      }
      const state = await page.evaluate(() => window.electronApi.getStartupState());
      assert.equal(state.edition, 'linux-community');
      assert.deepEqual(state.capabilities, { adsEnabled: false, storePurchasesEnabled: false, premiumThemes: true, premiumMp4Export: true });
      assert.equal(await page.evaluate(() => !!window.soapyAds), false);
      const assets = await page.evaluate(async () => {
        await document.fonts.ready;
        const sticker = window.soapyStickerManifest[0];
        const responses = await Promise.all([
          fetch(sticker.src), fetch('assets/fonts/Figtree/static/Figtree-Regular.ttf'),
          fetch('docs/legal/Soapy_Panels_Linux_Privacy_Notice.pdf'),
        ]);
        return Promise.all(responses.map(async response => response.ok && (await response.arrayBuffer()).byteLength > 0));
      });
      assert.deepEqual(assets, [true, true, true]);
      report.passed.push('Community capabilities, no ads, bundled sticker/font/legal assets');
      await page.click('#menu-file');
      await page.click('#mi-exp-mp4');
      const mp4Dialog = page.locator('#mp4ExportSettingsOverlay');
      await mp4Dialog.waitFor({ state: 'visible' });
      assert.doesNotMatch(await mp4Dialog.innerText(), /Plus/i);
      assert.equal(await mp4Dialog.locator('.mp4-export-plus-badge:visible, [data-mp4-plus-callout]:visible').count(), 0);
      for (const resolution of ['1080p', '1440p', '4k']) {
        const option = mp4Dialog.locator('[data-mp4-resolution="' + resolution + '"]');
        await option.click();
        assert.equal(await option.getAttribute('aria-disabled'), 'false');
      }
      await mp4Dialog.locator('[data-mp4-fps="60"]').click();
      assert.equal(await mp4Dialog.locator('[data-mp4-fps="60"]').getAttribute('aria-disabled'), 'false');
      await mp4Dialog.locator('[data-mp4-settings-cancel]').click();
      report.passed.push('all MP4 resolutions and 60 FPS unlocked, no Plus branding');
      await page.click('#footerTabColor');
      await page.locator('#bgColor').evaluate(input => input.click());
      const picker = page.locator('#linuxColorPicker');
      await picker.locator('[data-color-hex]').fill('#123456');
      await page.waitForFunction(() => window.SoapyPanels.debug.video.takeProjectSnapshot().bg.color === '#123456');
      const localizedArtwork = await page.evaluate(() => window.SoapyPanels.debug.video.takeProjectSnapshot());
      for (const locale of ['en', 'es', 'de', 'fr', 'ru', 'uk', 'id', 'ja', 'zh-hans', 'pt-br']) {
        const labels = await page.evaluate(locale => {
          const i18n = window.SoapyPanels.i18n;
          i18n.setLocale(locale);
          return {
            lang: document.documentElement.lang.toLowerCase(),
            hue: document.querySelector('[data-color-label="hue"]').textContent,
            expected: i18n.t('colorPicker.hue'),
            title: document.querySelector('[data-color-pick]').title,
            expectedTitle: i18n.t('colorSampler.pick'),
          };
        }, locale);
        assert.equal(labels.lang, locale);
        assert.equal(labels.hue, labels.expected);
        assert.equal(labels.title, labels.expectedTitle);
        assert.equal(await picker.locator('[data-color-hex]').inputValue(), '#123456');
        assert.deepEqual(await page.evaluate(() => window.SoapyPanels.debug.video.takeProjectSnapshot()), localizedArtwork);
      }
      await page.screenshot({ path: path.join(reportDir, 'portuguese-picker.png') });
      await page.evaluate(() => window.SoapyPanels.i18n.setLocale('en'));
      report.passed.push('All ten bundled languages, including Portuguese; open picker updates without changing artwork');
      await page.screenshot({ path: path.join(reportDir, 'color-picker.png') });
      await picker.locator('[data-color-close]').click();
      await page.locator('#bgColor').evaluate(input => input.click());
      await picker.locator('[data-color-pick]').click();
      const canvasBox = await page.locator('#stage').boundingBox();
      await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
      const magnifier = page.locator('#canvasColorMagnifier');
      await magnifier.waitFor({ state: 'visible' });
      assert.equal(await magnifier.locator('span').innerText(), '#123456');
      await page.screenshot({ path: path.join(reportDir, 'magnifier.png') });
      await page.mouse.click(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
      await picker.waitFor({ state: 'visible' });
      assert.equal(await picker.locator('[data-color-hex]').inputValue(), '#123456');
      await picker.locator('[data-color-close]').click();
      assert.equal(await page.locator('#bgColor').inputValue(), '#123456');
      report.passed.push('Live Linux color popup and magnified canvas eyedropper');
      await page.click('#footerTabToolbox');
      await page.click('#footerToolboxPaintBrush');
      // At large desktop scaling the startup hint covers most of the canvas.
      const dropHintClose = page.locator('.drop-message .drop-close-button');
      if (await dropHintClose.isVisible()) await dropHintClose.click();
      const paintBox = await page.locator('#stage').boundingBox();
      await page.mouse.move(paintBox.x + paintBox.width / 4, paintBox.y + paintBox.height / 4);
      await page.mouse.down();
      await page.mouse.move(paintBox.x + paintBox.width / 4 + 40, paintBox.y + paintBox.height / 4 + 20, { steps: 4 });
      await page.mouse.up();
      await page.waitForFunction(() => window.SoapyPanels.debug.video.takeProjectSnapshot().bg.paintMask.strokes.length > 0);
      await page.click('#menu-file');
      await page.click('#mi-new');
      await page.click('[data-project-safety-continue]');
      await page.waitForFunction(() => !window.SoapyPanels.debug.video.takeProjectSnapshot().bg.paintMask.strokes.length && !window.SoapyPanels.debug.video.getProjectSafetyState().hasUnsavedChanges && !window.SoapyPanels.debug.projectIO.isBusy());
      const blankExport = await page.evaluate(() => window.SoapyPanels.debug.video.exportImageDataUrl('png'));
      const blankPng = PNG.sync.read(Buffer.from((typeof blankExport === 'string' ? blankExport : blankExport.dataUrl).split(',')[1], 'base64'));
      for (let i = 3; i < blankPng.data.length; i += 4) assert.equal(blankPng.data[i], 0, 'New Project must not export old paint');
      await page.locator('#toolboxPaintBrush').evaluate(button => { if (button.getAttribute('aria-pressed') === 'true') button.click(); });
      report.passed.push('New Project clears painted artwork and exported pixels');
      const archive = await app.evaluate(({ app }) => app.getAppPath());
      const asar = require('@electron/asar');
      await fs.writeFile(path.join(profile, 'fonts/smoke.ttf'), asar.extractFile(archive, 'app/renderer/assets/fonts/Figtree/static/Figtree-Regular.ttf'));
      await page.waitForFunction(async () => (await window.electronApi.getUserFontsAsync()).length > 0);
      report.passed.push('user font import');
      await page.evaluate(() => document.querySelector('.add-bubble-option[data-bubble-type="arrow"]').click());
      await page.click('[data-modern-docker="arrow"]:visible');
      await page.click('[data-arrow-edit]');
      await page.locator('[data-arrow-field="offset"]').fill('-40');
      await page.locator('[data-arrow-field="offset"]').press('Tab');
      await page.locator('[data-arrow-field="head"]').selectOption('follow');
      assert.equal(await page.evaluate(() => window.SoapyPanels.debug.video.takeProjectSnapshot().bubbles[0].arrowCurve.points[0].top), -.4);
      await page.screenshot({ path: path.join(reportDir, 'arrow-curvature.png') });
      await page.keyboard.press('Escape');
      report.passed.push('packaged arrow curvature controls and turning arrowhead');
      const importImage = new PNG({ width: 320, height: 240 });
      importImage.data.fill(255);
      await page.locator('#fileImage').setInputFiles({
        name: 'pixel.png', mimeType: 'image/png',
        buffer: PNG.sync.write(importImage),
      });
      await page.waitForFunction(() => window.SoapyPanels.debug.video.takeProjectSnapshot().bg.images.length === 1);
      await page.evaluate(() => window.SoapyPanels.debug.recovery.flush());
      const backups = await fs.readdir(path.join(profile, 'project-recovery'));
      assert.ok(backups.length > 0);
      const crashed = once(child, 'exit');
      child.kill('SIGKILL');
      await bounded(crashed, 10000, 'crash');
      app = null;
      await launch();
      await page.waitForSelector('#projectRecoveryDialog[open]');
      await page.click('[data-recovery-action="recover"]');
      await page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
      await page.waitForFunction(() => window.SoapyPanels.debug.video.takeProjectSnapshot().bubbles.length === 1);
      const recoveredArrow = await page.evaluate(() => window.SoapyPanels.debug.video.takeProjectSnapshot().bubbles[0]);
      assert.equal(recoveredArrow.arrowCurve.points[0].top, -.4);
      assert.equal(recoveredArrow.arrowHeadMode, 'follow');
      report.passed.push('editing, image import and crash recovery, including arrow curvature');
      await saveProject();
      await page.click('#menu-file');
      await page.click('#mi-new');
      await page.waitForFunction(() => window.SoapyPanels.debug.video.takeProjectSnapshot().bubbles.length === 0 && !window.SoapyPanels.debug.projectIO.isBusy());
      await page.evaluate(() => { window.showOpenFilePicker = undefined; });
      const chooser = page.waitForEvent('filechooser');
      // File inputs require a live user gesture; evaluate(input.click()) can
      // silently fail once Chromium's transient activation has expired.
      await page.click('#menu-file');
      await page.click('#mi-open');
      await (await chooser).setFiles(path.join(temporary, 'smoke.soapy'));
      await page.waitForFunction(() => window.SoapyPanels.debug.video.takeProjectSnapshot().bubbles.length === 1 && window.SoapyPanels.debug.video.takeProjectSnapshot().bg.images.length === 1 && !window.SoapyPanels.debug.video.getProjectSafetyState().hasUnsavedChanges);
      report.passed.push('project save to disk and reopen');
      for (const format of ['png', 'jpg', 'gif', 'mp4']) {
        const destination = path.join(temporary, `export.${format}`);
        await app.evaluate(({ dialog }, filePath) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        }, destination);
        // Use production encoders and the real native save-target IPC, including
        // stream finalization for MP4. Native dialog selection alone is automated.
        const result = await page.evaluate(async format => {
          const debug = window.SoapyPanels.debug;
          const encoded = format === 'gif' ? await debug.gif.exportDataUrl()
            : format === 'mp4' ? await debug.video.exportMp4DataUrl({ quality: '720p' })
            : await debug.video.exportImageDataUrl(format);
          const dataUrl = typeof encoded === 'string' ? encoded : encoded.dataUrl;
          const encodedData = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
          if (!encodedData) throw new Error('Encoder did not return a base64 data URL');
          const bytes = Uint8Array.from(atob(encodedData[2]), char => char.charCodeAt(0)).buffer;
          const api = window.electronApi;
          const target = await api.showExportSaveDialog({ mime: encodedData[1], extensions: [format], suggestedName: `export.${format}` });
          if (!target.targetId) throw new Error(target.error || 'No export target');
          if (format !== 'mp4') return api.writeExportFile(target.targetId, bytes);
          const stream = await api.beginExportStream(target.targetId);
          if (!stream.ok) throw new Error(stream.error);
          const written = await api.writeExportStreamChunk(stream.sessionId, 0, bytes);
          if (!written.ok) throw new Error(written.error);
          return api.finishExportStream(stream.sessionId);
        }, format);
        assert.equal(result.ok, true, result.error);
        const bytes = await fs.readFile(destination);
        assert.ok(bytes.length > 32, `${format} export is empty`);
        if (format === 'png') assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        if (format === 'jpg') assert.equal(bytes.subarray(0, 3).toString('hex'), 'ffd8ff');
        if (format === 'gif') assert.match(bytes.subarray(0, 6).toString(), /^GIF8[79]a$/);
        if (format === 'mp4') assert.equal(bytes.subarray(4, 8).toString(), 'ftyp');
        report.passed.push(`${format} encoding and native file write`);
      }
      // Verify both destination writers in the packaged executable. A disk-full
      // error after a short write must not damage a previously completed export.
      for (const format of ['png', 'mp4']) {
        const destination = path.join(temporary, `export.${format}`);
        const originalBytes = await fs.readFile(destination);
        await app.evaluate(({ dialog }, destination) => {
          const fileSystem = process.getBuiltinModule('fs');
          global.smokeOriginalOpen = fileSystem.promises.open;
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination });
          fileSystem.promises.open = async (...args) => {
            const handle = await global.smokeOriginalOpen(...args);
            if (String(args[0]).endsWith('/output.tmp')) {
              const write = handle.write.bind(handle);
              let writes = 0;
              handle.write = async (buffer, offset, length, position) => {
                if (writes++) throw Object.assign(new Error('Injected packaged export disk full'), { code: 'ENOSPC' });
                return write(buffer, offset, Math.min(2, length), position);
              };
            }
            return handle;
          };
        }, destination);
        try {
          const result = await page.evaluate(async format => {
            const api = window.electronApi;
            const target = await api.showExportSaveDialog({ mime: format === 'png' ? 'image/png' : 'video/mp4',
              extensions: [format], suggestedName: `replacement.${format}` });
            const bytes = new TextEncoder().encode('partial replacement').buffer;
            if (format === 'png') return api.writeExportFile(target.targetId, bytes);
            const stream = await api.beginExportStream(target.targetId);
            if (!stream.ok) throw new Error(stream.error);
            const written = await api.writeExportStreamChunk(stream.sessionId, 0, bytes);
            if (!written.ok) throw new Error(written.error);
            return api.finishExportStream(stream.sessionId);
          }, format);
          assert.equal(result.ok, false);
          assert.match(result.error, /Injected packaged export disk full/);
          assert.deepEqual(await fs.readFile(destination), originalBytes);
        } finally {
          await app.evaluate(() => {
            process.getBuiltinModule('fs').promises.open = global.smokeOriginalOpen;
            delete global.smokeOriginalOpen;
          });
        }
      }
      report.passed.push('failed packaged image/MP4 replacement preserves completed export bytes');
      await page.screenshot({ path: path.join(reportDir, 'editor.png') });
      assert.deepEqual(report.errors, []);
      await bounded(app.close(), 15000, 'clean shutdown');
      assert.equal(child.exitCode, 0);
      app = null;
      report.passed.push('clean shutdown');
      report.externalRequests = (await Promise.all(networkLogs.map(externalRequestsInNetLog))).flat();
      assert.deepEqual(report.externalRequests, [], 'Offline editing flows must make no external web requests');
      report.passed.push('no external web requests observed during startup, editing, recovery, save/reopen and export');
      if (report.wayland) {
        verifyWaylandSurface(log);
        report.wayland.surfaceCommitObserved = true;
      }
      report.ok = true;
    })(), 180000, 'Linux smoke test');
  } catch (error) {
    report.ok = false;
    report.failure = error.stack || String(error);
    if (page && !page.isClosed()) {
      try {
        await page.screenshot({ path: path.join(reportDir, 'failure.png'), timeout: 5000 });
        report.editorState = await page.evaluate(() => ({
          safety: window.SoapyPanels?.debug?.video?.getProjectSafetyState(),
          dialogs: [...document.querySelectorAll('dialog[open], [role="dialog"]')].filter(el => el.getClientRects().length).map(el => ({ id: el.id, text: el.textContent.slice(0, 500) })),
        }));
      } catch { /* Preserve the original failure if the renderer is unavailable. */ }
    }
    throw error;
  } finally {
    if (app) {
      try { await bounded(app.close(), 5000, 'cleanup'); }
      catch { child?.kill('SIGKILL'); }
    }
    await fs.writeFile(path.join(reportDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
    await fs.writeFile(path.join(reportDir, 'electron.log'), log);
    await fs.rm(temporary, { recursive: true, force: true });
    console.log(JSON.stringify(report, null, 2));
  }
}
main().catch(error => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
