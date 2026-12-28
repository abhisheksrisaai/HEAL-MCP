import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { proposeRepair, type RepairRequest } from '../src/heal_mcp/repair';

const backpack = 'Sauce Labs Backpack';
const bikeLight = 'Sauce Labs Bike Light';
const addToCart = { role: 'button', name: 'Add to cart' } as const;
const knownTarget = { ...addToCart, scope: backpack };
const request: RepairRequest = {
  failure: 'locator_missing',
  knownTarget,
  candidates: [
    { id: 'bike-light', ...addToCart, scope: bikeLight },
    { id: 'backpack', ...knownTarget },
  ],
};

test('a bike-light click passes the cart count but only the backpack is a repair', async ({ page }) => {
  const fixture = join(__dirname, '../benchmarks/fixtures/shop-inventory.html');
  await page.goto(pathToFileURL(fixture).href);
  const row = (scope: string) => page.locator('.inventory_item').filter({
    has: page.getByText(scope, { exact: true }),
  });
  const cartCount = page.locator('#cart-badge');
  const remove = { name: 'Remove', exact: true };

  await row(bikeLight).getByRole(addToCart.role, { name: addToCart.name, exact: true }).click();
  await expect(cartCount).toHaveText('1');
  await expect(row(backpack).getByRole('button', remove)).toHaveCount(0);
  await expect(row(bikeLight).getByRole('button', remove)).toBeVisible();

  await page.reload();
  const result = proposeRepair(request);
  expect(result).toMatchObject({
    status: 'proposed', candidateId: 'backpack', locator: knownTarget,
    evidence: [
      { candidateId: 'bike-light', conflicts: ['scope'] },
      { candidateId: 'backpack', conflicts: [] },
    ],
  });
  if (result.status !== 'proposed') throw new Error(`Unexpected refusal: ${result.reason}`);

  const proposed = row(result.locator.scope as string).getByRole('button', {
    name: result.locator.name, exact: true,
  });
  await expect(proposed).toHaveCount(1);
  await proposed.click();
  await expect(cartCount).toHaveText('1');
  await expect(row(backpack).getByRole('button', remove)).toBeVisible();
  await expect(row(bikeLight).getByRole('button', remove)).toHaveCount(0);
});

test('refuses two matching targets even when their candidate IDs differ', () => {
  const duplicate = { id: 'duplicate', ...knownTarget };
  expect(proposeRepair({ ...request, candidates: [...request.candidates, duplicate] }))
    .toMatchObject({ status: 'refused', reason: 'ambiguous_target' });
});

test('refuses a uniquely matching decoy when the original target is absent', () => {
  expect(proposeRepair({ ...request, candidates: request.candidates.slice(0, 1) }))
    .toMatchObject({ status: 'refused', reason: 'no_matching_target' });
});

test('refuses incomplete evidence that could hide a duplicate', () => {
  const unknownScope = { id: 'unknown', ...addToCart };
  expect(proposeRepair({ ...request, candidates: [...request.candidates, unknownScope] }))
    .toMatchObject({ status: 'refused', reason: 'insufficient_evidence' });
});

test('refuses a missing baseline and failures outside locator repair', () => {
  expect(proposeRepair({ ...request, knownTarget: undefined }))
    .toMatchObject({ status: 'refused', reason: 'insufficient_evidence' });
  for (const failure of ['assertion_mismatch', 'timing', 'unknown'] as const) {
    expect(proposeRepair({ ...request, failure }))
      .toMatchObject({ status: 'refused', reason: 'unsupported_failure' });
  }
});
