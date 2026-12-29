# Platform expansion: implementation ledger

This ledger describes source changes after v0.2.0. It is not a release announcement. Phase 4 checkpoint a04ff60 passed [Linux CI](https://github.com/abhisheksrisaai/HEAL-MCP/actions/runs/52365189022). The release candidate is 0.3.0. A tag requires clean artifact checks.

## Phase 1

1. Implemented: passing-run fingerprints include derived ancestor and neighbor context, bounded history, recorded-identity recovery, enabled/visible state, structural position and viewport region. Extra attribute text is hashed.
2. Implemented: conservative semantic/context bipartite alignment over one capture, exposed as checkPage; shared-candidate conflicts block applicability. Unresolved graph components remain refused.
3. Implemented for capture: stable-signal summaries and preferredLocator select stable test IDs, semantic scope, reviewed neighborhood, then warning-only position. Integration into Phase 2 output remains part of that phase.
4. Implemented: opt-in page-wide fallback, captureTier=2, stricter threshold/margin enforced by fixture and engine.
5. Implemented: initial/midpoint/final observations, automatic hashed locator history, MCP temporal/history inputs, missing/timing/flaky/ambiguous diagnosis; timing and flaky evidence cannot produce proposals. Temporal classification uses presence/visibility/enabled observations; action-ready separately checks bounding-box stability.
6. Implemented: custom test-ID attribute in fixture capture and browser verification, validated in both configuration readers.
7. Implemented: bounded virtualization passes with scroll restoration, hashed frame/open-shadow container paths, typed closed_shadow_unobservable limitation. The traversal deadline limits extra passes; individual Playwright calls retain their own timeout.
8. Implemented: explicit caller-owned action/effect callback; only a true probe produces effect_verified.
9. Implemented: aggressiveness presets, wildcard selector/test-title-path/step exclusions, default verify/wait exclusions, per-check overrides.

## Phase 2

10. Implemented for unique JS/TS literal calls. Dry run defaults on, --write requires a verified report. History preferences guide the codemod. Complex scope chains require manual review.
11. Implemented pending inbox, explicit decisions, approved identity lookup and rejection checks in fixture and CLI/MCP. Approval never executes browser actions.
12. Implemented fixture-driven scan with JSON and human counts. The CLI consumes the fixture output, not arbitrary test programs.
13. Implemented opt-in CI template and fast-fail guide. Ruby YAML parse passed. No PR comment was posted.

Phase 2 gates passed. Playwright 44 → 45, Python 11 → 17, scoring 2 → 2, no skips. Typecheck, compilation and whitespace checks passed. Core 11 repairs / 3 refusals / 2 misses / 0 false passes. Phase 1 checkpoint 21232ce verified on GitHub.

## Phase 3

14–15. Implemented structured response models, annotations, three resources and the user prompt.
16. Implemented opt-in --batch durable scan/apply queues. Tested tasks/get and tasks/result, progress across process restart and separate CLI approval. Polling advances work. Concurrent pollers and atomic multi-file writes are unsupported.
17–18. Interactive tie input is advisory only. Tested headless refusal and legacy bidirectional Roots. SDK auto-mode may lack a back-channel, so launch-directory fallback applies. Interactive choices are not independently UX tested.
19. Loopback HTTP tools/list and proposal passed. Draft docs/server.json validated against 2025-12-11 official schema, not submitted.
20–21. HMAC-linked local audit, export, dashboard and quarantine trends implemented. Tamper test passed and Chromium rendering inspected. Requires private key retention and one writer per file.

Phase 2 pushed at 4eefb55. Phase 3 gates passed with Python 17 → 21, Playwright 45 → 45, scoring 2 → 2, no skips. Core 11/3/2/0, typecheck, compilation and whitespace checks clean. Initial tests exposed missing structured task handles, omitted null TTL and missing auto-mode Roots back-channel. Corrections verified on rerun.

## Phase 4

22. Implemented per-directory atlas and impact against scan preflight. Seeded DOM change verified. Attached selectors can still drift semantically.
23–24. Implemented unnamed, duplicate and aria divergence findings, optional masked PNG and supporting region. Screenshot attachment tested on sanitized data only.
25. Four driver recipes and shared validate command tested with sample payloads. No live third-party driver coverage.
26. Published reproducible 54-case action oracle and category results. 25 correct clicks, 12 safe stops (6 refusals, 6 blocked actions), 17 misses and zero false passes. Open-shadow hit testing improved after the first run. Virtualized and responsive cases missed conservatively.
27. Propose-only replay and feedback guide with two synthetic cart observations. One accepted and one missed, no field inference.

Phase 3 pushed at 295f743. Phase 4 gates passed. Playwright 45 → 49, Python 21 → 23, scoring 2 → 2, no skipped tests. Typecheck, compilation and diff checks passed. Core remains 11/3/2/0. Duplicate candidate IDs and rejected codemod replays now fail closed.
The observatory walkthrough (500 ms original timeout and 80 ms capture budget, raw milliseconds) measured class 500/199 ready, label 502/109 refused, surviving ID 501/163 ready, duplicate 501/118 refused, disabled 501/102 matched only, changed role 501/95 refused. These are different timeout policies.
Installed 0.2.0 reference median/p95 0.682/0.929 ms, expanded pre-bump wheel 0.805/0.970 ms over 40 warm proposals each with HTTP proxies pointed at port 1. Node-only PATH, CLI parity, tool listing, diagnosis, proposal and timing refusal passed. Static checks found no fetch, HTTP request or socket client APIs in the engine, server or worker. No added runtime dependencies.

## Gates

Phase 1 rerun: typecheck and Python compilation clean; Playwright 37 -> 44, Python 11 -> 11, scoring 2 -> 2, no skips. Core benchmark remains 11 repairs / 3 refusals / 2 misses / 0 false passes. No separate linter is configured. New gate coverage includes context graph conflicts, tier-2 capture and strictness, effect callback, custom test-ID verification, wildcard exclusions, recycled virtualization, and automatic temporal history over a local HTTP server.

The checkout was clean and HEAD, origin/main, and v0.2.0 all resolved to 45666d1428ce36347cc4e3dc8400a97a032e885c before edits.

The original 16-case benchmark was rerun: 11 correct repairs, 3 correct refusals, 2 missed repairs, zero false passes. Production history, field precision, and physical-device behavior remain unproven.

## Persistence contract

The in-memory return value retains the original selector and captured attributes for compatibility. Persisted Playwright JSON attachments hash the original selector and omit element IDs, placeholder, input type, tag, and page URL. Fingerprint files store role/name/scope/testId plus structural metadata and hashes of other text. No demo evidence is used as a replacement for a missing fingerprint.

## 0.3.0 artifact gate

Both distributions passed strict Twine checks and separate clean Python 3.11 installs. The wheel metadata matched README.md. With only Node on PATH, dead HTTP proxies and 40 warm proposal calls per install, the wheel measured 0.729/0.989 ms median/p95 and the source install measured 0.728/0.956 ms. Listing, diagnosis, refusal, proposal and CLI parity passed for each. The tag workflow now triggers Trusted Publishing and attaches the same build to GitHub after upload. These are local checks, not proof of publication.

## Post-0.3.0 recall checkpoint

Reran the unchanged 54-case baseline on 604913e. Its per-case JSON matched the published 25 repairs, 12 safe stops, 17 misses and zero false passes. Recovered two iframe, three virtualized and three responsive actions. The full suite and three additional runs produced identical case records (33/12/9/0). Three text edits, three translation scenarios and three scope moves lack sufficient independent identity evidence. Scoring thresholds and scenarios remain unchanged.

Playwright 49 → 56, Python 23 → 24, scoring 2 → 2. No skips. Core 11/3/2/0 and the offline comparison's HEAL-MCP lane 5/3/2/0 were unchanged. Typecheck, compilation, strict distribution checks, 24 installed-wheel Python tests and the Node-only MCP probe passed locally. This is a source checkpoint, with no PyPI version change.

## Stable identity checkpoint after 473df6c

The opt-in trustStableId path uses the last two matching known-good records for a unique DOM ID, with a role and a name or leaf scope check. Static edits refuse repairs that depend on the hash. Without history the original 54-case output still matches 473df6c byte for byte. With the same paired recording harness the previous engine repaired 33/42 and current source repaired 42/42. All nine gains were effect-verified. Both runs retained 12 safe stops and zero false passes. The first implementation blocked three responsive cases, fixed by rechecking the visible twin against the same recorded ID. The final full run and two repeats produced identical per-case results.

Local gates passed with Playwright 56 → 61, Python 24 → 26 and scoring 2 → 2, zero skips. Core 11/3/2/0 and HEAL-MCP comparison lane 5/3/2/0 unchanged. The synthetic shadow example reproduced. Typecheck, compilation, whitespace, strict wheel and sdist checks, 26 clean installed-wheel tests and the offline probe passed. No confidence thresholds changed. No publication requested. This evidence assumes application-stable IDs and does not prove real business behavior.
