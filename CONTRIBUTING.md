# Contributing to HEAL-MCP

Use Python 3.11+ and Node.js 22.18+. Start from the repository root:

```sh
npm ci
npx playwright install chromium --only-shell
npm run typecheck
npm test

python3 -m venv .venv
.venv/bin/python -m pip install .
.venv/bin/python -m unittest discover -s tests -p 'test_*.py' -v
```

On Linux, add `--with-deps` to the Playwright installation command if the required browser libraries are missing. The test suite uses offline fixtures. Run `npm run benchmark:core` for the self-contained accuracy check. For the three-healer comparison, follow [the benchmark instructions](benchmarks/RESULTS.md).

To regenerate the README demo, run `node scripts/record-demo.mjs /tmp/heal-mcp-demo-frames`, then use a Python environment with Pillow installed to run `python scripts/encode-demo.py /tmp/heal-mcp-demo-frames docs/assets/backpack-decoy.gif`. Pillow is only a development tool.

| Path | Responsibility |
| --- | --- |
| `src/heal_mcp/` | Python stdio server, Node worker, and shared TypeScript repair engine |
| `src/playwright.ts` | Opt-in capture and browser verification fixture |
| `tests/` | Engine, browser integration, and installed MCP client tests |
| `benchmarks/` | Labeled scenarios, scoring tests, and comparator adapters |

When changing repair rules, include an example of the intended match and a nearby case that should be refused. Reuse the shared engine when changing behavior used by both the fixture and the server. Keep the browser's action outcome separate from the engine's proposal.

The baseline reuses local fixtures from [AutoHeal QA at `b551df0`](https://github.com/abhisheksrisaai/autoheal-qa/tree/b551df07a4dbdf4c28e24b832fa143e73a3457da/evals/heal-bench).

## Release checks

```sh
.venv/bin/python -m pip install build twine
.venv/bin/python -m build
.venv/bin/python -m twine check --strict dist/*
```

Use an empty output directory when checking a new release so the metadata check covers only the new files. Install the wheel in a fresh virtual environment and rerun the MCP client tests against that environment's installed command.

For a new release, update the version in `pyproject.toml` and the changelog, then push the matching `v<version>` tag. The tag push triggers **Publish to PyPI**. Use manual dispatch for recovery only after confirming no files were published. The workflow reruns CI and uses the `pypi` Trusted Publisher environment. Published files are immutable.
