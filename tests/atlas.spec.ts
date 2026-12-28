import { expect } from '@playwright/test';
import { test } from '../src/playwright';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

test('record, preflight atlas, independent a11y findings and private scope PNG', async ({page, heal}, info) => {
  const fingerprintDirectory = info.outputPath('baseline');
  const options = {scopeSelector:'section', scopeLabelSelector:'h2', fingerprintDirectory,
    target:{testId:'save'}, originalSelector:'.before', timeout:80};
  await page.setContent('<section><h2>Profile</h2><button class="before" data-testid="save">Save</button></section>');
  expect(await heal.checkLocator({...options, record:true})).toBeNull();
  await page.setContent('<section><h2>Profile</h2><button data-testid="save">Save</button><button></button><button aria-label="Save">Store</button></section>');
  const capture = await heal.scan([options]);
  const current = info.outputPath('current.json');
  writeFileSync(current, JSON.stringify(capture));
  const failure = await heal.checkLocator({...options, screenshot:true});
  expect(failure).toMatchObject({visualRegion:'left-top', findings: [
    {type:'unnamed_control'}, {type:'duplicate_accessible_name'}, {type:'label_divergence'}]});
  expect(info.attachments.find(a => a.contentType === 'image/png')?.body?.subarray(1,4).toString()).toBe('PNG');
  const impact = JSON.parse(execFileSync(process.env.HEAL_PYTHON ?? 'python3', ['-c',
    'import json,sys; from pathlib import Path; from heal_mcp.impact import impact; print(json.dumps(impact(Path(sys.argv[1]),json.load(open(sys.argv[2])))))',
    fingerprintDirectory, current], {env:{...process.env, PYTHONPATH:'src'}}).toString());
  expect(impact.broken).toMatchObject([{replacement:{testId:'save'}}]);
});
