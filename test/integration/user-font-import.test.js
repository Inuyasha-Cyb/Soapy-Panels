const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createUserAssetStore } = require('../../app/main/user-assets');
const assets = path.resolve(__dirname, '../../app/renderer/assets/fonts');
const regular = path.join(assets, 'Figtree/static/Figtree-Regular.ttf');

async function fixture(t, handlers = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-font-import-'));
  const store = createUserAssetStore();
  store.initialize(path.join(root, 'profile'), handlers);
  t.after(async () => { store.close(); await fs.rm(root, { recursive: true, force: true }); });
  return { root, store, fonts: path.join(root, 'profile/fonts') };
}

test('font folder import handles nested supported extensions, duplicates and malformed metadata without replacing files', async t => {
  const { root, store, fonts } = await fixture(t);
  const source = path.join(root, 'source');
  await fs.mkdir(path.join(source, 'nested'), { recursive: true });
  await fs.copyFile(regular, path.join(source, 'Regular.ttf'));
  await fs.copyFile(path.join(assets, 'avara/Avara.otf'), path.join(source, 'nested/Face.otf'));
  // Invalid WOFF data exercises metadata fallback and extension discovery, not font decoding.
  for (const ext of ['woff', 'woff2']) await fs.writeFile(path.join(source, `Broken.${ext}`), 'invalid-font');
  await fs.writeFile(path.join(source, 'ignore.txt'), 'not a font');
  assert.deepEqual(store.importUserFontFolder(source), { ok: true, imported: 4, skipped: 0 });
  const original = await fs.readFile(path.join(fonts, 'Regular.ttf'));
  await fs.writeFile(path.join(source, 'Regular.ttf'), 'replacement');
  assert.deepEqual(store.importUserFontFolder(source), { ok: true, imported: 0, skipped: 4 });
  assert.deepEqual(await fs.readFile(path.join(fonts, 'Regular.ttf')), original);
  const entries = await store.loadUserFontsAsync({ force: true });
  assert.equal(entries.length, 4);
  const figtree = entries.find(f => f.family === 'Figtree');
  assert.ok(figtree); assert.ok(figtree.coverageRanges.length);
  assert.equal(figtree.style, 'normal'); assert.equal(figtree.weight, '400');
  const broken = entries.filter(f => f.href.endsWith('.woff') || f.href.endsWith('.woff2'));
  assert.equal(broken.length, 2);
  for (const entry of broken) assert.ok(!entry.coverageRanges?.length);
  assert.ok(entries.every(f => f.href.startsWith('file:')));
});

test('async font loading shares pending work and filesystem changes refresh cached entries', async t => {
  const changes = [];
  const { store, fonts } = await fixture(t, { onFontsChanged: entries => changes.push(entries) });
  const first = store.loadUserFontsAsync({ force: true });
  const second = store.loadUserFontsAsync({ force: true });
  assert.equal(first, second);
  assert.deepEqual(await first, []);
  await fs.copyFile(regular, path.join(fonts, 'Added.ttf'));
  await waitFor(() => changes.some(entries => entries.some(f => f.family === 'Figtree')));
  assert.equal(store.readUserFontsCached().length, 1);
  await fs.unlink(path.join(fonts, 'Added.ttf'));
  await waitFor(() => changes.length >= 2 && changes.at(-1).length === 0);
  assert.deepEqual(store.readUserFontsCached(), []);
  store.close();
  const count = changes.length;
  await fs.copyFile(regular, path.join(fonts, 'AfterClose.ttf'));
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(changes.length, count, 'closed watchers must not deliver new events');
});

async function waitFor(predicate) {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, 'font watcher failed to refresh within five seconds');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}
