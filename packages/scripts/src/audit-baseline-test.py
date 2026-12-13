#!/usr/bin/env python3
"""Tests use only synthetic Git repositories and fake gate processes."""

import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("audit_baseline", Path(__file__).with_name("audit-baseline.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class BaselineTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve() / "checkout"
        self.root.mkdir()
        self.command("init", "-q")
        self.command("config", "user.name", "Audit Test")
        self.command("config", "user.email", "audit@example.invalid")
        self.write("package.json", json.dumps({"name": "fixture", "workspaces": ["apps/*", "packages/*"], "scripts": {"test": "do not execute"}}))
        self.write(".gitignore", "ignored-data/\n")
        self.write("apps/server/package.json", '{"name":"server","dependencies":{"example":"1"}}')
        self.write("apps/client/package.json", '{"name":"client"}')
        self.write("apps/desktop/package.json", '{"name":"desktop"}')
        self.write("packages/e2e/package.json", '{"name":"e2e"}')
        self.write("apps/client/src/a.test.ts", "// fixture\n")
        self.write("packages/e2e/tests/example.pw.ts", "// fixture\n")
        self.write("apps/server/src/odd name.txt", "safe\n")
        self.write("apps/server/src/fixtures/ignored/package.json", '{"name":"fixture-only"}')
        self.command("add", ".")
        self.command("commit", "-qm", "fixture")

    def write(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def command(self, *args):
        return subprocess.check_output(["git", "-C", str(self.root), *args])

    def output(self):
        return self.root.parent / "evidence"

    def test_inventory_covers_committed_tree_and_manifest_names(self):
        report = audit.snapshot(self.root)
        self.assertFalse(report["dirty"])
        self.assertEqual(report["revision"], self.command("rev-parse", "HEAD").decode().strip())
        self.assertEqual(len(report["entries"]), 10)
        self.assertEqual(len(report["packages"]), 5)
        self.assertIn("apps/server/src/odd name.txt", [entry["path"] for entry in report["entries"]])
        self.assertEqual(report["workspaces"]["apps/client"]["test_files"]["javascript-typescript"], 1)
        self.assertEqual(report["workspaces"]["packages/e2e"]["test_files"]["playwright"], 1)
        self.assertTrue(all(gate["status"] == "not-run" for gate in report["gates"]))

    def test_dirty_worktree_does_not_replace_committed_evidence(self):
        self.write("apps/server/package.json", '{"name":"uncommitted-secret"}')
        self.write("untracked-secret.txt", "secret")
        report = audit.snapshot(self.root)
        self.assertTrue(report["dirty"])
        self.assertNotIn("uncommitted-secret", json.dumps(report))
        self.assertNotIn("untracked-secret", json.dumps(report))
        with self.assertRaises(RuntimeError):
            audit.validate_run(self.root, self.output(), report)

    def test_ignored_data_not_in_inventory(self):
        self.write("ignored-data/private.txt", "private")
        report = audit.snapshot(self.root)
        self.assertFalse(report["dirty"])
        self.assertNotIn("private.txt", json.dumps(report))

    def test_existing_data_or_output_is_refused(self):
        report = audit.snapshot(self.root)
        with self.assertRaises(RuntimeError):
            audit.validate_run(self.root, self.root / "logs", report)
        self.output().mkdir()
        with self.assertRaises(RuntimeError):
            audit.validate_run(self.root, self.output(), report)
        self.output().rmdir()
        # Simulate an ignored data directory, even when git status is clean.
        self.write(".gitignore", "ignored-data/\napps/server/data-test/\n")
        self.command("add", ".gitignore")
        self.command("commit", "-qm", "ignore test data")
        self.write("apps/server/data-test/important", "preserve")
        with self.assertRaises(RuntimeError):
            audit.validate_run(self.root, self.output(), audit.snapshot(self.root))

    def test_missing_bun_records_blocked_and_no_fake_pass(self):
        report = audit.snapshot(self.root)
        with patch.object(audit.shutil, "which", return_value=None):
            self.assertFalse(audit.run_gates(self.root, self.output(), report))
        saved = json.loads((self.output() / "baseline.json").read_text())
        self.assertEqual(saved["gates"][0]["status"], "blocked")
        self.assertEqual(saved["gates"][-1]["status"], "not-run")
        self.assertFalse(saved["baseline_passed"])

    def test_gate_failure_and_success_record_actual_exit_codes(self):
        report = audit.snapshot(self.root)
        # Fake command only; Git inventory and evidence file handling are real.
        def fake_run(argv, **kwargs):
            kwargs["stdout"].write(b"fixture log\n")
            return subprocess.CompletedProcess(argv, 3 if argv[-1] == "lint" else 0)

        original_check_output = audit.subprocess.check_output
        def fake_version(argv, **kwargs):
            if argv[0] == "/fixture/bun":
                return "1.4.4\n"
            # subprocess.check_output internally invokes run; avoid patching
            # that global implementation while executing the real git command.
            with patch.object(audit.subprocess, "run", original_run):
                return original_check_output(argv, **kwargs)

        original_run = audit.subprocess.run
        with patch.object(audit.shutil, "which", return_value="/fixture/bun"), \
             patch.object(audit.subprocess, "check_output", side_effect=fake_version), \
             patch.object(audit.subprocess, "run", side_effect=fake_run):
            self.assertFalse(audit.run_gates(self.root, self.output(), report, include_e2e=True))
        saved = json.loads((self.output() / "baseline.json").read_text())
        self.assertEqual(saved["gates"][1]["exit_code"], 3)
        self.assertEqual(saved["gates"][1]["status"], "fail")
        self.assertEqual(saved["gates"][-1]["status"], "pass")
        self.assertEqual((self.output() / "lint.log").read_bytes(), b"fixture log\n")

    def test_nul_delimited_names_preserve_tabs_and_newlines(self):
        entries = audit.parse_tree(b"100644 blob 0123 6\todd\tname\n.txt\0")
        self.assertEqual(entries[0]["path"], "odd\tname\n.txt")

    def test_gitlink_and_symlink_are_not_regular_test_files(self):
        entries = audit.parse_tree(b"160000 commit 0123       -\tsubmodule\x00120000 blob 4567       6\tlink.test.ts\x00")
        self.assertEqual(entries[1]["bytes"], None)
        self.assertEqual(entries[0]["mode"], "120000")


if __name__ == "__main__":
    unittest.main()
