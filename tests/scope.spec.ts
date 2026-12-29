import { expect } from '@playwright/test';
import { test } from '../src/playwright';

const options = {
  originalSelector: '#stale', scopeSelector: 'section', scopeLabelSelector: 'h2', timeout: 500,
  target: { role: 'button', name: 'Export', scope: 'Reports' },
};

test('nested sections sharing one scope label verify as one region', async ({ page, heal }) => {
  await page.setContent(
    '<section><section><h2>Reports</h2>'
    + '<button id="target" onclick="this.dataset.hit=1">Export</button></section></section>');
  const report = await heal.checkLocator({ ...options, verifyEffect: async (locator) => {
    await locator.click();
    return await locator.getAttribute('data-hit') === '1';
  } });
  expect(report?.verification.tier).toBe('effect_verified');
});

test('label in a nested title section with the control in the outer section verifies', async ({ page, heal }) => {
  await page.setContent(
    '<section><section><h2>Reports</h2></section>'
    + '<button id="target" onclick="this.dataset.hit=1">Export</button></section>');
  const report = await heal.checkLocator({ ...options, verifyEffect: async (locator) => {
    await locator.click();
    return await locator.getAttribute('data-hit') === '1';
  } });
  expect(report?.verification.tier).toBe('effect_verified');
});

test('sibling sections with the same label still refuse as ambiguous scope', async ({ page, heal }) => {
  await page.setContent(
    '<section><h2>Reports</h2><button id="target" data-testid="export-main" onclick="this.dataset.hit=1">Export</button></section>'
    + '<section><h2>Reports</h2><button id="decoy">Export all</button></section>');
  const report = await heal.checkLocator({ ...options, verifyEffect: async () => {
    throw new Error('scope must stay ambiguous');
  } });
  expect(report?.repair.status).toBe('proposed');
  expect(report?.verification).toMatchObject({ tier: 'proposed', reason: 'scope_not_unique' });
});
