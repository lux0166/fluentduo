import type { Output, Plan, StudentProfile } from './api';
import type { Assessment } from './assessment-data';
import { daysUntilTarget, findSpotlightItemId } from './learner-roadmap-utils';
import {
  CEFR_TARGET_SCORE,
  extractFrameworkProfile,
  extractFrameworkRoadmap,
  extractOutlineGapScore,
  formatPceSkill,
  resolveEstimatedSkills,
  sanitizePceDisplayText,
  stripModulePrefix,
  studentFrameworkStatusLabel,
  type PceCefrBand,
  type PceModuleView,
  type PceRoadmapMilestone,
  type PceRoadmapModuleOutline,
  type PceRoadmapResponse,
} from './pce/pce-data';
import {
  computeAssessmentOverallSummaryClient,
  DEFAULT_NUMERIC_SCALE_RUBRIC,
  formatScoreWithUnit,
  mapGeneralScoreToCefrClient,
  mapIeltsBandToCefrClient,
  resolveRubricMetadata,
  type RubricMetadata,
} from './rubric-catalog';
import { isCalendarDate, stageDate, type StageReport } from './stage-data';

type StudySummary = Output<'/api/v1/ai-practice/study-summary'>;
type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;

export type RoadmapSkillKey = 'listening' | 'reading' | 'writing' | 'speaking';

export interface RoadmapSkillCell {
  skill: RoadmapSkillKey;
  label: string;
  scoreLabel: string;
  cefrLabel: string | null;
  measured: boolean;
  helperText: string;
}

export interface RoadmapScoreboardModel {
  title: string;
  currentLabel: string;
  targetLabel: string;
  statusBadge: { label: string; tone: 'success' | 'info' | 'warning' | 'secondary' } | null;
  totalWeeks: number | null;
  currentWeek: number | null;
  remainingDays: number | null;
  weeklySessions: number | null;
  skills: readonly RoadmapSkillCell[];
}

export interface RoadmapStageStep {
  id: string;
  index: number;
  title: string;
  kind: 'lesson' | 'topic' | 'objective';
  status: 'completed' | 'next' | 'upcoming';
  skill: RoadmapSkillKey | null;
  skillLabel: string | null;
}

export interface RoadmapStageCard {
  index: number;
  id: string;
  title: string;
  targetCefr: string | null;
  lessonsCount: number | null;
  weekRangeLabel: string | null;
  state: 'completed' | 'current' | 'upcoming';
  statusLabel: string;
  currentPercent: number | null;
  targetPercent: number | null;
  skillsLabel: string | null;
  outcomeLabel: string | null;
  focusSkills: readonly { key: RoadmapSkillKey | null; label: string }[];
  primarySkill: RoadmapSkillKey | null;
  steps: readonly RoadmapStageStep[];
  objectives: readonly string[];
  isPreviewOnly: boolean;
}

export interface RoadmapStageProgressModel {
  stages: readonly RoadmapStageCard[];
  activeStageIndex: number;
  completedCount: number;
  totalCount: number;
  currentWeek: number | null;
  totalWeeks: number | null;
}

export interface WeeklyRhythmDay {
  key: string;
  label: string;
  active: boolean;
  isToday: boolean;
}

export interface WeeklyRhythmModel {
  streakDays: number;
  longestStreakDays: number;
  activeDaysCount: number;
  goalDays: number;
  paceStatus: 'completed' | 'on_track' | 'behind';
  paceLabel: string;
  days: readonly WeeklyRhythmDay[];
}

export interface ImprovementAreaItem {
  id: string;
  skill: RoadmapSkillKey | null;
  skillLabel: string;
  label: string;
  severity: 'high' | 'medium' | 'low';
  practiceHref: string;
}

export interface BuildRoadmapScoreboardInput {
  roadmap?: PceRoadmapResponse | null | undefined;
  latestAssessment?: Assessment | null | undefined;
  rubric?: RubricMetadata | null | undefined;
  studentProfile?:
    | Pick<
        StudentProfile,
        'target_description' | 'cefr_target' | 'target_deadline' | 'weekly_study_goal_days'
      >
    | null
    | undefined;
  plan?: Plan | null | undefined;
  stageReport?: StageReport | null | undefined;
  studySummary?: Pick<StudySummary, 'as_of_date' | 'roadmap'> | null | undefined;
  hasEnrollment?: boolean | undefined;
  asOfDate?: string | null | undefined;
}

export interface BuildRoadmapStagesInput {
  roadmap?: PceRoadmapResponse | null | undefined;
  plan?: Plan | null | undefined;
  stageReport?: StageReport | null | undefined;
  studySummary?: Pick<StudySummary, 'roadmap'> | null | undefined;
  latestAssessment?: Assessment | null | undefined;
  rubric?: RubricMetadata | null | undefined;
}

export interface BuildImprovementAreasInput {
  enrollmentId?: string | null | undefined;
  roadmap?: PceRoadmapResponse | null | undefined;
  weakestSkills?: RecommendationsResponse['weakest_skills'] | null | undefined;
  maxItems?: number | undefined;
}

const ROADMAP_SKILL_ORDER: readonly RoadmapSkillKey[] = [
  'listening',
  'reading',
  'writing',
  'speaking',
];

const ROADMAP_SKILL_LABELS: Readonly<Record<RoadmapSkillKey, string>> = {
  listening: 'Nghe',
  reading: 'Đọc',
  writing: 'Viết',
  speaking: 'Nói',
};

const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

const SEVERITY_ORDER: Readonly<Record<ImprovementAreaItem['severity'], number>> = {
  high: 0,
  medium: 1,
  low: 2,
};

const WEAK_TOPIC_LABELS_VI: Readonly<
  Record<string, { label: string; skill: RoadmapSkillKey | null }>
> = {
  listening_photo_description: { label: 'Nghe mô tả tranh', skill: 'listening' },
  listening_question_response: { label: 'Nghe hỏi – đáp', skill: 'listening' },
  listening_short_conversations: { label: 'Nghe hội thoại ngắn', skill: 'listening' },
  listening_short_talks: { label: 'Nghe bài nói ngắn', skill: 'listening' },
  listening_gist_comprehension: { label: 'Nghe nắm ý chính', skill: 'listening' },
  listening_key_details: { label: 'Nghe bắt chi tiết', skill: 'listening' },
  listening_natural_speed: { label: 'Nghe tốc độ tự nhiên', skill: 'listening' },
  reading_grammar_collocations: { label: 'Ngữ pháp & từ loại', skill: 'reading' },
  reading_text_cohesion: { label: 'Liên kết đoạn văn', skill: 'reading' },
  reading_single_comprehension: { label: 'Đọc hiểu văn bản đơn', skill: 'reading' },
  reading_comprehension_cross_doc: { label: 'Đọc hiểu văn bản đơn & kép', skill: 'reading' },
  cefr_a1_a2_foundation: { label: 'Nền tảng từ vựng A1–A2', skill: 'reading' },
  speaking_task_response: { label: 'Trả lời nói đúng trọng tâm', skill: 'speaking' },
  speaking_idea_organization: { label: 'Bố cục ý khi nói', skill: 'speaking' },
  speaking_pronunciation_clarity: { label: 'Phát âm & ngắt cụm', skill: 'speaking' },
  speaking_fluency_confidence: { label: 'Phản xạ nói tự tin', skill: 'speaking' },
  lexical_retrieval_speaking: { label: 'Từ vựng phản xạ nói', skill: 'speaking' },
  discourse_organization: { label: 'Sắp xếp bố cục đoạn văn', skill: 'writing' },
  work_interview: { label: 'Phỏng vấn công việc', skill: 'speaking' },
  work_meeting: { label: 'Họp nhóm công sở', skill: 'speaking' },
  work_presentation: { label: 'Thuyết trình báo cáo', skill: 'speaking' },
  work_email: { label: 'Viết email công việc', skill: 'writing' },
  work_customer: { label: 'Trao đổi khách hàng', skill: 'speaking' },
  communication_introduction: { label: 'Làm quen giao tiếp', skill: 'speaking' },
  communication_small_talk: { label: 'Trò chuyện ngắn', skill: 'speaking' },
  study_classroom: { label: 'Hỏi đáp trên lớp', skill: 'speaking' },
  study_materials: { label: 'Đọc tài liệu học thuật', skill: 'reading' },
  ielts_speaking: { label: 'IELTS Nói', skill: 'speaking' },
  ielts_listening: { label: 'IELTS Nghe', skill: 'listening' },
  ielts_reading: { label: 'IELTS Đọc', skill: 'reading' },
  ielts_writing: { label: 'IELTS Viết', skill: 'writing' },
  travel_directions: { label: 'Hỏi đường du lịch', skill: 'speaking' },
  travel_check_in: { label: 'Nhận phòng & lễ tân', skill: 'speaking' },
};

function asRoadmapSkill(raw: string | null | undefined): RoadmapSkillKey | null {
  const key = raw?.trim().toLowerCase();
  if (key === 'listening' || key === 'reading' || key === 'writing' || key === 'speaking') {
    return key;
  }
  return null;
}

function normalizeCompareKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function humanizeWeakTopic(
  rawTopic: string,
): { label: string; skill: RoadmapSkillKey | null } | null {
  const trimmed = rawTopic.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const known = WEAK_TOPIC_LABELS_VI[lower];
  if (known) return known;

  if (/^[a-z0-9_]+$/i.test(trimmed)) {
    const tokens = lower
      .replace(/_(calibration|remediation|module_\d+)$/i, '')
      .split('_')
      .filter(Boolean);
    const detectedSkill =
      tokens.map((tok) => asRoadmapSkill(tok)).find((sk): sk is RoadmapSkillKey => sk !== null) ??
      null;
    if (detectedSkill) {
      return {
        label: `Củng cố kỹ năng ${ROADMAP_SKILL_LABELS[detectedSkill]}`,
        skill: detectedSkill,
      };
    }
    return null;
  }

  const sanitized = sanitizeRoadmapCopy(trimmed);
  return sanitized ? { label: sanitized, skill: null } : null;
}

function buildPracticeHref(
  enrollmentId: string | null | undefined,
  skill: RoadmapSkillKey | null,
): string {
  const params = new URLSearchParams();
  if (enrollmentId?.trim()) {
    params.set('ho-so', enrollmentId.trim());
  }
  if (skill) {
    params.set('ky-nang', skill);
  }
  const query = params.toString();
  return query ? `/student/tu-luyen?${query}` : '/student/tu-luyen';
}

function formatWeekRangeLabel(startWeek: number, endWeek: number): string {
  return startWeek === endWeek ? `Tuần ${startWeek}` : `Tuần ${startWeek}–${endWeek}`;
}

function distributeWeeks(totalWeeks: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(totalWeeks / count);
  const remainder = totalWeeks % count;
  return Array.from({ length: count }, (_, idx) => Math.max(1, base + (idx < remainder ? 1 : 0)));
}

function resolveAssessmentRubric(
  assessment: Assessment | null | undefined,
  explicitRubric: RubricMetadata | null | undefined,
): RubricMetadata {
  if (explicitRubric) return explicitRubric;
  if (assessment?.rubric) return assessment.rubric;
  if (assessment?.rubric_version) {
    return resolveRubricMetadata(assessment.rubric_version, undefined, assessment.rubric);
  }
  return DEFAULT_NUMERIC_SCALE_RUBRIC;
}

function deriveCefrFromScore(score: number, rubric: RubricMetadata): string | null {
  if (!Number.isFinite(score)) return null;
  if (rubric.program === 'ielts_academic' || rubric.unit_label === 'band') {
    return mapIeltsBandToCefrClient(score);
  }
  const span = rubric.scale_max - rubric.scale_min;
  const pct = span > 0 ? ((score - rubric.scale_min) / span) * 100 : score;
  return mapGeneralScoreToCefrClient(Math.max(0, Math.min(100, pct)));
}

function extractPlanDeadline(plan: Plan | null | undefined): string | null {
  if (!plan?.items?.length) return null;
  let latest: string | null = null;
  for (const item of plan.items) {
    if (item.target_date && isCalendarDate(item.target_date)) {
      if (!latest || item.target_date > latest) {
        latest = item.target_date;
      }
    }
  }
  return latest;
}

function extractPlanTargetLabel(
  plan: Plan | null | undefined,
  rubric: RubricMetadata,
): string | null {
  if (!plan?.items?.length) return null;
  const numericTargets = plan.items
    .map((item) => item.target_score)
    .filter(
      (score): score is number =>
        typeof score === 'number' &&
        Number.isFinite(score) &&
        score >= rubric.scale_min &&
        score <= rubric.scale_max,
    );
  if (numericTargets.length === 0) return null;
  const maxTarget = Math.max(...numericTargets);
  return formatScoreWithUnit(maxTarget, rubric);
}

export function sanitizeRoadmapCopy(
  raw: string | null | undefined,
  contextTexts?: readonly (string | null | undefined)[],
): string {
  if (!raw) return '';
  return sanitizePceDisplayText(raw, contextTexts);
}

export function buildRoadmapStages(input: BuildRoadmapStagesInput): RoadmapStageProgressModel {
  const framework = input.roadmap?.framework ?? null;
  const pceRoadmap = extractFrameworkRoadmap(framework);
  const pceProfile = extractFrameworkProfile(framework);
  const pceModules = input.roadmap?.modules ?? [];
  const pceOutlines = pceRoadmap?.module_outlines ?? [];
  const pceMilestones = pceRoadmap?.milestones ?? [];

  if (framework && (pceModules.length > 0 || pceOutlines.length > 0 || pceMilestones.length > 0)) {
    const moduleByIndex = new Map<number, PceModuleView>();
    for (const mod of pceModules) {
      if (!moduleByIndex.has(mod.module_index)) {
        moduleByIndex.set(mod.module_index, mod);
      }
    }
    const outlineByIndex = new Map<number, PceRoadmapModuleOutline>(
      pceOutlines.map((outline) => [outline.module_index, outline]),
    );
    const milestoneByIndex = new Map<number, PceRoadmapMilestone>(
      pceMilestones.map((milestone) => [milestone.module_index, milestone]),
    );

    const indices = Array.from(
      new Set([...moduleByIndex.keys(), ...outlineByIndex.keys(), ...milestoneByIndex.keys()]),
    ).sort((a, b) => a - b);

    const explicitTotalWeeks =
      typeof pceRoadmap?.total_weeks === 'number' &&
      Number.isFinite(pceRoadmap.total_weeks) &&
      pceRoadmap.total_weeks > 0
        ? Math.round(pceRoadmap.total_weeks)
        : null;

    const rawMilestoneWeeks = indices.map((idx) => {
      const weeks = milestoneByIndex.get(idx)?.estimated_weeks;
      return typeof weeks === 'number' && Number.isFinite(weeks) && weeks > 0
        ? Math.round(weeks)
        : null;
    });
    const hasAllMilestoneWeeks = rawMilestoneWeeks.every((w) => w !== null);
    const sumMilestoneWeeks = rawMilestoneWeeks.reduce<number>((sum, w) => sum + (w ?? 0), 0);

    let perStageWeeks: Array<number | null>;
    let totalWeeks: number | null;
    if (hasAllMilestoneWeeks && sumMilestoneWeeks > 0) {
      perStageWeeks = rawMilestoneWeeks;
      totalWeeks = explicitTotalWeeks ?? sumMilestoneWeeks;
    } else if (explicitTotalWeeks !== null && indices.length > 0) {
      perStageWeeks = distributeWeeks(explicitTotalWeeks, indices.length);
      totalWeeks = explicitTotalWeeks;
    } else {
      perStageWeeks = indices.map(() => null);
      totalWeeks = null;
    }

    const completedFlags = indices.map((idx) => moduleByIndex.get(idx)?.status === 'completed');

    let activeStageIndex = indices.findIndex((idx, pos) => {
      if (completedFlags[pos]) return false;
      const status = moduleByIndex.get(idx)?.status;
      return status === 'approved';
    });
    if (activeStageIndex === -1) {
      activeStageIndex = completedFlags.findIndex((done) => !done);
    }

    let weekCursor = 1;
    let activeStartWeek: number | null = null;
    const stages: RoadmapStageCard[] = indices.map((moduleIndex, pos) => {
      const mod = moduleByIndex.get(moduleIndex);
      const outline = outlineByIndex.get(moduleIndex);
      const milestone = milestoneByIndex.get(moduleIndex);
      const contexts = [
        ...(mod?.learning_objectives ?? []),
        ...(outline?.learning_objectives ?? []),
        milestone?.key_outcome,
        ...(mod?.topics ?? []),
        ...(outline?.topics ?? []),
      ];

      const rawTitle = mod?.title ?? outline?.title ?? milestone?.title ?? `Chặng ${moduleIndex}`;
      const title = stripModulePrefix(rawTitle, contexts);
      const targetCefr: PceCefrBand | null =
        mod?.target_cefr ?? outline?.target_cefr ?? milestone?.target_cefr ?? null;
      const lessonsCount =
        mod && mod.lessons.length > 0
          ? mod.lessons.length
          : typeof outline?.estimated_lessons === 'number' && outline.estimated_lessons > 0
            ? Math.round(outline.estimated_lessons)
            : null;

      const stageWeeks = perStageWeeks[pos] ?? null;
      let weekRangeLabel: string | null = null;
      if (stageWeeks !== null) {
        const startWeek = weekCursor;
        const endWeek =
          totalWeeks !== null
            ? Math.min(totalWeeks, startWeek + stageWeeks - 1)
            : startWeek + stageWeeks - 1;
        weekRangeLabel = formatWeekRangeLabel(startWeek, Math.max(startWeek, endWeek));
        if (pos === activeStageIndex) {
          activeStartWeek = startWeek;
        }
        weekCursor = endWeek + 1;
      }

      const state: RoadmapStageCard['state'] = completedFlags[pos]
        ? 'completed'
        : pos === activeStageIndex
          ? 'current'
          : 'upcoming';
      const statusLabel =
        state === 'completed' ? 'Hoàn thành' : state === 'current' ? 'Đang học' : 'Sắp tới';

      const targetPercent = targetCefr ? (CEFR_TARGET_SCORE[targetCefr] ?? null) : null;
      const effectiveOutline: PceRoadmapModuleOutline | null = outline
        ? { ...outline, title }
        : mod
          ? {
              module_index: moduleIndex,
              title,
              target_cefr: mod.target_cefr,
              learning_objectives: mod.learning_objectives,
              topics: mod.topics,
              ...(milestone?.focus_skills ? { focus_skills: milestone.focus_skills } : {}),
            }
          : null;
      const currentPercent = effectiveOutline
        ? extractOutlineGapScore(effectiveOutline, pceProfile)
        : null;

      const focusSkillsRaw = outline?.focus_skills ?? milestone?.focus_skills ?? [];
      const focusSkills = focusSkillsRaw.map((raw) => {
        const key = asRoadmapSkill(raw);
        return { key, label: formatPceSkill(raw) };
      });
      const skillsLabel =
        focusSkills.length > 0
          ? focusSkills
              .slice(0, 2)
              .map((s) => s.label)
              .join(', ')
          : null;

      const rawObjectives =
        mod && mod.learning_objectives.length > 0
          ? mod.learning_objectives
          : (outline?.learning_objectives ?? []);
      const objectives: string[] = [];
      const seenObjectives = new Set<string>();
      for (const rawObj of rawObjectives) {
        const clean = sanitizeRoadmapCopy(rawObj, contexts);
        if (!clean) continue;
        const key = normalizeCompareKey(clean);
        if (!key || seenObjectives.has(key)) continue;
        seenObjectives.add(key);
        objectives.push(clean);
        if (objectives.length >= 3) break;
      }

      const rawOutcome =
        milestone?.key_outcome ??
        mod?.learning_objectives[0] ??
        outline?.learning_objectives?.[0] ??
        null;
      const outcomeLabel = rawOutcome ? sanitizeRoadmapCopy(rawOutcome, contexts) || null : null;

      const rawTopics = mod && mod.topics.length > 0 ? mod.topics : (outline?.topics ?? []);
      const humanizedTopics: Array<{ label: string; skill: RoadmapSkillKey | null }> = [];
      const seenTopics = new Set<string>();
      for (const rawTopic of rawTopics) {
        const parsed = humanizeWeakTopic(rawTopic);
        if (!parsed || !parsed.label) continue;
        const key = normalizeCompareKey(parsed.label);
        if (!key || seenTopics.has(key)) continue;
        seenTopics.add(key);
        humanizedTopics.push(parsed);
      }

      const primarySkill: RoadmapSkillKey | null =
        focusSkills.find((s) => s.key !== null)?.key ??
        humanizedTopics.find((t) => t.skill !== null)?.skill ??
        null;

      const steps: RoadmapStageStep[] = [];
      if (mod && mod.lessons.length > 0) {
        const sortedLessons = [...mod.lessons].sort((a, b) => a.lesson_index - b.lesson_index);
        let assignedNext = false;
        sortedLessons.forEach((lesson, lessonPos) => {
          const cleanLessonTitle = sanitizeRoadmapCopy(lesson.title, contexts) || lesson.title;
          const isLessonDone = state === 'completed' || lesson.status === 'delivered';
          let stepStatus: RoadmapStageStep['status'] = 'upcoming';
          if (isLessonDone) {
            stepStatus = 'completed';
          } else if (state === 'current' && !assignedNext) {
            stepStatus = 'next';
            assignedNext = true;
          }
          const matchedSkill =
            focusSkills[lessonPos % Math.max(1, focusSkills.length)]?.key ?? primarySkill;
          steps.push({
            id: lesson.id,
            index: lesson.lesson_index || lessonPos + 1,
            title: cleanLessonTitle,
            kind: 'lesson',
            status: stepStatus,
            skill: matchedSkill,
            skillLabel: matchedSkill ? ROADMAP_SKILL_LABELS[matchedSkill] : null,
          });
        });
      } else {
        const stepCandidates: Array<{
          title: string;
          kind: 'topic' | 'objective';
          skill: RoadmapSkillKey | null;
        }> = [];
        const seenStepKeys = new Set<string>();
        for (const topic of humanizedTopics) {
          const key = normalizeCompareKey(topic.label);
          if (!key || seenStepKeys.has(key)) continue;
          seenStepKeys.add(key);
          stepCandidates.push({
            title: topic.label,
            kind: 'topic',
            skill: topic.skill ?? primarySkill,
          });
        }
        if (stepCandidates.length < 2) {
          for (const obj of objectives) {
            const key = normalizeCompareKey(obj);
            if (!key || seenStepKeys.has(key)) continue;
            seenStepKeys.add(key);
            stepCandidates.push({
              title: obj,
              kind: 'objective',
              skill: primarySkill,
            });
            if (stepCandidates.length >= 4) break;
          }
        }
        stepCandidates.slice(0, 5).forEach((candidate, idx) => {
          const stepSkill =
            candidate.skill ??
            focusSkills[idx % Math.max(1, focusSkills.length)]?.key ??
            primarySkill;
          const stepStatus: RoadmapStageStep['status'] =
            state === 'completed'
              ? 'completed'
              : state === 'current' && idx === 0
                ? 'next'
                : 'upcoming';
          steps.push({
            id: `stage-${moduleIndex}-step-${idx + 1}`,
            index: idx + 1,
            title: candidate.title,
            kind: candidate.kind,
            status: stepStatus,
            skill: stepSkill,
            skillLabel: stepSkill ? ROADMAP_SKILL_LABELS[stepSkill] : null,
          });
        });
      }

      return {
        index: moduleIndex,
        id: mod?.id ?? `pce-stage-${moduleIndex}`,
        title,
        targetCefr,
        lessonsCount,
        weekRangeLabel,
        state,
        statusLabel,
        currentPercent,
        targetPercent,
        skillsLabel,
        outcomeLabel,
        focusSkills,
        primarySkill,
        steps,
        objectives,
        isPreviewOnly: !mod,
      };
    });

    const completedCount = stages.filter((stage) => stage.state === 'completed').length;
    const currentWeek =
      totalWeeks === null
        ? null
        : activeStartWeek !== null
          ? Math.max(1, Math.min(totalWeeks, activeStartWeek))
          : completedCount === stages.length && stages.length > 0
            ? totalWeeks
            : 1;

    return {
      stages,
      activeStageIndex,
      completedCount,
      totalCount: stages.length,
      currentWeek,
      totalWeeks,
    };
  }

  // Fallback mode: Teacher-published Plan.items (or StudySummary roadmap goals)
  const planItems = input.plan?.items
    ? [...input.plan.items].sort((a, b) => (a.sequence_no ?? 0) - (b.sequence_no ?? 0))
    : [];

  if (planItems.length > 0) {
    const stageByItemId = new Map(
      (input.stageReport?.items ?? []).map((row) => [row.item_id, row]),
    );
    const goalByItemId = new Map(
      (input.studySummary?.roadmap?.goals ?? []).map((row) => [row.id, row]),
    );
    const rubric = resolveAssessmentRubric(input.latestAssessment, input.rubric);
    const scoreBySkill = new Map<RoadmapSkillKey, number>();
    if (input.latestAssessment) {
      for (const row of input.latestAssessment.scores) {
        const sk = asRoadmapSkill(row.skill);
        if (sk && Number.isFinite(row.score)) {
          scoreBySkill.set(sk, row.score);
        }
      }
    }

    const completedFlags = planItems.map(
      (item) =>
        stageByItemId.get(item.id)?.status === 'completed' ||
        goalByItemId.get(item.id)?.status === 'completed',
    );

    const spotlightId =
      input.studySummary?.roadmap?.focus_goal?.id ??
      findSpotlightItemId(planItems, input.stageReport ?? undefined);

    let activeStageIndex = planItems.findIndex(
      (item, pos) => !completedFlags[pos] && spotlightId === item.id,
    );
    if (activeStageIndex === -1) {
      activeStageIndex = planItems.findIndex(
        (item, pos) =>
          !completedFlags[pos] &&
          (stageByItemId.get(item.id)?.status === 'in_progress' ||
            goalByItemId.get(item.id)?.status === 'in_progress'),
      );
    }
    if (activeStageIndex === -1) {
      activeStageIndex = completedFlags.findIndex((done) => !done);
    }

    const span = rubric.scale_max - rubric.scale_min;
    const stages: RoadmapStageCard[] = planItems.map((item, pos) => {
      const state: RoadmapStageCard['state'] = completedFlags[pos]
        ? 'completed'
        : pos === activeStageIndex
          ? 'current'
          : 'upcoming';
      const statusLabel =
        state === 'completed' ? 'Hoàn thành' : state === 'current' ? 'Đang học' : 'Sắp tới';
      const title = stripModulePrefix(item.objective);
      const sk = asRoadmapSkill(item.skill);
      const measuredScore = sk ? (scoreBySkill.get(sk) ?? null) : null;
      const currentPercent =
        measuredScore !== null && span > 0
          ? Math.max(
              0,
              Math.min(100, Math.round(((measuredScore - rubric.scale_min) / span) * 100)),
            )
          : null;
      const targetPercent =
        item.target_score !== null && Number.isFinite(item.target_score) && span > 0
          ? Math.max(
              0,
              Math.min(100, Math.round(((item.target_score - rubric.scale_min) / span) * 100)),
            )
          : null;

      const dateLabel =
        item.target_date && isCalendarDate(item.target_date) ? stageDate(item.target_date) : null;
      const outcomeLabel =
        item.target_score !== null && Number.isFinite(item.target_score)
          ? `Đích ${formatScoreWithUnit(item.target_score, rubric)}`
          : dateLabel
            ? `Hạn ${dateLabel}`
            : null;

      return {
        index: item.sequence_no ?? pos + 1,
        id: item.id,
        title,
        targetCefr: null,
        lessonsCount: null,
        weekRangeLabel: dateLabel,
        state,
        statusLabel,
        currentPercent,
        targetPercent,
        skillsLabel: formatPceSkill(item.skill),
        outcomeLabel,
        focusSkills: [{ key: sk, label: formatPceSkill(item.skill) }],
        primarySkill: sk,
        steps: [
          {
            id: `${item.id}-step-1`,
            index: 1,
            title,
            kind: 'objective',
            status: state === 'completed' ? 'completed' : state === 'current' ? 'next' : 'upcoming',
            skill: sk,
            skillLabel: sk ? ROADMAP_SKILL_LABELS[sk] : null,
          },
        ],
        objectives: [],
        isPreviewOnly: false,
      };
    });

    const completedCount = stages.filter((stage) => stage.state === 'completed').length;
    return {
      stages,
      activeStageIndex,
      completedCount,
      totalCount: stages.length,
      currentWeek: null,
      totalWeeks: null,
    };
  }

  const summaryGoals = input.studySummary?.roadmap?.goals
    ? [...input.studySummary.roadmap.goals].sort((a, b) => a.sequence_no - b.sequence_no)
    : [];
  if (summaryGoals.length > 0) {
    const completedFlags = summaryGoals.map((goal) => goal.status === 'completed');
    const focusId = input.studySummary?.roadmap?.focus_goal?.id;
    let activeStageIndex = summaryGoals.findIndex(
      (goal, pos) => !completedFlags[pos] && goal.id === focusId,
    );
    if (activeStageIndex === -1) {
      activeStageIndex = summaryGoals.findIndex(
        (goal, pos) => !completedFlags[pos] && goal.status === 'in_progress',
      );
    }
    if (activeStageIndex === -1) {
      activeStageIndex = completedFlags.findIndex((done) => !done);
    }

    const stages: RoadmapStageCard[] = summaryGoals.map((goal, pos) => {
      const state: RoadmapStageCard['state'] = completedFlags[pos]
        ? 'completed'
        : pos === activeStageIndex
          ? 'current'
          : 'upcoming';
      const dateLabel =
        goal.target_date && isCalendarDate(goal.target_date) ? stageDate(goal.target_date) : null;
      const goalSkill = asRoadmapSkill(goal.skill);
      const goalTitle = stripModulePrefix(goal.objective);
      return {
        index: goal.sequence_no ?? pos + 1,
        id: goal.id,
        title: goalTitle,
        targetCefr: null,
        lessonsCount: null,
        weekRangeLabel: dateLabel,
        state,
        statusLabel:
          state === 'completed' ? 'Hoàn thành' : state === 'current' ? 'Đang học' : 'Sắp tới',
        currentPercent: null,
        targetPercent: null,
        skillsLabel: formatPceSkill(goal.skill),
        outcomeLabel: dateLabel ? `Hạn ${dateLabel}` : null,
        focusSkills: [{ key: goalSkill, label: formatPceSkill(goal.skill) }],
        primarySkill: goalSkill,
        steps: [
          {
            id: `${goal.id}-step-1`,
            index: 1,
            title: goalTitle,
            kind: 'objective',
            status: state === 'completed' ? 'completed' : state === 'current' ? 'next' : 'upcoming',
            skill: goalSkill,
            skillLabel: goalSkill ? ROADMAP_SKILL_LABELS[goalSkill] : null,
          },
        ],
        objectives: [],
        isPreviewOnly: false,
      };
    });

    const completedCount = stages.filter((stage) => stage.state === 'completed').length;
    return {
      stages,
      activeStageIndex,
      completedCount,
      totalCount: stages.length,
      currentWeek: null,
      totalWeeks: null,
    };
  }

  return {
    stages: [],
    activeStageIndex: -1,
    completedCount: 0,
    totalCount: 0,
    currentWeek: null,
    totalWeeks: null,
  };
}

export function buildRoadmapScoreboard(input: BuildRoadmapScoreboardInput): RoadmapScoreboardModel {
  const framework = input.roadmap?.framework ?? null;
  const pceProfile = extractFrameworkProfile(framework);
  const pceRoadmap = extractFrameworkRoadmap(framework);
  const resolvedRubric = resolveAssessmentRubric(input.latestAssessment, input.rubric);
  const estimatedSkills = resolveEstimatedSkills(pceProfile);

  const stageProgress = buildRoadmapStages({
    roadmap: input.roadmap,
    plan: input.plan,
    stageReport: input.stageReport,
    studySummary: input.studySummary,
    latestAssessment: input.latestAssessment,
    rubric: resolvedRubric,
  });

  const rawProfileTarget = sanitizeRoadmapCopy(input.studentProfile?.target_description);
  const hasMeaningfulProfileTarget =
    rawProfileTarget.length >= 6 ||
    /\s/.test(rawProfileTarget) ||
    /\b(?:A[12]|B[12]|C[12]|IELTS|TOEIC)\b/i.test(rawProfileTarget);
  const title =
    (hasMeaningfulProfileTarget ? rawProfileTarget : '') ||
    sanitizeRoadmapCopy(pceRoadmap?.title) ||
    sanitizeRoadmapCopy(input.plan?.goal) ||
    sanitizeRoadmapCopy(input.studySummary?.roadmap?.plan_goal) ||
    rawProfileTarget ||
    'Lộ trình học cá nhân';

  let currentLabel = 'Chưa đo';
  if (input.latestAssessment?.cefr_level) {
    currentLabel = input.latestAssessment.cefr_level;
  } else if (input.latestAssessment) {
    const summary = computeAssessmentOverallSummaryClient(
      resolvedRubric,
      input.latestAssessment.scores,
    );
    if (summary?.cefr_level) {
      currentLabel = summary.cefr_level;
    } else if (
      typeof input.latestAssessment.overall_score === 'number' &&
      Number.isFinite(input.latestAssessment.overall_score)
    ) {
      currentLabel = formatScoreWithUnit(input.latestAssessment.overall_score, resolvedRubric);
    }
  }
  if (currentLabel === 'Chưa đo') {
    if (framework?.entry_cefr) {
      currentLabel = framework.entry_cefr;
    } else if (pceProfile?.entry_cefr) {
      currentLabel = pceProfile.entry_cefr;
    }
  }

  const targetLabel =
    input.studentProfile?.cefr_target ??
    framework?.target_cefr ??
    pceProfile?.target_cefr ??
    extractPlanTargetLabel(input.plan, resolvedRubric) ??
    'Chưa đặt';

  let statusBadge: RoadmapScoreboardModel['statusBadge'] = null;
  if (framework) {
    const rawBadge = studentFrameworkStatusLabel(
      framework.status,
      input.hasEnrollment ?? Boolean(framework.enrollment_id),
    );
    statusBadge = {
      label: rawBadge.label,
      tone: rawBadge.tone === 'destructive' ? 'warning' : rawBadge.tone,
    };
  } else if (input.plan) {
    statusBadge =
      input.plan.status === 'published'
        ? { label: 'Đang áp dụng', tone: 'success' }
        : input.plan.status === 'draft'
          ? { label: 'Bản nháp', tone: 'warning' }
          : { label: 'Phiên bản trước', tone: 'secondary' };
  }

  const targetDeadline =
    (input.studentProfile?.target_deadline && isCalendarDate(input.studentProfile.target_deadline)
      ? input.studentProfile.target_deadline
      : null) ?? extractPlanDeadline(input.plan);

  const anchorDate =
    (input.asOfDate && isCalendarDate(input.asOfDate) ? input.asOfDate : null) ??
    (input.studySummary?.as_of_date && isCalendarDate(input.studySummary.as_of_date)
      ? input.studySummary.as_of_date
      : null) ??
    new Date().toISOString().slice(0, 10);

  const remainingDays = targetDeadline ? daysUntilTarget(targetDeadline, anchorDate) : null;

  const rawSessions =
    pceRoadmap?.weekly_cadence?.sessions_per_week ??
    pceProfile?.goal_synthesis?.weekly_days ??
    input.studentProfile?.weekly_study_goal_days ??
    null;
  const weeklySessions =
    typeof rawSessions === 'number' && Number.isFinite(rawSessions) && rawSessions > 0
      ? Math.round(rawSessions)
      : null;

  const assessmentScoreBySkill = new Map<RoadmapSkillKey, number>();
  if (input.latestAssessment) {
    for (const row of input.latestAssessment.scores) {
      const sk = asRoadmapSkill(row.skill);
      if (sk && Number.isFinite(row.score)) {
        assessmentScoreBySkill.set(sk, row.score);
      }
    }
  }

  const skills: RoadmapSkillCell[] = ROADMAP_SKILL_ORDER.map((skill) => {
    const label = ROADMAP_SKILL_LABELS[skill];
    const assessedScore = assessmentScoreBySkill.get(skill);
    if (assessedScore !== undefined) {
      return {
        skill,
        label,
        scoreLabel: formatScoreWithUnit(assessedScore, resolvedRubric),
        cefrLabel: deriveCefrFromScore(assessedScore, resolvedRubric),
        measured: true,
        helperText: 'Đã đánh giá',
      };
    }

    const pceScore = pceProfile?.skill_scores?.[skill];
    if (!estimatedSkills.has(skill) && typeof pceScore === 'number' && Number.isFinite(pceScore)) {
      return {
        skill,
        label,
        scoreLabel: `${Math.round(pceScore)}/100`,
        cefrLabel: pceProfile?.skill_cefr?.[skill] ?? null,
        measured: true,
        helperText: 'Đánh giá đầu vào',
      };
    }

    return {
      skill,
      label,
      scoreLabel: 'Chưa đo',
      cefrLabel: null,
      measured: false,
      helperText: 'Xác nhận ở buổi 1–1',
    };
  });

  return {
    title,
    currentLabel,
    targetLabel,
    statusBadge,
    totalWeeks: stageProgress.totalWeeks,
    currentWeek: stageProgress.currentWeek,
    remainingDays,
    weeklySessions,
    skills,
  };
}

export function buildWeeklyRhythm(
  studySummary: Pick<StudySummary, 'streak' | 'weekly_goal'> | null | undefined,
  fallbackGoalDays?: number | null | undefined,
): WeeklyRhythmModel {
  const safeFallbackGoal =
    typeof fallbackGoalDays === 'number' &&
    Number.isFinite(fallbackGoalDays) &&
    fallbackGoalDays >= 1
      ? Math.max(1, Math.min(7, Math.round(fallbackGoalDays)))
      : 4;

  const weekly = studySummary?.weekly_goal;
  const streak = studySummary?.streak;

  if (!weekly || !Array.isArray(weekly.days) || weekly.days.length === 0) {
    return {
      streakDays: 0,
      longestStreakDays: 0,
      activeDaysCount: 0,
      goalDays: safeFallbackGoal,
      paceStatus: 'on_track',
      paceLabel: 'Chưa bắt đầu tuần này',
      days: WEEKDAY_LABELS.map((label, idx) => ({
        key: `day-${idx}`,
        label,
        active: false,
        isToday: false,
      })),
    };
  }

  const days: WeeklyRhythmDay[] = WEEKDAY_LABELS.map((label, idx) => {
    const entry = weekly.days[idx];
    return {
      key: entry?.date ?? `day-${idx}`,
      label,
      active: Boolean(entry?.active),
      isToday: Boolean(entry?.is_today),
    };
  });

  const streakDays = Math.max(0, Math.round(streak?.current_streak_days ?? 0));
  const longestStreakDays = Math.max(streakDays, Math.round(streak?.longest_streak_days ?? 0));
  const goalDays = Math.max(
    1,
    Math.min(7, Math.round(weekly.target_days > 0 ? weekly.target_days : safeFallbackGoal)),
  );
  const activeDaysCount = Math.max(
    0,
    Math.round(
      typeof weekly.active_days === 'number' && Number.isFinite(weekly.active_days)
        ? weekly.active_days
        : days.filter((d) => d.active).length,
    ),
  );

  const isCompleted = Boolean(weekly.goal_met) || activeDaysCount >= goalDays;
  let paceStatus: WeeklyRhythmModel['paceStatus'];
  let paceLabel: string;
  if (isCompleted) {
    paceStatus = 'completed';
    paceLabel = 'Đã đạt mục tiêu tuần';
  } else {
    const elapsedPastDays = weekly.days.filter((d) => !d.is_today && !d.is_future).length;
    const remainingPossibleDays = weekly.days.filter(
      (d) => !d.active && (d.is_today || d.is_future),
    ).length;
    const daysNeeded = Math.max(0, goalDays - activeDaysCount);
    const expectedBeforeToday = Math.floor((elapsedPastDays * goalDays) / 7);
    const isBehind =
      daysNeeded > remainingPossibleDays ||
      (elapsedPastDays >= 3 && activeDaysCount < expectedBeforeToday);

    if (isBehind) {
      paceStatus = 'behind';
      paceLabel = 'Cần tăng tốc';
    } else {
      paceStatus = 'on_track';
      paceLabel = 'Đúng nhịp';
    }
  }

  return {
    streakDays,
    longestStreakDays,
    activeDaysCount,
    goalDays,
    paceStatus,
    paceLabel,
    days,
  };
}

export function buildImprovementAreas(
  input: BuildImprovementAreasInput,
): readonly ImprovementAreaItem[] {
  const maxItems = Math.max(1, Math.min(12, Math.floor(input.maxItems ?? 5)));
  const pceProfile = extractFrameworkProfile(input.roadmap?.framework);
  const items: ImprovementAreaItem[] = [];
  const seenLabels = new Set<string>();
  const seenTopics = new Set<string>();
  const coveredPceSkills = new Set<RoadmapSkillKey>();

  const pushUnique = (candidate: ImprovementAreaItem, topicKey?: string): boolean => {
    const cleanLabel = sanitizeRoadmapCopy(candidate.label);
    if (!cleanLabel) return false;
    const normLabel = normalizeCompareKey(cleanLabel);
    if (!normLabel || seenLabels.has(normLabel)) return false;
    if (topicKey) {
      const normTopic = topicKey.trim().toLowerCase();
      if (normTopic && seenTopics.has(normTopic)) return false;
      if (normTopic) seenTopics.add(normTopic);
    }
    seenLabels.add(normLabel);
    items.push({ ...candidate, label: cleanLabel });
    return true;
  };

  // 1. Real PCE priority gaps
  for (const [idx, gap] of (pceProfile?.priority_gaps ?? []).entries()) {
    const skill = asRoadmapSkill(gap.skill);
    const severity: ImprovementAreaItem['severity'] =
      gap.severity ??
      (gap.score !== undefined
        ? gap.score < 50
          ? 'high'
          : gap.score < 70
            ? 'medium'
            : 'low'
        : 'medium');
    const added = pushUnique(
      {
        id: gap.id ?? `pce-gap-${idx + 1}`,
        skill,
        skillLabel: skill ? ROADMAP_SKILL_LABELS[skill] : 'Tổng quát',
        label: gap.label,
        severity,
        practiceHref: buildPracticeHref(input.enrollmentId, skill),
      },
      gap.topic,
    );
    if (added && skill) {
      coveredPceSkills.add(skill);
    }
  }

  // 2. Real PCE weak_topics not already covered by priority_gaps
  for (const [idx, rawTopic] of (pceProfile?.weak_topics ?? []).entries()) {
    const normTopic = rawTopic.trim().toLowerCase();
    if (!normTopic || seenTopics.has(normTopic)) continue;
    const humanized = humanizeWeakTopic(rawTopic);
    if (!humanized) continue;
    const added = pushUnique(
      {
        id: `pce-topic-${idx + 1}-${normTopic.replace(/[^a-z0-9]+/g, '-')}`,
        skill: humanized.skill,
        skillLabel: humanized.skill ? ROADMAP_SKILL_LABELS[humanized.skill] : 'Tổng quát',
        label: humanized.label,
        severity: 'medium',
        practiceHref: buildPracticeHref(input.enrollmentId, humanized.skill),
      },
      normTopic,
    );
    if (added && humanized.skill) {
      coveredPceSkills.add(humanized.skill);
    }
  }

  // 3. Enrollment weakest_skills (deduplicated against skills already represented by PCE gaps)
  for (const entry of input.weakestSkills ?? []) {
    const skill = asRoadmapSkill(entry.skill);
    if (!skill || coveredPceSkills.has(skill)) continue;
    const rationale = sanitizeRoadmapCopy(entry.rationale);
    const label = rationale || `Củng cố kỹ năng ${ROADMAP_SKILL_LABELS[skill]}`;
    const severity: ImprovementAreaItem['severity'] =
      typeof entry.normalized_score === 'number' && Number.isFinite(entry.normalized_score)
        ? entry.normalized_score < 50
          ? 'high'
          : entry.normalized_score < 70
            ? 'medium'
            : 'low'
        : 'medium';
    pushUnique({
      id: `weak-skill-${skill}`,
      skill,
      skillLabel: ROADMAP_SKILL_LABELS[skill],
      label,
      severity,
      practiceHref: buildPracticeHref(input.enrollmentId, skill),
    });
  }

  return items
    .map((item, idx) => ({ item, idx }))
    .sort(
      (a, b) => SEVERITY_ORDER[a.item.severity] - SEVERITY_ORDER[b.item.severity] || a.idx - b.idx,
    )
    .slice(0, maxItems)
    .map(({ item }) => item);
}
