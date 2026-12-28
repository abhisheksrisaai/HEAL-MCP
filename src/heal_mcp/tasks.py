"""Opt-in local batch tasks. Only the operator CLI can approve writes."""
import hashlib
import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from mcp import types
from .actions import apply_report, scan_reports


def now():
    return datetime.now(timezone.utc).isoformat()


def task_file(task_id):
    if not re.fullmatch("[a-f0-9]{32}", task_id):
        raise ValueError("Invalid task id")
    path = Path(".heal/tasks") / (task_id + ".json")
    if path.exists() and datetime.now(timezone.utc).timestamp() - path.stat().st_mtime > 86400:
        raise ValueError("Expired task")
    return path


def save(job, status):
    task = job["task"]
    task.update(status=status, lastUpdatedAt=now(), statusMessage=f'{job["done"]}/{len(job["inputs"])}')
    path = task_file(task["taskId"])
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(job))
    temp.replace(path)
    return task


def local(path):
    file = Path(path).resolve(strict=True)
    if not file.is_relative_to(Path.cwd()) or not file.is_file() or file.suffix != ".json":
        raise ValueError("Expected local project JSON.")
    return file


def create(operation, inputs):
    if not inputs:
        raise ValueError("Empty task")
    files = [str(local(path).relative_to(Path.cwd())) for path in inputs]
    job = {"task": {"taskId": uuid.uuid4().hex, "createdAt": now(), "ttl": 86400000, "pollInterval": 100},
           "operation": operation, "inputs": files, "done": 0, "results": []}
    return save(job, "working")


def advance(task_id, config, approve=False):
    job = json.loads(task_file(task_id).read_text())
    status = job["task"]["status"]
    if approve and status != "input_required":
        raise ValueError("No pending approval.")
    if not approve and status != "working":
        return job["task"]
    def preview(index):
        data = json.loads(local(job["inputs"][index]).read_text())
        if job["operation"] == "scan":
            return scan_reports(data)
        edit = apply_report(data, Path.cwd(), minimum_tier=config.apply_minimum_tier, review_memory=Path(config.review_memory))
        return {"changed": edit["changed"], "diffHash": hashlib.sha256(edit["diff"].encode()).hexdigest()}
    try:
        if approve:
            if [preview(i) for i in range(job["done"])] != job["results"]:
                raise ValueError("Preview changed")
            for path in job["inputs"]:
                data = json.loads(local(path).read_text())
                apply_report(data, Path.cwd(), False, config.apply_minimum_tier, Path(config.review_memory))
            return save(job, "completed")
        result = preview(job["done"])
        if "changed" in result and any(r["changed"] == result["changed"] for r in job["results"]):
            raise ValueError("Conflicting edits")
        job["results"].append(result)
        job["done"] += 1
        if job["done"] == len(job["inputs"]):
            status = "completed" if job["operation"] == "scan" else "input_required"
        return save(job, status)
    except (OSError, ValueError, KeyError, TypeError):
        return save(job, "failed")


def install(server, config):
    # SDK 2.x exposes task wire types but no high-level Tasks decorator.
    low = server._lowlevel_server
    capabilities = low.get_capabilities
    def advertise(*args, **kwargs):
        result = capabilities(*args, **kwargs)
        result.tasks = types.ServerTasksCapability.model_validate({"requests": {"tools": {"call": {}}}})
        return result
    low.get_capabilities = advertise
    hints = types.ToolAnnotations(readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False)

    @server.tool(annotations=hints, structured_output=True)
    def scan(inputs: list[str]) -> dict:
        """Queue local live scan files. Poll tasks/get to advance one input."""
        return {"task": create("scan", inputs)}

    @server.tool(annotations=hints, structured_output=True)
    def apply(inputs: list[str]) -> dict:
        """Queue verified diff previews. Writes require separate CLI approval."""
        return {"task": create("apply", inputs)}

    original = low.get_request_handler("tools/call").handler
    async def call(ctx, params):
        if params.task is not None and params.name in ("scan", "apply"):
            return types.CreateTaskResult(task=create(params.name, params.arguments["inputs"]))
        return await original(ctx, params)

    async def poll(ctx, params):
        return types.GetTaskResult.model_validate(advance(params.task_id, config()))

    async def result(ctx, params):
        job = json.loads(task_file(params.task_id).read_text())
        if job["task"]["status"] != "completed":
            raise ValueError("Task incomplete")
        return types.CallToolResult(content=[types.TextContent(type="text", text=json.dumps(job["results"]))])

    low.add_request_handler("tools/call", types.CallToolRequestParams, call)
    low.add_request_handler("tasks/get", types.GetTaskRequestParams, poll)
    low.add_request_handler("tasks/result", types.GetTaskPayloadRequestParams, result)
