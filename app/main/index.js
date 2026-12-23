const { app, BrowserWindow, protocol, session } = require("electron");
const { IPC_CHANNELS } = require("../shared/ipc-channels");
const {
  configureProcessFlags,
} = require("./config");
const {
  logMain,
  registerAppProcessLogging,
  registerProcessErrorLogging,
} = require("./logging");
const {
  registerAppFileProtocol,
  registerAppProtocolPrivileges,
} = require("./protocol");
const { createWindow } = require("./window");
const { createUserAssetStore } = require("./user-assets");
const { registerIpcHandlers } = require("./ipc");
const { resolveAppEdition } = require("./app-edition");
const { registerOfflinePolicy, configureOfflineSession } = require("./offline-policy");
const {
  STARTUP_METRICS_ENV_VAR,
  createStartupMetrics,
} = require("./startup-metrics");

const startupMetrics = createStartupMetrics({
  enabled: process.env[STARTUP_METRICS_ENV_VAR] === "1",
  log: logMain,
});
startupMetrics.mark("mainEntry");

registerProcessErrorLogging();

if (!app || !protocol) {
  const message =
    "Soapy Panels must be launched by Electron. " +
    "ELECTRON_RUN_AS_NODE is set or the Electron runtime is unavailable.";
  logMain(`fatal startup ${message}`);
  console.error(message);
  process.exit(1);
}

registerAppProtocolPrivileges(protocol);
registerOfflinePolicy(app);
if (process.platform === "linux") app.setDesktopName("com.soapy.panels.desktop");
const launchPolicy = configureProcessFlags(app);

const assetStore = createUserAssetStore();
let exportServices = null;

function broadcast(channel, payload) {
  BrowserWindow.getAllWindows().forEach((win) => {
    try {
      win.webContents.send(channel, payload);
    } catch {
      /* ignore */
    }
  });
}

function logGpuFeatureStatus(reason) {
  try {
    if (!app || typeof app.getGPUFeatureStatus !== "function") return;
    logMain(`GPU feature status ${reason} ${JSON.stringify(app.getGPUFeatureStatus())}`);
  } catch (err) {
    logMain(`GPU feature status unavailable ${reason} ${err && err.message ? err.message : String(err)}`);
  }
}

logMain(
  `boot gpuMode=${launchPolicy.gpu.mode} gpuSource=${launchPolicy.gpu.source}`
);

app.whenReady().then(() => {
  startupMetrics.mark("appReady");
  const appEdition = resolveAppEdition(app);
  configureOfflineSession(session.defaultSession);
  registerAppProcessLogging(app);
  registerAppFileProtocol(protocol);
  startupMetrics.mark("protocolReady");

  logMain(`app.whenReady appPath=${app.getAppPath()}`);
  logGpuFeatureStatus("when-ready");
  app.on("gpu-info-update", () => {
    logGpuFeatureStatus("gpu-info-update");
  });

  assetStore.initialize(app.getPath("userData"), {
    onStickersChanged: (stickers) => {
      broadcast(IPC_CHANNELS.STICKERS_CHANGED, stickers);
    },
    onFontsChanged: (fonts) => {
      broadcast(IPC_CHANNELS.USER_FONTS_CHANGED, fonts);
    },
  });
  startupMetrics.mark("assetStoreReady");

  exportServices = registerIpcHandlers(assetStore, {
    appEdition,
    startupMetrics,
  });
  startupMetrics.mark("ipcReady");
  createWindow({ startupMetrics, appEdition });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow({ appEdition });
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

let quitPending = false;
let quitReady = false;
app.on("before-quit", event => {
  if (quitReady) return;
  event.preventDefault();
  if (quitPending) return;
  quitPending = true;
  const windows = BrowserWindow.getAllWindows();
  Promise.all(windows.map(win => win.requestProjectClose()))
    .then(async results => {
      if (!results.every(Boolean)) return;
      if (exportServices) {
        let timeout;
        try {
          await Promise.race([
            exportServices.dispose().catch(error => logMain(`Export shutdown cleanup deferred: ${error.code || "IO_ERROR"}`)),
            new Promise(resolve => { timeout = setTimeout(() => {
              exportServices.cancelHelpers();
              logMain("Export shutdown cleanup exceeded five seconds; private leftovers will be retried at startup.");
              resolve();
            }, 5000); }),
          ]);
        } finally { clearTimeout(timeout); }
      }
      quitReady = true;
      app.quit();
    })
    .catch(error => logMain(`Close coordination failed: ${error.code || "IO_ERROR"}`))
    .finally(() => { quitPending = false; });
});
app.on("will-quit", () => { assetStore.close(); });
