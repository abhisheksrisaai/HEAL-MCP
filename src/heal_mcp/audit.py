"""Local HMAC chain. The key stays outside the log and must be backed up separately."""
import hashlib
import hmac
import json
import math
import os
import secrets
from collections import defaultdict
from html import escape
from pathlib import Path


def records(path: Path):
    previous = "0" * 64
    key = Path(str(path) + ".key")
    secret = key.read_bytes() if key.exists() else None
    signed = False
    for line in path.read_text().splitlines():
        row = json.loads(line)
        if "hash" in row:
            signed = True
            prefix = line.rsplit(',"hash":', 1)[0] + '}'
            if (not secret or row.get("prevHash") != previous or
                    not hmac.compare_digest(hmac.digest(secret, prefix.encode(), "sha256").hex(), row["hash"])):
                raise ValueError("Audit chain verification failed.")
            previous = row["hash"]
        elif signed:
            raise ValueError("Unsigned entry after signed audit event.")
        else:
            previous = hashlib.sha256((previous + line).encode()).hexdigest()
        yield row, previous


def append(path: Path, event: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    key = Path(str(path) + ".key")
    if not key.exists():
        with open(key, "xb", opener=lambda p, flags: os.open(p, flags, 0o600)) as stream:
            stream.write(secrets.token_bytes(32))
    previous = "0" * 64
    if path.exists():
        for _, previous in records(path):
            pass
    payload = json.dumps({**event, "prevHash": previous}, separators=(",", ":"), ensure_ascii=False)
    signature = hmac.digest(key.read_bytes(), payload.encode(), "sha256").hex()
    with path.open("a") as stream:
        stream.write(payload[:-1] + ',"hash":"' + signature + '"}\n')


def summarize(path: Path):
    rows = [row for row, _ in records(path)]
    verdicts = {r["requestId"]: r["verdict"] for r in rows if r["event"] == "feedback"}
    trends = defaultdict(list)
    pairs, times = [], []
    for r in rows:
        if r["event"] == "locator_check":
            trends[r["locatorHash"]].append(r["outcome"])
        if r["event"] != "proposal":
            continue
        key = hashlib.sha256(json.dumps(r.get("target"), sort_keys=True).encode()).hexdigest()
        trends[key].append(r["status"])
        times.append(r.get("latencyMs", 0))
        pairs.append({"locator": key, "confidence": r.get("confidence"), "status": r["status"],
                      "outcome": verdicts.get(r["requestId"])})
    times.sort()
    accepted, rejected, missed = [sum(p["outcome"] == verdict and p["status"] == status for p in pairs)
                                   for verdict, status in (("accepted", "proposed"), ("rejected", "proposed"),
                                                           ("missed", "refused"))]
    proposed = sum(p["status"] == "proposed" for p in pairs)
    metrics = {"Proposals": proposed, "Refusals": len(pairs) - proposed, "Accepted": accepted,
               "Rejected": rejected, "Missed": missed,
               "Acceptance": f"{accepted / (accepted + rejected):.1%}" if accepted + rejected else "unreviewed"}
    for pct in (50, 95):
        metrics[f"p{pct} ms"] = round(times[math.ceil(len(times)*pct/100)-1], 2) if times else "—"
    return metrics, trends, pairs


def dashboard(path: Path):
    metrics, trends, _ = summarize(path)
    cards = "".join(f"<div>{key}<strong>{value}</strong></div>" for key, value in metrics.items())
    rows = ""
    for key, outcomes in trends.items():
        changes = sum(a != b for a, b in zip(outcomes, outcomes[1:]))
        rows += (f"<tr><td>{escape(key[:12])}</td><td>{escape(' → '.join(outcomes[-8:]))}</td>"
                 f"<td>{'Quarantine candidate' if changes >= 2 else 'Monitor'}</td></tr>")
    return """<!doctype html><meta charset=utf-8><title>HEAL-MCP | Local review</title>
<style>body{font:16px system-ui;background:#f3f6fa;color:#162840;margin:6%}section{display:grid;
grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}div,table{background:white;border-radius:12px;
padding:20px}strong{display:block;color:#08695f;font-size:30px}table{width:100%;text-align:left}
td,th{padding:12px;border-bottom:1px solid #dde5ef;overflow-wrap:anywhere}</style>
<h1>HEAL-MCP · Local review</h1><p>Acceptance covers reviewed proposals only. Latencies include refusals.</p>
<section>""" + cards + """</section><h2>Locator history</h2>
<table><tr><th>Fingerprint</th><th>Recent outcomes</th><th>Review</th></tr>""" + rows + "</table>"
