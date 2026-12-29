"""Read only HEAL attachments from local Playwright Test archives."""

import hashlib
import json
import re
from pathlib import Path
from zipfile import ZipFile


def reports(path: Path):
    remaining = 32 * 1024 * 1024
    with ZipFile(path) as archive:
        def read(name: str) -> bytes:
            nonlocal remaining
            entry = archive.getinfo(name)
            remaining -= entry.file_size
            if remaining < 0:
                raise ValueError("Trace evidence exceeds size limit")
            return archive.read(entry)

        for line in read("test.trace").splitlines():
            event = json.loads(line)
            if event.get("type") != "after":
                continue
            for attachment in event.get("attachments", []):
                if attachment.get("name") != "heal-mcp-locator-evidence":
                    continue
                key = attachment["sha1"]
                if not re.fullmatch("[0-9a-f]{40}", key):
                    raise ValueError("Invalid resource identifier")
                raw = read("resources/" + key)
                if hashlib.sha1(raw, usedforsecurity=False).hexdigest() != key:
                    raise ValueError("Mismatched trace attachment")
                yield json.loads(raw)
