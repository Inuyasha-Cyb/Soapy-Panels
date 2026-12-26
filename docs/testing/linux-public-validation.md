# Public Linux candidate validation

The rc.10 candidate is the public Linux-only test release. The rc.2–rc.9 tags were
retained for traceability after CI blocked publication. Windows source and the
original branches, tags, issues, and releases are preserved separately in the
private Windows repository. The public repository imports no previous Git history.

## UI corrections

- The Pages sidebar places Add, Animation, and More on one row and Hide on its own
  row. Narrow layouts show an accessible Add icon. Regression checks cover all ten
  languages, both presentations, and the minimum and maximum navigator sizes.
- Page-presentation menu selection updates immediately. Filmstrip controls use
  the compact layout before translated labels can be clipped. Pressing Play
  during video first-frame preparation now starts user playback. Preparation is
  bounded even if a frame callback never arrives; changing page visibility does
  not turn preparation into unintended autoplay. A missing-callback regression
  test also checks that explicit playback survives preparation finishing.
- Font weight and style use each bubble's own family metadata, independently of
  the current font-picker selection.
- Image and animation exports await local font registration and loading. Font
  completion invalidates cached wrapping and rendering measurements. Pixel tests
  check selection changes, delayed loading, and saving/reopening without relaxing
  the existing pixel-comparison threshold.

## Offline validation

Source tests run inside a Linux network namespace with only loopback enabled for
the test harness. Packaged tests additionally check that the Electron sandbox is
active. The AppImage smoke test exercises startup, imported assets and fonts,
editing, crash recovery, project save/reopen, and PNG, JPEG, GIF, and MP4 exports.
Chromium NetLog is checked for external requests.

Donation tests intercept the browser handoff: no donation website is visited by
the tests. They check trusted user activation, the two fixed provider URLs,
unchanged artwork, rejected destinations, and browser-launch failures. Help tests
render the bundled legal PDFs without internet.

Electron request filtering and NetLog cover Chromium networking, not all possible
native or Node connections. Network-isolated execution establishes that the tested
workflows have no internet dependency. See [the offline architecture](../architecture/offline.md)
for the enforcement scope and the optional external-browser donation exception.

Navigation tests wait for initial video preparation before pressing Play. Page
deletion tests wait for the dialog-close event and completed document mutation;
their original behavioral assertions remain unchanged. Keyboard navigation tests
wait for the intended selected tab to be painted and for navigation to finish.
The color-popup test waits for project reopening to finish before editing artwork.
The rc.5 runtime passed all 231 UI tests with external networking disabled.
The rc.6 candidate corrected keyboard-test synchronization. The rc.7 candidate
also handles a temporary SQLite reader lock at recovery commit without repeating
the completed task. A deterministic integration test holds that reader lock; the
concurrent-session test now checks admission separately from fail-fast writes.
Recovery also tolerates SQLite removing its rollback journal between directory
enumeration and inspection, while retaining safety checks for existing entries.

The rc.8 UI shards all passed. The rc.9 candidate also preserves the executable
Git mode of the AppRun launcher and publishing hook in a clean public checkout.
The rc.10 candidate bundles offline, per-executable AppArmor setup for Ubuntu
24.04 hosts that restrict sandbox namespaces; it never runs automatically.

## Release gates

The [Linux release workflow](../../.github/workflows/release-linux-appimage.yml)
runs source checks, unit and integration tests, the complete UI suite in four
independent shards, release
linting, license checks, dependency audits, package inspection, and artifact
validation. It builds on Ubuntu 22.04, then validates normal AppImage startup and
extraction fallback on both Ubuntu 22.04 and 24.04. Ubuntu 24.04 uses the bundled
per-executable AppArmor authorization helper, keeping the global namespace
restriction and Chromium sandbox enabled. Publishing requires all jobs
to pass, including every UI shard. Packaging and compatibility checks run alongside
the UI suite. Existing published release assets are never overwritten by the workflow.

Build-only dependency overrides pin patched `tar` and `plist` versions required
by the build security gate. The Linux packaging path is tested with these versions;
this repository does not support building Windows or macOS packages. The runtime
dependency audit reports no vulnerabilities. The build audit currently retains
seven moderate findings in transitive build dependencies; its high/critical gate
passes. Dependency audits describe the registry data at validation time.

A prerelease is a test build, not a claim that every Linux distribution, GPU,
filesystem, or document has been tested. Back up projects before testing it.
