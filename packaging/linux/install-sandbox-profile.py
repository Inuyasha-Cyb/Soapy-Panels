#!/usr/bin/env python3
"""Explicit, offline AppArmor setup for one Soapy Panels executable."""
import argparse
import hashlib
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile


def profile_for(executable):
    target = Path(executable).expanduser().resolve(strict=True)
    if not target.is_file() or not os.access(target, os.X_OK):
        raise ValueError('Choose an executable AppImage or the extracted soapy-panels binary.')
    if not (target.name == 'soapy-panels' or
            (target.name.startswith(('Soapy.Panels-', 'Soapy-Panels')) and target.name.endswith('.AppImage'))):
        raise ValueError('Choose the Soapy Panels AppImage or extracted soapy-panels binary, not AppRun.')
    value = str(target)
    if any(ord(c) < 32 or ord(c) == 127 or c in '*?[]{}^"\\' for c in value):
        raise ValueError('Move the executable to a path without control characters or AppArmor pattern characters.')
    name = 'soapy-panels-' + hashlib.sha256(value.encode('utf-8')).hexdigest()
    profile = (f'# Generated for exactly: {value}\n'
               'abi <abi/4.0>,\ninclude <tunables/global>\n'
               f'profile {name} "{value}" flags=(unconfined) {{\n  userns,\n}}\n')
    return name, profile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--print', action='store_true', dest='print_only', help='Review the exact profile without changing the system')
    mode.add_argument('--temporary', action='store_true', help='Load only until reboot; for disposable CI hosts')
    parser.add_argument('executable', help='Path to the AppImage or extracted soapy-panels binary')
    args = parser.parse_args()
    name, profile = profile_for(args.executable)
    if args.print_only:
        print(profile, end='')
        return
    if os.geteuid() != 0:
        raise PermissionError('Review with --print, then run this helper with sudo to authorize this executable.')
    compiler = Path('/usr/sbin/apparmor_parser')
    if not compiler.is_file():
        compiler = Path('/sbin/apparmor_parser')
    if not compiler.is_file():
        raise RuntimeError('AppArmor parser is unavailable. This helper is for Ubuntu 24.04-style namespace restrictions.')
    destination = Path('/etc/apparmor.d') / name
    with tempfile.TemporaryDirectory(prefix='soapy-apparmor-') as temporary:
        staged = Path(temporary) / name
        staged.write_text(profile, encoding='utf-8')
        # Compile without loading kernel policy or modifying the parser cache.
        subprocess.run([str(compiler), '--skip-kernel-load', '--skip-cache', str(staged)], check=True)
        created = False
        try:
            if not args.temporary:
                try:
                    fd = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
                except FileExistsError:
                    info = destination.lstat()
                    if (not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or
                            info.st_nlink != 1 or info.st_mode & 0o022 or
                            destination.read_text(encoding='utf-8') != profile):
                        raise RuntimeError(f'Refusing to replace an existing customized or unsafe profile: {destination}')
                else:
                    created = True
                    with os.fdopen(fd, 'w', encoding='utf-8') as stream:
                        stream.write(profile)
                        stream.flush()
                        os.fsync(stream.fileno())
            subprocess.run([str(compiler), '--replace', '--skip-cache', str(staged)], check=True)
        except Exception:
            if created:
                destination.unlink()
            raise
    print('Authorized this executable for Chromium sandbox namespaces.')
    print('Temporary profile (until reboot).' if args.temporary else f'Installed profile: {destination}')
    print('Launch Soapy Panels as your normal user. Moving or renaming it requires setup for the new path.')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f'Sandbox setup failed: {error}', file=sys.stderr)
        sys.exit(1)
