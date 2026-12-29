import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from heal_mcp.actions import apply_report, review, scan_reports


def report(tier="action_ready"):
    return {
        "originalSelector": "#old",
        "scopeSelector": "section",
        "verification": {"tier": tier},
        "repair": {"status": "proposed", "candidateId": "save",
                   "evidence": [{"candidateId": "save", "matches": ["testId"]}]},
        "evidence": {"candidates": [{"id": "save", "role": "button", "name": "Save", "scope": "Profile", "testId": "save"}]},
    }


class ActionsTests(unittest.TestCase):
    def test_preview_then_explicit_apply_changes_only_one_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            file = root / "example.spec.ts"
            file.write_text('await page.locator("#old").click();\n')
            other = root / "untouched.ts"
            other.write_text("export const value = 1;\n")
            preview = apply_report(report(), root)
            self.assertTrue(preview["dryRun"])
            self.assertIn('getByTestId("save")', preview["diff"])
            self.assertIn('locator("#old")', file.read_text())
            apply_report(report(), root, dry_run=False)
            self.assertEqual(file.read_text(), 'await page.getByTestId("save").click();\n')
            self.assertEqual(other.read_text(), "export const value = 1;\n")

    def test_unverified_and_multi_file_conflicts_refuse_without_writes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            first, second = root / "first.ts", root / "second.ts"
            for path in (first, second):
                path.write_text('page.locator("#old")\n')
            for evidence in (report(), report("proposed")):
                with self.assertRaises(ValueError):
                    apply_report(evidence, root, dry_run=False)
            self.assertEqual(first.read_text(), second.read_text())

    def test_comments_and_string_examples_are_never_rewritten(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            file = root / "example.ts"
            for text in [
                '// page.locator("#old")\n',
                'const demo = `page.locator("#old")`;\n',
                '/* page.locator("#old") */\n',
                'const demo = /page.locator("#old")/;\n',
            ]:
                file.write_text(text)
                with self.assertRaises(ValueError):
                    apply_report(report(), root, dry_run=False)
                self.assertEqual(file.read_text(), text)

    def test_inbox_approval_is_idempotent_and_rejection_is_recorded(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            proposal_id = hashlib.sha256(b"proposal").hexdigest()
            file = root / (proposal_id + ".json")
            file.write_text(json.dumps({"id": proposal_id, "status": "pending", "report": report()}))
            memory = root / "reviews.jsonl"
            item = review(root, proposal_id, "rejected", memory)
            self.assertEqual(item["status"], "rejected")
            self.assertEqual(review(root, proposal_id, "rejected")["status"], "rejected")
            with self.assertRaises(ValueError):
                review(root, proposal_id, "approved")
            self.assertEqual(json.loads(memory.read_text())["verdict"], "rejected")

    def test_scan_requires_live_capture_and_classifies_without_actions(self):
        result = scan_reports({"source": "live_capture", "checks": [
            {"locatorId": "healthy", "report": None},
            {"locatorId": "repairable", "report": report()},
            {"locatorId": "broken", "report": {"repair": {"status": "refused"}}},
        ]})
        self.assertEqual(result["summary"]["healthy"], 1)
        self.assertEqual(result["summary"]["broken-but-repairable"], 1)
        self.assertEqual(result["summary"]["broken-unrepairable"], 1)
        with self.assertRaises(ValueError):
            scan_reports({"source": "synthetic", "checks": []})

    def test_review_memory_is_enforced_in_cli(self):
        import os
        import subprocess
        import sys
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            inbox = root / "heal-proposals"
            inbox.mkdir()
            candidate = report()["evidence"]["candidates"][0]
            evidence = {"failure": "locator_missing", "candidates": [candidate]}
            def cli(*args):
                return json.loads(subprocess.check_output([sys.executable, "-m", "heal_mcp.server", *args],
                                  cwd=root, env={**os.environ, "HEAL_MCP_CONFIG": str(root / "config")}))
            for char, verb in (("a", "approve"), ("b", "reject")):
                (inbox / (char * 64 + ".json")).write_text(json.dumps({"status":"pending", "report": report()}))
                cli(verb, char * 64)
                (root / "e.json").write_text(json.dumps(evidence))
                result = cli("propose", "--evidence", "e.json")
                if verb == "approve":
                    self.assertEqual(result["status"], "proposed")
                    evidence["knownTarget"] = {"testId": "save"}
                else:
                    self.assertTrue(result["negativeMemory"])
                    self.assertEqual(result["status"], "refused")

    def test_rejected_report_cannot_be_replayed_as_an_edit(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            file = root / "test.ts"
            file.write_text('page.locator("#old")')
            proposal = "c" * 64
            (root / (proposal + ".json")).write_text(json.dumps({"status":"pending","report":report()}))
            memory = root / "memory"
            review(root, proposal, "rejected", memory)
            with self.assertRaisesRegex(ValueError,"Rejected"):
                apply_report(report(), root, dry_run=False, review_memory=memory)
            self.assertIn("#old", file.read_text())

    def test_runtime_conditions_are_not_dropped_in_source_edits(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            file = root / "test.ts"
            file.write_text('page.locator("#old")')
            data = report()
            data["repair"]["evidence"][0]["matches"] = ["role", "scope", "name"]
            data["visibleOnly"] = True
            self.assertIn(".filter({ visible: true })", apply_report(data, root)["diff"])
            data["requiresRemount"] = True
            with self.assertRaisesRegex(ValueError, "live scroll"):
                apply_report(data, root, dry_run=False)
            self.assertEqual(file.read_text(), 'page.locator("#old")')

    def test_static_edit_cannot_drop_required_live_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            evidence = report()
            evidence["evidence"]["stableIdHistory"] = ["a"*64, "a"*64]
            with self.assertRaisesRegex(ValueError, "live verification"):
                apply_report(evidence, Path(directory), dry_run=False)

class PositionTests(unittest.TestCase):
    def test_static_edit_cannot_discard_click_position(self):
        evidence = report()
        evidence["verification"]["position"] = {"x": 7, "y": 6}
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, "alternate click position"):
                apply_report(evidence, Path(directory), dry_run=False)
