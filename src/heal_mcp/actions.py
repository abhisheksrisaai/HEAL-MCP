from __future__ import annotations
"""Local review and code-edit operations. No browser actions or network access."""
import difflib
import hashlib
import json
import re
import time
from pathlib import Path

TIERS = {"matched_in_browser": 1, "action_ready": 2, "effect_verified": 3}


def identity_key(identity: dict) -> str:
    allowed = {key: identity[key] for key in ("role", "name", "scope", "testId") if key in identity}
    return hashlib.sha256(json.dumps(allowed, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def locator_expression(report: dict, receiver: str) -> str:
    repair = report.get("repair", {})
    chosen = next((item for item in report.get("evidence", {}).get("candidates", [])
                   if item.get("id") == repair.get("candidateId")), None)
    if chosen is None:
        raise ValueError("Missing selected candidate evidence.")
    compared = next((item for item in repair.get("evidence", [])
                     if item.get("candidateId") == repair.get("candidateId")), {})
    strategy = (report.get("preference") or {}).get("strategy")
    if strategy not in (None, "testId", "role_name_scope"):
        raise ValueError("Unstable identity requires manual review.")
    if strategy != "role_name_scope" and chosen.get("testId") and "testId" in compared.get("matches", []):
        # getByTestId obeys the consuming project's Playwright testIdAttribute setting.
        return f"{receiver}.getByTestId({json.dumps(chosen['testId'])})"
    scope = chosen.get("scope")
    if isinstance(scope, list):
        raise ValueError("Scope-chain codemods require an explicit reviewed scope selector.")
    if not scope or not chosen.get("role") or not chosen.get("name") or not report.get("scopeSelector"):
        raise ValueError("Scoped codemod requires role, name, scope, and scopeSelector.")
    visibility = ".filter({ visible: true })" if report.get("visibleOnly") else ""
    return (
        f"{receiver}.locator({json.dumps(report['scopeSelector'])})"
        f".filter({{ has: {receiver}.getByText({json.dumps(scope)}, {{ exact: true }}) }})"
        f".getByRole({json.dumps(chosen['role'])}, {{ name: {json.dumps(chosen['name'])}, exact: true }}){visibility}"
    )


def apply_report(report: dict, project: Path, dry_run: bool = True, minimum_tier: str = "matched_in_browser",
                 review_memory: Path | None = None) -> dict:
    if report.get("status") == "rejected":
        raise ValueError("Rejected proposal.")
    report = report.get("report", report)
    if report.get("evidence", {}).get("failure", "locator_missing") != "locator_missing":
        raise ValueError("Only missing locator reports can be applied.")
    if review_memory:
        decisions = review_decisions(review_memory)
        for candidate in report.get("evidence", {}).get("candidates", []):
            if candidate.get("id") == report.get("repair", {}).get("candidateId"):
                if decisions.get(identity_key(candidate), {}).get("verdict") == "rejected":
                    raise ValueError("Rejected proposal.")
    if minimum_tier not in TIERS:
        raise ValueError("Invalid required verification tier.")
    tier = report.get("verification", {}).get("tier") or report.get("verification", {}).get("status")
    if report.get("repair", {}).get("status") != "proposed" or TIERS.get(tier, 0) < TIERS[minimum_tier]:
        raise ValueError("Browser verification at the required tier is mandatory.")
    if report.get("evidence", {}).get("stableIdHistory") is not None:
        raise ValueError("A hashed DOM identity requires live verification. Review the edit manually.")
    if report.get("verification", {}).get("position") is not None:
        raise ValueError("An alternate click position requires live verification.")
    if report.get("requiresRemount"):
        raise ValueError("Virtualized target requires a live scroll and re-verification.")
    if report.get("applicable") is False or report.get("conflicts"):
        raise ValueError("Conflicting page assignments cannot be applied.")
    root = project.resolve(strict=True)
    matches = []
    # Deliberately narrow grammar: literal receiver.locator("selector") calls only.
    # Complex expressions are refused rather than rewritten with a guessed AST.
    pattern = re.compile(r"""\b(?P<receiver>[A-Za-z_$][\w$]*)\.locator\(\s*(?P<literal>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*\)""")
    protected = re.compile(r"""//[^\n]*|/\*[\s\S]*?\*/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|/(?![/*])(?:[^/\n\\]|\\.)+/[a-z]*""")
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.stat().st_nlink != 1 or path.is_symlink() or path.suffix not in (".ts", ".js", ".tsx", ".jsx"):
            continue
        if any(part in (".git", "node_modules", ".venv", "dist", "build") for part in path.relative_to(root).parts):
            continue
        if root not in path.resolve().parents:
            continue
        text = path.read_text()
        spans = [(token.start(), token.end()) for token in protected.finditer(text)]
        for match in pattern.finditer(text):
            if any(start <= match.start() < end for start, end in spans):
                continue
            literal = match["literal"]
            try:
                selector = json.loads(literal) if literal.startswith('"') else literal[1:-1]
            except ValueError:
                continue
            if selector != report.get("originalSelector") and hashlib.sha256(selector.encode()).hexdigest() != report.get("originalSelectorHash"):
                continue
            matches.append((path, text, match))
    if len(matches) != 1:
        raise ValueError("Expected exactly one literal selector occurrence in exactly one file.")
    path, text, match = matches[0]
    replacement = locator_expression(report, match["receiver"])
    updated = text[:match.start()] + replacement + text[match.end():]
    diff = "".join(difflib.unified_diff(text.splitlines(True), updated.splitlines(True),
                                     fromfile=str(path.relative_to(root)), tofile=str(path.relative_to(root))))
    if not dry_run:
        if path.is_symlink() or path.read_text() != text:
            raise ValueError("File changed during preview.")
        path.write_text(updated)
    return {"dryRun": dry_run, "changed": str(path.relative_to(root)), "diff": diff}


def review(inbox: Path, proposal_id: str, verdict: str, memory: Path | None = None) -> dict:
    if not re.fullmatch(r"[a-f0-9]{64}", proposal_id):
        raise ValueError("Invalid proposal ID.")
    path = inbox / (proposal_id + ".json")
    item = json.loads(path.read_text())
    if item.get("status") != "pending":
        if item.get("status") == verdict:
            return item
        raise ValueError("Proposal has already been reviewed.")
    item["status"] = verdict
    if memory is not None:
        candidate = next((candidate for candidate in item["report"]["evidence"]["candidates"]
                          if candidate["id"] == item["report"]["repair"]["candidateId"]), None)
        if candidate is None:
            raise ValueError("Missing reviewed candidate.")
        record = {"fingerprint": identity_key(candidate), "verdict": verdict,
                  "locator": {key: candidate[key] for key in ("role", "name", "scope", "testId") if key in candidate},
                  "expiresAt": time.time() + 30 * 86400 if verdict == "approved" else None}
        memory.parent.mkdir(parents=True, exist_ok=True)
        with memory.open("a") as output:
            output.write(json.dumps(record) + "\n")
    path.write_text(json.dumps(item, indent=2) + "\n")
    return item


def review_decisions(path: Path) -> dict:
    if not path.exists():
        return {}
    latest = {}
    for line in path.read_text().splitlines():
        item = json.loads(line)
        if identity_key(item["locator"]) != item["fingerprint"]:
            raise ValueError("Invalid review fingerprint.")
        if item["verdict"] == "rejected" or item.get("expiresAt", 0) > time.time():
            latest[item["fingerprint"]] = item
    return latest


def scan_reports(capture: dict) -> dict:
    if capture.get("source") != "live_capture":
        raise ValueError("scan requires fixture-produced live_capture input.")
    rows = []
    for item in capture["checks"]:
        report = item.get("report")
        if report is None:
            health = "healthy"
        elif report.get("repair", {}).get("status") == "proposed":
            health = "broken-but-repairable" if report.get("verification", {}).get("tier") in TIERS else "at-risk"
        else:
            health = "broken-unrepairable"
        rows.append({"locatorId": item["locatorId"], "health": health, "preference": (report or {}).get("preference")})
    return {"source": "live_capture", "checks": rows,
            "summary": {health: sum(row["health"] == health for row in rows)
                        for health in ("healthy", "at-risk", "broken-but-repairable", "broken-unrepairable")}}
