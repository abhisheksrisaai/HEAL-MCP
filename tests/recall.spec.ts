import { expect } from '@playwright/test';
import { test } from '../src/playwright';
import { proposeRepair } from '../src/heal_mcp/repair';

const options = {
  originalSelector: '#stale', scopeSelector: 'section', scopeLabelSelector: 'h2', timeout: 60,
  target: { role: 'button', name: 'Export', scope: 'Reports' },
};
const row = (attributes = '', name = 'Export', scope = 'Reports') =>
  `<section><h2>${scope}</h2><button ${attributes}>${name}</button></section>`;

test('responsive twin keeps both observations and only acts on the visible one', async ({page, heal}) => {
  await page.setContent(row('style="display:none"') + row('onclick="this.dataset.hit=1"'));
  const report = await heal.checkLocator({...options, verifyEffect: async locator => {
    await locator.click();
    return await locator.getAttribute('data-hit') === '1';
  }});
  expect(report).toMatchObject({visibleOnly:true, verification:{tier:'effect_verified'}});
  expect(report?.repair.evidence).toHaveLength(2);
  expect(proposeRepair(report!.evidence)).toMatchObject({status:'refused', reason:'ambiguous_target'});
});

test('visible, disabled, hidden-by-attribute and test-id rivals still block actions', async ({page, heal}) => {
  for (const flags of ['', 'disabled', 'hidden', 'style="visibility:hidden"',
    'data-testid="different" style="display:none"', 'style="opacity:0"']) {
    await page.setContent(row() + row(flags));
    const report = await heal.checkLocator({...options, verifyEffect: async () => {
      throw new Error('unexpected action');
    }});
    expect(report?.repair.status, flags).toBe('refused');
  }
});

test('visibility cannot resolve a weak label or erase another near match', async ({page, heal}) => {
  for (const html of [row('', 'Export all') + row('style="display:none"', 'Export all'),
    row() + row('style="display:none"') + row('', 'Export!')]) {
    await page.setContent(html);
    const report = await heal.checkLocator({...options, verifyEffect: async () => {
      throw new Error('unexpected action');
    }});
    expect(report?.repair.status).toBe('refused');
  }
});

test('parent overlay prevents iframe effect even when the frame hit test succeeds', async ({page, heal}) => {
  await page.setContent('<iframe></iframe><div style="position:fixed;inset:0;background:black"></div>');
  const root = page.frames()[1];
  await root.setContent('<div style="height:400px"></div>' + row());
  const report = await heal.checkLocator({...options,root,verifyEffect: async () => {
    throw new Error('covered iframe should never be acted on');
  }});
  expect(report?.verification).toMatchObject({tier:'matched_in_browser',reason:'obscured'});
});

test('a recycled slot changing id after capture is never used', async ({page, heal}) => {
  await page.setContent('<main style="height:100px;overflow:auto"><div style="height:200px">' +
    row('id="initial"', 'Start') + '</div></main>');
  await page.locator('main').evaluate(list => {
    let visits = 0;
    list.onscroll = () => {
      const button = list.querySelector('button')!;
      button.id = list.scrollTop ? (++visits === 1 ? 'original' : 'imposter') : 'initial';
      button.textContent = list.scrollTop ? 'Export' : 'Start';
    };
  });
  const report = await heal.checkLocator({...options, virtualizedSelector:'main', verifyEffect: async () => {
    throw new Error('replacement must be revalidated');
  }});
  expect(report?.verification.tier).toBe('proposed');
  expect(await page.locator('main').evaluate(list => list.scrollTop)).toBe(0);
});

test('virtual rows with the same label at different content offsets stay distinct', async ({page, heal}) => {
  await page.setContent('<main style="height:100px;overflow:auto"><div style="height:320px">' +
    row('id="shared"') + '</div></main>');
  await page.locator('main').evaluate(list => {
    list.onscroll = () => { list.querySelector('section')!.style.transform = 'translateY(' + list.scrollTop + 'px)'; };
  });
  const report = await heal.checkLocator({...options,virtualizedSelector:'main',verifyEffect: async () => {
    throw new Error('slot identity alone is insufficient');
  }});
  expect(report?.repair).toMatchObject({status:'refused', reason:'ambiguous_target'});
});

test('missing names and scopes cannot be inferred from a remaining row or action label', async ({page, heal}) => {
  for (const html of [row('', 'Delete') + row('', 'Export', 'Other'),
    row('', 'Eliminar') + row('', 'Export', 'Other'),
    row('', 'Export', 'Archive') + row('', 'Export', 'Other')]) {
    await page.setContent(html);
    const report = await heal.checkLocator({...options, verifyEffect: async () => {
      throw new Error('unrelated control');
    }});
    expect(report?.repair.status).toBe('refused');
  }
});
