# Offline Linux edition

This repository contains the Linux edition without Store services or advertising.
The public Linux repository starts with a clean Linux-only history. The original
Windows source, history, and releases are maintained in a separate private repository.

## Runtime behavior

- No Store bridge, Store packaging, entitlement cache, purchase IPC, advertisement
  loader, telemetry, or automatic updater.
- All themes and MP4 qualities are local features. Development overrides cannot
  select Windows, and packaged startup reads the Linux metadata.
- Fonts, translations, stickers, encoders, and help documents are bundled.
- Every Electron session rejects nonlocal requests, including HTTP(S), WebSocket,
  remote file hosts, and HTTP loopback servers. Spellchecking and its automatic
  dictionary downloads are disabled. Chromium's internal PDF resources remain
  available so Help works offline.
- The renderer keeps its sandbox, isolated preload, restricted IPC, local asset
  protocol, and content security policy. The only system document opener accepts
  known bundled help documents. A separate donation-only IPC accepts `patreon` or
  `kofi` and opens the fixed provider URL in the system browser. It accepts no URL
  or project data. Help → About attaches it only to trusted mouse/keyboard clicks;
  startup, opening Help, and changing languages never launch the browser.
  No donation content, logos, or widgets are downloaded into the editor.
  The external browser and donation provider use their own network/privacy rules.

User files, settings, imported assets, temporary exports, and recovery copies are
stored locally. Choosing a cloud-synced or network-mounted directory can still
cause the operating system or other software to transfer files.

## Scope of enforcement

Electron session blocking covers Chromium requests. Node sockets, native modules,
subprocesses, and operating-system services are outside that API. The first-party
Linux runtime has no network service clients, and `npm run check:offline` rejects
common network primitives and reintroduced Store modules, with a narrow exception
for the fixed donation URLs and their browser handoff. This source guard is a
regression check, not a proof about every possible future dependency or native
operation. A strict system-level prohibition additionally requires a Linux network
namespace or firewall policy for the application and its children.

Dependency installation, GitHub, dependency audits, and first-time build-tool
downloads are development activities that may require internet. The resulting
installed editor has no online service dependency. Updating it means obtaining
a replacement build separately; the editor does not check for updates.

## Verification

`npm run check` includes the offline guard, structure and localization checks,
unit tests, and integration tests. `test/e2e/offline-policy.test.js` checks fresh
startup and rejects main-process Chromium requests in default and new sessions.
Animation and Linux export tests exercise actual local encoders. Legal-document
tests verify the embedded PDF viewer and bundled license text.

Run UI tests in an isolated Linux network namespace to establish operation without
an external network route. Chromium NetLog checks supplement that isolation by
detecting attempted external web requests. NetLog does not observe arbitrary Node
or native socket activity. Development E2E launches use their existing test-only
`--no-sandbox` option; release smoke tests separately require the sandbox enabled.

`npm run dist:linux` builds an AppImage without publishing. Package validation
checks the actual archive for Linux metadata, missing Store/advertisement files,
local assets, and removed service entry points. See
`LINUX_APPIMAGE_SMOKE_TEST.md` for packaged smoke tests and host compatibility checks.
