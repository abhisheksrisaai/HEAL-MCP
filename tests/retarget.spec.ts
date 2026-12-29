import { expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '../src/playwright';

const profilePage = '<section><span>Profile</span><button class="save-btn">Save</button></section>';
const check = (directory: string) => ({
  originalSelector: '.save-btn',
  target: { role: 'button', name: 'Save', scope: 'Profile' },
  scopeSelector: 'section', scopeLabelSelector: 'span', timeout: 300,
  fingerprintDirectory: directory,
});

test('a working selector pointing at a renamed control is flagged, not passed', async ({ page, heal }) => {
  const directory = mkdtempSync(join(tmpdir(), 'heal-retarget-'));
  await page.setContent(profilePage);
  expect(await heal.checkLocator({ ...check(directory), record: true })).toBeNull();
  expect(await heal.checkLocator(check(directory))).toBeNull();
  await page.locator('.save-btn').evaluate((node) => { node.textContent = 'Publish'; });
  const report = await heal.checkLocator(check(directory));
  expect(report).toMatchObject({
    classification: 'selector_retargeted',
    retargeted: { fields: ['name'], recorded: { name: 'Save' }, observed: { name: 'Publish' } },
  });
  const scan = await heal.scan([check(directory)]);
  expect(scan.checks[0].report).toMatchObject({ classification: 'selector_retargeted' });
});

test('a control moved to a different scope is flagged', async ({ page, heal }) => {
  const directory = mkdtempSync(join(tmpdir(), 'heal-retarget-scope-'));
  await page.setContent(profilePage + '<section><span>Settings</span></section>');
  expect(await heal.checkLocator({ ...check(directory), record: true })).toBeNull();
  await page.evaluate(() => {
    const button = document.querySelector('.save-btn')!;
    document.querySelectorAll('section')[1].appendChild(button);
  });
  const report = await heal.checkLocator(check(directory));
  expect(report).toMatchObject({
    classification: 'selector_retargeted',
    retargeted: { fields: ['scope'], recorded: { scope: ['Profile'] }, observed: { scope: ['Settings'] } },
  });
});

test('identical-name element swap is flagged only with trusted stable IDs', async ({ page, heal }) => {
  const directory = mkdtempSync(join(tmpdir(), 'heal-retarget-id-'));
  await page.setContent('<section><span>Profile</span><button id="save-a" class="save-btn">Save</button></section>');
  const trusted = { ...check(directory), trustStableId: true };
  expect(await heal.checkLocator({ ...trusted, record: true })).toBeNull();
  await page.locator('.save-btn').evaluate((node) => {
    const clone = node.cloneNode(true) as HTMLElement;
    clone.id = 'save-b';
    node.replaceWith(clone);
  });
  expect(await heal.checkLocator(trusted)).toMatchObject({
    classification: 'selector_retargeted',
    retargeted: { fields: ['stableId'], stableId: 'mismatch' },
  });
  expect(await heal.checkLocator({ ...check(directory), trustStableId: false })).toBeNull();
});

test('a fallback recorded scope does not false-flag an unchanged page', async ({ page, heal }) => {
  const directory = mkdtempSync(join(tmpdir(), 'heal-retarget-fallback-'));
  await page.setContent(profilePage);
  // No h2 exists, so the recording falls back to the target scope string.
  const fallback = { ...check(directory), scopeLabelSelector: 'h2' };
  expect(await heal.checkLocator({ ...fallback, record: true })).toBeNull();
  expect(await heal.checkLocator(fallback)).toBeNull();
  await page.locator('.save-btn').evaluate((node) => { node.textContent = 'Publish'; });
  expect(await heal.checkLocator(fallback)).toMatchObject({
    classification: 'selector_retargeted',
    retargeted: { fields: ['name'] },
  });
});

test('without recordings a passing selector stays silent', async ({ page, heal }) => {
  const directory = mkdtempSync(join(tmpdir(), 'heal-retarget-empty-'));
  await page.setContent(profilePage);
  expect(await heal.checkLocator(check(directory))).toBeNull();
});
