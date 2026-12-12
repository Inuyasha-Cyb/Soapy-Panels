# Linux localization validation — 1.2.1-rc.1

Prepared locally on 2026-11-30. This preparation does not publish a release.

## Changes

- Added **Português (Brasil)** (`pt-br`, HTML `pt-BR`). Portuguese regional preferences normalize to this supported locale.
- All ten catalogs explicitly define the same **902 keys**, including seven plural messages. German, French, Russian and Ukrainian no longer inherit hundreds of English values. Existing useful Spanish translations were retained as explicit keys.
- Localized menus, tooltips, accessibility labels, font-weight controls, layer controls, media buttons, arrow/tail handles, picker and gradient labels, style-code validation, recovery status, Help content and export controls.
- Language changes refresh open controls while preserving unfinished input, text selection, artwork and undo history. Newly inserted keyed controls are translated automatically; user content is never matched against English text.
- Recovery timestamps/counts and the About date use the chosen locale. App-supplied native export titles, buttons and file-type descriptions use the app language; IPC validates optional dialog labels.
- Optional font preloads now handle rejected promises, retain diagnostic warnings and allow fallback rendering instead of producing unhandled renderer errors.
- `npm run check:i18n`, included in `npm run check` and the existing Linux CI workflow, verifies catalog completeness, duplicate keys, plural categories, placeholders, source references and reviewed identical terms. Package checks require every locale script.

Languages: English, Español, Deutsch, Français, Bahasa Indonesia, 日本語,
Русский, Українська, 简体中文 and Português (Brasil).

Translations are bundled and work offline. New translations were prepared with
machine assistance and corrected for application terminology. Automated coverage
and interaction checks are not a native-speaker linguistic review.

## Intentional original text

User artwork, project/style/file names, font-family names, product names, technical
abbreviations and license originals retain their original wording. Legal document
contents have not been translated; their surrounding Help interface has. Native
operating-system chrome follows the system language. Identical words such as
Spanish “Color” and Portuguese “Linear” have explicit reviewed exceptions.

## Artifact and launch

The new build is kept separately in `dist/linux-localization/`. Earlier builds,
including `dist/linux-free-export/`, are preserved.

```sh
cd "/home/inuyasha/Documents/Soapy Panels/Soapy-Panels-public/dist/linux-localization"
sha256sum -c Soapy.Panels-1.2.1-rc.1-x64.AppImage.sha256
./Soapy.Panels-1.2.1-rc.1-x64.AppImage
```

Choose **File → Language → Português (Brasil)** to test Portuguese. The language
choice persists across launches. Version remains `1.2.1-rc.1`.

The final checksum and validation results are recorded in this directory's
`VALIDATION.md` and in `out/linux-validation/localization/`.

## Validation scope

Validation uses Node 22, the existing locked dependencies and the local Linux x64
host under Xvfb. Production AppImage tests use isolated temporary profiles and
keep Electron sandboxing enabled. Normal AppImage and extracted launch modes
exercise all ten languages, color picking, editing, font/image import, recovery,
project save/reopen, PNG/JPEG/GIF/MP4 export and clean shutdown. Dedicated packaged
tests also cover first-launch Portuguese selection, persistence, style-code drafts,
focus/selection retention and localized native save-dialog arguments.

No GitHub workflow, Ubuntu runner or manual Wayland desktop session was run for
this change. The earlier Ubuntu 24.04 startup blocker remains a separate unresolved
release issue. Native-speaker review and visual review on additional desktops
remain outside the automated results recorded here.

Production dependency audit: zero advisories. Build dependency audit: six moderate
advisories involving minimatch, @electron/universal, app-builder-lib, dmg-builder,
electron-builder and electron-builder-squirrel-windows; no high or critical
advisories. No dependency upgrade was performed.

## Release-note draft

Added Brazilian Portuguese and completed translation coverage across all ten
supported languages. Language changes now update open dialogs and dynamic controls
without changing your artwork or unfinished input. Improved translated error
messages, recovery details and export dialogs. All translations remain available
offline.
