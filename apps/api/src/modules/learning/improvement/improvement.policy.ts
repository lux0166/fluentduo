export const IMPROVEMENT_POLICY = 'improvement-v1' as const;
export const IMPROVEMENT_OUTCOMES = ['needs_practice', 'with_support', 'independent'] as const;
export type ImprovementOutcome = (typeof IMPROVEMENT_OUTCOMES)[number];

// Ignore presentation changes; changing options does not make the same question new.
export function normalizedPrompt(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}
export function hasImproved(before: ImprovementOutcome, after: ImprovementOutcome): boolean {
  return IMPROVEMENT_OUTCOMES.indexOf(after) > IMPROVEMENT_OUTCOMES.indexOf(before);
}
