# Soapy Panels

Soapy Panels is an Electron editor for speech bubbles and dialogue overlays.

## Getting started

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
exports use the selected page. Inactive pages release their rendering resources.

Existing single-page files still open. New saves use a versioned multipage format and
require this version of Soapy Panels. Videos remain session-only. Horizontal and
vertical page layouts are not included yet. See [page architecture](docs/architecture/page-tabs.md).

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
