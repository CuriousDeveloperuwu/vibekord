#!/usr/bin/env python3
"""0076: inventory a committed tree and optionally run local baseline gates."""

import argparse
from collections import Counter
from datetime import datetime, timezone
import json
import os
from pathlib import Path, PurePosixPath
import platform
import re
import shutil
import subprocess
import sys
import time


# Fixed commands only: no release, auto-fix, install, mock seed or arbitrary
# shell input. The existing E2E command seeds its OWN disposable test directory.
GATES = (
    ("format", ".", ("bun", "run", "format:check")),
    ("lint", ".", ("bun", "run", "lint")),
    ("types", ".", ("bun", "run", "check-types")),
    ("workspace-tests", ".", ("bun", "run", "test")),
    ("migrations", "apps/server", ("bun", "run", "db:check")),
    ("server-client-build", "apps/server", ("bun", "run", "build")),
    ("desktop-build", "apps/desktop", ("bun", "run", "build")),
    ("e2e", ".", ("bun", "run", "test:e2e")),
)
DATA_DIRS = ("apps/server/data", "apps/server/data-test", "packages/e2e/e2e-data", "data-test")


def git(root, *args):
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0"}
    return subprocess.check_output(
        ["git", "--no-replace-objects", "-c", "core.fsmonitor=false", "-C", str(root), *args],
        env=env, timeout=60,
    )


def revision(root):
    return git(root, "rev-parse", "--verify", "HEAD").decode().strip()


def is_dirty(root):
    # Never emit untracked filenames or local config/diff contents.
    return bool(git(root, "status", "--porcelain=v1", "-z", "--untracked-files=normal"))


def workspace(path):
    parts = PurePosixPath(path).parts
    if len(parts) >= 2 and parts[0] in ("apps", "packages"):
        return "/".join(parts[:2])
    return "repository"


def parse_tree(raw):
    entries = []
    for record in raw.split(b"\0"):
        if not record:
            continue
        header, filename = record.split(b"\t", 1)
        mode, kind, oid, size = header.decode("ascii").split()
        entries.append({
            "path": os.fsdecode(filename), "mode": mode, "type": kind,
            "oid": oid, "bytes": int(size) if size != "-" else None,
        })
    return sorted(entries, key=lambda entry: entry["path"])


def test_kind(path):
    # Path-based inventory, not test-case count, coverage or proof of execution.
    name = PurePosixPath(path).name
    if name.endswith(".pw.ts"):
        return "playwright"
    if name.endswith((".test.ts", ".test.tsx", ".test.js", ".test.mjs")):
        return "javascript-typescript"
    if name.endswith("-test.py") or re.fullmatch(r"test_.*\.py", name):
        return "python"
    if name.endswith("-test.cpp"):
        return "cpp"
    return None


def package_inventory(root, entries):
    packages = []
    for entry in entries:
        path = entry["path"]
        if path != "package.json" and not re.fullmatch(r"(?:apps|packages)/[^/]+/package\.json", path):
            continue
        # Read committed regular manifest blobs only, not worktree symlinks,
        # nested plugin fixture manifests, .env, local server config or data.
        if entry["mode"] not in ("100644", "100755") or entry["type"] != "blob":
            raise ValueError(f"Not a regular package manifest: {path}")
        manifest = json.loads(git(root, "cat-file", "blob", entry["oid"]))
        packages.append({
            "path": path,
            "name": manifest.get("name"),
            "version": manifest.get("version"),
            "scripts": sorted(manifest.get("scripts", {})),
            "dependency_names": {
                field: sorted(manifest.get(field, {}))
                for field in ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies")
            },
        })
    if not any(pkg["path"] == "package.json" for pkg in packages):
        raise ValueError("Root package.json not committed")
    return packages


def snapshot(root):
    head = revision(root)
    dirty_before = is_dirty(root)
    entries = parse_tree(git(root, "ls-tree", "-r", "-l", "-z", head))
    groups = {}
    for entry in entries:
        group = groups.setdefault(workspace(entry["path"]), {"entries": 0, "blob_bytes": 0, "test_files": Counter()})
        group["entries"] += 1
        group["blob_bytes"] += entry["bytes"] or 0
        kind = test_kind(entry["path"])
        if kind and entry["type"] == "blob" and entry["mode"] in ("100644", "100755"):
            group["test_files"][kind] += 1
    packages = package_inventory(root, entries)
    dirty_after = is_dirty(root)
    if head != revision(root):
        raise RuntimeError("HEAD changed during inventory; repeat on a stable checkout")
    return {
        "schema": 1,
        "revision": head,
        "dirty": dirty_before or dirty_after,
        "scope": "Committed HEAD tree only; ignored/untracked contents and generated runtime/build outputs not inventoried.",
        "environment": {"os": platform.system(), "release": platform.release(), "architecture": platform.machine(), "python": platform.python_version()},
        "entries": entries,
        "workspaces": groups,
        "packages": packages,
        "gates": [{"id": name, "cwd": cwd, "argv": list(argv), "status": "not-run"} for name, cwd, argv in GATES],
    }


def validate_run(root, output, report):
    if report["dirty"] or report["revision"] != revision(root) or is_dirty(root):
        raise RuntimeError("Run gates only from a clean, committed, disposable checkout")
    for relative in DATA_DIRS:
        data = root / relative
        if data.exists() or data.is_symlink():
            raise RuntimeError(f"Existing test or server data directory: {relative}; use a fresh disposable checkout")
    for relative in ("apps/server", "apps/client", "apps/desktop", "packages/e2e"):
        directory = root / relative
        if not directory.is_dir() or directory.resolve() != directory:
            raise RuntimeError(f"Missing or redirected workspace: {relative}")
    if output.is_relative_to(root):
        raise RuntimeError("Evidence directory must be outside the checkout")
    if output.exists() or output.is_symlink():
        raise RuntimeError("Evidence directory must be new")


def write_report(output, report):
    temp = output / "baseline.json.tmp"
    temp.write_text(json.dumps(report, indent=2, ensure_ascii=True) + "\n", encoding="utf-8")
    temp.replace(output / "baseline.json")


def run_gates(root, output, report, include_e2e=False):
    validate_run(root, output, report)
    output.mkdir(mode=0o700)
    report["started_utc"] = datetime.now(timezone.utc).isoformat()
    report["tool_versions"] = {}
    bun = shutil.which("bun")
    if bun:
        try:
            report["tool_versions"]["bun"] = subprocess.check_output([bun, "--version"], text=True, timeout=10).strip()
        except (OSError, subprocess.SubprocessError):
            bun = None
    write_report(output, report)
    for gate in report["gates"]:
        if gate["id"] == "e2e" and not include_e2e:
            gate.update(status="not-run", reason="E2E requires explicit --include-e2e and installed browsers")
        elif not bun:
            gate.update(status="blocked", reason="Bun executable/version unavailable")
        elif revision(root) != report["revision"] or is_dirty(root):
            gate.update(status="blocked", reason="Tracked checkout or HEAD changed during baseline; investigate before continuing")
        else:
            log = f'{gate["id"]}.log'
            started = time.monotonic()
            gate.update(status="running", log=log)
            write_report(output, report)
            try:
                with (output / log).open("xb") as stream:
                    result = subprocess.run([bun, *gate["argv"][1:]], cwd=root / gate["cwd"], stdin=subprocess.DEVNULL, stdout=stream, stderr=subprocess.STDOUT, check=False)
                gate.update(status="pass" if result.returncode == 0 else "fail", exit_code=result.returncode)
            except OSError as error:
                gate.update(status="blocked", reason=type(error).__name__)
            except KeyboardInterrupt:
                gate.update(status="aborted", duration_seconds=round(time.monotonic() - started, 3))
                write_report(output, report)
                raise
            gate["duration_seconds"] = round(time.monotonic() - started, 3)
        write_report(output, report)
    report["final_revision"] = revision(root)
    report["dirty_after_gates"] = is_dirty(root)
    report["finished_utc"] = datetime.now(timezone.utc).isoformat()
    report["baseline_passed"] = (
        not report["dirty_after_gates"] and report["final_revision"] == report["revision"]
        and all(gate["status"] == "pass" for gate in report["gates"])
    )
    write_report(output, report)
    return report["baseline_passed"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--run-gates-in-disposable-checkout", type=Path, metavar="NEW_EVIDENCE_DIRECTORY",
                        help="Explicitly run the fixed local test/build commands; requires clean disposable checkout and installed dependencies")
    parser.add_argument("--include-e2e", action="store_true", help="Also seed disposable E2E data and run the existing E2E suite")
    args = parser.parse_args()
    if args.include_e2e and not args.run_gates_in_disposable_checkout:
        parser.error("--include-e2e requires --run-gates-in-disposable-checkout")
    try:
        root = Path(os.fsdecode(git(args.root, "rev-parse", "--show-toplevel").rstrip(b"\n"))).resolve()
        report = snapshot(root)
        if args.run_gates_in_disposable_checkout:
            destination = args.run_gates_in_disposable_checkout
            if destination.is_symlink():
                raise RuntimeError("Evidence directory must not be a symlink")
            if not run_gates(root, destination.resolve(), report, args.include_e2e):
                return 1
        else:
            print(json.dumps(report, indent=2, ensure_ascii=True))
        return 0
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        print(f"audit-baseline: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
