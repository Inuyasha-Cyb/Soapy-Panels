// Regression guard for first-party code. Dynamic tests and package inspection
// supplement this check; a source scan is not an operating-system firewall.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { checkOfflineSource } = require('./offline-source-policy');
const root = path.resolve(__dirname, '../..');
const metadata = require('../../package.json');
assert.equal(metadata.soapyEdition, 'linux-community');
for (const removed of [
  'app/main/monetization-store.js',
  'app/main/windows-store-bridge.js',
  'app/shared/monetization-products.js',
  'app/shared/monetization-status.js',
  'app/renderer/src/ui/ads.js',
  'app/renderer/styles/ads.css',
  'app/renderer/assets/ads',
  'tools/windows-store-helper',
  'tools/packaging/store-launcher',
  'packaging/electron-builder.json',
  'packaging/store-installed-identity.json',
])
  assert.equal(
    fs.existsSync(path.join(root, removed)),
    false,
    `${removed} must remain absent`,
  );
function inspect(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) inspect(file);
    else if (/\.(?:js|html|css)$/.test(entry.name)) {
      const source = fs.readFileSync(file, 'utf8');
      checkOfflineSource(path.relative(root, file).split(path.sep).join('/'), source);
    }
  }
}
for (const directory of [
  'app/main',
  'app/preload',
  'app/shared',
  'app/renderer/src',
])
  inspect(path.join(root, directory));
const entry = fs.readFileSync(path.join(root, metadata.main), 'utf8');
assert.match(entry, /registerOfflinePolicy\(app\)/);
assert.match(entry, /configureOfflineSession\(session\.defaultSession\)/);
assert.match(
  fs.readFileSync(path.join(root, 'app/main/window.js'), 'utf8'),
  /spellcheck:\s*false/,
);
console.log('Linux offline source guard passed');
