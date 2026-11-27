import type { Input } from './api';
import type { Skill } from './assessment-data';

type CreateConvInput = Input<'/api/v1/ai-practice/conversations'>;
export type ConversationScenarioKind = NonNullable<CreateConvInput['scenario_kind']>;
export type ConversationDifficultyBand = NonNullable<CreateConvInput['difficulty_band']>;

export interface ConversationScenarioItem {
  kind: ConversationScenarioKind;
  label: string;
  shortDesc: string;
}

export const CONVERSATION_SCENARIO_ITEMS: readonly ConversationScenarioItem[] = [
  {
    kind: 'weakness_focus',
    label: 'Điểm yếu',
    shortDesc: 'Từ bản đồ tri thức',
  },
  {
    kind: 'daily_life',
    label: 'Hằng ngày',
    shortDesc: 'Sinh hoạt, du lịch',
  },
  {
    kind: 'workplace',
    label: 'Công sở',
    shortDesc: 'Họp, phỏng vấn',
  },
  {
    kind: 'ielts_speaking',
    label: 'IELTS 1-1',
    shortDesc: 'Part 1–3',
  },
  {
    kind: 'free_talk',
    label: 'Tự do',
    shortDesc: 'Chủ đề bất kỳ',
  },
] as const;

export const CONVERSATION_DIFFICULTY_ITEMS: ReadonlyArray<{
  band: ConversationDifficultyBand;
  label: string;
}> = [
  { band: 'foundation', label: 'Nền tảng' },
  { band: 'core', label: 'Trọng tâm' },
  { band: 'stretch', label: 'Mở rộng' },
];

export const CONVERSATION_ERROR_CATEGORY_LABELS: Record<string, string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  coherence: 'Mạch lạc',
};

export function formatTurnProgressLabel(studentTurns: number, maxTurns: number): string {
  const safeCurrent = Math.max(0, Math.trunc(studentTurns));
  const safeMax = Math.max(1, Math.trunc(maxTurns));
  return `${safeCurrent}/${safeMax} lượt`;
}

export function parsePracticeDeepLinks(searchParams: URLSearchParams): {
  activeTab: 'practice' | 'conversation';
  focusReviewDeck: boolean;
  topicHint: string;
  reviewSkill: Skill | '';
} {
  const modeParam = searchParams.get('che-do');
  const activeTab = modeParam === 'tro-chuyen' ? 'conversation' : 'practice';
  const focusReviewDeck = searchParams.get('on-the') === '1';
  const topicHint = (searchParams.get('chu-de') ?? '').trim().slice(0, 200);
  const rawSkill = searchParams.get('ky-nang');
  const reviewSkill: Skill | '' =
    rawSkill === 'listening' ||
    rawSkill === 'speaking' ||
    rawSkill === 'reading' ||
    rawSkill === 'writing'
      ? rawSkill
      : '';

  return {
    activeTab,
    focusReviewDeck,
    topicHint,
    reviewSkill,
  };
}

export function speakBrowserEnglish(text: string, rate = 0.95): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = rate;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore browser TTS unavailability silently
  }
}

export function stopBrowserSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cleanup errors
    }
  }
}
