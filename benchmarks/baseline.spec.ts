import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { cases } from './cases';

for (const scenario of cases) {
  test(`${scenario.id}: ${scenario.outcome}`, async ({ page }) => {
    const fixture = join(__dirname, 'fixtures', `${scenario.fixture}.html`);
    if (scenario.outcome === 'timing') {
      await page.clock.install();
    }
    await page.goto(pathToFileURL(fixture).href);
    const original = page.locator(scenario.oldSelector);

    switch (scenario.outcome) {
      case 'repairable': {
        await expect(original).toHaveCount(0);
        const target = page.locator(scenario.target);
        await expect(target).toHaveCount(1);
        await expect(target).toBeVisible();
        break;
      }
      case 'ambiguous':
        expect(await original.count()).toBeGreaterThan(1);
        break;
      case 'assertion_mismatch':
        await expect(original).toHaveCount(1);
        await expect(original).toHaveText(scenario.actual);
        await expect(original).not.toHaveText(scenario.expected);
        break;
      case 'timing':
        expect(await original.count()).toBe(0);
        await page.clock.runFor(scenario.advanceClockMs);
        await expect(original).toBeVisible();
        break;
    }
  });
}
