# Linux desktop qualification

Automated native Wayland checks are required for every release. Regular releases
may ship with untested manual cases clearly disclosed. Known failed manual cases
block regular publication until a passing retest is documented for the same
candidate. Full desktop qualification remains a separate milestone covering
**Ubuntu 24.04 GNOME** and **Kubuntu 24.04 KDE Plasma**, using Wayland sessions.
Other desktops, including Zorin GNOME, provide supplementary evidence.

## Automated Wayland checks

Install the test tools listed in the release workflow, build/download the candidate
AppImage and its checksum, then run:

```sh
python3 tools/testing/run-wayland.py appimage --scale 1
python3 tools/testing/run-wayland.py extracted --scale 1
python3 tools/testing/run-wayland.py appimage --scale 2
python3 tools/testing/run-wayland.py extracted --scale 2
```

`SOAPY_LINUX_OUTPUT_DIR` selects an alternative build directory. Reports go under
`out/linux-validation/wayland/scale-N/`, or `SOAPY_LINUX_REPORT_DIR/scale-N/`.
The runner creates a network namespace with only loopback enabled, a private D-Bus
session, Xvfb, and Weston with software compositing. **Only Weston uses X11**;
Electron has no `DISPLAY`, explicitly requests Wayland, and must emit native
Wayland surface commits. Observed device scaling must equal the compositor scale.
No Xwayland fallback or forced Chromium scale factor is accepted.

The runner uses a real non-root UID and keeps Chromium's sandbox enabled. On
disposable GitHub runners, `SOAPY_LINUX_SETUP_APPARMOR=1` enables the existing
per-executable authorization helper; global namespace restrictions remain enabled.
Local runs use user/network namespaces and do not automatically change host policy.
If local policy blocks the sandbox, follow the documented sandbox setup or use CI;
do not add `--no-sandbox` or weaken the assertion.

These are packaged application tests. Their file picker selections are simulated;
they do not qualify native dialogs, physical GPUs, input methods or fractional
desktop scaling. Dependencies are installed before runtime network isolation.

## Candidate preparation

1. Download the candidate AppImage, matching `.sha256`, and
   `desktop-validation.json` attached to its release/draft.
2. Verify the checksum and record the exact tag, source commit, checksum and CI run
   already present in that template. Do not rebuild the candidate or edit its identity.
3. Use an isolated test profile and synthetic artwork. Record distribution,
   desktop version, GPU/driver, tester and UTC test date. Verify the desktop session
   is Wayland. Record whether hardware is virtual or physical in the GPU/driver fields.
4. Install IBus plus a Japanese/Chinese engine on GNOME, and Fcitx5 plus a
   Japanese/Chinese engine on KDE. Do this before disabling external networking.
5. Disable external networking for the session; use local project/media fixtures.
   Launch as a normal user with Chromium sandboxing enabled. Apply only the
   documented per-executable sandbox setup if required.

## Required checklist on each desktop

Each case must be marked `passed`, `failed`, or `not-tested`. A case passes only
when **every step in its row** passes. Record reproduction steps and screenshot/log
references for every failure. Never substitute DOM events for desktop input here.

| Record case | Procedure and expected result |
| --- | --- |
| `launch` | Launch normally and through extraction fallback; load/edit a fixture, save/reopen, and export PNG/JPEG/GIF/MP4. No blank window, crash, missing artwork or internet dependency. |
| `native-dialogs` | Use actual desktop Open, Save As and export dialogs. Cancel each; retry; replace an existing test file; attempt an unwritable folder. Cancellation/failure must not acknowledge a save, discard recovery or damage existing files. Verify the final destination and extension match the overwrite confirmation. |
| `scale-100`, `scale-125`, `scale-150`, `scale-200` | Set the desktop's real output scale to that percentage, relaunch if needed, and resize the app. Open File/View menus, color popup and export settings. Inspect text, clipping and popup visibility; draw and select objects; sample known canvas colors with the eyedropper. Coordinates and colors must remain correct. Record the actual desktop setting, not browser emulation. |
| `mixed-monitors` | Use two physical monitors with different resolutions and scaling. Record both. Move the window between them, maximize/restore, disconnect/reconnect one while editing, and repeat drawing/color/menu checks. The window and controls must remain reachable and input must stay aligned. VM-only/simulated monitor evidence is insufficient. |
| `drag-and-drop` | Drag local PNG/JPEG/GIF images from the desktop file manager onto the editor. Verify the intended artwork imports and remains correct through save/reopen. |
| `clipboard` | Copy/paste text and an image between the editor and another local desktop application; verify contents and Unicode. Check cancellation and focus changes do not paste into an unintended control. |
| `input-method` | Using the actual IBus/Fcitx5 engine, compose Japanese or Chinese text, select candidates, commit, cancel, undo and redo. Check arrow/Enter/Escape and editor shortcuts while composition is active. Verify saved/reopened text matches. Record the framework and engine. |
| `window-controls` | Resize, maximize/restore, minimize/restore, enter/leave fullscreen, and close/cancel a dirty document. Controls must remain usable and unsaved work protected. |

Missing hardware or an unavailable scale/input method is `not-tested`, not a pass.
Software-rendered CI does not qualify physical GPU drivers. Physical validation can
be performed separately from VM-based desktop checks, using the identical AppImage;
record the actual hardware details and evidence in the same desktop entry.

## Publication and record storage

- Version tags run the build, UI, Ubuntu compatibility and native Wayland checks.
- Test prereleases may publish after automated success, listing failed and untested manual cases.
- Regular version tags create draft releases containing the tested AppImage, checksum and desktop record. New records start with every manual case `not-tested`.
- A committed record at `docs/testing/desktop-results/vX.Y.Z.json` is optional. When present, it must match the candidate tag, source commit, SHA-256 and CI run ID and takes precedence over the attached record. Invalid or mismatched records block publication rather than falling back silently.
- Dispatch **Publish validated Linux regular release** from the default branch with the regular tag. It verifies the completed successful tag run and candidate assets. Without a committed report, it uses the attached candidate record.
- Untested cases are disclosed and do not block publication. Failed cases block regular publication. A failure in the candidate record cannot be downgraded to untested; clearing it requires a passing retest with notes and evidence.
- Successful publication makes the same AppImage bytes public and marks the release Latest. It does not rebuild or replace the AppImage.

Missing candidate records, malformed evidence, mismatched identity, changed assets,
and failed or missing automated jobs block publication. Manual statuses are a
maintainer's documented attestation, not proof that physical testing occurred.
A regular release does not imply that every manual desktop case passed.

Continue using the checklist after publication. Record failures with reproduction
steps and evidence, and fix them with regression coverage where practical. A
replacement binary needs its own identity and evidence; do not reuse old passes.
