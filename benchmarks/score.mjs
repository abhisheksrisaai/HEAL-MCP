export function score(expected, clicked, originalAssertionPassed) {
  if (!originalAssertionPassed) return 'replay_failed';
  if (expected !== null && clicked === expected) return 'correct_repair';
  return 'false_pass';
}

export function scoreRefusal(expected) {
  return expected === null ? 'correct_refusal' : 'missed_repair';
}
