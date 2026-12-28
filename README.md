# 🩹 HEAL-MCP

[![CI](https://github.com/abhisheksrisaai/HEAL-MCP/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/abhisheksrisaai/HEAL-MCP/actions/workflows/ci.yml) [![PyPI](https://img.shields.io/pypi/v/heal-mcp)](https://pypi.org/project/heal-mcp/) [![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Review broken Playwright locators with evidence from the page. HEAL-MCP scores normalized role, accessible name, scope, and optional stable attributes. It explains each candidate's score and missing or conflicting fields, and refuses when it cannot identify a unique target.

For example, two product rows can both contain an **Add to cart** button. Either click might make a cart-count assertion pass. The repair proposal includes the product scope so you can check that the test still selects the intended item.

![HEAL-MCP rejects the bike-light decoy and verifies the backpack button in the browser.](https://raw.githubusercontent.com/abhisheksrisaai/HEAL-MCP/main/docs/assets/backpack-decoy.gif)

## Quickstart

Requires Python 3.11+ and Node.js 22.18+. The stdio server runs locally and needs no model API key, npm install, or browser installation.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install heal-mcp
```

Add the installed command to your MCP client's stdio configuration. Use an absolute path. On Windows the entry point is `.venv\Scripts\heal-mcp.exe`.

```json
{
  "mcpServers": {
    "heal-mcp": {
      "command": "/absolute/path/to/.venv/bin/heal-mcp"
    }
  }
}
```

If the client cannot find Node.js, add `"env": { "HEAL_MCP_NODE": "/absolute/path/to/node" }` to the server entry. The Node worker stays alive for the MCP session; `HEAL_MCP_WORKER_TIMEOUT_SECONDS` overrides the five-second per-call deadline.

## Try a repair

Call `propose_locator_repair` with the known-good target and current candidates:

```json
{
  "evidence": {
    "evidenceVersion": 1,
    "failure": "locator_missing",
    "knownTarget": { "role": "button", "name": "Add to cart", "scope": "Backpack" },
    "candidates": [
      { "id": "bike-add", "role": "button", "name": "Add to cart", "scope": "Bike light" },
      { "id": "backpack-add", "role": "button", "name": "Add to cart", "scope": "Backpack" }
    ]
  }
}
```

The tool proposes `backpack-add` at tier `proposed` and reports a scope conflict for `bike-add`. If a target is missing, ambiguous, weakly scored, or lacks evidence, it returns a reason for refusing. To check eligibility without providing candidates, call `diagnose_failure` with only `evidence.failure` and `evidence.knownTarget`.

Matching is deterministic. Text is normalized with Unicode NFKC, lowercase, punctuation removal, and whitespace collapse. The default threshold is 0.85 and the lead over the runner-up must be at least 0.15. A unique exact test ID has the highest weight; role, name, and scope are the normal semantic identity. Missing candidate fields remain uncertain unless the caller explicitly marks a field as observed absent. A stable test ID can survive changed label and scope text when the role still agrees. The engine never uses an LLM to choose an element.

The existing refusal reasons retain their meanings: `unsupported_failure`, `insufficient_evidence`, `no_matching_target`, and `ambiguous_target`. `low_confidence` and `insufficient_margin` identify scored refusals. Assertion mismatches and timing failures are still refused.

The same structured outputs are available without an MCP client:

```sh
heal-mcp diagnose --evidence failure.json
heal-mcp propose --evidence failure.json
heal-mcp init --directory /path/to/test-project
```

`init` creates an example config and Claude Code, Cursor, VS Code, and Playwright import snippets under `healmcp-setup/`. It skips existing files. Review the paths in those snippets before using them.

## Capture evidence in Playwright

The optional fixture lives in the [TypeScript source checkout](src/playwright.ts). Import its `test` export to use `heal.checkLocator()`:

```ts
const report = await heal.checkLocator({
  originalSelector: previousSelector,
  target: knownGoodTarget,
  scopeSelector: productRowSelector,
  scopeLabelSelector: productNameSelector,
  timeout: locatorCheckTimeoutMs,
});
```

After an attachment timeout, the fixture enumerates all interactive candidates in the configured scopes, reads their accessibility snapshots, and attaches a JSON report. Pass `report.evidence` as the `evidence` argument to `propose_locator_repair`. Pass `root: frame` when diagnosing a locator inside an iframe.

`proposed` means only the scorer ran. `matched_in_browser` means a unique visible locator resolved. `action_ready` additionally means it was enabled, its bounding box stayed stable, and its center was unobscured at the time of the check. Run the original action and assertions to verify behavior. The fixture leaves edits and replay to the caller.

See the [integration example](docs/integration.md), [manual evidence recipe](docs/manual-evidence.md), [configuration and feedback guide](docs/configuration.md), and [GitHub Actions artifact pattern](docs/ci.md). Audit logging and approved-repair memory are optional and local. An accepted memory entry expires and still yields only a proposal requiring live browser verification.

## Reproducible accuracy check

Run `npm ci && npx playwright install chromium --only-shell && npm run benchmark:core`. The core benchmark needs no other healer checkout and fails on any false pass.

| Version | Cases | Correct repairs | Correct refusals | False passes | Missed repairs |
|---|---:|---:|---:|---:|---:|
| 0.1.0a1, historical comparison lane | 10 | 5 | 3 | 0 | 2 |
| 0.2.0, core lane | 16 | 11 | 3 | 0 | 2 |

The 16-case lane includes shadow DOM, an iframe root, duplicate names, counted and Unicode labels, test ID recovery, and changed label plus scope. The two misses remain a missing prior identity without approved memory and a simultaneous label and scope change without a stable test ID. These small local fixtures measure the listed cases, not production error rates.

## Project resources

- [Benchmark results](benchmarks/RESULTS.md) compare repair accuracy, refusals, and false passes on local fixtures.
- [Contributing](CONTRIBUTING.md) covers the code layout, tests, and release workflow.
- [Changelog](CHANGELOG.md) and [GitHub releases](https://github.com/abhisheksrisaai/HEAL-MCP/releases) track shipped changes.
