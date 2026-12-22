import {
  personalizeModule,
  personalizeRoadmap,
  type Recommendation,
} from '../domain/placement-evidence.policy';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { z } from 'zod';
import { AiProviderRegistry } from '../../ai/infrastructure/ai-provider';
import {
  buildDefaultRubricForQuestion,
  type ContentValidationReport,
  type ExamQuestionRubric,
} from '../../exams/content-validation.policy';
import type { AiEvaluationResult } from '../../first-conversation/ai-assessment.types';
import type { ListeningResult } from '../../first-conversation/assessment.schemas';
import type { DeepDiagnosticResult } from '../../first-conversation/deep-assessment.types';
import { findConversationScenario } from '../../first-conversation/first-conversation.policy';
import {
  aiProfileSummarySchema,
  type AiProfileSummary,
  type ConversationAnswers,
} from '../../first-conversation/first-conversation.schemas';
import type { Skill } from '../../learning/learning.public';
import {
  buildStage6CompetencyDelta,
  formatGoalLabelVi,
  type RemedialTargetPlan,
  type Stage6ModuleEvalEvidence,
} from '../domain/knowledge-gap-analyzer.policy';
import { validatePceOutput } from '../domain/pce-quality-validator.policy';
import {
  CEFR_BAND_RANK,
  cefrBandFromRank,
  cefrBandSchema,
  moduleCurriculumDraftSchema,
  pceSkillSchema,
  roadmapDraftSchema,
  stage3PreLessonContentSchema,
  stage4RemedialContentSchema,
  stage5ModuleEvalContentSchema,
  type CefrBand,
  type DifficultyEnvelope,
  type LearnerGapProfile,
  type ModuleCurriculumDraft,
  type PceErrorCategory,
  type PceFrameworkProvenance,
  type PcePackageProvenance,
  type RankedContentCandidate,
  type RetrievalBundle,
  type RoadmapDraft,
  type Stage3Drill,
  type Stage3PreLessonContent,
  type Stage4ErrorFocus,
  type Stage4RemedialContent,
  type Stage4RemedialDrill,
  type Stage4RemedialDrillKind,
  type Stage5ModuleEvalContent,
  type Stage5Question,
  type Stage6CompetencyReportContent,
  type Stage6ContinuationMilestone,
} from '../domain/pce.types';
import type { PceGeneratedPackageItem } from '../infrastructure/pce.repository';

export const STAGE1_PREVIEW_DISCLAIMER = 'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh';
const PCE_AI_MAX_TOKENS = 4096;

const SKILL_VI: Readonly<Record<Skill, string>> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};

const PCE_ONE_ON_ONE_PROMPT_RULE =
  '- Bối cảnh lớp học là KÈM RIÊNG 1–1 (1 giáo viên – 1 học viên), KHÔNG có bạn học hay lớp nhóm: TUYỆT ĐỐI KHÔNG viết hướng dẫn kiểu "so sánh với bạn học", "thảo luận nhóm", "làm việc theo cặp với bạn cùng lớp"; mọi hoạt động tương tác đều trao đổi trực tiếp với giáo viên.';

function matchReplacementCase(source: string, replacement: string): string {
  if (!source || !replacement) return replacement;
  const first = source.charAt(0);
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

const ONE_ON_ONE_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /so sánh(?:\s+(?:kết quả|ý chính|đáp án|câu trả lời))?\s+(?:với|cùng)\s+(?:các\s+)?bạn\s+(?:học|cùng\s+lớp)/giu,
    'trao đổi trực tiếp với giáo viên',
  ],
  [
    /thảo luận(?:\s+(?:theo\s+)?(?:nhóm|cặp)(?:\s+(?:với|cùng)\s+(?:các\s+)?bạn\s+(?:học|cùng\s+lớp))?|\s+(?:với|cùng)\s+(?:các\s+)?bạn\s+(?:học|cùng\s+lớp))/giu,
    'trao đổi trực tiếp với giáo viên',
  ],
  [
    /(?:làm\s+việc|luyện\s+tập|thực\s+hành)\s+(?:theo\s+)?(?:nhóm|cặp)(?:\s+(?:với|cùng)\s+(?:các\s+)?bạn\s+(?:học|cùng\s+lớp))?/giu,
    'thực hành trực tiếp 1–1 cùng giáo viên',
  ],
  [/trước\s+cả\s+lớp/giu, 'cùng giáo viên'],
  [/(?:với|cùng)\s+(?:các\s+)?bạn\s+(?:học|cùng\s+lớp)/giu, 'trực tiếp với giáo viên'],
  [/(?:các\s+)?bạn\s+(?:học|cùng\s+lớp)/giu, 'giáo viên'],
  [
    /\b(?:compare|discuss|share)(?:\s+(?:notes|answers|ideas))?\s+with\s+(?:a\s+|your\s+)?(?:classmate|classmates|partner|partners|peers?)\b/gi,
    'discuss directly with your teacher',
  ],
  [
    /\b(?:work|practice|discuss)\s+in\s+(?:pairs|small\s+groups|groups)\b/gi,
    'practice 1-on-1 with your teacher',
  ],
];

export function adaptTextForOneOnOne(text: string): string {
  if (!text) return text;
  let result = text;
  for (const [pattern, replacement] of ONE_ON_ONE_REPLACEMENTS) {
    result = result.replace(pattern, (matched) => matchReplacementCase(matched, replacement));
  }
  return result;
}

function adaptStage2ModuleForOneOnOne(moduleDraft: ModuleCurriculumDraft): ModuleCurriculumDraft {
  return {
    ...moduleDraft,
    summary: adaptTextForOneOnOne(moduleDraft.summary),
    learning_objectives: moduleDraft.learning_objectives.map(adaptTextForOneOnOne),
    lessons: moduleDraft.lessons.map((lesson) => ({
      ...lesson,
      learning_objectives: lesson.learning_objectives.map(adaptTextForOneOnOne),
      warm_up: adaptTextForOneOnOne(lesson.warm_up),
      core_tasks: lesson.core_tasks.map(adaptTextForOneOnOne),
      wrap_up: adaptTextForOneOnOne(lesson.wrap_up),
      ...(lesson.homework_hint
        ? { homework_hint: adaptTextForOneOnOne(lesson.homework_hint) }
        : {}),
    })),
  };
}

function adaptStage3ContentForOneOnOne(content: Stage3PreLessonContent): Stage3PreLessonContent {
  return {
    ...content,
    objectives: content.objectives.map(adaptTextForOneOnOne),
    warm_up: {
      ...content.warm_up,
      focus: adaptTextForOneOnOne(content.warm_up.focus),
      prompt: adaptTextForOneOnOne(content.warm_up.prompt),
    },
    core_tasks: content.core_tasks.map((task) => ({
      ...task,
      title: adaptTextForOneOnOne(task.title),
      teacher_cue: adaptTextForOneOnOne(task.teacher_cue),
      student_task: adaptTextForOneOnOne(task.student_task),
    })),
    wrap_up: {
      ...content.wrap_up,
      takeaway_check: adaptTextForOneOnOne(content.wrap_up.takeaway_check),
    },
    student_prep: adaptTextForOneOnOne(content.student_prep),
    practice_drills: content.practice_drills.map((drill) => ({
      ...drill,
      title: adaptTextForOneOnOne(drill.title),
      instructions: adaptTextForOneOnOne(drill.instructions),
      prompt: adaptTextForOneOnOne(drill.prompt),
    })),
  };
}

function adaptStage4ContentForOneOnOne(content: Stage4RemedialContent): Stage4RemedialContent {
  return {
    ...content,
    summary: adaptTextForOneOnOne(content.summary),
    drills: content.drills.map((drill) => ({
      ...drill,
      title: adaptTextForOneOnOne(drill.title),
      instructions: adaptTextForOneOnOne(drill.instructions),
      prompt: adaptTextForOneOnOne(drill.prompt),
      ...(drill.answer_hint ? { answer_hint: adaptTextForOneOnOne(drill.answer_hint) } : {}),
    })),
  };
}

const GOAL_SHORT_VI: Readonly<Record<string, string>> = {
  work: 'Tiếng Anh công việc',
  communication: 'Giao tiếp phản xạ',
  study: 'Tiếng Anh học thuật',
  ielts: 'Luyện thi IELTS',
  toeic: 'Luyện thi TOEIC',
  study_abroad: 'Tiếng Anh du học',
  travel: 'Tiếng Anh du lịch',
  interview: 'Tiếng Anh phỏng vấn',
  explore: 'Tiếng Anh giao tiếp',
  general_english: 'Tiếng Anh giao tiếp',
};

const BARRIER_SHORT_VI: Readonly<Record<string, string>> = {
  finding_words: 'Chậm gọi từ vựng khi nói',
  confidence: 'Thiếu tự tin khi phản xạ nói',
  listening: 'Khó bắt kịp tốc độ nói tự nhiên',
  organizing: 'Khó sắp xếp ý mạch lạc',
  unsure: 'Chưa rõ trọng tâm cần ưu tiên',
};

const TOPIC_VI: Readonly<Record<string, string>> = {
  listening_photo_description: 'Nghe mô tả tranh',
  listening_question_response: 'Nghe hỏi – đáp',
  listening_short_conversations: 'Nghe hội thoại ngắn',
  listening_short_talks: 'Nghe bài nói ngắn',
  listening_gist_comprehension: 'Nghe nắm ý chính',
  listening_key_details: 'Nghe bắt chi tiết',
  listening_natural_speed: 'Nghe tốc độ tự nhiên',
  reading_grammar_collocations: 'Ngữ pháp & từ loại',
  reading_text_cohesion: 'Liên kết đoạn văn',
  reading_single_comprehension: 'Đọc hiểu văn bản đơn',
  reading_comprehension_cross_doc: 'Đọc hiểu văn bản kép',
  cefr_a1_a2_foundation: 'Nền tảng từ vựng A1–A2',
  speaking_task_response: 'Trả lời nói đúng trọng tâm',
  speaking_idea_organization: 'Bố cục ý khi nói',
  speaking_pronunciation_clarity: 'Phát âm & ngắt cụm',
  speaking_fluency_confidence: 'Phản xạ nói tự tin',
  lexical_retrieval_speaking: 'Từ vựng phản xạ nói',
  discourse_organization: 'Sắp xếp ý mạch lạc',
  work_interview: 'Phỏng vấn công việc',
  work_meeting: 'Họp nhóm công sở',
  work_presentation: 'Thuyết trình báo cáo',
  work_email: 'Viết email công việc',
  work_customer: 'Trao đổi khách hàng',
  communication_introduction: 'Làm quen giao tiếp',
  communication_small_talk: 'Trò chuyện ngắn',
  study_classroom: 'Hỏi đáp trên lớp',
  study_materials: 'Đọc tài liệu học thuật',
  ielts_speaking: 'IELTS Nói',
  ielts_listening: 'IELTS Nghe',
  ielts_reading: 'IELTS Đọc',
  ielts_writing: 'IELTS Viết',
  travel_directions: 'Hỏi đường du lịch',
  travel_check_in: 'Nhận phòng & lễ tân',
};

const stage1AiPayloadSchema = z.object({
  profile_summary: z.object({
    headline: z.string().trim().min(4).max(300),
    assessment_commentary: z.string().trim().min(4).max(500).optional(),
    goals: z.array(z.string().trim().min(2).max(200)).min(1).max(6),
    barriers: z.array(z.string().trim().min(2).max(200)).min(1).max(6),
    recommended_focus: z.string().trim().min(4).max(400),
  }),
  roadmap: roadmapDraftSchema,
});

const stage1AiRequestSchema = z.object({
  profile_summary: z.object({
    headline: z.string().trim().min(4).max(300),
    assessment_commentary: z.string().trim().min(4).max(500),
    goals: z.array(z.string().trim().min(2).max(200)).min(1).max(6),
    barriers: z.array(z.string().trim().min(2).max(200)).min(1).max(6),
    recommended_focus: z.string().trim().min(4).max(400),
  }),
  roadmap: roadmapDraftSchema,
});

const stage1AiJsonSchema = z.toJSONSchema(stage1AiRequestSchema) as Record<string, unknown>;

const generatedDeltaItemSchema = z.object({
  item_kind: z.string().trim().min(2).max(64),
  skill: pceSkillSchema,
  title: z.string().trim().min(3).max(200),
  cefr_level: cefrBandSchema,
  instructions: z.string().trim().min(4).max(600),
  prompt: z.string().trim().min(4).max(1000),
  target_topics: z.array(z.string().trim().min(1).max(120)).max(6),
  estimated_minutes: z.number().int().min(5).max(90),
});

const stage2AiPayloadSchema = z.object({
  module: moduleCurriculumDraftSchema,
  delta_items: z.array(generatedDeltaItemSchema).max(8),
});

const stage2AiJsonSchema = z.toJSONSchema(stage2AiPayloadSchema) as Record<string, unknown>;

const stage3AiPayloadSchema = z.object({
  title: z.string().trim().min(3).max(200),
  content: stage3PreLessonContentSchema,
});

const stage3AiJsonSchema = z.toJSONSchema(stage3AiPayloadSchema) as Record<string, unknown>;

const stage4AiPayloadSchema = z.object({
  title: z.string().trim().min(3).max(200),
  content: stage4RemedialContentSchema,
});

const stage4AiJsonSchema = z.toJSONSchema(stage4AiPayloadSchema) as Record<string, unknown>;

const stage5AiPayloadSchema = z.object({
  title: z.string().trim().min(3).max(200),
  content: stage5ModuleEvalContentSchema,
});

const stage5AiJsonSchema = z.toJSONSchema(stage5AiPayloadSchema) as Record<string, unknown>;

const stage6AiNarrativeSchema = z.object({
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().min(4).max(200),
  key_achievements: z.array(z.string().trim().min(2).max(200)).min(1).max(4),
  remaining_focus: z.array(z.string().trim().min(2).max(200)).min(0).max(3),
  recommended_track_title: z.string().trim().min(2).max(160),
  recommended_weeks: z.number().int().min(4).max(36),
  next_milestones: z
    .array(
      z.object({
        module_index: z.number().int().min(1).max(24),
        title: z.string().trim().min(2).max(160),
        target_cefr: cefrBandSchema,
        focus_skills: z.array(pceSkillSchema).min(1).max(4),
        estimated_lessons: z.number().int().min(1).max(12),
      }),
    )
    .min(1)
    .max(4),
});

const stage6AiJsonSchema = z.toJSONSchema(stage6AiNarrativeSchema) as Record<string, unknown>;

const ERROR_CATEGORY_VI: Readonly<Record<PceErrorCategory, string>> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Trôi chảy',
  comprehension: 'Nghe hiểu',
  coherence: 'Mạch lạc',
};

const PUNCTUATION_TOKEN_RE = /^[·•—–\-:,;/&→]+$/u;
const NUMBER_PREFIX_WORD_RE = /^(?:part|phần|task|band|chặng|module)$/iu;
const DANGLING_PART_SUFFIX_RE = /(?:\s*[·•—–\-:]\s*|\s+)Part\s*$/iu;
const RAW_GOAL_AFTER_LABEL_RE =
  /(mục\s+tiêu\s+)(general_english|study_abroad|work_interview|work|communication|study|ielts|toeic|toefl|travel|interview|explore|career|exam)\b/giu;
const RAW_SNAKE_GOAL_KEY_RE = /\b(general_english|study_abroad|work_interview)\b/giu;

function findPartNumberInContexts(
  contexts?: readonly (string | null | undefined)[],
): string | null {
  if (!contexts) return null;
  for (const ctx of contexts) {
    if (!ctx) continue;
    const match = /\bPart\s*(\d+)\b/i.exec(ctx) ?? /\bpart_(\d+)\b/i.exec(ctx);
    if (match?.[1]) return match[1];
  }
  return null;
}

function repairDanglingPartSuffix(
  raw: string,
  contexts?: readonly (string | null | undefined)[],
): string {
  if (!DANGLING_PART_SUFFIX_RE.test(raw)) return raw;
  const partNum = findPartNumberInContexts(contexts);
  const base = raw
    .replace(DANGLING_PART_SUFFIX_RE, '')
    .replace(/[\s·•—–\-:,;]+$/u, '')
    .trim();
  if (!base) return raw.trim();
  return partNum ? `${base} · Part ${partNum}` : base;
}

function sanitizeBackendCopy(
  raw: string,
  contexts?: readonly (string | null | undefined)[],
): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  let result = trimmed.replace(
    RAW_GOAL_AFTER_LABEL_RE,
    (_m, prefix: string, key: string) => `${prefix}${formatGoalLabelVi(key)}`,
  );
  result = result.replace(RAW_SNAKE_GOAL_KEY_RE, (key) => formatGoalLabelVi(key));
  result = repairDanglingPartSuffix(result, contexts);
  return result.replace(/\s+/g, ' ').trim();
}

export function stripLeadingModulePrefix(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^(?:module|m|chặng)\s*\d+\s*(?:[:·•—–-]\s*)+/iu, '')
    .trim();
  return cleaned.length >= 2 ? cleaned : raw.trim();
}

function clampWords(raw: string, maxWords: number): string {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return '';
  const kept: string[] = [];
  let wordCount = 0;
  let nextIdx = 0;
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const token = tokens[idx];
    if (!token) continue;
    const isPunct = PUNCTUATION_TOKEN_RE.test(token);
    if (!isPunct) {
      if (wordCount >= maxWords) break;
      wordCount += 1;
    }
    kept.push(token);
    nextIdx = idx + 1;
  }
  const lastKept = kept.at(-1);
  const nextToken = tokens[nextIdx];
  if (lastKept && NUMBER_PREFIX_WORD_RE.test(lastKept)) {
    if (nextToken && /^\d/.test(nextToken)) {
      kept.push(nextToken);
    } else if (!nextToken) {
      kept.pop();
    }
  }
  const sliced = kept.join(' ');
  return sliced.replace(/[\s·•—–\-:,;/&]+$/u, '').trim() || raw.trim();
}

function cleanGapTitle(label: string): { shortTitle: string; detail: string | null } {
  const withoutPart = label.replace(/^Part\s*\d+\s*·\s*/iu, '').trim();
  const parenMatch = /^([^(]+?)\s*\(([^)]+)\)\s*$/u.exec(withoutPart);
  if (parenMatch?.[1] && parenMatch[2]) {
    return {
      shortTitle: clampWords(parenMatch[1].trim(), 5),
      detail: clampWords(parenMatch[2].trim(), 9),
    };
  }
  return { shortTitle: clampWords(withoutPart, 5), detail: null };
}

function humanizeTopic(topic: string): string {
  const trimmed = topic.trim();
  if (!trimmed) return '';
  const mapped = TOPIC_VI[trimmed.toLowerCase()];
  if (mapped) return mapped;
  if (/^[a-z0-9_]+$/i.test(trimmed)) {
    const cleaned = trimmed
      .replace(/_(calibration|module_\d+|general_english)$/i, '')
      .split('_')
      .filter(Boolean);
    const skillMatch = cleaned.find((tok) => tok in SKILL_VI) as Skill | undefined;
    const goalMatch = cleaned.find((tok) => tok in GOAL_SHORT_VI);
    if (skillMatch && goalMatch) {
      return `${SKILL_VI[skillMatch]} ${GOAL_SHORT_VI[goalMatch]?.toLowerCase() ?? ''}`.trim();
    }
    if (skillMatch) return `Luyện ${SKILL_VI[skillMatch]}`;
    if (goalMatch) return GOAL_SHORT_VI[goalMatch] ?? trimmed;
    return cleaned.join(' ');
  }
  return clampWords(trimmed, 6);
}

function compactContentTitle(entryTitle: string): string {
  const stripped = entryTitle
    .trim()
    .replace(/^(?:A1|A2|B1|B2|C1|C2)\s*[:·—–-]?\s*/u, '')
    .replace(/\s*\((?:A1|A2|B1|B2|C1|C2)[^)]*\)\s*$/u, '')
    .trim();
  const base = stripped || entryTitle.trim();
  const words = base.split(/\s+/).filter(Boolean);
  if (words.length > 6) {
    const primarySegment = base.split(/\s*[·—–]\s*/u)[0]?.trim();
    if (primarySegment && primarySegment.split(/\s+/).length >= 2) {
      return clampWords(primarySegment, 6);
    }
  }
  return clampWords(base, 6);
}

function deriveScenarioShortLabel(answers?: ConversationAnswers): string | null {
  if (!answers) return null;
  if (answers.goal && answers.scenario_choice) {
    const found = findConversationScenario(answers.goal, answers.scenario_choice);
    if (found) return clampWords(found.label, 5);
  }
  if (answers.scenario?.trim()) {
    return clampWords(answers.scenario.trim(), 6);
  }
  return null;
}

function buildCompactProfileSummary(params: {
  profile: LearnerGapProfile;
  answers?: ConversationAnswers | undefined;
  deepDiagnostic?: DeepDiagnosticResult | null | undefined;
}): AiProfileSummary {
  const { profile, answers, deepDiagnostic } = params;
  const goalShort = GOAL_SHORT_VI[profile.goal_synthesis.primary_goal] ?? 'Tiếng Anh 1-1';
  const scenarioLabel = deriveScenarioShortLabel(answers);
  const certificate = answers?.declared_certificate?.trim() || null;

  const headline = clampWords(
    `${goalShort}${scenarioLabel ? ` · ${scenarioLabel}` : ''} ${profile.entry_cefr} → ${profile.target_cefr}`,
    10,
  );

  const goals: string[] = [];
  if (answers?.target_band) {
    goals.push(clampWords(`${goalShort} Band ${answers.target_band}`, 10));
  } else {
    goals.push(clampWords(`${goalShort} đạt ${profile.target_cefr}`, 10));
  }
  if (scenarioLabel) {
    goals.push(clampWords(`Trọng tâm: ${scenarioLabel}`, 10));
  } else if (certificate) {
    goals.push(clampWords(`Nền tảng kê khai: ${certificate}`, 10));
  }

  const barriers: string[] = [];
  const barrierLabel = answers?.barrier ? BARRIER_SHORT_VI[answers.barrier] : undefined;
  if (barrierLabel) {
    barriers.push(barrierLabel);
  }
  const weakestPart = deepDiagnostic
    ? [...deepDiagnostic.part_breakdown]
        .filter((p) => p.total > 0 && p.percent < 75)
        .sort((a, b) => a.percent - b.percent || a.part - b.part)[0]
    : undefined;
  if (weakestPart) {
    barriers.push(
      clampWords(`${cleanGapTitle(weakestPart.label).shortTitle} (${weakestPart.percent}%)`, 10),
    );
  } else if (barriers.length === 0 && profile.priority_gaps[0]) {
    barriers.push(clampWords(cleanGapTitle(profile.priority_gaps[0].label).shortTitle, 10));
  }
  if (barriers.length === 0) {
    barriers.push(`Cần củng cố ${SKILL_VI[profile.goal_synthesis.focus_skills[0] ?? 'speaking']}`);
  }

  const topSkills = profile.goal_synthesis.focus_skills
    .slice(0, 2)
    .map((s) => SKILL_VI[s])
    .join(' & ');
  const recommendedFocus = clampWords(
    weakestPart
      ? `Ưu tiên ${cleanGapTitle(weakestPart.label).shortTitle} và ${topSkills} lên ${profile.target_cefr}.`
      : `Tập trung ${topSkills}${scenarioLabel ? ` cho ${scenarioLabel.toLowerCase()}` : ''} lên ${profile.target_cefr}.`,
    16,
  );

  return {
    headline,
    goals: goals.slice(0, 3),
    barriers: barriers.slice(0, 3),
    recommended_focus: recommendedFocus,
    provenance: 'deterministic_fallback',
  };
}

function buildDynamicFallbackRoadmap(params: {
  profile: LearnerGapProfile;
  envelopes: readonly DifficultyEnvelope[];
  answers?: ConversationAnswers | undefined;
  deepDiagnostic?: DeepDiagnosticResult | null | undefined;
  verifiedMaterials?: readonly RankedContentCandidate[] | undefined;
}): RoadmapDraft {
  const { profile, envelopes, answers, deepDiagnostic, verifiedMaterials = [] } = params;
  const goalShort = GOAL_SHORT_VI[profile.goal_synthesis.primary_goal] ?? 'Tiếng Anh 1-1';
  const scenarioLabel = deriveScenarioShortLabel(answers);
  const focusSkills = profile.goal_synthesis.focus_skills;

  const moduleCount = Math.max(3, Math.min(4, envelopes.length || 3));
  const sessionsPerWeek = Math.max(1, Math.min(7, profile.goal_synthesis.weekly_days));
  const minutesPerSession = Math.max(5, Math.min(180, profile.goal_synthesis.session_minutes));
  const selfStudyPerWeek = Math.max(
    5,
    Math.min(600, Math.round(profile.goal_synthesis.weekly_minutes * 0.6)),
  );

  const weakParts = deepDiagnostic
    ? [...deepDiagnostic.part_breakdown]
        .filter((p) => p.total > 0 && p.percent < 80)
        .sort((a, b) => a.percent - b.percent || a.part - b.part)
    : [];
  const usedTitles = new Set<string>();
  const usedMaterialIds = new Set<string>();

  const milestones: RoadmapDraft['milestones'] = [];
  const moduleOutlines: RoadmapDraft['module_outlines'] = [];

  let prevTargetCefr: CefrBand = profile.entry_cefr;
  const cefrOrder: readonly CefrBand[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

  for (let i = 0; i < moduleCount; i += 1) {
    const modIndex = i + 1;
    const env = envelopes[i];
    const desiredCefr = env?.target_cefr ?? profile.target_cefr;
    const prevIdx = cefrOrder.indexOf(prevTargetCefr);
    const desiredIdx = cefrOrder.indexOf(desiredCefr);
    const boundedIdx = Math.min(
      cefrOrder.indexOf(profile.target_cefr),
      Math.max(prevIdx, Math.min(prevIdx + 1, desiredIdx)),
    );
    const targetCefr = cefrOrder[boundedIdx] ?? profile.target_cefr;
    prevTargetCefr = targetCefr;

    const weakPart = weakParts[i];
    const primarySkill: Skill =
      weakPart?.skill ?? focusSkills[i % focusSkills.length] ?? 'speaking';
    const secondarySkill: Skill =
      focusSkills.find((s) => s !== primarySkill) ??
      focusSkills[(i + 1) % focusSkills.length] ??
      'listening';
    const modSkills: Skill[] =
      primarySkill === secondarySkill ? [primarySkill] : [primarySkill, secondarySkill];

    const matchedGap =
      profile.priority_gaps.find((g) => g.skill === primarySkill && !usedTitles.has(g.id)) ??
      profile.priority_gaps[i];
    const matchedMaterial =
      verifiedMaterials.find(
        (m) =>
          !usedMaterialIds.has(m.entry.id) && m.matched_skills.some((s) => modSkills.includes(s)),
      ) ?? verifiedMaterials.find((m) => !usedMaterialIds.has(m.entry.id));
    if (matchedMaterial) usedMaterialIds.add(matchedMaterial.entry.id);

    // Build concise title (<= 6 words, NO "Module N ·" prefix) strictly from real evidence + DB materials
    let candidateTitle = '';
    if (weakPart) {
      const partMeta = cleanGapTitle(weakPart.label);
      const isBarePart = /^Part\s*\d+$/iu.test(partMeta.shortTitle);
      const prefix = isBarePart ? SKILL_VI[weakPart.skill] : clampWords(partMeta.shortTitle, 4);
      candidateTitle = `${prefix} · Part ${weakPart.part}`;
    } else if (i === 0 && scenarioLabel) {
      candidateTitle = clampWords(`${SKILL_VI[primarySkill]} · ${scenarioLabel}`, 6);
    } else if (matchedMaterial) {
      candidateTitle = clampWords(compactContentTitle(matchedMaterial.entry.title), 6);
    } else if (matchedGap) {
      candidateTitle = clampWords(cleanGapTitle(matchedGap.label).shortTitle, 6);
    } else {
      candidateTitle = clampWords(
        `${SKILL_VI[primarySkill]} & ${SKILL_VI[secondarySkill]} ${targetCefr}`,
        6,
      );
    }

    candidateTitle = stripLeadingModulePrefix(candidateTitle);
    if (usedTitles.has(candidateTitle.toLowerCase())) {
      candidateTitle = clampWords(`${SKILL_VI[primarySkill]} · ${targetCefr}`, 6);
    }
    usedTitles.add(candidateTitle.toLowerCase());

    // 1-2 ultra-short focus bullets (<= 10 words each), ZERO English enum leaks
    const objectives: string[] = [];
    if (weakPart) {
      const partMeta = cleanGapTitle(weakPart.label);
      objectives.push(
        clampWords(
          `Cải thiện Part ${weakPart.part} (${weakPart.percent}%): ${partMeta.detail ?? partMeta.shortTitle}`,
          10,
        ),
      );
    } else if (matchedGap) {
      const gapMeta = cleanGapTitle(matchedGap.label);
      objectives.push(clampWords(`Khắc phục ${gapMeta.detail ?? gapMeta.shortTitle}`, 10));
    } else {
      objectives.push(clampWords(`Nâng ${SKILL_VI[primarySkill]} lên ngưỡng ${targetCefr}`, 10));
    }

    if (matchedMaterial) {
      objectives.push(
        clampWords(`Học liệu: ${compactContentTitle(matchedMaterial.entry.title)}`, 10),
      );
    } else if (scenarioLabel && i <= 1) {
      objectives.push(
        clampWords(`Ứng dụng ${SKILL_VI[primarySkill]} cho ${scenarioLabel.toLowerCase()}`, 10),
      );
    } else {
      objectives.push(
        clampWords(`Phản xạ ${SKILL_VI[secondarySkill]} theo mục tiêu ${targetCefr}`, 10),
      );
    }

    const dedupedObjectives = Array.from(new Set(objectives)).slice(0, 2);

    const topics = Array.from(
      new Set([
        ...(matchedGap ? [matchedGap.topic] : []),
        ...(matchedMaterial ? matchedMaterial.entry.topics.slice(0, 2) : []),
        ...profile.weak_topics.slice(i, i + 2),
      ]),
    )
      .filter(Boolean)
      .slice(0, 4);
    const safeTopics = topics.length > 0 ? topics : [`${primarySkill}_${targetCefr.toLowerCase()}`];

    const estimatedLessons = env?.recommended_lessons_count ?? 4;
    const estimatedWeeks = Math.max(
      2,
      Math.min(6, Math.ceil(estimatedLessons / Math.max(1, Math.min(2, sessionsPerWeek))) + 1),
    );

    milestones.push({
      module_index: modIndex,
      title: candidateTitle,
      target_cefr: targetCefr,
      focus_skills: modSkills,
      key_outcome: clampWords(dedupedObjectives[0] ?? candidateTitle, 12),
      estimated_weeks: estimatedWeeks,
    });

    moduleOutlines.push({
      module_index: modIndex,
      title: candidateTitle,
      target_cefr: targetCefr,
      learning_objectives: dedupedObjectives,
      topics: safeTopics,
      focus_skills: modSkills,
      estimated_lessons: estimatedLessons,
    });
  }

  const totalWeeks = milestones.reduce((sum, m) => sum + m.estimated_weeks, 0);
  const leadSkillsVi = focusSkills
    .slice(0, 2)
    .map((s) => SKILL_VI[s])
    .join(' & ');

  return {
    title: clampWords(`${goalShort} ${profile.entry_cefr} → ${profile.target_cefr}`, 8),
    summary: clampWords(
      `${moduleCount} chặng (${totalWeeks} tuần) nâng ${leadSkillsVi} từ ${profile.entry_cefr} lên ${profile.target_cefr}.`,
      20,
    ),
    entry_cefr: profile.entry_cefr,
    target_cefr: profile.target_cefr,
    total_weeks: Math.max(4, Math.min(52, totalWeeks)),
    weekly_cadence: {
      sessions_per_week: sessionsPerWeek,
      minutes_per_session: minutesPerSession,
      self_study_minutes_per_week: selfStudyPerWeek,
    },
    milestones,
    module_outlines: moduleOutlines,
    disclaimer: STAGE1_PREVIEW_DISCLAIMER,
  };
}

function buildDynamicFallbackModule1(params: {
  placement?: Recommendation | undefined;
  profile: LearnerGapProfile;
  envelope: DifficultyEnvelope;
  retrieval: RetrievalBundle;
  moduleOutline?: RoadmapDraft['module_outlines'][number] | null;
  courseTitle?: string | null;
  teacherGuidance?: string | null;
  rubric: ExamQuestionRubric;
}): { moduleDraft: ModuleCurriculumDraft; generatedItems: PceGeneratedPackageItem[] } {
  const { profile, envelope, retrieval, moduleOutline, courseTitle, teacherGuidance, rubric } =
    params;

  // A preview can predate verification. Use the confirmed task throughout this
  // short module, keeping task identifiers out of learner-facing text.
  const rec = params.placement;
  const focusSkills: Skill[] = rec
    ? [rec.skill]
    : moduleOutline?.focus_skills && moduleOutline.focus_skills.length > 0
      ? [...moduleOutline.focus_skills]
      : profile.goal_synthesis.focus_skills.slice(0, 2);

  const rawTopics = Array.from(
    new Set([
      ...(moduleOutline?.topics ?? []),
      ...profile.weak_topics.slice(0, 4),
      ...retrieval.retrieved.flatMap((r) => r.entry.topics.slice(0, 2)),
    ]),
  )
    .filter(Boolean)
    .slice(0, 6);
  const topics = rec
    ? rec.skill === 'speaking'
      ? ['Xác nhận lịch họp', 'Sửa lời nhắn', 'Đổi lịch không gợi ý']
      : ['Đọc lời mời họp', 'Đối chiếu thông báo', 'Chọn lịch có hiệu lực']
    : rawTopics.length > 0
      ? rawTopics
      : focusSkills.map((s) => `${s}_${envelope.target_cefr.toLowerCase()}`);

  const baseObjectives = [
    ...(moduleOutline?.learning_objectives ?? []),
    ...profile.priority_gaps
      .slice(0, 2)
      .map((g) => clampWords(`Khắc phục ${cleanGapTitle(g.label).shortTitle}`, 10)),
  ];
  const uniqueObjectives = Array.from(
    new Set(baseObjectives.map((o) => o.trim()).filter(Boolean)),
  ).slice(0, 4);
  const learningObjectives = rec
    ? [rec.goal, rec.success_criterion]
    : uniqueObjectives.length > 0
      ? uniqueObjectives
      : [
          clampWords(
            `Nâng ${focusSkills.map((s) => SKILL_VI[s]).join(' & ')} lên ${envelope.target_cefr}`,
            10,
          ),
        ];

  const lessonCount = Math.max(3, Math.min(6, envelope.recommended_lessons_count));
  const lessons: ModuleCurriculumDraft['lessons'] = [];

  for (let idx = 0; idx < lessonCount; idx += 1) {
    const lessonIndex = idx + 1;
    const matchedRetrieved = retrieval.retrieved[idx % Math.max(1, retrieval.retrieved.length)];
    const lessonSkill = focusSkills[idx % focusSkills.length] ?? 'speaking';
    const lessonTopicRaw = topics[idx % topics.length] ?? lessonSkill;
    const lessonTopicLabel = humanizeTopic(lessonTopicRaw) || SKILL_VI[lessonSkill];
    const objective =
      learningObjectives[idx % learningObjectives.length] ??
      `Thực hành ${SKILL_VI[lessonSkill]} mức ${envelope.target_cefr}`;

    const coreTasks: string[] = [];
    if (matchedRetrieved) {
      coreTasks.push(
        clampWords(
          `Khai thác học liệu "${compactContentTitle(matchedRetrieved.entry.title)}" (${matchedRetrieved.entry.cefr_level})`,
          16,
        ),
      );
    }
    coreTasks.push(clampWords(`Thực hành 1-1 ${SKILL_VI[lessonSkill]}: ${lessonTopicLabel}`, 14));
    if (teacherGuidance?.trim()) {
      coreTasks.push(clampWords(`Ghi chú GV: ${teacherGuidance.trim()}`, 16));
    }

    const lessonTitle = matchedRetrieved
      ? clampWords(
          `${SKILL_VI[lessonSkill]} · ${compactContentTitle(matchedRetrieved.entry.title)}`,
          6,
        )
      : clampWords(`${SKILL_VI[lessonSkill]} · ${lessonTopicLabel}`, 6);

    lessons.push({
      lesson_index: lessonIndex,
      title: lessonTitle,
      target_cefr: envelope.target_cefr,
      focus_skills: [lessonSkill],
      duration_minutes: envelope.target_lesson_minutes,
      learning_objectives: [objective],
      topics: [lessonTopicRaw],
      warm_up: clampWords(`Ôn nhanh từ khóa chủ đề ${lessonTopicLabel}.`, 12),
      core_tasks: coreTasks,
      wrap_up: clampWords(`Chốt lỗi trọng tâm và bài tập tự luyện.`, 12),
      homework_hint: clampWords(`Tự luyện 10 phút chủ đề ${lessonTopicLabel}.`, 12),
    });
  }

  const rawTitle = moduleOutline?.title
    ? stripLeadingModulePrefix(moduleOutline.title)
    : courseTitle
      ? clampWords(`${courseTitle} · ${envelope.target_cefr}`, 6)
      : clampWords(`${focusSkills.map((s) => SKILL_VI[s]).join(' & ')} ${envelope.target_cefr}`, 6);

  const summaryParts = [
    `Giáo trình ${envelope.entry_cefr} → ${envelope.target_cefr} với ${retrieval.retrieved.length} học liệu R2 xác thực`,
    retrieval.missingTotal > 0 ? `và ${retrieval.missingTotal} bài bổ sung.` : '.',
    teacherGuidance?.trim() ? `Lưu ý GV: ${clampWords(teacherGuidance.trim(), 14)}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+\./g, '.');

  const moduleDraft: ModuleCurriculumDraft = {
    module_index: envelope.module_index,
    title: clampWords(rawTitle, 8).slice(0, 200),
    summary: summaryParts.slice(0, 1000),
    entry_cefr: envelope.entry_cefr,
    target_cefr: envelope.target_cefr,
    scaffolding_level: envelope.scaffolding_level,
    estimated_weeks: Math.max(2, Math.min(8, Math.ceil(lessonCount / 1.5))),
    learning_objectives: learningObjectives,
    topics,
    focus_skills: focusSkills,
    lessons,
    rubric,
  };

  const generatedItems: PceGeneratedPackageItem[] = [];
  for (const slot of retrieval.missingSlots) {
    for (let c = 0; c < slot.count; c += 1) {
      const rawTopic = rec
        ? (topics[c % topics.length] ?? rec.title)
        : (slot.suggested_topics[c % Math.max(1, slot.suggested_topics.length)] ??
          topics[0] ??
          slot.skill);
      const topicLabel = humanizeTopic(rawTopic) || SKILL_VI[slot.skill];
      generatedItems.push({
        item_kind: slot.skill === 'speaking' ? 'speaking_drill' : `${slot.skill}_practice`,
        skill: slot.skill,
        title: clampWords(`Luyện ${SKILL_VI[slot.skill]} · ${topicLabel}`, 6),
        cefr_level: slot.target_cefr,
        instructions: clampWords(
          `Thực hành ${SKILL_VI[slot.skill]} mức ${slot.target_cefr} theo chủ đề ${topicLabel}.`,
          16,
        ),
        prompt: clampWords(
          `Xử lý tình huống ${topicLabel} bằng ${SKILL_VI[slot.skill]} rõ ý chính và ví dụ ngắn.`,
          18,
        ),
        target_topics: [rawTopic],
        estimated_minutes: 15,
      });
    }
  }

  return { moduleDraft, generatedItems };
}

function normalizeLiveRoadmap(roadmap: RoadmapDraft): RoadmapDraft {
  const outlineByIdx = new Map(roadmap.module_outlines.map((o) => [o.module_index, o]));
  const milestoneByIdx = new Map(roadmap.milestones.map((m) => [m.module_index, m]));
  return {
    ...roadmap,
    title: sanitizeBackendCopy(stripLeadingModulePrefix(roadmap.title)),
    summary: sanitizeBackendCopy(roadmap.summary),
    milestones: roadmap.milestones.map((m) => {
      const outline = outlineByIdx.get(m.module_index);
      const contexts = [m.key_outcome, ...(outline?.learning_objectives ?? [])];
      return {
        ...m,
        title: sanitizeBackendCopy(stripLeadingModulePrefix(m.title), contexts),
        key_outcome: sanitizeBackendCopy(m.key_outcome, contexts),
      };
    }),
    module_outlines: roadmap.module_outlines.map((o) => {
      const milestone = milestoneByIdx.get(o.module_index);
      const contexts = [...o.learning_objectives, milestone?.key_outcome];
      return {
        ...o,
        title: sanitizeBackendCopy(stripLeadingModulePrefix(o.title), contexts),
        learning_objectives: o.learning_objectives
          .slice(0, 2)
          .map((lo) => sanitizeBackendCopy(lo, contexts)),
      };
    }),
    disclaimer: STAGE1_PREVIEW_DISCLAIMER,
  };
}

function clampChars(raw: string, maxChars: number): string {
  const normalized = raw.trim().replace(/\s+/g, ' ');
  if (normalized.length <= maxChars) return normalized;
  return normalized
    .slice(0, Math.max(1, maxChars - 1))
    .replace(/[\s·•—–\-:,;/&]+$/u, '')
    .trim();
}

function drillKindForErrorTarget(
  category: PceErrorCategory,
  skill: Skill,
): Stage4RemedialDrillKind {
  if (category === 'pronunciation' || category === 'fluency') return 'speaking_cue';
  if (category === 'vocabulary') return 'vocab_recall';
  if (category === 'comprehension' || skill === 'listening') return 'listening_check';
  if (category === 'grammar') return 'error_fix';
  return skill === 'speaking' ? 'speaking_cue' : 'sentence_build';
}

function buildDynamicFallbackStage3(params: {
  profile: LearnerGapProfile;
  envelope: DifficultyEnvelope;
  retrieval: RetrievalBundle;
  durationMinutes: number;
  moduleTitle?: string | null | undefined;
  moduleObjectives?: readonly string[] | undefined;
  moduleTopics?: readonly string[] | undefined;
  curriculumLessonTitle?: string | null | undefined;
  curriculumLessonPlan?: Record<string, unknown> | null | undefined;
  courseTitle?: string | null | undefined;
  teacherGuidance?: string | null | undefined;
}): { title: string; content: Stage3PreLessonContent } {
  const {
    profile,
    envelope,
    retrieval,
    durationMinutes,
    moduleTitle,
    moduleObjectives = [],
    moduleTopics = [],
    curriculumLessonTitle,
    curriculumLessonPlan,
    courseTitle,
    teacherGuidance,
  } = params;

  const safeDuration = Math.max(15, Math.min(180, Math.round(durationMinutes || 60)));
  const warmUpMinutes = Math.max(3, Math.min(10, Math.round(safeDuration * 0.13)));
  const wrapUpMinutes = Math.max(3, Math.min(10, Math.round(safeDuration * 0.13)));
  const coreTotal = Math.max(9, safeDuration - warmUpMinutes - wrapUpMinutes);
  const firstCoreMinutes = Math.ceil(coreTotal / 2);
  const secondCoreMinutes = Math.max(3, coreTotal - firstCoreMinutes);

  const planSkills = Array.isArray(curriculumLessonPlan?.['focus_skills'])
    ? (curriculumLessonPlan['focus_skills'] as unknown[]).filter(
        (s): s is Skill =>
          typeof s === 'string' &&
          (s === 'listening' || s === 'speaking' || s === 'reading' || s === 'writing'),
      )
    : [];
  const focusSkills: Skill[] =
    planSkills.length > 0
      ? planSkills.slice(0, 3)
      : profile.goal_synthesis.focus_skills.slice(0, 2);
  const primarySkill: Skill = focusSkills[0] ?? 'speaking';
  const secondarySkill: Skill = focusSkills[1] ?? primarySkill;

  const planObjectives = Array.isArray(curriculumLessonPlan?.['learning_objectives'])
    ? (curriculumLessonPlan['learning_objectives'] as unknown[])
        .filter((item): item is string => typeof item === 'string' && item.trim().length >= 2)
        .map((item) => clampChars(item, 200))
    : [];

  const candidateObjectives = Array.from(
    new Set([
      ...planObjectives,
      ...moduleObjectives.map((o) => clampChars(o, 200)).filter((o) => o.length >= 2),
      ...profile.priority_gaps
        .slice(0, 2)
        .map((g) => clampChars(`Khắc phục ${cleanGapTitle(g.label).shortTitle}`, 160)),
    ]),
  ).slice(0, 3);

  const objectives =
    candidateObjectives.length > 0
      ? candidateObjectives
      : [`Thực hành ${SKILL_VI[primarySkill]} đạt chuẩn ${envelope.target_cefr}`];

  const planTopics = Array.isArray(curriculumLessonPlan?.['topics'])
    ? (curriculumLessonPlan['topics'] as unknown[]).filter(
        (t): t is string => typeof t === 'string' && t.trim().length > 0,
      )
    : [];
  const primaryTopicRaw =
    planTopics[0] ??
    moduleTopics[0] ??
    retrieval.retrieved[0]?.entry.topics[0] ??
    profile.weak_topics[0] ??
    primarySkill;
  const primaryTopicLabel = humanizeTopic(primaryTopicRaw) || SKILL_VI[primarySkill];

  const leadAsset = retrieval.retrieved[0];
  const leadAssetTitle = leadAsset ? compactContentTitle(leadAsset.entry.title) : null;

  const warmUpPrompt = leadAssetTitle
    ? clampChars(
        `Kích hoạt từ khóa chủ đề ${primaryTopicLabel} trước khi khai thác học liệu "${leadAssetTitle}".`,
        260,
      )
    : clampChars(
        `Đặt 2 câu ngắn liên quan tới ${primaryTopicLabel} để khởi động phản xạ ${SKILL_VI[primarySkill]}.`,
        260,
      );

  const coreTasks: Stage3PreLessonContent['core_tasks'] = [
    {
      minutes: firstCoreMinutes,
      title: leadAssetTitle
        ? clampChars(`Khai thác học liệu: ${leadAssetTitle}`, 140)
        : clampChars(`Trọng tâm ${SKILL_VI[primarySkill]} · ${primaryTopicLabel}`, 140),
      teacher_cue: leadAssetTitle
        ? clampChars(
            `Hướng dẫn học viên phân tích "${leadAssetTitle}" (${leadAsset?.entry.cefr_level ?? envelope.target_cefr}) và kiểm tra điểm vướng chính.`,
            360,
          )
        : clampChars(
            `Dẫn dắt học viên xử lý mục tiêu "${clampWords(objectives[0] ?? primaryTopicLabel, 12)}" và ghi nhận lỗi lặp.`,
            360,
          ),
      student_task: clampChars(
        `Thực hiện nhiệm vụ ${SKILL_VI[primarySkill]} theo bối cảnh ${primaryTopicLabel} và đối chiếu lại ý chính.`,
        360,
      ),
    },
    {
      minutes: secondCoreMinutes,
      title: clampChars(`Thực hành 1-1 ${SKILL_VI[secondarySkill]} · ${primaryTopicLabel}`, 140),
      teacher_cue: teacherGuidance?.trim()
        ? clampChars(
            `Bám sát ghi chú GV: ${teacherGuidance.trim()}; đặt câu hỏi nối tiếp để sửa lỗi trực tiếp.`,
            360,
          )
        : clampChars(
            `Đặt 2 câu hỏi nối tiếp theo trình độ ${envelope.target_cefr}, sửa ngay cấu trúc và cách diễn đạt chưa tự nhiên.`,
            360,
          ),
      student_task: clampChars(
        `Phản hồi trực tiếp bằng ${SKILL_VI[secondarySkill]} với 2–3 ý rõ ràng và tự điều chỉnh sau góp ý.`,
        360,
      ),
    },
  ];

  const practiceDrills: Stage3Drill[] = [];
  for (const slot of retrieval.missingSlots.slice(0, 2)) {
    const rawTopic = slot.suggested_topics[0] ?? primaryTopicRaw;
    const topicLabel = humanizeTopic(rawTopic) || SKILL_VI[slot.skill];
    practiceDrills.push({
      skill: slot.skill,
      title: clampChars(`Luyện ${SKILL_VI[slot.skill]} · ${topicLabel}`, 120),
      cefr_level: envelope.target_cefr,
      instructions: clampChars(
        `Thực hành ngắn kỹ năng ${SKILL_VI[slot.skill]} (${envelope.target_cefr}) xoay quanh chủ đề ${topicLabel}.`,
        320,
      ),
      prompt: clampChars(
        `Chuẩn bị phản hồi ngắn về chủ đề "${topicLabel}" gồm ý chính, ví dụ cụ thể và kết luận.`,
        600,
      ),
      estimated_minutes: 8,
    });
  }

  if (practiceDrills.length === 0 && retrieval.retrieved.length === 0) {
    practiceDrills.push({
      skill: primarySkill,
      title: clampChars(`Chuẩn bị ${SKILL_VI[primarySkill]} · ${primaryTopicLabel}`, 120),
      cefr_level: envelope.target_cefr,
      instructions: clampChars(
        `Ôn 3 cụm từ cốt lõi và chuẩn bị trước 2 câu trả lời ngắn cho buổi 1-1.`,
        320,
      ),
      prompt: clampChars(
        `Tóm tắt mục tiêu của bạn trong chủ đề "${primaryTopicLabel}" bằng 3 câu rõ ý.`,
        600,
      ),
      estimated_minutes: 6,
    });
  }

  const studentPrep = leadAssetTitle
    ? clampChars(
        `Xem trước "${leadAssetTitle}" và ghi 2 câu hỏi cho chủ đề ${primaryTopicLabel}.`,
        175,
      )
    : clampChars(`Chuẩn bị trước 3 ý ngắn cho chủ đề ${primaryTopicLabel} trước giờ học 1-1.`, 175);

  const rawTitle = curriculumLessonTitle?.trim()
    ? stripLeadingModulePrefix(curriculumLessonTitle)
    : moduleTitle?.trim()
      ? `${stripLeadingModulePrefix(moduleTitle)} · ${primaryTopicLabel}`
      : courseTitle?.trim()
        ? `${courseTitle.trim()} · ${primaryTopicLabel}`
        : `Giáo án 1-1 · ${primaryTopicLabel}`;

  return {
    title: clampChars(`Giáo án 1-1 · ${clampWords(rawTitle, 7)}`, 180),
    content: {
      duration_minutes: safeDuration,
      objectives,
      warm_up: {
        minutes: warmUpMinutes,
        prompt: warmUpPrompt,
        focus: clampChars(`Khởi động ${primaryTopicLabel}`, 150),
      },
      core_tasks: coreTasks,
      wrap_up: {
        minutes: wrapUpMinutes,
        takeaway_check: clampChars(
          `Chốt lại 2 mẫu diễn đạt trọng tâm chủ đề ${primaryTopicLabel} và lỗi cần luyện thêm sau buổi.`,
          260,
        ),
      },
      student_prep: studentPrep,
      practice_drills: practiceDrills.slice(0, 4),
      target_cefr: envelope.target_cefr,
      focus_skills: focusSkills,
    },
  };
}

function buildDynamicFallbackStage4(params: {
  profile: LearnerGapProfile;
  targetPlan: RemedialTargetPlan;
  retrieval: RetrievalBundle;
  lessonSummary?: string | null | undefined;
  moduleTitle?: string | null | undefined;
  teacherGuidance?: string | null | undefined;
}): { title: string; content: Stage4RemedialContent } {
  const { profile, targetPlan, retrieval, lessonSummary, moduleTitle, teacherGuidance } = params;

  const fallbackSkill: Skill =
    targetPlan.focus_skills[0] ?? profile.goal_synthesis.focus_skills[0] ?? 'speaking';
  const targetCefr: CefrBand = targetPlan.target_cefr;

  const effectiveTargets =
    targetPlan.targets.length > 0
      ? targetPlan.targets.slice(0, 4)
      : [
          {
            id: 'lesson_context_focus',
            skill: fallbackSkill,
            category: (fallbackSkill === 'speaking'
              ? 'fluency'
              : fallbackSkill === 'listening' || fallbackSkill === 'reading'
                ? 'comprehension'
                : 'coherence') as PceErrorCategory,
            pattern: clampChars(
              lessonSummary?.trim() ||
                moduleTitle?.trim() ||
                `Củng cố ${SKILL_VI[fallbackSkill]} mức ${targetCefr}`,
              180,
            ),
            severity: 'medium' as const,
            count: 1,
            notes: null,
            source: 'learner_priority_gap' as const,
          },
        ];

  const errorFocus: Stage4ErrorFocus[] = effectiveTargets.map((t) => ({
    skill: t.skill,
    category: t.category,
    pattern: clampChars(t.pattern, 220),
  }));

  const drills: Stage4RemedialDrill[] = effectiveTargets.map((target, idx) => {
    const drillKind = drillKindForErrorTarget(target.category, target.skill);
    const catVi = ERROR_CATEGORY_VI[target.category];
    const cleanPattern = clampChars(target.pattern, 220);
    const shortPattern = clampWords(cleanPattern.replace(/→/g, ' '), 7);
    const matchedAsset = retrieval.retrieved[idx % Math.max(1, retrieval.retrieved.length)];
    const assetHint = matchedAsset
      ? ` Tham khảo học liệu "${compactContentTitle(matchedAsset.entry.title)}".`
      : '';
    const guidanceHint =
      idx === 0 && teacherGuidance?.trim()
        ? ` Lưu ý GV: ${clampWords(teacherGuidance.trim(), 12)}.`
        : '';

    let instructions = `Luyện khắc phục lỗi ${catVi.toLowerCase()} gắn trực tiếp với mẫu "${shortPattern}".${assetHint}${guidanceHint}`;
    let prompt = `Đặt 2 câu hoàn chỉnh áp dụng đúng mẫu "${cleanPattern}".`;
    let answerHint = target.notes
      ? clampChars(target.notes, 340)
      : `Đối chiếu kỹ phần sửa đúng trong mẫu "${shortPattern}" trước khi đọc lại.`;

    if (drillKind === 'error_fix') {
      instructions = `Tìm lỗi ngữ pháp và viết lại 2 câu đúng theo mẫu "${shortPattern}".${assetHint}${guidanceHint}`;
      prompt = `Sửa lỗi và viết lại câu chuẩn dựa trên mẫu buổi học: "${cleanPattern}".`;
    } else if (drillKind === 'speaking_cue') {
      instructions = `Đọc chậm rồi nói lại tự nhiên 3 lần tập trung vào ${catVi.toLowerCase()}: "${shortPattern}".${assetHint}${guidanceHint}`;
      prompt = `Ghi âm 30 giây sử dụng đúng cấu trúc và phát âm chuẩn cho mẫu: "${cleanPattern}".`;
    } else if (drillKind === 'vocab_recall') {
      instructions = `Ôn lại từ/cụm từ mới và đặt 2 câu ngữ cảnh thực tế từ mẫu "${shortPattern}".${assetHint}${guidanceHint}`;
      prompt = `Thay thế cách diễn đạt cũ bằng cụm chính xác trong mẫu: "${cleanPattern}".`;
    } else if (drillKind === 'listening_check') {
      instructions = `Nghe kỹ từ khóa trọng tâm và ghi chú lại chi tiết xoay quanh "${shortPattern}".${assetHint}${guidanceHint}`;
      prompt = `Xác định ý chính và thông tin điều kiện liên quan tới: "${cleanPattern}".`;
    } else {
      instructions = `Viết lại đoạn ngắn 2–3 câu mạch lạc khắc phục điểm yếu "${shortPattern}".${assetHint}${guidanceHint}`;
      prompt = `Sắp xếp ý và viết câu hoàn chỉnh áp dụng đúng mẫu: "${cleanPattern}".`;
    }

    if (!target.notes) {
      answerHint = clampChars(
        `Kiểm tra lại độ chính xác của "${shortPattern}" ở mức ${targetCefr} trước khi hoàn tất.`,
        340,
      );
    }

    return {
      drill_kind: drillKind,
      skill: target.skill,
      title: clampChars(`${catVi} · ${shortPattern}`, 140),
      cefr_level: targetCefr,
      target_error_pattern: cleanPattern,
      instructions: clampChars(instructions, 380),
      prompt: clampChars(prompt, 720),
      answer_hint: answerHint,
      estimated_minutes: 5,
    };
  });

  const focusSkills = Array.from(new Set(errorFocus.map((ef) => ef.skill))).slice(0, 4);
  const topCategories = Array.from(new Set(errorFocus.map((ef) => ERROR_CATEGORY_VI[ef.category])))
    .slice(0, 2)
    .join(' & ');
  const estimatedTotal = Math.max(
    2,
    Math.min(
      180,
      drills.reduce((sum, d) => sum + d.estimated_minutes, 0),
    ),
  );

  const summarySource =
    targetPlan.source === 'lesson_errors'
      ? `Củng cố ${errorFocus.length} lỗi ghi nhận trong buổi học (${topCategories}) ở mức ${targetCefr}.`
      : `Củng cố ${errorFocus.length} điểm yếu trọng tâm (${topCategories}) theo hồ sơ học viên mức ${targetCefr}.`;

  return {
    title: clampChars(`Bài củng cố sau buổi học · ${topCategories} (${targetCefr})`, 180),
    content: {
      summary: clampChars(summarySource, 195),
      target_cefr: targetCefr,
      focus_skills: focusSkills.length > 0 ? focusSkills : [fallbackSkill],
      error_focus: errorFocus,
      drills,
      estimated_total_minutes: estimatedTotal,
    },
  };
}

@Injectable()
export class PceContentGeneratorService {
  private readonly logger = new Logger(PceContentGeneratorService.name);

  constructor(
    @Optional() @Inject(AiProviderRegistry) private readonly providers?: AiProviderRegistry,
  ) {}

  async isLiveTextEnabled(): Promise<boolean> {
    if (!this.providers) return false;
    if (typeof this.providers.refreshConfig === 'function') {
      try {
        const cfg = await this.providers.refreshConfig();
        return cfg.ai_enabled && cfg.execution_mode === 'live';
      } catch {
        // Fall back to synchronous summary when refresh fails or in unit mocks.
      }
    }
    const summary = this.providers.modeSummary();
    return summary.ai_enabled && summary.execution_mode === 'live';
  }

  async generateStage1Roadmap(params: {
    placement?: Recommendation | undefined;
    profile: LearnerGapProfile;
    envelopes: readonly DifficultyEnvelope[];
    answers?: ConversationAnswers | undefined;
    policySkipReason?: string | null | undefined;
    deepDiagnostic?: DeepDiagnosticResult | null | undefined;
    aiEvaluation?: AiEvaluationResult | null | undefined;
    quickListening?: ListeningResult | null | undefined;
    verifiedMaterials?: readonly RankedContentCandidate[] | undefined;
    allowLiveAi?: boolean | undefined;
  }): Promise<{
    roadmap: RoadmapDraft;
    profileSummary: AiProfileSummary;
    provenance: PceFrameworkProvenance;
    validationReport: ContentValidationReport;
  }> {
    const fallbackRoadmap = buildDynamicFallbackRoadmap({
      profile: params.profile,
      envelopes: params.envelopes,
      answers: params.answers,
      deepDiagnostic: params.deepDiagnostic,
      verifiedMaterials: params.verifiedMaterials,
    });
    if (params.placement) personalizeRoadmap(fallbackRoadmap, params.placement);
    const fallbackSummary = buildCompactProfileSummary({
      profile: params.profile,
      answers: params.answers,
      deepDiagnostic: params.deepDiagnostic,
    });
    const fallbackValidation = validatePceOutput({
      stage: 'stage_1_roadmap',
      package_type: 'syllabus',
      title: fallbackRoadmap.title,
      summary: fallbackRoadmap.summary,
      target_cefr: fallbackRoadmap.target_cefr,
      roadmap: fallbackRoadmap,
    });

    if (params.allowLiveAi === false || !(await this.isLiveTextEnabled()) || !this.providers) {
      return {
        roadmap: fallbackRoadmap,
        profileSummary: fallbackSummary,
        provenance: 'deterministic_fallback',
        validationReport: fallbackValidation,
      };
    }

    const isQuickMode = params.profile.assessment_mode === 'quick';
    const compactWeakParts = params.deepDiagnostic
      ? params.deepDiagnostic.part_breakdown
          .filter((p) => p.total > 0 && p.percent < 80)
          .sort((a, b) => a.percent - b.percent)
          .slice(0, 4)
          .map((p) => ({ part: p.part, skill: SKILL_VI[p.skill], pct: p.percent }))
      : [];
    const unmeasuredSkillsVi = (params.profile.estimated_skills ?? []).map((s) => SKILL_VI[s]);
    const quickListeningScore = params.quickListening
      ? `${params.quickListening.gist + params.quickListening.details}/4`
      : null;

    try {
      const result = await this.providers.generateStructuredJson<
        z.infer<typeof stage1AiPayloadSchema>
      >({
        modelTier: 'deep',
        maxTokens: PCE_AI_MAX_TOKENS,
        retryOnTimeout: false,
        system: [
          'Bạn là chuyên gia thiết kế lộ trình FluentDuo PCE. Trả về DUY NHẤT JSON hợp lệ tiếng Việt theo đúng khóa: {"profile_summary":{"headline","assessment_commentary","goals","barriers","recommended_focus"},"roadmap":{"title","summary","entry_cefr","target_cefr","total_weeks","weekly_cadence":{"sessions_per_week","minutes_per_session","self_study_minutes_per_week"},"milestones":[{"module_index","title","target_cefr","focus_skills","key_outcome","estimated_weeks"}],"module_outlines":[{"module_index","title","target_cefr","learning_objectives","topics","focus_skills","estimated_lessons"}],"disclaimer"}}.',
          'QUY TẮC SIÊU NGẮN GỌN (UI nói ít hiểu nhiều):',
          '- profile_summary.headline <= 10 từ; goals & barriers 1-2 mục ngắn <= 10 từ; recommended_focus <= 16 từ.',
          '- profile_summary.assessment_commentary: 2-3 câu tiếng Việt súc tích (<= 60 từ), nhận xét trực tiếp kết quả bài đánh giá vừa làm, nêu rõ kỹ năng chưa đo (trong unmeasured_skills_vi) sẽ xác nhận ở buổi học thử 1-1 và lý do ưu tiên chặng 1.',
          '- Trong mọi văn bản tiếng Việt (assessment_commentary, headline, summary, goals, barriers, recommended_focus, titles), CHỈ dùng tên kỹ năng tiếng Việt ("Nghe", "Nói", "Đọc", "Viết"), TUYỆT ĐỐI KHÔNG viết từ tiếng Anh "listening"/"speaking"/"reading"/"writing" hay "high"/"moderate"/"light".',
          '- Nếu mode là "quick", chỉ nhắc điểm theo dạng "X/4" (ví dụ "2/4 câu Nghe"), TUYỆT ĐỐI KHÔNG viết thang điểm "/100".',
          '- roadmap.title <= 8 từ; roadmap.summary 1 câu <= 20 từ, không viết văn dài dòng.',
          '- milestones[].title & module_outlines[].title <= 6 từ, TUYỆT ĐỐI KHÔNG thêm tiền tố "Module 1:" hay "Module 1 ·".',
          '- Mỗi module_outlines[].learning_objectives chỉ 1-2 gạch đầu dòng <= 10 từ, KHÔNG viết câu khuôn mẫu "Hoàn thành X buổi học...".',
          '- Bước nhảy CEFR giữa các milestone liên tiếp <= 1 bậc. Không tự bịa URL, tên giáo trình bản quyền hay văn bản mẫu.',
          '- Viết giọng văn giáo vụ trực diện, súc tích; TUYỆT ĐỐI KHÔNG dùng từ sáo rỗng hoặc quảng cáo AI: "độc nhất", "văn bản nguyên bản", "cá nhân hóa", "tầng CEFR", "Trung cao cấp độc lập", "nền tảng vững chắc", "ấn tượng", "bứt phá", "vượt trội", "hành trình", "tối ưu hóa", "Alex", "Gia sư AI".',
          `- Giữ nguyên roadmap.disclaimer đúng chuỗi: "${STAGE1_PREVIEW_DISCLAIMER}".`,
        ].join('\n'),
        user: JSON.stringify({
          entry_cefr: params.profile.entry_cefr,
          target_cefr: params.profile.target_cefr,
          mode: params.profile.assessment_mode,
          ...(isQuickMode
            ? {
                quick_listening_score: quickListeningScore,
                quick_listening_breakdown: params.quickListening
                  ? {
                      main_idea: `${params.quickListening.gist}/2`,
                      details: `${params.quickListening.details}/2`,
                    }
                  : null,
              }
            : params.aiEvaluation
              ? {
                  scores: params.profile.skill_scores,
                  entry_placement: {
                    version: params.aiEvaluation.version,
                    theme: params.aiEvaluation.theme_label,
                    mcq_score: `${params.aiEvaluation.total_correct}/${params.aiEvaluation.total_questions}`,
                    section_breakdown: params.aiEvaluation.section_breakdown.map((s) => ({
                      label: s.label,
                      score: `${s.correct}/${s.total} (${s.percent}%)`,
                    })),
                    writing_score: params.aiEvaluation.writing.score,
                    writing_status: params.aiEvaluation.writing.status,
                    ...(params.aiEvaluation.writing.tasks
                      ? {
                          writing_tasks: params.aiEvaluation.writing.tasks.map((t) => ({
                            task_id: t.task_id,
                            status: t.status,
                            score: t.score,
                            cefr: t.cefr,
                          })),
                        }
                      : {}),
                    priority_gaps: params.aiEvaluation.priority_gaps_vi.slice(0, 3),
                  },
                }
              : {
                  scores: params.profile.skill_scores,
                  weak_parts: compactWeakParts,
                }),
          strengths: params.profile.strengths.slice(0, 3),
          unmeasured_skills_vi: unmeasuredSkillsVi,
          gaps: params.profile.priority_gaps.slice(0, 4).map((g) => ({
            skill: SKILL_VI[g.skill],
            topic: humanizeTopic(g.topic),
            score: isQuickMode ? undefined : g.score,
          })),
          goal: GOAL_SHORT_VI[params.profile.goal_synthesis.primary_goal] ?? 'Tiếng Anh 1-1',
          scenario: deriveScenarioShortLabel(params.answers),
          barrier: params.answers?.barrier
            ? (BARRIER_SHORT_VI[params.answers.barrier] ?? null)
            : null,
          cadence: {
            days: params.profile.goal_synthesis.weekly_days,
            mins: params.profile.goal_synthesis.session_minutes,
          },
          modules: params.envelopes.map((e) => ({
            index: e.module_index,
            cefr: e.target_cefr,
            lessons: e.recommended_lessons_count,
          })),
          verified_topics: (params.verifiedMaterials ?? []).slice(0, 6).map((m) => ({
            title: compactContentTitle(m.entry.title),
            cefr: m.entry.cefr_level,
            skills: m.entry.skills.map((s) => SKILL_VI[s]),
          })),
        }),
        schemaName: 'pce_stage1_roadmap',
        jsonSchema: stage1AiJsonSchema,
        temperature: 0.2,
        maxRetries: 1,
        fixtureOutput: () => ({
          profile_summary: {
            headline: fallbackSummary.headline,
            goals: fallbackSummary.goals,
            barriers: fallbackSummary.barriers,
            recommended_focus: fallbackSummary.recommended_focus,
          },
          roadmap: fallbackRoadmap,
        }),
        validate: (raw) => {
          const parsed = stage1AiPayloadSchema.safeParse(raw);
          if (!parsed.success) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason: parsed.error.issues[0]?.message ?? 'Invalid Stage 1 roadmap payload',
            };
          }
          const learnerCopyFields: string[] = [
            parsed.data.profile_summary.headline,
            parsed.data.profile_summary.recommended_focus,
            ...(parsed.data.profile_summary.assessment_commentary
              ? [parsed.data.profile_summary.assessment_commentary]
              : []),
            ...parsed.data.profile_summary.goals,
            ...parsed.data.profile_summary.barriers,
            parsed.data.roadmap.title,
            parsed.data.roadmap.summary,
            ...parsed.data.roadmap.milestones.flatMap((m) => [m.title, m.key_outcome]),
            ...parsed.data.roadmap.module_outlines.flatMap((mo) => [
              mo.title,
              ...mo.learning_objectives,
            ]),
          ];
          if (
            learnerCopyFields.some((text) =>
              /\b(?:listening|speaking|reading|writing)\b/i.test(text),
            )
          ) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason:
                'Use Vietnamese skill names (Nghe, Nói, Đọc, Viết) instead of English skill words',
            };
          }
          if (isQuickMode && learnerCopyFields.some((text) => /\/\s*100\b/.test(text))) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason: 'Quick mode must report scores as X/4, never /100',
            };
          }
          return { ok: true, data: parsed.data };
        },
      });

      if (result.provider === 'deterministic_fixture') {
        return {
          roadmap: fallbackRoadmap,
          profileSummary: fallbackSummary,
          provenance: 'deterministic_fallback',
          validationReport: fallbackValidation,
        };
      }

      const normalizedRoadmap = normalizeLiveRoadmap(result.data.roadmap);
      const profileTextBlocks: Array<{ path: string; text: string }> = [
        { path: 'profile_summary.headline', text: result.data.profile_summary.headline },
        {
          path: 'profile_summary.recommended_focus',
          text: result.data.profile_summary.recommended_focus,
        },
        ...(result.data.profile_summary.assessment_commentary
          ? [
              {
                path: 'profile_summary.assessment_commentary',
                text: result.data.profile_summary.assessment_commentary,
              },
            ]
          : []),
        ...result.data.profile_summary.goals.map((g, idx) => ({
          path: `profile_summary.goals.${idx}`,
          text: g,
        })),
        ...result.data.profile_summary.barriers.map((b, idx) => ({
          path: `profile_summary.barriers.${idx}`,
          text: b,
        })),
      ];
      const liveValidation = validatePceOutput({
        stage: 'stage_1_roadmap',
        package_type: 'syllabus',
        title: normalizedRoadmap.title,
        summary: normalizedRoadmap.summary,
        target_cefr: normalizedRoadmap.target_cefr,
        roadmap: normalizedRoadmap,
        text_blocks: profileTextBlocks,
      });

      if (!liveValidation.passed) {
        this.logger.warn(
          `Stage 1 AI output failed 4-axis validation (${liveValidation.issues.length} issues); falling back cleanly`,
        );
        return {
          roadmap: fallbackRoadmap,
          profileSummary: fallbackSummary,
          provenance: 'deterministic_fallback',
          validationReport: fallbackValidation,
        };
      }

      const liveSummary = aiProfileSummarySchema.parse({
        ...result.data.profile_summary,
        headline: sanitizeBackendCopy(result.data.profile_summary.headline),
        ...(result.data.profile_summary.assessment_commentary
          ? {
              assessment_commentary: sanitizeBackendCopy(
                result.data.profile_summary.assessment_commentary,
              ),
            }
          : {}),
        goals: result.data.profile_summary.goals.map((g) => sanitizeBackendCopy(g)),
        barriers: result.data.profile_summary.barriers.map((b) => sanitizeBackendCopy(b)),
        recommended_focus: sanitizeBackendCopy(result.data.profile_summary.recommended_focus),
        provenance: 'ai_live',
      });

      return {
        roadmap: normalizedRoadmap,
        profileSummary: liveSummary,
        provenance: 'ai_live',
        validationReport: liveValidation,
      };
    } catch (error) {
      this.logger.warn(
        `Stage 1 AI generation unavailable (${error instanceof Error ? error.message : 'error'}); using dynamic fallback`,
      );
      return {
        roadmap: fallbackRoadmap,
        profileSummary: fallbackSummary,
        provenance: 'deterministic_fallback',
        validationReport: fallbackValidation,
      };
    }
  }

  async generateStage2Module1(params: {
    placement?: Recommendation | undefined;
    profile: LearnerGapProfile;
    envelope: DifficultyEnvelope;
    retrieval: RetrievalBundle;
    moduleOutline?: RoadmapDraft['module_outlines'][number] | null | undefined;
    courseTitle?: string | null | undefined;
    teacherGuidance?: string | null | undefined;
    allowLiveAi?: boolean | undefined;
  }): Promise<{
    moduleDraft: ModuleCurriculumDraft;
    generatedItems: PceGeneratedPackageItem[];
    provenance: PcePackageProvenance;
    syllabusValidation: ContentValidationReport;
    practiceValidation: ContentValidationReport;
    rubric: ExamQuestionRubric;
  }> {
    const primarySkill =
      params.placement?.skill ?? params.profile.goal_synthesis.focus_skills[0] ?? 'speaking';
    const rubric = buildDefaultRubricForQuestion(
      primarySkill === 'listening' || primarySkill === 'reading' ? 'writing' : primarySkill,
      params.profile.goal_synthesis.primary_goal === 'ielts' ? 'ielts' : 'general',
      20,
    );

    const fallback = buildDynamicFallbackModule1({
      placement: params.placement,
      profile: params.profile,
      envelope: params.envelope,
      retrieval: params.retrieval,
      moduleOutline: params.moduleOutline ?? null,
      courseTitle: params.courseTitle ?? null,
      teacherGuidance: params.teacherGuidance ?? null,
      rubric,
    });

    if (params.placement) {
      const rec = params.placement;
      personalizeModule(fallback.moduleDraft, rec);
      fallback.generatedItems.unshift({
        item_kind: rec.skill === 'speaking' ? 'speaking_drill' : 'reading_practice',
        skill: rec.skill,
        title: rec.title,
        cefr_level: params.envelope.target_cefr,
        instructions: rec.success_criterion,
        prompt: rec.activity,
        target_topics: [rec.task_id],
        estimated_minutes: 8,
      });
    }
    const retrievedValidationItems = params.retrieval.retrieved.map((r) => ({
      id: r.entry.id,
      title: r.entry.title,
      license: r.entry.license,
      review_status: r.entry.review_status,
      cefr_level: r.entry.cefr_level,
      source_metadata: r.entry.source_metadata,
    }));

    const computeProvenance = (usedAiLive: boolean): PcePackageProvenance => {
      if (params.placement)
        return params.retrieval.retrieved.length ? 'hybrid' : 'deterministic_fallback';
      if (params.retrieval.retrieved.length > 0 && params.retrieval.missingTotal === 0) {
        return 'bank_only';
      }
      if (params.retrieval.retrieved.length > 0 && params.retrieval.missingTotal > 0) {
        return 'hybrid';
      }
      return usedAiLive ? 'ai_only' : 'deterministic_fallback';
    };

    const validateStage2 = (
      moduleDraft: ModuleCurriculumDraft,
      generatedItems: readonly PceGeneratedPackageItem[],
    ) => {
      const syllabusValidation = validatePceOutput({
        stage: 'stage_2_module',
        package_type: 'syllabus',
        title: moduleDraft.title,
        summary: moduleDraft.summary,
        target_cefr: moduleDraft.target_cefr,
        difficulty_envelope: params.envelope,
        module: moduleDraft,
        retrieved_items: retrievedValidationItems,
        rubric,
      });

      const practiceValidation = validatePceOutput({
        stage: 'stage_2_module',
        package_type: 'practice',
        title: `Học liệu ${moduleDraft.title}`,
        summary: moduleDraft.summary,
        target_cefr: moduleDraft.target_cefr,
        difficulty_envelope: params.envelope,
        learning_objectives: moduleDraft.learning_objectives,
        text_blocks: generatedItems.map((item, idx) => ({
          path: `delta_items.${idx}`,
          text: `${item.title}. ${item.instructions} ${item.prompt}`,
          cefr_level: item.cefr_level,
        })),
        retrieved_items: retrievedValidationItems,
        rubric,
      });

      return { syllabusValidation, practiceValidation };
    };

    const fallbackChecks = validateStage2(fallback.moduleDraft, fallback.generatedItems);

    if (params.allowLiveAi === false || !(await this.isLiveTextEnabled()) || !this.providers) {
      return {
        moduleDraft: fallback.moduleDraft,
        generatedItems: fallback.generatedItems,
        provenance: computeProvenance(false),
        syllabusValidation: fallbackChecks.syllabusValidation,
        practiceValidation: fallbackChecks.practiceValidation,
        rubric,
      };
    }

    try {
      const result = await this.providers.generateStructuredJson({
        modelTier: 'deep',
        maxTokens: PCE_AI_MAX_TOKENS,
        system: [
          `Bạn là FluentDuo PCE Retrieval-First Generator. Trả về DUY NHẤT JSON hợp lệ tiếng Việt theo đúng khóa: {"module":{"module_index":${params.envelope.module_index},"title","summary","entry_cefr","target_cefr","scaffolding_level","estimated_weeks","learning_objectives","topics","focus_skills","lessons":[{"lesson_index","title","target_cefr","focus_skills","duration_minutes","learning_objectives","topics","warm_up","core_tasks","wrap_up","homework_hint"}]},"delta_items":[{"item_kind","skill","title","cefr_level","instructions","prompt","target_topics","estimated_minutes"}]}.`,
          'QUY TẮC SIÊU NGẮN GỌN & RETRIEVAL-FIRST:',
          '- module.title <= 6 từ, KHÔNG thêm tiền tố "Module 1:" hay "Module 1 ·".',
          '- module.summary 1 câu <= 20 từ; learning_objectives 2-3 gạch đầu dòng <= 10 từ; KHÔNG dùng từ tiếng Anh như "high"/"moderate"/"light" trong văn bản hiển thị.',
          '- Mỗi lesson.title <= 6 từ; warm_up, core_tasks, wrap_up, homework_hint ngắn gọn <= 16 từ, ưu tiên khai thác retrieved_materials trước.',
          '- Chỉ sinh delta_items cho đúng missing_slots (để mảng rỗng nếu missing_slots rỗng). Giữ CEFR trong allowed_min_cefr..allowed_max_cefr. Không URL lạ, không tài liệu bản quyền.',
          PCE_ONE_ON_ONE_PROMPT_RULE,
        ].join('\n'),
        user: JSON.stringify({
          course: params.courseTitle ?? null,
          guidance: params.teacherGuidance ?? null,
          envelope: {
            module_index: params.envelope.module_index,
            entry_cefr: params.envelope.entry_cefr,
            target_cefr: params.envelope.target_cefr,
            allowed_min_cefr: params.envelope.allowed_min_cefr,
            allowed_max_cefr: params.envelope.allowed_max_cefr,
            scaffolding_level: params.envelope.scaffolding_level,
            lesson_minutes: params.envelope.target_lesson_minutes,
            lessons_count: params.envelope.recommended_lessons_count,
          },
          gaps: params.profile.priority_gaps.slice(0, 4).map((g) => ({
            skill: g.skill,
            topic: g.topic,
            score: g.score,
          })),
          outline: params.moduleOutline
            ? {
                title: stripLeadingModulePrefix(params.moduleOutline.title),
                objectives: params.moduleOutline.learning_objectives.slice(0, 2),
                skills: params.moduleOutline.focus_skills,
              }
            : null,
          retrieved_materials: params.retrieval.retrieved.map((r) => ({
            title: r.entry.title,
            cefr: r.entry.cefr_level,
            skills: r.entry.skills,
            topics: r.entry.topics.slice(0, 3),
          })),
          missing_slots: params.retrieval.missingSlots,
        }),
        schemaName: 'pce_stage2_module1',
        jsonSchema: stage2AiJsonSchema,
        temperature: 0.2,
        maxRetries: 1,
        fixtureOutput: () => ({
          module: fallback.moduleDraft,
          delta_items: fallback.generatedItems,
        }),
        validate: (raw) => {
          const parsed = stage2AiPayloadSchema.safeParse(raw);
          if (!parsed.success) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason: parsed.error.issues[0]?.message ?? 'Invalid Stage 2 module payload',
            };
          }
          return { ok: true, data: parsed.data };
        },
      });

      if (result.provider === 'deterministic_fixture') {
        return {
          moduleDraft: fallback.moduleDraft,
          generatedItems: fallback.generatedItems,
          provenance: computeProvenance(false),
          syllabusValidation: fallbackChecks.syllabusValidation,
          practiceValidation: fallbackChecks.practiceValidation,
          rubric,
        };
      }

      const candidateModule: ModuleCurriculumDraft = adaptStage2ModuleForOneOnOne({
        ...result.data.module,
        module_index: params.envelope.module_index,
        title: stripLeadingModulePrefix(result.data.module.title),
        rubric: result.data.module.rubric ?? rubric,
      });
      const rawCandidateItems =
        params.retrieval.missingTotal === 0
          ? []
          : result.data.delta_items.length > 0
            ? result.data.delta_items
            : fallback.generatedItems;
      const candidateItems = rawCandidateItems.map((item) => ({
        ...item,
        instructions: adaptTextForOneOnOne(item.instructions),
        prompt: adaptTextForOneOnOne(item.prompt),
      }));

      const liveChecks = validateStage2(candidateModule, candidateItems);
      if (!liveChecks.syllabusValidation.passed || !liveChecks.practiceValidation.passed) {
        this.logger.warn(
          'Stage 2 AI module output failed 4-axis validation; falling back to validated dynamic draft',
        );
        return {
          moduleDraft: fallback.moduleDraft,
          generatedItems: fallback.generatedItems,
          provenance: computeProvenance(false),
          syllabusValidation: fallbackChecks.syllabusValidation,
          practiceValidation: fallbackChecks.practiceValidation,
          rubric,
        };
      }

      return {
        moduleDraft: candidateModule,
        generatedItems: candidateItems,
        provenance: computeProvenance(true),
        syllabusValidation: liveChecks.syllabusValidation,
        practiceValidation: liveChecks.practiceValidation,
        rubric,
      };
    } catch (error) {
      this.logger.warn(
        `Stage 2 AI generation unavailable (${error instanceof Error ? error.message : 'error'}); falling back cleanly with R2 retrieved materials`,
      );
      return {
        moduleDraft: fallback.moduleDraft,
        generatedItems: fallback.generatedItems,
        provenance: computeProvenance(false),
        syllabusValidation: fallbackChecks.syllabusValidation,
        practiceValidation: fallbackChecks.practiceValidation,
        rubric,
      };
    }
  }

  async generateStage3PreLesson(params: {
    profile: LearnerGapProfile;
    envelope: DifficultyEnvelope;
    retrieval: RetrievalBundle;
    durationMinutes: number;
    moduleTitle?: string | null | undefined;
    moduleObjectives?: readonly string[] | undefined;
    moduleTopics?: readonly string[] | undefined;
    curriculumLessonTitle?: string | null | undefined;
    curriculumLessonPlan?: Record<string, unknown> | null | undefined;
    courseTitle?: string | null | undefined;
    teacherGuidance?: string | null | undefined;
    allowLiveAi?: boolean | undefined;
  }): Promise<{
    title: string;
    content: Stage3PreLessonContent;
    provenance: PcePackageProvenance;
    validationReport: ContentValidationReport;
  }> {
    const fallback = buildDynamicFallbackStage3(params);
    const retrievedValidationItems = params.retrieval.retrieved.map((r) => ({
      id: r.entry.id,
      title: r.entry.title,
      license: r.entry.license,
      review_status: r.entry.review_status,
      cefr_level: r.entry.cefr_level,
      source_metadata: r.entry.source_metadata,
    }));

    const computeProvenance = (usedAiLive: boolean, drillsCount: number): PcePackageProvenance => {
      if (params.retrieval.retrieved.length > 0 && drillsCount === 0) {
        return 'bank_only';
      }
      if (params.retrieval.retrieved.length > 0) {
        return 'hybrid';
      }
      return usedAiLive ? 'ai_only' : 'deterministic_fallback';
    };

    const runValidation = (title: string, content: Stage3PreLessonContent) =>
      validatePceOutput({
        stage: 'stage_3_pre_lesson',
        package_type: 'lesson_plan',
        title,
        target_cefr: content.target_cefr,
        difficulty_envelope: params.envelope,
        stage3_content: content,
        retrieved_items: retrievedValidationItems,
      });

    const fallbackValidation = runValidation(fallback.title, fallback.content);

    if (params.allowLiveAi === false || !(await this.isLiveTextEnabled()) || !this.providers) {
      return {
        title: fallback.title,
        content: fallback.content,
        provenance: computeProvenance(false, fallback.content.practice_drills.length),
        validationReport: fallbackValidation,
      };
    }

    try {
      const result = await this.providers.generateStructuredJson({
        modelTier: 'deep',
        maxTokens: PCE_AI_MAX_TOKENS,
        system: [
          'Bạn là FluentDuo PCE Pre-Lesson Generator (Stage 3). Trả về DUY NHẤT JSON tiếng Việt hợp lệ theo đúng khóa: {"title","content":{"duration_minutes","objectives","warm_up":{"minutes","prompt","focus"},"core_tasks":[{"minutes","title","teacher_cue","student_task"}],"wrap_up":{"minutes","takeaway_check"},"student_prep","practice_drills":[{"skill","title","cefr_level","instructions","prompt","estimated_minutes"}],"target_cefr","focus_skills"}}.',
          'QUY TẮC SIÊU NGẮN GỌN & RETRIEVAL-FIRST:',
          '- Tổng thời lượng warm_up.minutes + core_tasks[].minutes + wrap_up.minutes khớp gần với duration_minutes.',
          '- objectives gồm 1-3 mục ngắn; student_prep tối đa 180 ký tự.',
          '- Ưu tiên khai thác retrieved_materials trong core_tasks; chỉ thêm 0-3 practice_drills bổ trợ cho missing_slots.',
          '- Giữ target_cefr và mọi drill.cefr_level trong allowed_min_cefr..allowed_max_cefr.',
          '- KHÔNG dùng chữ tiếng Anh như "high"/"moderate"/"light" hay mã snake_case nội bộ trong lời văn tiếng Việt. Không URL giả, không trích dẫn giáo trình bản quyền.',
          PCE_ONE_ON_ONE_PROMPT_RULE,
        ].join('\n'),
        user: JSON.stringify({
          course: params.courseTitle ?? null,
          duration_minutes: Math.max(15, Math.min(180, Math.round(params.durationMinutes || 60))),
          module_title: params.moduleTitle ?? null,
          module_objectives: (params.moduleObjectives ?? []).slice(0, 4),
          module_topics: (params.moduleTopics ?? []).slice(0, 6),
          lesson_outline: params.curriculumLessonTitle
            ? {
                title: params.curriculumLessonTitle,
                plan: params.curriculumLessonPlan ?? {},
              }
            : null,
          teacher_guidance: params.teacherGuidance ?? null,
          envelope: {
            entry_cefr: params.envelope.entry_cefr,
            target_cefr: params.envelope.target_cefr,
            allowed_min_cefr: params.envelope.allowed_min_cefr,
            allowed_max_cefr: params.envelope.allowed_max_cefr,
          },
          priority_gaps: params.profile.priority_gaps.slice(0, 4).map((g) => ({
            skill: g.skill,
            label: g.label,
            score: g.score,
          })),
          retrieved_materials: params.retrieval.retrieved.map((r) => ({
            title: r.entry.title,
            cefr: r.entry.cefr_level,
            skills: r.entry.skills,
            topics: r.entry.topics.slice(0, 3),
          })),
          missing_slots: params.retrieval.missingSlots,
        }),
        schemaName: 'pce_stage3_pre_lesson',
        jsonSchema: stage3AiJsonSchema,
        temperature: 0.2,
        maxRetries: 1,
        fixtureOutput: () => fallback,
        validate: (raw) => {
          const parsed = stage3AiPayloadSchema.safeParse(raw);
          if (!parsed.success) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason: parsed.error.issues[0]?.message ?? 'Invalid Stage 3 pre-lesson payload',
            };
          }
          return { ok: true, data: parsed.data };
        },
      });

      if (result.provider === 'deterministic_fixture') {
        return {
          title: fallback.title,
          content: fallback.content,
          provenance: computeProvenance(false, fallback.content.practice_drills.length),
          validationReport: fallbackValidation,
        };
      }

      const adaptedTitle = adaptTextForOneOnOne(result.data.title);
      const adaptedContent = adaptStage3ContentForOneOnOne(result.data.content);
      const liveValidation = runValidation(adaptedTitle, adaptedContent);
      if (!liveValidation.passed) {
        this.logger.warn(
          `Stage 3 AI output failed 4-axis validation (${liveValidation.issues.length} issues); falling back cleanly`,
        );
        return {
          title: fallback.title,
          content: fallback.content,
          provenance: computeProvenance(false, fallback.content.practice_drills.length),
          validationReport: fallbackValidation,
        };
      }

      return {
        title: clampChars(adaptedTitle, 200),
        content: adaptedContent,
        provenance: computeProvenance(true, adaptedContent.practice_drills.length),
        validationReport: liveValidation,
      };
    } catch (error) {
      this.logger.warn(
        `Stage 3 AI generation unavailable (${error instanceof Error ? error.message : 'error'}); falling back cleanly`,
      );
      return {
        title: fallback.title,
        content: fallback.content,
        provenance: computeProvenance(false, fallback.content.practice_drills.length),
        validationReport: fallbackValidation,
      };
    }
  }

  async generateStage4Remedial(params: {
    profile: LearnerGapProfile;
    targetPlan: RemedialTargetPlan;
    retrieval: RetrievalBundle;
    lessonSummary?: string | null | undefined;
    moduleTitle?: string | null | undefined;
    teacherGuidance?: string | null | undefined;
    allowLiveAi?: boolean | undefined;
  }): Promise<{
    title: string;
    content: Stage4RemedialContent;
    rubric: ExamQuestionRubric;
    provenance: PcePackageProvenance;
    validationReport: ContentValidationReport;
  }> {
    const primaryFocusSkill =
      params.targetPlan.focus_skills[0] ??
      params.profile.goal_synthesis.focus_skills[0] ??
      'writing';
    const rubric = buildDefaultRubricForQuestion(
      primaryFocusSkill === 'listening' || primaryFocusSkill === 'reading'
        ? 'writing'
        : primaryFocusSkill,
      params.profile.goal_synthesis.primary_goal === 'ielts' ? 'ielts' : 'general',
      20,
    );

    const fallback = buildDynamicFallbackStage4(params);
    const retrievedValidationItems = params.retrieval.retrieved.map((r) => ({
      id: r.entry.id,
      title: r.entry.title,
      license: r.entry.license,
      review_status: r.entry.review_status,
      cefr_level: r.entry.cefr_level,
      source_metadata: r.entry.source_metadata,
    }));

    const targetRank = CEFR_BAND_RANK[params.targetPlan.target_cefr];
    const remedialEnvelope = {
      target_cefr: params.targetPlan.target_cefr,
      allowed_min_cefr: cefrBandFromRank(Math.max(1, targetRank - 1)),
      allowed_max_cefr: cefrBandFromRank(Math.min(6, targetRank + 1)),
    };

    const computeProvenance = (usedAiLive: boolean): PcePackageProvenance => {
      if (params.retrieval.retrieved.length > 0) {
        return 'hybrid';
      }
      return usedAiLive ? 'ai_only' : 'deterministic_fallback';
    };

    const runValidation = (title: string, content: Stage4RemedialContent) =>
      validatePceOutput({
        stage: 'stage_4_remedial',
        package_type: 'practice',
        title,
        target_cefr: content.target_cefr,
        difficulty_envelope: remedialEnvelope,
        stage4_content: content,
        retrieved_items: retrievedValidationItems,
        rubric,
      });

    const fallbackValidation = runValidation(fallback.title, fallback.content);

    if (params.allowLiveAi === false || !(await this.isLiveTextEnabled()) || !this.providers) {
      return {
        title: fallback.title,
        content: fallback.content,
        rubric,
        provenance: computeProvenance(false),
        validationReport: fallbackValidation,
      };
    }

    try {
      const result = await this.providers.generateStructuredJson({
        modelTier: 'deep',
        maxTokens: PCE_AI_MAX_TOKENS,
        system: [
          'Bạn là FluentDuo PCE Post-Lesson Remedial Generator (Stage 4). Trả về DUY NHẤT JSON tiếng Việt hợp lệ theo đúng khóa: {"title","content":{"summary","target_cefr","focus_skills","error_focus":[{"skill","category","pattern"}],"drills":[{"drill_kind","skill","title","cefr_level","target_error_pattern","instructions","prompt","answer_hint","estimated_minutes"}],"estimated_total_minutes"}}.',
          'QUY TẮC BÁM SÁT LỖI THỰC TẾ & NGẮN GỌN:',
          '- summary tối đa 200 ký tự, tiếng Việt súc tích.',
          '- Mọi drill PHẢI bám sát trực tiếp các mẫu lỗi trong error_targets (giữ nguyên target_error_pattern khớp với error_focus[].pattern).',
          '- drill_kind chỉ chọn trong: error_fix, sentence_build, listening_check, speaking_cue, vocab_recall (CHỈ đặt trong trường drill_kind, TUYỆT ĐỐI KHÔNG nhắc tên mã đó hay chữ "high"/"moderate"/"light" trong title/summary/instructions/answer_hint).',
          '- Giữ target_cefr và mọi drill.cefr_level trong allowed_min_cefr..allowed_max_cefr. Không bịa URL hay tài liệu bản quyền.',
          PCE_ONE_ON_ONE_PROMPT_RULE,
        ].join('\n'),
        user: JSON.stringify({
          source: params.targetPlan.source,
          target_cefr: params.targetPlan.target_cefr,
          allowed_min_cefr: remedialEnvelope.allowed_min_cefr,
          allowed_max_cefr: remedialEnvelope.allowed_max_cefr,
          lesson_summary: params.lessonSummary ?? null,
          module_title: params.moduleTitle ?? null,
          teacher_guidance: params.teacherGuidance ?? null,
          error_targets: params.targetPlan.targets.map((t) => ({
            skill: t.skill,
            category: t.category,
            pattern: t.pattern,
            count: t.count,
            notes: t.notes,
          })),
          retrieved_materials: params.retrieval.retrieved.map((r) => ({
            title: r.entry.title,
            cefr: r.entry.cefr_level,
            skills: r.entry.skills,
            topics: r.entry.topics.slice(0, 3),
          })),
        }),
        schemaName: 'pce_stage4_remedial',
        jsonSchema: stage4AiJsonSchema,
        temperature: 0.2,
        maxRetries: 1,
        fixtureOutput: () => fallback,
        validate: (raw) => {
          const parsed = stage4AiPayloadSchema.safeParse(raw);
          if (!parsed.success) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason: parsed.error.issues[0]?.message ?? 'Invalid Stage 4 remedial payload',
            };
          }
          return { ok: true, data: parsed.data };
        },
      });

      if (result.provider === 'deterministic_fixture') {
        return {
          title: fallback.title,
          content: fallback.content,
          rubric,
          provenance: computeProvenance(false),
          validationReport: fallbackValidation,
        };
      }

      const adaptedTitle = adaptTextForOneOnOne(result.data.title);
      const adaptedContent = adaptStage4ContentForOneOnOne(result.data.content);
      const liveValidation = runValidation(adaptedTitle, adaptedContent);
      if (!liveValidation.passed) {
        this.logger.warn(
          `Stage 4 AI output failed 4-axis validation (${liveValidation.issues.length} issues); falling back cleanly`,
        );
        return {
          title: fallback.title,
          content: fallback.content,
          rubric,
          provenance: computeProvenance(false),
          validationReport: fallbackValidation,
        };
      }

      return {
        title: clampChars(adaptedTitle, 200),
        content: adaptedContent,
        rubric,
        provenance: computeProvenance(true),
        validationReport: liveValidation,
      };
    } catch (error) {
      this.logger.warn(
        `Stage 4 AI generation unavailable (${error instanceof Error ? error.message : 'error'}); falling back cleanly`,
      );
      return {
        title: fallback.title,
        content: fallback.content,
        rubric,
        provenance: computeProvenance(false),
        validationReport: fallbackValidation,
      };
    }
  }

  async generateStage5ModuleEval(params: {
    profile: LearnerGapProfile;
    envelope: DifficultyEnvelope;
    retrieval: RetrievalBundle;
    moduleIndex: number;
    moduleTitle: string;
    moduleObjectives: readonly string[];
    moduleTopics: readonly string[];
    focusSkills: readonly Skill[];
    teacherGuidance?: string | null | undefined;
    allowLiveAi?: boolean | undefined;
  }): Promise<{
    title: string;
    content: Stage5ModuleEvalContent;
    rubric: ExamQuestionRubric;
    provenance: PcePackageProvenance;
    validationReport: ContentValidationReport;
  }> {
    const cleanModuleTitle = stripLeadingModulePrefix(params.moduleTitle);
    const targetCefr: CefrBand = params.envelope.target_cefr;
    const focusSkills: Skill[] =
      params.focusSkills.length > 0
        ? Array.from(new Set(params.focusSkills)).slice(0, 4)
        : params.profile.goal_synthesis.focus_skills.slice(0, 3);
    const primarySkill: Skill = focusSkills[0] ?? 'speaking';
    const secondarySkill: Skill =
      focusSkills[1] ?? (primarySkill === 'reading' ? 'listening' : 'reading');
    const productiveSkill: Skill =
      focusSkills.find((s) => s === 'speaking' || s === 'writing') ?? 'speaking';

    const rubric = buildDefaultRubricForQuestion(
      productiveSkill,
      params.profile.goal_synthesis.primary_goal === 'ielts' ? 'ielts' : 'general',
      20,
    );

    const rawTopics = Array.from(
      new Set([
        ...params.moduleTopics,
        ...params.retrieval.retrieved.flatMap((r) => r.entry.topics.slice(0, 2)),
        ...params.profile.weak_topics.slice(0, 3),
      ]),
    ).filter(Boolean);
    const topic1Label =
      humanizeTopic(rawTopics[0] ?? cleanModuleTitle) || clampWords(cleanModuleTitle, 5);
    const topic2Label =
      humanizeTopic(rawTopics[1] ?? rawTopics[0] ?? cleanModuleTitle) ||
      `${SKILL_VI[secondarySkill]} ${targetCefr}`;

    const obj1 = clampChars(
      params.moduleObjectives[0] ?? `Vận dụng ${topic1Label} ở mức ${targetCefr}`,
      180,
    );
    const obj2 = clampChars(
      params.moduleObjectives[1] ?? `Nhận diện chi tiết cốt lõi chủ đề ${topic2Label}`,
      180,
    );
    const leadAsset = params.retrieval.retrieved[0];
    const leadAssetTitle = leadAsset ? compactContentTitle(leadAsset.entry.title) : null;

    const fallbackQuestions: Stage5Question[] = [
      {
        id: 'q1',
        skill: primarySkill === 'speaking' || primarySkill === 'writing' ? 'reading' : primarySkill,
        question_kind: 'mcq',
        prompt: leadAssetTitle
          ? clampChars(
              `Dựa theo học liệu "${leadAssetTitle}" (${targetCefr}), lựa chọn nào thể hiện chính xác nhất mục tiêu "${obj1}"?`,
              720,
            )
          : clampChars(
              `Trong bối cảnh "${topic1Label}" (${targetCefr}), phương án nào đáp ứng đúng trọng tâm "${obj1}"?`,
              720,
            ),
        options: [
          `Chỉ nêu nhận xét chung mà bỏ qua ngữ cảnh ${topic1Label}.`,
          `Trình bày đúng cấu trúc trọng tâm gắn với ${topic1Label} ở chuẩn ${targetCefr}.`,
          `Dùng câu rời rạc không liên kết với mục tiêu buổi học.`,
        ],
        correct_option_index: 1,
        rubric_criteria: clampChars(
          `Chọn đúng phương án áp dụng chuẩn kiến thức ${topic1Label} ở bậc ${targetCefr}.`,
          360,
        ),
        cefr_level: targetCefr,
        points: 30,
        target_topic: clampChars(topic1Label, 140),
      },
      {
        id: 'q2',
        skill:
          secondarySkill === 'speaking' || secondarySkill === 'writing'
            ? 'listening'
            : secondarySkill,
        question_kind: 'mcq',
        prompt: clampChars(
          `Khi xử lý tình huống "${topic2Label}" (${targetCefr}), cách kiểm tra thông tin nào bám sát mục tiêu "${obj2}"?`,
          720,
        ),
        options: [
          `Xác nhận rõ ý chính, mốc thời gian và hành động cụ thể cho ${topic2Label}.`,
          `Bỏ qua điều kiện phụ và chỉ ghi lại một từ khóa duy nhất.`,
          `Chuyển sang chủ đề khác trước khi chốt thông tin chính.`,
        ],
        correct_option_index: 0,
        rubric_criteria: clampChars(
          `Nhận diện chính xác quy trình xử lý thông tin cốt lõi cho ${topic2Label}.`,
          360,
        ),
        cefr_level: targetCefr,
        points: 30,
        target_topic: clampChars(topic2Label, 140),
      },
      {
        id: 'q3',
        skill: productiveSkill,
        question_kind: productiveSkill === 'speaking' ? 'speaking_prompt' : 'short_answer',
        prompt: clampChars(
          productiveSkill === 'speaking'
            ? `Trình bày trong 60 giây về chủ đề "${topic1Label}" (${targetCefr}) thể hiện rõ: bối cảnh, điểm cốt lõi và hành động tiếp theo.${params.teacherGuidance?.trim() ? ` Lưu ý GV: ${clampWords(params.teacherGuidance.trim(), 14)}.` : ''}`
            : `Viết đoạn ngắn 4–5 câu về chủ đề "${topic1Label}" (${targetCefr}) đáp ứng mục tiêu "${obj1}".${params.teacherGuidance?.trim() ? ` Lưu ý GV: ${clampWords(params.teacherGuidance.trim(), 14)}.` : ''}`,
          720,
        ),
        rubric_criteria: clampChars(
          `Đạt đủ ý trọng tâm "${topic1Label}", diễn đạt mạch lạc, đúng ngữ pháp và từ vựng bậc ${targetCefr}.`,
          360,
        ),
        cefr_level: targetCefr,
        points: 40,
        target_topic: clampChars(cleanModuleTitle, 140),
      },
    ];

    const fallbackTitle = clampChars(
      `Đánh giá cuối Chặng ${params.moduleIndex} · ${clampWords(cleanModuleTitle, 6)} (${targetCefr})`,
      180,
    );
    const fallbackContent: Stage5ModuleEvalContent = {
      summary: clampChars(
        `Đánh giá cuối Chặng ${params.moduleIndex} (${targetCefr}): kiểm tra ${focusSkills
          .slice(0, 3)
          .map((s) => SKILL_VI[s])
          .join(', ')} qua chủ đề ${topic1Label}.`,
        195,
      ),
      target_cefr: targetCefr,
      focus_skills: focusSkills,
      pass_threshold: 65,
      estimated_minutes: 25,
      questions: fallbackQuestions,
    };

    const retrievedValidationItems = params.retrieval.retrieved.map((r) => ({
      id: r.entry.id,
      title: r.entry.title,
      license: r.entry.license,
      review_status: r.entry.review_status,
      cefr_level: r.entry.cefr_level,
      source_metadata: r.entry.source_metadata,
    }));

    const computeProvenance = (usedAiLive: boolean): PcePackageProvenance => {
      if (params.retrieval.retrieved.length > 0) return 'hybrid';
      return usedAiLive ? 'ai_only' : 'deterministic_fallback';
    };

    const runValidation = (title: string, content: Stage5ModuleEvalContent) =>
      validatePceOutput({
        stage: 'stage_5_module_eval',
        package_type: 'assessment',
        title,
        target_cefr: content.target_cefr,
        difficulty_envelope: params.envelope,
        stage5_content: content,
        retrieved_items: retrievedValidationItems,
        rubric,
      });

    const fallbackValidation = runValidation(fallbackTitle, fallbackContent);

    if (params.allowLiveAi === false || !(await this.isLiveTextEnabled()) || !this.providers) {
      return {
        title: fallbackTitle,
        content: fallbackContent,
        rubric,
        provenance: computeProvenance(false),
        validationReport: fallbackValidation,
      };
    }

    try {
      const result = await this.providers.generateStructuredJson({
        modelTier: 'deep',
        maxTokens: PCE_AI_MAX_TOKENS,
        system: [
          'Bạn là FluentDuo PCE Post-Module Evaluation Generator (Stage 5). Trả về DUY NHẤT JSON hợp lệ theo đúng khóa: {"title","content":{"summary","target_cefr","focus_skills","pass_threshold","estimated_minutes","questions":[{"id","skill","question_kind","prompt","options","correct_option_index","rubric_criteria","cefr_level","points","target_topic"}]}}.',
          'QUY TẮC NGẮN GỌN & CHÍNH XÁC:',
          '- summary tối đa 200 ký tự, tiếng Việt súc tích.',
          '- Tạo 3-5 câu hỏi gồm ít nhất 2 câu trắc nghiệm (question_kind="mcq", có >=3 options khác nhau và correct_option_index hợp lệ) và 1-2 câu tự luận/nói (short_answer hoặc speaking_prompt).',
          '- Mọi câu hỏi PHẢI bám sát module_objectives, module_topics và retrieved_materials.',
          '- rubric_criteria và target_topic viết bằng tiếng Việt rõ ràng; KHÔNG dùng chữ tiếng Anh như "high"/"moderate"/"light" hay mã snake_case nội bộ trong lời văn hiển thị.',
          '- Giữ target_cefr và mọi question.cefr_level trong allowed_min_cefr..allowed_max_cefr. Không bịa URL hay tài liệu bản quyền.',
        ].join('\n'),
        user: JSON.stringify({
          module_index: params.moduleIndex,
          module_title: cleanModuleTitle,
          module_objectives: params.moduleObjectives.slice(0, 6),
          module_topics: params.moduleTopics.slice(0, 6),
          focus_skills: focusSkills,
          teacher_guidance: params.teacherGuidance ?? null,
          envelope: {
            target_cefr: params.envelope.target_cefr,
            allowed_min_cefr: params.envelope.allowed_min_cefr,
            allowed_max_cefr: params.envelope.allowed_max_cefr,
          },
          retrieved_materials: params.retrieval.retrieved.map((r) => ({
            title: r.entry.title,
            cefr: r.entry.cefr_level,
            skills: r.entry.skills,
            topics: r.entry.topics.slice(0, 3),
          })),
        }),
        schemaName: 'pce_stage5_module_eval',
        jsonSchema: stage5AiJsonSchema,
        temperature: 0.2,
        maxRetries: 1,
        fixtureOutput: () => ({ title: fallbackTitle, content: fallbackContent }),
        validate: (raw) => {
          const parsed = stage5AiPayloadSchema.safeParse(raw);
          if (!parsed.success) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason:
                parsed.error.issues[0]?.message ?? 'Invalid Stage 5 module evaluation payload',
            };
          }
          return { ok: true, data: parsed.data };
        },
      });

      if (result.provider === 'deterministic_fixture') {
        return {
          title: fallbackTitle,
          content: fallbackContent,
          rubric,
          provenance: computeProvenance(false),
          validationReport: fallbackValidation,
        };
      }

      const liveValidation = runValidation(result.data.title, result.data.content);
      if (!liveValidation.passed) {
        this.logger.warn(
          `Stage 5 AI output failed 4-axis validation (${liveValidation.issues.length} issues); falling back cleanly`,
        );
        return {
          title: fallbackTitle,
          content: fallbackContent,
          rubric,
          provenance: computeProvenance(false),
          validationReport: fallbackValidation,
        };
      }

      return {
        title: clampChars(result.data.title, 200),
        content: result.data.content,
        rubric,
        provenance: computeProvenance(true),
        validationReport: liveValidation,
      };
    } catch (error) {
      this.logger.warn(
        `Stage 5 AI generation unavailable (${error instanceof Error ? error.message : 'error'}); falling back cleanly`,
      );
      return {
        title: fallbackTitle,
        content: fallbackContent,
        rubric,
        provenance: computeProvenance(false),
        validationReport: fallbackValidation,
      };
    }
  }

  async generateStage6CompetencyReport(params: {
    entryProfile: Pick<
      LearnerGapProfile,
      'entry_cefr' | 'target_cefr' | 'skill_scores' | 'weak_topics' | 'goal_synthesis'
    >;
    moduleEvaluations: readonly Stage6ModuleEvalEvidence[];
    latestSkillScores?: Partial<Record<Skill, number | undefined>> | undefined;
    completedModulesCount: number;
    totalLessonsCompleted: number;
    retrieval?: RetrievalBundle | undefined;
    courseTitle?: string | null | undefined;
    teacherGuidance?: string | null | undefined;
    allowLiveAi?: boolean | undefined;
  }): Promise<{
    title: string;
    content: Stage6CompetencyReportContent;
    provenance: PcePackageProvenance;
    validationReport: ContentValidationReport;
  }> {
    const delta = buildStage6CompetencyDelta({
      entryProfile: params.entryProfile,
      moduleEvaluations: params.moduleEvaluations,
      latestSkillScores: params.latestSkillScores,
      completedModulesCount: params.completedModulesCount,
      totalLessonsCompleted: params.totalLessonsCompleted,
    });

    const goalShort =
      GOAL_SHORT_VI[params.entryProfile.goal_synthesis.primary_goal] ?? 'Tiếng Anh 1-1';
    const nextCefr = delta.recommended_next_cefr;
    const focusSkills: Skill[] =
      delta.focus_skills.length > 0 ? delta.focus_skills : ['speaking', 'listening'];

    const nextMilestones: Stage6ContinuationMilestone[] = [];
    const primaryFocus = focusSkills[0] ?? 'speaking';
    const secondaryFocus = focusSkills[1] ?? primaryFocus;
    const focusLabel1 = delta.remaining_focus[0]
      ? clampWords(delta.remaining_focus[0], 6)
      : `Nâng ${SKILL_VI[primaryFocus]} ${nextCefr}`;
    const focusLabel2 = delta.remaining_focus[1]
      ? clampWords(delta.remaining_focus[1], 6)
      : `Thực hành ${SKILL_VI[secondaryFocus]} ${nextCefr}`;

    nextMilestones.push({
      module_index: 1,
      title: clampChars(`${SKILL_VI[primaryFocus]} · ${focusLabel1}`, 140),
      target_cefr: nextCefr,
      focus_skills:
        primaryFocus === secondaryFocus ? [primaryFocus] : [primaryFocus, secondaryFocus],
      estimated_lessons: 4,
    });
    nextMilestones.push({
      module_index: 2,
      title: clampChars(`Ứng dụng ${goalShort} · ${focusLabel2}`, 140),
      target_cefr: nextCefr,
      focus_skills: focusSkills.slice(0, 2),
      estimated_lessons: 4,
    });

    const fallbackTitle = clampChars(
      `Báo cáo năng lực cuối chương trình · ${delta.entry_cefr} → ${delta.exit_cefr}`,
      180,
    );
    const fallbackContent: Stage6CompetencyReportContent = {
      summary: delta.summary_vi,
      entry_cefr: delta.entry_cefr,
      exit_cefr: delta.exit_cefr,
      cefr_gain_steps: delta.cefr_gain_steps,
      entry_skill_scores: delta.entry_skill_scores,
      exit_skill_scores: delta.exit_skill_scores,
      skill_deltas: delta.skill_deltas,
      completed_modules_count: delta.completed_modules_count,
      total_lessons_completed: delta.total_lessons_completed,
      key_achievements: delta.key_achievements,
      remaining_focus: delta.remaining_focus,
      continuation_roadmap: {
        next_target_cefr: nextCefr,
        recommended_weeks: 10,
        recommended_track_title: clampChars(
          `${params.courseTitle?.trim() || goalShort} ${delta.exit_cefr} → ${nextCefr}`,
          140,
        ),
        focus_skills: focusSkills,
        next_milestones: nextMilestones,
      },
    };

    const retrievedValidationItems = (params.retrieval?.retrieved ?? []).map((r) => ({
      id: r.entry.id,
      title: r.entry.title,
      license: r.entry.license,
      review_status: r.entry.review_status,
      cefr_level: r.entry.cefr_level,
      source_metadata: r.entry.source_metadata,
    }));

    const runValidation = (title: string, content: Stage6CompetencyReportContent) =>
      validatePceOutput({
        stage: 'stage_6_final_report',
        package_type: 'competency_report',
        title,
        target_cefr: content.exit_cefr,
        stage6_content: content,
        ...(retrievedValidationItems.length > 0
          ? { retrieved_items: retrievedValidationItems }
          : {}),
      });

    const fallbackValidation = runValidation(fallbackTitle, fallbackContent);

    if (params.allowLiveAi === false || !(await this.isLiveTextEnabled()) || !this.providers) {
      return {
        title: fallbackTitle,
        content: fallbackContent,
        provenance: 'deterministic_fallback',
        validationReport: fallbackValidation,
      };
    }

    try {
      const result = await this.providers.generateStructuredJson({
        modelTier: 'deep',
        maxTokens: PCE_AI_MAX_TOKENS,
        system: [
          'Bạn là FluentDuo PCE Competency Report Synthesizer (Stage 6). Trả về DUY NHẤT JSON tiếng Việt hợp lệ theo đúng khóa: {"title","summary","key_achievements","remaining_focus","recommended_track_title","recommended_weeks","next_milestones":[{"module_index","title","target_cefr","focus_skills","estimated_lessons"}]}.',
          'QUY TẮC SIÊU NGẮN GỌN & CHÍNH XÁC SỐ LIỆU:',
          '- summary tối đa 200 ký tự, phản ánh đúng entry_cefr -> exit_cefr và điểm tăng thực tế.',
          '- key_achievements 1-4 gạch đầu dòng súc tích; remaining_focus 0-3 mục ngắn.',
          '- next_milestones 1-3 chặng tiếp nối có target_cefr không vượt quá recommended_next_cefr (+1 bậc từ exit_cefr).',
          '- KHÔNG dùng chữ tiếng Anh như "high"/"moderate"/"light" hay mã snake_case nội bộ. Không bịa URL hay số liệu ngoài dữ liệu đầu vào.',
        ].join('\n'),
        user: JSON.stringify({
          course_title: params.courseTitle ?? goalShort,
          teacher_guidance: params.teacherGuidance ?? null,
          entry_cefr: delta.entry_cefr,
          exit_cefr: delta.exit_cefr,
          cefr_gain_steps: delta.cefr_gain_steps,
          skill_deltas: delta.skill_deltas,
          completed_modules_count: delta.completed_modules_count,
          total_lessons_completed: delta.total_lessons_completed,
          key_achievements_seed: delta.key_achievements,
          remaining_focus_seed: delta.remaining_focus,
          recommended_next_cefr: nextCefr,
          focus_skills: focusSkills,
        }),
        schemaName: 'pce_stage6_competency_report',
        jsonSchema: stage6AiJsonSchema,
        temperature: 0.2,
        maxRetries: 1,
        fixtureOutput: () => ({
          title: fallbackTitle,
          summary: fallbackContent.summary,
          key_achievements: fallbackContent.key_achievements,
          remaining_focus: fallbackContent.remaining_focus,
          recommended_track_title: fallbackContent.continuation_roadmap.recommended_track_title,
          recommended_weeks: fallbackContent.continuation_roadmap.recommended_weeks,
          next_milestones: fallbackContent.continuation_roadmap.next_milestones,
        }),
        validate: (raw) => {
          const parsed = stage6AiNarrativeSchema.safeParse(raw);
          if (!parsed.success) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason: parsed.error.issues[0]?.message ?? 'Invalid Stage 6 narrative payload',
            };
          }
          return { ok: true, data: parsed.data };
        },
      });

      if (result.provider === 'deterministic_fixture') {
        return {
          title: fallbackTitle,
          content: fallbackContent,
          provenance: 'deterministic_fallback',
          validationReport: fallbackValidation,
        };
      }

      // Strictly preserve computed numeric/CEFR metrics while adopting polished Vietnamese copy
      const liveContent: Stage6CompetencyReportContent = {
        summary: clampChars(result.data.summary, 200),
        entry_cefr: delta.entry_cefr,
        exit_cefr: delta.exit_cefr,
        cefr_gain_steps: delta.cefr_gain_steps,
        entry_skill_scores: delta.entry_skill_scores,
        exit_skill_scores: delta.exit_skill_scores,
        skill_deltas: delta.skill_deltas,
        completed_modules_count: delta.completed_modules_count,
        total_lessons_completed: delta.total_lessons_completed,
        key_achievements: result.data.key_achievements.slice(0, 4),
        remaining_focus: result.data.remaining_focus.slice(0, 3),
        continuation_roadmap: {
          next_target_cefr: nextCefr,
          recommended_weeks: result.data.recommended_weeks,
          recommended_track_title: clampChars(result.data.recommended_track_title, 160),
          focus_skills: focusSkills,
          next_milestones: result.data.next_milestones.map((ms, idx) => ({
            ...ms,
            module_index: idx + 1,
            title: stripLeadingModulePrefix(ms.title),
            target_cefr:
              CEFR_BAND_RANK[ms.target_cefr] >= CEFR_BAND_RANK[delta.exit_cefr] &&
              CEFR_BAND_RANK[ms.target_cefr] <= CEFR_BAND_RANK[nextCefr]
                ? ms.target_cefr
                : nextCefr,
          })),
        },
      };

      const liveTitle = clampChars(result.data.title, 200);
      const liveValidation = runValidation(liveTitle, liveContent);
      if (!liveValidation.passed) {
        this.logger.warn(
          `Stage 6 AI output failed 4-axis validation (${liveValidation.issues.length} issues); falling back cleanly`,
        );
        return {
          title: fallbackTitle,
          content: fallbackContent,
          provenance: 'deterministic_fallback',
          validationReport: fallbackValidation,
        };
      }

      return {
        title: liveTitle,
        content: liveContent,
        provenance: retrievedValidationItems.length > 0 ? 'hybrid' : 'ai_only',
        validationReport: liveValidation,
      };
    } catch (error) {
      this.logger.warn(
        `Stage 6 AI generation unavailable (${error instanceof Error ? error.message : 'error'}); using deterministic competency delta`,
      );
      return {
        title: fallbackTitle,
        content: fallbackContent,
        provenance: 'deterministic_fallback',
        validationReport: fallbackValidation,
      };
    }
  }
}
