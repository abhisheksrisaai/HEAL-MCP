import { join } from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

test('record mode recovers a prior identity after a selector rename', async ({ page, heal }) => {
  const directory = mkdtempSync(join(tmpdir(), 'heal-record-'));
  await page.setContent('<section><span>Profile</span><button id="old" data-testid="save">Save</button></section>');
  const check = {
    originalSelector: '#old', target: { role: 'button', name: 'Save', scope: 'Profile' },
    scopeSelector: 'section', scopeLabelSelector: 'span', timeout: 80,
    fingerprintDirectory: directory,
  };
  expect(await heal.checkLocator({ ...check, record: true })).toBeNull();
  await page.locator('#old').evaluate((node) => { node.id = 'new'; });
  const report = await heal.checkLocator({ ...check, target: {} });
  expect(report).toMatchObject({ repair: { status: 'proposed' }, verification: { status: 'action_ready' } });
});

test('observation steps are excluded unless explicitly opted in', async ({ page, heal }) => {
  await page.setContent('<section><span>Profile</span><button>Save</button></section>');
  const report = await heal.checkLocator({
    originalSelector: '#old', target: { role: 'button', name: 'Save', scope: 'Profile' },
    scopeSelector: 'section', scopeLabelSelector: 'span', stepKind: 'verify',
  });
  expect(report).toMatchObject({ excluded: true, repair: { status: 'refused' } });
});

test('custom test-id attributes are captured and verified consistently', async ({ page, heal }) => {
  const directory = mkdtempSync(join(tmpdir(), 'heal-custom-id-'));
  const config = join(directory, '.healmcp.json');
  writeFileSync(config, JSON.stringify({ testIdAttribute: 'data-qa' }));
  const previous = process.env.HEAL_MCP_CONFIG;
  process.env.HEAL_MCP_CONFIG = config;
  try {
    await page.setContent('<section><span>Account</span><button data-qa="account-action">Enter</button></section>');
    expect(await heal.checkLocator({
      originalSelector: '#old', target: { testId: 'account-action' },
      scopeSelector: 'section', scopeLabelSelector: 'span', timeout: 50,
    })).toMatchObject({ repair: { status: 'proposed' }, verification: { status: 'action_ready' } });
  } finally {
    if (previous === undefined) delete process.env.HEAL_MCP_CONFIG;
    else process.env.HEAL_MCP_CONFIG = previous;
  }
});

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
    verification: { status: 'action_ready' },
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

test('enumerates different interactive roles and testids in the selected scope', async ({ page, heal }) => {
  await page.goto(inventory);
  await page.locator(options.scopeSelector).first().evaluate((row) => {
    const link = document.createElement('a');
    link.href = '#details';
    link.textContent = 'Details';
    link.dataset.testid = 'details-link';
    row.append(link);
  });
  const report = await heal.checkLocator(options);
  expect(report?.evidence.candidates).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: 'link', name: 'Details', testId: 'details-link' }),
  ]));
  expect(report?.verification).toMatchObject({ status: 'action_ready', tier: 'action_ready' });
});

test('reports matched_in_browser for a disabled or obscured target', async ({ page, heal }) => {
  await page.goto(inventory);
  const button = page.locator(options.scopeSelector).filter({ hasText: options.target.scope as string })
    .getByRole('button', { name: 'Add to cart' });
  await button.evaluate((node) => node.setAttribute('disabled', ''));
  expect(await heal.checkLocator(options)).toMatchObject({
    verification: { status: 'matched_in_browser', tier: 'matched_in_browser', reason: 'disabled' },
  });
  await button.evaluate((node) => {
    node.removeAttribute('disabled');
    const cover = document.createElement('div');
    cover.style.cssText = 'position:fixed;inset:0;z-index:9999;background:transparent';
    document.body.append(cover);
  });
  expect(await heal.checkLocator(options)).toMatchObject({
    verification: { status: 'matched_in_browser', reason: 'obscured' },
  });
});

test('verifies a stable testid after both label and scope text change', async ({ page, heal }) => {
  await page.goto(inventory);
  const row = page.locator('.inventory_item').first();
  await row.locator('.item-name').evaluate((name) => { name.textContent = 'Travel Pack'; });
  await row.getByRole('button').evaluate((button) => {
    button.textContent = 'Add item';
    button.setAttribute('data-testid', 'bag-action');
  });
  const report = await heal.checkLocator({
    ...options, target: { ...options.target, testId: 'bag-action' },
  });
  expect(report).toMatchObject({
    repair: { status: 'proposed' },
    verification: { status: 'action_ready' },
  });
  expect(report?.evidence.candidates).toEqual(expect.arrayContaining([
    expect.objectContaining({ testId: 'bag-action', name: 'Add item', scope: 'Travel Pack' }),
  ]));
  await expect(page.locator('#cart-badge')).toHaveText('0');
});

test('uses a matching ancestor label in a target scope chain', async ({ page, heal }) => {
  await page.goto(inventory);
  const report = await heal.checkLocator({
    ...options, target: { ...options.target, scope: ['Products', 'Sauce Labs Backpack'] },
  });
  expect(report).toMatchObject({
    repair: { status: 'proposed' },
    verification: { status: 'action_ready' },
  });
});
