# Playwright integration

Install the development wheel and run `heal-mcp init` in a project with `@playwright/test` and Chromium installed. The example assumes a spec under `tests/`. The fixture is copied as TypeScript. To upgrade, generate a clean copy in another directory and review the diff. Existing files are never overwritten.

```ts
import { expect } from '@playwright/test';
import { test } from '../healmcp-setup/fixture/playwright';

test('repair a product button', async ({ page, heal }) => {
  await page.goto('/products');
  const report = await heal.checkLocator({
    originalSelector: '#old-backpack-button',
    target: { role: 'button', name: 'Add to cart', scope: 'Backpack' },
    scopeSelector: '.product-row',
    scopeLabelSelector: '.product-name',
  });
  if (report?.repair.status !== 'proposed' || report.verification.status !== 'action_ready') {
    throw new Error('Locator repair needs review');
  }
  const row = page.locator('.product-row').filter({ hasText: 'Backpack' });
  await row.getByRole('button', { name: 'Add to cart' }).click(); // explicit caller action
  await expect(row.getByRole('button', { name: 'Remove' })).toBeVisible();
});
```

The fixture checks attachment of the original selector, enumerates interactive elements in each configured scope, reads their accessibility snapshots and safe identity attributes, scores candidates, and attaches a JSON report on failure. It supports `root: frame` for an iframe. Playwright locators pierce open shadow roots. The evidence attachment can be passed to the MCP tool as `evidence`.

`proposed` means only deterministic matching ran. `matched_in_browser` means a unique visible candidate resolved, but it was disabled, unstable during the check, or obscured. `action_ready` adds enabled, stable bounding box, and hit testing. These checks are point-in-time observations; the caller still runs the action and intended assertion. No tool clicks or edits the test.

When a selector matches multiple elements, the fixture returns an `unsupported_failure` refusal. Assertion mismatches and timing issues remain outside locator repair.

## Replay a captured failure

Enable Playwright Test tracing with `--trace on` or `trace: 'retain-on-failure'`. Run `heal-mcp trace path/to/trace.zip` locally. It reads the HEAL JSON attachments referenced by `test.trace`, checks their content hashes, validates the evidence, and prints a JSON array of fresh decisions in attachment order. The current project's review memory and scoring settings apply. Recorded thresholds and margins can only make replay stricter. The trace index and referenced evidence have a combined 32 MiB read limit.

Replay ignores recorded decisions and verification claims. It never opens a browser or applies edits. Plain traces lack the prior identity contract and are rejected. Keep trace archives private because Playwright itself may capture sensitive page content.

## Partially covered controls (unreleased)

`checkLocator` can scroll a fully off-screen control into view before testing stability. When the center is covered, the fixture samples a bounded grid inside the padding box and checks an exposed point with a Playwright trial click. If verification fails it keeps the control blocked. A fully covered button requires a layout fix.

Use the optional second callback argument for the live click. Normal center clicks receive `undefined`.

```ts
verifyEffect: async (locator, position) => {
  await locator.click({ position });
  await expect(page.locator('.todo-list li.completed')).toHaveCount(0);
  return true;
}
```

Confirm the initial state before checking the effect. For a manual action, use `verification.position` only on the same verified locator in the live layout. Never force a click or reuse an offset across runs. The static codemod refuses position-dependent repairs.
