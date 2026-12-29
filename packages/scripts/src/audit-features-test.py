#!/usr/bin/env python3
"""Isolated structural inventory tests; no media runtime or production data."""

import copy
import json
from pathlib import Path
import runpy
import unittest

MODULE = runpy.run_path(str(Path(__file__).with_name("audit-features.py")))
audit = MODULE["audit"]
compare_routes = MODULE["compare_routes"]
router_entries = MODULE["router_entries"]
validate_selector = MODULE["validate_selector"]


def router(mapping):
    fields = ",\n".join(f"  {key}: {value}" for key, value in mapping.items())
    return "export const example = t.router({\n" + fields + "\n});\n"


def example():
    manifest = {
        "schema": 1,
        "references": {"vibekord": "a" * 40, "sharkord": "b" * 40},
        "areas": {"app": ["apps/a/"], "docs": ["docs/"]},
        "upstream_routes": {"voice": ["join", "leave"]},
        "expected_additions": ["voice.native"],
        "features": [{"id": "voice", "title": "Voice", "implementation": ["apps/a/src/"], "tests": ["apps/a/test.ts"], "pending": ["docs/acceptance.md"]}],
    }
    baseline = {
        "schema": 1,
        "revision": "c" * 40,
        "dirty": False,
        "entries": [{"path": p} for p in ("apps/a/src/index.ts", "apps/a/test.ts", "docs/acceptance.md")],
        "packages": [],
    }
    routes = compare_routes(manifest, router({"voice": "voiceRouter"}), lambda _: router({"join": "joinRoute", "leave": "leaveRoute", "native": "nativeRoute"}))
    return manifest, baseline, routes


class FeatureAuditTest(unittest.TestCase):
    def test_complete_structure_is_not_runtime_verification(self):
        m, b, r = example()
        report = audit(m, b, r)
        self.assertTrue(report["structural_complete"])
        self.assertFalse(report["runtime_verified"])
        self.assertEqual(report["features"][0]["runtime_status"], "not-verified")
        self.assertEqual(report["area_counts"], {"app": 2, "docs": 1})

    def test_missing_implementation_test_and_pending_are_separate(self):
        m, b, r = example()
        b["entries"] = [{"path": "apps/a/src-other/index.ts"}]
        report = audit(m, b, r)
        self.assertFalse(report["structural_complete"])
        f = report["features"][0]
        self.assertEqual(f["implementation_missing"], ["apps/a/src/"])
        self.assertEqual(f["tests_missing"], ["apps/a/test.ts"])
        self.assertEqual(f["pending_missing"], ["docs/acceptance.md"])

    def test_file_ownership_gaps_and_overlap(self):
        m, b, r = example()
        b["entries"].append({"path": "unmapped.txt"})
        m["areas"]["extra"] = ["apps/a/src/"]
        report = audit(m, b, r)
        self.assertEqual(report["unassigned_paths"], ["unmapped.txt"])
        self.assertEqual(report["ambiguous_paths"][0]["path"], "apps/a/src/index.ts")
        self.assertFalse(report["structural_complete"])

    def test_dirty_baseline_cannot_be_complete(self):
        m, b, r = example()
        b["dirty"] = True
        self.assertFalse(audit(m, b, r)["structural_complete"])

    def test_route_removal_and_unexpected_addition(self):
        m, b, _ = example()
        r = compare_routes(m, router({"voice": "voiceRouter"}), lambda _: router({"join": "joinRoute", "other": "otherRoute"}))
        self.assertEqual(r["missing_upstream"], ["voice.leave"])
        self.assertEqual(r["missing_expected_extensions"], ["voice.native"])
        self.assertEqual(r["unexpected_additions"], ["voice.other"])
        self.assertFalse(audit(m, b, r)["structural_complete"])

    def test_missing_and_new_router_domains(self):
        m, b, _ = example()
        r = compare_routes(m, router({"misc": "miscRouter"}), lambda _: router({"ping": "pingRoute"}))
        self.assertEqual(r["missing_domains"], ["voice"])
        self.assertEqual(r["new_domains"], ["misc"])
        self.assertFalse(audit(m, b, r)["structural_complete"])

    def test_router_parser_refuses_unreviewed_syntax(self):
        for source in (
            "t.router({ ...more });", "t.router({ a: fn(), b: other });",
            "t.router({ a: foo, a: bar });", "t.router({ a: t.router({ b: foo }) });",
            "t.router({ [key]: foo });", "t.router({ a: foo }); t.router({ b: bar });",
        ):
            with self.subTest(source=source), self.assertRaises(ValueError):
                router_entries(source)
        self.assertEqual(router_entries("t.router({\n  a: first,\n  b: second,\n});"), {"a": "first", "b": "second"})

    def test_path_selectors_cannot_escape_or_alias(self):
        for value in ("", "/etc/passwd", "../outside", "a/../b", "a//b", "a/./b", "a\\b"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_selector(value)
        validate_selector("apps/a/src/")

    def test_invalid_baseline_and_duplicate_feature_rejected(self):
        m, b, r = example()
        duplicate = copy.deepcopy(b)
        duplicate["entries"].append(duplicate["entries"][0])
        with self.assertRaises(ValueError):
            audit(m, duplicate, r)
        m["features"].append(m["features"][0])
        with self.assertRaises(ValueError):
            audit(m, b, r)

    def test_committed_manifest_reference_snapshot(self):
        root = Path(__file__).resolve().parents[3]
        m = json.loads((root / "packages/scripts/src/feature-inventory.json").read_text())
        self.assertEqual(len(m["upstream_routes"]), 13)
        self.assertEqual(sum(map(len, m["upstream_routes"].values())), 151)
        self.assertEqual(set(m["expected_additions"]), {"voice.createNativeShare", "voice.stopNativeShare"})
        self.assertEqual(len(m["features"]), 27)
        paths = set()
        for feature in m["features"]:
            self.assertTrue(feature["contract"] and feature["acceptance"] and feature["dependencies"])
            for field in ("implementation", "tests", "pending"):
                for selector in feature[field]:
                    validate_selector(selector)
                    paths.add(selector + "example" if selector.endswith("/") else selector)
        b = {"schema": 1, "revision": "a" * 40, "dirty": False, "entries": [{"path": p} for p in sorted(paths)], "packages": []}
        domains = {name: {key: key + "Route" for key in keys} for name, keys in m["upstream_routes"].items()}
        for name in m["expected_additions"]:
            domain, key = name.split(".")
            domains[domain][key] = key + "Route"
        r = compare_routes(m, router({name: name + "Router" for name in domains}), lambda name: router(domains[name]))
        report = audit(m, b, r)
        self.assertTrue(report["structural_complete"], report["unassigned_paths"])
        self.assertEqual(r["actual_count"], 153)


if __name__ == "__main__":
    unittest.main()
