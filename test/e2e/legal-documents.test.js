const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { externalRequestsInNetLog } = require('../../tools/testing/network-log');
const { launchTestApp, dismissStartupOverlays, closeTestApp } = require('../support/electron-app');

async function waitForValue(read, predicate, message) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail(message);
}

test('Help renders both legal PDFs and opens physical documents through trusted IPC', { timeout: 120000 }, async () => {
  const executablePath = process.env.SOAPY_LEGAL_TEST_EXECUTABLE;
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-legal-network-'));
  const netLog = path.join(temporary, 'network.json');
  let session;
  try {
    session = await launchTestApp({
      ...(executablePath ? { executablePath: path.resolve(executablePath) } : {}),
      args: [`--log-net-log=${netLog}`],
    });
  } catch (error) {
    await fs.rm(temporary, { recursive: true, force: true });
    throw error;
  }
  const { app, page } = session;
  page.setDefaultTimeout(15000);
  const frameErrors = [];
  let linux = false;
  let documentChecksPassed = false;
  page.on('console', message => {
    if (/refused to frame|violates.*frame-src|framing.*violates/i.test(message.text())) {
      frameErrors.push(message.text());
    }
  });
  try {
    if (executablePath) {
      assert.deepEqual(await app.evaluate(({ app, BrowserWindow }) => ({
        packaged: app.isPackaged,
        noSandbox: app.commandLine.hasSwitch('no-sandbox'),
        sandbox: BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences().sandbox,
      })), { packaged: true, noSandbox: false, sandbox: true });
    }
    await dismissStartupOverlays(page);
    await app.evaluate(({ shell }) => {
      globalThis.legalOriginalOpenPath = shell.openPath;
      globalThis.legalOpenCalls = [];
      globalThis.legalOpenError = '';
      shell.openPath = async file => {
        globalThis.legalOpenCalls.push(file);
        return globalThis.legalOpenError;
      };
    });
    const reportDir = process.env.SOAPY_LEGAL_TEST_REPORT_DIR;
    if (reportDir) await fs.mkdir(reportDir, { recursive: true });
    const state = await page.evaluate(() => window.electronApi.getStartupState());
    linux = state.edition === 'linux-community';
    assert.equal(await app.evaluate(({ session }) => session.defaultSession.isSpellCheckerEnabled()), !linux);
    assert.equal(await page.locator('#mi-help-terms').textContent(), linux ? 'Licenses and Notices' : 'Terms of Service');
    let openCount = 0;
    for (const id of ['privacy', 'terms', 'privacy']) {
      const name = linux
        ? (id === 'privacy' ? 'Soapy_Panels_Linux_Privacy_Notice.pdf' : 'Soapy_Panels_Linux_Terms_and_License.pdf')
        : (id === 'privacy' ? 'Soapy_Panels_Privacy_Policy.pdf' : 'Soapy_Panels_Terms_of_Service.pdf');
      assert.equal(state.helpDocuments[id].fileName, `legal/${name}`);
      await page.click('#menu-help');
      await page.click(`#mi-help-${id}`);
      const frame = page.locator('.help-doc-frame');
      const expectedUrl = await page.evaluate(name => new URL(`docs/legal/${name}`, document.baseURI).href, name);
      assert.equal(await frame.getAttribute('src'), expectedUrl);
      assert.equal(await frame.getAttribute('title'), id === 'privacy' ? 'Privacy Notice' : linux ? 'Licenses and Notices' : 'Terms of Service');
      const viewer = await waitForValue(
        async () => page.frames().find(f => f.url().startsWith('chrome-extension://')),
        Boolean, 'Chromium PDF viewer must initialize',
      );
      await viewer.waitForFunction(() => document.querySelector('pdf-viewer')?.loadProgress_ === 100);
      assert.equal(await viewer.locator('#plugin').getAttribute('original-url'), expectedUrl);
      const content = await waitForValue(async () => {
        for (const candidate of page.frames().filter(f => f.url() === expectedUrl)) {
          if (await candidate.locator('#sizer').count()) return candidate;
        }
      }, Boolean, 'PDF pages must be laid out');
      await content.waitForFunction(() => document.querySelector('#sizer').getBoundingClientRect().height > 500);
      if (reportDir) await frame.screenshot({ path: path.join(reportDir, `${id}.png`) });
      await content.evaluate(() => window.scrollTo(0, 350));
      await content.waitForFunction(() => window.scrollY > 0);

      await page.locator('#helpDialogContent [data-help-doc-open]:visible').click();
      openCount++;
      const calls = await waitForValue(
        () => app.evaluate(() => globalThis.legalOpenCalls),
        values => values.length === openCount, 'System viewer button must invoke the opener',
      );
      const file = calls.at(-1);
      assert.ok(path.isAbsolute(file));
      assert.equal(path.basename(file), name);
      if (executablePath) assert.ok(!file.split(path.sep).includes('app.asar'));
      const bytes = await fs.readFile(file);
      assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
      const pdfTitle = linux
        ? `Soapy Panels for Linux ${id === 'privacy' ? 'Privacy Notice' : '\u2014 Licenses and Notices'}`
        : `Soapy Panels ${id === 'privacy' ? 'Privacy Notice' : 'Terms of Use'}`;
      assert.ok(bytes.includes(Buffer.from(`/Title (${pdfTitle.replace(/\u2014/g, "\\204")})`)), 'PDF metadata must identify the correct edition and document');
      assert.deepEqual(bytes, await fs.readFile(path.join(__dirname, '../../app/renderer/docs/legal', name)));
      await page.locator('#helpOverlay [data-help-close]').first().click();
      assert.equal(await page.locator('#helpOverlay').isVisible(), false);
    }

    if (linux) {
      assert.equal(await page.locator('#mi-help-licenses').isVisible(), false);
      await page.click('#menu-help');
      await page.click('#mi-help-terms');
      assert.equal(await page.locator('#mi-help-licenses').getAttribute('hidden'), '');
      const overview = page.locator('[data-license-tab="overview"]');
      const full = page.locator('[data-license-tab="full"]');
      assert.equal(await overview.getAttribute('aria-selected'), 'true');
      await overview.focus();
      await page.keyboard.press('ArrowRight');
      assert.equal(await full.getAttribute('aria-selected'), 'true');
      const text = page.locator('.help-license-text');
      await page.waitForFunction(() => document.querySelector('.help-license-text').getAttribute('aria-busy') === 'false');
      const expected = await fs.readFile(path.join(__dirname, '../../packaging/OPEN_SOURCE_NOTICES.txt'), 'utf8');
      assert.equal(await text.textContent(), expected);
      assert.equal(await text.locator('*').count(), 0, 'License text must never become HTML');
      await text.focus();
      await page.keyboard.press('PageDown');
      await page.waitForFunction(() => document.querySelector('.help-license-text').scrollTop > 0);
      assert.equal(await text.evaluate(el => getComputedStyle(el).whiteSpace), 'pre-wrap');
      assert.equal(await text.evaluate(el => getComputedStyle(el).userSelect), 'text');
      if (reportDir) await page.locator('#helpDialogContent').screenshot({ path: path.join(reportDir, 'full-licenses.png') });
      await page.click('[data-help-doc-open="licenses"]');
      openCount++;
      const calls = await waitForValue(() => app.evaluate(() => globalThis.legalOpenCalls), values => values.length === openCount, 'Text editor must receive the notices');
      assert.equal(await fs.readFile(calls.at(-1), 'utf8'), expected);
      await full.focus();
      await page.keyboard.press('Home');
      assert.equal(await overview.getAttribute('aria-selected'), 'true');
      await page.keyboard.press('End');
      assert.equal(await full.getAttribute('aria-selected'), 'true');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#helpOverlay').isVisible(), false);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'menu-help');

      // A read failure stays in the dialog and can be retried without losing access.
      await page.evaluate(() => {
        window.originalLegalFetch = window.fetch;
        window.failLegalFetch = true;
        window.fetch = (...args) => window.failLegalFetch && String(args[0]).endsWith('OPEN_SOURCE_NOTICES.txt')
          ? Promise.reject(new Error('Injected read failure')) : window.originalLegalFetch(...args);
      });
      await page.click('#menu-help');
      await page.click('#mi-help-terms');
      assert.equal(await overview.getAttribute('aria-selected'), 'true');
      await full.click();
      await page.locator('[data-license-retry]').waitFor({ state: 'visible' });
      assert.match(await page.locator('.help-license-status').textContent(), /Unable to load/);
      await page.evaluate(() => { window.failLegalFetch = false; });
      await page.click('[data-license-retry]');
      await page.waitForFunction(() => document.querySelector('.help-license-text').textContent.includes('Apache License'));
      assert.equal(await text.textContent(), expected);
      await page.evaluate(() => { window.fetch = window.originalLegalFetch; });
      await page.keyboard.press('Escape');
      const labels = {
        en: 'Licenses and Notices', es: 'Licencias y avisos', de: 'Lizenzen und Hinweise',
        fr: 'Licences et mentions', id: 'Lisensi dan Pemberitahuan', ja: 'ライセンスと通知',
        ru: 'Лицензии и уведомления', uk: 'Ліцензії та повідомлення', 'zh-hans': '许可证与声明',
      };
      for (const [locale, label] of Object.entries(labels)) {
        await page.evaluate(locale => window.SoapyPanels.i18n.setLocale(locale), locale);
        await page.click('#menu-help');
        assert.equal(await page.locator('#mi-help-terms').textContent(), label);
        assert.equal(await page.locator('#mi-help-licenses').isVisible(), false);
        await page.click('#mi-help-terms');
        assert.equal(await page.locator('#helpOverlay [data-help-title]').textContent(), label);
        assert.ok(await overview.textContent());
        assert.ok(await full.textContent());
        await page.keyboard.press('Escape');
      }
      await page.evaluate(() => window.SoapyPanels.i18n.setLocale('en'));

    }

    for (const id of ['../../etc/passwd', 'constructor', 'unknown']) {
      const result = await page.evaluate(id => window.electronApi.openHelpDoc(id), id);
      assert.equal(result.ok, false);
    }
    assert.equal(await app.evaluate(() => globalThis.legalOpenCalls.length), openCount);
    await app.evaluate(() => { globalThis.legalOpenError = 'No PDF viewer available'; });
    await page.click('#menu-help');
    await page.click('#mi-help-terms');
    await page.evaluate(() => {
      window.legalAlerts = [];
      window.alert = message => window.legalAlerts.push(message);
    });
    await page.locator('#helpDialogContent [data-help-doc-open]:visible').click();
    await page.waitForFunction(() => window.legalAlerts.length === 1);
    assert.deepEqual(await page.evaluate(() => window.legalAlerts), ['Unable to open the document.']);
    assert.deepEqual(frameErrors, []);
    assert.deepEqual(session.errors, []);
    documentChecksPassed = true;
  } finally {
    await app.evaluate(({ shell }) => {
      if (globalThis.legalOriginalOpenPath) shell.openPath = globalThis.legalOriginalOpenPath;
    }).catch(() => {});
    await closeTestApp(session);
    try {
      const requests = await externalRequestsInNetLog(netLog);
      if (process.env.SOAPY_LEGAL_TEST_REPORT_DIR) {
        await fs.copyFile(netLog, path.join(process.env.SOAPY_LEGAL_TEST_REPORT_DIR, 'network.json'));
      }
      if (linux && documentChecksPassed) assert.deepEqual(requests, [], 'Startup and legal document viewing must make no external web requests');
    } finally {
      await fs.rm(temporary, { recursive: true, force: true });
    }
  }
});
