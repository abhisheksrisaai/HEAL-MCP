# Changelog

## [0.5.2](https://github.com/abhisheksrisaai/HEAL-MCP/releases/tag/v0.5.2)

- Browser verification treats a matching wrapper and its nested title section as one region. Sibling regions with the same label still refuse with `scope_not_unique`.
- New fingerprint recordings and live scope labels collapse runs of whitespace to a single space. Existing recordings remain untouched.

## [0.5.1](https://github.com/abhisheksrisaai/HEAL-MCP/releases/tag/v0.5.1)

- Actionability checks now sample a bounded click-point grid and scroll fully off-screen controls into view before stability checks, expose the verified click position to effect callbacks, and refuse position-dependent repairs in the static codemod.
- Silent selector retargeting detection: when a recorded selector still resolves but now points at a control whose role, name, scope, test ID, or trusted stable ID differs from the recording, `checkLocator` returns a `selector_retargeted` report instead of passing silently. Detection is report-only and requires prior recordings.

## [0.5.0](https://github.com/abhisheksrisaai/HEAL-MCP/releases/tag/v0.5.0)

- Fixed recorded-ID recovery when unrelated controls have no DOM ID. Unobserved and duplicate IDs remain uncertain. Equivalent string and single-level array scopes now agree across recordings.
- Added anchor diagnostics and the active healing mode to fixture reports, plus a browser regression against Vue TodoMVC.
- Bundled the TypeScript Playwright fixture with the Python distribution. Run `heal-mcp init` to copy it without overwriting existing files.
- Added offline `heal-mcp trace trace.zip` rescoring for traces containing HEAL evidence attachments.

## [0.4.0](https://github.com/abhisheksrisaai/HEAL-MCP/releases/tag/v0.4.0)

### Locator repair

- Added opt-in `trustStableId` for applications with persistent DOM IDs. Two consistent, visible and enabled recordings can corroborate a renamed or moved control. The live check requires the same unique ID, unchanged role and either the prior name or innermost scope.
- Added optional `stableIdHistory` and `domIdHash` fields to evidence v1. The default 0.85 confidence threshold and 0.15 margin are unchanged.
- Added parent-frame obstruction checks, virtual row remount verification and live visibility checks for exact responsive duplicates. Generated edits retain visibility filters. Static edits refuse repairs that require remounting or a live ID hash check.

### Verification and upgrade

- In 54 synthetic browser cases, 33 of 42 fixable controls were recovered without history, up from 25 in 0.3.0. With recorded IDs, all 42 were recovered. Both runs had 12 safe stops and zero false passes. These results do not measure production accuracy.
- Upgrade the Python package and the separate Playwright fixture checkout together. Existing payloads work without ID recording. Only enable recording for IDs that consistently identify the same operation.

## [0.3.0](https://github.com/abhisheksrisaai/HEAL-MCP/releases/tag/v0.3.0)

- Record scoped fingerprints and compare page-wide assignments, with temporal refusals, optional whole-page fallback, bounded virtualization and explicit effect probes.
- Review proposals in a local inbox, preview verified JS/TS edits and scan instrumented pages without replaying test actions.
- Add typed MCP results, resources, a repair prompt, optional local batch tasks and a loopback HTTP transport.
- Sign local audit entries, export reviewed outcomes and render an offline HTML dashboard.
- Compare preflight captures against recorded fingerprints, flag accessibility issues and optionally attach masked scope screenshots.
- Add driver recipes and validation, a synthetic shadow evaluation and a 54-case browser benchmark with 25 correct actions, 12 safe stops, 17 misses and zero false passes.
- Keep stdio, evidence v1, CLI compatibility and the existing runtime dependencies. The Playwright fixture still requires a source checkout.

## [0.2.0](https://github.com/abhisheksrisaai/HEAL-MCP/releases/tag/v0.2.0)

- Added deterministic normalized scoring, confidence and margin checks, optional stable attributes, and scope chains.
- Expanded Playwright evidence capture to all scoped interactive elements and added browser verification tiers.
- Added project configuration, evidence schema versioning, a persistent worker, local audit and feedback, CLI commands, and optional expiring approved memory.
- Added a self-contained 16-case browser benchmark, controlled experiment, integration guides, and installed-package tests.
- Added a short backpack-versus-bike-light browser demo GIF to the README.
- Improved the installation guide, contributor documentation, and GitHub branding.

## [0.1.0a1](https://github.com/abhisheksrisaai/HEAL-MCP/releases/tag/v0.1.0a1)

- Added the `diagnose_failure` and `propose_locator_repair` stdio MCP tools.
- Added a Playwright fixture for capturing evidence and checking candidate locators in the browser.
- Added an offline benchmark that checks the clicked element independently of the test assertion.
