#!/usr/bin/env python3
"""Stage a local, matching Windows OBS build for experimental capture tests."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
MODULES = ("win-capture", "obs-nvenc", "obs-qsv11", "obs-ffmpeg", "obs-webrtc")
MARKER = "runtime-layout-v1"


def required(path):
    if not path.is_file():
        raise RuntimeError(f"Missing required file: {path}")
    return path


def copy(source, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(required(source), destination)


def stage(helper, obs_root):
    if os.name != "nt":
        raise RuntimeError("Run this script on Windows with the matching OBS runtime")
    # The caller provides a trusted, unpacked matching OBS Studio build.
    bins = obs_root / "bin/64bit"
    modules = obs_root / "obs-plugins/64bit"
    data = obs_root / "data"
    for name in ("obs.dll", "libobs-d3d11.dll"):
        required(bins / name)
    for name in ("win-capture", "obs-webrtc"):
        required(modules / f"{name}.dll")
    required(data / "libobs/default.effect")
    target = ROOT / "runtime"
    if target.exists() and (target.is_symlink() or not (target / MARKER).is_file()):
        raise RuntimeError("Refusing to overwrite an unrecognized runtime directory")
    with tempfile.TemporaryDirectory(prefix=".runtime-stage-", dir=ROOT) as temp:
        work = Path(temp) / "runtime"
        copy(helper, work / "bin/vibekord-capture.exe")
        # OBS core and its DLL dependencies must be adjacent to the executable.
        # Do not copy other applications/executables or load arbitrary plugins.
        for source in bins.glob("*.dll"):
            copy(source, work / "bin" / source.name)
        for name in ("obs-nvenc-test.exe", "obs-qsv-test.exe"):
            if (bins / name).is_file():
                copy(bins / name, work / "bin" / name)
        shutil.copytree(data / "libobs", work / "share/obs/libobs")
        for name in MODULES:
            if (modules / f"{name}.dll").is_file():
                copy(modules / f"{name}.dll", work / "modules" / f"{name}.dll")
                if (data / "obs-plugins" / name).is_dir():
                    shutil.copytree(data / "obs-plugins" / name, work / "share/obs/obs-plugins" / name)
        (work / MARKER).write_text("1\n")
        # Probe on the actual Windows machine before replacing the old bundle.
        # The helper rejects mismatched libobs SDK/API versions.
        executable = work / "bin/vibekord-capture.exe"
        subprocess.run([str(executable), "--probe"], cwd=work, check=True, timeout=60)
        if target.exists():
            shutil.rmtree(target)
        work.rename(target)
    print(f"Staged experimental runtime: {target}")
    print("Not a distributable release. Verify runtime dependencies and licensing first.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--obs-root", type=Path, required=True)
    parser.add_argument("--helper", type=Path, required=True)
    args = parser.parse_args()
    try:
        stage(args.helper.resolve(), args.obs_root.resolve())
    except (RuntimeError, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, f"stage-windows-runtime: {error}\n")


if __name__ == "__main__":
    main()
