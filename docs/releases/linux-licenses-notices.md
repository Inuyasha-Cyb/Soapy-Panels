# Linux Licenses and Notices update

Prepared November 26, 2026. Version remains `1.2.1-rc.1`.

## Changes

The Linux Help menu now has one **Licenses and Notices** entry. It opens a
one-page overview of software permissions, artwork ownership, third-party
assets, branding, privacy, and warranty information. A second tab contains
the complete license texts and notices as selectable, wrapped, scrollable
plain text. Both sections work offline and offer an external viewer button.
The full text is inserted as text, never interpreted as HTML. Load failures
show a retry action; closing and reopening returns to the overview.

The Linux Privacy Notice has an effective date of November 26, 2026 and no
draft status. It explains the permanent no-data-collection commitment, local
settings and assets, recovery copies, removing local data, voluntary support
messages, external websites, and separately managed cloud-sync folders.

Navigation labels are translated in all nine interface languages. Tab
navigation supports arrow keys and Home/End; Escape closes the dialog and
returns focus to Help. The Windows menu and original Windows legal documents
remain unchanged. Existing trusted document-opening IPC is reused.

Canonical documents:

- `docs/legal/Soapy_Panels_Linux_Terms_and_License.md`
- `docs/legal/Soapy_Panels_Linux_Privacy_Notice.md`

Their existing internal filenames remain stable. The licensing summary was
checked against the [official Apache License 2.0 text](https://www.apache.org/licenses/LICENSE-2.0).
The complete license remains authoritative.

## Local build and launch

New AppImage:

`dist/linux-licenses-notices/Soapy.Panels-1.2.1-rc.1-x64.AppImage`

SHA-256:

`e74a20e27abbf604b94cf0c08a0e0f08a7f9138f048bb27bec7056165c883099`

The matching `.AppImage.sha256` file is beside the AppImage. It is an x64
executable with mode `755`. Close the previous app before opening this build
so an existing instance does not receive the launch instead.

```bash
cd '/home/inuyasha/Documents/Soapy Panels/Soapy-Panels-public/dist/linux-licenses-notices'
sha256sum -c Soapy.Panels-1.2.1-rc.1-x64.AppImage.sha256
./Soapy.Panels-1.2.1-rc.1-x64.AppImage
```

The previously downloaded GitHub test copy is preserved at:

`/home/inuyasha/Downloads/Soapy Panels Test/2026-11-26/Soapy.Panels-1.2.1-rc.1-x64.AppImage`

Its SHA-256 is unchanged:
`5011e86b4031fc5fee4303e67f3243e3fa7dfaaa810b2f42cf4facd9f6729c73`.

## Validation

Logs, screenshots, network captures, and smoke reports are in
`out/linux-validation/licenses-notices/`.

- Node 22.23.2; Electron 43.8.4. No dependency upgrades or version change.
- Structure validation: passed.
- Unit tests: 160 passed, one Windows-specific test skipped on Linux.
- Integration tests: 10 passed.
- Asset licenses: passed (434 font files across 141 licensed directories).
- Release-tooling lint and targeted lint for changed legal tooling/tests: passed.
- Unpacked and extracted package checks: passed, including exact identity of
  generated, embedded, and externally accessible complete license notices.
- Windows original Markdown and PDF hashes: unchanged. Windows-edition legal
  UI regression passed in development mode with permanent entitlement to
  prevent the existing advertisement overlay from obscuring document controls.
  This is not a native Windows packaged test.
- Normal AppImage and extracted AppRun legal UI tests: passed on the local
  Zorin desktop with sandboxing enabled and isolated profiles. Tests cover
  embedded PDFs, complete text, external-file IPC, keyboard navigation,
  focus restoration, close/reopen, failed loading and retry, and no external
  web requests. The extracted test also checks all nine menu translations.
- Normal and extracted application smoke tests: passed. These exercise
  Community capabilities, bundled assets, live color selection, magnified
  sampling, New Project clearing paint, image/font import, recovery,
  save/reopen, PNG/JPEG/GIF/MP4 export, and clean shutdown. No external web
  requests were observed across these operations.
- Production dependency audit: zero advisories. Build audit: six moderate
  advisories, no high/critical advisories; configured thresholds pass. The
  affected build dependency chain is minimatch, app-builder-lib,
  @electron/universal, dmg-builder, electron-builder, and
  electron-builder-squirrel-windows. Details are in `audit.log`.

The first full desktop run included a paint/New Project timeout (the four
paint tests then passed in isolation) and a new test assertion that selected
the title container instead of the title text. The assertion was corrected;
the corrected packaged legal tests pass. See the final desktop-run result
below.

The previously reported Ubuntu 24.04 startup failure remains a separate
release blocker. This task did not rerun GitHub CI or establish compatibility
with every Linux distribution. No desktop entries were installed and no
sandbox workaround was added. No commit, push, upload, or publication occurred.

## Final desktop run

All **39 desktop tests passed** in `e2e-final.log`, including the paint/New
Project test and the corrected legal-view test with all nine languages. The
first-run failures and their targeted checks are retained above for traceability.
