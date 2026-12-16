#!/usr/bin/env python3
"""Check Windows build layout without installing, launching or publishing it."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys

DESKTOP = Path(__file__).resolve().parents[2]
AMD64 = 0x8664
I386 = 0x014C
MSI_MAGIC = bytes.fromhex('d0cf11e0a1b11ae1')
GAME_CAPTURE_FILES = {
    f'share/obs/obs-plugins/win-capture/{name}{bits}{extension}': (
        AMD64 if bits == 64 else I386
    )
    for bits in (32, 64)
    for name, extension in (
        ('graphics-hook', '.dll'),
        ('inject-helper', '.exe'),
        ('get-graphics-offsets', '.exe'),
    )
}
REQUIRED_RUNTIME = (
    'bin/vibekord-capture.exe', 'bin/obs.dll', 'bin/libobs-d3d11.dll',
    'bin/libobs-winrt.dll',
    'modules/win-capture.dll', 'modules/win-wasapi.dll', 'modules/obs-webrtc.dll',
    'share/obs/libobs/default.effect', 'runtime-layout-v1',
    *GAME_CAPTURE_FILES,
)
ENCODER_MODULES = ('obs-nvenc.dll', 'obs-qsv11.dll', 'obs-ffmpeg.dll')


def require_file(path):
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError(f'Missing or empty file: {path}')
    return path


def pe_machine(path):
    with require_file(path).open('rb') as file:
        header = file.read(64)
        if len(header) != 64 or header[:2] != b'MZ':
            raise ValueError(f'Not a PE file: {path}')
        offset = struct.unpack_from('<I', header, 60)[0]
        if offset < 64 or offset > path.stat().st_size - 24:
            raise ValueError(f'Invalid PE header offset: {path}')
        file.seek(offset)
        coff = file.read(24)
        if len(coff) != 24 or coff[:4] != b'PE\0\0':
            raise ValueError(f'Invalid PE signature: {path}')
        return struct.unpack_from('<H', coff, 4)[0]


def require_machine(path, allowed):
    machine = pe_machine(path)
    if machine not in allowed:
        raise ValueError(f'Unexpected PE machine 0x{machine:04x}: {path}')


def runtime_inventory(runtime):
    if not runtime.is_dir() or runtime.is_symlink():
        raise ValueError(f'Missing or linked runtime: {runtime}')
    for name in REQUIRED_RUNTIME:
        require_file(runtime / name)
    if (runtime / 'runtime-layout-v1').read_text(encoding='ascii').strip() != '1':
        raise ValueError('Unknown runtime layout marker')
    if not any((runtime / 'modules' / name).is_file() for name in ENCODER_MODULES):
        raise ValueError('No staged hardware encoder module')
    inventory = {}
    for file in sorted(runtime.rglob('*')):
        if file.is_symlink() or getattr(file, 'is_junction', lambda: False)():
            raise ValueError(f'Linked runtime entry: {file}')
        if not file.is_file():
            continue
        relative = file.relative_to(runtime)
        relative_name = relative.as_posix()
        if relative_name in GAME_CAPTURE_FILES:
            require_machine(file, {GAME_CAPTURE_FILES[relative_name]})
        elif relative.parts[0] in ('bin', 'modules'):
            if file.suffix.lower() in ('.dll', '.exe'):
                require_machine(file, {AMD64})
            if '.so' in file.name.lower():
                raise ValueError(f'Linux binary in Windows runtime: {file}')
        with file.open('rb') as handle:
            inventory[relative.as_posix()] = hashlib.file_digest(handle, 'sha256').hexdigest()
    return inventory


def verify(dist, version, staged_runtime=None, with_installers=False):
    unpacked = dist / 'win-unpacked'
    require_machine(unpacked / 'Vibekord.exe', {AMD64})
    resources = unpacked / 'resources'
    require_file(resources / 'app.asar')
    native = resources / 'native-capture'
    result = {}
    if staged_runtime is not None:
        if not with_installers and (list(dist.glob('*.exe')) or list(dist.glob('*.msi'))):
            raise ValueError('Native audit must be unpacked-only, with no installers')
        expected = runtime_inventory(staged_runtime)
        actual = runtime_inventory(native / 'runtime')
        if expected != actual:
            raise ValueError('Packaged native runtime differs from staged runtime')
        if not with_installers:
            return {'mode': 'native-unpacked', 'runtimeFiles': len(actual)}
        for dll in ('vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll'):
            require_file(native / 'runtime' / 'bin' / dll)
        result['runtimeFiles'] = len(actual)
    elif native.exists():
        raise ValueError('Experimental native runtime in regular Windows package')
    # NSIS bootstrapper can be x86 even when the installed application is x64.
    stem = f'Vibekord-{version}-win-x64'
    installer = dist / f'{stem}.exe'
    require_machine(installer, {I386, AMD64})
    msi = require_file(dist / f'{stem}.msi')
    with msi.open('rb') as file:
        if file.read(8) != MSI_MAGIC:
            raise ValueError(f'Not a compound-file MSI container: {msi}')
    return {'mode': 'native-x64' if staged_runtime else 'regular-x64',
            'installers': [installer.name, msi.name], **result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=DESKTOP / 'dist')
    parser.add_argument('--staged-runtime', type=Path, help='Verify bundled OBS against this staging tree')
    parser.add_argument('--runtime-only', type=Path, help='Verify the staged OBS runtime before packaging')
    parser.add_argument('--with-installers', action='store_true', help='Require both native Windows installers')
    args = parser.parse_args()
    try:
        if args.runtime_only is not None:
            runtime_inventory(args.runtime_only)
            print('Staged Windows OBS runtime verified.')
            return
        version = json.loads((DESKTOP / 'package.json').read_text(encoding='utf-8'))['version']
        result = verify(args.dist, version, args.staged_runtime, args.with_installers)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f'Windows package audit: {error}\n')
    print(json.dumps({'layout': 'pass', **result}, indent=2))
    print('Layout only; installation, signing, capture and audio require Windows tests.', file=sys.stderr)


if __name__ == '__main__':
    main()
