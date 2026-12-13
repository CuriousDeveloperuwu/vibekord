#!/usr/bin/env python3
"""Synthetic package layout and runtime replacement tests; no GPU required."""
import importlib.util
from pathlib import Path
import shutil
import struct
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent


def load(name):
    spec = importlib.util.spec_from_file_location(name, HERE / f'{name}.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


verify = load('verify-linux-package')
stage = load('stage-linux-runtime')
session = load('linux-session-audit')


def put(path, data=b'test'):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def elf(path, machine=62, appimage=False):
    header = bytearray(64)
    header[:7] = b'\x7fELF\x02\x01\x01'
    struct.pack_into('<H', header, 18, machine)
    if appimage:
        header[8:11] = b'AI\x02'
    put(path, header).chmod(0o755)
    return path


class LinuxPackageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / 'package'
        self.resources = self.root / 'resources'
        elf(self.root / 'vibekord')
        put(self.resources / 'app.asar')
        self.addon = elf(self.resources / 'app.asar.unpacked/node_modules/@vencord/venmic/prebuilds/linux-x64/addon.node')
        self.runtime = Path(self.temp.name) / 'staged'
        for name in ('bin/vibekord-capture', 'lib/libobs.so.32', 'lib/libobs-opengl.so',
                     'modules/linux-pipewire.so', 'modules/obs-webrtc.so', 'modules/obs-qsv11.so'):
            elf(self.runtime / name)
        put(self.runtime / 'share/obs/libobs/default.effect')
        put(self.runtime / 'runtime-layout-v1', b'1\n')
        put(self.runtime / 'host-dependencies.txt', b'libc.so.6\n')
        self.packaged = self.resources / 'native-capture/runtime'

    def copy_runtime(self):
        shutil.copytree(self.runtime, self.packaged)

    def test_chromium_only(self):
        self.assertEqual(verify.verify(self.root, 'x64')['mode'], 'chromium-only')

    def test_appimage_header(self):
        image = elf(self.root.parent / 'test.AppImage', appimage=True)
        self.assertEqual(len(verify.verify(self.root, 'x64', appimage=image)['appImageSha256']), 64)
        elf(image)
        with self.assertRaisesRegex(ValueError, 'type-2'):
            verify.verify(self.root, 'x64', appimage=image)

    def test_architecture(self):
        with self.assertRaisesRegex(ValueError, 'architecture'):
            verify.verify(self.root, 'arm64')

    def test_missing_venmic(self):
        self.addon.unlink()
        with self.assertRaisesRegex(ValueError, 'venmic'):
            verify.verify(self.root, 'x64')

    def test_wrong_venmic_architecture(self):
        elf(self.addon, machine=183)
        with self.assertRaisesRegex(ValueError, 'venmic'):
            verify.verify(self.root, 'x64')

    def test_native_copy(self):
        self.copy_runtime()
        self.assertEqual(verify.verify(self.root, 'x64', self.runtime)['mode'], 'native-test')

    def test_native_copy_without_gitkeep(self):
        self.copy_runtime()
        put(self.runtime / 'share/obs/obs-plugins/linux-pipewire/.gitkeep', b'')
        self.assertEqual(verify.verify(self.root, 'x64', self.runtime)['mode'], 'native-test')

    def test_native_not_expected(self):
        self.copy_runtime()
        with self.assertRaisesRegex(ValueError, 'Unexpected native runtime'):
            verify.verify(self.root, 'x64')

    def test_changed_runtime(self):
        self.copy_runtime()
        put(self.packaged / 'share/obs/libobs/default.effect', b'other')
        with self.assertRaisesRegex(ValueError, 'differs'):
            verify.verify(self.root, 'x64', self.runtime)

    def test_linked_runtime_entry(self):
        self.copy_runtime()
        (self.packaged / 'share/link').symlink_to(self.runtime)
        with self.assertRaisesRegex(ValueError, 'Linked'):
            verify.verify(self.root, 'x64', self.runtime)

    def test_unexpected_module(self):
        elf(self.runtime / 'modules/unknown.so')
        self.copy_runtime()
        with self.assertRaisesRegex(ValueError, 'Unexpected module'):
            verify.verify(self.root, 'x64', self.runtime)

    def test_nvenc_requires_matching_probe(self):
        elf(self.runtime / 'modules/obs-nvenc.so')
        self.copy_runtime()
        with self.assertRaisesRegex(ValueError, 'obs-nvenc-test'):
            verify.verify(self.root, 'x64', self.runtime)

    def test_missing_runtime_executable_permission(self):
        (self.runtime / 'bin/vibekord-capture').chmod(0o644)
        self.copy_runtime()
        with self.assertRaisesRegex(ValueError, 'execute permission'):
            verify.verify(self.root, 'x64', self.runtime)


class StageReplacementTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.target = self.root / 'runtime'
        self.work = self.root / 'work'
        for directory in (self.target, self.work):
            put(directory / stage.MARKER, b'1\n')
        put(self.target / 'old')
        put(self.work / 'new')

    def test_replaces_known_runtime(self):
        stage.replace_runtime(self.work, self.target)
        self.assertTrue((self.target / 'new').is_file())
        self.assertFalse((self.target / 'old').exists())
        self.assertFalse(list(self.root.glob('.runtime-stage-backup-*')))

    def test_refuses_unknown_marker(self):
        put(self.target / stage.MARKER, b'2\n')
        with self.assertRaisesRegex(RuntimeError, 'unrecognized'):
            stage.replace_runtime(self.work, self.target)
        self.assertTrue((self.target / 'old').is_file())

    def test_refuses_broken_symlink(self):
        shutil.rmtree(self.target)
        self.target.symlink_to(self.root / 'missing')
        with self.assertRaisesRegex(RuntimeError, 'unrecognized'):
            stage.replace_runtime(self.work, self.target)
        self.assertTrue(self.target.is_symlink())

    def test_restore_on_install_failure(self):
        rename = Path.rename

        def fail_work(source, target):
            if source == self.work:
                raise OSError('simulated installation failure')
            return rename(source, target)

        with patch.object(Path, 'rename', fail_work):
            with self.assertRaisesRegex(OSError, 'installation failure'):
                stage.replace_runtime(self.work, self.target)
        self.assertTrue((self.target / 'old').is_file())
        self.assertFalse(list(self.root.glob('.runtime-stage-backup-*')))

    def test_preserves_backup_if_restore_also_fails(self):
        rename = Path.rename

        def fail_both(source, target):
            if source == self.work or source.parent.name.startswith('.runtime-stage-backup-'):
                raise OSError('simulated failure')
            return rename(source, target)

        with patch.object(Path, 'rename', fail_both):
            with self.assertRaisesRegex(RuntimeError, 'previous runtime retained'):
                stage.replace_runtime(self.work, self.target)
        self.assertEqual(len(list(self.root.glob('.runtime-stage-backup-*/runtime/old'))), 1)


class SessionAuditTests(unittest.TestCase):
    def test_advertised_portal_capabilities_are_not_a_capture_result(self):
        values = {'version': 'u 6', 'AvailableSourceTypes': 'u 3',
                  'AvailableCursorModes': 'u 5'}

        def run(args):
            if args[0] == 'busctl':
                return 'ok', values[args[-1]]
            return 'ok', 'private device name'

        report = session.audit({'XDG_SESSION_TYPE': 'wayland',
                                'WAYLAND_DISPLAY': 'private-display'}, run)
        self.assertTrue(report['portal']['monitorAdvertised'])
        self.assertTrue(report['portal']['windowAdvertised'])
        self.assertEqual(report['portal']['cursorModes']['value'], 5)
        self.assertNotIn('private', str(report))

    def test_unavailable_properties_remain_unknown(self):
        report = session.audit({}, lambda _: ('missing-tool', ''))
        self.assertEqual(report['session'], 'unknown')
        self.assertIsNone(report['portal']['monitorAdvertised'])
        self.assertEqual(report['portal']['cursorModes']['status'], 'not-queried')
        self.assertEqual(report['pipewire'], 'missing-tool')

    def test_invalid_uint_is_not_a_valid_property(self):
        for value in ('s 3', 'u 4294967296', 'u 3 extra', 'u -1'):
            self.assertEqual(session.portal_property('version', lambda _: ('ok', value)),
                             {'status': 'invalid-response', 'value': None})


if __name__ == '__main__':
    unittest.main()
