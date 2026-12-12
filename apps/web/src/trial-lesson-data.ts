export const TRIAL_LESSON_PATH = '/hoc-thu';

export type TrialTrackId = 'career' | 'communication' | 'exam';

export const TRIAL_TRACK_ORDER: readonly TrialTrackId[] = ['career', 'communication', 'exam'];

export const TRIAL_TRACK_LABELS: Readonly<Record<TrialTrackId, string>> = {
  career: 'Tiếng Anh công việc & phỏng vấn',
  communication: 'Giao tiếp hằng ngày',
  exam: 'Luyện thi & chứng chỉ',
};

const TRIAL_REGISTRATION_GOALS: Readonly<Record<TrialTrackId, string>> = {
  career: 'Tiếng Anh cho công việc và phỏng vấn',
  communication: 'Giao tiếp tiếng Anh hằng ngày',
  exam: 'Luyện thi và nâng điểm chứng chỉ',
};

export function isTrialTrackId(value: unknown): value is TrialTrackId {
  return value === 'career' || value === 'communication' || value === 'exam';
}

export function registrationGoalForTrack(trackId: TrialTrackId): string {
  return TRIAL_REGISTRATION_GOALS[trackId];
}
