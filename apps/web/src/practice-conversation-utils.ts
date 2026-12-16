import type { Input } from './api';
import type { Skill } from './assessment-data';

type CreateConvInput = Input<'/api/v1/ai-practice/conversations'>;
export type ConversationScenarioKind = NonNullable<CreateConvInput['scenario_kind']>;
export type ConversationDifficultyBand = NonNullable<CreateConvInput['difficulty_band']>;
export type ConversationStudioMode = 'free' | 'roleplay' | 'ielts';
export type CefrSpeedCode = 'A2' | 'B1' | 'B2' | 'C1';
export type IeltsPartFilter = 'all' | 'part1' | 'part2' | 'part3';

export const RESCUE_MESSAGE_TEXT = 'dịch giúp';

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

export interface CefrSpeedOption {
  code: CefrSpeedCode;
  levelLabel: string;
  playbackRate: number;
  difficultyBand: ConversationDifficultyBand;
}

export const CEFR_SPEED_OPTIONS: readonly CefrSpeedOption[] = [
  { code: 'A2', levelLabel: 'Cơ bản', playbackRate: 0.82, difficultyBand: 'foundation' },
  { code: 'B1', levelLabel: 'Trung cấp', playbackRate: 0.95, difficultyBand: 'core' },
  { code: 'B2', levelLabel: 'Khá', playbackRate: 1.05, difficultyBand: 'core' },
  { code: 'C1', levelLabel: 'Nâng cao', playbackRate: 1.15, difficultyBand: 'stretch' },
] as const;

export interface RoleplayPreset {
  id: string;
  title: string;
  roleLabel: string;
  scenarioKind: ConversationScenarioKind;
  topicHint: string;
  roleDescription: string;
}

export const ROLEPLAY_PRESETS: readonly RoleplayPreset[] = [
  {
    id: 'cafe',
    title: 'Quán cà phê',
    roleLabel: 'Khách hàng & Nhân viên pha chế',
    scenarioKind: 'daily_life',
    topicHint: 'Ordering coffee and adjusting a drink order at a café',
    roleDescription:
      'Bạn là khách gọi đồ uống tại quán cà phê, hỏi thành phần sữa ít đường và nhờ đổi ly khi nhận nhầm món.',
  },
  {
    id: 'airport',
    title: 'Sân bay',
    roleLabel: 'Hành khách & Nhân viên quầy thủ tục',
    scenarioKind: 'daily_life',
    topicHint: 'Airport check-in, boarding gate inquiry, and delayed luggage',
    roleDescription:
      'Bạn làm thủ tục ký gửi hành lý tại sân bay, hỏi thông tin đổi cổng bay và cách nhận lại hành lý đến trễ.',
  },
  {
    id: 'client_meeting',
    title: 'Họp khách hàng',
    roleLabel: 'Thành viên dự án & Khách hàng',
    scenarioKind: 'workplace',
    topicHint: 'Project progress update and timeline alignment with a client',
    roleDescription:
      'Bạn cập nhật tiến độ tuần này cho khách hàng quốc tế, giải thích lý do trễ nhẹ một hạng mục và chốt lịch bàn giao mới.',
  },
  {
    id: 'restaurant_issue',
    title: 'Xử lý sự cố nhà hàng',
    roleLabel: 'Thực khách & Quản lý nhà hàng',
    scenarioKind: 'daily_life',
    topicHint: 'Politely resolving a wrong dish and long wait at a restaurant',
    roleDescription:
      'Món chính bạn đặt ra chậm và khác yêu cầu ban đầu; bạn trao đổi lịch sự với quản lý để đổi món hoặc điều chỉnh hóa đơn.',
  },
  {
    id: 'job_interview',
    title: 'Phỏng vấn xin việc',
    roleLabel: 'Ứng viên & Quản lý tuyển dụng',
    scenarioKind: 'workplace',
    topicHint: 'Behavioral job interview about teamwork and problem solving',
    roleDescription:
      'Bạn giới thiệu kinh nghiệm gần nhất và trả lời câu hỏi tình huống về cách giải quyết áp lực thời hạn trong nhóm.',
  },
] as const;

export interface IeltsSpeakingTopic {
  id: string;
  part: Exclude<IeltsPartFilter, 'all'>;
  partLabel: string;
  title: string;
  topicHint: string;
  roleDescription: string;
}

export const IELTS_SPEAKING_TOPICS: readonly IeltsSpeakingTopic[] = [
  {
    id: 'p1-work-study',
    part: 'part1',
    partLabel: 'Part 1',
    title: 'Công việc & Học tập hằng ngày',
    topicHint: 'IELTS Speaking Part 1: Work, study habits, and daily schedule',
    roleDescription:
      'Giám khảo IELTS hỏi ngắn 3–4 câu Part 1 về công việc, học tập và thói quen hằng ngày.',
  },
  {
    id: 'p1-hometown',
    part: 'part1',
    partLabel: 'Part 1',
    title: 'Quê hương & Giao thông đô thị',
    topicHint: 'IELTS Speaking Part 1: Hometown, local transport, and recent changes',
    roleDescription:
      'Giám khảo IELTS hỏi Part 1 về nơi bạn sống, giao thông địa phương và sự thay đổi gần đây.',
  },
  {
    id: 'p2-skill',
    part: 'part2',
    partLabel: 'Part 2',
    title: 'Kể về một kỹ năng bạn mới học',
    topicHint: 'IELTS Speaking Part 2: Describe a practical skill you recently learned',
    roleDescription:
      'Giám khảo IELTS dẫn phần nói dài Part 2 về một kỹ năng thực tế bạn mới học và hỏi thêm câu nối.',
  },
  {
    id: 'p2-trip',
    part: 'part2',
    partLabel: 'Part 2',
    title: 'Kể về một chuyến đi đáng nhớ',
    topicHint: 'IELTS Speaking Part 2: Describe a memorable journey or trip',
    roleDescription:
      'Giám khảo IELTS dẫn Part 2 yêu cầu mô tả chuyến đi đáng nhớ, trải nghiệm nổi bật và bài học rút ra.',
  },
  {
    id: 'p3-remote-work',
    part: 'part3',
    partLabel: 'Part 3',
    title: 'Làm việc từ xa & Hiệu suất',
    topicHint: 'IELTS Speaking Part 3: Remote work, productivity, and work-life balance',
    roleDescription:
      'Giám khảo IELTS thảo luận chuyên sâu Part 3 về xu hướng làm việc linh hoạt và cân bằng cuộc sống.',
  },
  {
    id: 'p3-tech-education',
    part: 'part3',
    partLabel: 'Part 3',
    title: 'Công nghệ trong giáo dục',
    topicHint: 'IELTS Speaking Part 3: How technology changes language learning and classrooms',
    roleDescription:
      'Giám khảo IELTS đặt câu hỏi phản biện Part 3 về vai trò của công nghệ và giáo viên trong học ngoại ngữ.',
  },
] as const;

export const CONVERSATION_ERROR_CATEGORY_LABELS: Record<string, string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  coherence: 'Mạch lạc',
};

export function getCefrPlaybackRate(code?: string | null): number {
  const found = CEFR_SPEED_OPTIONS.find((item) => item.code === code);
  return found ? found.playbackRate : 0.95;
}

export function mapCefrToDifficultyBand(code: CefrSpeedCode): ConversationDifficultyBand {
  const found = CEFR_SPEED_OPTIONS.find((item) => item.code === code);
  return found ? found.difficultyBand : 'core';
}

export function filterIeltsTopicsByPart(part: IeltsPartFilter): readonly IeltsSpeakingTopic[] {
  if (part === 'all') return IELTS_SPEAKING_TOPICS;
  return IELTS_SPEAKING_TOPICS.filter((topic) => topic.part === part);
}

export function shouldToggleSpacebarMic(
  eventLike: {
    code: string;
    repeat?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
  },
  context: {
    active: boolean;
    busy: boolean;
    targetTagName?: string | null;
    isContentEditable?: boolean;
    insideInteractive?: boolean;
  },
): boolean {
  if (!context.active || context.busy) return false;
  if (eventLike.code !== 'Space') return false;
  if (eventLike.repeat || eventLike.ctrlKey || eventLike.metaKey || eventLike.altKey) {
    return false;
  }
  const tag = (context.targetTagName ?? '').toUpperCase();
  if (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    tag === 'A'
  ) {
    return false;
  }
  if (context.isContentEditable || context.insideInteractive) {
    return false;
  }
  return true;
}

export function formatConversationDuration(
  durationSeconds?: number | null,
  createdAt?: string | null,
  completedAt?: string | null,
): string {
  let seconds: number | null =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds >= 0
      ? Math.round(durationSeconds)
      : null;

  if (seconds === null && createdAt && completedAt) {
    const diffMs = Date.parse(completedAt) - Date.parse(createdAt);
    if (Number.isFinite(diffMs) && diffMs >= 0) {
      seconds = Math.round(diffMs / 1000);
    }
  }

  if (seconds === null) return '';
  if (seconds < 60) {
    return `${Math.max(1, seconds)} giây`;
  }
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${mins} phút ${rem} giây` : `${mins} phút`;
}

export interface MicroCorrectionTurnLike {
  id: string;
  speaker: 'assistant' | 'student' | string;
  content_text: string;
  micro_correction?: {
    has_error?: boolean;
    category?: string | null;
    natural_version?: string | null;
    short_tip_vi?: string | null;
  } | null;
}

export interface LiveMicroCorrectionItem {
  turnId: string;
  learnerText: string;
  naturalVersion: string;
  category: string;
  tipVi: string;
}

function normalizeForMicroCorrectionCompare(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .replace(/(?:^|(?<=\s))'+|'+(?=\s|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isMeaningfulMicroCorrection(
  learnerText: string,
  naturalVersion: string | null | undefined,
): boolean {
  const trimmedNatural = naturalVersion?.trim() ?? '';
  if (!trimmedNatural || /[-\u2013\u2014]\s*$/.test(trimmedNatural)) {
    return false;
  }
  const comparableNatural = normalizeForMicroCorrectionCompare(trimmedNatural);
  if (!comparableNatural) return false;
  return comparableNatural !== normalizeForMicroCorrectionCompare(learnerText);
}

export function extractLiveMicroCorrections(
  turns: readonly MicroCorrectionTurnLike[],
): LiveMicroCorrectionItem[] {
  const out: LiveMicroCorrectionItem[] = [];
  for (const turn of turns) {
    if (turn.speaker !== 'student') continue;
    const fix = turn.micro_correction;
    if (!fix?.has_error || !isMeaningfulMicroCorrection(turn.content_text, fix.natural_version)) {
      continue;
    }
    const naturalVersion = fix.natural_version?.trim() ?? '';
    out.push({
      turnId: turn.id,
      learnerText: turn.content_text,
      naturalVersion,
      category: fix.category ?? 'grammar',
      tipVi: fix.short_tip_vi?.trim() ?? '',
    });
  }
  return out;
}

export function countConversationErrors(item: {
  error_count?: number | null | undefined;
  summary_payload?: { errors?: readonly unknown[] } | null | undefined;
  turns?: readonly MicroCorrectionTurnLike[] | undefined;
}): number {
  if (typeof item.error_count === 'number' && Number.isFinite(item.error_count)) {
    return Math.max(0, Math.trunc(item.error_count));
  }
  const summaryErrors = item.summary_payload?.errors?.length ?? 0;
  if (summaryErrors > 0) return summaryErrors;
  if (item.turns) return extractLiveMicroCorrections(item.turns).length;
  return 0;
}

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
