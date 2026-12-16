#!/usr/bin/env python3
"""Synthetic package-layout tests; no actual Windows binaries are included."""
import importlib.util
from pathlib import Path
import shutil
import struct
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True

spec = importlib.util.spec_from_file_location('verifier', Path(__file__).with_name('verify-windows-package.py'))
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


def put(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def pe(path, machine=verifier.AMD64):
    data = bytearray(88)
    data[:2] = b'MZ'
    struct.pack_into('<I', data, 60, 64)
    data[64:68] = b'PE\0\0'
    struct.pack_into('<H', data, 68, machine)
    put(path, data)


class WindowsPackageTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.dist = self.root / 'dist'
        self.resources = self.dist / 'win-unpacked/resources'
        pe(self.dist / 'win-unpacked/Vibekord.exe')
        put(self.resources / 'app.asar', b'fixture')
        self.exe = self.dist / 'Vibekord-0.1.0-win-x64.exe'
        self.msi = self.dist / 'Vibekord-0.1.0-win-x64.msi'
        pe(self.exe, verifier.I386)
        put(self.msi, verifier.MSI_MAGIC)

    def native(self):
        self.exe.unlink()
        self.msi.unlink()
        runtime = self.root / 'staged'
        for name in verifier.REQUIRED_RUNTIME:
            path = runtime / name
            if path.suffix in ('.exe', '.dll'):
                pe(path, verifier.GAME_CAPTURE_FILES.get(name, verifier.AMD64))
            else:
                put(path, b'1\n' if name == 'runtime-layout-v1' else b'fixture')
        pe(runtime / 'modules/obs-nvenc.dll')
        target = self.resources / 'native-capture/runtime'
        shutil.copytree(runtime, target)
        return runtime, target

    def test_regular(self):
        self.assertEqual(verifier.verify(self.dist, '0.1.0')['mode'], 'regular-x64')

    def test_wrong_app_arch(self):
        pe(self.dist / 'win-unpacked/Vibekord.exe', verifier.I386)
        with self.assertRaises(ValueError):
            verifier.verify(self.dist, '0.1.0')

    def test_missing_installer(self):
        self.msi.unlink()
        with self.assertRaises(ValueError):
            verifier.verify(self.dist, '0.1.0')

    def test_invalid_msi(self):
        self.msi.write_bytes(b'wrong format')
        with self.assertRaises(ValueError):
            verifier.verify(self.dist, '0.1.0')

    def test_invalid_pe_offset(self):
        self.exe.write_bytes(b'MZ' + b'\0' * 58 + b'\xff' * 4)
        with self.assertRaises(ValueError):
            verifier.verify(self.dist, '0.1.0')

    def test_regular_rejects_experimental_runtime(self):
        (self.resources / 'native-capture').mkdir()
        with self.assertRaises(ValueError):
            verifier.verify(self.dist, '0.1.0')

    def test_native_copy(self):
        staged, _ = self.native()
        self.assertEqual(verifier.verify(self.dist, '0.1.0', staged)['mode'], 'native-unpacked')

    def test_native_changed_file(self):
        staged, target = self.native()
        (target / 'share/obs/libobs/default.effect').write_bytes(b'different')
        with self.assertRaises(ValueError):
            verifier.verify(self.dist, '0.1.0', staged)

    def test_native_missing_game_hook(self):
        staged, _ = self.native()
        (staged / 'share/obs/obs-plugins/win-capture/graphics-hook64.dll').unlink()
        with self.assertRaises(ValueError):
            verifier.runtime_inventory(staged)

    def test_native_wrong_hook_arch(self):
        staged, _ = self.native()
        pe(staged / 'share/obs/obs-plugins/win-capture/graphics-hook32.dll')
        with self.assertRaises(ValueError):
            verifier.runtime_inventory(staged)

    def test_native_missing_encoder(self):
        staged, target = self.native()
        (target / 'modules/obs-nvenc.dll').unlink()
        with self.assertRaises(ValueError):
            verifier.verify(self.dist, '0.1.0', staged)

    def test_native_wrong_arch(self):
        staged, target = self.native()
        pe(target / 'modules/win-capture.dll', verifier.I386)
        with self.assertRaises(ValueError):
            verifier.verify(self.dist, '0.1.0', staged)

    def test_native_no_installers(self):
        staged, _ = self.native()
        pe(self.exe)
        with self.assertRaises(ValueError):
            verifier.verify(self.dist, '0.1.0', staged)


if __name__ == '__main__':
    unittest.main()
