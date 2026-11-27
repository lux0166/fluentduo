import { SKILLS } from '../../learning/learning.public';
import type { AttainmentLevel, RubricMetadata, Skill } from '../../learning/learning.public';
import type { ReviewCardSourceType, ReviewCardStatus } from '../ai-practice.dto';
import { scrubSensitiveText } from './context-sanitizer';
import { computeFsrsRetrievability } from './fsrs-policy';
import type { FsrsState } from './fsrs-policy';
import type {
  KnowledgeActionKind,
  KnowledgeGraphAiSnapshot,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  KnowledgeGraphView,
  KnowledgeMasteryState,
  KnowledgeNodeAction,
} from '../knowledge-graph.dto';

const MAX_GRAPH_NODES = 125;
const MAX_CLUSTERS_PER_SKILL = 6;
const MAX_AI_SNAPSHOT_CHARS = 1800;

const SKILL_NAMES_VI: Record<Skill, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};

const SKILL_HUB_POSITIONS: Record<Skill, { x: number; y: number; z: number; baseAngle: number }> = {
  listening: { x: -0.36, y: -0.28, z: 0.22, baseAngle: (-3 * Math.PI) / 4 },
  speaking: { x: 0.36, y: -0.28, z: -0.2, baseAngle: -Math.PI / 4 },
  reading: { x: -0.36, y: 0.28, z: -0.22, baseAngle: (3 * Math.PI) / 4 },
  writing: { x: 0.36, y: 0.28, z: 0.2, baseAngle: Math.PI / 4 },
};

const CATEGORY_LABELS_VI: Record<string, string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  comprehension: 'Hiểu nội dung',
  coherence: 'Mạch lạc',
};

const ATTAINMENT_LABELS_VI: Record<AttainmentLevel, string> = {
  needs_practice: 'Cần luyện thêm',
  with_support: 'Đạt với hỗ trợ',
  independent: 'Làm chủ độc lập',
};

export interface KnowledgeGraphSignalsInput {
  enrollment_id: string;
  course_title: string;
  learner_label: string;
  rubric: Pick<RubricMetadata, 'version' | 'title' | 'scale_min' | 'scale_max' | 'unit_label'>;
  skill_scores: Array<{
    skill: Skill;
    score: number;
    rationale: string;
  }>;
  criterion_scores: Array<{
    criterion_id: string;
    skill: Skill;
    task_code: string;
    criterion_code: string;
    title: string;
    score: number;
    rationale: string;
  }>;
  plan_items: Array<{
    id: string;
    skill: Skill;
    objective: string;
    target_score: number | null;
    target_date: string | null;
    stage_status: 'not_started' | 'in_progress' | 'completed';
    latest_attainment: AttainmentLevel | null;
    evidence_count: number;
  }>;
  lesson_errors: Array<{
    id: string;
    lesson_id: string;
    category: 'pronunciation' | 'grammar' | 'vocabulary' | 'fluency';
    learner_expression: string;
    corrected_expression: string;
    explanation: string;
  }>;
  lesson_takeaways: Array<{
    id: string;
    lesson_id: string;
    phrase: string;
    usage_note: string;
  }>;
  review_cards: Array<{
    id: string;
    source_type: ReviewCardSourceType;
    source_id: string;
    skill: Skill;
    category: string;
    prompt_front: string;
    answer_back: string;
    example_sentence: string | null;
    leitner_box: number;
    due_at: string | Date;
    last_reviewed_at: string | Date | null;
    repetitions: number;
    lapses: number;
    status: ReviewCardStatus;
    fsrs_state: FsrsState;
    fsrs_stability: number;
    fsrs_difficulty: number;
    fsrs_elapsed_days: number;
    fsrs_scheduled_days: number;
    fsrs_step: number;
  }>;
  recent_practice_scores: Array<{
    skill: Skill;
    score: number;
  }>;
}

function deterministicUnitHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function roundCoord(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function truncateLabel(value: string, maxLen: number): string {
  const clean = scrubSensitiveText(value).replace(/\s+/g, ' ').trim();
  if (!clean) return 'Mục kiến thức';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(4, maxLen - 1)).trimEnd()}…`;
}

export function normalizeRubricScoreToPercent(
  score: number,
  scaleMin: number,
  scaleMax: number,
): number {
  if (!Number.isFinite(score) || scaleMax <= scaleMin) return 0;
  const pct = ((score - scaleMin) / (scaleMax - scaleMin)) * 100;
  return Math.round(Math.max(0, Math.min(100, pct)) * 100) / 100;
}

function classifyNormalizedScore(pct: number | null): KnowledgeMasteryState {
  if (pct === null) return 'unassessed';
  if (pct >= 75) return 'mastered';
  if (pct < 60) return 'weak';
  return 'in_progress';
}

function defaultSkillForLessonError(
  category: KnowledgeGraphSignalsInput['lesson_errors'][number]['category'],
): Skill {
  if (category === 'pronunciation' || category === 'fluency') {
    return 'speaking';
  }
  return 'writing';
}

function criterionMatchesCategory(criterionCode: string, category: string): boolean {
  const code = criterionCode.toLowerCase();
  switch (category) {
    case 'grammar':
      return code.includes('grammar') || code.includes('grammatical');
    case 'vocabulary':
      return code.includes('lexical') || code.includes('vocabulary');
    case 'pronunciation':
      return code.includes('pronunciation');
    case 'fluency':
      return code.includes('fluency');
    case 'coherence':
      return code.includes('coherence') || code.includes('cohesion');
    case 'comprehension':
      return (
        code.includes('comprehension') ||
        code.includes('detail') ||
        code.includes('main_idea') ||
        code.includes('gist') ||
        code.includes('inference')
      );
    default:
      return false;
  }
}

function resolveActionForSkillOrCriterion(
  skill: Skill,
  topicHint: string,
  state: KnowledgeMasteryState,
): KnowledgeNodeAction | null {
  if (state === 'mastered') {
    return {
      kind: 'practice_skill',
      label: `Nâng cao ${SKILL_NAMES_VI[skill]}`,
      skill,
      goal_id: null,
      error_id: null,
      takeaway_id: null,
      topic_hint: topicHint,
    };
  }
  if (skill === 'speaking') {
    return {
      kind: 'conversation_speaking',
      label: 'Luyện nói 1-1',
      skill: 'speaking',
      goal_id: null,
      error_id: null,
      takeaway_id: null,
      topic_hint: topicHint,
    };
  }
  return {
    kind: 'practice_skill',
    label: `Luyện ${SKILL_NAMES_VI[skill]}`,
    skill,
    goal_id: null,
    error_id: null,
    takeaway_id: null,
    topic_hint: topicHint,
  };
}

function formatScoreLabel(
  score: number,
  rubric: Pick<RubricMetadata, 'scale_max' | 'unit_label'>,
): string {
  const rounded = Math.round(score * 100) / 100;
  return rubric.unit_label === 'band'
    ? `Band ${rounded}/${rubric.scale_max}`
    : `${rounded}/${rubric.scale_max} ${rubric.unit_label}`;
}

export function buildLearnerKnowledgeGraph(
  input: KnowledgeGraphSignalsInput,
  now: Date,
): KnowledgeGraphView {
  const nodes: KnowledgeGraphNode[] = [];
  const edges: KnowledgeGraphEdge[] = [];
  const nodeIds = new Set<string>();
  const edgeKeys = new Set<string>();

  const pushNode = (node: KnowledgeGraphNode): boolean => {
    if (nodeIds.has(node.id) || nodes.length >= MAX_GRAPH_NODES) return false;
    nodeIds.add(node.id);
    nodes.push(node);
    return true;
  };

  const pushEdge = (
    source: string,
    target: string,
    weight: 1 | 3,
    relation: KnowledgeGraphEdge['relation'],
  ): void => {
    if (!nodeIds.has(source) || !nodeIds.has(target) || source === target) return;
    const key =
      source < target ? `${source}|${target}|${relation}` : `${target}|${source}|${relation}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ source, target, weight, relation });
  };

  const nowMs = now.getTime();
  const cardBySourceKey = new Map<
    string,
    KnowledgeGraphSignalsInput['review_cards'][number] & {
      retrievability: number;
      isDue: boolean;
      state: KnowledgeMasteryState;
    }
  >();

  let atRiskFsrsCount = 0;
  let dueFsrsCount = 0;
  const atRiskBySkill: Record<Skill, number> = {
    listening: 0,
    speaking: 0,
    reading: 0,
    writing: 0,
  };

  const enrichedCards = input.review_cards
    .filter((card) => card.status !== 'archived')
    .map((card) => {
      const retrievability = computeFsrsRetrievability(card, now);
      const dueMs = new Date(card.due_at).getTime();
      const isDue = card.status === 'active' && Number.isFinite(dueMs) && dueMs <= nowMs;
      let state: KnowledgeMasteryState;
      if (
        card.status === 'mastered' ||
        (card.fsrs_state === 'review' && retrievability >= 0.85 && card.fsrs_stability >= 14)
      ) {
        state = 'mastered';
      } else if (
        isDue ||
        retrievability < 0.78 ||
        card.fsrs_state === 'relearning' ||
        card.lapses >= 2
      ) {
        state = 'weak';
      } else {
        state = 'in_progress';
      }
      if (isDue) dueFsrsCount += 1;
      if (state === 'weak') {
        atRiskFsrsCount += 1;
        atRiskBySkill[card.skill] += 1;
      }
      const enriched = { ...card, retrievability, isDue, state };
      cardBySourceKey.set(`${card.source_type}:${card.source_id}`, enriched);
      return enriched;
    });

  // Evaluate 4 Skill Hubs
  const assessmentSkillMap = new Map(input.skill_scores.map((s) => [s.skill, s]));
  const practiceSkillMap = new Map(input.recent_practice_scores.map((s) => [s.skill, s]));

  // Tier 0: Center Hub
  const centerId = `center:${input.enrollment_id}`;
  pushNode({
    id: centerId,
    label: `${input.course_title} · ${scrubSensitiveText(input.learner_label)}`,
    short_label: truncateLabel(input.course_title, 22),
    kind: 'center',
    skill: null,
    mastery_state: 'in_progress',
    mastery_score: null,
    hub: true,
    x: 0,
    y: 0,
    z: 0,
    r: 15,
    category: null,
    detail: {
      subtitle: 'Trung tâm hồ sơ học tập 1-1',
      original_text: null,
      corrected_text: null,
      explanation: `Áp dụng bộ tiêu chí ${input.rubric.title}`,
      score_display: null,
      fsrs_retrievability: null,
      fsrs_stability_days: null,
      fsrs_state: null,
      fsrs_due: null,
      lapses: null,
      attainment: null,
      error_count: input.lesson_errors.length,
    },
    action: null,
  });

  // Tier 1: 4 Skill Hubs
  const skillStates: Record<Skill, KnowledgeMasteryState> = {
    listening: 'unassessed',
    speaking: 'unassessed',
    reading: 'unassessed',
    writing: 'unassessed',
  };

  for (const skill of SKILLS) {
    const scoreRow = assessmentSkillMap.get(skill);
    const practiceRow = practiceSkillMap.get(skill);
    const criteriaForSkill = input.criterion_scores.filter((c) => c.skill === skill);
    const goalsForSkill = input.plan_items.filter((g) => g.skill === skill);
    const skillErrCount = input.lesson_errors.filter(
      (e) => defaultSkillForLessonError(e.category) === skill,
    ).length;

    let pct: number | null = null;
    let scoreDisplay: string | null = null;
    if (scoreRow) {
      pct = normalizeRubricScoreToPercent(
        scoreRow.score,
        input.rubric.scale_min,
        input.rubric.scale_max,
      );
      scoreDisplay = formatScoreLabel(scoreRow.score, input.rubric);
    } else if (practiceRow) {
      pct = normalizeRubricScoreToPercent(
        practiceRow.score,
        input.rubric.scale_min,
        input.rubric.scale_max,
      );
      scoreDisplay = `Tự luyện ${formatScoreLabel(practiceRow.score, input.rubric)}`;
    } else if (criteriaForSkill.length > 0) {
      const avg =
        criteriaForSkill.reduce((sum, item) => sum + item.score, 0) / criteriaForSkill.length;
      pct = normalizeRubricScoreToPercent(avg, input.rubric.scale_min, input.rubric.scale_max);
      scoreDisplay = `TB tiêu chí ${formatScoreLabel(avg, input.rubric)}`;
    }

    let skillState = classifyNormalizedScore(pct);
    if (skillState === 'unassessed') {
      if (atRiskBySkill[skill] > 0 || skillErrCount >= 2) {
        skillState = 'weak';
      } else if (
        goalsForSkill.some((g) => g.stage_status === 'in_progress') ||
        enrichedCards.some((c) => c.skill === skill)
      ) {
        skillState = 'in_progress';
      } else if (
        goalsForSkill.length > 0 &&
        goalsForSkill.every((g) => g.stage_status === 'completed')
      ) {
        skillState = 'mastered';
      }
    } else if (skillState === 'mastered' && atRiskBySkill[skill] >= 3) {
      skillState = 'in_progress';
    }
    skillStates[skill] = skillState;

    const pos = SKILL_HUB_POSITIONS[skill];
    const skillId = `skill:${skill}`;
    pushNode({
      id: skillId,
      label: `Kỹ năng ${SKILL_NAMES_VI[skill]}`,
      short_label: SKILL_NAMES_VI[skill],
      kind: 'skill',
      skill,
      mastery_state: skillState,
      mastery_score: pct,
      hub: true,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      r: 11,
      category: skill,
      detail: {
        subtitle:
          skillState === 'weak'
            ? 'Ưu tiên củng cố ngay'
            : skillState === 'mastered'
              ? 'Nền tảng vững vàng'
              : skillState === 'in_progress'
                ? 'Đang phát triển ổn định'
                : 'Chưa có kết quả đánh giá',
        original_text: null,
        corrected_text: null,
        explanation: scoreRow?.rationale ? scrubSensitiveText(scoreRow.rationale) : null,
        score_display: scoreDisplay,
        fsrs_retrievability: null,
        fsrs_stability_days: null,
        fsrs_state: null,
        fsrs_due: null,
        lapses: null,
        attainment: null,
        error_count: skillErrCount,
      },
      action: resolveActionForSkillOrCriterion(
        skill,
        `Kỹ năng ${SKILL_NAMES_VI[skill]}`,
        skillState,
      ),
    });
    pushEdge(centerId, skillId, 3, 'hierarchy');
  }

  // Tier 2: Criteria & Plan Goals (max 6 clusters per skill)
  const clusterIdsBySkill = new Map<
    Skill,
    Array<{ id: string; code: string; kind: 'criterion' | 'goal'; x: number; y: number; z: number }>
  >();
  const todayIso = now.toISOString().slice(0, 10);

  for (const skill of SKILLS) {
    const pos = SKILL_HUB_POSITIONS[skill];
    const criteria = input.criterion_scores.filter((c) => c.skill === skill);
    const goals = input.plan_items.filter((g) => g.skill === skill);
    const combinedClusters: Array<
      | { kind: 'criterion'; data: KnowledgeGraphSignalsInput['criterion_scores'][number] }
      | { kind: 'goal'; data: KnowledgeGraphSignalsInput['plan_items'][number] }
    > = [
      ...criteria.map((data) => ({ kind: 'criterion' as const, data })),
      ...goals.map((data) => ({ kind: 'goal' as const, data })),
    ].slice(0, MAX_CLUSTERS_PER_SKILL);

    const skillClusterCoords: Array<{
      id: string;
      code: string;
      kind: 'criterion' | 'goal';
      x: number;
      y: number;
      z: number;
    }> = [];

    const total = combinedClusters.length;
    combinedClusters.forEach((entry, idx) => {
      const spreadAngle = total <= 1 ? 0 : (idx / (total - 1) - 0.5) * 1.15;
      const angle = pos.baseAngle + spreadAngle;
      const radialOffset = 0.28 + (idx % 2) * 0.06;
      const cx = roundCoord(pos.x + Math.cos(angle) * radialOffset);
      const cy = roundCoord(pos.y + Math.sin(angle) * radialOffset);
      const cz = roundCoord(pos.z + (idx % 2 === 0 ? 0.16 : -0.16));

      if (entry.kind === 'criterion') {
        const c = entry.data;
        const pct = normalizeRubricScoreToPercent(
          c.score,
          input.rubric.scale_min,
          input.rubric.scale_max,
        );
        const state = classifyNormalizedScore(pct);
        const nodeId = `criterion:${c.criterion_id}`;
        if (
          pushNode({
            id: nodeId,
            label: c.title,
            short_label: truncateLabel(c.title, 20),
            kind: 'criterion',
            skill,
            mastery_state: state,
            mastery_score: pct,
            hub: false,
            x: cx,
            y: cy,
            z: cz,
            r: 6.5,
            category: c.criterion_code,
            detail: {
              subtitle: `Tiêu chí ${SKILL_NAMES_VI[skill]} · ${c.criterion_code}`,
              original_text: null,
              corrected_text: null,
              explanation: c.rationale ? scrubSensitiveText(c.rationale) : null,
              score_display: formatScoreLabel(c.score, input.rubric),
              fsrs_retrievability: null,
              fsrs_stability_days: null,
              fsrs_state: null,
              fsrs_due: null,
              lapses: null,
              attainment: null,
              error_count: null,
            },
            action: resolveActionForSkillOrCriterion(skill, c.title, state),
          })
        ) {
          pushEdge(`skill:${skill}`, nodeId, state === 'weak' ? 3 : 1, 'hierarchy');
          skillClusterCoords.push({
            id: nodeId,
            code: c.criterion_code,
            kind: 'criterion',
            x: cx,
            y: cy,
            z: cz,
          });
        }
      } else {
        const g = entry.data;
        const overdue = Boolean(
          g.target_date && g.target_date < todayIso && g.stage_status !== 'completed',
        );
        let state: KnowledgeMasteryState;
        let score: number | null;
        if (g.stage_status === 'completed' || g.latest_attainment === 'independent') {
          state = 'mastered';
          score = 90;
        } else if (g.latest_attainment === 'needs_practice' || overdue) {
          state = 'weak';
          score = 45;
        } else if (g.stage_status === 'in_progress' || g.latest_attainment === 'with_support') {
          state = 'in_progress';
          score = 68;
        } else {
          state = 'unassessed';
          score = null;
        }
        const nodeId = `goal:${g.id}`;
        const cleanObjective = scrubSensitiveText(g.objective);
        if (
          pushNode({
            id: nodeId,
            label: cleanObjective,
            short_label: truncateLabel(cleanObjective, 22),
            kind: 'goal',
            skill,
            mastery_state: state,
            mastery_score: score,
            hub: false,
            x: cx,
            y: cy,
            z: cz,
            r: 6.5,
            category: 'goal',
            detail: {
              subtitle: `Mục tiêu lộ trình · ${SKILL_NAMES_VI[skill]}`,
              original_text: null,
              corrected_text: null,
              explanation:
                g.evidence_count > 0
                  ? `${g.evidence_count} minh chứng · ${g.latest_attainment ? ATTAINMENT_LABELS_VI[g.latest_attainment] : ''}`
                  : 'Chưa có minh chứng từ giáo viên',
              score_display: g.target_score !== null ? `Đích: ${g.target_score}` : null,
              fsrs_retrievability: null,
              fsrs_stability_days: null,
              fsrs_state: null,
              fsrs_due: null,
              lapses: null,
              attainment: g.latest_attainment,
              error_count: null,
            },
            action: {
              kind: 'practice_goal',
              label: 'Luyện mục tiêu',
              skill,
              goal_id: g.id,
              error_id: null,
              takeaway_id: null,
              topic_hint: truncateLabel(cleanObjective, 90),
            },
          })
        ) {
          pushEdge(`skill:${skill}`, nodeId, state === 'weak' ? 3 : 1, 'hierarchy');
          skillClusterCoords.push({
            id: nodeId,
            code: 'goal',
            kind: 'goal',
            x: cx,
            y: cy,
            z: cz,
          });
        }
      }
    });

    clusterIdsBySkill.set(skill, skillClusterCoords);
  }

  // Tier 3: Leaf nodes — Deduplicated across lesson_errors / lesson_takeaways and FSRS review cards
  interface LeafCandidate {
    priority: number;
    node: Omit<KnowledgeGraphNode, 'x' | 'y' | 'z'>;
    anchorSkill: Skill;
    errorCategoryForCrossEdge: string | null;
    extraWritingSpeakingLink: boolean;
  }

  const leafCandidates: LeafCandidate[] = [];
  const consumedCardKeys = new Set<string>();

  for (const err of input.lesson_errors) {
    const sourceKey = `lesson_error:${err.id}`;
    const linkedCard = cardBySourceKey.get(sourceKey);
    if (linkedCard) consumedCardKeys.add(sourceKey);

    const skill = linkedCard?.skill ?? defaultSkillForLessonError(err.category);
    const state: KnowledgeMasteryState = linkedCard ? linkedCard.state : 'weak';
    const retrievabilityPct = linkedCard ? Math.round(linkedCard.retrievability * 100) : null;
    const actionKind: KnowledgeActionKind = linkedCard
      ? 'review_fsrs'
      : skill === 'speaking'
        ? 'conversation_speaking'
        : 'practice_error';

    leafCandidates.push({
      priority: state === 'weak' ? 0 : state === 'in_progress' ? 2 : 4,
      anchorSkill: skill,
      errorCategoryForCrossEdge: err.category,
      extraWritingSpeakingLink:
        (err.category === 'grammar' || err.category === 'vocabulary') && skill === 'writing',
      node: {
        id: `error:${err.id}`,
        label: truncateLabel(err.corrected_expression || err.learner_expression, 80),
        short_label: truncateLabel(err.corrected_expression || err.learner_expression, 18),
        kind: linkedCard ? 'fsrs_card' : 'lesson_error',
        skill,
        mastery_state: state,
        mastery_score: retrievabilityPct ?? 40,
        hub: false,
        r: state === 'weak' ? 4.8 : 4.0,
        category: err.category,
        detail: {
          subtitle: `${CATEGORY_LABELS_VI[err.category] ?? err.category} · Buổi học 1-1`,
          original_text: scrubSensitiveText(err.learner_expression),
          corrected_text: scrubSensitiveText(err.corrected_expression),
          explanation: err.explanation ? scrubSensitiveText(err.explanation) : null,
          score_display: retrievabilityPct !== null ? `Độ bền nhớ R=${retrievabilityPct}%` : null,
          fsrs_retrievability: linkedCard ? linkedCard.retrievability : null,
          fsrs_stability_days: linkedCard ? linkedCard.fsrs_stability : null,
          fsrs_state: linkedCard ? linkedCard.fsrs_state : null,
          fsrs_due: linkedCard ? linkedCard.isDue : null,
          lapses: linkedCard ? linkedCard.lapses : null,
          attainment: null,
          error_count: null,
        },
        action: {
          kind: actionKind,
          label: linkedCard ? 'Ôn thẻ' : skill === 'speaking' ? 'Luyện nói 1-1' : 'Sửa lỗi',
          skill,
          goal_id: null,
          error_id: linkedCard ? null : err.id,
          takeaway_id: null,
          topic_hint: truncateLabel(err.corrected_expression || err.learner_expression, 80),
        },
      },
    });
  }

  for (const tk of input.lesson_takeaways) {
    const sourceKey = `lesson_takeaway:${tk.id}`;
    const linkedCard = cardBySourceKey.get(sourceKey);
    if (linkedCard) consumedCardKeys.add(sourceKey);

    const skill: Skill = linkedCard?.skill ?? 'speaking';
    const state: KnowledgeMasteryState = linkedCard ? linkedCard.state : 'in_progress';
    const retrievabilityPct = linkedCard ? Math.round(linkedCard.retrievability * 100) : null;

    leafCandidates.push({
      priority: state === 'weak' ? 1 : state === 'in_progress' ? 3 : 5,
      anchorSkill: skill,
      errorCategoryForCrossEdge: 'vocabulary',
      extraWritingSpeakingLink: false,
      node: {
        id: `takeaway:${tk.id}`,
        label: scrubSensitiveText(tk.phrase),
        short_label: truncateLabel(tk.phrase, 18),
        kind: linkedCard ? 'fsrs_card' : 'takeaway',
        skill,
        mastery_state: state,
        mastery_score: retrievabilityPct ?? 65,
        hub: false,
        r: state === 'weak' ? 4.6 : 3.9,
        category: 'vocabulary',
        detail: {
          subtitle: 'Cụm từ cốt lõi từ buổi học',
          original_text: null,
          corrected_text: scrubSensitiveText(tk.phrase),
          explanation: tk.usage_note ? scrubSensitiveText(tk.usage_note) : null,
          score_display: retrievabilityPct !== null ? `Độ bền nhớ R=${retrievabilityPct}%` : null,
          fsrs_retrievability: linkedCard ? linkedCard.retrievability : null,
          fsrs_stability_days: linkedCard ? linkedCard.fsrs_stability : null,
          fsrs_state: linkedCard ? linkedCard.fsrs_state : null,
          fsrs_due: linkedCard ? linkedCard.isDue : null,
          lapses: linkedCard ? linkedCard.lapses : null,
          attainment: null,
          error_count: null,
        },
        action: linkedCard
          ? {
              kind: 'review_fsrs',
              label: 'Ôn thẻ',
              skill,
              goal_id: null,
              error_id: null,
              takeaway_id: null,
              topic_hint: truncateLabel(tk.phrase, 80),
            }
          : {
              kind: skill === 'speaking' ? 'conversation_speaking' : 'practice_skill',
              label: skill === 'speaking' ? 'Luyện nói 1-1' : 'Luyện tập',
              skill,
              goal_id: null,
              error_id: null,
              takeaway_id: tk.id,
              topic_hint: truncateLabel(tk.phrase, 80),
            },
      },
    });
  }

  for (const card of enrichedCards) {
    const sourceKey = `${card.source_type}:${card.source_id}`;
    if (consumedCardKeys.has(sourceKey)) continue;
    const retrievabilityPct = Math.round(card.retrievability * 100);
    leafCandidates.push({
      priority: card.isDue ? 0 : card.state === 'weak' ? 1 : card.state === 'in_progress' ? 3 : 5,
      anchorSkill: card.skill,
      errorCategoryForCrossEdge: card.category,
      extraWritingSpeakingLink: false,
      node: {
        id: `card:${card.id}`,
        label: scrubSensitiveText(card.answer_back),
        short_label: truncateLabel(card.answer_back, 18),
        kind: 'fsrs_card',
        skill: card.skill,
        mastery_state: card.state,
        mastery_score: retrievabilityPct,
        hub: false,
        r: card.state === 'weak' ? 4.8 : 4.0,
        category: card.category,
        detail: {
          subtitle: `Thẻ FSRS-6 · ${CATEGORY_LABELS_VI[card.category] ?? card.category}`,
          original_text: scrubSensitiveText(card.prompt_front),
          corrected_text: scrubSensitiveText(card.answer_back),
          explanation: card.example_sentence ? scrubSensitiveText(card.example_sentence) : null,
          score_display: `Độ bền nhớ R=${retrievabilityPct}%`,
          fsrs_retrievability: card.retrievability,
          fsrs_stability_days: Math.round(card.fsrs_stability * 10) / 10,
          fsrs_state: card.fsrs_state,
          fsrs_due: card.isDue,
          lapses: card.lapses,
          attainment: null,
          error_count: null,
        },
        action: {
          kind: 'review_fsrs',
          label: 'Ôn thẻ',
          skill: card.skill,
          goal_id: null,
          error_id: null,
          takeaway_id: null,
          topic_hint: truncateLabel(card.answer_back, 80),
        },
      },
    });
  }

  // Sort weakest & due leaves first so node cap preserves critical diagnostics
  leafCandidates.sort((a, b) => a.priority - b.priority || a.node.id.localeCompare(b.node.id));

  let leafIndex = 0;
  for (const candidate of leafCandidates) {
    if (nodes.length >= MAX_GRAPH_NODES) break;
    const clusters = clusterIdsBySkill.get(candidate.anchorSkill) ?? [];
    const errCategory = candidate.errorCategoryForCrossEdge;
    const matchingCriterion = errCategory
      ? clusters.find(
          (cl) => cl.kind === 'criterion' && criterionMatchesCategory(cl.code, errCategory),
        )
      : undefined;

    const anchorCluster = matchingCriterion ?? clusters[0];
    const skillPos = SKILL_HUB_POSITIONS[candidate.anchorSkill];
    const anchorX = anchorCluster?.x ?? skillPos.x;
    const anchorY = anchorCluster?.y ?? skillPos.y;
    const anchorZ = anchorCluster?.z ?? skillPos.z;

    const seedA = deterministicUnitHash(`${candidate.node.id}:a`);
    const seedB = deterministicUnitHash(`${candidate.node.id}:b`);
    const seedC = deterministicUnitHash(`${candidate.node.id}:c`);
    const outwardAngle = skillPos.baseAngle + (seedA - 0.5) * 1.65;
    const dist = anchorCluster ? 0.14 + seedB * 0.14 : 0.24 + seedB * 0.18;

    const x = roundCoord(anchorX + Math.cos(outwardAngle) * dist);
    const y = roundCoord(anchorY + Math.sin(outwardAngle) * dist * 0.94);
    const z = roundCoord(anchorZ + (seedC - 0.5) * 0.48);

    const fullNode: KnowledgeGraphNode = {
      ...candidate.node,
      x,
      y,
      z,
    };

    if (pushNode(fullNode)) {
      if (matchingCriterion) {
        pushEdge(
          fullNode.id,
          matchingCriterion.id,
          candidate.node.mastery_state === 'weak' ? 3 : 1,
          'cross_impact',
        );
      } else if (anchorCluster) {
        pushEdge(fullNode.id, anchorCluster.id, 1, 'evidence');
      } else {
        pushEdge(fullNode.id, `skill:${candidate.anchorSkill}`, 1, 'hierarchy');
      }

      if (candidate.extraWritingSpeakingLink) {
        const speakingMatch = (clusterIdsBySkill.get('speaking') ?? []).find(
          (cl) =>
            cl.kind === 'criterion' &&
            candidate.errorCategoryForCrossEdge &&
            criterionMatchesCategory(cl.code, candidate.errorCategoryForCrossEdge),
        );
        if (speakingMatch) {
          pushEdge(fullNode.id, speakingMatch.id, 1, 'cross_impact');
        }
      }
      leafIndex += 1;
    }
  }
  void leafIndex;

  const countsByState: Record<KnowledgeMasteryState, number> = {
    mastered: 0,
    in_progress: 0,
    weak: 0,
    unassessed: 0,
  };
  const countsBySkill: Record<Skill, number> = {
    listening: 0,
    speaking: 0,
    reading: 0,
    writing: 0,
  };

  for (const n of nodes) {
    if (n.kind !== 'center') {
      countsByState[n.mastery_state] += 1;
    }
    if (n.skill) {
      countsBySkill[n.skill] += 1;
    }
  }

  const topStrengths = nodes
    .filter((n) => n.kind !== 'center' && n.mastery_state === 'mastered')
    .sort((a, b) => (b.mastery_score ?? 0) - (a.mastery_score ?? 0))
    .slice(0, 4)
    .map((n) =>
      n.skill && n.kind !== 'skill' ? `${SKILL_NAMES_VI[n.skill]}: ${n.short_label}` : n.label,
    );

  const topWeaknesses = nodes
    .filter((n) => n.kind !== 'center' && n.mastery_state === 'weak')
    .sort((a, b) => (a.mastery_score ?? 50) - (b.mastery_score ?? 50))
    .slice(0, 4)
    .map((n) =>
      n.skill && n.kind !== 'skill' ? `${SKILL_NAMES_VI[n.skill]}: ${n.short_label}` : n.label,
    );

  return {
    enrollment_id: input.enrollment_id,
    course_title: input.course_title,
    learner_label: scrubSensitiveText(input.learner_label),
    generated_at: now.toISOString(),
    summary: {
      total_nodes: nodes.length,
      counts_by_state: countsByState,
      counts_by_skill: countsBySkill,
      at_risk_fsrs_count: atRiskFsrsCount,
      due_fsrs_count: dueFsrsCount,
      top_strengths: topStrengths,
      top_weaknesses: topWeaknesses,
      rubric_version: input.rubric.version,
      rubric_title: input.rubric.title,
    },
    nodes,
    edges,
  };
}

function toDiscreteScoreBucket(score: number | null): 'low' | 'mid' | 'high' | 'unassessed' {
  if (score === null) return 'unassessed';
  if (score >= 75) return 'high';
  if (score < 60) return 'low';
  return 'mid';
}

export function buildKnowledgeGraphAiSnapshot(graph: KnowledgeGraphView): KnowledgeGraphAiSnapshot {
  const skillSummary = SKILLS.map((skill) => {
    const skillNode = graph.nodes.find((n) => n.id === `skill:${skill}`);
    const atRiskCards = graph.nodes.filter(
      (n) =>
        n.skill === skill &&
        n.mastery_state === 'weak' &&
        (n.kind === 'fsrs_card' || n.kind === 'lesson_error'),
    ).length;
    return {
      skill,
      mastery_state: skillNode?.mastery_state ?? 'unassessed',
      score_bucket: toDiscreteScoreBucket(skillNode?.mastery_score ?? null),
      at_risk_cards: atRiskCards,
    };
  });

  const weakCriteria = graph.nodes
    .flatMap((n) =>
      n.kind === 'criterion' && n.mastery_state === 'weak' && n.skill !== null
        ? [
            {
              skill: n.skill,
              criterion_code: truncateLabel(n.category ?? n.id, 64),
              title: truncateLabel(n.label, 120),
            },
          ]
        : [],
    )
    .slice(0, 6);

  const errorCounter = new Map<
    string,
    { skill: Skill; category: string; pattern: string; count: number }
  >();
  for (const n of graph.nodes) {
    if (
      (n.kind === 'lesson_error' || (n.kind === 'fsrs_card' && n.detail.original_text)) &&
      n.skill &&
      n.mastery_state !== 'mastered'
    ) {
      const cat = n.category ?? 'general';
      const key = `${n.skill}:${cat}:${n.short_label}`;
      const existing = errorCounter.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        errorCounter.set(key, {
          skill: n.skill,
          category: truncateLabel(cat, 40),
          pattern: truncateLabel(n.detail.corrected_text ?? n.label, 140),
          count: 1,
        });
      }
    }
  }
  const recurringErrors = [...errorCounter.values()].sort((a, b) => b.count - a.count).slice(0, 6);

  const atRiskFsrsTopics = graph.nodes
    .flatMap((n) =>
      n.kind === 'fsrs_card' && n.mastery_state === 'weak' && n.skill !== null
        ? [
            {
              skill: n.skill,
              category: truncateLabel(n.category ?? 'vocabulary', 40),
              risk_bucket: n.detail.fsrs_due ? ('due_now' as const) : ('at_risk' as const),
              label: truncateLabel(n.label, 140),
            },
          ]
        : [],
    )
    .slice(0, 6);

  const masteredHighlights = graph.nodes
    .flatMap((n) =>
      n.mastery_state === 'mastered' &&
      n.skill !== null &&
      (n.kind === 'criterion' || n.kind === 'goal' || n.kind === 'skill')
        ? [
            {
              skill: n.skill,
              label: truncateLabel(n.label, 120),
            },
          ]
        : [],
    )
    .slice(0, 4);

  const snapshot: KnowledgeGraphAiSnapshot = {
    skill_summary: skillSummary,
    weak_criteria: weakCriteria,
    recurring_errors: recurringErrors,
    at_risk_fsrs_topics: atRiskFsrsTopics,
    mastered_highlights: masteredHighlights,
  };

  // Guarantee compact budget <= MAX_AI_SNAPSHOT_CHARS
  while (JSON.stringify(snapshot).length > MAX_AI_SNAPSHOT_CHARS) {
    if (snapshot.at_risk_fsrs_topics.length > 2) {
      snapshot.at_risk_fsrs_topics.pop();
    } else if (snapshot.recurring_errors.length > 2) {
      snapshot.recurring_errors.pop();
    } else if (snapshot.weak_criteria.length > 2) {
      snapshot.weak_criteria.pop();
    } else if (snapshot.mastered_highlights.length > 1) {
      snapshot.mastered_highlights.pop();
    } else {
      break;
    }
  }

  return snapshot;
}
