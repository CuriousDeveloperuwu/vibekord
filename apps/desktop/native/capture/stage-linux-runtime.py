#!/usr/bin/env python3
"""Stage a trusted, ABI-matched Linux OBS runtime for local AppImage testing."""

import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parent
MODULES = (
    "linux-pipewire", "linux-pulseaudio", "linux-capture", "obs-nvenc", "obs-qsv11",
    "obs-ffmpeg", "obs-webrtc",
)
REQUIRED = ("linux-pipewire", "obs-webrtc")
MARKER = "runtime-layout-v1"


def require_file(path):
    if not path.is_file():
        raise RuntimeError(f"Missing required runtime file: {path}")
    return path


def copy_file(source, destination):
    require_file(source)
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Dereference distro symlinks, retaining every SONAME filename. No absolute
    # links into the host installation can accidentally enter the AppImage.
    shutil.copy2(source, destination)


def linked_libraries(binary, runtime=None):
    env = dict(os.environ)
    env["LC_ALL"] = "C"
    env.pop("LD_PRELOAD", None)
    env.pop("LD_AUDIT", None)
    env.pop("LD_LIBRARY_PATH", None)
    if runtime:
        env["LD_LIBRARY_PATH"] = str(runtime / "lib")
    result = subprocess.run(["ldd", str(binary)], env=env, text=True,
                            capture_output=True, check=True, timeout=30)
    if "not found" in result.stdout:
        raise RuntimeError(f"Unresolved shared libraries for {binary.name}:\n{result.stdout}")
    return dict(re.findall(r"^\s*(\S+)\s+=>\s+(\S+)", result.stdout, re.M))


def choose_layout(lib, data):
    for module_dir, module_data in ((lib / "obs-modules/core", data / "obs-modules/core"),
                                    (lib / "obs-plugins", data / "obs-plugins")):
        if all((module_dir / f"{name}.so").is_file() for name in REQUIRED) and module_data.is_dir():
            return module_dir, module_data
    raise RuntimeError("Matching OBS module library/data directories not found")


def require_replaceable_runtime(target):
    if target.is_symlink() or (target.exists() and (
            not target.is_dir() or (target / MARKER).is_symlink() or
            not (target / MARKER).is_file() or
            (target / MARKER).read_text(encoding="ascii").strip() != "1")):
        raise RuntimeError(f"Refusing to overwrite an unrecognized runtime directory: {target}")


def replace_runtime(work, target):
    # Keep the old bundle outside the disposable work directory. If installing
    # the new tree fails, restore it; if restoration also fails, preserve it.
    # Staging and packaging must not run concurrently.
    require_replaceable_runtime(target)
    if not target.exists():
        work.rename(target)
        return
    backup_dir = Path(tempfile.mkdtemp(prefix=".runtime-stage-backup-", dir=target.parent))
    backup = backup_dir / "runtime"
    try:
        target.rename(backup)
    except BaseException:
        backup_dir.rmdir()
        raise
    try:
        work.rename(target)
    except BaseException:
        try:
            backup.rename(target)
        except OSError as error:
            raise RuntimeError(f"Runtime replacement failed; previous runtime retained at {backup}") from error
        backup_dir.rmdir()
        raise
    shutil.rmtree(backup_dir)


def stage(args):
    lib = args.lib_dir.resolve()
    data = args.data_dir.resolve()
    bin_dir = args.bin_dir.resolve()
    helper = require_file(args.helper.resolve())
    module_dir, module_data = choose_layout(lib, data)
    require_file(data / "libobs/default.effect")
    # Match the actual libobs loaded by the already-built helper to the
    # specified runtime directory. Do not assemble two unrelated OBS builds.
    helper_deps = linked_libraries(helper)
    obs_deps = [(name, Path(path)) for name, path in helper_deps.items()
                if re.fullmatch(r"libobs\.so(?:\..+)?", name)]
    if len(obs_deps) != 1 or not (lib / obs_deps[0][0]).exists() or not os.path.samefile(obs_deps[0][1], lib / obs_deps[0][0]):
        raise RuntimeError("Helper was not linked against this OBS library directory; rebuild it first")
    target = ROOT / "runtime"
    require_replaceable_runtime(target)
    with tempfile.TemporaryDirectory(prefix=".runtime-stage-", dir=ROOT) as temp:
        work = Path(temp) / "runtime"
        copy_file(helper, work / "bin/vibekord-capture")
        for pattern in ("libobs.so*", "libobs-opengl.so*", "libobs-frontend-api.so*"):
            for source in sorted(lib.glob(pattern)):
                if source.is_file():
                    copy_file(source, work / "lib" / source.name)
        require_file(work / "lib/libobs-opengl.so")
        for source in args.extra_lib:
            source = source.absolute()
            if not re.fullmatch(r"lib[^/]+\.so(?:\.[^/]+)?", source.name):
                raise RuntimeError("--extra-lib expects a shared-library filename")
            # Never replace the OBS core with an explicitly provided library.
            dest = work / "lib" / source.name
            if dest.exists():
                raise RuntimeError(f"Duplicate staged library: {source.name}")
            copy_file(source, dest)
        shutil.copytree(data / "libobs", work / "share/obs/libobs")
        for name in MODULES:
            source = module_dir / f"{name}.so"
            if not source.is_file():
                continue
            copy_file(source, work / "modules" / source.name)
            if (module_data / name).is_dir():
                shutil.copytree(module_data / name, work / "share/obs/obs-plugins" / name)
        for name in ("obs-nvenc-test", "obs-qsv-test"):
            if (bin_dir / name).is_file():
                copy_file(bin_dir / name, work / "bin" / name)
        if (work / "modules/obs-nvenc.so").is_file():
            require_file(work / "bin/obs-nvenc-test")
        if not any((work / "modules" / f"{name}.so").is_file() for name in ("obs-nvenc", "obs-qsv11", "obs-ffmpeg")):
            raise RuntimeError("No hardware encoder module available to stage")
        binaries = [work / "bin/vibekord-capture", *sorted((work / "modules").glob("*.so")),
                    *sorted((work / "lib").glob("*.so*"))]
        for name in ("obs-nvenc-test", "obs-qsv-test"):
            if (work / "bin" / name).is_file():
                binaries.append(work / "bin" / name)
        external = set()
        for binary in binaries:
            for name, resolved in linked_libraries(binary, work).items():
                if Path(resolved).is_relative_to(work):
                    continue
                if re.fullmatch(r"libobs[^/]*\.so(?:\..+)?", name):
                    raise RuntimeError(f"{binary.name} still uses host OBS library: {name}")
                external.add(name)
        (work / "host-dependencies.txt").write_text("\n".join(sorted(external)) + "\n")
        (work / MARKER).write_text("1\n")
        # A local test bundle, not a claim that all third-party dependencies and
        # GPL corresponding source/notice obligations have been satisfied.
        replace_runtime(work, target)
    print(f"Staged {target}")
    print("Non-OBS host libraries are listed in host-dependencies.txt.")
    print("Local test bundle only; verify dependency and licensing requirements before redistribution.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--helper", type=Path, default=ROOT / "build/vibekord-capture")
    parser.add_argument("--lib-dir", type=Path, default=Path("/usr/lib"))
    parser.add_argument("--data-dir", type=Path, default=Path("/usr/share/obs"))
    parser.add_argument("--bin-dir", type=Path, default=Path("/usr/bin"))
    parser.add_argument("--extra-lib", type=Path, action="append", default=[])
    args = parser.parse_args()
    try:
        stage(args)
    except (RuntimeError, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, f"stage-linux-runtime: {error}\n")


if __name__ == "__main__":
    main()
