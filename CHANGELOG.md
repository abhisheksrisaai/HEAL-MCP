# Changelog

## Unreleased

- Add opt-in stable DOM identity from two consistent recordings, live ID rechecks, additive MCP evidence fields and a paired browser benchmark. Keep the original no-history results separate.

- Verify offscreen iframe controls and remounted virtual rows with opt-in effect probes. Resolve exact CSS-hidden twins using live visibility. Carry visibility into edits and refuse static edits for virtual remounts.
- Raise the browser benchmark floor to 33 correct actions and 12 safe stops in 54 cases, with zero false passes required.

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
