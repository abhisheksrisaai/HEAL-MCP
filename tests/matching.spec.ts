import { expect, test } from '@playwright/test';
import { diagnoseFailure, proposeRepair, type RepairRequest } from '../src/heal_mcp/repair';

const target = { role: 'button', name: 'Add to cart', scope: 'Backpack' };
const request = (candidates: RepairRequest['candidates'], knownTarget: RepairRequest['knownTarget'] = target): RepairRequest =>
  ({ failure: 'locator_missing', knownTarget, candidates });

test('normalizes Unicode, case, punctuation, and whitespace without losing scope', () => {
  const result = proposeRepair(request([
    { id: 'decoy', role: 'button', name: 'Add to cart', scope: 'Bike light' },
    { id: 'correct', role: 'BUTTON', name: 'Ａｄｄ — TO   CART!', scope: '  BACKPACK  ' },
  ]));
  expect(result).toMatchObject({ status: 'proposed', candidateId: 'correct', confidence: 1 });
  expect(result.evidence[1]).toMatchObject({ matches: ['role', 'name', 'scope'], score: 1, scopeLevel: 0 });
});

test('refuses when a lower-scored rival could still be the same target', () => {
  const result = proposeRepair(request([
    { id: 'correct', ...target },
    { id: 'bike', ...target, scope: 'Bike light' },
    { id: 'unknown', role: 'button', name: 'Add to cart' },
  ]));
  expect(result).toMatchObject({ status: 'refused', reason: 'insufficient_evidence' });
});

test('requires both the configured threshold and runner-up margin', () => {
  const candidates = [
    { id: 'counted', role: 'button', name: 'Add to cart (2)', scope: 'Backpack' },
    { id: 'other', role: 'button', name: 'Browse', scope: 'Backpack' },
  ];
  expect(proposeRepair({ ...request(candidates), matchingConfig: { threshold: 0.85, margin: 0.1 } }))
    .toMatchObject({ status: 'proposed', candidateId: 'counted' });
  expect(proposeRepair({ ...request(candidates), matchingConfig: { threshold: 0.95, margin: 0.1 } }))
    .toMatchObject({ status: 'refused', reason: 'low_confidence' });
  expect(proposeRepair({ ...request(candidates), matchingConfig: { threshold: 0.85, margin: 0.3 } }))
    .toMatchObject({ status: 'refused', reason: 'insufficient_margin' });
});

test('testid takes priority while changed name and scope still require corroboration', () => {
  const knownTarget = { ...target, testId: 'backpack-add' };
  expect(proposeRepair(request([
    { id: 'decoy', ...target, testId: 'bike-add' },
    { id: 'correct', role: 'button', name: 'Add item', scope: 'Backpack', testId: 'backpack-add' },
  ], knownTarget))).toMatchObject({ status: 'proposed', candidateId: 'correct' });
  expect(proposeRepair(request([
    { id: 'moved', role: 'button', name: 'Enter', scope: 'Member area', testId: 'backpack-add' },
  ], knownTarget))).toMatchObject({ status: 'proposed', candidateId: 'moved' });
  expect(proposeRepair(request([
    { id: 'changed', role: 'button', name: 'Enter', scope: 'Member area' },
  ]))).toMatchObject({ status: 'refused' });
  expect(diagnoseFailure({ failure: 'locator_missing', knownTarget: { testId: 'backpack-add' } }).eligible).toBe(true);
});

test('matches any ordered ancestor level and reports the matched level', () => {
  const result = proposeRepair(request([
    { id: 'target', role: 'button', name: 'Add to cart', scope: ['Shop', 'Backpack'] },
  ]));
  expect(result).toMatchObject({ status: 'proposed', candidateId: 'target' });
  expect(result.evidence[0].scopeLevel).toBe(1);
});

test('refuses out-of-scope failures and two equally strong candidates', () => {
  expect(proposeRepair({ ...request([{ id: 'one', ...target }]), failure: 'timing' }))
    .toMatchObject({ status: 'refused', reason: 'unsupported_failure' });
  expect(proposeRepair(request([{ id: 'one', ...target }, { id: 'two', ...target }])))
    .toMatchObject({ status: 'refused', reason: 'ambiguous_target' });
});
