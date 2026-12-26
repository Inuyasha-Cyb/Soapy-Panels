#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { checkOfflineSource } = require('./offline-source-policy');
const { getHelpDocuments } = require("../../app/shared/app-paths");

const root = path.resolve(__dirname, "..", "..");
const target = String(process.argv[2] || "linux").toLowerCase();
const TARGETS = {
  linux: {
    edition: "linux-community",
    unpacked: path.join(root, "dist", "linux", "linux-unpacked"),
  },
};

if (!TARGETS[target]) {
  console.error("package check failed: target must be linux");
  process.exit(1);
}

const profile = TARGETS[target];
const unpackedPath = process.argv[3] ? path.resolve(process.argv[3]) : profile.unpacked;
const resourcesPath = path.join(unpackedPath, "resources");
const asarPath = path.join(resourcesPath, "app.asar");
const noticesPath = path.join(resourcesPath, "legal", "OPEN_SOURCE_NOTICES.txt");

function fail(message) {
  console.error(`package check failed (${target}): ${message}`);
  process.exitCode = 1;
}

function loadAsar() {
  try {
    return require("@electron/asar");
  } catch {
    try {
      return require("asar");
    } catch (error) {
      throw new Error(`Unable to load an asar library. Run npm install first. ${error.message}`);
    }
  }
}

if (!fs.existsSync(asarPath)) {
  fail(`missing ${path.relative(root, asarPath)}; run npm run pack:${target} first`);
  process.exit(process.exitCode);
}

const asar = loadAsar();
const entries = new Set(asar.listPackage(asarPath).map((entry) => entry.replace(/\\/g, "/")));

function has(entry) {
  return entries.has(entry);
}

function hasPrefix(prefix) {
  for (const entry of entries) {
    if (entry === prefix || entry.startsWith(`${prefix}/`)) return true;
  }
  return false;
}

function readTextFromAsar(entry) {
  const archiveEntry = entry.replace(/^\//, "").replace(/\//g, path.sep);
  return asar.extractFile(asarPath, archiveEntry).toString("utf8");
}

// Validate transitive runtime dependencies inside the artifact, independently
// of the developer's node_modules directory (which can hide packaging omissions).
const checkedPackages = new Set();
function checkDependencies(manifestPath) {
  if (checkedPackages.has(manifestPath)) return;
  checkedPackages.add(manifestPath);
  const manifest = JSON.parse(readTextFromAsar(manifestPath));
  for (const name of Object.keys(manifest.dependencies || {})) {
    if (Object.hasOwn(manifest.optionalDependencies || {}, name)) continue;
    let directory = path.posix.dirname(manifestPath);
    let dependency;
    while (true) {
      const candidate = path.posix.join(directory, 'node_modules', name, 'package.json');
      if (has(candidate)) { dependency = candidate; break; }
      if (directory === '/') break;
      directory = path.posix.dirname(directory);
    }
    if (dependency) checkDependencies(dependency);
    else fail(`${manifestPath} requires missing bundled dependency ${name}`);
  }
}
if (has('/package.json')) checkDependencies('/package.json');

for (const required of [
  "/package.json",
  "/app/main/index.js",
  "/app/main/offline-policy.js",
  "/app/main/donation-links.js",
  "/app/main/help-documents.js",
  "/app/main/project-recovery-store.js",
  "/app/main/recovery-coordinator.js",
  "/app/main/project-recovery-ipc.js",
  "/app/renderer/src/project/recovery.js",
  "/app/renderer/src/project/recovery-ui.js",
  "/app/main/app-edition.js",
  "/app/main/export-stream-sessions.js",
  "/app/main/export-staging.js",
  "/app/main/export-private-windows.js",
  "/app/main/export-private-windows.ps1",
  "/app/preload/index.js",
  "/app/shared/app-editions.js",
  "/app/shared/ipc-channels.js",
  "/app/shared/font-coverage.js",
  "/app/renderer/index.html",
  "/app/renderer/src/boot.js",
  ...["en", "es", "de", "fr", "id", "ja", "ru", "uk", "zh-hans", "pt-br"].map(locale => `/app/renderer/src/i18n/locales/${locale}.js`),
  "/app/renderer/src/ui/linux-color-picker.js",
  "/app/renderer/src/images/sticker-preview.js",
  "/app/renderer/src/bubbles/arrow-geometry.js",
  "/app/renderer/src/ui/arrow-curvature.js",
  "/app/renderer/src/ui/color-magnifier.js",
  "/app/renderer/styles/linux-color-picker.css",
  "/app/renderer/src/media/gif-resource-policy.js",
  "/app/renderer/src/media/gif.js",
  "/app/renderer/src/media/gif-decode-worker.js",
  "/app/renderer/vendor/omggif/omggif.js",
  "/app/renderer/src/fonts/compatibility.js",
  "/app/renderer/assets/fonts/local-font-coverage.manifest.js",
  "/app/renderer/assets/stickers/stickers.manifest.js",
  "/packaging/assets/icons/icon.ico",
  "/packaging/assets/icons/icon.icns",
  "/packaging/assets/icons/icon.png",
  "/packaging/THIRD_PARTY_NOTICES.txt",
]) {
  if (!has(required)) fail(`packaged app is missing ${required}`);
}

for (const relative of Object.values(getHelpDocuments(profile.edition))) {
  const name = path.basename(relative);
  try {
    const external = fs.readFileSync(path.join(resourcesPath, "legal", name));
    const embedded = asar.extractFile(asarPath, path.join("app", "renderer", "docs", "legal", name));
    if (!external.equals(embedded) || external.subarray(0, 5).toString() !== "%PDF-") {
      fail(`external legal document must match the embedded PDF: ${name}`);
    }
  } catch (error) {
    fail(`unable to read legal document ${name}: ${error.message}`);
  }
}

if (target === "linux") {
  try {
    const embedded = asar.extractFile(asarPath, path.join("app", "renderer", "docs", "legal", "OPEN_SOURCE_NOTICES.txt"));
    const external = fs.readFileSync(noticesPath);
    const generated = fs.readFileSync(path.join(root, "packaging", "OPEN_SOURCE_NOTICES.txt"));
    if (!embedded.equals(external) || !embedded.equals(generated)) {
      fail("in-app license texts must match the complete external and generated notices");
    }
  } catch (error) {
    fail(`unable to validate in-app license texts: ${error.message}`);
  }
}

for (const name of ["Soapy_Panels_Privacy_Policy.pdf", "Soapy_Panels_Terms_of_Service.pdf"]) {
  if (has(`/app/renderer/docs/legal/${name}`) || fs.existsSync(path.join(resourcesPath, "legal", name))) {
    fail(`Linux package contains an obsolete document: ${name}`);
  }
}

for (const forbiddenPrefix of [
  "/tools",
  "/test",
  "/docs",
  "/.vscode",
  "/dist",
  "/out",
  "/build",
]) {
  if (hasPrefix(forbiddenPrefix)) fail(`packaged app must not include ${forbiddenPrefix}`);
}

for (const entry of entries) {
  if (entry.endsWith(".odt")) fail(`packaged app must not include ODT source: ${entry}`);
}

let packageMetadata = null;
try {
  packageMetadata = JSON.parse(readTextFromAsar("/package.json"));
} catch (error) {
  fail(`unable to read packaged metadata: ${error.message}`);
}
if (packageMetadata) {
  const sourceMetadata = require("../../package.json");
  if (packageMetadata.version !== sourceMetadata.version) {
    fail(`expected version=${sourceMetadata.version}, received ${packageMetadata.version}`);
  }
  if (packageMetadata.soapyEdition !== profile.edition) {
    fail(`expected soapyEdition=${profile.edition}, received ${packageMetadata.soapyEdition || "(missing)"}`);
  }
  if (packageMetadata.license !== "Apache-2.0") {
    fail(`packaged license must be Apache-2.0, received ${packageMetadata.license || "(missing)"}`);
  }
}

if (!fs.existsSync(noticesPath)) {
  fail(`missing ${path.relative(root, noticesPath)}`);
} else {
  const notices = fs.readFileSync(noticesPath, "utf8");
  for (const marker of ["Apache License", "ASSET_LICENSES.md", "THIRD_PARTY_NOTICES.txt"]) {
    if (!notices.includes(marker)) fail(`open source notices are missing ${marker}`);
  }
}

const storeBridgePath = path.join(resourcesPath, "store-bridge", "SoapyStoreBridge.exe");
const storeLauncherPath = path.join(resourcesPath, "store-launcher", "SoapyStoreLauncher.exe");
const adModule = "/app/renderer/src/ui/ads.js";
const adStyles = "/app/renderer/styles/ads.css";
const adAssets = "/app/renderer/assets/ads";
const storeRuntimeEntries = [
  "/app/main/monetization-store.js",
  "/app/main/windows-store-bridge.js",
  "/app/shared/monetization-status.js",
  "/app/shared/monetization-products.js",
];

{
  if (packageMetadata?.desktopName !== 'com.soapy.panels.desktop') fail('Linux desktop identity must be com.soapy.panels.desktop');
  if (process.argv.includes('--appimage')) {
    try {
      const desktop = fs.readFileSync(path.join(unpackedPath, 'com.soapy.panels.desktop'), 'utf8');
      if (!/^StartupWMClass=com\.soapy\.panels$/m.test(desktop)) fail('AppImage window class does not match desktop identity');
      const iconName = /^Icon=(.+)$/m.exec(desktop)?.[1];
      if (iconName !== 'soapy-panels') fail('AppImage desktop icon must be soapy-panels');
      const icon = fs.readFileSync(path.join(unpackedPath, `${iconName}.png`));
      if (icon.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') fail('AppImage desktop icon is not a PNG');
      if (!fs.statSync(path.join(unpackedPath, '.DirIcon')).size) fail('AppImage .DirIcon is missing');
    } catch (error) { fail(`invalid AppImage desktop integration: ${error.message}`); }
  }
  try {
    const { assertX64Elf } = require('../packaging/linux-artifact');
    const executable = path.join(unpackedPath, 'soapy-panels');
    fs.accessSync(executable, fs.constants.X_OK);
    const fd = fs.openSync(executable, 'r');
    const header = Buffer.alloc(20);
    try { fs.readSync(fd, header, 0, header.length, 0); }
    finally { fs.closeSync(fd); }
    assertX64Elf(header);
    const launcher = path.join(unpackedPath, 'AppRun');
    fs.accessSync(launcher, fs.constants.X_OK);
    if (fs.readFileSync(launcher, 'utf8') !== fs.readFileSync(path.join(root, 'packaging/linux/AppRun'), 'utf8')) {
      fail('Linux launcher must preserve sandboxing and match packaging/linux/AppRun');
    }
    for (const [name, source] of [
      ['install-sandbox-profile.py', 'packaging/linux/install-sandbox-profile.py'],
      ['SANDBOX_SETUP.md', 'docs/linux-sandbox.md'],
    ]) {
      if (!fs.readFileSync(path.join(unpackedPath, name)).equals(fs.readFileSync(path.join(root, source))))
        fail(`Bundled sandbox setup must match ${source}`);
    }
    for (const name of ['LICENSE.electron.txt', 'LICENSES.chromium.html']) {
      if (!fs.statSync(path.join(unpackedPath, name)).size) fail(`missing runtime license ${name}`);
    }
  } catch (error) {
    fail(`invalid Linux executable or launcher: ${error.message}`);
  }
  for (const externalPath of [storeBridgePath, storeLauncherPath]) {
    if (fs.existsSync(externalPath)) fail(`Linux package contains ${path.relative(resourcesPath, externalPath)}`);
  }
  for (const entry of [adModule, adStyles, ...storeRuntimeEntries]) {
    if (has(entry)) fail(`Linux package must not contain ${entry}`);
  }
  if (hasPrefix(adAssets)) fail("Linux package must not contain advertising assets");
}

for (const entry of entries) {
  if (!/^\/app\/(?:main|preload|shared|renderer\/src)\/.*\.(?:js|html|css)$/.test(entry)) continue;
  try { checkOfflineSource(entry.slice(1), readTextFromAsar(entry)); }
  catch (error) { fail(error.message); }
}

const stickerManifestEntry = "/app/renderer/assets/stickers/stickers.manifest.js";
if (has(stickerManifestEntry)) {
  const sandbox = { window: {}, console };
  try {
    vm.runInNewContext(readTextFromAsar(stickerManifestEntry), sandbox, {
      filename: stickerManifestEntry,
    });
    const stickers = sandbox.window.soapyStickerManifest;
    if (!Array.isArray(stickers)) {
      fail("sticker manifest does not define window.soapyStickerManifest");
    } else {
      for (const sticker of stickers) {
        if (!sticker || typeof sticker.src !== "string") continue;
        if (!/^assets\/stickers\/builtin\//.test(sticker.src)) {
          fail(`sticker manifest entry has unsafe src: ${sticker.src}`);
          continue;
        }
        const packagedStickerPath = `/app/renderer/${sticker.src}`;
        if (!has(packagedStickerPath)) fail(`packaged app is missing ${packagedStickerPath}`);
      }
    }
  } catch (error) {
    fail(`unable to evaluate sticker manifest: ${error.message}`);
  }
}

if (process.exitCode) process.exit(process.exitCode);
console.log(`package check passed (${target}, ${profile.edition})`);
