#!/usr/bin/env python3
"""Verify local candidate files and record their identity; never publish them."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

REPOSITORY = 'CuriousDeveloperuwu/vibekord'
SERVER_FILES = {
    'vibekord-linux-x64': 'linux-x64',
    'vibekord-linux-arm64': 'linux-arm64',
    'vibekord-windows-x64.exe': 'windows-x64',
    'vibekord-macos-arm64': 'darwin-arm64',
}
DESKTOP_TARGETS = {
    'linux': ('x86_64.AppImage',),
    'win': ('x64.exe', 'x64.msi'),
    'mac': ('x64.dmg', 'arm64.dmg', 'x64.zip', 'arm64.zip'),
}
DESKTOP_SUFFIXES = {'.appimage', '.exe', '.msi', '.dmg', '.zip', '.blockmap'}
VERSION = re.compile(r'(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?')
REVISION = re.compile(r'[0-9a-f]{40}')
MANIFEST_NAME = 'candidate-manifest.json'


def unique_object(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError(f'Duplicate JSON key: {key}')
        result[key] = value
    return result


def read_json(path):
    with path.open(encoding='utf-8') as file:
        return json.load(file, object_pairs_hook=unique_object)


def require_file(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size <= 0:
        raise ValueError(f'Missing, linked or empty artifact: {path}')
    return path


def fingerprint(path):
    require_file(path)
    with path.open('rb') as file:
        checksum = hashlib.file_digest(file, 'sha256').hexdigest()
    return {'name': path.name, 'size': path.stat().st_size, 'sha256': checksum}


def server_files(dist, version):
    expected = set(SERVER_FILES) | {'release.json'}
    if {path.name for path in dist.iterdir()} != expected:
        raise ValueError('Unexpected or missing server build outputs (clean build required)')
    release = read_json(require_file(dist / 'release.json'))
    if not isinstance(release, dict) or release.get('version') != version:
        raise ValueError('Server release metadata version mismatch')
    entries = release.get('artifacts')
    if not isinstance(entries, list) or len(entries) != len(SERVER_FILES):
        raise ValueError('Incomplete server release metadata')
    seen = set()
    files = []
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError('Invalid server artifact entry')
        name = entry.get('name')
        if not isinstance(name, str) or name not in SERVER_FILES or name in seen:
            raise ValueError('Unexpected or repeated server artifact name')
        if entry.get('target') != SERVER_FILES[name]:
            raise ValueError(f'Wrong server target for {name}')
        actual = fingerprint(dist / name)
        if (type(entry.get('size')) is not int or entry['size'] != actual['size']
                or entry.get('checksum') != actual['sha256']):
            raise ValueError(f'Server metadata size/checksum mismatch: {name}')
        seen.add(name)
        files.append({**actual, 'target': entry['target']})
    files.append(fingerprint(dist / 'release.json'))
    return sorted(files, key=lambda item: item['name'])


def desktop_files(dist, version, platform):
    required = {f'Vibekord-{version}-{platform}-{suffix}'
                for suffix in DESKTOP_TARGETS[platform]}
    if platform == 'linux':
        if not re.fullmatch(r'\d+\.\d+\.\d+(?:-rc\.[1-9]\d*)?', version):
            raise ValueError('Invalid Arch desktop version')
        required.add(f"vibekord-{version.replace('-rc.', 'rc')}-1-x86_64.pkg.tar.zst")
    # Only inspect the top-level files uploaded by the packaging workflow.
    # Unpacked directories are checked by the existing platform verifiers.
    artifacts = {}
    for path in dist.iterdir():
        if path.name == MANIFEST_NAME:
            raise ValueError('Stale candidate manifest; use a clean build directory')
        if (path.suffix.lower() not in DESKTOP_SUFFIXES
                and not path.name.endswith('.pkg.tar.zst') and not (
                path.name.startswith('latest') and path.suffix == '.yml')):
            continue
        artifacts[path.name] = fingerprint(path)
    if not required.issubset(artifacts):
        raise ValueError(f'Missing desktop artifacts: {sorted(required - artifacts.keys())}')
    allowed_sidecars = {f'{name}.blockmap' for name in required}
    allowed_metadata = {
        'linux': {'latest-linux.yml'},
        'win': {'latest.yml'},
        'mac': {'latest-mac.yml'},
    }[platform]
    unexpected = artifacts.keys() - required - allowed_sidecars - allowed_metadata
    if unexpected:
        raise ValueError(f'Unexpected desktop candidate assets: {sorted(unexpected)}')
    return [artifacts[name] for name in sorted(artifacts)]


def verify(product, dist, version, revision, platform=None):
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        raise ValueError('Invalid candidate version')
    if not isinstance(revision, str) or not REVISION.fullmatch(revision):
        raise ValueError('Expected full lowercase Git revision')
    if dist.is_symlink() or not dist.is_dir():
        raise ValueError('Missing or linked build directory')
    if product == 'server' and platform is None:
        files = server_files(dist, version)
    elif product == 'desktop' and platform in DESKTOP_TARGETS:
        files = desktop_files(dist, version, platform)
    else:
        raise ValueError('Invalid product/platform combination')
    return {
        'schemaVersion': 1, 'repository': REPOSITORY, 'product': product,
        'version': version, 'sourceRevision': revision,
        'platform': platform, 'files': files,
        'candidateOnly': True,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('product', choices=('server', 'desktop'))
    parser.add_argument('--dist', type=Path, required=True)
    parser.add_argument('--version-file', type=Path, required=True)
    parser.add_argument('--revision', required=True)
    parser.add_argument('--platform', choices=DESKTOP_TARGETS)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    try:
        version_file = read_json(args.version_file)
        if not isinstance(version_file, dict):
            raise ValueError('Invalid version file')
        result = verify(args.product, args.dist, version_file.get('version'),
                        args.revision, args.platform)
        encoded = json.dumps(result, indent=2, allow_nan=False) + '\n'
        if args.output is not None:
            if args.output.absolute() != (args.dist / MANIFEST_NAME).absolute():
                raise ValueError('Output must be candidate-manifest.json in the build directory')
            with args.output.open('x', encoding='utf-8') as file:
                file.write(encoded)
        print(encoded, end='')
    except (OSError, ValueError) as error:
        parser.exit(1, f'Candidate verification: {error}\n')
    print('Identity/checksums only; no signing, installation or release acceptance.',
          file=sys.stderr)


if __name__ == '__main__':
    main()
