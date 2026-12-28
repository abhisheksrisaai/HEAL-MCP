# Platform expansion: implementation ledger

This ledger describes source changes after v0.2.0. It is not a release announcement. The version and changelog remain unchanged, and no release tag is authorized until every platform gate passes.

## Phase 1

1. Partial: passing-run fingerprint recording, bounded history, prior-identity recovery, enabled/visible state, structural position and viewport quadrant. Extra attribute text is hashed to honor the persisted-text restriction. Neighbor context and derived ancestor recording are pending.
2. Partial: a deterministic page matcher returns independent per-locator proposals and explicitly reports shared-candidate conflicts. Global tree alignment and fixture integration are pending.
3. Partial: deterministic field stability summaries are available. History-based generation and codemod integration are pending.
4. Pending: whole-page capture fallback and higher tier-2 threshold.
5. Partial: attachment observations at start, midpoint, and timeout; additive MCP temporal/history inputs; missing/timing/flaky/ambiguous diagnosis; temporal timing evidence cannot produce locator proposals. Bounding-box temporal history and automatic audit-history lookup are pending.
6. Implemented: custom test-ID attribute in fixture capture and browser verification, validated in both configuration readers.
7. Pending: bounded virtualization traversal, container paths, and typed closed-root limitations. Existing Playwright locators still pierce open roots.
8. Pending: caller-controlled post-action effect verification.
9. Partial: per-check aggressiveness presets, selector exclusions, and default exclusion of verify/wait steps. Test/describe/step exclusion patterns are pending.

## Phases 2–4

Items 10–27 are pending. Existing v0.2.0 features are not counted as new platform implementations.

## Gates

The checkout was clean and HEAD, origin/main, and v0.2.0 all resolved to 45666d1428ce36347cc4e3dc8400a97a032e885c before edits.

The original 16-case benchmark was rerun: 11 correct repairs, 3 correct refusals, 2 missed repairs, zero false passes. The new 50+ case benchmark, fresh-wheel verification, offline proof, manual non-benchmark trial, and new latency measurements remain pending. Production history, field precision, and physical-device behavior remain unproven.

## Persistence contract

The in-memory return value retains the original selector and captured attributes for compatibility. Persisted Playwright JSON attachments hash the original selector and omit element IDs, placeholder, input type, tag, and page URL. Fingerprint files store role/name/scope/testId plus structural metadata and hashes of other text. No demo evidence is used as a replacement for a missing fingerprint.
