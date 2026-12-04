import { isTrialTrackId, type TrialTrackId } from './trial-lesson-data';

export type PlacementCefrLevel = 'A1' | 'A2' | 'B1' | 'B2';

export interface PlacementSnapshot {
  trackId: TrialTrackId;
  level: PlacementCefrLevel;
  listeningCorrect: number;
  listeningTotal?: number | undefined;
  readingCorrect: number;
  readingTotal?: number | undefined;
  writingStatus: 'incomplete' | 'needs_revision' | 'strong';
  speakingCheckedCount?: number | undefined;
  savedAt: string;
}

export interface SkillDiagnosis {
  key: 'listening' | 'reading' | 'writing' | 'speaking';
  label: string;
  status: 'focus' | 'solid';
  summary: string;
}

export interface PersonalizedCurriculumPhase {
  phaseNumber: 1 | 2 | 3;
  title: string;
  lessonRange: string;
  focusSkill: string;
  objectives: string[];
}

export interface PersonalizedCurriculum {
  trackId: TrialTrackId;
  level: PlacementCefrLevel;
  targetLevel: 'A2' | 'B1' | 'B2' | 'C1';
  estimatedWeeks: number;
  sessionsPerWeek: number;
  totalSessions: number;
  skillDiagnoses: SkillDiagnosis[];
  prioritySkills: string[];
  firstTrialLessonTitle: string;
  firstTrialLessonSummary: string;
  phases: PersonalizedCurriculumPhase[];
}

export interface SyllabusModuleInput {
  title: string;
  description?: string | null | undefined;
  lessons_count?: number | null | undefined;
}

export interface RecommendableCourse {
  id: string;
  code: string;
  title: string;
  description?: string | null | undefined;
  cefr_from?: string | null | undefined;
  cefr_to?: string | null | undefined;
  package_units: number;
  lesson_duration_minutes?: number | undefined;
  price_vnd: number;
  is_trial_eligible: boolean;
  syllabus_json?: readonly SyllabusModuleInput[] | undefined;
}

export interface CurriculumRecommendation {
  courseId: string;
  level: PlacementCefrLevel;
  matchReason: string;
  startingModuleIndex: number;
  startingModuleTitle: string;
  startingLessonNumber: number;
  totalSyllabusLessons: number;
  score: number;
}

export const PLACEMENT_STORAGE_KEY = 'fluentduo:placement-snapshot-v1';

const CEFR_ORDER: Readonly<Record<string, number>> = {
  'Pre-A1': 0,
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6,
};

const LEVEL_INFO: Readonly<Record<PlacementCefrLevel, { label: string; summary: string }>> = {
  A1: {
    label: 'Cơ bản · A1',
    summary:
      'Nên bắt đầu từ chặng nền tảng: mẫu câu ngắn, thì cơ bản và luyện phản xạ nghe – nói chậm rãi.',
  },
  A2: {
    label: 'Sơ trung cấp · A2',
    summary:
      'Bạn đã nắm được ý chính đơn giản; nên vào thẳng chặng giao tiếp tình huống và sửa lỗi chia thì.',
  },
  B1: {
    label: 'Trung cấp · B1',
    summary:
      'Bạn xử lý tốt câu quen thuộc; có thể bắt đầu từ chặng trình bày dự án, lập luận và hỏi đáp mở rộng.',
  },
  B2: {
    label: 'Trung cao cấp · B2',
    summary:
      'Nền tảng tốt; nên bắt đầu từ các chặng chuyên sâu, phản biện tình huống thực tế và tối ưu độ tự nhiên.',
  },
};

const TRACK_KEYWORDS: Readonly<Record<TrialTrackId, RegExp>> = {
  career: /công việc|phỏng vấn|doanh nghiệp|business|career|work|office|presentation/i,
  communication: /giao tiếp|hằng ngày|phát âm|speaking|communication|conversation|daily/i,
  exam: /ielts|toeic|luyện thi|học thuật|chứng chỉ|exam|academic/i,
};

export function isPlacementCefrLevel(value: unknown): value is PlacementCefrLevel {
  return value === 'A1' || value === 'A2' || value === 'B1' || value === 'B2';
}

export function estimatePlacementLevel(input: {
  listeningCorrect: number;
  listeningTotal: number;
  readingCorrect: number;
  readingTotal: number;
  writingStatus: 'incomplete' | 'needs_revision' | 'strong';
}): { level: PlacementCefrLevel; label: string; summary: string } {
  const listeningRatio =
    input.listeningTotal > 0 ? input.listeningCorrect / input.listeningTotal : 0;
  const readingRatio = input.readingTotal > 0 ? input.readingCorrect / input.readingTotal : 0;
  const listeningPoints = listeningRatio >= 1 ? 2 : listeningRatio >= 0.5 ? 1 : 0;
  const readingPoints = readingRatio >= 1 ? 2 : readingRatio >= 0.5 ? 1 : 0;
  const writingPoints =
    input.writingStatus === 'strong' ? 2 : input.writingStatus === 'needs_revision' ? 1 : 0;
  const total = listeningPoints + readingPoints + writingPoints;

  const level: PlacementCefrLevel =
    total >= 6 ? 'B2' : total >= 4 ? 'B1' : total >= 2 ? 'A2' : 'A1';
  const info = LEVEL_INFO[level];
  return { level, label: info.label, summary: info.summary };
}

export function computeStartingLesson(
  syllabus: readonly SyllabusModuleInput[] | undefined,
  cefrFrom: string | null | undefined,
  learnerLevel: PlacementCefrLevel,
): {
  startingModuleIndex: number;
  startingModuleTitle: string;
  startingLessonNumber: number;
  totalSyllabusLessons: number;
} {
  if (!syllabus || syllabus.length === 0) {
    return {
      startingModuleIndex: 0,
      startingModuleTitle: 'Chặng 1 · Làm quen lộ trình',
      startingLessonNumber: 1,
      totalSyllabusLessons: 0,
    };
  }

  let totalSyllabusLessons = 0;
  const moduleStarts: number[] = [];
  for (const mod of syllabus) {
    moduleStarts.push(totalSyllabusLessons + 1);
    const count =
      typeof mod.lessons_count === 'number' && mod.lessons_count > 0 ? mod.lessons_count : 4;
    totalSyllabusLessons += count;
  }

  const courseStartRank = cefrFrom && cefrFrom in CEFR_ORDER ? (CEFR_ORDER[cefrFrom] ?? 1) : 1;
  const learnerRank = CEFR_ORDER[learnerLevel] ?? 1;
  const levelDelta = Math.max(0, learnerRank - courseStartRank);
  const startingModuleIndex = syllabus.length > 1 ? Math.min(levelDelta, syllabus.length - 1) : 0;
  const selectedModule = syllabus[startingModuleIndex];

  return {
    startingModuleIndex,
    startingModuleTitle: selectedModule?.title ?? 'Chặng 1 · Làm quen lộ trình',
    startingLessonNumber: moduleStarts[startingModuleIndex] ?? 1,
    totalSyllabusLessons,
  };
}

export function recommendCoursesForPlacement(
  courses: readonly RecommendableCourse[],
  level: PlacementCefrLevel,
  trackId?: TrialTrackId | null,
): CurriculumRecommendation[] {
  const learnerRank = CEFR_ORDER[level] ?? 1;

  return courses
    .map((course) => {
      const fromRank = course.cefr_from ? (CEFR_ORDER[course.cefr_from] ?? 1) : 1;
      const toRank = course.cefr_to ? (CEFR_ORDER[course.cefr_to] ?? 5) : 5;
      const inRange = learnerRank >= fromRank && learnerRank <= toRank;
      const nearRange = learnerRank >= fromRank - 1 && learnerRank <= toRank + 1;
      const text = `${course.title} ${course.description ?? ''} ${course.code}`;
      const matchesGoal = Boolean(trackId && TRACK_KEYWORDS[trackId].test(text));

      let score = 0;
      const reasons: string[] = [];

      if (inRange) {
        score += 50;
        reasons.push(
          course.cefr_from || course.cefr_to
            ? `Khớp trình độ ${level} (${course.cefr_from ?? 'Pre-A1'}–${course.cefr_to ?? 'C2'})`
            : `Phù hợp trình độ ${level}`,
        );
      } else if (nearRange) {
        score += 20;
        reasons.push(`Gần với trình độ ${level}`);
      } else {
        reasons.push(`Khóa nền tảng / mở rộng`);
      }

      if (matchesGoal) {
        score += 35;
        reasons.push('đúng mục tiêu đã chọn');
      }

      if (course.is_trial_eligible) {
        score += 15;
        reasons.push('có 1 buổi học thử 1-1 miễn phí');
      }

      const start = computeStartingLesson(course.syllabus_json, course.cefr_from, level);

      return {
        courseId: course.id,
        level,
        matchReason: reasons.join(' · '),
        startingModuleIndex: start.startingModuleIndex,
        startingModuleTitle: start.startingModuleTitle,
        startingLessonNumber: start.startingLessonNumber,
        totalSyllabusLessons: start.totalSyllabusLessons,
        score,
      };
    })
    .sort((a, b) => b.score - a.score);
}

function parsePlacementSnapshot(raw: string | null): PlacementSnapshot | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const rec = parsed as Record<string, unknown>;
    if (!isTrialTrackId(rec.trackId) || !isPlacementCefrLevel(rec.level)) return null;
    const writingStatus =
      rec.writingStatus === 'strong' ||
      rec.writingStatus === 'needs_revision' ||
      rec.writingStatus === 'incomplete'
        ? rec.writingStatus
        : 'incomplete';
    return {
      trackId: rec.trackId,
      level: rec.level,
      listeningCorrect: typeof rec.listeningCorrect === 'number' ? rec.listeningCorrect : 0,
      ...(typeof rec.listeningTotal === 'number' ? { listeningTotal: rec.listeningTotal } : {}),
      readingCorrect: typeof rec.readingCorrect === 'number' ? rec.readingCorrect : 0,
      ...(typeof rec.readingTotal === 'number' ? { readingTotal: rec.readingTotal } : {}),
      writingStatus,
      ...(typeof rec.speakingCheckedCount === 'number'
        ? { speakingCheckedCount: rec.speakingCheckedCount }
        : {}),
      savedAt: typeof rec.savedAt === 'string' ? rec.savedAt : '',
    };
  } catch {
    return null;
  }
}

export function readPlacementSnapshot(
  storage?: Pick<Storage, 'getItem'>,
): PlacementSnapshot | null {
  if (storage) {
    try {
      return parsePlacementSnapshot(storage.getItem(PLACEMENT_STORAGE_KEY));
    } catch {
      return null;
    }
  }
  const candidates: (Pick<Storage, 'getItem'> | undefined)[] = [
    typeof localStorage !== 'undefined' ? localStorage : undefined,
    typeof sessionStorage !== 'undefined' ? sessionStorage : undefined,
  ];
  for (const store of candidates) {
    if (!store) continue;
    try {
      const parsed = parsePlacementSnapshot(store.getItem(PLACEMENT_STORAGE_KEY));
      if (parsed) return parsed;
    } catch {
      // Ignore unavailable storage in sandboxed environments.
    }
  }
  return null;
}

export function writePlacementSnapshot(
  snapshot: PlacementSnapshot,
  storage?: Pick<Storage, 'setItem'>,
): void {
  const serialized = JSON.stringify(snapshot);
  if (storage) {
    try {
      storage.setItem(PLACEMENT_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage failures in restricted browsing modes.
    }
    return;
  }
  const targets: (Pick<Storage, 'setItem'> | undefined)[] = [
    typeof localStorage !== 'undefined' ? localStorage : undefined,
    typeof sessionStorage !== 'undefined' ? sessionStorage : undefined,
  ];
  for (const store of targets) {
    if (!store) continue;
    try {
      store.setItem(PLACEMENT_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage failures in restricted browsing modes.
    }
  }
}

const TARGET_LEVEL_MAP: Readonly<Record<PlacementCefrLevel, 'A2' | 'B1' | 'B2' | 'C1'>> = {
  A1: 'A2',
  A2: 'B1',
  B1: 'B2',
  B2: 'C1',
};

const TRACK_PHASE_TEMPLATES: Readonly<
  Record<
    TrialTrackId,
    {
      phase1Title: string;
      phase1Objective: string;
      phase2Title: string;
      phase2Objective: string;
      phase3Title: string;
      phase3Objective: string;
    }
  >
> = {
  career: {
    phase1Title: 'Chuẩn hóa cấu trúc câu & nghe hiểu công việc',
    phase1Objective: 'Nắm chắc cách báo cáo tiến độ công việc rõ thì và không sót ý chính khi họp.',
    phase2Title: 'Hội thoại 1-1 theo tình huống dự án & email',
    phase2Objective: 'Thực hành xử lý câu hỏi từ đồng nghiệp/quản lý và viết phản hồi ngắn gọn.',
    phase3Title: 'Phỏng vấn chuyên sâu & phản biện tự tin',
    phase3Objective: 'Trả lời phỏng vấn theo cấu trúc STAR và bảo vệ quan điểm trong buổi 1-1.',
  },
  communication: {
    phase1Title: 'Gỡ rào cản nghe – phát âm & phản xạ cơ bản',
    phase1Objective: 'Nghe quen tốc độ tự nhiên và ghép câu trả lời đúng trật tự ngay lập tức.',
    phase2Title: 'Mở rộng hội thoại đời sống & đặt câu hỏi nối tiếp',
    phase2Objective:
      'Giữ nhịp nói liên tục 1–2 phút qua các chủ đề công việc, sở thích và du lịch.',
    phase3Title: 'Giao tiếp tự nhiên & xử lý tình huống bất ngờ',
    phase3Objective:
      'Dùng từ nối tự nhiên, sửa lỗi trực tiếp cùng giáo viên và giảm khựng khi nói.',
  },
  exam: {
    phase1Title: 'Củng cố tiêu chí ngữ pháp & từ vựng ghi điểm',
    phase1Objective: 'Loại bỏ lỗi chia thì, lặp từ và nắm khung trả lời chuẩn theo band mục tiêu.',
    phase2Title: 'Tăng tốc Nghe – Đọc bắt ý & phát triển ý Speaking/Writing',
    phase2Objective: 'Luyện giải đề có bấm giờ, tách paraphrase và mở rộng lập luận đủ sâu.',
    phase3Title: 'Thi thử mô phỏng & vá lỗi mất điểm trực tiếp 1-1',
    phase3Objective:
      'Chấm chữa chi tiết từng tiêu chí phát âm, mạch lạc và hoàn thiện chiến thuật.',
  },
};

/** Builds a personalized 3-phase curriculum from CEFR placement, track goal, and 4-skill diagnostic inputs. */
export function buildPersonalizedCurriculum(input: {
  trackId: TrialTrackId;
  level: PlacementCefrLevel;
  listeningCorrect?: number | undefined;
  listeningTotal?: number | undefined;
  readingCorrect?: number | undefined;
  readingTotal?: number | undefined;
  writingStatus?: 'incomplete' | 'needs_revision' | 'strong' | undefined;
  speakingCheckedCount?: number | undefined;
}): PersonalizedCurriculum {
  const targetLevel = TARGET_LEVEL_MAP[input.level];
  const estimatedWeeks = input.level === 'A1' ? 12 : input.level === 'A2' ? 10 : 8;
  const sessionsPerWeek = 2;
  const totalSessions = estimatedWeeks * sessionsPerWeek;
  const phase1End = Math.max(4, Math.round(totalSessions * 0.35));
  const phase2End = Math.max(phase1End + 4, Math.round(totalSessions * 0.7));

  const listeningTotal =
    input.listeningTotal && input.listeningTotal > 0 ? input.listeningTotal : 2;
  const readingTotal = input.readingTotal && input.readingTotal > 0 ? input.readingTotal : 2;

  const listeningDiagnosis: SkillDiagnosis =
    input.listeningCorrect !== undefined
      ? input.listeningCorrect >= listeningTotal
        ? {
            key: 'listening',
            label: 'Nghe hiểu',
            status: 'solid',
            summary: `Bắt ý tốt (${input.listeningCorrect}/${listeningTotal} câu đúng); sẵn sàng tăng tốc độ hội thoại tự nhiên.`,
          }
        : {
            key: 'listening',
            label: 'Nghe hiểu',
            status: 'focus',
            summary: `Đạt ${input.listeningCorrect}/${listeningTotal} câu đúng; cần luyện nghe bắt từ khóa và chi tiết thời gian/hành động.`,
          }
      : {
          key: 'listening',
          label: 'Nghe hiểu',
          status: input.trackId === 'communication' || input.trackId === 'exam' ? 'focus' : 'solid',
          summary:
            input.level === 'A1'
              ? 'Cần luyện nghe hội thoại ngắn tốc độ chậm – vừa kèm shadowing.'
              : 'Rèn nghe ý chính và ngữ điệu câu hỏi thực tế trong buổi 1-1.',
        };

  const readingDiagnosis: SkillDiagnosis =
    input.readingCorrect !== undefined
      ? input.readingCorrect >= readingTotal
        ? {
            key: 'reading',
            label: 'Đọc & Ngữ pháp',
            status: 'solid',
            summary: `Nền tảng cấu trúc câu ổn (${input.readingCorrect}/${readingTotal} câu đúng).`,
          }
        : {
            key: 'reading',
            label: 'Đọc & Ngữ pháp',
            status: 'focus',
            summary: `Đạt ${input.readingCorrect}/${readingTotal} câu đúng; cần vá lỗi thì động từ và cách nối câu rõ nghĩa.`,
          }
      : {
          key: 'reading',
          label: 'Đọc & Ngữ pháp',
          status: input.level === 'A1' || input.level === 'A2' ? 'focus' : 'solid',
          summary:
            input.level === 'A1' || input.level === 'A2'
              ? 'Ưu tiên củng cố ngữ pháp cốt lõi và đọc hiểu đoạn ngắn.'
              : 'Mở rộng cấu trúc câu phức và đọc lướt ý trọng tâm.',
        };

  const writingDiagnosis: SkillDiagnosis =
    input.writingStatus !== undefined
      ? input.writingStatus === 'strong'
        ? {
            key: 'writing',
            label: 'Viết câu',
            status: 'solid',
            summary: 'Câu viết rõ ý, đúng trọng tâm tình huống và ít lỗi hình thức.',
          }
        : {
            key: 'writing',
            label: 'Viết câu',
            status: 'focus',
            summary:
              input.writingStatus === 'needs_revision'
                ? 'Đã có ý chính nhưng còn vướng chia thì hoặc thiếu liên kết giữa các vế câu.'
                : 'Cần rèn ghép câu hoàn chỉnh đủ chủ – vị và từ nối cơ bản.',
          }
      : {
          key: 'writing',
          label: 'Viết câu',
          status: input.trackId === 'career' || input.trackId === 'exam' ? 'focus' : 'solid',
          summary: 'Luyện viết câu trả lời gọn ý, đúng văn phong mục tiêu.',
        };

  const speakingDiagnosis: SkillDiagnosis =
    input.speakingCheckedCount !== undefined
      ? input.speakingCheckedCount >= 3
        ? {
            key: 'speaking',
            label: 'Phản xạ Nói',
            status: 'solid',
            summary: 'Hoàn thành đủ 3/3 tiêu chí tự luyện; buổi 1-1 sẽ tập trung nâng độ tự nhiên.',
          }
        : {
            key: 'speaking',
            label: 'Phản xạ Nói',
            status: 'focus',
            summary: `Mới tự kiểm ${input.speakingCheckedCount}/3 tiêu chí; cần giáo viên chỉnh phát âm và giữ nhịp nói liên tục.`,
          }
      : {
          key: 'speaking',
          label: 'Phản xạ Nói',
          status: 'focus',
          summary:
            'Ưu tiên kiểm tra phát âm và phản xạ hỏi – đáp trực tiếp trong buổi học thử 1-1.',
        };

  const skillDiagnoses = [
    listeningDiagnosis,
    readingDiagnosis,
    writingDiagnosis,
    speakingDiagnosis,
  ];
  const focusSkills = skillDiagnoses.filter((item) => item.status === 'focus');
  const prioritySkills =
    focusSkills.length > 0
      ? focusSkills.map((item) => item.label)
      : [
          input.trackId === 'exam'
            ? 'Chiến thuật nâng band & Phản xạ Nói'
            : 'Phản xạ Nói chuyên sâu',
        ];

  const primaryFocus = focusSkills[0]?.label ?? 'Phản xạ Nói';
  const secondaryFocus = focusSkills[1]?.label ?? 'Diễn đạt & Từ vựng ứng dụng';
  const template = TRACK_PHASE_TEMPLATES[input.trackId];

  return {
    trackId: input.trackId,
    level: input.level,
    targetLevel,
    estimatedWeeks,
    sessionsPerWeek,
    totalSessions,
    skillDiagnoses,
    prioritySkills,
    firstTrialLessonTitle: `Buổi 1 (Học thử 1-1 miễn phí): Chẩn đoán ${primaryFocus} ở mức ${input.level}`,
    firstTrialLessonSummary: `Giáo viên rà soát nhanh phát âm, kiểm tra trực tiếp kỹ năng ưu tiên (${prioritySkills.slice(0, 2).join(' + ')}) và chốt mốc bài bắt đầu cho chặng ${input.level} → ${targetLevel}.`,
    phases: [
      {
        phaseNumber: 1,
        title: `Giai đoạn 1 · ${template.phase1Title}`,
        lessonRange: `Buổi 1 – ${phase1End}`,
        focusSkill: primaryFocus,
        objectives: [
          template.phase1Objective,
          `Xử lý trực tiếp điểm cần cải thiện nhất ở mức ${input.level}: ${focusSkills[0]?.summary ?? 'Chuẩn hóa phát âm và độ trôi chảy.'}`,
        ],
      },
      {
        phaseNumber: 2,
        title: `Giai đoạn 2 · ${template.phase2Title}`,
        lessonRange: `Buổi ${phase1End + 1} – ${phase2End}`,
        focusSkill: secondaryFocus,
        objectives: [
          template.phase2Objective,
          `Nâng độ chính xác khi chuyển từ ${input.level} lên ${targetLevel} qua bài tập giữa buổi + sửa lỗi 1-1.`,
        ],
      },
      {
        phaseNumber: 3,
        title: `Giai đoạn 3 · ${template.phase3Title}`,
        lessonRange: `Buổi ${phase2End + 1} – ${totalSessions}`,
        focusSkill: `Tổng hợp 4 kỹ năng đạt ${targetLevel}`,
        objectives: [
          template.phase3Objective,
          `Đánh giá lại năng lực cuối lộ trình để chốt chuẩn ${targetLevel}.`,
        ],
      },
    ],
  };
}
