# 🩹 HEAL-MCP

[![CI](https://github.com/abhisheksrisaai/HEAL-MCP/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/abhisheksrisaai/HEAL-MCP/actions/workflows/ci.yml) [![PyPI](https://img.shields.io/pypi/v/heal-mcp)](https://pypi.org/project/heal-mcp/) [![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Review broken Playwright locators with evidence from the page. HEAL-MCP scores normalized role, accessible name, scope, and optional stable attributes. It explains each candidate's score and missing or conflicting fields, and refuses when it cannot identify a unique target.

For example, two product rows can both contain an **Add to cart** button. Either click might make a cart-count assertion pass. The repair proposal includes the product scope so you can check that the test still selects the intended item.

![HEAL-MCP rejects the bike-light decoy and verifies the backpack button in the browser.](https://raw.githubusercontent.com/abhisheksrisaai/HEAL-MCP/main/docs/assets/backpack-decoy.gif)

## What changed in 0.5.2

When a heading sits inside a nested title section and its button sits in the surrounding section, the Playwright fixture now checks the outermost matching region. Sibling regions with the same label still block verification. Newly captured scope labels use single spaces so indentation and line breaks stay out of evidence. Scoring thresholds are unchanged.

## What changed in 0.5.1

A selector can still resolve after a refactor and point to the wrong button. With a prior recording, `checkLocator` and `heal.scan` now report `selector_retargeted` when the observed identity changes. Assert on the classification to fail CI. The fixture never proposes a replacement for this finding.

For off-screen targets, `checkLocator` scrolls before checking stability. If the center is covered, it tests alternate click positions. Fully covered controls stay blocked. See the [integration guide](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.5.1/docs/integration.md) for the callback and reporting examples.

**Upgrading an existing fixture?** After upgrading the Python package, run `heal-mcp init --directory heal-upgrade` and review the changes against your current `healmcp-setup/fixture` directory. The installer preserves existing files.

## What changed in 0.5.0

Recorded stable DOM identity now works through the Playwright fixture on real apps, not only in the synthetic benchmark: fixture scoring no longer gives ID-less competitors hypothetical credit for the recorded ID, recordings compare normalized identities across scope representations, and reports expose anchor diagnostics (`anchor`, `anchorReason`, `healMode`, matching settings). On the pinned Vue TodoMVC regression trial, recall with recorded IDs rises from 1/3 to 2/3 repairable cases with zero false passes; simultaneous label-and-scope changes without a stable ID remain safely refused. The Playwright fixture is now bundled in the Python distribution (`heal-mcp init` vendors it into your project), and `heal-mcp trace <trace.zip>` replays captured HEAL evidence from Playwright traces offline. Benchmarks are preserved: core 11 repairs / 3 refusals / 2 misses / 0 false passes; v2 33 repairs without recorded IDs and 42 with them, 0 false passes. Confidence thresholds (0.85 / 0.15) are unchanged and no new runtime dependencies were added.

## What changed in 0.4.0

HEAL-MCP can now follow a control through a label or scope change when your app gives it a persistent DOM ID. Opt in with `trustStableId: true` and record two known-good runs using `record: true`. For later checks, keep `trustStableId` enabled and omit `record`. The fixture rechecks the unique ID, role and either the name or innermost scope. Leave this option off for generated IDs or IDs reused for different operations.

Browser verification also handles offscreen iframe targets, remounted virtual rows and duplicate controls hidden by responsive layouts. The [setup guide](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/reliability.md) covers when each check applies.

## Quickstart

Requires Python 3.11+ and Node.js 22.18+. The stdio server runs locally and needs no model API key, npm install, or browser installation.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install heal-mcp
```

To upgrade an existing environment, run `python -m pip install --upgrade heal-mcp`. The Playwright fixture is bundled with the installed package; run `heal-mcp init` to copy it into your project.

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

With the development build installed, run `heal-mcp init` in your Playwright project. It copies the fixture and matching engine into `healmcp-setup/fixture/`. Keep your project's own `@playwright/test` installation. From `tests/example.spec.ts`, import `{ test }` from `../healmcp-setup/fixture/playwright`. See the [integration example](docs/integration.md) for a complete test.

```ts
const report = await heal.checkLocator({
  originalSelector: previousSelector,
  target: knownGoodTarget,
  scopeSelector: productRowSelector,
  scopeLabelSelector: productNameSelector,
  timeout: locatorCheckTimeoutMs,
});
```

Inspect `anchor`, `anchorReason`, `healMode` and `matchingConfig` in the report. An engaged anchor means the prior recordings qualified. The current control still has to pass scoring and verification. In the [Vue TodoMVC trial](trials/README.md), two recordings recovered a relabeled button alongside ID-less filter links. Simultaneous label and scope changes still refused.

- Run `heal-mcp trace trace.zip` to rescore HEAL attachments offline. Replay never grants a browser verification tier.
- Preview a verified edit with `heal-mcp apply --evidence report.json`. Only `--write` modifies files. Repairs that depend on a live ID hash require manual review.
- See [selector scans and approval](docs/actions.md) and [audit reports](docs/platform.md) for CI and local review.

After an attachment timeout, the fixture enumerates all interactive candidates in the configured scopes, reads their accessibility snapshots, and attaches a JSON report. Pass `report.evidence` as the `evidence` argument to `propose_locator_repair`. Pass `root: frame` when diagnosing a locator inside an iframe.

`proposed` means only the scorer ran. `matched_in_browser` means a unique visible locator resolved. `action_ready` additionally means it was enabled, its bounding box stayed stable, and a click point was unobscured at the time of the check. For partially covered controls, [use the verified position](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.5.1/docs/integration.md#partially-covered-controls). Run the original action and assertions to verify behavior. Only an explicit caller-provided `verifyEffect` callback can return a successful post-action check and upgrade the result to `effect_verified`. The fixture leaves edits and replay to the caller.

A recorded selector can also fail silently: it still resolves, but now points at a different control (for example after a class or label refactor retargets it). When recordings exist, `checkLocator` compares the live role, name, scope, and test ID against the latest recording (plus the trusted stable ID when `trustStableId` is on) and returns a `selector_retargeted` report instead of passing. Detection is report-only: assert on `report?.classification` if a green-but-wrong test is unacceptable in your suite.

See the [integration example](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/integration.md), [manual evidence recipe](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/manual-evidence.md), [configuration and feedback guide](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/configuration.md), and [GitHub Actions artifact pattern](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/ci.md). Audit logging and approved-repair memory are optional and local. An accepted memory entry expires and still yields only a proposal requiring live browser verification.

## Reproducible accuracy check

Run `npm ci && npx playwright install chromium --only-shell && npm run benchmark:core`. The core benchmark needs no other healer checkout and fails on any false pass.

| Version | Cases | Correct repairs | Correct refusals | False passes | Missed repairs |
|---|---:|---:|---:|---:|---:|
| 0.1.0a1, historical comparison lane | 10 | 5 | 3 | 0 | 2 |
| 0.2.0, core lane | 16 | 11 | 3 | 0 | 2 |
| 0.3.0, core lane | 16 | 11 | 3 | 0 | 2 |
| 0.4.0, core lane | 16 | 11 | 3 | 0 | 2 |

The 16-case lane includes shadow DOM, an iframe root, duplicate names, counted and Unicode labels, test ID recovery, and changed label plus scope. The two misses remain a missing prior identity without approved memory and a simultaneous label and scope change without a stable test ID. These small local fixtures measure the listed cases, not production error rates.

## Project resources

- [Benchmark results](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/benchmarks/RESULTS.md) compare repair accuracy, refusals, and false passes on local fixtures.
- [Contributing](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/CONTRIBUTING.md) covers the code layout, tests, and release workflow.
- [Changelog](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/CHANGELOG.md) and [GitHub releases](https://github.com/abhisheksrisaai/HEAL-MCP/releases) track shipped changes.

## Browser benchmark v2

The benchmark runs the same 54 scenarios twice. The original run has no ID history. The paired run gives the fixture two prior recordings for controls with persistent DOM IDs. It keeps the existing test-ID and ID-rename cases independent of that history. Synthetic results measure which control was clicked.

| Evidence | Repairs / 42 | Recall | Safe stops | Misses | False passes |
|---|---:|---:|---:|---:|---:|
| 0.4.0 without recorded IDs | 33 | 78.6% | 12 | 9 | 0 |
| Recorded, previous engine (473df6c) | 33 | 78.6% | 12 | 9 | 0 |
| 0.4.0 with recorded IDs | 42 | 100% | 12 | 0 | 0 |

All nine gains required prior evidence. For the recorded run, see [stable ID setup](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/reliability.md#record-a-stable-dom-id-for-label-or-scope-changes). Use this only when the application guarantees persistent IDs. The table by category below covers the original evidence.

Run `HEAL_V2_OUTPUT=benchmarks/v2.json HEAL_RECORDED_OUTPUT=benchmarks/v2-recorded.json npm run benchmark:v2` and `python3 benchmarks/summarize.py benchmarks/v2.json` after installing Chromium and npm dependencies. Three deterministic label/order variants per category. Precision counts correct clicks among attempted actions. Recall uses fixable cases. Safe stops include six engine refusals and six blocked actions (hidden or disabled). Dashes indicate no denominator. These synthetic results do not predict field precision.

In 0.4.0 without ID history, 33 of 42 fixable cases passed (78.6% recall), up from 25 of 42 in [0.3.0](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.3.0/benchmarks/v2.json). Two iframe, three virtualized and three responsive cases now pass. All eight ran the expected action. The 54 scenarios, click oracle, scoring thresholds and refusal cases are unchanged.

| Category | Repairs | Safe stops | Misses | False passes | Precision | Recall | Miss rate |
|---|---:|---:|---:|---:|---:|---:|---:|
| aria-divergence | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| class-rename | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| counted | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| disabled | 0 | 3 | 0 | 0 | — | — | — |
| duplicates | 0 | 3 | 0 | 0 | — | — | — |
| hidden | 0 | 3 | 0 | 0 | — | — | — |
| id-rename | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| iframe | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| responsive | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| role-change | 0 | 3 | 0 | 0 | — | — | — |
| scope-move | 0 | 0 | 3 | 0 | — | 0.0% | 100.0% |
| shadow | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| testid-only | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| testid-survivor | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| text-edit | 0 | 0 | 3 | 0 | — | 0.0% | 100.0% |
| translation | 0 | 0 | 3 | 0 | — | 0.0% | 100.0% |
| unicode | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| virtualized | 3 | 0 | 0 | 0 | 100.0% | 100.0% | 0.0% |
| Total | 33 | 12 | 9 | 0 | 100.0% | 78.6% | 21.4% |

See the [reliability guide](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/reliability.md), [review and scans](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/actions.md), [MCP and reports](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/platform.md), and [adapters and field evaluation](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.4.0/docs/adapters.md).
