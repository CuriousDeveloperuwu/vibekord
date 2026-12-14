#!/usr/bin/env python3
"""Verify a locally built Linux AppImage/extracted package without launching it."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import sys

MACHINES = {'x64': 62, 'arm64': 183}
MODULES = {
    'linux-pipewire.so', 'linux-pulseaudio.so', 'linux-capture.so',
    'obs-nvenc.so', 'obs-qsv11.so', 'obs-ffmpeg.so', 'obs-webrtc.so',
}
ENCODERS = {'obs-nvenc.so', 'obs-qsv11.so', 'obs-ffmpeg.so'}


def require_file(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size == 0:
        raise ValueError(f'Missing, linked or empty file: {path}')
    return path


def elf_header(path, arch, executable=False):
    with require_file(path).open('rb') as handle:
        header = handle.read(64)
    if (len(header) != 64 or header[:4] != b'\x7fELF' or
            header[4:6] != b'\x02\x01' or header[6] != 1):
        raise ValueError(f'Not a little-endian ELF64 file: {path}')
    if struct.unpack_from('<H', header, 18)[0] != MACHINES[arch]:
        raise ValueError(f'Wrong ELF architecture for {arch}: {path}')
    if executable and not os.access(path, os.X_OK):
        raise ValueError(f'Missing execute permission: {path}')
    return header


def runtime_inventory(runtime, arch):
    if runtime.is_symlink() or not runtime.is_dir():
        raise ValueError(f'Missing or linked runtime: {runtime}')
    for path in runtime.rglob('*'):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError(f'Linked or special runtime entry: {path}')
    for name in ('bin/vibekord-capture', 'lib/libobs-opengl.so',
                 'modules/linux-pipewire.so', 'modules/obs-webrtc.so',
                 'share/obs/libobs/default.effect', 'runtime-layout-v1'):
        require_file(runtime / name)
    if (runtime / 'runtime-layout-v1').read_text(encoding='ascii').strip() != '1':
        raise ValueError('Unknown runtime layout marker')
    if not any(p.is_file() for p in (runtime / 'lib').glob('libobs.so*')):
        raise ValueError('Missing libobs core library')
    module_files = list((runtime / 'modules').iterdir())
    if not all(p.is_file() for p in module_files):
        raise ValueError('Unexpected directory in module inventory')
    modules = {p.name for p in module_files}
    if modules - MODULES or not modules & ENCODERS:
        raise ValueError('Unexpected module or no hardware encoder module')
    if 'obs-nvenc.so' in modules:
        require_file(runtime / 'bin/obs-nvenc-test')
    if not (runtime / 'host-dependencies.txt').is_file():
        raise ValueError('Missing staged host-dependency inventory')
    inventory = {}
    for file in sorted(runtime.rglob('*')):
        if not file.is_file():
            continue
        relative = file.relative_to(runtime)
        top = relative.parts[0]
        # electron-builder omits empty Git placeholders in OBS data directories.
        if top == 'share' and file.name == '.gitkeep' and file.stat().st_size == 0:
            continue
        if top == 'bin':
            if relative.as_posix() not in ('bin/vibekord-capture', 'bin/obs-nvenc-test', 'bin/obs-qsv-test'):
                raise ValueError(f'Unexpected runtime executable: {relative}')
            elf_header(file, arch, executable=True)
        elif top in ('lib', 'modules'):
            elf_header(file, arch)
        elif top not in ('share', 'runtime-layout-v1', 'host-dependencies.txt'):
            raise ValueError(f'Unexpected runtime entry: {relative}')
        with file.open('rb') as handle:
            inventory[relative.as_posix()] = hashlib.file_digest(handle, 'sha256').hexdigest()
    return inventory


def verify(root, arch, staged_runtime=None, appimage=None):
    elf_header(root / 'vibekord', arch, executable=True)
    resources = root / 'resources'
    require_file(resources / 'app.asar')
    # venmic is optional at install time, but the Linux audio acceptance gate
    # requires its native addon outside ASAR, for the packaged architecture.
    addons = resources / 'app.asar.unpacked/node_modules/@vencord/venmic'
    usable = []
    for file in addons.rglob('*.node'):
        try:
            elf_header(file, arch)
        except ValueError:
            continue  # prebuilds can include other architectures
        usable.append(file.relative_to(resources).as_posix())
    if not usable:
        raise ValueError('No matching unpacked venmic native addon')
    native = resources / 'native-capture'
    result = {'architecture': arch, 'venmicAddons': sorted(usable)}
    if staged_runtime is not None:
        if native.is_symlink():
            raise ValueError('Linked native-capture directory')
        if {p.name for p in native.iterdir()} != {'runtime'}:
            raise ValueError('Unexpected native-capture package contents')
        expected = runtime_inventory(staged_runtime, arch)
        actual = runtime_inventory(native / 'runtime', arch)
        if actual != expected:
            raise ValueError('Packaged native runtime differs from staged runtime')
        result.update(mode='native-test', runtimeFiles=len(actual))
    else:
        if native.is_symlink() or (native.exists() and any(native.iterdir())):
            raise ValueError('Unexpected native runtime in Chromium-only package')
        result['mode'] = 'chromium-only'
    if appimage is not None:
        header = elf_header(appimage, arch, executable=True)
        if header[8:11] != b'AI\x02':
            raise ValueError('Not a type-2 AppImage')
        with appimage.open('rb') as handle:
            result['appImageSha256'] = hashlib.file_digest(handle, 'sha256').hexdigest()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument('--root', type=Path, help='linux-unpacked or trusted extracted AppImage root')
    target.add_argument('--runtime-only', type=Path, help='Verify the staged OBS runtime before packaging')
    parser.add_argument('--arch', choices=MACHINES, default='x64')
    parser.add_argument('--appimage', type=Path, help='Also check AppImage ELF header and SHA-256')
    parser.add_argument('--staged-runtime', type=Path, help='Expected local OBS runtime; absent means Chromium-only')
    args = parser.parse_args()
    try:
        if args.runtime_only is not None:
            runtime_inventory(args.runtime_only, args.arch)
            print('Staged OBS runtime verified.')
            return
        result = verify(args.root, args.arch, args.staged_runtime, args.appimage)
    except (OSError, ValueError) as error:
        parser.exit(1, f'Linux package audit: {error}\n')
    print(json.dumps({'layout': 'pass', **result}, indent=2))
    print('Layout only; verify dependency loading, portal, GPU and audio on a real desktop.', file=sys.stderr)


if __name__ == '__main__':
    main()
