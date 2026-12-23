#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const espree = require('espree');
const root = path.resolve(__dirname, '../..');
const directory = path.join(root, 'app/renderer/src/i18n/locales');
const expectedLocales = [
  'en',
  'es',
  'de',
  'fr',
  'ru',
  'uk',
  'id',
  'ja',
  'zh-hans',
  'pt-br',
];
function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach((child) => walk(child, visit));
    else if (value && typeof value === 'object') walk(value, visit);
  }
}
function placeholders(value) {
  return [...new Set(String(value).match(/\{[A-Za-z0-9_]+\}/g) || [])]
    .sort()
    .join(',');
}
function readCatalogs() {
  const context = vm.createContext({ window: {} });
  for (const locale of expectedLocales)
    vm.runInContext(
      fs.readFileSync(path.join(directory, `${locale}.js`), 'utf8'),
      context,
    );
  return context.window.SoapyPanels.i18nLocales;
}
function validateCatalogs(catalogs, exceptions) {
  const errors = [];
  const english = catalogs.en.strings;
  const keys = Object.keys(english);
  for (const locale of expectedLocales) {
    const catalog = catalogs[locale];
    if (!catalog?.label || !catalog?.lang) {
      errors.push(`${locale}: missing catalog metadata`);
      continue;
    }
    const strings = catalog.strings;
    for (const key of Object.keys(strings))
      if (!(key in english)) errors.push(`${locale}.${key}: unknown key`);
    for (const key of keys) {
      const value = strings[key];
      const reference = english[key];
      if (typeof value !== typeof reference || !value) {
        errors.push(`${locale}.${key}: missing or wrong type`);
        continue;
      }
      const forms =
        typeof value === 'object' ? Object.entries(value) : [['text', value]];
      if (typeof value === 'object') {
        for (const form of new Intl.PluralRules(catalog.lang).resolvedOptions()
          .pluralCategories) {
          if (!value[form])
            errors.push(`${locale}.${key}: missing plural ${form}`);
        }
      }
      const signature = placeholders(
        typeof reference === 'object' ? reference.other : reference,
      );
      for (const [form, text] of forms) {
        if (typeof text !== 'string' || !text.trim())
          errors.push(`${locale}.${key}.${form}: empty translation`);
        if (placeholders(text) !== signature)
          errors.push(`${locale}.${key}.${form}: placeholder mismatch`);
        if (/Z[XZ]QPH\d/i.test(text))
          errors.push(`${locale}.${key}: unfinished translation token`);
      }
      if (
        locale !== 'en' &&
        JSON.stringify(value) === JSON.stringify(reference)
      ) {
        const exception = exceptions[locale]?.[key];
        if (!exception?.reason || exception.value !== value)
          errors.push(`${locale}.${key}: unreviewed English value`);
      }
    }
    for (const [key, exception] of Object.entries(exceptions[locale] || {})) {
      if (strings[key] !== exception.value || english[key] !== exception.value)
        errors.push(`${locale}.${key}: stale identical-term exception`);
    }
  }
  return errors;
}
function checkSourceKeys(catalogs) {
  const errors = [];
  const keys = catalogs.en.strings;
  const check = (key, file) => {
    if (typeof key === 'string' && !Object.hasOwn(keys, key))
      errors.push(`${file}: unknown translation key ${key}`);
  };
  const html = fs.readFileSync(
    path.join(root, 'app/renderer/index.html'),
    'utf8',
  );
  for (const match of html.matchAll(
    /data-i18n(?:-title|-aria-label|-placeholder|-tooltip|-alt)?="([^"]+)"/g,
  ))
    check(match[1], 'index.html');
  for (const locale of expectedLocales)
    if (!html.includes(`src/i18n/locales/${locale}.js`))
      errors.push(`index.html: missing ${locale} script`);
  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!['i18n', 'vendor'].includes(entry.name)) scan(file);
        continue;
      }
      if (!entry.name.endsWith('.js')) continue;
      const tree = espree.parse(fs.readFileSync(file, 'utf8'), {
        ecmaVersion: 'latest',
        sourceType: 'script',
      });
      walk(tree, (node) => {
        if (node.type !== 'CallExpression') return;
        const callee = node.callee;
        if (callee.type === 'Identifier' && ['tr', 't'].includes(callee.name))
          check(node.arguments[0]?.value, file);
        if (
          callee.type === 'MemberExpression' &&
          callee.object?.name === 'i18n'
        ) {
          const index = { t: 0, setText: 1, setAttribute: 2 }[
            callee.property.name
          ];
          if (index !== undefined) check(node.arguments[index]?.value, file);
        }
      });
    }
  }
  scan(path.join(root, 'app/renderer/src'));
  return errors;
}
function main() {
  const exceptions = JSON.parse(
    fs.readFileSync(path.join(directory, '../identical-terms.json'), 'utf8'),
  );
  const catalogs = readCatalogs();
  const errors = validateCatalogs(catalogs, exceptions);
  for (const locale of expectedLocales) {
    const source = fs.readFileSync(
      path.join(directory, `${locale}.js`),
      'utf8',
    );
    if (/Object\.assign|\.strings\s*\|\|/.test(source))
      errors.push(`${locale}: inherited catalog`);
    walk(espree.parse(source, { ecmaVersion: 'latest' }), (node) => {
      if (node.type !== 'ObjectExpression') return;
      const keys = new Set();
      for (const property of node.properties) {
        const key = property.key?.value ?? property.key?.name;
        if (keys.has(key)) errors.push(`${locale}: duplicate key ${key}`);
        keys.add(key);
      }
    });
  }
  errors.push(...checkSourceKeys(catalogs));
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else
    console.log(
      `Localization passed: ${expectedLocales.length} explicit catalogs, ${Object.keys(catalogs.en.strings).length} keys each; placeholders, plurals, source references and reviewed identical terms verified.`,
    );
}
if (require.main === module) main();
module.exports = { readCatalogs, validateCatalogs, placeholders };
