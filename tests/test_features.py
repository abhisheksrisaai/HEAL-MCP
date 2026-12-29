import asyncio
import json
import os
import subprocess
import sysconfig
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from mcp import Client, StdioServerParameters

from heal_mcp.server import (
    RepairEvidence, ToolError, feedback, fingerprint, init_project, load_config, run_worker, worker,
)

TARGET = {"role": "button", "name": "Add to cart", "scope": "Backpack"}
EVIDENCE = {
    "evidenceVersion": "1.9",
    "failure": "locator_missing",
    "knownTarget": TARGET,
    "candidates": [{"id": "bike", **TARGET, "scope": "Bike light"}, {"id": "bag", **TARGET}],
}
COMMAND = str(Path(sysconfig.get_path("scripts")) / ("heal-mcp.exe" if os.name == "nt" else "heal-mcp"))


class ConfigAndCliTests(unittest.TestCase):
    def test_config_reports_invalid_field_without_value(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / ".healmcp.json"
            path.write_text('{"threshold": -123}')
            with patch.dict(os.environ, {"HEAL_MCP_CONFIG": str(path)}):
                with self.assertRaises(ToolError) as error:
                    load_config()
            self.assertIn("threshold", str(error.exception))
            self.assertNotIn("-123", str(error.exception))

    def test_schema_versions_and_init(self):
        self.assertEqual(RepairEvidence.model_validate(EVIDENCE).evidence_version, "1.9")
        with self.assertRaises(ValueError):
            RepairEvidence.model_validate({**EVIDENCE, "evidenceVersion": "2.0"})
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory)
            created = init_project(target)
            self.assertIn(".healmcp.json", created)
            fixture = target / "healmcp-setup/fixture"
            for file in ("playwright.ts", "browser-capture.ts", "audit.ts", "heal_mcp/repair.ts", "heal_mcp/capture.ts"):
                self.assertTrue((fixture / file).read_text())
            entry = fixture / "playwright.ts"
            entry.write_text("// local changes")
            self.assertEqual(init_project(target), [])
            self.assertEqual(entry.read_text(), "// local changes")

    def test_feedback_round_trip_and_no_candidate_secrets(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "audit.jsonl"
            path.write_text(json.dumps({
                "event": "proposal", "requestId": "one", "status": "proposed",
                "tier": "proposed", "confidence": 1, "target": TARGET,
            }) + "\n" + json.dumps({
                "event": "proposal", "requestId": "two", "status": "refused",
                "tier": "proposed", "confidence": 0, "target": TARGET,
            }) + "\n")
            self.assertEqual(feedback(path, "one", "accepted")["precision"], 1)
            result = feedback(path, "two", "missed")
            self.assertEqual(result["recall"], 0.5)
            self.assertEqual(result["accepted"], 1)


class WorkerTests(unittest.IsolatedAsyncioTestCase):
    async def test_temporal_evidence_never_proposes_a_timing_repair(self):
        evidence = RepairEvidence.model_validate({
            **EVIDENCE,
            "temporal": [
                {"elapsedMs": 0, "count": 1, "visible": False, "enabled": False},
                {"elapsedMs": 100, "count": 0, "visible": False, "enabled": False},
            ],
        })
        result = await run_worker("propose_locator_repair", evidence)
        self.assertEqual(result["status"], "refused")
        diagnosis = await run_worker("diagnose_failure", evidence)
        self.assertEqual(diagnosis["classification"], "flaky_suspect")
        self.assertTrue(diagnosis["retryRecommended"])

    async def asyncTearDown(self):
        await worker.close()

    async def test_persistent_worker_restarts_after_crash(self):
        payload = {"failure": "locator_missing", "knownTarget": TARGET}
        first = await worker.call("diagnose_failure", payload, 5)
        self.assertTrue(first["eligible"])
        pid = worker.process.pid
        await worker.call("diagnose_failure", payload, 5)
        self.assertEqual(worker.process.pid, pid)
        worker.process.kill()
        await worker.process.wait()
        second = await worker.call("diagnose_failure", payload, 5)
        self.assertTrue(second["eligible"])
        self.assertNotEqual(worker.process.pid, pid)

    async def test_cli_mcp_parity_and_audit(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "evidence.json"
            log = Path(directory) / "audit.jsonl"
            path.write_text(json.dumps(EVIDENCE))
            env = {**os.environ, "HEAL_MCP_AUDIT_LOG": str(log)}
            cli = subprocess.check_output([COMMAND, "propose", "--evidence", str(path)], env=env)
            async with Client(StdioServerParameters(command=COMMAND, env=env)) as client:
                reply = await client.call_tool("propose_locator_repair", {"evidence": EVIDENCE})
                self.assertFalse(reply.is_error, reply.content)
                self.assertEqual(json.loads(cli), reply.structured_content)
                bad = await client.call_tool("propose_locator_repair", {
                    "evidence": {**EVIDENCE, "evidenceVersion": "2.0"},
                })
                self.assertTrue(bad.is_error)
                self.assertFalse((await client.call_tool("propose_locator_repair", {"evidence": EVIDENCE})).is_error)
            records = [json.loads(line) for line in log.read_text().splitlines()]
            self.assertEqual(len(records), 3)
            self.assertEqual(records[0]["status"], "proposed")
            self.assertNotIn("candidates", records[0])
            self.assertNotIn("bike", log.read_text())

    async def test_worker_output_matches_direct_mcp_operation(self):
        result = await run_worker("propose_locator_repair", RepairEvidence.model_validate(EVIDENCE))
        self.assertEqual(result["candidateId"], "bag")
        self.assertEqual(result["tier"], "proposed")

    async def test_accepted_memory_is_explicit_and_expires(self):
        with tempfile.TemporaryDirectory() as directory:
            log = Path(directory) / "audit.jsonl"
            kb = Path(directory) / "memory.jsonl"
            candidate = {"id": "bag", **TARGET}
            log.write_text(json.dumps({
                "event": "proposal", "requestId": "approved", "status": "proposed",
                "tier": "proposed", "confidence": 1, "fingerprint": fingerprint(candidate),
                "approvedLocator": TARGET, "target": TARGET,
            }) + "\n")
            feedback(log, "approved", "accepted", kb, ttl_days=1)
            no_baseline = RepairEvidence.model_validate({
                "failure": "locator_missing", "candidates": [candidate],
            })
            with patch.dict(os.environ, {"HEAL_MCP_KNOWLEDGE_BASE": str(kb)}):
                result = await run_worker("propose_locator_repair", no_baseline)
                self.assertEqual(result["candidateId"], "bag")
                entry = json.loads(kb.read_text().splitlines()[0])
                entry["expiresAt"] = 0
                kb.write_text(json.dumps(entry) + "\n")
                expired = await run_worker("propose_locator_repair", no_baseline)
                self.assertEqual(expired["reason"], "insufficient_evidence")


class TraceTests(unittest.TestCase):
    def test_replay_rescores_only_attached_evidence(self):
        import hashlib
        from zipfile import ZipFile
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "trace.zip"
            raw = json.dumps({"evidence": EVIDENCE, "verification": {"tier": "effect_verified"},
                              "repair": {"candidateId": "bike"}}).encode()
            key = hashlib.sha1(raw, usedforsecurity=False).hexdigest()
            attachment = {"name": "heal-mcp-locator-evidence", "sha1": key}
            with ZipFile(path, "w") as archive:
                archive.writestr("test.trace", json.dumps({"type": "after", "attachments": [attachment]}))
                archive.writestr("resources/" + key, raw)
            result, = json.loads(subprocess.check_output([COMMAND, "trace", str(path)]))
            self.assertEqual((result["candidateId"], result["tier"]), ("bag", "proposed"))
            with ZipFile(path, "w") as archive:
                archive.writestr("test.trace", '{"type":"after"}')
            invalid = subprocess.run([COMMAND, "trace", str(path)], capture_output=True)
            self.assertNotEqual(invalid.returncode, 0)
            self.assertIn(b"HEAL evidence", invalid.stderr)
