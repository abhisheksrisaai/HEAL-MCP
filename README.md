# heal-mcp

Playwright locator repair for existing test suites. The deterministic engine compares a known-good element against candidate evidence and either proposes a scoped locator or returns a reason to refuse.

## Install the prerelease

Use Python 3.11+ and Node.js 22.18+ (Node.js 24 LTS recommended). Install the local `0.1.0a1` wheel in a virtual environment:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install dist/heal_mcp-0.1.0a1-py3-none-any.whl
```

To install the [published prerelease](https://pypi.org/project/heal-mcp/0.1.0a1/), use `.venv/bin/python -m pip install --pre heal-mcp==0.1.0a1`. The Python package includes the TypeScript engine and its Node worker. The server requires no browser installation, npm dependencies, or API key. The optional Playwright fixture is part of the TypeScript source checkout.

## Configure an MCP client

Use the installed command's absolute path in your client's stdio configuration. On Windows the virtual environment entry point is `Scripts/heal-mcp.exe`.

```json
{
  "mcpServers": {
    "heal-mcp": {
      "command": "/absolute/path/to/.venv/bin/heal-mcp"
    }
  }
}
```

If the client cannot find Node, add `"env": { "HEAL_MCP_NODE": "/absolute/path/to/node" }` to the server entry. The worker timeout defaults to five seconds and can be set with `HEAL_MCP_WORKER_TIMEOUT_SECONDS`.

`diagnose_failure` checks eligibility using `evidence.failure` and `evidence.knownTarget`. `propose_locator_repair` accepts the same fields plus `evidence.candidates`. For the latter, the `evidence` object in the Playwright attachment can be passed directly as the tool argument. Both tools return structured results. A proposal needs browser verification before it is used in a test.

## Run Phase 0

```sh
npm ci
npx playwright install chromium --only-shell
npm run test:baseline
```

The suite uses local fixture pages in offline Chromium. It requires no API keys or external site after setup. Each test checks that the fixture exhibits its labeled failure. A passing baseline does not mean a repair has been implemented.

## AutoHeal reuse

The baseline adapts eight cases and reuses the three fixture pages from [AutoHeal QA at b551df0](https://github.com/abhisheksrisaai/autoheal-qa/tree/b551df07a4dbdf4c28e24b832fa143e73a3457da/evals/heal-bench). The cases cover five locator changes, one ambiguous locator, one assertion mismatch, and one delayed element. Ambiguous evidence, assertion mismatches, and delays are separate from locator repairs.

## Run all checks

```sh
npm test
```

Phase 1 reuses the AutoHeal inventory fixture for a decoy test. Clicking either product passes the cart-count assertion. The test independently checks which product changed, including whether the other product was left alone.

The [TypeScript engine](src/heal_mcp/repair.ts) takes an explicit failure category and compares exact role, accessible name, and scope from the supplied evidence. It reports matches, conflicts, and missing fields per candidate. A proposal requires one full match and no plausible competitor with incomplete evidence. The scope is an identifier supplied by the caller. The fixture test resolves it to a specific product row. The engine treats each distinct candidate as a separate element and leaves live uniqueness checks to the Playwright adapter.

## Capture live evidence

Import `test` from `src/playwright.ts` in an opted-in suite and use `heal.checkLocator()` around a locator you want to diagnose:

```ts
const report = await heal.checkLocator({
  originalSelector: previousSelector,
  target: knownGoodTarget,
  scopeSelector: productRowSelector,
  scopeLabelSelector: productNameSelector,
  timeout: locatorCheckTimeoutMs,
});
```

The fixture checks whether the original locator attaches within the supplied timeout. If it does, it returns `null`. After a timeout, it captures the role and name matches in the configured scopes and attaches a JSON report to the test. Pass `root: frame` for work inside an iframe. `matched_in_browser` means the proposed scope and locator each resolved uniquely and the element was visible. This is a point-in-time lookup check. A delayed locator may still appear after the caller's timeout, and confirming test behavior requires running the original action and assertions.

The fixture leaves actions and edits to the caller. AutoHeal's retry guardrail remains an upstream check.

## Build and verify the package

From the source checkout, build the wheel and source archive and check their metadata:

```sh
python -m pip install build twine
python -m build
python -m twine check --strict dist/heal_mcp-0.1.0a1-py3-none-any.whl dist/heal_mcp-0.1.0a1.tar.gz
```

Install the wheel in a fresh virtual environment as shown above. Use that environment's Python to run the real-client smoke tests against the installed entry point:

```sh
.venv/bin/python -m unittest discover -s tests -p 'test_mcp.py' -v
```

## Compare healers

The [Phase 4 benchmark](benchmarks/RESULTS.md) replays proposed locators from heal-mcp, AutoHeal, and Healwright on identical local click fixtures. It scores the clicked target independently of the test's broad assertion, so a wrong click can be recorded as a false pass.

## Publish future versions

Register a GitHub Trusted Publisher in the [heal-mcp PyPI publisher settings](https://pypi.org/manage/project/heal-mcp/settings/publishing/). Set the owner to `abhisheksrisaai`, repository to `heal-mcp`, workflow to `publish.yml`, and environment to `pypi`.

Set the next package version in `pyproject.toml`, push a matching `v<version>` tag, then run **Publish to PyPI** for that tag. The workflow runs CI and checks the distribution metadata before publishing through OIDC. Version `0.1.0a1` is already on PyPI.
