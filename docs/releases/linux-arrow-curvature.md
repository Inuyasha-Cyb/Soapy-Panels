# Arrow curvature for Soapy Panels

Prepared November 28, 2026. Version remains `1.2.1-rc.1`.

## Changes

Select an arrow, open its **Arrow** panel, and choose **Edit curvature**.
Drag numbered canvas handles or edit their positions and offsets. Up to five
points, independent edges, global/per-point smoothing, and reset are available.
Choose **Fixed** or **Follow curve** for the arrowhead. Completed edits appear
immediately and support undo/redo. Escape exits editing and cancels an unfinished
drag. Reset preserves size, appearance, shaft width and head mode.

Older arrows remain straight by default. Curves survive project saves, recovery,
duplication and copy/paste, and are included in PNG, JPEG, GIF and MP4 exports.
Handles are excluded from exports. Crossing or pinched edges are rejected with
a translated message. All nine languages include the new labels.

## Build and checksum

AppImage: `dist/linux-arrow-curvature/Soapy.Panels-1.2.1-rc.1-x64.AppImage`

Checksum file: `dist/linux-arrow-curvature/Soapy.Panels-1.2.1-rc.1-x64.AppImage.sha256`

SHA-256: `4d330d442be3190da9902eb3e0da26954c403dd1fa5b6c212b9da57ac09c7984`

Close the running app and double-click the new AppImage, or run:

```bash
cd '/home/inuyasha/Documents/Soapy Panels/Soapy-Panels-public/dist/linux-arrow-curvature'
sha256sum -c Soapy.Panels-1.2.1-rc.1-x64.AppImage.sha256
./Soapy.Panels-1.2.1-rc.1-x64.AppImage
```

The executable permission is already set. For extraction fallback:

```bash
./Soapy.Panels-1.2.1-rc.1-x64.AppImage --appimage-extract
./squashfs-root/AppRun
```

Previous AppImages, including `dist/linux-soapy-last/`, are preserved. No
commit, tag, push or publication was performed.

## Validation

Local environment: Zorin OS 18.1, Linux x64, Node 22.23.2, Electron 43.8.4.
Automated desktop runs use Xvfb and isolated profiles; the packaged runs keep
sandboxing enabled.

- Structure, syntax, whitespace, release-tooling lint and asset-license checks passed.
- Unit tests: 171 passed, one existing skip. Integration tests: 10 passed.
- Packaged arrow desktop tests: all three passed, covering real pointer/keyboard
  editing, undo/redo, invalid edges, reset, head modes, independent edges,
  recovery data, actual file save/reopen, all four exports, selection beyond the
  original rectangle, duplication/copy-paste, zoom, resize and rotation.
- Normal AppImage and extracted startup both passed the complete packaged smoke:
  sandbox, version, Community capabilities, assets/fonts/legal documents, color
  picker, new-project paint clearing, arrow editing, forced-crash recovery,
  save/reopen, all four native export writes and clean shutdown.
- No external web requests were observed during those smoke runs.
- Package contents, x64 architecture, executable permission and checksum passed.
- Dependency audit: zero production advisories; no high/critical build advisories.
  The six existing moderate build advisories remain: `minimatch`,
  `@electron/universal`, `app-builder-lib`, `dmg-builder`, `electron-builder`,
  and `electron-builder-squirrel-windows`. No dependencies were upgraded.
- Full desktop regression suite: all 45 tests passed, exit code 0.

The save/reopen test now uses the actual file chooser after clearing the
document. The paint-erasing regression test waits for dock transitions before
measuring pointer coordinates. Its earlier intermittent timeout was also
checked against the previous and current AppImages; both packaged checks passed.

Reports, logs and screenshots: `out/linux-validation/arrow-curvature/`.

Manual Wayland/XWayland desktop review and native Windows testing have not been
performed for this change. No new GitHub Ubuntu CI run was requested or started.
The previously reported Ubuntu 24.04 startup failure remains a separate release
blocker; these local results do not establish compatibility with every distro.
