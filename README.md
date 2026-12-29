# Soapy Panels for Linux

Soapy Panels is a standalone Linux editor for speech bubbles and dialogue overlays.
This repository contains the Linux-only edition. Windows Store development is
maintained separately.

The installed app works locally without internet, accounts, advertisements,
subscriptions, Microsoft Store integration, or automatic updates. All themes and
MP4 resolutions are available. Fonts, translations, help documents, and encoders
are bundled. Projects, imported assets, recovery copies, and exports stay on the
local filesystem. Optional Patreon and Ko-fi buttons in **Help → About** open
fixed donation pages in your browser only when clicked, without project data.
Only the donation website needs internet; editing never does. See [the offline design and verification](docs/architecture/offline.md).

Installing development dependencies and downloading a release require a network
unless their files are already available locally. Running the installed editor
does not. Regular releases and test prereleases are available at
[GitHub Releases](https://github.com/Inuyasha-Cyb/Soapy-Panels/releases).
Back up projects before trying a prerelease. See the
[release changes and validation gates](docs/testing/linux-public-validation.md).

## Download and run on Linux

[Download the Linux AppImage](https://github.com/Inuyasha-Cyb/Soapy-Panels/releases/tag/v1.2.1)
for Intel/AMD 64-bit desktops. This is the regular release. Automated checks passed; the release page
lists desktop checks still awaiting hands-on validation.

1. Under **Assets**, download `Soapy.Panels-1.2.1-x64.AppImage` and its
   matching `.sha256` checksum. The **Source code** archives are for developers.
2. In your file manager, right-click the AppImage, open **Properties → Permissions**,
   and enable **Allow executing file as program** (the wording varies by desktop).
3. Double-click the AppImage to open Soapy Panels.

No Git, Node.js, npm, or separate Electron installation is needed. The AppImage is
portable: it does not install a menu shortcut or check for updates. Some systems
need a FUSE compatibility package; Ubuntu 24.04 may need the bundled one-time
sandbox setup. Those steps can require a terminal and administrator permission,
so this is not a universal one-click installer. See the
[download, checksum and troubleshooting guide](LINUX_APPIMAGE_SMOKE_TEST.md).

## Development setup

```sh
npm ci
npm start
```

## Useful commands

- `npm start` launches the app.
- `npm run stickers:build` regenerates the bundled sticker manifest.
- `npm run licenses:build` regenerates third-party notices.
- `npm run check:i18n` validates all ten translation catalogs and UI translation keys.
- `npm run pack:linux` builds the unpacked Soapy Panels for Linux application.
- `npm run dist:linux` builds the x64 AppImage and its SHA-256 checksum without publishing.
- `npm run check:artifact:linux` verifies the current AppImage and checksum.
- `npm run smoke:linux -- appimage` tests the packaged AppImage in an isolated profile.
- `npm run test:e2e:extended` runs the additional connector/shape combination tests.

See [editor test coverage](docs/testing/editor-coverage.md) for bubble duplication,
saved styles, fonts/text, the extended matrix, and invisible Linux test commands.

For downloads, installation, FUSE troubleshooting, and release validation, see
[the Soapy Panels for Linux guide](LINUX_APPIMAGE_SMOKE_TEST.md). Developers need Node 22
(at least 22.12.0); AppImage users do not need Node.js or npm.

## Pages

Use **+** above the canvas to add a page. Switch pages with the tabs; use **⋯** to
rename, duplicate, move, or delete the selected page. Each page keeps its own artwork,
size, viewport, and undo history. Save stores all pages together; image and animation
exports use the selected page unless you choose **Export Page Animation**. Inactive
pages release their rendering resources.

Existing single-page files still open. New saves use a versioned multipage format and
require this version of Soapy Panels. Videos remain session-only. Use the Pages controls to choose single-page, horizontal,
or vertical layouts. See [page architecture](docs/architecture/page-tabs.md).

## Page animation

Choose **File → Export Page Animation**, or the ▶ button in the Pages panel, to
export selected pages as one GIF or MP4. Pages follow project order. Set a default
page duration (initially 3 seconds), then override individual pages as needed.
Transitions after each page can be a cut, crossfade, slide, or curved page turn.
Set transition duration and direction globally or per page.

**Play bubble animations** is enabled initially and extends each page's hold until
its dialogue finishes. Background GIFs/videos play within that hold using their
existing loop settings. Transitions freeze the outgoing and incoming pages;
the next page starts its own animation and media clock afterward. MP4 preserves
unmuted video audio during page holds and is silent during transitions. On systems
without AAC encoding, timed audio uses Opus in MP4; playback needs an Opus-capable
MP4 player. The preview is silent.

Choose the first page's aspect ratio, landscape, portrait, or square framing.
Pages fit without cropping onto the selected background color. MP4 resolutions up to 4K and frame rates up to 60 FPS are available locally. **Loop back to first page** defaults on
for GIF and off for MP4; MP4 always encodes one sequence, optionally with the return
transition. GIF can play once or loop indefinitely.

Use Play/Pause, Replay, and the seek bar to inspect the sequence. **Estimate file
size** gives an approximate compressed size; exports include progress and Cancel.
Page-sequence GIFs can exceed 10 seconds and encode incrementally. Ordinary
single-page GIF exports retain their existing limit. Page curls render in software
and may take longer than simpler transitions.

**Apply settings** or **Export animation** commits the draft settings; closing
without applying discards draft changes. Settings support undo/redo, save/reopen,
recovery, and page duplication. The dialog and controls use bundled Kalam.

Both page and bubble animations render, preview, and encode entirely on your
device, using bundled fonts and encoders. Animation exports do not upload artwork,
text, video, or audio. No license service or network permission is needed.

## Text animation

Select a bubble, then choose **Text → Animation → Typewriter**. Set the typing
speed and start delay. Open **Advanced** to start after another bubble finishes
typing, show or fade in the bubble, adjust its reading pause, erase text backwards,
and hide or fade out. Typing starts after the entrance fade completes. Existing
animations default to an always-visible bubble and a one-second reading pause.

**Whole-page dialogue** repeats the complete sequence 1–100 times, including the
first play, with an optional pause between plays. Each cycle includes all reading,
erasing and exit phases; the final play also runs its configured exit. Bubbles
retain their final state during repeat pauses and while longer background media
continues. Background GIFs and videos keep their continuous media clock.

**Preview / Replay** opens a silent preview of the active page. **Pause / Resume**
and the position slider let you inspect any moment; seeking pauses playback.
**Stop / Close** returns to editing. Animation controls use the bundled Kalam font.
Editing, page thumbnails, PNG and JPEG always show the complete artwork.

GIF and MP4 exports use the same timing as the preview, revealing and erasing
complete characters without moving their layout. Exports extend through the whole
dialogue sequence when necessary. GIF retains its 10-second/120-frame limit; the
Text panel warns when it will cut the sequence short. MP4 supports longer sequences.
Imported videos remain excluded from GIF export.

Bubble animation and page repetition settings are saved and included in undo,
recovery, and page duplication. Copy/paste and bubble duplication retain dialogue
links within the copied group and clear links outside it. Missing, disabled or
empty predecessors and cyclic references fall back to the page start, with a
notice in Advanced. Saved visual styles preserve existing animation settings.

## Languages

Choose a language at first launch or from **File → Language**. The app includes
English, Spanish, German, French, Indonesian, Japanese, Russian, Ukrainian,
Simplified Chinese, and **Português (Brasil)**. Translations are bundled and work
offline. Changing language preserves your artwork and editing drafts.

Operating-system dialog controls follow your system language. Legal documents,
license originals, font-family names, and user-created text keep their original
wording.

## Source layout

- `app/main/` contains the Electron main process.
- `app/preload/` exposes the renderer API.
- `app/shared/` contains shared IPC and path constants.
- `app/renderer/` contains the renderer, runtime assets, and packaged legal PDFs.
- `docs/architecture/` contains the code and local-font guides.
- `docs/legal/` contains editable privacy-policy and terms-of-service sources.
- `packaging/` contains package configuration and static packaging inputs.
- `tools/` contains development and packaging scripts.

Generated output belongs under `out/` and `dist/` and is not committed.

## License and legal notices

Soapy Panels is licensed under Apache License 2.0. See `LICENSE`, `NOTICE`,
`ASSET_LICENSES.md`, and `TRADEMARKS.md`. See `SECURITY.md` for reporting a
security vulnerability and `CONTRIBUTING.md` for contribution guidance.

Ubuntu 24.04 may require the bundled [offline sandbox setup](docs/linux-sandbox.md)
before its first launch. The editor does not request administrator access itself.
