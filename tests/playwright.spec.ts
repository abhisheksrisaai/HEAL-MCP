import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import { test } from '../src/playwright';
import { cases } from '../benchmarks/cases';

const cart = cases[1];
const options = {
  originalSelector: cart.oldSelector,
  target: { role: 'button', name: 'Add to cart', scope: 'Sauce Labs Backpack' },
  scopeSelector: '.inventory_item',
  scopeLabelSelector: '.item-name',
  timeout: 150,
} as const;
const inventory = pathToFileURL(join(__dirname, '../benchmarks/fixtures', `${cart.fixture}.html`)).href;

test('captures live evidence inside the chosen frame and verifies the intended product', async ({ page, heal }, info) => {
  await page.goto(inventory);
  const iframe = await page.locator('body').evaluateHandle((body) => {
    const frame = document.createElement('iframe');
    frame.src = location.href;
    return body.appendChild(frame);
  });
  const frame = await iframe.asElement()!.contentFrame();
  if (!frame) throw new Error('Fixture frame did not load');
  await frame.waitForURL(inventory);

  const report = await heal.checkLocator({ ...options, root: frame });
  expect(report).toMatchObject({
    originalSelector: cart.oldSelector,
    repair: { status: 'proposed', locator: options.target },
    verification: { status: 'matched_in_browser' },
  });
  expect(report?.evidence.candidates).toEqual(expect.arrayContaining([
    expect.objectContaining({ scope: 'Sauce Labs Bike Light' }),
  ]));
  expect(info.attachments).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'heal-mcp-locator-evidence', contentType: 'application/json' }),
  ]));

  const backpackRow = frame.locator(options.scopeSelector).filter({ hasText: options.target.scope });
  await expect(frame.locator('#cart-badge')).toHaveText('0');
  if (!report || report.repair.status !== 'proposed') throw new Error('Expected a proposed repair');
  await backpackRow.getByRole('button', { name: report.repair.locator.name, exact: true }).click();
  await expect(backpackRow.getByRole('button', { name: 'Remove' })).toBeVisible();
  await expect(frame.getByRole('button', { name: 'Remove' })).toHaveCount(1);
  await expect(page.locator('#cart-badge')).toHaveText('0');
});

test('refuses when live evidence has two matching buttons in the target row', async ({ page, heal }) => {
  await page.goto(inventory);
  await page.locator(options.scopeSelector).filter({ hasText: options.target.scope })
    .getByRole('button').evaluate((button) => button.after(button.cloneNode(true)));

  expect(await heal.checkLocator(options)).toMatchObject({
    repair: { status: 'refused', reason: 'ambiguous_target' },
    verification: { status: 'not_proposed' },
  });
});

test('never marks a hidden target verified or touches a working original locator', async ({ page, heal }, info) => {
  await page.goto(inventory);
  const working = await heal.checkLocator({ ...options, originalSelector: cart.target });
  expect(working).toBeNull();
  expect(info.attachments).toHaveLength(0);

  await page.locator(cart.target).evaluate((element) => element.setAttribute('hidden', ''));
  expect(await heal.checkLocator(options)).toMatchObject({
    repair: { status: 'proposed' },
    verification: { status: 'unverified', reason: 'locator_hidden' },
  });
  await expect(page.locator('#cart-badge')).toHaveText('0');
});
