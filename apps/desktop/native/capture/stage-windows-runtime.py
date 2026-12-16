#!/usr/bin/env python3
"""Stage a local, matching Windows OBS build for experimental capture tests."""
import argparse
import os
import re
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
MODULES = ("win-capture", "win-wasapi", "obs-nvenc", "obs-qsv11", "obs-ffmpeg", "obs-webrtc")
MARKER = "runtime-layout-v1"
# OBS asks obs_module_file() for these exact names. They live in win-capture's
# module data, even in the current core/<module>/data Windows release layout.
GAME_CAPTURE_FILES = tuple(
    name + str(bits) + extension
    for bits in (32, 64)
    for name, extension in (
        ("graphics-hook", ".dll"),
        ("inject-helper", ".exe"),
        ("get-graphics-offsets", ".exe"),
    )
)


def required(path):
    if not path.is_file():
        raise RuntimeError(f"Missing required file: {path}")
    return path


def copy(source, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(required(source), destination)


def dependent_dlls(binary):
    result = subprocess.run(
        ["dumpbin", "/dependents", str(binary)], check=True,
        text=True, capture_output=True, timeout=30
    )
    return re.findall(r"^\s*([\w.+-]+\.dll)\s*$", result.stdout, re.I | re.M)


def stage(helper, obs_root, redist=None):
    release = redist is not None
    if os.name != "nt":
        raise RuntimeError("Run this script on Windows with the matching OBS runtime")
    # The caller provides a trusted, unpacked matching OBS Studio build.
    bins = obs_root / "bin/64bit"
    modules = obs_root / "obs-plugins/64bit"
    data = obs_root / "data"
    for name in ("obs.dll", "libobs-d3d11.dll", "libobs-winrt.dll"):
        required(bins / name)
    core = obs_root / "core"
    release_layout = core.is_dir()

    def module_path(name):
        return (core / name if release_layout else modules) / f"{name}.dll"

    for name in ("win-capture", "win-wasapi", "obs-webrtc"):
        required(module_path(name))
    required(data / "libobs/default.effect")
    target = ROOT / "runtime"
    if target.exists() and (target.is_symlink() or not (target / MARKER).is_file()):
        raise RuntimeError("Refusing to overwrite an unrecognized runtime directory")
    with tempfile.TemporaryDirectory(prefix=".runtime-stage-", dir=ROOT) as temp:
        work = Path(temp) / "runtime"
        copy(helper, work / "bin/vibekord-capture.exe")
        # DLLs shipped by OBS go next to the helper. System DLLs stay on Windows.
        if release:
            required_dlls = ["obs.dll", "libobs-d3d11.dll", "libobs-winrt.dll"]
            binaries = [helper, *(module_path(name) for name in MODULES if module_path(name).is_file())]
            for binary in binaries:
                required_dlls.extend(dependent_dlls(binary))
            available = {path.name.lower(): path for path in bins.glob("*.dll")}
            available.update({path.name.lower(): path for path in redist.glob("*.dll")})
            for name in ("vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll"):
                required(redist / name)
            copied = set()
            while required_dlls:
                name = required_dlls.pop().lower()
                if name in copied or name not in available:
                    continue
                binary = available[name]
                copy(binary, work / "bin" / binary.name)
                required_dlls.extend(dependent_dlls(binary))
                copied.add(name)
        else:
            for source in bins.glob("*.dll"):
                copy(source, work / "bin" / source.name)
        for name in ("obs-nvenc-test.exe", "obs-qsv-test.exe"):
            if (bins / name).is_file():
                copy(bins / name, work / "bin" / name)
        shutil.copytree(data / "libobs", work / "share/obs/libobs")
        for name in MODULES:
            binary = module_path(name)
            if binary.is_file():
                copy(binary, work / "modules" / binary.name)
                module_data = core / name / "data" if release_layout else data / "obs-plugins" / name
                if module_data.is_dir():
                    shutil.copytree(
                        module_data, work / "share/obs/obs-plugins" / name,
                        ignore=shutil.ignore_patterns("*.pdb", "*.exe", "*.dll") if release else None
                    )
                if name == "win-capture":
                    # The normal release filter excludes executable module data.
                    # Restore only the pinned matching OBS Game Capture components.
                    for filename in GAME_CAPTURE_FILES:
                        copy(module_data / filename,
                             work / "share/obs/obs-plugins/win-capture" / filename)
        (work / MARKER).write_text("1\n")
        # Probe on the actual Windows machine before replacing the old bundle.
        # The helper rejects mismatched libobs SDK/API versions.
        executable = work / "bin/vibekord-capture.exe"
        subprocess.run([str(executable), "--runtime-check" if release else "--probe"], cwd=work, check=True, timeout=60)
        if target.exists():
            shutil.rmtree(target)
        work.rename(target)
    print(f"Staged experimental runtime: {target}")
    print("Not a distributable release. Verify runtime dependencies and licensing first.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--obs-root", type=Path, required=True)
    parser.add_argument("--helper", type=Path, required=True)
    parser.add_argument("--redist", type=Path, help="Stage the release runtime with app-local MSVC x64 CRT DLLs")
    args = parser.parse_args()
    try:
        stage(args.helper.resolve(), args.obs_root.resolve(), args.redist.resolve() if args.redist else None)
    except (RuntimeError, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, f"stage-windows-runtime: {error}\n")


if __name__ == "__main__":
    main()
