# Optional donation buttons — December 22, 2026

Help → About includes Patreon and Ko-fi buttons again. The editor never contacts
the donation sites automatically. A trusted mouse or keyboard click passes only
the provider ID through the existing trusted-renderer IPC boundary. The main
process opens one of two fixed HTTPS URLs in the system browser, with no project
data, artwork, filenames, query parameters, or extra browser arguments attached.
Unknown IDs and arbitrary URLs are rejected. A browser launch failure displays a
localized error and re-enables the button.

The editor's network request blocking remains enabled for every Electron session.
All editing and export features remain local and available offline. Only the
external donation website needs internet. No Store services, ads, purchase checks,
or account requirements were restored.

The source and packaged-code guards allow only the two fixed URL literals and
the single browser handoff in `app/main/donation-links.js`. They continue to reject
other network primitives. Labels and the browser/offline explanation are bundled
in all ten languages. The privacy notice and its packaged PDF describe this
explicit, optional browser handoff.

## Verification

- Offline source, structure, and ten-language localization checks passed.
- Unit tests: 252 passed, one Windows-only skip; integration tests: nine passed.
- Five focused UI tests passed in an isolated network namespace: donations,
  fresh startup, per-session request blocking, local legal documents, and animation
  previews/GIF/MP4 exports.
- Donation tests observe browser calls before source startup and assert none occur
  during startup, opening About, locale changes, or synthetic clicks. Real mouse
  and keyboard activation pass only the exact fixed URL to the OS handoff.
- Invalid destinations, browser failure, unchanged project state, and absent
  Store/general browser APIs are covered. Chromium NetLog records no external
  requests from the editor. Tests replace the OS browser opener so they never
  actually contact donation sites.
- Changed-module lint and whitespace checks passed.

- Package inspection and AppImage checksum validation passed. The runtime archive
  contains the fixed donation handler and no Store/advertising components.
- Both packaged donation and legal-document tests passed in a network namespace
  with Chromium's sandbox enabled. The donation test verified mouse/keyboard
  activation, exact handoff arguments, rejected destinations, and failure handling.
- The rebuilt AppImage's extraction smoke test passed with networking isolated
  and sandboxing enabled: startup, editing, font/image import, recovery,
  save/reopen, PNG/JPEG/GIF/MP4 exports, and clean shutdown. No external web requests
  were recorded by Chromium NetLog.

The updated local artifact is
`dist/linux/Soapy.Panels-1.2.1-rc.1-x64.AppImage`, with its `.sha256` file.
SHA-256: `f5f60bf473689cad37cc2d132c0429e4525c4de24d23589401ab0e4e15e083ed`.
It replaces the earlier local prerelease candidate; no GitHub release was published.

The prior full editor run's three existing UI issues are described in
[the split report](linux-offline-validation.md#broader-editor-regression-run).
This focused change does not claim to resolve those unrelated issues or to
restrict the external browser's own networking. Raw diagnostics are stored
locally under `out/donation-update/` and are not committed.
