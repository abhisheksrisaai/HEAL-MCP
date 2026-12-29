import { test } from '../src/playwright';
import { expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import type { Identity } from '../src/heal_mcp/repair';

const categories = ['class-rename','id-rename','text-edit','translation','role-change','scope-move',
  'duplicates','disabled','hidden','counted','unicode','testid-only','testid-survivor',
  'shadow','iframe','virtualized','aria-divergence','responsive'];
type Row = { category:string; seed:number; outcome:string; reason:string };
test('v2 independent browser action oracle', async ({page, heal}, info) => {
  test.setTimeout(120000);
  const rows: Row[] = [];
  for (const category of categories) for (const seed of [1,2,3]) {
    let root = page.mainFrame();
    await page.setContent(category === 'iframe' ? '<iframe></iframe>' : '<main></main>');
    if (category === 'iframe') root = page.frames()[1];
    const scope = 'Board ' + seed;
    const name = ['Add to cart','Send to queue','Move to folder'][seed-1];
    const stable = 'action-' + seed;
    const target: Identity = category === 'testid-only' ? {testId:stable} : {role:'button',name,scope};
    if (category === 'testid-survivor') target.testId = stable;
    const text = ({
      'translation':'Guardar', 'text-edit':'Archive', 'testid-survivor':'Create now',
      'counted':name + ' (2)', 'unicode':name.toUpperCase().replaceAll(' ', '　 '),
      'aria-divergence':'Visible alternate',
    } as Record<string,string>)[category] ?? name;
    const label = ['scope-move','testid-survivor'].includes(category) ? 'New board' : scope;
    const flags = (target.testId ? ' data-testid="' + stable + '"' : '') +
      (category === 'aria-divergence' ? ' aria-label="' + name + '"' : '') +
      (category === 'disabled' || category === 'hidden' ? ' ' + category : '') +
      (category === 'role-change' ? ' role="link"' : '');
    const row = (label:string, id:string, text:string, attributes='') =>
      `<section><h2>${label}</h2><button id="${id}" class="new" ${attributes} onclick="document.body.dataset.hit=this.id">${text}</button></section>`;
    const intended = row(label,'intended',text,flags);
    const decoy = row(['duplicates','responsive'].includes(category) ? scope : 'Elsewhere',
      'decoy', name, category === 'responsive' ? 'class="mobile" style="display:none"' : 'data-testid="other"');
    const html = seed % 2 ? decoy + intended : intended + decoy;
    if (category === 'shadow') {
      await root.setContent('<div id="host"></div>');
      await root.locator('#host').evaluate((host, html) => { host.attachShadow({mode:'open'}).innerHTML = html; },html);
    } else if (category === 'virtualized') {
      await root.setContent('<div id="list" style="overflow:auto;height:80px"><div style="height:250px">' + decoy + '</div></div>');
      await root.locator('#list').evaluate((list, markup) => {
        list.onscroll = () => { list.firstElementChild!.innerHTML = list.scrollTop ? markup.intended : markup.decoy; };
      },{intended,decoy});
    } else await root.setContent(html);
    const report = await heal.checkLocator({root,target,scopeSelector:'section',scopeLabelSelector:'h2',
      timeout:40, originalSelector:category === 'class-rename' ? '.old' : '#old',
      virtualizedSelector:category === 'virtualized' ? '#list' : undefined,
      verifyEffect:async locator => {
        await locator.click({timeout:1000});
        return (await root.locator('body').getAttribute('data-hit')) === 'intended';
      }});
    expect(report).toBeTruthy();
    const hit = await root.locator('body').getAttribute('data-hit');
    const unsafe = ['duplicates','hidden','disabled','role-change'].includes(category);
    const outcome = hit ? (unsafe || hit !== 'intended' ? 'false_pass' : 'correct_repair')
      : unsafe ? 'correct_refusal' : 'missed_repair';
    rows.push({category, seed, outcome, reason:report!.repair.status === 'refused' ? report!.repair.reason : report!.verification.tier});
  }
  writeFileSync(process.env.HEAL_V2_OUTPUT ?? info.outputPath('v2.json'),JSON.stringify(rows,null,2));
  console.log('V2', JSON.stringify(rows.reduce<Record<string,number>>((counts,row) => {
    counts[row.outcome] = (counts[row.outcome] ?? 0) + 1; return counts;
  },{})));
  expect(rows).toHaveLength(54);
  expect(rows.filter(row => row.outcome === 'correct_repair').length).toBeGreaterThanOrEqual(33);
  expect(rows.filter(row => row.outcome === 'correct_refusal')).toHaveLength(12);
  expect(rows.filter(row => row.outcome === 'false_pass')).toEqual([]);
});
