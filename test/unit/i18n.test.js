const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {
  readCatalogs,
  validateCatalogs,
} = require('../../tools/checks/check-i18n');
const {
  normalizeExportSaveOptions,
} = require('../../app/main/export-save-targets');
const exceptions = require('../../app/renderer/src/i18n/identical-terms.json');
const runtime = fs.readFileSync(
  path.join(__dirname, '../../app/renderer/src/i18n/index.js'),
  'utf8',
);
function setup(stored = '') {
  const values = { 'sp.locale': stored };
  const context = {
    window: { SoapyPanels: { i18nLocales: readCatalogs() } },
    localStorage: {
      getItem: (key) => values[key],
      setItem: (key, value) => {
        values[key] = value;
      },
    },
    Intl,
  };
  vm.runInNewContext(runtime, context);
  return { i18n: context.window.SoapyPanels.i18n, values };
}
function element(textContent = '') {
  const attributes = {};
  return {
    textContent,
    isConnected: true,
    removeAttribute: (key) => {
      delete attributes[key];
    },
    getAttribute: (key) => attributes[key] ?? null,
    setAttribute: (key, value) => {
      attributes[key] = value;
    },
  };
}
test('all ten catalogs have explicit complete keys, CLDR plural forms and matching placeholders', () => {
  assert.deepEqual(validateCatalogs(readCatalogs(), exceptions), []);
});
test('catalog validation rejects omissions, wrong placeholders and unreviewed English fallback', () => {
  const catalogs = readCatalogs();
  delete catalogs.fr.strings['menu.openProject'];
  catalogs.de.strings['ui.image_number'] = 'Bild {wrong}';
  catalogs['pt-br'].strings['menu.file'] = catalogs.en.strings['menu.file'];
  const errors = validateCatalogs(catalogs, exceptions).join('\n');
  assert.match(errors, /fr.menu.openProject/);
  assert.match(errors, /de.ui.image_number.text: placeholder mismatch/);
  assert.match(errors, /pt-br.menu.file: unreviewed/);
});
test('Portuguese regional aliases normalize and persist; unsupported locales use English', () => {
  for (const alias of ['pt', 'pt-BR', 'PT_br', 'pt-PT']) {
    const { i18n, values } = setup(alias);
    assert.equal(i18n.getLocale(), 'pt-br');
    assert.equal(i18n.getCatalog('pt-br').lang, 'pt-BR');
    assert.equal(i18n.setLocale(alias), 'pt-br');
    assert.equal(values['sp.locale'], 'pt-br');
  }
  assert.equal(setup('unknown').i18n.getLocale(), 'en');
});
test('explicit dynamic bindings refresh without translating unbound user text or stale labels', () => {
  const { i18n } = setup();
  const label = element(),
    button = element(),
    user = element('Open Project'),
    removed = element();
  i18n.setText(label, 'ui.image_number', { number: 7 });
  i18n.setAttribute(button, 'title', 'menu.saveProject');
  i18n.setText(removed, 'menu.saveProject');
  removed.isConnected = false;
  i18n.setLocale('pt');
  assert.equal(label.textContent, 'Imagem 7');
  assert.equal(button.getAttribute('title'), i18n.t('menu.saveProject'));
  assert.equal(user.textContent, 'Open Project');
  assert.equal(removed.textContent, 'Save Project');
  label.textContent = 'My image title';
  i18n.setLocale('ja');
  assert.equal(label.textContent, 'My image title');
});
test('Russian plurals and Portuguese display numbers use the selected locale', () => {
  const { i18n } = setup('ru');
  for (const [count, word] of [
    [1, 'изображение'],
    [2, 'изображения'],
    [5, 'изображений'],
    [21, 'изображение'],
  ]) {
    assert.equal(i18n.t('counts.images', { count }), `${count} ${word}`);
  }
  i18n.setLocale('pt-br');
  assert.equal(i18n.formatNumber(1234.5), '1.234,5');
  assert.equal(i18n.t('counts.images', { count: 1000 }), '1.000 imagens');
});
test('native export labels allow localized text and reject malformed IPC labels', () => {
  const base = { mime: 'image/png' };
  const options = normalizeExportSaveOptions({
    ...base,
    title: 'Exportar',
    buttonLabel: 'Salvar',
    description: 'Imagem PNG',
  });
  assert.equal(options.title, 'Exportar');
  assert.equal(options.buttonLabel, 'Salvar');
  assert.equal(options.filters[0].name, 'Imagem PNG');
  assert.equal(normalizeExportSaveOptions(base).title, 'Export');
  for (const field of ['title', 'buttonLabel'])
    for (const bad of ['', '\nExport', 'x'.repeat(201), 12, {}]) {
      assert.throws(
        () => normalizeExportSaveOptions({ ...base, [field]: bad }),
        /Invalid export dialog label/,
      );
    }
});

test('optional font preload handles rejected loads and continues preloading other families', async () => {
  const source = fs.readFileSync(
    path.join(
      __dirname,
      '../../app/renderer/src/fonts/local-fonts/bootstrap.js',
    ),
    'utf8',
  );
  const tree = require('espree').parse(source, {
    ecmaVersion: 'latest',
    range: true,
  });
  let declaration;
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' && node.id.name === 'preloadFonts')
      declaration = node;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(tree);
  assert.ok(declaration);
  const loaded = [],
    warnings = [];
  const context = {
    document: {
      fonts: {
        load: (descriptor) => {
          loaded.push(descriptor);
          return descriptor.includes('Unavailable')
            ? Promise.reject(new Error('Font unavailable'))
            : Promise.resolve([]);
        },
      },
    },
    console: { warn: (...args) => warnings.push(args) },
  };
  vm.runInNewContext(source.slice(...declaration.range), context);
  context.preloadFonts([
    { family: 'Unavailable' },
    { family: 'Available' },
    { family: 'Available' },
  ]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loaded.length, 2);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0][1], /Unavailable/);
});
