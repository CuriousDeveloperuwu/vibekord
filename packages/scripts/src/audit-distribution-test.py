#!/usr/bin/env python3
import importlib.util
import json
import subprocess
import shutil
import sys
import tempfile
import unittest
from pathlib import Path


SPEC = importlib.util.spec_from_file_location(
    'audit_distribution', Path(__file__).with_name('audit-distribution.py'))
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)


class DistributionAuditTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()

    def write(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(content, bytes):
            path.write_bytes(content)
        else:
            path.write_text(content, encoding='utf-8')
        return path

    def lock(self):
        return {'lockfileVersion': 1, 'workspaces': {'': {
            'dependencies': {'@scope/pkg': '^1.0.0', 'missing': '1.0.0'}}},
            'packages': {'@scope/pkg': ['@scope/pkg@1.2.3', '', {}, 'sha512-YWJj'],
                         'missing': ['missing@1.0.0', '', {}],
                         'linked': ['linked@workspace:packages/linked']}}

    def test_bun_jsonc_trailing_commas_and_comments(self):
        raw = '''{"lockfileVersion": 1, // comment
          "workspaces": {"": {},}, "packages": {"a": ["a@1.0.0",
          "https://example.test/a,]", /* comment */ {},],},}'''
        self.assertEqual(audit.parse_lock(raw)['packages']['a'][1],
                         'https://example.test/a,]')

    def test_invalid_or_unknown_lock_rejected(self):
        for raw in ('{}', '{"lockfileVersion": 2}',
                    '{"lockfileVersion": 1 2, "packages": {}, "workspaces": {}}'):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                audit.parse_lock(raw)

    def test_dependencies_match_version_not_just_name(self):
        lock = self.lock()
        self.write('package.json', json.dumps(lock['workspaces']['']))
        self.write('node_modules/@scope/pkg/package.json', json.dumps({
            'name': '@scope/pkg', 'version': '1.2.3', 'license': 'MIT'}))
        license_file = self.write('node_modules/@scope/pkg/LICENSE', 'notice')
        self.write('node_modules/missing/package.json', json.dumps({
            'name': 'missing', 'version': '9.0.0', 'license': 'MIT'}))
        report = audit.dependency_inventory(self.root, lock)
        rows = {row['lock_key']: row for row in report['locked']}
        self.assertEqual(rows['@scope/pkg']['status'], 'declared-license-found')
        self.assertEqual(rows['@scope/pkg']['installed_candidates'][0]['notice_candidates'][0]['sha256'],
                         audit.sha256(license_file))
        self.assertEqual(rows['missing']['status'], 'not-found-locally')
        self.assertEqual(rows['linked']['status'], 'non-registry-or-workspace-review')
        self.assertEqual(report['unmatched_installed'][0]['version'], '9.0.0')
        self.assertTrue(all(row['matches_lock_declaration'] for row in report['direct']))

    def test_isolated_bun_store_and_missing_license(self):
        self.write('package.json', '{}')
        self.write('node_modules/.bun/foo@1.0.0/node_modules/foo/package.json',
                   '{"name":"foo","version":"1.0.0"}')
        lock = {'workspaces': {'': {}}, 'packages': {'foo': ['foo@1.0.0']}}
        row = audit.dependency_inventory(self.root, lock)['locked'][0]
        self.assertEqual(row['status'], 'license-metadata-review')
        self.assertIsNone(row['installed_candidates'][0]['declared_license'])

    def test_workspace_path_traversal_rejected(self):
        with self.assertRaises(ValueError):
            audit.dependency_inventory(self.root, {'workspaces': {'apps/..': {}}, 'packages': {}})

    def test_external_package_symlink_skipped(self):
        with tempfile.TemporaryDirectory() as external:
            target = Path(external)
            (target / 'package.json').write_text('{"name":"secret","version":"1.0.0"}')
            self.write('node_modules/.keep', '')
            (self.root / 'node_modules/secret').symlink_to(target, target_is_directory=True)
            found, skipped = audit.inventory_installed(self.root, [''])
            self.assertFalse(found)
            self.assertIn('node_modules/secret', skipped)

    def test_build_sizes_do_not_confuse_tarballs_with_sidecars(self):
        self.write('out/bundle.js', b'12345')
        self.write('out/bundle.js.gz', b'12')
        self.write('out/file.tar.gz', b'123')
        self.write('out/net.wasm', b'\x00asm')
        self.write('out/weights.onnx', b'x')
        self.write('out/NOTICE', b'x')
        report = audit.inventory_output(self.root, 'out')
        self.assertEqual(report['total_logical_bytes'], 16)
        self.assertEqual(report['precompressed_bytes'], 2)
        self.assertEqual(report['bytes_excluding_precompressed'], 14)
        files = {f['path']: f for f in report['files']}
        self.assertTrue(files['net.wasm']['wasm_magic_valid'])
        self.assertEqual(files['weights.onnx']['kind'], 'model')
        self.assertEqual(files['NOTICE']['kind'], 'notice')
        self.assertTrue(files['bundle.js.gz']['original_present'])

    def test_inline_wasm_marker_at_chunk_boundary(self):
        path = self.write('out/chunk.js', b'x' * (1024 * 1024 - 2) + b'AGFzbQ')
        self.assertTrue(audit.has_inline_wasm_marker(path))
        report = audit.inventory_output(self.root, 'out')
        self.assertTrue(report['files'][0]['inline_wasm_marker'])

    def test_missing_outputs_and_linked_output(self):
        self.assertEqual(audit.inventory_output(self.root, 'out')['status'], 'not-built')
        self.write('real/test', 'a')
        (self.root / 'out').symlink_to(self.root / 'real', target_is_directory=True)
        self.assertEqual(audit.inventory_output(self.root, 'out')['status'], 'unreadable-or-linked')

    def test_client_asset_gate(self):
        self.write('apps/client/public/rnnoise/rnnoise-bundle.js', b'original')
        self.write('apps/client/dist/index.html', b'html')
        self.write('apps/client/dist/rnnoise/rnnoise-bundle.js', b'original')
        directory = 'apps/client/dist'
        self.assertEqual(audit.check_client(self.root, audit.inventory_output(self.root, directory)), [])
        self.write(directory + '/rnnoise/rnnoise-bundle.js', b'changed')
        self.write(directory + '/dtln/dtln-processor.js', b'old')
        self.write(directory + '/broken.wasm', b'bad')
        self.write(directory + '/orphan.js.br', b'orphan')
        self.assertEqual(len(audit.check_client(self.root, audit.inventory_output(self.root, directory))), 4)

    def test_cli_reports_missing_build_and_strict_exit(self):
        script = self.root / 'packages/scripts/src/audit-distribution.py'
        script.parent.mkdir(parents=True)
        shutil.copyfile(Path(audit.__file__), script)
        self.write('package.json', '{}')
        self.write('bun.lock', json.dumps({'lockfileVersion': 1,
                                          'workspaces': {'': {}}, 'packages': {}}))
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        subprocess.run(['git', '-C', str(self.root), 'add', '.'], check=True)
        subprocess.run(['git', '-C', str(self.root), '-c', 'user.name=Test',
                        '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture'], check=True)
        result = subprocess.run([sys.executable, str(script), '--require-client-build'],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 1, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report['outputs']['apps/client/dist']['status'], 'not-built')
        self.assertFalse(report['worktree_dirty'])
        self.assertEqual(report['release_license_review'], 'not-performed-by-tool')

    def test_tracks_committed_assets_without_reading_worktree(self):
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        file = self.write('apps/client/public/rnnoise/rnnoise-bundle.js', b'committed')
        subprocess.run(['git', '-C', str(self.root), 'add', '.'], check=True)
        subprocess.run(['git', '-C', str(self.root), '-c', 'user.name=Test',
                        '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture'], check=True)
        file.write_bytes(b'changed content')
        assets = audit.tracked_assets(self.root)
        self.assertEqual(assets[0]['bytes'], len(b'committed'))
        self.assertEqual(assets[0]['kind'], 'known-inline-wasm')


if __name__ == '__main__':
    unittest.main()
