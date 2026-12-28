"""Measure MCP tool-call latency for two installed heal-mcp entry points."""
import asyncio
import json
import statistics
import sys
import time

from mcp import Client, StdioServerParameters

EVIDENCE = {
    "failure": "locator_missing",
    "knownTarget": {"role": "button", "name": "Add to cart", "scope": "Backpack"},
}


async def measure(command: str, calls: int = 30) -> dict:
    samples = []
    async with Client(StdioServerParameters(command=command)) as client:
        for _ in range(calls):
            start = time.perf_counter()
            result = await client.call_tool("diagnose_failure", {"evidence": EVIDENCE})
            if result.is_error or not result.structured_content["eligible"]:
                raise RuntimeError("MCP latency probe failed")
            samples.append((time.perf_counter() - start) * 1000)
    ordered = sorted(samples[1:])
    return {
        "firstMs": round(samples[0], 2),
        "steadyMedianMs": round(statistics.median(ordered), 2),
        "steadyP95Ms": round(ordered[int(0.95 * (len(ordered) - 1))], 2),
        "calls": calls,
    }


async def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python benchmarks/latency.py OLD_ENTRYPOINT NEW_ENTRYPOINT")
    print(json.dumps({
        "before": await measure(sys.argv[1]),
        "after": await measure(sys.argv[2]),
    }))


if __name__ == "__main__":
    asyncio.run(main())
