import asyncio
import json
import socket
import subprocess
import tempfile
import unittest
from pathlib import Path

from mcp import Client, Method, StdioServerParameters, types
from heal_mcp import audit
from test_features import COMMAND, EVIDENCE
from test_actions import report


class Platform(unittest.IsolatedAsyncioTestCase):
    async def test_resources_prompt_roots_and_tie(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".healmcp.json").write_text('{"auditLog":"events.jsonl"}')
            async def roots(*args):
                return types.ListRootsResult(roots=[types.Root(uri=root.as_uri())])
            async with Client(StdioServerParameters(command=COMMAND), mode="legacy", list_roots_callback=roots) as client:
                for tool in (await client.list_tools()).tools:
                    self.assertIsNotNone(tool.output_schema)
                    self.assertFalse(tool.annotations.open_world_hint)
                    self.assertEqual(tool.annotations.read_only_hint, tool.name == "diagnose_failure")
                resources = (await client.list_resources()).resources
                self.assertEqual({str(r.uri) for r in resources}, {"heal://guide", "heal://benchmarks/latest", "heal://config/schema"})
                for r in resources:
                    self.assertTrue((await client.read_resource(r.uri)).contents)
                self.assertEqual((await client.list_prompts()).prompts[0].name, "repair_locator_failure")
                self.assertTrue((await client.get_prompt("repair_locator_failure")).messages)
                same = EVIDENCE["candidates"][1]
                result = await client.call_tool("propose_locator_repair", {"evidence": {
                    **EVIDENCE, "candidates": [same, {**same, "id":"two"}]}})
                self.assertFalse(result.is_error, result.content)
                self.assertEqual(result.structured_content["reason"], "ambiguous_target")
                self.assertTrue((root / "events.jsonl").exists())

    async def test_durable_batch_lifecycle(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            params = StdioServerParameters(command=COMMAND, args=["--batch"], cwd=directory)
            (root / "scan.json").write_text('{"source":"live_capture","checks":[{"locatorId":"one","report":null}]}')
            (root / "edit.json").write_text(json.dumps(report()))
            source = root / "focus.ts"
            source.write_text('page.locator("#old")')
            async with Client(params) as client:
                async def start(name, files):
                    result = await client.call_tool(name, {"inputs": files})
                    self.assertFalse(result.is_error, result.content)
                    return result.structured_content["task"]["taskId"]
                scan = await start("scan", ["scan.json"] * 2)
                edit = await start("apply", ["edit.json"])
            async with Client(params) as client:
                async def poll(key):
                    return await client.request(Method("tasks/get", types.GetTaskRequestParams, types.GetTaskResult),
                                                types.GetTaskRequestParams(taskId=key))
                self.assertEqual((await poll(scan)).status_message, "1/2")
                self.assertEqual((await poll(scan)).status, "completed")
                payload = await client.request(Method("tasks/result", types.GetTaskPayloadRequestParams, types.CallToolResult),
                                               types.GetTaskPayloadRequestParams(taskId=scan))
                self.assertEqual(json.loads(payload.content[0].text)[0]["summary"]["healthy"], 1)
                self.assertEqual((await poll(edit)).status, "input_required")
                self.assertIn("#old", source.read_text())
                subprocess.check_output([COMMAND, "approve-task", edit], cwd=directory)
                self.assertEqual((await poll(edit)).status, "completed")
                self.assertIn("getByTestId", source.read_text())

    async def test_http(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        process = await asyncio.create_subprocess_exec(COMMAND, "--http", "--port", str(port))
        try:
            for _ in range(100):
                try:
                    _, writer = await asyncio.open_connection("127.0.0.1", port)
                    writer.close()
                    break
                except OSError:
                    await asyncio.sleep(.05)
            async with Client(f"http://127.0.0.1:{port}/mcp") as client:
                self.assertEqual(len((await client.list_tools()).tools), 2)
                result = await client.call_tool("propose_locator_repair", {"evidence": EVIDENCE})
                self.assertEqual(result.structured_content["status"], "proposed")
        finally:
            if process.returncode is None:
                process.terminate()
            await process.wait()

    def test_dashboard_and_chain(self):
        with tempfile.TemporaryDirectory() as directory:
            log = Path(directory) / "events"
            for i, status in enumerate(("proposed","refused","proposed")):
                audit.append(log, {"event":"proposal","requestId":str(i),"status":status,"latencyMs":i})
            audit.append(log, {"event":"feedback","requestId":"2","verdict":"accepted"})
            html = audit.dashboard(log)
            self.assertIn("Quarantine candidate", html)
            self.assertIn("100.0%", html)
            log.write_text(log.read_text().replace("accepted", "rejected"))
            with self.assertRaises(ValueError):
                audit.dashboard(log)
