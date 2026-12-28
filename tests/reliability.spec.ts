import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { test } from '../src/playwright';
import { digest, alignTrees, type Fingerprint } from '../src/heal_mcp/capture';
import { proposeRepair } from '../src/heal_mcp/repair';

const check = {
  originalSelector: '#old', target: { role: 'button', name: 'Save', scope: 'Profile' },
  scopeSelector: 'section', scopeLabelSelector: 'span', timeout: 80,
};

test('whole-page tier 2 recovers a stable testid outside stale scopes', async ({ page, heal }) => {
  await page.setContent('<main aria-label="Profile"><button data-testid="save">Save</button></main>');
  const report = await heal.checkLocator({ ...check, target: { testId: 'save' }, tier2: true });
  expect(report).toMatchObject({ captureTier: 2, repair: { status: 'proposed' }, verification: { status: 'action_ready' } });
  expect(report?.evidence.candidates[0].captureTier).toBe(2);
});

test('tier 2 rejects fuzzy names accepted by the default scorer', () => {
  const evidence = { failure: 'locator_missing' as const, knownTarget: check.target,
    candidates: [{ id: 'save', role: 'button', name: 'Save (2)', scope: 'Profile', captureTier: 2 as const }] };
  expect(proposeRepair(evidence).status).toBe('refused');
});

test('effect tier requires an opt-in callback that executes and checks the effect', async ({ page, heal }) => {
  await page.setContent('<section><span>Profile</span><button onclick="this.textContent=\'Saved\'">Save</button></section>');
  expect(await heal.checkLocator({ ...check, verifyEffect: async (locator) => {
    await locator.click();
    return await page.getByRole('button', { name: 'Saved', exact: true }).isVisible();
  } })).toMatchObject({ verification: { status: 'effect_verified', tier: 'effect_verified' } });
});

test('test and step exclusions support wildcard patterns', async ({ page, heal }) => {
  const directory = mkdtempSync(join(tmpdir(), 'heal-exclusions-'));
  const path = join(directory, '.healmcp.json');
  writeFileSync(path, JSON.stringify({ noHealTests: ['payment/*'], noHealSteps: ['confirm*'] }));
  const previous = process.env.HEAL_MCP_CONFIG;
  process.env.HEAL_MCP_CONFIG = path;
  try {
    await page.setContent('<section><span>Profile</span><button>Save</button></section>');
    expect(await heal.checkLocator({ ...check, testName: 'payment/charge' })).toMatchObject({ excluded: true });
    expect(await heal.checkLocator({ ...check, stepName: 'confirm order' })).toMatchObject({ excluded: true });
  } finally {
    if (previous === undefined) delete process.env.HEAL_MCP_CONFIG; else process.env.HEAL_MCP_CONFIG = previous;
  }
});

test('tree alignment uses neighbors and reports cross-locator collisions', () => {
  const fingerprint: Fingerprint = { evidenceVersion: 1, identity: check.target, recordedAt: '',
    visible: true, enabled: true, siblingIndex: 1, visualRegion: '', attributeHashes: {},
    context: { ancestors: ['Profile'], container: [], siblingIndex: 1, previous: 'Cancel' } };
  const candidates = [
    { id: 'wrong', ...check.target, context: { ancestors: ['Profile'], container: [], siblingIndex: 1, previous: 'Delete' } },
    { id: 'right', ...check.target, context: { ancestors: ['Profile'], container: [], siblingIndex: 1, previous: 'Cancel' } },
  ];
  const aligned = alignTrees([{ locatorId: 'save', fingerprint }], candidates);
  expect(aligned.proposals[0].repair).toMatchObject({ status: 'proposed', candidateId: 'right' });
  expect(alignTrees([{ locatorId: 'save', fingerprint }, { locatorId: 'other', fingerprint }], candidates).applicable).toBe(false);
});

test('bounded virtualized traversal captures distinct recycled content and restores scroll', async ({ page, heal }) => {
  await page.setContent(`<div id="list" style="height:50px;overflow:auto"><div style="height:400px">
    <section><span>Profile</span><button data-testid="first">First</button></section></div></div>
    <script>document.querySelector('#list').onscroll=()=>{
      const button=document.querySelector('button');
      button.textContent = document.querySelector('#list').scrollTop ? 'Save' : 'First';
      button.dataset.testid = document.querySelector('#list').scrollTop ? 'save' : 'first';
    }</script>`);
  const report = await heal.checkLocator({ ...check, target: { testId: 'save' }, virtualizedSelector: '#list' });
  expect(report?.evidence.candidates.some((item) => item.testId === 'save')).toBe(true);
  expect(await page.locator('#list').evaluate((node) => node.scrollTop)).toBe(0);
  // Offscreen/recycled observations must not be claimed actionable after scroll restoration.
  expect(report?.verification.status).not.toBe('action_ready');
  expect(report?.limitations).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'closed_shadow_unobservable' })]));
});

test('temporal history over HTTP is loaded automatically and refuses flapping locators', async ({ page, heal }) => {
  const server: Server = createServer((_request, response) => {
    response.end('<section><span>Profile</span><button>Save</button></section>');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing HTTP port');
  const directory = mkdtempSync(join(tmpdir(), 'heal-http-'));
  const log = join(directory, 'audit.jsonl');
  const config = join(directory, '.healmcp.json');
  writeFileSync(config, JSON.stringify({ auditLog: log }));
  writeFileSync(log, ['passed', 'failed'].map((outcome) => JSON.stringify({
    event: 'locator_check', locatorHash: digest('#old'), outcome, durationMs: 10,
  })).join('\n') + '\n');
  const previous = process.env.HEAL_MCP_CONFIG;
  process.env.HEAL_MCP_CONFIG = config;
  try {
    await page.context().setOffline(false);
    await page.goto('http://127.0.0.1:' + address.port);
    const report = await heal.checkLocator(check);
    expect(report).toMatchObject({ classification: 'flaky_suspect', retryRecommended: true, repair: { status: 'refused' } });
    expect(report?.temporal).toHaveLength(3);
  } finally {
    if (previous === undefined) delete process.env.HEAL_MCP_CONFIG; else process.env.HEAL_MCP_CONFIG = previous;
    await new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done()));
  }
});

test('duplicate foreign ids cannot redirect the selected identity', () => {
  const result = proposeRepair({failure:'locator_missing',knownTarget:{testId:'go'},
    candidates:[{id:'same',testId:'decoy'},{id:'same',testId:'go'}]});
  expect(result).toMatchObject({status:'refused',reason:'ambiguous_target'});
});
