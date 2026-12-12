const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');
const executablePath = process.env.SOAPY_LOCALIZATION_EXECUTABLE;
async function setup(options) {
  const session = await launchTestApp({ executablePath, ...options });
  session.page.setDefaultTimeout(12000);
  if (executablePath)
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
}
async function switchLocale(page, locale) {
  await page.evaluate(
    (locale) => window.SoapyPanels.i18n.setLocale(locale),
    locale,
  );
  await page.waitForFunction(
    (locale) => document.documentElement.lang.toLowerCase() === locale,
    locale,
  );
}
async function assertKey(page, selector, key, attribute) {
  const result = await page
    .locator(selector)
    .first()
    .evaluate(
      (element, { key, attribute }) => ({
        actual: attribute
          ? element.getAttribute(attribute)
          : element.textContent,
        expected: window.SoapyPanels.i18n.t(key),
      }),
      { key, attribute },
    );
  assert.equal(result.actual.trim(), result.expected, `${selector} (${key})`);
}
test(
  'all languages update open Linux picker and gradients without changing artwork, focus or drafts',
  { timeout: 120000 },
  async () => {
    const session = await setup(),
      { page } = session;
    try {
      await dismissStartupOverlays(page);
      await page.evaluate(async () => {
        document.querySelector('[data-bubble-type="speech"]').click();
        const project = window.SoapyPanels.debug.effects.takeProjectSnapshot();
        project.bubbles[0].text = 'Open Project — Color — Meu balão';
        await window.SoapyPanels.debug.effects.restoreProject(project);
      });
      await page.click('#footerTabColor');
      await page.locator('#bgColor').evaluate((el) => el.click());
      const hex = page.locator('[data-color-hex]');
      await hex.fill('invalid');
      const before = await page.evaluate(() =>
        window.SoapyPanels.debug.video.takeProjectSnapshot(),
      );
      const history = await page.evaluate(() =>
        window.SoapyPanels.debug.undo.captureState(),
      );
      for (const locale of [
        'es',
        'de',
        'fr',
        'ru',
        'uk',
        'id',
        'ja',
        'zh-hans',
        'pt-br',
        'en',
      ]) {
        await switchLocale(page, locale);
        assert.equal(await hex.inputValue(), 'invalid');
        assert.equal(
          await hex.evaluate((el) => document.activeElement === el),
          true,
        );
        await assertKey(page, '[data-color-label="hue"]', 'colorPicker.hue');
        await assertKey(page, '[data-color-message]', 'colorPicker.invalid');
        await assertKey(
          page,
          '[data-color-pick]',
          'colorSampler.pick',
          'title',
        );
        await assertKey(page, '#mi-new', 'menu.newProject');
        await assertKey(page, '#mi-recovery', 'recovery.manage');
        const mismatches = await page.evaluate(() =>
          Array.from(document.querySelectorAll('[data-i18n]'))
            .filter(
              (el) =>
                el.checkVisibility() &&
                el.textContent.trim() !==
                  window.SoapyPanels.i18n.t(el.dataset.i18n).trim(),
            )
            .map((el) => ({ key: el.dataset.i18n, text: el.textContent })),
        );
        assert.deepEqual(mismatches, [], `${locale} visible keyed labels`);
        const after = await page.evaluate(() =>
          window.SoapyPanels.debug.video.takeProjectSnapshot(),
        );
        assert.deepEqual(after, before, `${locale} must not mutate artwork`);
        assert.deepEqual(
          await page.evaluate(() =>
            window.SoapyPanels.debug.undo.captureState(),
          ),
          history,
        );
      }
      await page.keyboard.press('Escape');
      await page
        .locator('.color-gradient-button[data-gradient-target="bgColor"]')
        .evaluate((el) => el.click());
      await page.locator('.gradient-stop input[type=color]').first().click();
      await hex.fill('#2468ac');
      // Live color previews are applied on the next animation frame.
      await page.waitForFunction(() =>
        document.querySelector('.gradient-stop input[type=color]').value === '#2468ac',
      );
      const draft = await page
        .locator('.gradient-stop input[type=color]')
        .first()
        .inputValue();
      await switchLocale(page, 'pt-br');
      assert.equal(await hex.inputValue(), '#2468ac');
      assert.equal(
        await page
          .locator('.gradient-stop input[type=color]')
          .first()
          .inputValue(),
        draft,
      );
      await assertKey(page, '.gradient-stop-caption', 'gradient.start');
      await page.keyboard.press('Escape');
      await page.locator('[data-gradient-cancel]').click();
      assert.deepEqual(
        await page.evaluate(() =>
          window.SoapyPanels.debug.video.takeProjectSnapshot(),
        ),
        before,
      );
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
    }
  },
);
test(
  'Portuguese is offered at first launch and survives restart with localized Help',
  { timeout: 120000 },
  async () => {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-locale-'));
    let session;
    try {
      session = await setup({ profile });
      const { page } = session;
      const option = page.locator('[data-locale-option="pt-br"]');
      await option.waitFor();
      assert.match(await option.innerText(), /Português \(Brasil\)/);
      await option.click();
      assert.equal(await page.locator('html').getAttribute('lang'), 'pt-BR');
      await page.locator('#helpOverlay').waitFor({ state: 'hidden' });
      await assertKey(page, '#mi-new', 'menu.newProject');
      await closeTestApp(session);
      session = await setup({ profile });
      assert.equal(
        await session.page.locator('html').getAttribute('lang'),
        'pt-BR',
      );
      await dismissStartupOverlays(session.page);
      await session.page.locator('#mi-recovery').evaluate((el) => el.click());
      await assertKey(
        session.page,
        '#projectRecoveryDialog [data-i18n="recovery.title"]',
        'recovery.title',
      );
      await switchLocale(session.page, 'de');
      await assertKey(session.page, '#projectRecoveryError', 'recovery.empty');
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
      await fs.rm(profile, { recursive: true, force: true });
    }
  },
);

test(
  'style-code drafts, export settings, native save labels and dynamic keyed controls follow the language',
  { timeout: 90000 },
  async () => {
    const session = await setup(),
      { page } = session;
    try {
      await dismissStartupOverlays(page);
      await page.locator('#btnImportStyleCode').evaluate((el) => el.click());
      const code = page.locator('#styleCodeText');
      await code.fill('my unfinished style code');
      await page.locator('#btnStyleCodeApply').click();
      await code.focus();
      await code.evaluate((el) => el.setSelectionRange(3, 12));
      for (const locale of ['de', 'pt-br', 'ja']) {
        await switchLocale(page, locale);
        await assertKey(page, '#styleCodeHelp', 'styleCode.importHelp');
        await assertKey(page, '#styleCodeError', 'ui.that_code_is_not_valid');
        assert.equal(await code.inputValue(), 'my unfinished style code');
        assert.deepEqual(
          await code.evaluate((el) => [
            el.selectionStart,
            el.selectionEnd,
            el === document.activeElement,
          ]),
          [3, 12, true],
        );
      }
      await page.locator('[data-style-code-close]').click();
      await page.click('#menu-file');
      await page.click('#mi-exp-mp4');
      for (const locale of ['es', 'de', 'pt-br']) {
        await switchLocale(page, locale);
        await assertKey(
          page,
          '#mp4ExportSettingsOverlay [data-i18n="mp4Settings.title"]',
          'mp4Settings.title',
        );
        assert.equal(
          await page
            .locator(
              '#mp4ExportSettingsOverlay [data-mp4-plus-callout]:visible',
            )
            .count(),
          0,
        );
      }
      await page.locator('[data-mp4-settings-cancel]').click();
      await session.app.evaluate(({ dialog }) => {
        dialog.showSaveDialog = async (_window, options) => {
          globalThis.localizationSaveOptions = options;
          return { canceled: true };
        };
      });
      await page.click('#menu-file');
      await page.click('#mi-exp-png');
      await page.waitForTimeout(200);
      const native = await session.app.evaluate(
        () => globalThis.localizationSaveOptions,
      );
      assert.equal(native.title, 'Exportar');
      assert.equal(native.buttonLabel, 'Salvar');
      assert.equal(native.filters[0].name, 'Imagem PNG');
      await page.evaluate(() => {
        const button = document.createElement('button');
        button.id = 'late-localized-control';
        button.dataset.i18n = 'menu.saveProject';
        button.dataset.i18nTitle = 'menu.openProject';
        button.textContent = 'Save Project';
        document.body.append(button);
      });
      await assertKey(page, '#late-localized-control', 'menu.saveProject');
      await assertKey(
        page,
        '#late-localized-control',
        'menu.openProject',
        'title',
      );
      assert.deepEqual(session.errors, []);
    } finally {
      await closeTestApp(session);
    }
  },
);
