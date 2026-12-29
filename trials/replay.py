"""Compare offline replay and installed stdio MCP with the Vue browser oracle."""

import asyncio
import json
import subprocess
import sys
from pathlib import Path

from mcp import Client, StdioServerParameters

from heal_mcp.trace import reports


async def check(archive: Path):
    command = str(Path(sys.executable).with_name("heal-mcp"))
    replay = json.loads(subprocess.check_output([command, "trace", str(archive)]))
    expected = ["proposed", "proposed", "refused", "proposed"] + ["refused"] * 4
    async with Client(StdioServerParameters(command=command)) as client:
        for report, result, status in zip(reports(archive), replay, expected, strict=True):
            reply = await client.call_tool("propose_locator_repair", {"evidence": report["evidence"]})
            assert not reply.is_error
            for decision in (result, reply.structured_content):
                assert decision["tier"] == "proposed"
                assert decision["status"] == status
                for key in ("candidateId", "confidence", "reason"):
                    assert decision.get(key) == report["repair"].get(key), key
    print("All eight decisions matched across Vue, trace replay and MCP.")


if __name__ == "__main__":
    asyncio.run(check(Path(sys.argv[1])))
