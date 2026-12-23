# Free MP4 export options on Linux

Prepared November 29, 2026. Version remains `1.2.1-rc.1`.

## Changes

The Linux MP4 dialog no longer shows Plus badges, subscription explanations,
upgrade buttons, or subscription-check messages. All existing resolutions
(1080p, 1440p, 4K) and frame rates (30/60 FPS) are available without a purchase.
All themes remain free. The existing Linux capabilities already enabled these
features; the changes remove leftover Store presentation and subscription checks.

The dialog waits for the app's edition/capabilities before opening. Export
confirmation checks encoder support directly on Linux. Windows retains its
existing Plus labels and purchase restrictions. No IPC, project format,
dependency or version changes were needed.

Technical encoder/dimension checks still apply. Selecting a larger maximum
resolution does not enlarge a smaller canvas.

## AppImage

`dist/linux-free-export/Soapy.Panels-1.2.1-rc.1-x64.AppImage`

SHA-256: `69007e9d958db3928dc09eb02af5b499fa1bec34c7fa5520794f58590bc419d3`

The matching `.AppImage.sha256` file is beside it. Close the old application,
then double-click the new AppImage, or run:

```bash
cd '/home/inuyasha/Documents/Soapy Panels/Soapy-Panels-public/dist/linux-free-export'
sha256sum -c Soapy.Panels-1.2.1-rc.1-x64.AppImage.sha256
./Soapy.Panels-1.2.1-rc.1-x64.AppImage
```

Executable permission is already set. Extraction fallback:

```bash
./Soapy.Panels-1.2.1-rc.1-x64.AppImage --appimage-extract
./squashfs-root/AppRun
```

Previous builds, including `dist/linux-arrow-curvature/`, are preserved.
No commit, push, tag or publication was performed.

## Validation

Local environment: Zorin OS 18.1, Linux x64, Node 22.23.2, Electron 43.8.4.
Desktop automation uses Xvfb and temporary profiles. Packaged tests retain
sandboxing; they launch the built executable without the development entrypoint.

- Structure, JavaScript syntax, whitespace, release-tooling lint and asset-license checks passed.
- Unit tests: 174 passed, one existing skip. Integration tests: 10 passed.
- Packaged feature tests: three passed. The Windows-only case is intentionally
  skipped for the Linux AppImage and checked separately in development mode.
- All six resolution/frame-rate combinations are selectable in all nine languages,
  with no visible Plus badges, purchase callouts, locked styling or purchase tooltips.
- All themes are selectable. A theme and the 4K/60 FPS export preference survive restart.
- Actual export confirmation produces an MP4 without showing subscription status.
- Actual short exports were encoded at 2560×1440 and 3840×2160, each at 30 and 60 FPS.
  The generated MP4 tracks were parsed independently to verify dimensions, packet
  counts (3/6 frames for 0.1-second clips), and average frame rates.
- Windows free/Plus access and Linux technical minimum-dimension checks passed unit tests.
- Package contents, x64 architecture, executable permissions and checksum passed.
- Audit thresholds passed: zero production advisories and no high/critical build advisories.
  The six existing moderate build advisories remain in `minimatch`, `@electron/universal`,
  `app-builder-lib`, `dmg-builder`, `electron-builder`, and `electron-builder-squirrel-windows`.
- Full desktop regression suite: all 49 tests passed, exit code 0, including Windows-edition UI checks.
- Normal AppImage and extraction-fallback smoke tests both passed with sandboxing enabled,
  including unlocked MP4 options, crash recovery, save/reopen, all four export formats,
  and clean shutdown. No external web requests were observed in either run.

Logs, screenshots and sample MP4 files: `out/linux-validation/free-export/`.
Windows UI checks run using its development edition on Linux, not on a Windows PC.
No new GitHub Ubuntu CI or manual Wayland testing was performed. The previously
reported Ubuntu 24.04 startup issue remains a separate release blocker.
