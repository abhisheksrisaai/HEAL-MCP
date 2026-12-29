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

test('capture compacts whitespace in recorded chains and live labels without changing punctuation', async ({page,heal},info) => {
  const check = {...options, originalSelector:'#export', fingerprintDirectory:info.outputPath('fingerprints')};
  await page.setContent(`<main aria-label="  Sales   Team  "><section><h2>
    Q4&nbsp;  Reports — EU
  </h2><button id="export">Export</button></section></main>`);
  expect(await heal.checkLocator({...check,record:true})).toBeNull();
  await page.locator('button').evaluate(button => button.id = 'new');
  const result = await heal.checkLocator(check);
  expect(result?.evidence.knownTarget?.scope).toEqual(['Sales Team','Q4 Reports — EU']);
  expect(result?.evidence.candidates[0].scope).toBe('Q4 Reports — EU');
  expect(result?.evidence.candidates[0].context?.ancestors).toEqual(['Sales Team','Q4 Reports — EU']);
  expect(result?.verification.tier).toBe('action_ready');
});
