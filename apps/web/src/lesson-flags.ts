export type LessonFlags = {
  has_notes?: boolean | undefined;
  has_feedback?: boolean | undefined;
};

/**
 * Preserve computed read-only flags (`has_notes`, `has_feedback`) across lesson
 * mutation responses (`POST /cancellations`, `PATCH /meeting-link`,
 * `POST /completions`) that return the raw lesson row without query-time flags.
 */
export function preserveLessonFlags<T extends object, N extends object = T>(
  previous: T & LessonFlags,
  next: N & LessonFlags,
  overrides?: LessonFlags,
): N & LessonFlags {
  const hasNotes = overrides?.has_notes ?? next.has_notes ?? previous.has_notes;
  const hasFeedback = overrides?.has_feedback ?? next.has_feedback ?? previous.has_feedback;
  return {
    ...next,
    ...(hasNotes !== undefined && { has_notes: hasNotes }),
    ...(hasFeedback !== undefined && { has_feedback: hasFeedback }),
  };
}
