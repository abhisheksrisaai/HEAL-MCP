const identityFields = ['role', 'name', 'scope'] as const;
type IdentityField = typeof identityFields[number];
type TargetIdentity = Record<IdentityField, string>;

export type RepairRequest = {
  failure: 'locator_missing' | 'assertion_mismatch' | 'timing' | 'unknown';
  knownTarget?: TargetIdentity;
  candidates: ReadonlyArray<Partial<TargetIdentity> & { id: string }>;
};

type CandidateEvidence = {
  candidateId: string;
  matches: IdentityField[];
  conflicts: IdentityField[];
  missing: IdentityField[];
};

type Refusal = 'unsupported_failure' | 'insufficient_evidence' | 'no_matching_target' | 'ambiguous_target';

export function diagnoseFailure({ failure, knownTarget }: Pick<RepairRequest, 'failure' | 'knownTarget'>) {
  if (failure !== 'locator_missing') {
    return { failure, eligible: false, reason: 'unsupported_failure' } as const;
  }
  if (!knownTarget || identityFields.some((field) => !knownTarget[field].trim())) {
    return { failure, eligible: false, reason: 'insufficient_evidence' } as const;
  }
  return { failure, eligible: true, target: knownTarget } as const;
}

export type RepairResult = (
  | { status: 'proposed'; candidateId: string; locator: TargetIdentity }
  | { status: 'refused'; reason: Refusal }
) & { evidence: CandidateEvidence[] };

/** Propose a scoped locator from captured evidence. Browser verification happens separately. */
export function proposeRepair({ failure, knownTarget, candidates }: RepairRequest): RepairResult {
  const diagnosis = diagnoseFailure({ failure, knownTarget });
  if (!diagnosis.eligible) return { status: 'refused', reason: diagnosis.reason, evidence: [] };
  const target = diagnosis.target;

  const evidence = candidates.map((candidate): CandidateEvidence => {
    const comparison: CandidateEvidence = { candidateId: candidate.id, matches: [], conflicts: [], missing: [] };
    for (const field of identityFields) {
      const value = candidate[field];
      if (!value?.trim()) comparison.missing.push(field);
      else if (value === target[field]) comparison.matches.push(field);
      else comparison.conflicts.push(field);
    }
    return comparison;
  });

  const plausible = evidence.filter((item) => item.conflicts.length === 0);
  const matches = plausible.filter((item) => item.missing.length === 0);
  if (matches.length > 1) return { status: 'refused', reason: 'ambiguous_target', evidence };
  if (plausible.length > matches.length) return { status: 'refused', reason: 'insufficient_evidence', evidence };
  const match = matches[0];
  if (!match) return { status: 'refused', reason: 'no_matching_target', evidence };

  return { status: 'proposed', candidateId: match.candidateId, locator: { ...target }, evidence };
}
