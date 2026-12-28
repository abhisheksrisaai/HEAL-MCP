import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import { test } from '../src/playwright';

const inventory = pathToFileURL(join(__dirname, '../benchmarks/fixtures/shop-inventory.html')).href;
const cart = {
  originalSelector: '#missing-backpack-add',
  target: { role: 'button', name: 'Add to cart', scope: 'Sauce Labs Backpack' },
  scopeSelector: '.inventory_item', scopeLabelSelector: '.item-name', timeout: 150,
};
const login = {
  originalSelector: '#missing-account-enter',
  target: { role: 'button', name: 'Sign in', scope: 'Account' },
  scopeSelector: 'section', scopeLabelSelector: 'span', timeout: 150,
};
const loginHtml = '<section><span>Demo</span><button id="demo-enter">Sign in</button></section>'
  + '<section><span>Account</span><button id="account-enter">Sign in</button></section>'
  + '<script>for(const button of document.querySelectorAll("button")) button.onclick=()=>document.body.dataset.clicked=button.id</script>';
async function elapsed(action: () => Promise<unknown>): Promise<number> {
  const start = performance.now();
  await action();
  return Math.round(performance.now() - start);
}
function record(name: string, withoutMs: number, withMs: number, outcome: string) {
  console.log('HEAL_EXPERIMENT ' + JSON.stringify({ name, withoutMs, withMs, outcome }));
}

test('controlled cart break', async ({ page, heal }) => {
  await page.goto(inventory);
  const withoutMs = await elapsed(async () => {
    await expect(page.locator(cart.originalSelector)).toHaveCount(1, { timeout: 3000 }).catch(() => {});
  });
  const start = performance.now();
  const report = await heal.checkLocator(cart);
  const withMs = Math.round(performance.now() - start);
  expect(report?.verification.status).toBe('action_ready');
  const row = page.locator('.inventory_item').filter({ hasText: cart.target.scope });
  await row.getByRole('button', { name: 'Add to cart' }).click();
  await expect(row.getByRole('button', { name: 'Remove' })).toBeVisible();
  await expect(page.locator('.inventory_item').filter({ hasText: 'Sauce Labs Bike Light' })
    .getByRole('button', { name: 'Remove' })).toHaveCount(0);
  record('cart-break', withoutMs, withMs, 'correct backpack');
});

test('controlled ambiguous selector', async ({ page, heal }) => {
  await page.goto(inventory);
  const selector = 'button:has-text("Add to cart")';
  const withoutMs = await elapsed(async () => { await page.locator(selector).click().catch(() => {}); });
  const withMs = await elapsed(async () => {
    expect(await heal.checkLocator({ ...cart, originalSelector: selector })).toMatchObject({
      repair: { status: 'refused', reason: 'unsupported_failure' },
    });
  });
  await expect(page.locator('#cart-badge')).toHaveText('0');
  record('ambiguous-selector', withoutMs, withMs, 'no proposal');
});

test('controlled duplicated target', async ({ page, heal }) => {
  await page.goto(inventory);
  await page.locator('.inventory_item').first().getByRole('button').evaluate((button) => button.after(button.cloneNode(true)));
  const withoutMs = await elapsed(async () => {
    await expect(page.locator(cart.originalSelector)).toHaveCount(1, { timeout: 3000 }).catch(() => {});
  });
  const withMs = await elapsed(async () => {
    expect(await heal.checkLocator(cart)).toMatchObject({ repair: { status: 'refused', reason: 'ambiguous_target' } });
  });
  await expect(page.locator('#cart-badge')).toHaveText('0');
  record('duplicate-target', withoutMs, withMs, 'refused');
});

test('controlled login decoy', async ({ page, heal }) => {
  await page.setContent(loginHtml);
  const withoutMs = await elapsed(async () => {
    await expect(page.locator(login.originalSelector)).toHaveCount(1, { timeout: 2000 }).catch(() => {});
  });
  const start = performance.now();
  const report = await heal.checkLocator(login);
  const withMs = Math.round(performance.now() - start);
  expect(report).toMatchObject({ repair: { status: 'proposed' }, verification: { status: 'action_ready' } });
  await page.locator('section').filter({ hasText: 'Account' }).getByRole('button').click();
  await expect(page.locator('body')).toHaveAttribute('data-clicked', 'account-enter');
  record('login-decoy', withoutMs, withMs, 'correct account');
});

test('controlled no-prior-identity', async ({ page, heal }) => {
  await page.setContent(loginHtml);
  const withoutMs = await elapsed(async () => {
    await expect(page.locator(login.originalSelector)).toHaveCount(1, { timeout: 2000 }).catch(() => {});
  });
  const withMs = await elapsed(async () => {
    expect(await heal.checkLocator({ ...login, target: {} })).toMatchObject({
      repair: { status: 'refused', reason: 'insufficient_evidence' },
    });
  });
  expect(await page.locator('body').getAttribute('data-clicked')).toBeNull();
  record('no-prior-identity', withoutMs, withMs, 'refused');
});
