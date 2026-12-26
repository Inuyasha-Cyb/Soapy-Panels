# Ubuntu sandbox setup (offline)

Ubuntu 24.04 can require an application-specific AppArmor permission before
Chromium can create its sandbox. Soapy Panels keeps that sandbox enabled.
[Ubuntu documents this per-application setup](https://documentation.ubuntu.com/release-notes/24.04/#unprivileged-user-namespace-restrictions).

Use these steps only if startup reports an unusable sandbox or AppArmor namespace
restriction. They require administrator authorization once for the chosen
executable path. The helper uses only local files and the installed AppArmor
parser; it does not download anything. The editor never runs the helper itself.

## Portable AppImage

First verify the downloaded AppImage with its matching `.sha256` file. Put it in
its intended permanent folder and make it executable. In the commands below,
replace `Soapy.Panels-VERSION-x64.AppImage` with your actual filename.

Extract into a new folder that does not already contain `squashfs-root`:

```sh
chmod +x Soapy.Panels-VERSION-x64.AppImage
./Soapy.Panels-VERSION-x64.AppImage --appimage-extract
python3 ./squashfs-root/install-sandbox-profile.py --print "$PWD/Soapy.Panels-VERSION-x64.AppImage"
sudo python3 ./squashfs-root/install-sandbox-profile.py "$PWD/Soapy.Panels-VERSION-x64.AppImage"
./Soapy.Panels-VERSION-x64.AppImage
```

`--print` lets you review the exact profile before installation. The profile grants
sandbox namespace permission only to that executable path. It does not disable
AppArmor globally or disable Chromium's sandbox. Run the editor as your normal
user, not with `sudo`. Python 3 is needed only for this optional setup helper.

## Extraction fallback

If you will run the extracted application instead (for example, without FUSE),
authorize its actual binary, then use its normal launcher:

```sh
python3 ./squashfs-root/install-sandbox-profile.py --print "$PWD/squashfs-root/soapy-panels"
sudo python3 ./squashfs-root/install-sandbox-profile.py "$PWD/squashfs-root/soapy-panels"
./squashfs-root/AppRun
```

Keep the entire extracted directory. Authorization is tied to the canonical
executable path, not its contents: keep that path trusted. Moving or renaming the
application requires setup for its new path. The helper rejects AppArmor wildcard
and control characters in paths rather than broadening the permission.

## Removing the permission

The helper prints the installed `/etc/apparmor.d/soapy-panels-…` filename. Close the
app, then use that exact filename with `sudo apparmor_parser --remove FILE` and
`sudo rm -- FILE`. These commands remove only the selected application's profile.
If your administrator maintains a custom profile, consult them; the helper refuses
to overwrite an existing customized or unsafe file.

## Release validation

Ubuntu 22.04 is tested without this setup. Ubuntu 24.04 is tested with the helper's
per-executable authorization while the system-wide user-namespace restriction
remains enabled. Both normal AppImage launch and extraction fallback must pass
with Chromium's sandbox enabled. Test automation opts in explicitly using
`SOAPY_LINUX_SETUP_APPARMOR=1` on disposable CI hosts; it is off by default.
