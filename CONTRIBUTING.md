# Contributing to heal-mcp

Use Python 3.11+ and Node.js 22.18+. Start from the repository root:

```sh
npm ci
npx playwright install chromium --only-shell
npm run typecheck
npm test

python3 -m venv .venv
.venv/bin/python -m pip install .
.venv/bin/python -m unittest discover -s tests -p 'test_mcp.py' -v
```

On Linux, add `--with-deps` to the Playwright installation command if the required browser libraries are missing. The test suite uses offline fixtures. For the three-healer comparison, follow [the benchmark instructions](benchmarks/RESULTS.md).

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

For a new release, update the version in `pyproject.toml` and the changelog, then push the matching `v<version>` tag. In GitHub Actions, run **Publish to PyPI** for that tag. The workflow reruns CI and uses the `pypi` Trusted Publisher environment. The already published `0.1.0a1` files are immutable.
