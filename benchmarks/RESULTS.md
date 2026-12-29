# Offline locator-repair comparison

## Self-contained core lane (current source)

`npm run benchmark:core` runs 16 offline Chromium cases using only this repository. The rerun produced 11 correct repairs, 3 correct refusals, 2 missed repairs, 0 false passes, and 0 replay failures. The added cases cover counted and Unicode labels, a test ID alone, a stable test ID across changed label and scope, an open shadow root, and an iframe root. The two misses are the original no-prior-identity and label-plus-scope-changed cases without approved memory or stable test ID. The command exits nonzero on any false pass.

## Three-healer historical comparison

Ten synthetic click cases per healer. Each proposed locator is run on the same fresh fixture in offline Chromium. A deliberately broad assertion checks that a click updated the counter. A separate oracle checks which action actually ran.

| Healer | Correct repairs (7 possible) | Correct refusals (3 expected) | False passes | Missed repairs | Replay failures |
|---|---:|---:|---:|---:|---:|
| heal-mcp | 5 | 3 | 0 | 2 | 0 |
| AutoHeal | 2 | 0 | 0 | 0 | 8 |
| Healwright | 6 | 0 | 3 | 0 | 1 |

These outcomes are exclusive. A false pass means the broad assertion passed after the wrong click, or after any click in a case that requires refusal. A replay failure means a proposal failed to resolve or click, or the assertion failed. A missed repair is a refusal where the fixture has a valid target.

- **heal-mcp** missed the case without a known-good identity and the case where both the label and scope changed.
- **AutoHeal** made no false passes. Its offline heuristic frequently proposed a cart link for the cart-button cases. Those attempts failed at replay and are not counted as refusals.
- **Healwright** selected the demo login, the remaining bike light after the backpack was removed, and one of two equally plausible login buttons. All three clicks satisfied the broad assertion.

The fixtures are small and intentionally expose wrong-target passes. This measures the configurations below. It does not estimate production error rates or compare model-backed repair modes. Inputs follow each API: heal-mcp gets a prior identity where the case provides one, AutoHeal gets an intent and accessibility snapshot, and Healwright's heuristic gets the original selector and a structured snapshot of current buttons. The scoring oracle is withheld from all adapters.

## Reproduce

Use Node.js 22.18+ and a Python 3.11+ environment. In a separate AutoHeal checkout, build commit [`b551df0`](https://github.com/abhisheksrisaai/autoheal-qa/tree/b551df07a4dbdf4c28e24b832fa143e73a3457da) with `npm ci --ignore-scripts` and `npm run build`. Install [`healwright==0.1.0`](https://pypi.org/project/healwright/0.1.0/) in a separate Python environment. The comparison uses AutoHeal's real healer and locator resolver with its offline heuristic and a cold knowledge base per case. For Healwright it invokes `SelectorAnalyzer.analyze`, including its built-in fallback. The heal-mcp lane invokes the shared TypeScript engine with a scoped browser match check. Stdio interoperability is covered separately by the MCP integration suite.

```sh
npm ci
npx playwright install chromium --only-shell
AUTOHEAL_DIR=/absolute/path/to/autoheal-qa \
  HEALWRIGHT_PYTHON=/absolute/path/to/healwright-venv/bin/python \
  npm run benchmark
```

The command prints per-case results and fails if heal-mcp produces a false pass, fails to refuse any of the required-refusal cases, or repairs no positive case. `HEAL_BENCH_TIMEOUT_MS` overrides the click timeout.

## Browser benchmark v2

Run `HEAL_V2_OUTPUT=benchmarks/v2.json npm run benchmark:v2` and `python3 benchmarks/summarize.py benchmarks/v2.json` after installing Chromium and npm dependencies. Three deterministic label/order variants per category. Precision counts correct clicks among attempted actions. Recall uses fixable cases. Safe stops include six engine refusals and six blocked actions (hidden or disabled). Dashes indicate no denominator. These synthetic results do not predict field precision.

On current main, 33 of 42 fixable cases passed (78.6% recall), up from 25 of 42 in [0.3.0](https://github.com/abhisheksrisaai/HEAL-MCP/blob/v0.3.0/benchmarks/v2.json). Two iframe, three virtualized and three responsive cases now pass. All eight ran the expected action. The 54 scenarios, click oracle, scoring thresholds and refusal cases are unchanged.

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
