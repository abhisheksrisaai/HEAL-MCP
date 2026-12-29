import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { normalize, proposeRepair, type Identity, type RepairRequest, type Candidate, type TreeContext } from './repair';

export type TemporalSample = { elapsedMs: number; count: number; visible: boolean; enabled: boolean };
export type Fingerprint = {
  evidenceVersion: 1; identity: Identity; recordedAt: string;
  visible: boolean; enabled: boolean; siblingIndex: number;
  visualRegion: string; attributeHashes: Record<string, string>;
  context?: TreeContext; trustedIdHash?: string;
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

export function fingerprintHistory(directory: string, selector: string): Fingerprint[] {
  const path = join(directory, digest(selector) + '.json');
  if (!existsSync(path)) return [];
  const record = JSON.parse(readFileSync(path, 'utf8'));
  if (record.evidenceVersion !== 1 || !Array.isArray(record.history)) throw new Error('Invalid fingerprint schema.');
  return record.history;
}

export function loadFingerprint(directory: string, selector: string): Fingerprint | undefined {
  return fingerprintHistory(directory, selector).at(-1);
}

function normalizedIdentity(identity: Identity) {
  const scopes = [identity.scope ?? []].flat().map(normalize);
  return [normalize(identity.role ?? ''), normalize(identity.name ?? ''), ...scopes];
}

export function anchorStatus(history: Fingerprint[], enabled: boolean) {
  const absent = (reason: string) => ({ anchor: 'absent', anchorReason: reason, hashes: undefined } as const);
  if (!enabled) return absent('disabled');
  if (history.length < 2) return absent('insufficient_recordings');
  const [a, b] = history.slice(-2);
  if (a.identity.testId || b.identity.testId) return absent('test_id_preferred');
  if (!a.trustedIdHash || !b.trustedIdHash) return absent('no_trusted_id');
  if (a.trustedIdHash !== b.trustedIdHash) return absent('id_changed');
  if (a.attributeHashes.elementId !== a.trustedIdHash || b.attributeHashes.elementId !== b.trustedIdHash ||
      !/^[a-f0-9]{64}$/.test(a.trustedIdHash) || a.trustedIdHash === digest('')) return absent('invalid_id_hash');
  if (a.recordedAt === b.recordedAt) return absent('duplicate_recording');
  if (!a.visible || !b.visible || !a.enabled || !b.enabled) return absent('not_actionable');
  const first = normalizedIdentity(a.identity);
  const second = normalizedIdentity(b.identity);
  if (second.length < 3 || second.some(value => !value)) return absent('incomplete_identity');
  if (first.length !== second.length || first.some((value, i) => value !== second[i])) return absent('identity_changed');
  return {anchor: 'engaged' as const, anchorReason: 'consistent_recordings', hashes: [a.trustedIdHash, b.trustedIdHash]};
}

export function stableIds(history: Fingerprint[]) {
  return anchorStatus(history, true).hashes;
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

export function alignTrees(baselines: { locatorId: string; fingerprint: Fingerprint }[], candidates: Candidate[]) {
  // Build a bipartite graph from semantic identity plus recorded tree context.
  // Context can remove ambiguous edges; it never overrides identity conflicts.
  const graph = baselines.map(({ locatorId, fingerprint }) => {
    const original = proposeRepair({ failure: 'locator_missing', knownTarget: fingerprint.identity, candidates });
    if (original.status === 'proposed' || !fingerprint.context) return { locatorId, repair: original };
    const context = fingerprint.context;
    const compatible = candidates.filter((candidate) => {
      const current = candidate.context;
      if (!current || !context.previous && !context.next) return false;
      return (!context.previous || normalize(context.previous) === normalize(current.previous ?? '')) &&
        (!context.next || normalize(context.next) === normalize(current.next ?? '')) &&
        context.ancestors.every((label) => current.ancestors.some((item) => normalize(item) === normalize(label)));
    });
    return { locatorId, repair: proposeRepair({
      failure: 'locator_missing', knownTarget: fingerprint.identity, candidates: compatible,
    }) };
  });
  const ownership = new Map<string, string[]>();
  for (const { locatorId, repair } of graph) if (repair.status === 'proposed') {
    ownership.set(repair.candidateId, [...ownership.get(repair.candidateId) ?? [], locatorId]);
  }
  const conflicts = [...ownership].filter(([, owners]) => owners.length > 1)
    .map(([candidateId, locatorIds]) => ({ candidateId, locatorIds }));
  return { evidenceVersion: 1, proposals: graph, conflicts, applicable: conflicts.length === 0,
    algorithm: 'semantic-context-bipartite' };
}

export function failureHistory(path: string | undefined, selector: string) {
  if (!path || !existsSync(path)) return [];
  const records = readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  return records.filter((item) => item.event === 'locator_check' && item.locatorHash === digest(selector))
    .slice(-20).map((item) => ({ outcome: item.outcome as 'passed' | 'failed', durationMs: item.durationMs as number }));
}

export function matchesPattern(value: string, pattern: string): boolean {
  const escaped = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp('^' + escaped + '$').test(value);
}

export function preferredLocator(history: Fingerprint[]) {
  const current = history.at(-1);
  if (!current) return { strategy: 'unavailable', warning: 'missing_history' };
  const stable = new Set(stableSignals(history).filter((item) => item.stability === 1).map((item) => item.field));
  if (stable.has('testId')) return { strategy: 'testId', identity: { testId: current.identity.testId } };
  if (['role', 'name', 'scope'].every((field) => stable.has(field))) {
    return { strategy: 'role_name_scope', identity: current.identity };
  }
  if (stable.has('name') && current.context?.previous && history.every((item) => item.context?.previous === current.context?.previous)) {
    return { strategy: 'name_neighborhood', identity: current.identity, context: current.context, warning: 'requires_review' };
  }
  return { strategy: 'position', index: current.siblingIndex, warning: 'unstable_identity_do_not_apply' };
}
