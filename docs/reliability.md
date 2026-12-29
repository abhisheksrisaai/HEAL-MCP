# Reliability capture

Passing instrumented steps can opt in to `record: true`. Record mode writes bounded history under `.heal/fingerprints/` (override `fingerprintDirectory`). It records accessible identity, derived ancestor labels, neighboring control names, structural position, visibility, enabled state, and viewport region. Other attribute and visible-text values are hashed before storage. Recovery reads recorded identity before considering a supplied target. A missing baseline never falls back to synthetic evidence.

`heal.checkPage(options[])` captures one root and aligns all recorded identities against the current candidate graph. Semantic matching remains mandatory. Ancestor and neighbor context can eliminate ambiguous edges, and shared-candidate assignments appear in `conflicts`; `applicable` is false for conflicting assignments. No caller may apply a conflicting graph. This conservative alignment deliberately leaves unresolved components refused.

`tier2: true` enables page-wide capture after scoped refusal. Tier-2 candidates are marked in evidence and require at least threshold 0.98 and margin 0.25, including when passed through the MCP engine. This is a local DOM capture, never an external discovery service.

`virtualizedSelector` selects scroll containers. Capture traverses at most `scrollSteps` (default 5) and a `scrollTimeoutMs` traversal deadline (default 500 ms), then restores scroll positions. The deadline limits additional passes; individual Playwright operations still use Playwright's timeout. Distinct identities stay separate. In a single CSS scroll container, repeated observations across consecutive passes can be linked by a unique DOM ID, the same content-relative position and the same observed identity. The raw ID and position stay out of reports. With an explicit effect callback the fixture can return to the observed position, recheck the mounted control and restore scrolling in a finally block. A requiresRemount report cannot be applied as a static edit. Container metadata includes hashed frame URLs and open-shadow host tags. Closed roots are not detectable through normal DOM enumeration: every report includes `closed_shadow_unobservable` rather than claiming complete coverage.

`verifyEffect` is an explicit caller opt-in callback. After action-ready verification, the callback receives the locator and owns both the action and expected-effect check. Only a true result produces `effect_verified`. For a control whose accessible name changes, query the new name from the page inside the callback. HEAL-MCP itself never clicks.

`auditLog` / `HEAL_MCP_AUDIT_LOG` enables local hashed locator outcomes. The fixture automatically loads recent outcomes, samples initial/midpoint/final state, and refuses flapping or timing evidence. `noHealSelectors`, `noHealTests`, and `noHealSteps` accept anchored wildcard patterns (`*`). Verify/wait checks remain excluded unless `allowObservationHealing` is true.

`preferredLocator(history)` deterministically prefers stable test IDs, then stable role/name/scope, then reviewed neighborhood context. Position-only suggestions carry a warning and are not automatically applied. These stability observations are not evidence of real-world drift accuracy.


## Live browser checks on main after 0.3.0

- For a child frame with an effect callback, the fixture scrolls the control into view and runs Playwright's trial action to check whether the parent document blocks it. The callback still owns the real action.
- A full-score role/name/scope tie without test IDs can be resolved when exactly one twin is visible and every other twin is suppressed by CSS display:none. Explicit hidden attributes, disabled controls and offscreen controls do not qualify as evidence of a responsive variant. All candidates remain in the report. A visibleOnly decision rechecks the captured node and keeps the visibility filter in generated code. Replaying the evidence through MCP alone still refuses the tie.
- Multiple matching visible controls, unrelated label replacements and missing scope identities still require additional evidence. Use a stable test ID from a known-good run. A visible twin is not proof of business equivalence, and DOM ID reuse at an identical offset can be ambiguous. Test the intended effect independently.
