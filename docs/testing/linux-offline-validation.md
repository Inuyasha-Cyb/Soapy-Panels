# Linux-only split and offline validation — December 21–22, 2026

This is the historical split report for commit `2e467c8`. The later
[optional donation-button update](donation-links-validation.md) restores only
user-clicked browser links and has its own build and validation results.

## Repository and preservation

- Private repository: https://github.com/Inuyasha-Cyb/Soapy-Panels-Linux
- Preserved pre-split source commit: `03fdcb6f49aef95d1dc5b54f3a0de3ab095be51f`.
- Linux checkout: sibling directory `Soapy-Panels-Linux`.
- Original `Soapy-Panels-public` checkout: source files compared against the
  preserved snapshot and unchanged. The new repository has its own dependencies.
- The snapshot is a fresh root commit of the current source, including the user's
  existing uncommitted work; the old repository history was not rewritten.

## Changes

Removed native Microsoft Store helpers, Store identity and packaging scripts,
purchase/license IPC, entitlement services, advertising code/assets, donation
website launchers, paywall UI/translations, and Windows legal documents. Only
`linux-community` is a valid edition. Themes and all MP4 qualities are available
without accounts or license checks. Existing project compatibility is retained.

All Electron sessions block nonlocal requests; dictionary downloads are disabled.
Local PDF resources are allowed. The Linux privacy notice, build entry points,
source guard, package checks, and documentation now match this behavior.

## Completed verification

- Offline source, structure, and ten-language localization checks passed.
- Unit tests: 249 passed, one platform-specific skip; integration tests: nine passed.
  The final check ran in a network namespace with no external interface or route.
- Release lint, changed-module lint, and asset-license checks passed.
- Offline focused tests cover first launch, disabled Store/browser APIs, default
  and new-session network rejection, local legal PDFs, animation GIF/MP4 exports,
  all themes, persisted options, and actual 1440p/4K exports at 30/60 FPS.
- Packaged executable and extracted AppImage smoke tests passed in isolated network
  namespaces with Chromium's sandbox enabled. They exercised editing, font/image
  import, crash recovery, save/reopen, PNG/JPEG/GIF/MP4 export, all ten languages,
  and clean shutdown. Chromium NetLog recorded zero external web requests.
- Normal mounted AppImage launch passed on the host, also with the sandbox enabled
  and zero external web requests. FUSE launch inside the user/network namespace
  failed on this host; the same AppImage's extraction fallback passed there.
- The archive contains Linux metadata and bundled runtime dependencies; Store and
  advertising components are absent. A new transitive-dependency check caught an
  incomplete first build using a shared dependency symlink; the final build used
  an independent installation and passed.
- Initial isolated tests found missing internal PDF resources; that policy defect
  was corrected and the legal test passed. A transient recovery quota integration
  failure did not recur in the subsequent integration and full check runs.
- Native connection observation also completed: `strace -f` captured `connect`,
  `sendto`, `sendmsg`, and `sendmmsg` across the process tree during fresh startup,
  session-policy checks, animation previews, and GIF/MP4 exports. All three tests
  passed. The only recorded IP destination was `127.0.0.1` (local test control);
  no non-loopback IP destination appeared. These development launches use the
  existing test-only sandbox exception; packaged sandbox checks passed separately.
- Bundled application files were compared byte-for-byte with the committed source;
  no differences were found, excluding empty `.gitkeep` directory placeholders.
- Packaged legal-document tests passed with networking isolated and the sandbox
  enabled, including embedded PDFs and local system-viewer IPC.

## Artifact and limits

Built locally without publishing a release:
`dist/linux/Soapy.Panels-1.2.1-rc.1-x64.AppImage`, with its `.sha256` file.
SHA-256: `4e5d547cb0b5e528c2aea323f71dce2bd3b8382457fbdd4fa8d8510c0ad86dc1`.
Raw logs and smoke screenshots are under `out/linux-split/` (not committed).

These results demonstrate offline operation of the tested build and flows. They
are not a mathematical guarantee about all future code, native libraries, or
operating-system behavior. Electron request blocking does not restrict arbitrary
Node/native sockets; see [the enforcement boundary](../architecture/offline.md).
Cloud backup, network-mounted folders, external document viewers, and development
or download tools remain outside the editor's network policy. Distribution-wide
Ubuntu/Wayland/desktop compatibility requires its own release validation.

## Broader editor regression run

The full editor suite completed in an isolated network namespace: **224 passed,
four failed test nodes, no skips or cancellations** (228 total, 771.6 seconds).
The four failed nodes represent three workflows, all observed before this split:

1. `test/e2e/font-text-workflows.test.js`: save/reopen PNG comparison differs by
   807 pixels. Its parent test also reports failure, accounting for two nodes.
   The prior audit found this mismatch intermittent; it remains unresolved.
2. `test/e2e/page-transparency.test.js`: Hide Pages overflows a 200-pixel sidebar
   in Indonesian.
3. `test/e2e/pages-presentation.test.js`: Add Page fails its content-fit assertion
   at the narrow sidebar width.

The previously observed horizontal RTL preview-identity failure passed this run.
No new failing workflow appeared relative to the pre-split offline audit. These
remaining UI issues were not hidden or treated as successful tests. They do not
indicate an internet dependency, but they prevent calling the entire application
fully bug-free or the broader release validation complete.

The requested private-repository split, Store removal, Linux build, and scoped
offline verification are complete. The original Windows-capable source remains
unchanged; no Windows update or public release was published.
