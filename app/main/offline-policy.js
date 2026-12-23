const configuredSessions = new WeakSet();

function isLocalRequest(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'app:') return url.hostname === 'index.html';
    // Bundled Chromium PDF viewer modules, not a network origin.
    if (url.protocol === 'chrome:') return url.hostname === 'resources';
    if (url.protocol === 'file:')
      return !url.hostname || url.hostname === 'localhost';
    if (url.protocol === 'blob:') return isLocalRequest(url.pathname);
    return ['data:', 'devtools:', 'chrome-extension:'].includes(url.protocol);
  } catch {
    return false;
  }
}

function configureOfflineSession(session) {
  if (configuredSessions.has(session)) return;
  session.setSpellCheckerEnabled(false);
  session.setSpellCheckerLanguages([]);
  session.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isLocalRequest(details.url) });
  });
  configuredSessions.add(session);
}

// Register before app.whenReady; also configure defaultSession explicitly there.
function registerOfflinePolicy(app) {
  app.on('session-created', configureOfflineSession);
}

module.exports = {
  isLocalRequest,
  configureOfflineSession,
  registerOfflinePolicy,
};
