import json
import math
import os
from pathlib import Path
from subprocess import CalledProcessError
from typing import Literal

import anyio
from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel, ConfigDict, Field

Failure = Literal["locator_missing", "assertion_mismatch", "timing", "unknown"]
WORKER = Path(__file__).with_name("worker.mjs")
DEFAULT_TIMEOUT_SECONDS = 5
mcp = MCPServer("heal-mcp")


class Target(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: str
    name: str
    scope: str


class Candidate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    role: str | None = None
    name: str | None = None
    scope: str | None = None


class DiagnosisEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    failure: Failure
    known_target: Target | None = Field(default=None, alias="knownTarget")


class RepairEvidence(DiagnosisEvidence):
    candidates: list[Candidate]


async def run_worker(operation: str, evidence: DiagnosisEvidence) -> dict:
    node = os.environ.get("HEAL_MCP_NODE", "node")
    try:
        timeout = float(os.environ.get("HEAL_MCP_WORKER_TIMEOUT_SECONDS", DEFAULT_TIMEOUT_SECONDS))
    except ValueError as error:
        raise ToolError("Worker timeout must be a positive, finite number of seconds.") from error
    if not math.isfinite(timeout) or timeout <= 0:
        raise ToolError("Worker timeout must be a positive, finite number of seconds.")

    payload = json.dumps({
        "operation": operation,
        "evidence": evidence.model_dump(by_alias=True, exclude_none=True),
    }).encode()
    try:
        with anyio.fail_after(timeout):
            result = await anyio.run_process([node, str(WORKER)], input=payload)
    except TimeoutError as error:
        raise ToolError("The repair worker timed out.") from error
    except OSError as error:
        raise ToolError("Could not launch Node.js. Install Node.js 22.18+ or set HEAL_MCP_NODE.") from error
    except CalledProcessError as error:
        raise ToolError("The repair worker failed. Check that Node.js 22.18+ is available.") from error
    return json.loads(result.stdout)


@mcp.tool(structured_output=True)
async def diagnose_failure(evidence: DiagnosisEvidence) -> dict:
    """Check whether the supplied failure category and known target allow locator repair."""
    return await run_worker("diagnose_failure", evidence)


@mcp.tool(structured_output=True)
async def propose_locator_repair(evidence: RepairEvidence) -> dict:
    """Propose a scoped locator from captured evidence, or return a reason to refuse."""
    return await run_worker("propose_locator_repair", evidence)


def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
