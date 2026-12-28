import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { proposeRepair, type Identity, type RepairRequest } from './repair';

export type TemporalSample = { elapsedMs: number; count: number; visible: boolean; enabled: boolean };
export type Fingerprint = {
  evidenceVersion: 1; identity: Identity; recordedAt: string;
  visible: boolean; enabled: boolean; siblingIndex: number;
  visualRegion: string; attributeHashes: Record<string, string>;
};
export const digest = (text: string) => createHash('sha256').update(text).digest('hex');

/** Raw DOM attributes and visible text are hashed before persistence. */
export function saveFingerprint(directory: string, selector: string, fingerprint: Fingerprint) {
  const path = join(directory, digest(selector) + '.json');
  const previous: Fingerprint[] = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).history : [];
  const history = [...previous, fingerprint].slice(-20);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ evidenceVersion: 1, history }, null, 2) + '\n', { mode: 0o600 });
  return path;
}

export function loadFingerprint(directory: string, selector: string): Fingerprint | undefined {
  const path = join(directory, digest(selector) + '.json');
  if (!existsSync(path)) return undefined;
  const record = JSON.parse(readFileSync(path, 'utf8'));
  if (record.evidenceVersion !== 1 || !Array.isArray(record.history)) throw new Error('Invalid fingerprint schema.');
  return record.history.at(-1);
}

export function classify(failure: RepairRequest['failure'], samples: TemporalSample[] = [],
  history: { outcome: 'passed' | 'failed'; durationMs: number }[] = []) {
  if (failure === 'assertion_mismatch') {
    return { classification: 'unsupported', retryRecommended: false } as const;
  }
  if (samples.some((sample) => sample.count > 1)) return { classification: 'ambiguous', retryRecommended: false } as const;
  if (failure === 'unknown') return { classification: 'unsupported', retryRecommended: false } as const;
  const appeared = samples.some((sample) => sample.count > 0);
  const disappeared = appeared && samples.at(-1)?.count === 0;
  const mixed = history.some((item) => item.outcome === 'passed') && history.some((item) => item.outcome === 'failed');
  if (disappeared || mixed) return { classification: 'flaky_suspect', retryRecommended: true } as const;
  if (failure === 'timing' || appeared) return { classification: 'timing', retryRecommended: true } as const;
  return { classification: 'locator_missing', retryRecommended: false } as const;
}

export function matchPage(targets: { locatorId: string; target: Identity }[], candidates: RepairRequest['candidates']) {
  const proposals = targets.map(({ locatorId, target }) => ({
    locatorId, repair: proposeRepair({ failure: 'locator_missing', knownTarget: target, candidates }),
  }));
  const owners = new Map<string, string[]>();
  for (const item of proposals) if (item.repair.status === 'proposed') {
    const ids = owners.get(item.repair.candidateId) ?? [];
    owners.set(item.repair.candidateId, [...ids, item.locatorId]);
  }
  const conflicts = [...owners].filter(([, ids]) => ids.length > 1)
    .map(([candidateId, locatorIds]) => ({ candidateId, locatorIds }));
  return { evidenceVersion: 1, proposals, conflicts, applicable: conflicts.length === 0 };
}

export function stableSignals(history: Fingerprint[]) {
  return ['testId', 'role', 'name', 'scope'].map((field) => {
    const values = history.map((item) => JSON.stringify(item.identity[field as keyof Identity] ?? null));
    const present = values.filter((value) => value !== 'null');
    return { field, stability: present.length === history.length && new Set(present).size === 1 ? 1 : 0 };
  });
}
