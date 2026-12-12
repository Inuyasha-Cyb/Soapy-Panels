# Linux menu and sticker update

Prepared November 27, 2026; final verification completed November 28, 2026.
Version remains `1.2.1-rc.1`.

## Changes

File, Edit, View, and Help now use flat command rows on one themed panel.
The top buttons and handwritten lettering are preserved. Spacing, dividers,
hover/pressed states, keyboard focus, disabled commands, and alignment-option
checkmarks are consistent. Long translations wrap, desktop menus scroll when
needed, and narrow windows retain the existing menu drawer. Arrow keys and
Home/End navigate menu commands; Escape closes a dropdown and restores focus
to its button.

Static stickers now use high-quality canvas smoothing and progressively
reduced previews appropriate to the actual destination transform. The
preview code does not multiply zoom or display scaling into a transform
that already includes it. Originals remain available for enlargement;
editor previews never become project-file sources or export inputs.
Effects, paint masks, and erasing retain their existing composition order.
Animated GIF/video processing is unchanged.

The new preview cache retains at most 32 MiB of pixel buffers. Only requested
sizes are retained; intermediate canvases are released after use. Source,
URL, dimension, and effect-revision changes invalidate cached pixels.
Deletion and project replacement release entry caches. Preview generation is
synchronous, so it introduces no delayed result that could overwrite a newer
source; existing asynchronous effect generation checks remain in place.
Failures fall back to the original source with smoothing enabled.

No new privileged IPC, project format, or dependency is introduced. A read-only
cache inspector was added to the existing internal test/debug API.

## Visual comparison

Before/after menu and sticker screenshots are in
`out/linux-validation/menus-stickers/` as `before-menu.png`, `after-menu.png`,
`before-stickers.png`, and `after-stickers.png`. Copies are included in the
new build's `screenshots/` directory.

A real-canvas probe rendered a 512-pixel striped image as a 16-pixel sticker.
Compared with independently calculated area averages, the mean channel error
fell from **50.5195 to 0.4297** on the 0–255 scale. The previous build produced
exaggerated light/dark bands; the new result preserves the expected averaged
shades. This is one deterministic aliasing fixture, not a universal quality
score. Source values and results are retained in `aliasing-comparison.json`.
Very small images still have an unavoidable limit on visible fine detail.

## Local AppImage

`dist/linux-menus-stickers/Soapy.Panels-1.2.1-rc.1-x64.AppImage`

SHA-256:

`814a5be6000de83e4b4d3c27eb4d5cf05fa39fc6f272ec143a8ed5781e8e49fd`

The matching `.AppImage.sha256` file is beside the AppImage. Close the previous
running app before opening this build, so the previous instance does not
receive the launch instead.

```bash
cd '/home/inuyasha/Documents/Soapy Panels/Soapy-Panels-public/dist/linux-menus-stickers'
sha256sum -c Soapy.Panels-1.2.1-rc.1-x64.AppImage.sha256
./Soapy.Panels-1.2.1-rc.1-x64.AppImage
```

Both previous copies are preserved and their hashes were verified unchanged:

- GitHub download in `/home/inuyasha/Downloads/Soapy Panels Test/2026-11-26/`:
  `5011e86b4031fc5fee4303e67f3243e3fa7dfaaa810b2f42cf4facd9f6729c73`.
- Previous local build in `dist/linux-licenses-notices/`:
  `e74a20e27abbf604b94cf0c08a0e0f08a7f9138f048bb27bec7056165c883099`.

## Validation

Reports and screenshots: `out/linux-validation/menus-stickers/`.

- Node 22.23.2 and Electron 43.8.4; no dependency upgrades.
- Structure checks passed. Unit tests: 165 passed, one Windows-only skip.
  Integration tests: 10 passed.
- Full desktop suite: all 42 tests passed. The final direct run completed with
  exit code 0, recorded in `e2e-exit.json`; this resolves the earlier shell
  termination code reported after a completed test run.
- Release-tooling lint, targeted lint, and asset-license validation passed.
- Unpacked and extracted package checks passed, including the new preview module.
  AppImage architecture, executable permissions, and checksum checks passed.
- Focused desktop tests passed for every theme, keyboard navigation, German
  narrow-window layout, transparent edges, tiny-detail averaging, cache bounds,
  original-source recovery on enlargement, resize handles, undo/redo, canvas zoom,
  project save/reopen, rotation/flipping, filtering, and PNG/JPEG exports.
- The same three UI tests passed in the normal AppImage on the local Zorin
  desktop and in extracted mode at 150% and 200% display scaling, with isolated
  profiles and sandboxing enabled. A further extracted-mode check verifies
  sticker paint/erase-mask pixels against export and New Project cache cleanup.
- Full application smoke reports cover startup, Community capabilities, assets,
  live color selection, magnifier, New Project, font/image import, recovery,
  save/reopen, PNG/JPEG/GIF/MP4 exports, and clean shutdown. Normal and extracted
  modes reported no external web requests.
- Dependency audit: no production advisories; six moderate build advisories
  and no high/critical build advisories. Existing thresholds pass; see `audit.log`.

The previously reported Ubuntu 24.04 startup failure remains a separate release
blocker. No new Ubuntu CI run, commit, push, upload, or publication was performed.
Existing work, project files, and previous AppImages were preserved.

## Before and after

| Preview | Before | After |
| --- | --- | --- |
| Menu | [Before](../../out/linux-validation/menus-stickers/before-menu.png) | [After](../../out/linux-validation/menus-stickers/after-menu.png) |
| Stickers at different sizes | [Before](../../out/linux-validation/menus-stickers/before-stickers.png) | [After](../../out/linux-validation/menus-stickers/after-stickers.png) |
