"""Synthetic proposal-only replay using the repository's cart evidence."""
import json
import os
import subprocess
import sysconfig
import tempfile
from pathlib import Path

command = Path(sysconfig.get_path("scripts")) / "heal-mcp"
target = dict(role="button", name="Add to cart", scope="Sauce Labs Backpack")
correct = dict(id="backpack", **target)
decoy = dict(id="bike", role="button", name="Add to cart", scope="Sauce Labs Bike Light")
with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    log = root / "events.jsonl"
    path = root / "sample.json"
    for known in [target, None]:
        path.write_text(json.dumps(dict(failure="locator_missing", knownTarget=known, candidates=[decoy, correct])))
        result = json.loads(subprocess.check_output([command, "propose", "--evidence", path], cwd=root,
                            env={"PATH":os.environ["PATH"],"HEAL_MCP_AUDIT_LOG":str(log)}))
        request = json.loads(log.read_text().splitlines()[-1])["requestId"]
        verdict = "missed" if result["status"] == "refused" else "accepted" if result["candidateId"] == "backpack" else "rejected"
        metrics = json.loads(subprocess.check_output([command,"feedback","--log",log,"--request-id",request,"--verdict",verdict],cwd=root))
    print("# Synthetic shadow replay\n\nRun `python benchmarks/shadow.py` in the installed environment. "
          "Both cart cases were labeled using the backpack oracle, one with prior identity and one without. "
          "No real field precision is inferred.\n\n```json\n" + json.dumps(metrics, indent=2) + "\n```")
