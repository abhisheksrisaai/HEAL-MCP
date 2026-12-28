import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { classify, loadFingerprint, matchPage, saveFingerprint, stableSignals, type Fingerprint } from '../src/heal_mcp/capture';

test('temporal classification distinguishes missing, timing, flapping, and ambiguity', () => {
  const absent = { elapsedMs: 0, count: 0, visible: false, enabled: false };
  const present = { elapsedMs: 10, count: 1, visible: true, enabled: true };
  expect(classify('locator_missing', [absent, absent]).classification).toBe('locator_missing');
  expect(classify('locator_missing', [absent, present]).retryRecommended).toBe(true);
  expect(classify('locator_missing', [present, absent]).classification).toBe('flaky_suspect');
  expect(classify('locator_missing', [{ ...present, count: 2 }]).classification).toBe('ambiguous');
  expect(classify('assertion_mismatch', [present]).retryRecommended).toBe(false);
});

test('fingerprints retain bounded history and never persist the selector', () => {
  const directory = mkdtempSync(join(tmpdir(), 'heal-fingerprint-'));
  const fingerprint: Fingerprint = {
    evidenceVersion: 1, identity: { role: 'button', name: 'Save', scope: 'Profile' },
    recordedAt: new Date().toISOString(), visible: true, enabled: true,
    siblingIndex: 0, visualRegion: 'left-top', attributeHashes: {},
  };
  const path = saveFingerprint(directory, 'secret-selector', fingerprint);
  expect(readFileSync(path, 'utf8')).not.toContain('secret-selector');
  expect(loadFingerprint(directory, 'secret-selector')).toEqual(fingerprint);
  expect(stableSignals([fingerprint, fingerprint]).find((item) => item.field === 'name')?.stability).toBe(1);
});

test('page matching reports conflicting assignments explicitly', () => {
  const target = { role: 'button', name: 'Save', scope: 'Profile' };
  const result = matchPage([{ locatorId: 'one', target }, { locatorId: 'two', target }], [{ id: 'save', ...target }]);
  expect(result.applicable).toBe(false);
  expect(result.conflicts).toEqual([{ candidateId: 'save', locatorIds: ['one', 'two'] }]);
});
