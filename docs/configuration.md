# Configuration, audit, and approved memory

Place `.healmcp.json` in the working directory of the MCP server or set `HEAL_MCP_CONFIG` to an absolute path. The committed example shows all fields. The Python server validates every field and reports its name on invalid input. The Playwright fixture reads threshold, margin, includeHidden, and locatorTimeoutMs from the same file. An explicit `checkLocator` timeout or includeHidden option takes precedence.

| Field | Default | Purpose |
|---|---:|---|
| `threshold` | 0.85 | Minimum deterministic candidate score |
| `margin` | 0.15 | Minimum score lead over runner-up |
| `includeHidden` | true | Include hidden elements in captured evidence |
| `locatorTimeoutMs` | 2000 | Playwright attachment wait |
| `workerTimeoutSeconds` | 5 | Per-call Node worker deadline |
| `auditLog` | null | Optional append-only local JSONL path |
| `knowledgeBase` | null | Optional approved-locator JSONL path |
| `memoryTtlDays` | 30 | Lifetime of explicitly approved memory |

`HEAL_MCP_NODE` selects a Node executable. `HEAL_MCP_WORKER_TIMEOUT_SECONDS`, `HEAL_MCP_AUDIT_LOG`, and `HEAL_MCP_KNOWLEDGE_BASE` override their corresponding config values.

The audit log is off by default. When enabled it records request ID, proposal/refusal, tier, confidence, latency, and the allowed identity fields (role, name, scope, testId). It excludes candidate IDs, other attributes, and page content. Protect this local file if names or scopes are sensitive.

After independently checking a proposed locator, mark it:

```sh
heal-mcp feedback --log .healmcp-audit.jsonl --request-id REQUEST_ID \
  --verdict accepted --knowledge-base .healmcp-memory.jsonl
```

`rejected` is a wrong proposal; `missed` marks a refusal where a valid repair existed. The response computes precision from accepted and rejected proposals and recall from accepted proposals and marked misses. Unlabeled cases are excluded, so these figures are not an unbiased production accuracy estimate.

An accepted proposal writes its safe candidate fingerprint and locator only when the knowledge-base path is set. On a future request without a known target, the server can use one unexpired exact fingerprint match as the prior identity. It still scores all current candidates and only returns a `proposed` tier; any action requires fresh browser verification. A poisoned or stale approved entry can still encode the wrong intent. Entries expire after `memoryTtlDays`; delete the local file to revoke them immediately. Do not commit a personal knowledge base by default.
