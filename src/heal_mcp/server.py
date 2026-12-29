import argparse
import asyncio
import hashlib
import json
import math
import os
import time
import uuid
from pathlib import Path
from typing import Literal

from mcp.server import MCPServer
from mcp.server.mcpserver import Context
from mcp import types
from mcp.shared.exceptions import NoBackChannelError
from urllib.parse import urlparse, unquote
from . import audit, tasks, trace
from zipfile import BadZipFile
from .impact import impact
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from .actions import apply_report, review, review_decisions, scan_reports

Failure = Literal["locator_missing", "assertion_mismatch", "timing", "unknown"]
WORKER = Path(__file__).with_name("worker.mjs")
DEFAULT_TIMEOUT_SECONDS = 5
mcp = MCPServer("heal-mcp")


class Identity(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    role: str | None = None
    name: str | None = None
    scope: str | list[str] | None = None
    test_id: str | None = Field(default=None, alias="testId")
    element_id: str | None = Field(default=None, alias="elementId")
    tag: str | None = None
    input_type: str | None = Field(default=None, alias="inputType")
    placeholder: str | None = None


class Candidate(Identity):
    id: str
    domIdHash: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    captureTier: Literal[1, 2] | None = None
    context: dict | None = None
    observed_absent: list[Literal["domIdHash", "testId", "role", "name", "scope", "elementId", "tag", "inputType", "placeholder"]] | None = Field(
        default=None, alias="observedAbsent",
    )


class TemporalSample(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    elapsed_ms: float = Field(alias="elapsedMs", ge=0)
    count: int = Field(ge=0)
    visible: bool
    enabled: bool


class FailureHistory(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    outcome: Literal["passed", "failed"]
    duration_ms: float = Field(alias="durationMs", ge=0)


class DiagnosisEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    failure: Failure
    known_target: Identity | None = Field(default=None, alias="knownTarget")
    evidence_version: int | str | None = Field(default=None, alias="evidenceVersion")
    temporal: list[TemporalSample] | None = None
    failure_history: list[FailureHistory] | None = Field(default=None, alias="failureHistory")

    @model_validator(mode="after")
    def check_version(self):
        if self.evidence_version is not None:
            major = str(self.evidence_version).split(".", 1)[0]
            if major != "1":
                raise ValueError("Unsupported evidenceVersion major; expected 1.")
        return self


class RepairEvidence(DiagnosisEvidence):
    stableIdHistory: list[str] | None = None
    candidates: list[Candidate]


class ProjectConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    threshold: float = 0.85
    margin: float = 0.15
    include_hidden: bool = Field(default=True, alias="includeHidden")
    worker_timeout_seconds: float = Field(default=DEFAULT_TIMEOUT_SECONDS, alias="workerTimeoutSeconds")
    locator_timeout_ms: float = Field(default=2000, alias="locatorTimeoutMs")
    audit_log: str | None = Field(default=None, alias="auditLog")
    knowledge_base: str | None = Field(default=None, alias="knowledgeBase")
    memory_ttl_days: float = Field(default=30, alias="memoryTtlDays")
    test_id_attribute: str = Field(default="data-testid", alias="testIdAttribute", pattern=r"^[a-zA-Z_][\w-]*$")
    fingerprint_directory: str = Field(default=".heal/fingerprints", alias="fingerprintDirectory")
    heal_mode: Literal["conservative", "balanced", "aggressive"] = Field(default="balanced", alias="healMode")
    no_heal_selectors: list[str] = Field(default_factory=list, alias="noHealSelectors")
    no_heal_tests: list[str] = Field(default_factory=list, alias="noHealTests")
    no_heal_steps: list[str] = Field(default_factory=list, alias="noHealSteps")
    tier2_threshold: float = Field(default=0.98, alias="tier2Threshold", ge=0.98, le=1)
    tier2_margin: float = Field(default=0.25, alias="tier2Margin", ge=0.25, le=1)
    scroll_steps: int = Field(default=5, alias="scrollSteps", ge=1, le=100)
    scroll_timeout_ms: int = Field(default=500, alias="scrollTimeoutMs", ge=1)
    proposal_inbox: str = Field(default="heal-proposals", alias="proposalInbox")
    review_memory: str = Field(default=".heal/reviews.jsonl", alias="reviewMemory")
    apply_minimum_tier: Literal["matched_in_browser", "action_ready", "effect_verified"] = Field(
        default="matched_in_browser", alias="applyMinimumTier")

    @field_validator("threshold", "margin")
    @classmethod
    def valid_score(cls, value):
        if not math.isfinite(value) or not 0 <= value <= 1:
            raise ValueError("must be between 0 and 1")
        return value

    @field_validator("worker_timeout_seconds", "locator_timeout_ms")
    @classmethod
    def valid_timeout(cls, value):
        if not math.isfinite(value) or value <= 0:
            raise ValueError("must be positive and finite")
        return value

    @field_validator("memory_ttl_days")
    @classmethod
    def valid_ttl(cls, value):
        if not math.isfinite(value) or value <= 0:
            raise ValueError("must be positive and finite")
        return value


def load_config(root=Path.cwd()) -> ProjectConfig:
    config_path = root / Path(os.environ.get("HEAL_MCP_CONFIG", ".healmcp.json"))
    try:
        raw = json.loads(config_path.read_text()) if config_path.exists() else {}
        config = ProjectConfig.model_validate(raw)
    except (OSError, ValueError) as error:
        field = "config"
        if hasattr(error, "errors"):
            errors = error.errors()
            if errors:
                field = str(errors[0]["loc"][0]) if errors[0]["loc"] else field
        raise ToolError(f"Invalid HEAL-MCP config field: {field}.") from error
    timeout = os.environ.get("HEAL_MCP_WORKER_TIMEOUT_SECONDS")
    if timeout is not None:
        try:
            config.worker_timeout_seconds = float(timeout)
            if not math.isfinite(config.worker_timeout_seconds) or config.worker_timeout_seconds <= 0:
                raise ValueError()
        except ValueError as error:
            raise ToolError("Invalid HEAL-MCP config field: workerTimeoutSeconds.") from error
    for field in ("audit_log", "knowledge_base", "review_memory", "proposal_inbox", "fingerprint_directory"):
        value = getattr(config, field)
        if value:
            setattr(config, field, str(root / value))
    return config


class WorkerSession:
    def __init__(self):
        self.process: asyncio.subprocess.Process | None = None
        self.lock = asyncio.Lock()

    async def close(self):
        if self.process:
            if self.process.returncode is None:
                try:
                    self.process.kill()
                except ProcessLookupError:
                    pass
            await self.process.wait()
            self.process = None

    async def call(self, operation: str, evidence: dict, timeout: float) -> dict:
        async with self.lock:
            try:
                async with asyncio.timeout(timeout):
                    if self.process is None or self.process.returncode is not None:
                        await self.close()
                        self.process = await asyncio.create_subprocess_exec(
                            os.environ.get("HEAL_MCP_NODE", "node"), str(WORKER),
                            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                            stderr=asyncio.subprocess.DEVNULL,
                        )
                    request_id = uuid.uuid4().hex
                    payload = json.dumps({"id": request_id, "operation": operation, "evidence": evidence})
                    assert self.process.stdin and self.process.stdout
                    self.process.stdin.write((payload + "\n").encode())
                    await self.process.stdin.drain()
                    line = await self.process.stdout.readline()
                    if not line:
                        raise ConnectionError("worker exited")
                    reply = json.loads(line)
                    if reply.get("id") != request_id:
                        raise ConnectionError("worker response mismatch")
                    if "error" in reply:
                        raise ToolError(f"Repair worker error: {reply['error']}")
                    return reply["result"]
            except (TimeoutError, ConnectionError, BrokenPipeError, ConnectionResetError, json.JSONDecodeError) as error:
                await self.close()
                if isinstance(error, TimeoutError):
                    raise ToolError("The repair worker timed out.") from error
                raise ToolError("The repair worker failed; the next call will restart it.") from error
            except OSError as error:
                await self.close()
                if isinstance(error, FileNotFoundError):
                    raise ToolError("Could not launch Node.js. Install Node.js 22.18+ or set HEAL_MCP_NODE.") from error
                raise ToolError("The repair worker failed; the next call will restart it.") from error


worker = WorkerSession()


def append_audit(config: ProjectConfig, event: dict) -> None:
    path = os.environ.get("HEAL_MCP_AUDIT_LOG") or config.audit_log
    if path:
        audit.append(Path(path), event)


def safe_identity(identity: dict) -> dict:
    return {key: identity[key] for key in ("role", "name", "scope", "testId") if key in identity}


def fingerprint(identity: dict) -> str:
    encoded = json.dumps(safe_identity(identity), sort_keys=True, ensure_ascii=False).encode()
    return hashlib.sha256(encoded).hexdigest()


def memory_path(config: ProjectConfig) -> Path | None:
    value = os.environ.get("HEAL_MCP_KNOWLEDGE_BASE") or config.knowledge_base
    return Path(value) if value else None


def load_memory(config: ProjectConfig) -> list[dict]:
    path = memory_path(config)
    if path is None or not path.exists():
        return []
    try:
        entries = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
        for entry in entries:
            if fingerprint(entry["locator"]) != entry["fingerprint"]:
                raise ValueError("fingerprint mismatch")
        return [entry for entry in entries if entry["expiresAt"] > time.time()]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise ToolError("Invalid HEAL-MCP config field: knowledgeBase.") from error


async def run_worker(operation: str, evidence: DiagnosisEvidence, root=Path.cwd(), *, minimums=None) -> dict:
    config = load_config(root)
    payload = evidence.model_dump(by_alias=True, exclude_none=True)
    decisions = review_decisions(Path(config.review_memory)) if operation == "propose_locator_repair" else {}
    if operation == "propose_locator_repair":
        payload["matchingConfig"] = {"threshold": config.threshold, "margin": config.margin}
        if minimums:
            for field, value in payload["matchingConfig"].items():
                payload["matchingConfig"][field] = max(value, minimums[field])
        if payload.get("knownTarget") is None and payload["failure"] == "locator_missing":
            approved = {entry["fingerprint"]: entry for entry in load_memory(config)}
            approved.update({key: entry for key, entry in decisions.items() if entry["verdict"] == "approved"})
            matched = [approved[fingerprint(candidate)] for candidate in payload["candidates"]
                       if fingerprint(candidate) in approved]
            if len(matched) == 1:
                payload["knownTarget"] = matched[0]["locator"]
    start = time.perf_counter()
    result = await worker.call(operation, payload, config.worker_timeout_seconds)
    if operation == "propose_locator_repair" and result.get("status") == "proposed":
        selected = next((item for item in payload["candidates"] if item["id"] == result["candidateId"]), {})
        if decisions.get(fingerprint(selected), {}).get("verdict") == "rejected":
            result = {**result, "status": "refused", "reason": "no_matching_target", "negativeMemory": True}
            result.pop("candidateId", None)
            result.pop("locator", None)
    if operation == "propose_locator_repair":
        target = payload.get("knownTarget") or {}
        safe_target = safe_identity(target)
        selected = next((candidate for candidate in payload["candidates"]
                         if candidate["id"] == result.get("candidateId")), None)
        append_audit(config, {
            "event": "proposal", "requestId": uuid.uuid4().hex, "target": safe_target,
            "fingerprint": fingerprint(selected) if selected else None,
            "approvedLocator": safe_identity(selected) if selected else None,
            "status": result["status"], "reason": result.get("reason"), "tier": result["tier"],
            "confidence": result["confidence"],
            "latencyMs": round((time.perf_counter() - start) * 1000, 3),
        })
    return result


GUIDE = """Supply evidenceVersion 1, failure, knownTarget (testId or role/name/scope)
and candidates with unique ids for proposals. Only locator_missing is repairable.
Refuse timing, assertion failures, missing evidence, ties and weak matches.
Never apply without explicit approval and live matched_in_browser or stronger verification."""


@mcp.resource("heal://guide")
def guide() -> str:
    return GUIDE


@mcp.resource("heal://benchmarks/latest", mime_type="application/json")
def benchmarks() -> str:
    return WORKER.with_name("latest.json").read_text()


@mcp.resource("heal://config/schema", mime_type="application/json")
def schema() -> str:
    return json.dumps(ProjectConfig.model_json_schema())


@mcp.prompt()
def repair_locator_failure() -> str:
    return "Diagnose the supplied failure, then propose only when eligible. " + GUIDE


async def workspace(ctx):
    if ctx.client_capabilities and ctx.client_capabilities.roots is not None and not remote:
        try:
            roots = await ctx.session.list_roots()
        except NoBackChannelError:
            return Path.cwd()
        for root in roots.roots:
            uri = urlparse(str(root.uri))
            if uri.scheme == "file" and not uri.netloc:
                path = Path(unquote(uri.path)).resolve()
                if path.is_dir():
                    return path
    return Path.cwd()


remote = False


class DiagnosisOutput(BaseModel):
    model_config = ConfigDict(extra="allow")
    eligible: bool
    failure: Failure
    classification: str
    retryRecommended: bool
    evidenceVersion: Literal[1]


class ProposalOutput(BaseModel):
    model_config = ConfigDict(extra="allow")
    status: Literal["proposed", "refused"]
    confidence: float
    tier: Literal["proposed"]
    evidence: list[dict]
    evidenceVersion: Literal[1]


class Choice(BaseModel):
    number: int


@mcp.tool(structured_output=True, annotations=types.ToolAnnotations(
    readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False))
async def diagnose_failure(evidence: DiagnosisEvidence, ctx: Context) -> DiagnosisOutput:
    """Check whether the supplied failure category and known target allow locator repair."""
    return DiagnosisOutput.model_validate(await run_worker("diagnose_failure", evidence, await workspace(ctx)))


@mcp.tool(structured_output=True, annotations=types.ToolAnnotations(
    readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False))
async def propose_locator_repair(evidence: RepairEvidence, ctx: Context) -> ProposalOutput:
    """Propose only. An enabled local audit trail appends one event per request."""
    result = await run_worker("propose_locator_repair", evidence, await workspace(ctx))
    if (result.get("reason") in ("ambiguous_target", "insufficient_margin") and
            ctx.client_capabilities and ctx.client_capabilities.elicitation is not None and
            not os.getenv("CI") and os.getenv("HEAL_MCP_INTERACTIVE") == "1"):
        tied = [i for i, item in enumerate(result["evidence"], 1)
                if result["confidence"] - item["score"] <= 0.15]
        answer = await ctx.elicit(f"Select candidate number from {tied} for manual review only.", Choice)
        if answer.action == "accept" and answer.data.number in tied:
            result["reviewChoice"] = evidence.candidates[answer.data.number - 1].id
    return ProposalOutput.model_validate(result)


def feedback(log_path: Path, request_id: str, verdict: str, kb_path: Path | None = None,
             ttl_days: float = 30) -> dict:
    records = [row for row, _ in audit.records(log_path)]
    if not any(record.get("event") == "proposal" and record.get("requestId") == request_id for record in records):
        raise ValueError("Unknown request ID.")
    audit.append(log_path, {"event": "feedback", "requestId": request_id, "verdict": verdict})
    if verdict == "accepted" and kb_path is not None:
        proposal = next(record for record in records if record.get("event") == "proposal"
                        and record.get("requestId") == request_id)
        if proposal.get("status") == "proposed" and proposal.get("fingerprint") and proposal.get("approvedLocator"):
            kb_path.parent.mkdir(parents=True, exist_ok=True)
            with kb_path.open("a", encoding="utf-8") as kb:
                kb.write(json.dumps({
                    "fingerprint": proposal["fingerprint"], "locator": proposal["approvedLocator"],
                    "expiresAt": time.time() + ttl_days * 86400,
                }) + "\n")
    records.append({"event": "feedback", "requestId": request_id, "verdict": verdict})
    latest = {record["requestId"]: record["verdict"] for record in records if record.get("event") == "feedback"}
    proposals = {record["requestId"]: record for record in records if record.get("event") == "proposal"}
    accepted = sum(proposals[key]["status"] == "proposed" and value == "accepted" for key, value in latest.items())
    rejected = sum(proposals[key]["status"] == "proposed" and value == "rejected" for key, value in latest.items())
    missed = sum(proposals[key]["status"] == "refused" and value == "missed" for key, value in latest.items())
    return {
        "accepted": accepted, "rejected": rejected, "missed": missed,
        "precision": accepted / (accepted + rejected) if accepted + rejected else None,
        "recall": accepted / (accepted + missed) if accepted + missed else None,
    }


def init_project(directory: Path) -> list[str]:
    directory.mkdir(parents=True, exist_ok=True)
    snippets = {
        ".healmcp.json": ProjectConfig().model_dump_json(by_alias=True, indent=2) + "\n",
        "healmcp-setup/claude-code.json": json.dumps({"mcpServers": {"heal-mcp": {"command": "heal-mcp"}}}, indent=2) + "\n",
        "healmcp-setup/cursor.json": json.dumps({"mcpServers": {"heal-mcp": {"command": "heal-mcp"}}}, indent=2) + "\n",
        "healmcp-setup/vscode.json": json.dumps({"servers": {"heal-mcp": {"type": "stdio", "command": "heal-mcp"}}}, indent=2) + "\n",
        "healmcp-setup/playwright.txt": (
            "// From tests/example.spec.ts with @playwright/test installed\n"
            "import { test } from '../healmcp-setup/fixture/playwright';\n"
        ),
    }
    package = Path(__file__).parent
    fixture = package / "fixture"
    if not fixture.is_dir():  # Editable source checkout
        fixture = package.parent
    for name in ("playwright.ts", "browser-capture.ts", "audit.ts"):
        snippets[f"healmcp-setup/fixture/{name}"] = (fixture / name).read_text(encoding="utf-8")
    for name in ("repair.ts", "capture.ts"):
        snippets[f"healmcp-setup/fixture/heal_mcp/{name}"] = (package / name).read_text(encoding="utf-8")
    created = []
    for name, content in snippets.items():
        path = directory / name
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with path.open("x", encoding="utf-8") as output:
                output.write(content)
            created.append(name)
        except FileExistsError:
            pass
    return created


async def replay_trace(path: Path) -> list[dict]:
    captures = []
    for report in trace.reports(path):
        evidence = RepairEvidence.model_validate(report["evidence"])
        if len({item.id for item in evidence.candidates}) != len(evidence.candidates):
            raise ValueError("Duplicate candidate")
        limits = report.get("matchingConfig", {})
        for field in ("threshold", "margin"):
            if limits and not 0 <= limits[field] <= 1:
                raise ValueError("Invalid matching config")
        captures.append((evidence, limits))
    if not captures:
        raise ValueError("Missing HEAL evidence")
    return [await run_worker("propose_locator_repair", evidence, minimums=limits)
            for evidence, limits in captures]


def main() -> None:
    parser = argparse.ArgumentParser(prog="heal-mcp")
    sub = parser.add_subparsers(dest="command")
    for name in ("diagnose", "propose"):
        command = sub.add_parser(name)
        command.add_argument("--evidence", required=True, type=Path)
    sub.add_parser("trace").add_argument("archive", type=Path)
    initializer = sub.add_parser("init")
    initializer.add_argument("--directory", type=Path, default=Path.cwd())
    reviewer = sub.add_parser("feedback")
    reviewer.add_argument("--log", required=True, type=Path)
    reviewer.add_argument("--request-id", required=True)
    reviewer.add_argument("--verdict", required=True, choices=("accepted", "rejected", "missed"))
    reviewer.add_argument("--knowledge-base", type=Path)
    applier = sub.add_parser("apply")
    applier.add_argument("--evidence", required=True, type=Path)
    applier.add_argument("--project", type=Path, default=Path.cwd())
    apply_mode = applier.add_mutually_exclusive_group()
    apply_mode.add_argument("--dry-run", dest="dry_run", action="store_true", default=True)
    apply_mode.add_argument("--write", dest="dry_run", action="store_false", help="Explicitly opt in to writing the previewed change.")
    for name in ("approve", "reject"):
        command = sub.add_parser(name)
        command.add_argument("id")
    scanner = sub.add_parser("scan")
    scanner.add_argument("--capture", type=Path, required=True, help="Live fixture scan capture.")
    parser.add_argument("--http", action="store_true")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--batch", action="store_true")
    sub.add_parser("approve-task").add_argument("id")
    for name in ("report", "export"):
        command = sub.add_parser(name)
        command.add_argument("--log", type=Path, required=True)
        command.add_argument("--output", type=Path, required=True)
    sub.add_parser("validate").add_argument("--evidence", type=Path, required=True)
    comparison = sub.add_parser("impact")
    comparison.add_argument("--baseline", type=Path, required=True)
    comparison.add_argument("--current", type=Path, required=True)
    args = parser.parse_args()
    if args.command is None:
        global remote
        remote = args.http
        if args.batch:
            if remote:
                parser.error("Local batch tasks require stdio.")
            tasks.install(mcp, load_config)
        if remote:
            mcp.run(transport="streamable-http", host="127.0.0.1", port=args.port)
        else:
            mcp.run(transport="stdio")
    elif args.command == "trace":
        try:
            results = asyncio.run(replay_trace(args.archive))
        except (OSError, BadZipFile, ValueError, TypeError, AttributeError, KeyError, RuntimeError):
            parser.error("Expected a readable Playwright trace with valid HEAL evidence attachments.")
        print(json.dumps(results))
    elif args.command == "validate":
        try:
            data = json.loads(args.evidence.read_text())
            capture = RepairEvidence.model_validate(data.get("evidence", data))
            if len({item.id for item in capture.candidates}) != len(capture.candidates):
                raise ValueError("Duplicate candidate")
        except (AttributeError, ValueError):
            parser.error("Invalid repair evidence or duplicate candidate id.")
        print(json.dumps({"valid": True, "evidenceVersion": 1}))
    elif args.command == "impact":
        print(json.dumps(impact(args.baseline, json.loads(args.current.read_text()))))
    elif args.command == "approve-task":
        print(json.dumps(tasks.advance(args.id, load_config(), approve=True)))
    elif args.command == "report":
        args.output.write_text(audit.dashboard(args.log))
    elif args.command == "export":
        args.output.write_text("".join(json.dumps(pair) + "\n" for pair in audit.summarize(args.log)[2]))
    elif args.command in ("diagnose", "propose"):
        raw = json.loads(args.evidence.read_text())
        evidence = (DiagnosisEvidence if args.command == "diagnose" else RepairEvidence).model_validate(raw)
        operation = "diagnose_failure" if args.command == "diagnose" else "propose_locator_repair"
        print(json.dumps(asyncio.run(run_worker(operation, evidence)), ensure_ascii=False))
    elif args.command == "init":
        print(json.dumps({"created": init_project(args.directory)}))
    elif args.command == "apply":
        config = load_config(args.project.resolve())
        print(json.dumps(apply_report(json.loads(args.evidence.read_text()), args.project,
                                     args.dry_run, config.apply_minimum_tier, Path(config.review_memory))))
    elif args.command in ("approve", "reject"):
        config = load_config()
        print(json.dumps(review(Path(config.proposal_inbox), args.id,
                                "approved" if args.command == "approve" else "rejected",
                                Path(config.review_memory))))
    elif args.command == "scan":
        result = scan_reports(json.loads(args.capture.read_text()))
        print(", ".join(f"{n} {key}" for key, n in result["summary"].items()), file=__import__("sys").stderr)
        print(json.dumps(result))
    elif args.command == "feedback":
        config = load_config()
        print(json.dumps(feedback(
            args.log, args.request_id, args.verdict,
            args.knowledge_base or memory_path(config), config.memory_ttl_days,
        )))


if __name__ == "__main__":
    main()
