import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { proposeRepair } from '../src/heal_mcp/repair.ts';

const output = resolve(process.argv[2] ?? '/tmp/heal-mcp-demo-frames');
await mkdir(output, { recursive: true });
const fixture = pathToFileURL(resolve('benchmarks/fixtures/shop-inventory.html')).href;
const style = `
  body{font:18px system-ui;margin:0;color:#132036;background:#eef3fa}
  header{background:#19345b;color:white;padding:14px 22px}
  header a{color:white}
  main{padding:12px 20px}.inventory_item{display:flex;align-items:center;justify-content:space-between;background:white;
    border:3px solid transparent;border-radius:10px;margin:8px 0;padding:15px}
  .inventory_item:nth-child(n+3),footer{display:none}
  button{background:#2563eb;border:0;border-radius:6px;color:white;padding:10px 16px;font:inherit}
  #caption{position:fixed;left:0;right:0;bottom:0;min-height:62px;padding:12px 22px;
    background:#19345b;color:white;font:700 17px system-ui}
`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 390 }, deviceScaleFactor: 1 });
  await page.goto(fixture);
  await page.addStyleTag({ content: style });
  await page.locator('body').evaluate((body) => {
    const caption = document.createElement('aside');
    caption.id = 'caption';
    body.append(caption);
  });
  const row = (label) => page.locator('.inventory_item').filter({ hasText: label });
  const bag = 'Sauce Labs Backpack';
  const bike = 'Sauce Labs Bike Light';
  await row(bike).getByRole('button', { name: 'Add to cart' }).click();
  assert.equal(await page.locator('#cart-badge').textContent(), '1');
  assert.equal(await row(bag).getByRole('button', { name: 'Add to cart' }).count(), 1);
  await row(bike).evaluate((element) => { element.style.borderColor = '#dc2626'; });
  await page.locator('#caption').evaluate((element) => {
    element.textContent = '1  Decoy click: cart count passes, but Bike Light changed.';
  });
  await page.screenshot({ path: join(output, 'frame-1.png') });

  await page.reload();
  const repair = proposeRepair({
    failure: 'locator_missing',
    knownTarget: { role: 'button', name: 'Add to cart', scope: bag },
    candidates: [
      { id: 'bike', role: 'button', name: 'Add to cart', scope: bike },
      { id: 'backpack', role: 'button', name: 'Add to cart', scope: bag },
    ],
  });
  assert.equal(repair.status, 'proposed');
  assert.equal(repair.candidateId, 'backpack');
  assert.deepEqual(repair.evidence[0].conflicts, ['scope']);
  await page.addStyleTag({ content: style });
  await page.locator('body').evaluate((body) => {
    const caption = document.createElement('aside');
    caption.id = 'caption';
    caption.textContent = '2  HEAL-MCP rejects Bike Light: scope conflict. Picks Backpack.';
    body.append(caption);
  });
  await row(bike).evaluate((element) => { element.style.borderColor = '#dc2626'; });
  await row(bag).evaluate((element) => { element.style.borderColor = '#16a34a'; });
  assert.equal(await row(bag).getByRole('button', { name: 'Add to cart' }).count(), 1);
  await page.screenshot({ path: join(output, 'frame-2.png') });

  await row(bag).getByRole('button', { name: 'Add to cart' }).click();
  assert.equal(await page.locator('#cart-badge').textContent(), '1');
  assert.equal(await row(bag).getByRole('button', { name: 'Remove' }).count(), 1);
  assert.equal(await row(bike).getByRole('button', { name: 'Remove' }).count(), 0);
  await page.locator('#caption').evaluate((element) => {
    element.textContent = '3  Browser replay: Backpack changed. Bike Light untouched.';
  });
  await page.screenshot({ path: join(output, 'frame-3.png') });
  console.log(output);
} finally {
  await browser.close();
}
