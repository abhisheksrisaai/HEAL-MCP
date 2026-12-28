"""Compare the recorded selector inventory against a preflight fixture pass."""
import json
from pathlib import Path

from .actions import scan_reports


def impact(baseline: Path, current: dict):
    scan_reports(current)
    checks = {item["locatorId"]: item["report"] for item in current["checks"]}
    entries = []
    for file in sorted(baseline.glob("*.json")):
        record = json.loads(file.read_text())
        if record.get("evidenceVersion") != 1 or not record.get("history"):
            raise ValueError("Invalid fingerprint baseline.")
        original = record["history"][-1]["identity"]
        entry = {"locatorId": file.stem, "observations": len(record["history"]), "baseline": original}
        if file.stem not in checks:
            entry["status"] = "unobserved"
        elif checks[file.stem] is None:
            entry["status"] = "attached"
        else:
            report = checks[file.stem]
            entry["status"] = "excluded" if report.get("excluded") else "broken"
            if report["repair"]["status"] == "proposed" and report["evidence"]["knownTarget"] == original:
                candidate = next(c for c in report["evidence"]["candidates"] if c["id"] == report["repair"]["candidateId"])
                entry["replacement"] = {field: candidate[field] for field in ("role","name","scope","testId") if field in candidate}
                entry["tier"] = report["verification"]["tier"]
        entries.append(entry)
    if not entries:
        raise ValueError("No recorded fingerprint baseline.")
    return {"evidenceVersion": 1, "atlas": entries, "broken": [e for e in entries if e["status"] == "broken"]}
