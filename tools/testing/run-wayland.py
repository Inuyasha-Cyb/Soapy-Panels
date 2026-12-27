#!/usr/bin/env python3
"""Run the packaged smoke test as a native Wayland client, offline and sandboxed."""
import argparse
import json
import os
from pathlib import Path
import pwd
import signal
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]


def run_group(command, env, timeout):
    child = subprocess.Popen(command, cwd=ROOT, env=env, start_new_session=True)
    try:
        return child.wait(timeout=timeout)
    finally:
        try:
            os.killpg(child.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait()
        # A wrapper may exit before its children. Do not leave surviving group
        # members behind after a timeout or interrupted run.
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass


def require_isolation():
    parent = os.environ.get('SOAPY_TEST_PARENT_NETNS')
    current = os.readlink('/proc/self/ns/net')
    if not parent or current == parent:
        raise RuntimeError('A separate network namespace is required')
    interfaces = json.loads(subprocess.check_output(['ip', '-j', 'link'], text=True))
    if len(interfaces) != 1 or interfaces[0]['ifname'] != 'lo' or 'UP' not in interfaces[0]['flags']:
        raise RuntimeError('Only enabled loopback may exist in the runtime test namespace')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['appimage', 'extracted'])
    parser.add_argument('--scale', type=int, choices=[1, 2], default=1)
    parser.add_argument('--isolated', action='store_true', help=argparse.SUPPRESS)
    parser.add_argument('--compositor', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    env = os.environ.copy()
    report = Path(env.get('SOAPY_LINUX_REPORT_DIR', ROOT / 'out/linux-validation/wayland'))
    report = report.resolve() / f'scale-{args.scale}'
    env['SOAPY_LINUX_REPORT_DIR'] = str(report)
    command = [sys.executable, str(Path(__file__).resolve()), args.mode, '--scale', str(args.scale)]
    if not args.isolated and not args.compositor:
        env['SOAPY_TEST_PARENT_NETNS'] = os.readlink('/proc/self/ns/net')
        if env.get('GITHUB_ACTIONS') == 'true':
            # Do not remap the UID: Chromium's sandbox and the opt-in AppArmor
            # installer must see the real non-root CI user inside this namespace.
            forwarded = [f'{key}={value}' for key, value in env.items()
                         if key.startswith('SOAPY_') or key in ['PATH', 'GITHUB_ACTIONS', 'DEBUG']]
            command = ['sudo', '-n', 'unshare', '--net', 'bash', '-ec',
                       'ip link set lo up; exec "$@"', 'bash', 'runuser', '-u',
                       pwd.getpwuid(os.getuid()).pw_name, '--', 'env', *forwarded,
                       *command, '--isolated']
        else:
            command = ['unshare', '--user', '--map-current-user', '--keep-caps', '--net',
                       'bash', '-ec', 'ip link set lo up; exec "$@"', 'bash',
                       *command, '--isolated']
        return run_group(command, env, 600)

    require_isolation()
    if args.isolated:
        # Scaling is configured on the compositor, not forced in Chromium.
        screen = f'-screen 0 {1600 * args.scale}x{1000 * args.scale}x24 -nolisten tcp'
        with tempfile.TemporaryDirectory(prefix='soapy-wayland-session-') as runtime:
            env = os.environ.copy()
            env.update(XDG_RUNTIME_DIR=runtime, XDG_CURRENT_DESKTOP='Weston',
                       XDG_SESSION_TYPE='wayland', XDG_SESSION_DESKTOP='weston',
                       DESKTOP_SESSION='weston', WAYLAND_DISPLAY='soapy-test')
            env.pop('WAYLAND_SOCKET', None)
            return run_group(['xvfb-run', '-a', '-s', screen, 'dbus-run-session', '--',
                              *command, '--compositor'], env, 540)

    # The report root has already been set by the outer process.
    report = Path(os.environ['SOAPY_LINUX_REPORT_DIR'])
    report.mkdir(parents=True, exist_ok=True)
    metadata = {'mode': args.mode, 'scale': args.scale, 'networkIsolated': True,
                'compositorBackend': 'x11', 'applicationBackend': 'wayland'}
    try:
        version = subprocess.check_output(['weston', '--version'], text=True).strip()
        metadata['compositorVersion'] = version
        runtime = Path(os.environ['XDG_RUNTIME_DIR'])
        runtime.chmod(0o700)
        env = os.environ.copy()
        env.update(XDG_RUNTIME_DIR=str(runtime), XDG_SESSION_TYPE='wayland')
        env.pop('WAYLAND_DISPLAY', None)
        env.pop('WAYLAND_SOCKET', None)
        with (report / f'{args.mode}-weston.log').open('w') as log:
            weston = subprocess.Popen(['weston', '--backend=x11-backend.so',
                '--renderer=pixman', '--no-config', '--idle-time=0', '--socket=soapy-test',
                f'--width={1600 * args.scale}', f'--height={1000 * args.scale}',
                f'--scale={args.scale}'], env=env, stdout=log, stderr=log)
            try:
                deadline = time.monotonic() + 30
                while not (runtime / 'soapy-test').is_socket():
                    if weston.poll() is not None or time.monotonic() >= deadline:
                        raise RuntimeError('Weston did not create its Wayland socket; see compositor log')
                    time.sleep(0.1)
                env.pop('DISPLAY', None)
                env.pop('SOAPY_TEST_SCALE_FACTOR', None)
                env.update(WAYLAND_DISPLAY='soapy-test', WAYLAND_DEBUG='client',
                    SOAPY_TEST_OZONE_PLATFORM='wayland', SOAPY_TEST_WAYLAND_SCALE=str(args.scale),
                    SOAPY_TEST_COMPOSITOR_VERSION=version, SOAPY_TEST_NETWORK_ISOLATED='1')
                result = run_group(['node', 'tools/testing/smoke-linux.js', args.mode], env, 420)
                if result:
                    raise RuntimeError(f'Packaged Wayland test failed with exit code {result}')
                metadata['ok'] = True
                return 0
            finally:
                weston.terminate()
                try:
                    weston.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    weston.kill()
                    weston.wait()
    except Exception as error:
        metadata.update(ok=False, failure=str(error))
        raise
    finally:
        (report / f'{args.mode}-launcher.json').write_text(json.dumps(metadata, indent=2) + '\n')


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    sys.exit(main())
