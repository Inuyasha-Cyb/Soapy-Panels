const test = require('node:test');
const assert = require('node:assert/strict');
const { openDonationPage } = require('../../app/main/donation-links');

test('donations open only fixed provider URLs without additional data', async () => {
  const calls = [];
  const shell = { openExternal: async (...args) => calls.push(args) };
  for (const provider of ['patreon', 'kofi']) {
    assert.deepEqual(await openDonationPage(provider, shell), { ok: true });
  }
  assert.deepEqual(calls, [
    ['https://www.patreon.com/cw/SoapyPanels'],
    ['https://ko-fi.com/soapypanels'],
  ]);
  for (const provider of [
    null,
    {},
    ['kofi'],
    '__proto__',
    'constructor',
    '',
    'https://example.com',
    'https://ko-fi.com/soapypanels?project=secret',
    'kofi?project=secret',
  ]) {
    assert.equal((await openDonationPage(provider, shell)).ok, false);
  }
  assert.equal(calls.length, 2);
});

test('a browser launch failure is reported without exposing native error details', async () => {
  assert.deepEqual(
    await openDonationPage('kofi', {
      openExternal: async () => {
        throw new Error('/private/profile/path');
      },
    }),
    { ok: false, error: 'Unable to open the donation page.' },
  );
});
