# Soapy sticker ordering on Linux

Completed November 28, 2026. Version: `1.2.1-rc.1`.

The Linux sticker library now puts the Soapy category last. All other
categories and stickers retain their relative order. The shared manifest,
sticker IDs, image assets, existing projects, and Windows ordering are unchanged.
Ordering is reapplied when the edition becomes available and whenever the
library is rendered, including language changes.

Validation passed:

- Structure and JavaScript syntax checks.
- Linux development launch: Soapy last, all other IDs in their original order.
- Windows-edition development launch: original order retained, with Soapy first.
- English, Spanish, Japanese, and return to English: order retained.
- Clicking Soapy adds the original sticker to the canvas in both editions.
- Built AppImage: same order and click-to-add checks passed with an isolated
  profile and sandboxing enabled; process exited with code 0.
- Package-content, x64 architecture, executable permissions, and SHA-256 checks.

The Windows-edition check ran in development mode on Linux, not on a Windows PC.
Detailed results and screenshot: `out/linux-validation/soapy-last/`.

## AppImage

`dist/linux-soapy-last/Soapy.Panels-1.2.1-rc.1-x64.AppImage`

SHA-256:
`bb17f6e3f462c5361aa906d9437f80ebfd9d6202cef687b59269215c4fca9c74`

Close the currently running app, then launch this AppImage. The matching
`.AppImage.sha256` file is beside it. Previous builds are preserved.

No commit, push, or publication was performed. The previously reported Ubuntu
24.04 startup issue remains separate; no new Ubuntu CI validation was performed.
