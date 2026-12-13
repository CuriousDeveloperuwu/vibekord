#!/usr/bin/env python3
"""Read-only session capability checks; never request capture permission."""
import json
import os
import re
import subprocess
import sys

PORTAL = 'org.freedesktop.portal.Desktop'
SCREENCAST = 'org.freedesktop.portal.ScreenCast'


def run_command(args):
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=5,
                                env={**os.environ, 'LC_ALL': 'C'}, check=False)
        return ('ok', result.stdout) if result.returncode == 0 else ('failed', '')
    except FileNotFoundError:
        return 'missing-tool', ''
    except subprocess.TimeoutExpired:
        return 'timeout', ''
    except (OSError, UnicodeError):
        return 'failed', ''


def portal_property(name, run):
    status, stdout = run(['busctl', '--user', 'get-property', PORTAL,
                          '/org/freedesktop/portal/desktop', SCREENCAST, name])
    if status != 'ok':
        return {'status': status, 'value': None}
    match = re.fullmatch(r'u ([0-9]{1,10})\s*', stdout)
    if not match or int(match[1]) > 0xffffffff:
        return {'status': 'invalid-response', 'value': None}
    return {'status': 'ok', 'value': int(match[1])}


def audit(env, run=run_command):
    # Never output the session bus address, display name, device list, host
    # name, process/window titles or PipeWire graph. These are local signals.
    session = env.get('XDG_SESSION_TYPE')
    if session not in ('wayland', 'x11'):
        session = 'unknown'
    version = portal_property('version', run)
    sources = portal_property('AvailableSourceTypes', run)
    cursors = (portal_property('AvailableCursorModes', run)
               if version['value'] is not None and version['value'] >= 2 else
               {'status': 'not-queried', 'value': None})
    mask = sources['value']
    return {
        'session': session,
        'waylandDisplaySet': bool(env.get('WAYLAND_DISPLAY') or env.get('WAYLAND_SOCKET')),
        'x11DisplaySet': bool(env.get('DISPLAY')),
        'pipewire': run(['pw-cli', 'info', '0'])[0],
        'pulseServer': run(['pactl', 'info'])[0],
        'portal': {
            'version': version,
            'sourceTypes': sources,
            'monitorAdvertised': None if mask is None else bool(mask & 1),
            'windowAdvertised': None if mask is None else bool(mask & 2),
            'cursorModes': cursors,
        },
    }


if __name__ == '__main__':
    if not sys.platform.startswith('linux'):
        sys.exit('Run the session audit on the target Linux desktop.')
    print(json.dumps(audit(os.environ), indent=2))
    print('Capabilities only; no source, permission, actual audio or video was tested.', file=sys.stderr)
