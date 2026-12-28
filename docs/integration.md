# Playwright integration

The fixture is in the TypeScript source checkout. Install Playwright in the test project, then import `test` from the checked-out `src/playwright.ts` file. The PyPI package provides the MCP server and CLI; it does not install a Playwright npm dependency.

```ts
import { expect } from '@playwright/test';
import { test } from '/absolute/path/to/HEAL-MCP/src/playwright';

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

`proposed` means only deterministic matching ran. `matched_in_browser` means a unique visible candidate resolved, but it was disabled, unstable during the check, or obscured. `action_ready` adds enabled, stable bounding box, and center-point hit testing. These checks are point-in-time observations; the caller still runs the action and intended assertion. No tool clicks or edits the test.

When a selector matches multiple elements, the fixture returns an `unsupported_failure` refusal. Assertion mismatches and timing issues remain outside locator repair.
