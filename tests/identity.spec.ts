import { expect } from '@playwright/test';
import { test } from '../src/playwright';
import { anchorStatus, digest, type Fingerprint } from '../src/heal_mcp/capture';
import { proposeRepair, type Candidate, type RepairRequest } from '../src/heal_mcp/repair';

const prior = {role:'button', name:'Save', scope:'Details'};
const hash = digest('a-private-control');
const changed = {id:'one', ...prior, domIdHash:hash, name:'Guardar'};
const request: RepairRequest = {
  failure:'locator_missing', knownTarget:prior, candidates:[changed], stableIdHistory:[hash, hash],
};

test('history requires role plus name or scope, with the existing confidence and margin gates', () => {
  const rival = {id:'two', ...prior, scope:'Other', domIdHash:digest('other')};
  const pair = {...request, candidates:[rival,changed]};
  expect(proposeRepair(pair)).toMatchObject({
    status:'proposed', confidence:0.95, candidateId:'one', locator:{name:'Guardar'},
    evidence:[{conflicts:['domIdHash','scope']}, {matches:['domIdHash','role','scope'],conflicts:['name']}],
  });
  expect(proposeRepair({...pair, matchingConfig:{threshold:0.96}})).toMatchObject({reason:'low_confidence'});
  expect(proposeRepair({...pair, matchingConfig:{margin:0.81}})).toMatchObject({reason:'insufficient_margin'});
  expect(proposeRepair({...request, candidates:[{...changed,captureTier:2}]})).toMatchObject({reason:'low_confidence'});
  for (const failure of ['timing','assertion_mismatch'] as const) {
    expect(proposeRepair({...request, failure})).toMatchObject({reason:'unsupported_failure'});
  }
});

test('unconfirmed keys, duplicate keys and contradictory controls cannot authorize a repair', () => {
  for (const stableIdHistory of [[],[hash],[hash,digest('rotated')],['bad','bad']]) {
    expect(proposeRepair({...request,stableIdHistory}).status).toBe('refused');
  }
  const sets: Candidate[][] = [
    [{...changed,domIdHash:digest('A-private-control')}],
    [{...changed,role:'link'}], [{...changed,scope:'Other'}], [{...changed,name:''}],
    [changed,{...changed,id:'two',role:'link'}],
    [changed,{...prior,id:'two',domIdHash:digest('different')}],
    [changed,{...prior,id:'two',scope:'Elsewhere'}],
  ];
  for (const candidates of sets) expect(proposeRepair({...request,candidates}).status).toBe('refused');
  expect(proposeRepair({...request,knownTarget:{...prior,scope:['App','Details']},
    candidates:[{...changed,scope:['App','Other']}]}).status).toBe('refused');
  expect(proposeRepair({...request,knownTarget:{...prior,testId:'different'}}).status).toBe('refused');
});

test('only two consistent visible recordings enable live recovery and no raw ID is attached', async ({page,heal}, info) => {
  const options = {originalSelector:'.old', target:prior, scopeSelector:'section', scopeLabelSelector:'h2',
    fingerprintDirectory:info.outputPath('history'),trustStableId:true, timeout:75};
  const record = async (id:string) => {
    await page.setContent(`<section><h2>Details</h2><button class="old" id="${id}">Save</button></section>`);
    expect(await heal.checkLocator({...options,record:true})).toBeNull();
  };
  const current = '<section><h2>Details</h2><button id="a-private-control">Guardar</button></section>';
  for (const id of ['rotated','a-private-control']) {
    await record(id);
    await page.setContent(current);
    expect((await heal.checkLocator(options))?.repair.status).toBe('refused');
  }
  await record('a-private-control');
  await page.setContent(current);
  expect((await heal.checkLocator({...options,trustStableId:false}))?.repair.status).toBe('refused');
  const report = await heal.checkLocator(options);
  expect(report).toMatchObject({verification:{tier:'action_ready'},evidence:{stableIdHistory:[hash,hash]}});
  const json = info.attachments.at(-1)!.body!.toString();
  expect(json).not.toContain('a-private-control');
  expect(proposeRepair(JSON.parse(json).evidence)).toEqual(report!.repair);
  for (const extra of ['<div hidden id="a-private-control"></div>',
    '<section><h2>Details</h2><button id="rival">Save</button></section>']) {
    await page.setContent(current + extra);
    const failure = await heal.checkLocator({...options,verifyEffect:async () => { throw new Error('unexpected action'); }});
    expect(failure?.repair.status).toBe('refused');
  }
});

test('callback locator remains bound to the recorded ID after a replacement', async ({page,heal}, info) => {
  const options = {originalSelector:'.previous', target:prior, scopeSelector:'section', scopeLabelSelector:'h2',
    fingerprintDirectory:info.outputPath('history'),trustStableId:true, timeout:80};
  for (let i = 0; i < 2; i++) {
    await page.setContent('<section><h2>Details</h2><button class="previous" id="safe:one">Save</button></section>');
    await heal.checkLocator({...options,record:true});
  }
  await page.setContent('<section><h2>Details</h2><button id="safe:one">Guardar</button></section>');
  let checked = false;
  await heal.checkLocator({...options,verifyEffect:async locator => {
    expect(await locator.count()).toBe(1);
    await page.locator('button').evaluate(node => node.id = 'replacement');
    expect(await locator.count()).toBe(0);
    checked = true;
    return false;
  }});
  expect(checked).toBe(true);
});

test('recordings accept equivalent scope shapes and explain changed or missing evidence', () => {
  const first: Fingerprint = {
    identity:prior, evidenceVersion:1, recordedAt:'first', visible:true, enabled:true, siblingIndex:0,
    visualRegion:'center', attributeHashes:{elementId:hash}, trustedIdHash:hash,
  };
  const second = {...first, recordedAt:'second', identity:{scope:[' DETAILS '], name:'Save', role:'button'}};
  expect(anchorStatus([first,second], true)).toMatchObject({anchor:'engaged', hashes:[hash,hash]});
  expect(anchorStatus([first], true).anchorReason).toBe('insufficient_recordings');
  expect(anchorStatus([first,second], false).anchorReason).toBe('disabled');
  second.identity.scope.push('Other');
  expect(anchorStatus([first,second], true).anchorReason).toBe('identity_changed');
});

test('a confirmed missing DOM ID removes only hypothetical ID credit', () => {
  const rival: Candidate = {id:'filter',name:'All',role:'link',scope:'Details'};
  const score = () => proposeRepair({...request,candidates:[changed,rival]});
  expect(score()).toMatchObject({reason:'insufficient_evidence'});
  rival.observedAbsent = ['domIdHash'];
  expect(score()).toMatchObject({candidateId:'one'});
  Object.assign(rival, prior);
  expect(score().status).toBe('refused');
});
