const assert = require('node:assert/strict');

const forbidden = [
  /(?:require\s*\(\s*|from\s*)['"](?:node:)?(?:http|https|http2|net|tls|dgram|dns)['"]/,
  /\b(?:autoUpdater|crashReporter|openExternal|purchaseMonetizationProduct|refreshMonetizationStatus|queryEntitlements)\b/,
  /\bnew\s+(?:WebSocket|EventSource)\s*\(/,
  /['"](?:https?|wss?|ftp):\/\/(?!www\.w3\.org\/2000\/svg['"])/,
];

function checkOfflineSource(relativePath, source) {
  if (relativePath === 'app/main/donation-links.js') {
    // Permit each fixed URL and the single handoff only in this small module.
    // Additional URLs/calls and all other network primitives still fail below.
    source = source
      .replace("'https://www.patreon.com/cw/SoapyPanels'", "'approved-patreon'")
      .replace("'https://ko-fi.com/soapypanels'", "'approved-kofi'")
      .replace('shell.openExternal(url)', 'approvedDonationHandoff(url)');
  }
  for (const pattern of forbidden) {
    assert.ok(
      !pattern.test(source),
      `External service primitive in ${relativePath}: ${pattern}`,
    );
  }
}

module.exports = { checkOfflineSource };
