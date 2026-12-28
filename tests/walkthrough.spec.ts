import { test } from '../src/playwright';
import { expect } from '@playwright/test';

test('offline observatory scheduling walkthrough', async ({page, heal}) => {
  const target = {role:'button',name:'Reserve slot',scope:'Telescope A'};
  for (const [change, button, expected] of [
    ['class', '<button class="book-new">Reserve slot</button>', 'action_ready'],
    ['label', '<button>Schedule</button>', 'not_proposed'],
    ['survivor', '<button data-testid="reserve">Book time</button>', 'action_ready'],
    ['duplicate', '<button>Reserve slot</button><button>Reserve slot</button>', 'not_proposed'],
    ['disabled', '<button disabled>Reserve slot</button>', 'matched_in_browser'],
    ['role', '<a href="#">Reserve slot</a>', 'not_proposed'],
  ]) {
    await page.setContent('<article><h3>Telescope B</h3><button>Reserve slot</button></article><article><h3>Telescope A</h3>'+button+'</article>');
    const start = Date.now();
    await expect(page.locator('.book-old').waitFor({timeout:500})).rejects.toThrow(/Timeout/);
    const mid = Date.now();
    const report = await heal.checkLocator({originalSelector:'.book-old', scopeSelector:'article',scopeLabelSelector:'h3',
      target:change === 'survivor' ? {...target,testId:'reserve'} : target, timeout:80});
    console.log('OBSERVATORY',change,mid-start,Date.now()-mid,report?.verification.status);
    expect(report?.verification.status).toBe(expected);
  }
});
