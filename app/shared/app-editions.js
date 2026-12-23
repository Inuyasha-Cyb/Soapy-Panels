const APP_EDITIONS = Object.freeze({ LINUX_COMMUNITY: 'linux-community' });
const EDITION_DEFINITIONS = Object.freeze({
  'linux-community': Object.freeze({
    id: 'linux-community',
    platform: 'linux',
    storePurchasesEnabled: false,
  }),
});
function getEditionDefinition(id) {
  return Object.hasOwn(EDITION_DEFINITIONS, id)
    ? EDITION_DEFINITIONS[id]
    : null;
}
function defaultEditionForPlatform(platform) {
  return platform === 'linux' ? 'linux-community' : '';
}
function assertEditionForPlatform(id, platform) {
  const definition = getEditionDefinition(id);
  if (!definition)
    throw new Error(`Unknown Soapy Panels edition: ${id || '(missing)'}.`);
  if (platform !== 'linux')
    throw new Error('This Soapy Panels edition supports Linux only.');
  return definition;
}
function deriveAppCapabilities(id) {
  if (!getEditionDefinition(id))
    throw new Error(`Unknown Soapy Panels edition: ${id}.`);
  return Object.freeze({
    adsEnabled: false,
    storePurchasesEnabled: false,
    premiumThemes: true,
    premiumMp4Export: true,
  });
}
function createAppState(id) {
  return { edition: id, capabilities: deriveAppCapabilities(id) };
}
module.exports = {
  APP_EDITIONS,
  EDITION_DEFINITIONS,
  getEditionDefinition,
  defaultEditionForPlatform,
  assertEditionForPlatform,
  deriveAppCapabilities,
  createAppState,
};
