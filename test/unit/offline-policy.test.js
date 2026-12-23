const test = require('node:test');
const assert = require('node:assert/strict');
const { isLocalRequest } = require('../../app/main/offline-policy');
const { resolveAppEdition } = require('../../app/main/app-edition');

test('offline URL policy rejects internet, loopback servers and remote file hosts', () => {
  for (const url of [
    'https://example.com/image.png',
    'http://127.0.0.1:8080/',
    'http://[::1]/',
    'wss://example.com/',
    'ws://localhost:9000/',
    'ftp://example.com/',
    'file://server/share/art.png',
    'app://example.com/index.html',
    'blob:https://example.com/id',
    'not a URL',
    'chrome://settings/',
  ])
    assert.equal(isLocalRequest(url), false, url);
  for (const url of [
    'app://index.html/',
    'app://index.html/assets/fonts/font.ttf',
    'file:///tmp/local.png',
    'data:image/png;base64,AA==',
    'blob:app://index.html/local-id',
    'chrome-extension://pdf-viewer/index.html',
    'chrome://resources/js/assert.js',
  ])
    assert.equal(isLocalRequest(url), true, url);
});

test('development settings cannot enable another edition or platform', () => {
  const app = { isPackaged: false };
  assert.equal(
    resolveAppEdition(app, { platform: 'linux', env: {} }),
    'linux-community',
  );
  assert.throws(
    () =>
      resolveAppEdition(app, {
        platform: 'linux',
        env: { SOAPY_DEV_EDITION: 'windows-store' },
      }),
    /Unknown/,
  );
  assert.throws(
    () =>
      resolveAppEdition(app, {
        platform: 'win32',
        env: { SOAPY_DEV_EDITION: 'linux-community' },
      }),
    /Linux only/,
  );
});
