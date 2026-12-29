import os
import sysconfig
import unittest
from pathlib import Path

from mcp import Client, StdioServerParameters


TARGET = {"role": "button", "name": "Add to cart", "scope": "Sauce Labs Backpack"}
DECOY = {**TARGET, "id": "bike-light", "scope": "Sauce Labs Bike Light"}
MISSING = {"failure": "locator_missing", "knownTarget": TARGET}


def server(env=None):
    entry_point = "heal-mcp.exe" if os.name == "nt" else "heal-mcp"
    command = Path(sysconfig.get_path("scripts")) / entry_point
    return StdioServerParameters(command=str(command), env=env)


class StdioTests(unittest.IsolatedAsyncioTestCase):
    async def test_lists_and_calls_both_tools(self):
        async with Client(server()) as client:
            listing = await client.list_tools()
            self.assertEqual({tool.name for tool in listing.tools}, {
                "diagnose_failure", "propose_locator_repair",
            })
            diagnosis = await client.call_tool("diagnose_failure", {"evidence": MISSING})
            self.assertFalse(diagnosis.is_error, diagnosis.content)
            self.assertTrue(diagnosis.structured_content["eligible"])

            repair = await client.call_tool("propose_locator_repair", {"evidence": {
                **MISSING, "candidates": [DECOY, {**TARGET, "id": "backpack"}],
            }})
            self.assertFalse(repair.is_error, repair.content)
            self.assertEqual(repair.structured_content["status"], "proposed")
            self.assertEqual(repair.structured_content["candidateId"], "backpack")
            self.assertEqual(repair.structured_content["evidence"][0]["conflicts"], ["scope"])

    async def test_refusals_and_validation_errors_leave_session_usable(self):
        async with Client(server()) as client:
            result = await client.call_tool("propose_locator_repair", {"evidence": {
                **MISSING, "candidates": [DECOY],
            }})
            self.assertFalse(result.is_error, result.content)
            self.assertEqual(result.structured_content["reason"], "no_matching_target")

            malformed = await client.call_tool("diagnose_failure", {"evidence": {"failure": "invalid"}})
            self.assertTrue(malformed.is_error)
            diagnosis = await client.call_tool("diagnose_failure", {"evidence": {"failure": "timing"}})
            self.assertFalse(diagnosis.is_error, diagnosis.content)
            self.assertEqual(diagnosis.structured_content["reason"], "unsupported_failure")

    async def test_worker_failures_surface_as_tool_errors(self):
        for env, message in [
            ({"HEAL_MCP_NODE": "heal-mcp-missing-node-for-test"}, "Could not launch Node.js"),
            ({"HEAL_MCP_WORKER_TIMEOUT_SECONDS": "0.000001"}, "repair worker timed out"),
        ]:
            with self.subTest(env=env):
                async with Client(server(env)) as client:
                    result = await client.call_tool("diagnose_failure", {"evidence": MISSING})
                    self.assertTrue(result.is_error)
                    self.assertIn(message, result.content[0].text)
                    self.assertEqual(len((await client.list_tools()).tools), 2)

class RecordedIdentityTests(unittest.IsolatedAsyncioTestCase):
    async def test_recorded_change_and_conflict(self):
        import hashlib
        key = hashlib.sha256(b"original").hexdigest()
        chosen = {**TARGET, "scope":"New collection","id":"one","domIdHash":key}
        evidence = {**MISSING, "stableIdHistory":[key,key], "candidates":[chosen]}
        async with Client(server()) as client:
            async def propose():
                result = await client.call_tool("propose_locator_repair", {"evidence":evidence})
                self.assertFalse(result.is_error, result.content)
                return result.structured_content
            result = await propose()
            self.assertEqual(result["status"], "proposed")
            self.assertEqual(result["locator"]["scope"], "New collection")
            self.assertEqual(result["tier"], "proposed")
            rival = {"id": "filter", "role": "link", "name": "All", "scope": TARGET["scope"]}
            evidence["candidates"].append(rival)
            self.assertEqual((await propose())["reason"], "insufficient_evidence")
            rival["observedAbsent"] = ["domIdHash"]
            self.assertEqual((await propose())["candidateId"], "one")
            evidence["candidates"].append({**chosen,"id":"two"})
            self.assertEqual((await propose())["reason"], "ambiguous_target")
