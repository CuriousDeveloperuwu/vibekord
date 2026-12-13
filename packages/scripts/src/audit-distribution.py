#!/usr/bin/env python3
"""Read-only dependency, license evidence and build-size inventory (0082)."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path


OUTPUTS = (
    'apps/client/dist',
    'apps/desktop/out',
    'apps/desktop/dist',
    'apps/desktop/native/capture/runtime',
    'apps/server/build/out',
)
DEPENDENCY_FIELDS = (
    'dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'
)
MODEL_SUFFIXES = {'.onnx', '.tflite', '.ort', '.safetensors', '.pt', '.pth', '.pb'}
COMPRESSIBLE = {'.js', '.mjs', '.css', '.html', '.json', '.svg', '.wasm', '.txt'}
DSP_PACKAGES = {'@workadventure/noise-suppression', '@ricky0123/vad-web', 'onnxruntime-web'}
NOTICE_NAME = re.compile(r'^(licen[cs]es?|copying|notices?|copyright|third[-_ ]party)(?:$|[._ -])', re.I)
NPM_SPEC = re.compile(r'^((?:@[^/@\s]+/)?[^/@:\s]+)@(\d+\.\d+\.\d+(?:[-+][\w.+-]+)?)$')
TOKEN = re.compile(r'"(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/|\s+|[^\s]', re.M)


def parse_lock(raw):
    """Bun text lockfiles allow comments and trailing commas; preserve strings."""
    # Keep whitespace so malformed adjacent JSON values cannot be merged.
    tokens = [m.group() for m in TOKEN.finditer(raw)]
    tokens = [' ' if token.startswith(('//', '/*')) else token for token in tokens]
    for i, token in enumerate(tokens):
        if token != ',':
            continue
        j = i + 1
        while j < len(tokens) and tokens[j].isspace():
            j += 1
        if j < len(tokens) and tokens[j] in (']', '}'):
            tokens[i] = ''
    cleaned = ''.join(tokens)
    data = json.loads(cleaned)
    if not isinstance(data, dict) or data.get('lockfileVersion') != 1:
        raise ValueError('unsupported Bun text lockfile version')
    if not isinstance(data.get('packages'), dict) or not isinstance(data.get('workspaces'), dict):
        raise ValueError('missing packages or workspaces in Bun lockfile')
    return data


def sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def has_inline_wasm_marker(path):
    markers = (b'data:application/wasm', b'AGFzbQ')
    tail = b''
    with path.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            data = tail + chunk
            if any(marker in data for marker in markers):
                return True
            tail = data[-32:]
    return False


def git(root, *args):
    return subprocess.check_output(['git', '--no-optional-locks', '-C', str(root), *args])


def within(root, path):
    try:
        return path.resolve(strict=True).is_relative_to(root)
    except (OSError, RuntimeError):
        return False


def safe_file(root, path):
    return within(root, path) and path.is_file() and not path.is_symlink()


def read_json(root, path):
    if not safe_file(root, path):
        raise ValueError('not an ordinary file within the checkout')
    data = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(data, dict):
        raise ValueError('expected JSON object')
    return data


def is_notice(path):
    return any(NOTICE_NAME.match(part) for part in Path(path).parts)


def asset_kind(path):
    name = Path(path).name.lower()
    suffix = Path(name).suffix
    if suffix in ('.br', '.gz'):
        return 'precompressed' if Path(path).with_suffix('').suffix.lower() in COMPRESSIBLE else 'archive'
    if is_notice(path):
        return 'notice'
    if suffix == '.wasm':
        return 'wasm'
    if suffix in MODEL_SUFFIXES:
        return 'model'
    if suffix in ('.bin', '.data', '.weights'):
        return 'possible-model-or-data'
    if name == 'rnnoise-bundle.js':
        return 'known-inline-wasm'
    if any(part in name for part in ('deepfilter', 'rnnoise', 'dtln', 'litert', 'silero')):
        return 'dsp-candidate'
    if suffix in ('.zip', '.tgz', '.appimage', '.dmg', '.msi', '.exe', '.deb', '.rpm'):
        return 'artifact-or-archive'
    if suffix in ('.dll', '.dylib', '.node') or re.search(r'\.so(?:\.\d+)*$', name):
        return 'native-library'
    return 'other'


def tracked_assets(root):
    assets = []
    for record in git(root, 'ls-tree', '-r', '-l', '-z', 'HEAD').split(b'\0'):
        if not record:
            continue
        header, raw_path = record.split(b'\t', 1)
        mode, kind, blob, size = header.split()
        if kind != b'blob':
            continue
        path = os.fsdecode(raw_path)
        size = int(size)
        category = asset_kind(path)
        if (category != 'other' or size >= 256 * 1024
                or path.startswith(('apps/client/public/', 'apps/client/src/audio-worklets/'))):
            assets.append({'path': path, 'bytes': size, 'git_blob': blob.decode(),
                           'mode': mode.decode(), 'kind': category})
    return assets


def inventory_installed(root, workspaces):
    """Inspect manifests/notice filenames, not package code or lifecycle scripts."""
    found = defaultdict(list)
    skipped = []
    seen_modules, seen_packages = set(), set()
    queue = [root / workspace / 'node_modules' for workspace in workspaces]
    while queue:
        modules = queue.pop()
        if not modules.exists() and not modules.is_symlink():
            continue
        if not within(root, modules) or not modules.is_dir():
            skipped.append(str(modules.relative_to(root)))
            continue
        modules = modules.resolve()
        if modules in seen_modules:
            continue
        seen_modules.add(modules)
        for entry in sorted(modules.iterdir()):
            if entry.name == '.bun' and within(root, entry) and entry.is_dir():
                for store in entry.iterdir():
                    if within(root, store) and store.is_dir():
                        queue.append(store / 'node_modules')
                queue.append(entry / 'node_modules')
                continue
            if entry.name.startswith('.'):
                continue
            if entry.name.startswith('@') and within(root, entry) and entry.is_dir():
                packages = sorted(entry.iterdir())
            else:
                packages = [entry]
            for package in packages:
                if not within(root, package) or not package.is_dir():
                    skipped.append(str(package.relative_to(root)))
                    continue
                package = package.resolve()
                if package in seen_packages:
                    continue
                seen_packages.add(package)
                queue.append(package / 'node_modules')
                manifest = package / 'package.json'
                try:
                    data = read_json(root, manifest)
                except (OSError, ValueError):
                    skipped.append(str(manifest.relative_to(root)))
                    continue
                name, version = data.get('name'), data.get('version')
                if not isinstance(name, str) or not isinstance(version, str):
                    skipped.append(str(manifest.relative_to(root)))
                    continue
                license_value = data.get('license')
                notices = []
                for candidate in sorted(package.iterdir()):
                    if not NOTICE_NAME.match(candidate.name) or not within(root, candidate):
                        continue
                    if safe_file(root, candidate):
                        notices.append({'name': candidate.name, 'sha256': sha256(candidate)})
                    elif candidate.is_dir():
                        notices.append({'name': candidate.name + '/', 'sha256': None})
                found[(name, version)].append({
                    'path': str(package.relative_to(root)),
                    'declared_license': license_value if isinstance(license_value, str) else None,
                    'notice_candidates': notices,
                })
    return found, sorted(set(skipped))


def dependency_inventory(root, lock):
    workspace_paths = sorted(lock['workspaces'])
    # only known monorepo workspace directories, never a lockfile-controlled external path
    if any((path and not re.fullmatch(r'(?:apps|packages)/[\w.-]+', path))
           or any(part in ('.', '..') for part in Path(path).parts)
           for path in workspace_paths):
        raise ValueError('unexpected workspace path in lockfile')
    installed, skipped = inventory_installed(root, workspace_paths)
    direct = []
    for workspace in workspace_paths:
        if not isinstance(lock['workspaces'][workspace], dict):
            raise ValueError(f'invalid lock workspace {workspace}')
        manifest = read_json(root, root / workspace / 'package.json')
        for field in DEPENDENCY_FIELDS:
            dependencies = manifest.get(field, {})
            if not isinstance(dependencies, dict):
                raise ValueError(f'invalid {field} in workspace {workspace}')
            for name in sorted(dependencies):
                spec = dependencies[name]
                # report dependency names without credential-bearing URL specifications
                direct.append({'workspace': workspace or '.', 'field': field,
                               'name': name, 'workspace_link': isinstance(spec, str)
                               and spec.startswith('workspace:'),
                               'matches_lock_declaration': spec == lock['workspaces'][workspace].get(field, {}).get(name)})
    packages = []
    for key, entry in sorted(lock['packages'].items()):
        if not isinstance(entry, list) or not entry or not isinstance(entry[0], str):
            raise ValueError(f'invalid lock entry: {key}')
        match = NPM_SPEC.fullmatch(entry[0])
        identity = match.groups() if match else None
        evidence = installed.get(identity, []) if identity else []
        integrity = next((value for value in entry[1:] if isinstance(value, str)
                          and re.fullmatch(r'sha(?:1|256|384|512)-[A-Za-z0-9+/=]+', value)), None)
        packages.append({'lock_key': key, 'name': identity[0] if identity else None,
                         'version': identity[1] if identity else None,
                         'integrity': integrity, 'installed_candidates': evidence,
                         'status': ('non-registry-or-workspace-review' if not identity else
                                    'not-found-locally' if not evidence else
                                    'license-metadata-review' if any(not item['declared_license'] for item in evidence)
                                    else 'declared-license-found')})
    matched = {(item['name'], item['version']) for item in packages if item['name']}
    unmatched = [{'name': name, 'version': version, 'installed_candidates': evidence}
                 for (name, version), evidence in sorted(installed.items())
                 if (name, version) not in matched]
    dsp_assets = {}
    for (name, _version), candidates in sorted(installed.items()):
        if name in DSP_PACKAGES:
            for candidate in candidates:
                path = candidate['path']
                dsp_assets[path] = inventory_output(root, path, exclude_nested_dependencies=True)
    return {'direct': direct, 'locked': packages, 'unmatched_installed': unmatched,
            'dsp_package_assets': dsp_assets, 'skipped_paths': skipped,
            'status_counts': dict(Counter(p['status'] for p in packages))}


def inventory_output(root, relative, exclude_nested_dependencies=False):
    directory = root / relative
    if not directory.exists() and not directory.is_symlink():
        return {'status': 'not-built', 'files': [], 'skipped': []}
    if (not within(root, directory) or directory.resolve() != directory
            or not directory.is_dir()):
        return {'status': 'unreadable-or-linked', 'files': [], 'skipped': [relative]}
    files, skipped = [], []
    def walk_error(error):
        raise error

    for parent, dirs, names in os.walk(directory, followlinks=False, onerror=walk_error):
        parent = Path(parent)
        for name in sorted(dirs):
            candidate = parent / name
            if exclude_nested_dependencies and name == 'node_modules':
                dirs.remove(name)
                continue
            if candidate.is_symlink() or not within(root, candidate):
                dirs.remove(name)
                skipped.append(str(candidate.relative_to(directory)))
        for name in sorted(names):
            path = parent / name
            rel = path.relative_to(directory).as_posix()
            if not safe_file(root, path):
                skipped.append(rel)
                continue
            kind = asset_kind(rel)
            item = {'path': rel, 'bytes': path.stat().st_size, 'kind': kind,
                    'sha256': sha256(path)}
            if path.suffix.lower() in ('.js', '.mjs'):
                item['inline_wasm_marker'] = has_inline_wasm_marker(path)
            if kind == 'wasm':
                with path.open('rb') as handle:
                    item['wasm_magic_valid'] = handle.read(4) == b'\x00asm'
            if kind == 'precompressed':
                item['original_present'] = safe_file(root, path.with_suffix(''))
            files.append(item)
    files.sort(key=lambda item: item['path'])
    totals = defaultdict(int)
    for item in files:
        totals[item['kind']] += item['bytes']
    sidecars = totals.get('precompressed', 0)
    return {'status': 'present', 'files': files, 'skipped': sorted(skipped),
            'total_logical_bytes': sum(totals.values()), 'precompressed_bytes': sidecars,
            'bytes_excluding_precompressed': sum(totals.values()) - sidecars,
            'bytes_by_kind': dict(totals)}


def check_client(root, output):
    issues = []
    if output['status'] != 'present' or output['skipped']:
        return ['client output missing, unreadable or contains skipped paths']
    files = {item['path']: item for item in output['files']}
    if not files.get('index.html', {}).get('bytes'):
        issues.append('client index.html missing or empty')
    bundle = 'rnnoise/rnnoise-bundle.js'
    original = root / 'apps/client/public' / bundle
    if (not safe_file(root, original) or not files.get(bundle, {}).get('bytes')
            or sha256(original) != files[bundle]['sha256']):
        issues.append('RNNoise public bundle missing or differs from source')
    for name in files:
        if name.startswith('dtln/') or Path(name).name in {
            'dtln-processor.js', 'resampling-postscript.js'
        }:
            issues.append(f'retired DTLN public asset found: {name}')
    for item in files.values():
        if item.get('wasm_magic_valid') is False:
            issues.append(f'invalid WASM magic: {item["path"]}')
        if item.get('original_present') is False:
            issues.append(f'orphan precompressed candidate: {item["path"]}')
    return issues


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--require-client-build', action='store_true',
                        help='fail on missing client output or structural asset failures')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[3]
    lock_path = root / 'bun.lock'
    try:
        if not safe_file(root, lock_path):
            raise ValueError('missing or linked root bun.lock')
        lock = parse_lock(lock_path.read_text(encoding='utf-8'))
        outputs = {relative: inventory_output(root, relative) for relative in OUTPUTS}
        issues = check_client(root, outputs['apps/client/dist'])
        report = {
            'schema_version': 1,
            'revision': git(root, 'rev-parse', 'HEAD').decode().strip(),
            'worktree_dirty': bool(git(root, 'status', '--porcelain', '--untracked-files=normal')),
            'lock_sha256': sha256(lock_path),
            'dependencies': dependency_inventory(root, lock),
            'tracked_assets_at_head': tracked_assets(root),
            'outputs': outputs,
            'client_structural_issues': issues,
            'release_license_review': 'not-performed-by-tool',
        }
        print(json.dumps(report, indent=2, sort_keys=True))
        return int(args.require_client_build and bool(issues))
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(f'audit-distribution: {error}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
