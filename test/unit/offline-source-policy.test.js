const test = require('node:test');
const assert = require('node:assert/strict');
const {
  checkOfflineSource,
} = require('../../tools/checks/offline-source-policy');

test('donation exception cannot permit other URLs, extra handoffs, or network clients', () => {
  const file = 'app/main/donation-links.js';
  const permitted =
    "const a = 'https://www.patreon.com/cw/SoapyPanels'; const b = 'https://ko-fi.com/soapypanels'; shell.openExternal(url);";
  assert.doesNotThrow(() => checkOfflineSource(file, permitted));
  assert.throws(() => checkOfflineSource('app/main/ipc.js', permitted));
  assert.throws(() =>
    checkOfflineSource(
      file,
      permitted.replace("soapypanels'", "soapypanels?project=secret'"),
    ),
  );
  for (const extra of [
    "const c = 'https://example.com';",
    'shell.openExternal(other);',
    "require('node:https');",
    "new WebSocket('wss://example.com');",
  ])
    assert.throws(() => checkOfflineSource(file, permitted + extra));
});
