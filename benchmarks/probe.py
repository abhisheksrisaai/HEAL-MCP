"""Run with the interpreter in the clean installation, from outside the source tree."""
import asyncio
import json
import math
import os
import statistics
import subprocess
import sysconfig
import tempfile
import time
from pathlib import Path
from mcp import Client, StdioServerParameters


async def main():
    cmd = str(Path(sysconfig.get_path("scripts")) / "heal-mcp")
    target = {"role":"button","name":"Save","scope":"Profile"}
    evidence = {"failure":"locator_missing","knownTarget":target}
    repair = {**evidence, "candidates":[{"id":"1",**target}]}
    env = {key: "http://127.0.0.1:1" for key in ("HTTP_PROXY","HTTPS_PROXY","http_proxy","https_proxy")}
    env["PATH"] = os.environ["PATH"]
    with tempfile.TemporaryDirectory() as directory:
        async with Client(StdioServerParameters(command=cmd, env=env, cwd=directory)) as client:
            assert {t.name for t in (await client.list_tools()).tools} == {"diagnose_failure","propose_locator_repair"}
            for name, operation, data in [("diagnose","diagnose_failure",evidence),("propose","propose_locator_repair",repair)]:
                reply = await client.call_tool(operation, {"evidence":data})
                path = Path(directory)/"input.json"
                path.write_text(json.dumps(data))
                cli = subprocess.check_output([cmd,name,"--evidence",str(path)],cwd=directory,env=env)
                assert json.loads(cli) == reply.structured_content
                assert reply.structured_content.get("eligible") or reply.structured_content.get("candidateId") == "1"
            refusal = await client.call_tool(operation, {"evidence":{**repair,"failure":"timing"}})
            assert refusal.structured_content["reason"] == "unsupported_failure"
            times = []
            for _ in range(40):
                start = time.perf_counter()
                result = await client.call_tool(operation, {"evidence":repair})
                times.append((time.perf_counter()-start)*1000)
                assert result.structured_content["candidateId"] == "1"
            print("list, parity, diagnosis, proposal and refusal passed; n=40 median/p95 ms",
                  round(statistics.median(times),3), round(sorted(times)[math.ceil(.95*len(times))-1],3))


asyncio.run(main())
