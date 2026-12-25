# 🩹 HEAL-MCP

[![CI](https://github.com/abhisheksrisaai/HEAL-MCP/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/abhisheksrisaai/HEAL-MCP/actions/workflows/ci.yml) [![PyPI prerelease](https://img.shields.io/pypi/v/heal-mcp?include_prereleases)](https://pypi.org/project/heal-mcp/) [![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Review broken Playwright locators with evidence from the page. heal-mcp uses the intended element's role, accessible name, and scope to propose a replacement. It explains conflicting or missing evidence and refuses when it can't identify a unique target.

For example, two product rows can both contain an **Add to cart** button. Either click might make a cart-count assertion pass. The repair proposal includes the product scope so you can check that the test still selects the intended item.

## Quickstart

Requires Python 3.11+ and Node.js 22.18+. The stdio server runs locally and needs no model API key, npm install, or browser installation.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --pre heal-mcp==0.1.0a1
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

If the client cannot find Node.js, add `"env": { "HEAL_MCP_NODE": "/absolute/path/to/node" }` to the server entry. `HEAL_MCP_WORKER_TIMEOUT_SECONDS` overrides the five-second worker timeout.

## Try a repair

Call `propose_locator_repair` with the known-good target and current candidates:

```json
{
  "evidence": {
    "failure": "locator_missing",
    "knownTarget": { "role": "button", "name": "Add to cart", "scope": "Backpack" },
    "candidates": [
      { "id": "bike-add", "role": "button", "name": "Add to cart", "scope": "Bike light" },
      { "id": "backpack-add", "role": "button", "name": "Add to cart", "scope": "Backpack" }
    ]
  }
}
```

The tool proposes `backpack-add` and reports a scope conflict for `bike-add`. If a target is missing, ambiguous, or lacks evidence, it returns a reason for refusing. To check eligibility without providing candidates, call `diagnose_failure` with only `evidence.failure` and `evidence.knownTarget`.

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

After an attachment timeout, the fixture captures evidence in the configured scopes and attaches a JSON report. Pass `report.evidence` as the `evidence` argument to `propose_locator_repair`. Pass `root: frame` when diagnosing a locator inside an iframe.

`matched_in_browser` means the proposed scope and locator resolved uniquely and the element was visible at the time of the check. Run the original action and assertions to verify behavior. The fixture leaves edits and replay to the caller.

## Project resources

- [Benchmark results](benchmarks/RESULTS.md) compare repair accuracy, refusals, and false passes on local fixtures.
- [Contributing](CONTRIBUTING.md) covers the code layout, tests, and release workflow.
- [Changelog](CHANGELOG.md) and [GitHub releases](https://github.com/abhisheksrisaai/HEAL-MCP/releases) track shipped changes.
