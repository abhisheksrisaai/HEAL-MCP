const fields = ['testId', 'role', 'name', 'scope', 'elementId', 'tag', 'inputType', 'placeholder'] as const;
type Field = typeof fields[number];
export type Identity = Partial<Record<Exclude<Field, 'scope'>, string>> & { scope?: string | string[] };
export type TreeContext = { ancestors: string[]; container: string[]; siblingIndex: number; previous?: string; next?: string };
export type Candidate = Identity & { id: string; domIdHash?: string; observedAbsent?: (Field | 'domIdHash')[]; captureTier?: 1 | 2; context?: TreeContext };
export type MatchingConfig = { threshold?: number; margin?: number };
export type RepairRequest = {
  failure: 'locator_missing' | 'assertion_mismatch' | 'timing' | 'unknown';
  knownTarget?: Identity;
  candidates: ReadonlyArray<Candidate>;
  evidenceVersion?: number | string;
  matchingConfig?: MatchingConfig;
  stableIdHistory?: string[];
  temporal?: { elapsedMs: number; count: number; visible: boolean; enabled: boolean }[];
  failureHistory?: { outcome: 'passed' | 'failed'; durationMs: number }[];
};
type Refusal = 'unsupported_failure' | 'insufficient_evidence' | 'no_matching_target' | 'ambiguous_target' | 'low_confidence' | 'insufficient_margin';
export type CandidateEvidence = {
  candidateId: string;
  matches: (Field | 'domIdHash')[];
  conflicts: (Field | 'domIdHash')[];
  missing: (Field | 'domIdHash')[];
  score: number; possibleScore: number; scopeLevel?: number;
};
export type RepairResult = (
  | { status: 'proposed'; candidateId: string; locator: Identity; tier: 'proposed'; confidence: number }
  | { status: 'refused'; reason: Refusal; tier: 'proposed'; confidence: number }
) & { evidence: CandidateEvidence[]; evidenceVersion: 1 };

export function normalize(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase('und')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && normalize(value).length > 0;
}

function scopeValues(value: string | string[] | undefined): string[] {
  return Array.isArray(value) ? value.filter(nonempty) : nonempty(value) ? [value] : [];
}

function nameSimilarity(a: string, b: string): number {
  if (normalize(a) === normalize(b)) return 1;
  const first = new Set(normalize(a).split(' '));
  const second = new Set(normalize(b).split(' '));
  const overlap = [...first].filter((word) => second.has(word)).length;
  return overlap / Math.max(first.size, second.size);
}

function weights(target: Identity): Partial<Record<Field, number>> {
  if (nonempty(target.testId)) {
    const rest = fields.filter((field) => field !== 'testId' && field !== 'role'
      && (field === 'scope' ? scopeValues(target.scope).length : nonempty(target[field])));
    const roleWeight = nonempty(target.role) ? 0.1 : 0;
    const restWeight = rest.length ? (0.2 - roleWeight) / rest.length : 0;
    const testIdWeight = rest.length ? 0.8 : 1 - roleWeight;
    return {
      testId: testIdWeight,
      ...(roleWeight ? { role: roleWeight } : {}),
      ...Object.fromEntries(rest.map((field) => [field, restWeight])),
    };
  }
  const base: Partial<Record<Field, number>> = {
    testId: 0.55, role: 0.12, name: 0.23, scope: 0.23,
    elementId: 0.25, tag: 0.06, inputType: 0.06, placeholder: 0.12,
  };
  const active = fields.filter((field) => field === 'scope' ? scopeValues(target.scope).length : nonempty(target[field]));
  const total = active.reduce((sum, field) => sum + (base[field] ?? 0), 0);
  return Object.fromEntries(active.map((field) => [field, (base[field] ?? 0) / total]));
}

export function diagnoseFailure({ failure, knownTarget, temporal = [], failureHistory = [] }: Pick<RepairRequest, 'failure' | 'knownTarget' | 'temporal' | 'failureHistory'>) {
  const mixed = failureHistory.some((item) => item.outcome === 'passed') && failureHistory.some((item) => item.outcome === 'failed');
  const appeared = temporal.some((item) => item.count > 0);
  const classification = failure === 'assertion_mismatch' ? 'unsupported'
    : temporal.some((item) => item.count > 1) ? 'ambiguous'
      : failure === 'unknown' ? 'unsupported'
      : mixed || (appeared && temporal.at(-1)?.count === 0) ? 'flaky_suspect'
        : failure === 'timing' || appeared ? 'timing' : 'locator_missing';
  const extra = { classification, retryRecommended: classification === 'timing' || classification === 'flaky_suspect' };
  if (failure !== 'locator_missing' || classification !== 'locator_missing') return { failure, eligible: false, reason: 'unsupported_failure', evidenceVersion: 1, ...extra } as const;
  const hasTestId = nonempty(knownTarget?.testId);
  const hasAccessibleIdentity = nonempty(knownTarget?.role) && nonempty(knownTarget?.name)
    && scopeValues(knownTarget?.scope).length > 0;
  if (!hasTestId && !hasAccessibleIdentity) {
    return { failure, eligible: false, reason: 'insufficient_evidence', evidenceVersion: 1, ...extra } as const;
  }
  return { failure, eligible: true, target: knownTarget!, evidenceVersion: 1, ...extra } as const;
}

/** Deterministic proposal only. No browser action is performed here. */
export function proposeRepair({ failure, knownTarget, candidates, matchingConfig, temporal, failureHistory, stableIdHistory }: RepairRequest): RepairResult {
  const diagnosis = diagnoseFailure({ failure, knownTarget, temporal, failureHistory });
  const refused = (reason: Refusal, evidence: CandidateEvidence[] = [], confidence = 0): RepairResult =>
    ({ status: 'refused', reason, tier: 'proposed', confidence, evidence, evidenceVersion: 1 });
  if (!diagnosis.eligible) return refused(diagnosis.reason);
  if (new Set(candidates.map(item => item.id)).size !== candidates.length) return refused('ambiguous_target');
  const target = diagnosis.target;
  // A trusted, exact historic ID uses the existing test-ID weight distribution.
  // Require independent semantic corroboration and never replace a supplied test ID.
  const anchor = stableIdHistory?.[0];
  if (stableIdHistory && (!anchor || !/^[a-f0-9]{64}$/.test(anchor) ||
      stableIdHistory.length < 2 || !stableIdHistory.every(value => value === anchor) ||
      Object.keys(target).some(key => !['role', 'name', 'scope'].includes(key)))) {
    return refused('insufficient_evidence');
  }
  const fieldWeights = anchor ? weights({...target, testId: anchor}) : weights(target);
  let threshold = matchingConfig?.threshold ?? 0.85;
  let margin = matchingConfig?.margin ?? 0.15;
  if (![threshold, margin].every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) {
    throw new RangeError('Matching threshold and margin must be between 0 and 1.');
  }
  const evidence = candidates.map((candidate): CandidateEvidence => {
    const result: CandidateEvidence = { candidateId: candidate.id, matches: [], conflicts: [], missing: [], score: 0, possibleScore: 0 };
    for (const field of fields) {
      const weight = fieldWeights[field];
      if (weight === undefined) continue;
      if (anchor && field === 'testId') {
        if (!candidate.domIdHash) {
          result.missing.push('domIdHash');
          // An observed ID-less element cannot own the historical key.
          // Missing data from a partial capture remains uncertain.
          if (!candidate.observedAbsent?.includes('domIdHash')) result.possibleScore += weight;
        } else if (candidate.domIdHash === anchor) {
          result.matches.push('domIdHash');
          result.score += weight;
          result.possibleScore += weight;
        } else result.conflicts.push('domIdHash');
        continue;
      }
      const expected = field === 'scope' ? scopeValues(target.scope) : [target[field] as string];
      const observed = field === 'scope' ? scopeValues(candidate.scope) : nonempty(candidate[field]) ? [candidate[field] as string] : [];
      if (!observed.length) {
        result.missing.push(field);
        if (!candidate.observedAbsent?.includes(field)) result.possibleScore += weight;
        continue;
      }
      // An unchanged outer container cannot corroborate a changed leaf and label.
      const leafOnly = anchor && field === 'scope';
      const level = observed.findIndex((value, index) => {
        if (leafOnly) return index === observed.length - 1 && normalize(value) === normalize(expected.at(-1)!);
        return expected.some(item => normalize(item) === normalize(value));
      });
      if (level >= 0) {
        result.matches.push(field);
        result.score += weight;
        result.possibleScore += weight;
        if (field === 'scope') result.scopeLevel = level;
      } else if (field === 'name' && !anchor) {
        const similarity = Math.max(...observed.flatMap((value) => expected.map((item) => nameSimilarity(item, value))));
        result.conflicts.push(field);
        result.score += weight * similarity;
        result.possibleScore += weight * similarity;
      } else {
        result.conflicts.push(field);
      }
    }
    result.score = Number(result.score.toFixed(6));
    result.possibleScore = Number(result.possibleScore.toFixed(6));
    return result;
  });
  const ranked = [...evidence].sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!best) return refused('no_matching_target', evidence);
  if (candidates.find((item) => item.id === best.candidateId)?.captureTier === 2) {
    threshold = Math.max(threshold, 0.98);
    margin = Math.max(margin, 0.25);
  }
  const confidence = best.score;
  if (best.missing.length && best.possibleScore >= threshold && best.score < threshold) {
    return refused('insufficient_evidence', evidence, confidence);
  }
  if (anchor) {
    if (candidates.filter(c => c.domIdHash === anchor).length > 1) return refused('ambiguous_target', evidence, confidence);
    if (!best.matches.includes('domIdHash')) return refused('no_matching_target', evidence, confidence);
    if (best.missing.length) return refused('insufficient_evidence', evidence, confidence);
    if (!best.matches.includes('role') || !(best.matches.includes('scope') || best.matches.includes('name'))) {
      return refused('no_matching_target', evidence, confidence);
    }
    // A second control still carrying the old identity contradicts the recorded ID.
    if (ranked.slice(1).some(item => item.matches.includes('role') && item.matches.includes('name') &&
        item.matches.includes('scope'))) return refused('ambiguous_target', evidence, confidence);
  }
  const testIdMatch = best.matches.includes('testId') || best.matches.includes('domIdHash');
  if (best.conflicts.some((field) => field !== 'name' && !(testIdMatch && field === 'scope'))) {
    return refused('no_matching_target', evidence, confidence);
  }
  if (best.score < threshold) return refused('low_confidence', evidence, confidence);
  const rival = ranked[1];
  if (rival && rival.score === best.score && rival.score >= threshold) return refused('ambiguous_target', evidence, confidence);
  if (ranked.slice(1).some((candidate) => candidate.possibleScore >= threshold && candidate.missing.length)) {
    return refused('insufficient_evidence', evidence, confidence);
  }
  if (rival && best.score - rival.score < margin) return refused('insufficient_margin', evidence, confidence);
  const chosen = candidates.find(c => c.id === best.candidateId)!;
  const locator = anchor ? {role: chosen.role, name: chosen.name, scope: chosen.scope} : { ...target };
  return { status: 'proposed', candidateId: best.candidateId, locator, tier: 'proposed', confidence, evidence, evidenceVersion: 1 };
}
