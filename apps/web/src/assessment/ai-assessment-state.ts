export function countAiEnglishWords(text: string): number {
  const matches = text.match(/\b(?:[a-zA-Z]{2,}|[aAI])\b/g);
  return matches ? matches.length : 0;
}

export function formatAiExamShortCode(generationId: string): string {
  return generationId.replace(/-/g, '').slice(0, 8).toUpperCase();
}

export function describeAiWritingReadiness(
  wordCount: number,
  minWords: number,
): 'empty' | 'too_short' | 'minimum_met' | 'target_met' {
  if (wordCount <= 0) return 'empty';
  if (wordCount < 10) return 'too_short';
  if (wordCount < minWords) return 'minimum_met';
  return 'target_met';
}
