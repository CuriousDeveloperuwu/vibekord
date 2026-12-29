#!/usr/bin/env python3
"""0077: read-only structural comparison, not a feature or release test."""

import argparse
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

MANIFEST = "packages/scripts/src/feature-inventory.json"
ROUTERS = "apps/server/src/routers"
NAME = r"[A-Za-z_$][A-Za-z0-9_$]*"


def matches(selector, path):
    return path.startswith(selector) if selector.endswith("/") else path == selector


def validate_selector(selector):
    if not isinstance(selector, str) or not selector or "\\" in selector:
        raise ValueError(f"Invalid path selector: {selector!r}")
    parts = PurePosixPath(selector.rstrip("/")).parts
    if not parts or selector.startswith("/") or ".." in parts or "." in parts:
        raise ValueError(f"Invalid path selector: {selector!r}")
    if str(PurePosixPath(selector.rstrip("/"))) != selector.rstrip("/"):
        raise ValueError(f"Noncanonical path selector: {selector!r}")


def router_entries(source):
    """Only the repository's simple t.router({ key: route, ... }) pattern.

    A new syntax (spread, nested router, computed key, comment inside the
    literal) needs a parser update/manual review, never a partial green result.
    This is deliberately not a TypeScript parser or a schema compatibility test.
    """
    bodies = re.findall(r"\bt\.router\(\{([^{}]*)\}\);", source, re.S)
    if len(bodies) != 1:
        raise ValueError("Router literal is not in the reviewed static form")
    entries = {}
    fields = bodies[0].strip().rstrip(",").split(",")
    for field in fields:
        match = re.fullmatch(rf"\s*({NAME})\s*:\s*({NAME})\s*", field)
        if not match or match[1] in entries:
            raise ValueError("Unsupported or duplicate router property; review manually")
        entries[match[1]] = match[2]
    return entries


def compare_routes(manifest, root_source, read_domain):
    root = router_entries(root_source)
    expected = manifest["upstream_routes"]
    # Unknown root aliases/nested routers require explicit inventory updates.
    actual = set()
    for domain, identifier in root.items():
        if identifier != domain + "Router":
            raise ValueError(f"Root router {domain} uses an unexpected identifier")
        for name in router_entries(read_domain(domain)):
            actual.add(f"{domain}.{name}")
    upstream = {f"{domain}.{name}" for domain, names in expected.items() for name in names}
    additions = set(manifest["expected_additions"])
    return {
        "upstream_count": len(upstream),
        "actual_count": len(actual),
        "missing_upstream": sorted(upstream - actual),
        "missing_expected_extensions": sorted(additions - actual),
        "unexpected_additions": sorted(actual - upstream - additions),
        "observed_extensions": sorted((actual - upstream) & additions),
        "new_domains": sorted(set(root) - set(expected)),
        "missing_domains": sorted(set(expected) - set(root)),
        "scope": "Names only; not schemas, permissions, route binding identity, event payloads or behavior.",
    }


def audit(manifest, baseline, route_report):
    if manifest.get("schema") != 1 or baseline.get("schema") != 1:
        raise ValueError("Unsupported inventory schema")
    if not re.fullmatch(r"[0-9a-f]{40,64}", baseline.get("revision", "")):
        raise ValueError("Baseline must identify a committed revision")
    entries = baseline["entries"]
    paths = {entry["path"] for entry in entries}
    if not paths or len(paths) != len(entries):
        raise ValueError("Missing or duplicate baseline entries")
    for path in paths:
        validate_selector(path)
    areas = manifest["areas"]
    if not areas:
        raise ValueError("No audit areas")
    for selectors in areas.values():
        if not selectors:
            raise ValueError("Empty area")
        for selector in selectors:
            validate_selector(selector)
    assignments = {name: 0 for name in areas}
    unassigned, ambiguous = [], []
    for path in sorted(paths):
        owners = [name for name, selectors in areas.items() if any(matches(s, path) for s in selectors)]
        if len(owners) == 1:
            assignments[owners[0]] += 1
        elif owners:
            ambiguous.append({"path": path, "areas": owners})
        else:
            unassigned.append(path)

    ids, results = set(), []
    referenced = set()
    for feature in manifest["features"]:
        ident = feature["id"]
        if ident in ids or not feature["implementation"] or not feature["tests"]:
            raise ValueError(f"Duplicate or incomplete feature: {ident}")
        ids.add(ident)
        result = {"id": ident, "title": feature["title"], "runtime_status": "not-verified"}
        for field in ("implementation", "tests", "pending"):
            hits, missing = {}, []
            for selector in feature[field]:
                validate_selector(selector)
                found = sorted(path for path in paths if matches(selector, path))
                if found:
                    hits[selector] = len(found)
                    referenced.update(found)
                else:
                    missing.append(selector)
            result[field + "_matches"] = hits
            result[field + "_missing"] = missing
        results.append(result)
    if not results:
        raise ValueError("No mapped features")
    route_drift = any(route_report[key] for key in (
        "missing_upstream", "missing_expected_extensions", "unexpected_additions", "new_domains", "missing_domains"
    ))
    complete = not (unassigned or ambiguous or route_drift or any(
        item[field + "_missing"] for item in results for field in ("implementation", "tests", "pending")
    ))
    return {
        "schema": 1,
        "revision": baseline["revision"],
        "reference_revisions": manifest["references"],
        "baseline_dirty": baseline["dirty"],
        "scope": "Static committed-tree inventory and route-name comparison; no code review or runtime verification implied.",
        "tracked_entries": len(paths),
        "area_counts": assignments,
        "unassigned_paths": unassigned,
        "ambiguous_paths": ambiguous,
        "feature_anchor_matched_paths": len(referenced),
        "feature_anchor_unmatched_paths": len(paths - referenced),
        "features": results,
        "routes": route_report,
        "package_dependencies": baseline["packages"],
        "structural_complete": complete and not baseline["dirty"],
        "runtime_verified": False,
    }


def git(root, *args):
    return subprocess.check_output(
        ["git", "--no-replace-objects", "-c", "core.fsmonitor=false", "-C", str(root), *args],
        timeout=30,
    ).decode("utf-8").rstrip("\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path, help="0076 inventory JSON from the same committed HEAD")
    args = parser.parse_args()
    try:
        root = Path(git(Path.cwd(), "rev-parse", "--show-toplevel"))
        head = git(root, "rev-parse", "--verify", "HEAD")
        baseline = json.loads(args.baseline.read_text(encoding="utf-8"))
        if baseline["revision"] != head:
            raise ValueError("Baseline revision differs from HEAD; regenerate 0076 inventory")
        # Read committed source, never worktree symlinks or production files.
        def read(path):
            return git(root, "show", f"{head}:{path}")

        manifest = json.loads(read(MANIFEST))
        # Verify the path inventory is really from this tree rather than trusting
        # a stale/edited JSON path list. No file contents or untracked names saved.
        tree = set(git(root, "ls-tree", "-r", "--name-only", "-z", head).split("\0")) - {""}
        if tree != {entry["path"] for entry in baseline["entries"]}:
            raise ValueError("Baseline path list differs from committed HEAD")
        routes = compare_routes(manifest, read(f"{ROUTERS}/index.ts"), lambda domain: read(f"{ROUTERS}/{domain}/index.ts"))
        baseline["dirty"] = baseline["dirty"] or bool(git(root, "status", "--porcelain=v1", "--untracked-files=normal"))
        result = audit(manifest, baseline, routes)
        if head != git(root, "rev-parse", "--verify", "HEAD"):
            raise ValueError("HEAD changed; repeat on stable checkout")
        print(json.dumps(result, indent=2, ensure_ascii=True))
        return 0 if result["structural_complete"] else 1
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        print(f"Feature audit: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
