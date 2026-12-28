# Supplying evidence from another test runner

Puppeteer, Testing Library, and browser automation tools can call the MCP tool or `heal-mcp propose --evidence failure.json`. Supply only the failure category, a known-good target identity, and observed candidates from the current page:

```json
{
  "evidenceVersion": "1.0",
  "failure": "locator_missing",
  "knownTarget": {
    "role": "button",
    "name": "Add to cart",
    "scope": ["Products", "Backpack"],
    "testId": "backpack-add"
  },
  "candidates": [
    { "id": "bike", "role": "button", "name": "Add to cart", "scope": "Bike light", "testId": "bike-add" },
    { "id": "bag", "role": "button", "name": "Add to cart (2)", "scope": "Backpack", "testId": "backpack-add" }
  ]
}
```

Candidate `id` is a caller-local identifier. Capture every interactive candidate in the relevant scope, including decoys and candidates with incomplete attributes. Do not prefilter to matching names; that would hide ambiguity. Optional identity fields are `testId`, `elementId`, `tag`, `inputType`, and `placeholder`. If you inspected an attribute and confirmed it is absent, set `observedAbsent` to a list such as `["testId"]`; leave it out when the attribute was never inspected. Scope may be a string or an ordered list of ancestor labels. The result reports `scopeLevel`, zero-based from the candidate's list, when a level matches.

The server has no DOM access. A proposal is only `proposed`; inspect the live browser and verify unique visibility before any explicit action. For automatic apply paths, require at least `matched_in_browser` and an explicit caller opt-in. We recommend `action_ready` and a post-action assertion of the intended element.

Schema major 1 is supported; minor revisions such as `1.9` are tolerated. An omitted `evidenceVersion` is accepted for compatibility. Other major versions fail validation.
