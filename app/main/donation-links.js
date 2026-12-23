// Only provider IDs cross IPC. Never accept a URL or attach project/user data.
const DONATION_PAGES = Object.freeze({
  patreon: 'https://www.patreon.com/cw/SoapyPanels',
  kofi: 'https://ko-fi.com/soapypanels',
});

async function openDonationPage(provider, shell) {
  if (
    typeof provider !== 'string' ||
    !Object.hasOwn(DONATION_PAGES, provider)
  ) {
    return { ok: false, error: 'Unknown donation page.' };
  }
  const url = DONATION_PAGES[provider];
  try {
    await shell.openExternal(url);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to open the donation page.' };
  }
}

module.exports = { openDonationPage };
