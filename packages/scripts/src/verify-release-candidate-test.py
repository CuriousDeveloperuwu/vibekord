#!/usr/bin/env python3
"""Synthetic artifact regression tests; never use real releases or credentials."""

import hashlib
import json
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).with_name('verify-release-candidate.py')
MODULE = runpy.run_path(str(SCRIPT))
verify = MODULE['verify']
SERVER_FILES = MODULE['SERVER_FILES']
REVISION = 'a' * 40
VERSION = '0.1.0'
ARCH_PACKAGE = 'vibekord-0.1.0-1-x86_64.pkg.tar.zst'


class CandidateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.dist = self.root / 'out'
        self.dist.mkdir()

    def server(self):
        entries = []
        for name, target in SERVER_FILES.items():
            data = name.encode()
            (self.dist / name).write_bytes(data)
            entries.append({'name': name, 'target': target, 'size': len(data),
                            'checksum': hashlib.sha256(data).hexdigest()})
        self.metadata = {'version': VERSION, 'artifacts': entries}
        self.write_release()

    def write_release(self):
        (self.dist / 'release.json').write_text(json.dumps(self.metadata))

    def desktop(self, platform='win'):
        for suffix in MODULE['DESKTOP_TARGETS'][platform]:
            (self.dist / f'Vibekord-{VERSION}-{platform}-{suffix}').write_bytes(b'test')

        if platform == 'linux':
            (self.dist / ARCH_PACKAGE).write_bytes(b'test')

    def test_server_manifest_matches_all_targets_and_is_deterministic(self):
        self.server()
        result = verify('server', self.dist, VERSION, REVISION)
        self.assertEqual(len(result['files']), 5)
        self.assertTrue(result['candidateOnly'])
        self.assertEqual(result['sourceRevision'], REVISION)
        self.assertEqual(result, verify('server', self.dist, VERSION, REVISION))

    def test_server_missing_artifact_fails(self):
        self.server()
        (self.dist / next(iter(SERVER_FILES))).unlink()
        with self.assertRaises(ValueError):
            verify('server', self.dist, VERSION, REVISION)

    def test_server_corrupted_artifact_fails(self):
        self.server()
        name = next(iter(SERVER_FILES))
        (self.dist / name).write_bytes(b'x' * len(name))
        with self.assertRaisesRegex(ValueError, 'checksum'):
            verify('server', self.dist, VERSION, REVISION)

    def test_server_rejects_duplicate_wrong_target_and_unsafe_name(self):
        self.server()
        originals = [entry.copy() for entry in self.metadata['artifacts']]
        for replacement in (originals[1], {**originals[0], 'target': 'linux-arm64'},
                            {**originals[0], 'name': '../outside'}):
            with self.subTest(replacement=replacement):
                self.metadata['artifacts'] = [replacement, *originals[1:]]
                self.write_release()
                with self.assertRaises(ValueError):
                    verify('server', self.dist, VERSION, REVISION)

    def test_server_version_mismatch_and_stale_outputs_fail(self):
        self.server()
        with self.assertRaisesRegex(ValueError, 'version'):
            verify('server', self.dist, '0.1.1', REVISION)
        (self.dist / 'sharkord-linux-x64').write_bytes(b'stale')
        with self.assertRaises(ValueError):
            verify('server', self.dist, VERSION, REVISION)

    def test_desktop_manifest_all_platforms(self):
        for platform in MODULE['DESKTOP_TARGETS']:
            with self.subTest(platform=platform):
                for path in self.dist.iterdir():
                    path.unlink()
                self.desktop(platform)
                result = verify('desktop', self.dist, VERSION, REVISION, platform)
                self.assertEqual(len(result['files']), len(MODULE['DESKTOP_TARGETS'][platform]) + (platform == 'linux'))

    def test_desktop_requires_both_windows_installers(self):
        self.desktop()
        (self.dist / f'Vibekord-{VERSION}-win-x64.msi').unlink()
        with self.assertRaises(ValueError):
            verify('desktop', self.dist, VERSION, REVISION, 'win')

    def test_linux_requires_arch_alongside_appimage(self):
        name = f'Vibekord-{VERSION}-linux-x86_64.AppImage'
        (self.dist / name).write_bytes(b'appimage')
        with self.assertRaisesRegex(ValueError, 'Missing desktop artifacts'):
            verify('desktop', self.dist, VERSION, REVISION, 'linux')
        (self.dist / ARCH_PACKAGE).write_bytes(b'arch package')
        result = verify('desktop', self.dist, VERSION, REVISION, 'linux')
        self.assertEqual([artifact['name'] for artifact in result['files']], [name, ARCH_PACKAGE])

    def test_desktop_rejects_upstream_names_and_wrong_platform_metadata(self):
        self.desktop()
        extra = self.dist / 'Sharkord-0.1.0-win-x64.exe'
        extra.write_bytes(b'old')
        with self.assertRaises(ValueError):
            verify('desktop', self.dist, VERSION, REVISION, 'win')
        extra.unlink()
        (self.dist / 'latest-mac.yml').write_text('metadata')
        with self.assertRaises(ValueError):
            verify('desktop', self.dist, VERSION, REVISION, 'win')

    def test_desktop_includes_same_platform_metadata_and_blockmap(self):
        self.desktop()
        (self.dist / 'latest.yml').write_text('metadata')
        (self.dist / f'Vibekord-{VERSION}-win-x64.exe.blockmap').write_bytes(b'map')
        self.assertEqual(len(verify('desktop', self.dist, VERSION, REVISION, 'win')['files']), 4)

    def test_invalid_revision_version_and_platform_fail(self):
        for version, revision, platform in (('../0.1.0', REVISION, 'win'),
                                            (VERSION, 'short', 'win'),
                                            (VERSION, REVISION, None)):
            with self.assertRaises(ValueError):
                verify('desktop', self.dist, version, revision, platform)

    def test_empty_and_linked_artifacts_fail(self):
        self.desktop('linux')
        artifact = self.dist / f'Vibekord-{VERSION}-linux-x86_64.AppImage'
        artifact.write_bytes(b'')
        with self.assertRaises(ValueError):
            verify('desktop', self.dist, VERSION, REVISION, 'linux')
        artifact.unlink()
        target = self.root / 'outside'
        target.write_bytes(b'outside')
        try:
            artifact.symlink_to(target)
        except OSError:
            self.skipTest('Creating symlinks requires privileges on this platform')
        with self.assertRaises(ValueError):
            verify('desktop', self.dist, VERSION, REVISION, 'linux')

    def test_cli_writes_manifest_once(self):
        self.server()
        version_file = self.root / 'package.json'
        version_file.write_text(json.dumps({'version': VERSION}))
        output = self.dist / 'candidate-manifest.json'
        command = [sys.executable, str(SCRIPT), 'server', '--dist', str(self.dist),
                   '--version-file', str(version_file), '--revision', REVISION,
                   '--output', str(output)]
        subprocess.run(command, capture_output=True, check=True)
        self.assertEqual(json.loads(output.read_text())['version'], VERSION)
        self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)


if __name__ == '__main__':
    unittest.main()
