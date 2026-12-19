import type { Recommendation } from './placement-evidence.policy';
import type { AiSectionKey } from '../../first-conversation/ai-assessment.types';
import type { DeepPartNumber } from '../../first-conversation/deep-assessment.types';
import {
  SKILLS,
  mapGeneralScoreToCefr,
  mapIeltsBandToCefr,
  type Skill,
} from '../../learning/learning.public';
import {
  CEFR_BAND_RANK,
  cefrBandFromRank,
  type CefrBand,
  type KgSeedNode,
  type LearnerEvidenceInput,
  type LearnerGapProfile,
  type LearnerGoalSynthesis,
  type LearnerPriorityGap,
  type LessonErrorSignal,
  type PceErrorCategory,
  type Stage4ErrorFocus,
  type Stage6SkillDelta,
} from './pce.types';

const CEFR_BASE_SCORE: Readonly<Record<CefrBand, number>> = {
  A1: 25,
  A2: 42,
  B1: 57,
  B2: 72,
  C1: 84,
  C2: 94,
};

interface DeepPartTopicMeta {
  skill: Skill;
  topic: string;
  category: string;
  label: string;
  strengthLabel: string;
}

const DEEP_PART_TOPIC_META: Readonly<Record<DeepPartNumber, DeepPartTopicMeta>> = {
  1: {
    skill: 'listening',
    topic: 'listening_photo_description',
    category: 'comprehension',
    label: 'Part 1 · Nghe mô tả tranh (động từ hành động & giới từ vị trí)',
    strengthLabel: 'Nghe mô tả tranh (Part 1)',
  },
  2: {
    skill: 'listening',
    topic: 'listening_question_response',
    category: 'comprehension',
    label: 'Part 2 · Nghe hỏi – đáp (phản xạ Wh- & câu trả lời gián tiếp)',
    strengthLabel: 'Nghe phản xạ hỏi – đáp (Part 2)',
  },
  3: {
    skill: 'listening',
    topic: 'listening_short_conversations',
    category: 'comprehension',
    label: 'Part 3 · Nghe hội thoại ngắn (lý do & hành động tiếp theo)',
    strengthLabel: 'Nghe hội thoại ngắn (Part 3)',
  },
  4: {
    skill: 'listening',
    topic: 'listening_short_talks',
    category: 'comprehension',
    label: 'Part 4 · Nghe bài nói ngắn (thông báo & thông tin điều kiện)',
    strengthLabel: 'Nghe bài nói ngắn (Part 4)',
  },
  5: {
    skill: 'reading',
    topic: 'reading_grammar_collocations',
    category: 'grammar',
    label: 'Part 5 · Ngữ pháp lõi (từ loại, thì động từ & collocation)',
    strengthLabel: 'Ngữ pháp & từ loại (Part 5)',
  },
  6: {
    skill: 'reading',
    topic: 'reading_text_cohesion',
    category: 'coherence',
    label: 'Part 6 · Liên kết đoạn văn & câu nối ngữ cảnh email/thông báo',
    strengthLabel: 'Liên kết đoạn văn (Part 6)',
  },
  7: {
    skill: 'reading',
    topic: 'reading_comprehension_cross_doc',
    category: 'comprehension',
    label: 'Part 7 · Đọc hiểu văn bản đơn & kép (suy luận và đối chiếu dẫn chứng)',
    strengthLabel: 'Đọc hiểu suy luận (Part 7)',
  },
};

const SKILL_LABEL_VI: Readonly<Record<Skill, string>> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};

const GOAL_LABEL_VI: Readonly<Record<string, string>> = {
  general_english: 'Tiếng Anh giao tiếp',
  communication: 'Tiếng Anh giao tiếp',
  daily_communication: 'Tiếng Anh giao tiếp',
  explore: 'Tiếng Anh giao tiếp',
  work: 'Tiếng Anh công việc',
  career: 'Tiếng Anh công việc',
  business: 'Tiếng Anh công việc',
  business_english: 'Tiếng Anh công việc',
  study: 'Tiếng Anh học thuật',
  academic: 'Tiếng Anh học thuật',
  ielts: 'luyện thi IELTS',
  toeic: 'luyện thi TOEIC',
  toefl: 'luyện thi TOEFL',
  exam: 'luyện thi chứng chỉ',
  exam_prep: 'luyện thi chứng chỉ',
  study_abroad: 'du học',
  travel: 'du lịch',
  interview: 'phỏng vấn',
  work_interview: 'phỏng vấn công việc',
};

export function formatGoalLabelVi(rawGoal: string | null | undefined): string {
  const trimmed = rawGoal?.trim() ?? '';
  if (!trimmed) return 'Tiếng Anh giao tiếp';
  const normalized = trimmed.toLowerCase();
  const mapped = GOAL_LABEL_VI[normalized];
  if (mapped) return mapped;
  if (/^[a-z0-9_]+$/i.test(trimmed)) {
    return 'Tiếng Anh giao tiếp';
  }
  return trimmed;
}

const SEVERITY_ORDER: Readonly<Record<LearnerPriorityGap['severity'], number>> = {
  high: 0,
  medium: 1,
  low: 2,
};

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function clampToCefrBand(raw: string): CefrBand {
  switch (raw.toUpperCase()) {
    case 'A1':
    case 'PRE-A1':
      return 'A1';
    case 'A2':
      return 'A2';
    case 'B1':
      return 'B1';
    case 'B2':
      return 'B2';
    case 'C1':
      return 'C1';
    case 'C2':
      return 'C2';
    default:
      return 'A2';
  }
}

export function scoreToCefrBand(score: number): CefrBand {
  return clampToCefrBand(mapGeneralScoreToCefr(clampScore(score)));
}

function parseCefrFromCertificate(certificate: string | null | undefined): CefrBand | null {
  if (!certificate) return null;
  const trimmed = certificate.trim();
  if (!trimmed) return null;

  const ieltsMatch = /\bielts\b[^0-9]{0,24}(\d(?:\.\d)?)/i.exec(trimmed);
  if (ieltsMatch?.[1]) {
    const band = Number.parseFloat(ieltsMatch[1]);
    if (Number.isFinite(band) && band >= 1 && band <= 9) {
      return clampToCefrBand(mapIeltsBandToCefr(band));
    }
  }

  const toeicMatch = /\btoeic\b[^0-9]{0,24}(\d{3,4})/i.exec(trimmed);
  if (toeicMatch?.[1]) {
    const score = Number.parseInt(toeicMatch[1], 10);
    if (Number.isFinite(score)) {
      if (score >= 945) return 'C1';
      if (score >= 785) return 'B2';
      if (score >= 550) return 'B1';
      if (score >= 225) return 'A2';
      return 'A1';
    }
  }

  const cefrMatch = /\b(A1|A2|B1|B2|C1|C2)\b/i.exec(trimmed);
  if (cefrMatch?.[1]) {
    return clampToCefrBand(cefrMatch[1]);
  }

  return null;
}

function defaultSkillForErrorCategory(
  category: NonNullable<LearnerEvidenceInput['kg_errors']>[number]['category'],
): Skill {
  switch (category) {
    case 'pronunciation':
    case 'fluency':
      return 'speaking';
    case 'comprehension':
      return 'listening';
    case 'coherence':
    case 'grammar':
    case 'vocabulary':
      return 'writing';
  }
}

function slugifyKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

function masteryStateForScore(score: number): KgSeedNode['mastery_state'] {
  if (score >= 75) return 'mastered';
  if (score < 60) return 'weak';
  return 'in_progress';
}

function computeSpeakingScoreFromQuickCheck(
  speaking: NonNullable<NonNullable<LearnerEvidenceInput['quick_check']>['speaking_result']>,
): number {
  const signalScore = (signal: 'observed' | 'needs_practice' | 'insufficient'): number => {
    if (signal === 'observed') return 78;
    if (signal === 'needs_practice') return 42;
    return 28;
  };
  const { task, organization, intelligibility } = speaking.criteria;
  return clampScore(
    (signalScore(task) + signalScore(organization) + signalScore(intelligibility)) / 3,
  );
}

const UNMEASURED_FOCUS_BASELINE = 50;
const MIN_STRENGTH_SCORE = 60;
const VI_SUMMARY_CONNECTORS = new Set([
  'và',
  'là',
  'của',
  'cho',
  'với',
  'trong',
  'các',
  'một',
  'để',
  'từ',
  'về',
  'ở',
  'khi',
  'theo',
  'trên',
]);

function extractVietnameseContentTokens(phrase: string): Set<string> {
  const tokens = phrase
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !VI_SUMMARY_CONNECTORS.has(t));
  return new Set(tokens);
}

function tokenOverlapRatio(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const tok of a) {
    if (b.has(tok)) shared += 1;
  }
  return shared / Math.min(a.size, b.size);
}

function normalizeVietnamesePhrase(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function deduplicateVietnameseSummary(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const sentences = trimmed
    .split(/(?<=[.!?])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length <= 1) return trimmed;

  const kept: Array<{ raw: string; norm: string; tokens: Set<string> }> = [];
  for (const sentence of sentences) {
    const norm = normalizeVietnamesePhrase(sentence);
    if (!norm) continue;
    const tokens = extractVietnameseContentTokens(sentence);
    const isDuplicate = kept.some((prev) => {
      if (prev.norm === norm || prev.norm.includes(norm) || norm.includes(prev.norm)) {
        return true;
      }
      return (
        tokens.size >= 4 && prev.tokens.size >= 4 && tokenOverlapRatio(tokens, prev.tokens) >= 0.6
      );
    });
    if (!isDuplicate) {
      kept.push({ raw: sentence, norm, tokens });
    }
  }
  return kept.map((entry) => entry.raw).join(' ');
}

function selectDistinctGapLabels(gaps: readonly LearnerPriorityGap[], limit: number): string[] {
  const kept: Array<{ raw: string; norm: string; tokens: Set<string> }> = [];
  for (const gap of gaps) {
    if (kept.length >= limit) break;
    const raw = gap.label.trim();
    const norm = normalizeVietnamesePhrase(raw);
    if (!raw || !norm) continue;
    const tokens = extractVietnameseContentTokens(raw);
    const isDuplicate = kept.some(
      (prev) =>
        prev.norm === norm ||
        prev.norm.includes(norm) ||
        norm.includes(prev.norm) ||
        (tokens.size >= 3 &&
          prev.tokens.size >= 3 &&
          tokenOverlapRatio(tokens, prev.tokens) >= 0.65),
    );
    if (!isDuplicate) {
      kept.push({ raw, norm, tokens });
    }
  }
  return kept.map((entry) => entry.raw);
}

function deriveFocusSkills(
  interview: LearnerEvidenceInput['interview'],
  skillScores: Readonly<Record<Skill, number | null>>,
): Skill[] {
  const weights: Record<Skill, number> = {
    listening: 100 - (skillScores.listening ?? UNMEASURED_FOCUS_BASELINE),
    speaking: 100 - (skillScores.speaking ?? UNMEASURED_FOCUS_BASELINE),
    reading: 100 - (skillScores.reading ?? UNMEASURED_FOCUS_BASELINE),
    writing: 100 - (skillScores.writing ?? UNMEASURED_FOCUS_BASELINE),
  };

  const goal = interview?.goal ?? null;
  if (goal === 'communication' || goal === 'travel') {
    weights.speaking += 18;
    weights.listening += 14;
  } else if (goal === 'work') {
    weights.speaking += 12;
    weights.writing += 10;
    weights.reading += 8;
  } else if (goal === 'study' || goal === 'ielts') {
    weights.reading += 12;
    weights.writing += 12;
    weights.listening += 8;
  }

  const scenario = interview?.scenario_choice ?? null;
  if (scenario === 'work_email' || scenario === 'ielts_writing') weights.writing += 18;
  if (scenario === 'study_materials' || scenario === 'ielts_reading') weights.reading += 18;
  if (scenario === 'ielts_listening') weights.listening += 18;
  if (
    scenario === 'work_interview' ||
    scenario === 'work_meeting' ||
    scenario === 'work_presentation' ||
    scenario === 'ielts_speaking' ||
    scenario === 'communication_small_talk'
  ) {
    weights.speaking += 16;
  }

  const barrier = interview?.barrier ?? null;
  if (barrier === 'finding_words' || barrier === 'confidence') weights.speaking += 15;
  if (barrier === 'listening') weights.listening += 18;
  if (barrier === 'organizing') {
    weights.writing += 14;
    weights.speaking += 10;
  }

  return [...SKILLS].sort((a, b) => weights[b] - weights[a] || a.localeCompare(b));
}

function buildGoalSynthesis(
  interview: LearnerEvidenceInput['interview'],
  skillScores: Readonly<Record<Skill, number | null>>,
): LearnerGoalSynthesis {
  const cap = interview?.capacity;
  const knownDays =
    cap && cap.mode === 'known' && typeof cap.days === 'number' && cap.days > 0
      ? Math.max(1, Math.min(7, Math.round(cap.days)))
      : 3;
  const knownMinutes =
    cap && cap.mode === 'known' && typeof cap.minutes === 'number' && cap.minutes >= 5
      ? Math.max(5, Math.min(180, Math.round(cap.minutes)))
      : 45;
  const weeklyMinutes = Math.max(5, Math.min(1680, knownDays * knownMinutes));
  const scenarioText = interview?.scenario?.trim() || null;

  return {
    primary_goal: interview?.goal ?? 'general_english',
    focus_skills: deriveFocusSkills(interview, skillScores),
    weekly_minutes: weeklyMinutes,
    weekly_days: knownDays,
    session_minutes: knownMinutes,
    barrier: interview?.barrier ?? null,
    deadline: interview?.deadline ?? null,
    scenario_summary: scenarioText ? scenarioText.slice(0, 300) : null,
  };
}

/**
 * Pure domain policy unifying Deep 7-Part breakdown, Quick Check signals, Policy Skip level,
 * onboarding interview context, and Knowledge Graph error items into a normalized LearnerGapProfile.
 */
export function analyzeLearnerGaps(
  input: LearnerEvidenceInput,
  placement?: Recommendation,
): LearnerGapProfile {
  const interview = input.interview ?? null;
  const deep = input.deep_diagnostic ?? null;
  const aiEval = input.ai_evaluation ?? null;
  const quick = input.quick_check ?? null;
  const skip = input.policy_skip ?? null;
  const barrier = interview?.barrier ?? null;

  const skillScores: Record<Skill, number | null> = {
    listening: null,
    speaking: null,
    reading: null,
    writing: null,
  };

  let entryCefr: CefrBand = 'A2';
  let confidence: LearnerGapProfile['confidence'] = 'low';
  const measuredSkills = new Set<Skill>();
  const strengths: string[] = [];
  const gaps: LearnerPriorityGap[] = [];
  const leafSeedNodes: KgSeedNode[] = [];

  // 1. Primary diagnostic mode scoring (only record directly measured skills; never fabricate unmeasured scores)
  if ((input.assessment_mode === 'ai_unique' || Boolean(aiEval)) && aiEval) {
    entryCefr = aiEval.indicative_band;
    confidence = aiEval.writing.status === 'scored' ? 'high' : 'moderate';
    const isV2Scores =
      aiEval.skill_scores.cloze !== undefined &&
      aiEval.skill_scores.reading_single !== undefined &&
      aiEval.skill_scores.reading_double !== undefined;
    const readingComposite = isV2Scores
      ? clampScore(
          Math.round(
            aiEval.skill_scores.grammar_vocab * 0.2 +
              (aiEval.skill_scores.cloze ?? 0) * 0.2 +
              (aiEval.skill_scores.reading_single ?? 0) * 0.35 +
              (aiEval.skill_scores.reading_double ?? 0) * 0.25,
          ),
        )
      : clampScore(
          Math.round(aiEval.skill_scores.reading * 0.6 + aiEval.skill_scores.grammar_vocab * 0.4),
        );
    measuredSkills.add('reading');
    skillScores.reading = readingComposite;

    if (aiEval.writing.status === 'scored' && aiEval.writing.score !== null) {
      measuredSkills.add('writing');
      skillScores.writing = clampScore(aiEval.writing.score);
    }
    if (quick?.speaking_result) {
      measuredSkills.add('speaking');
      skillScores.speaking = computeSpeakingScoreFromQuickCheck(quick.speaking_result);
    }

    for (const s of aiEval.strengths_vi.slice(0, 3)) {
      strengths.push(s);
    }

    const sectionSkillMap: Readonly<
      Record<AiSectionKey, { skill: Skill; topic: string; category: string }>
    > = {
      grammar_vocab: {
        skill: 'reading',
        topic: 'reading_grammar_collocations',
        category: 'grammar',
      },
      cloze: {
        skill: 'reading',
        topic: 'reading_text_cohesion',
        category: 'coherence',
      },
      reading_single: {
        skill: 'reading',
        topic: 'reading_single_comprehension',
        category: 'comprehension',
      },
      reading_double: {
        skill: 'reading',
        topic: 'reading_comprehension_cross_doc',
        category: 'comprehension',
      },
      reading: {
        skill: 'reading',
        topic: 'reading_comprehension_cross_doc',
        category: 'comprehension',
      },
      pragmatics: {
        skill: 'speaking',
        topic: 'speaking_task_response',
        category: 'fluency',
      },
    };

    for (const sec of aiEval.section_breakdown) {
      if (placement && sec.section === 'pragmatics') continue;
      const meta = sectionSkillMap[sec.section];
      if (!meta) continue;
      if (sec.percent < 75) {
        const severity: LearnerPriorityGap['severity'] = sec.percent < 50 ? 'high' : 'medium';
        gaps.push({
          id: `ai_section_${sec.section}`,
          skill: meta.skill,
          topic: meta.topic,
          label: `${sec.label} (${sec.correct}/${sec.total})`,
          severity,
          score: clampScore(sec.percent),
          source: 'ai_placement',
        });
        leafSeedNodes.push({
          node_key: `seed:ai:${sec.section}`,
          skill: meta.skill,
          category: meta.category,
          label: sec.label,
          mastery_state: sec.percent < 60 ? 'weak' : 'in_progress',
          mastery_score: clampScore(sec.percent),
          priority: severity === 'high' ? 1 : 2,
          evidence_source: 'ai_placement',
        });
      } else {
        leafSeedNodes.push({
          node_key: `seed:ai:${sec.section}`,
          skill: meta.skill,
          category: meta.category,
          label: sec.label,
          mastery_state: 'mastered',
          mastery_score: clampScore(sec.percent),
          priority: 8,
          evidence_source: 'ai_placement',
        });
      }
    }

    if (aiEval.writing.status === 'scored' && aiEval.writing.score !== null) {
      if (aiEval.writing.score < 70) {
        gaps.push({
          id: 'ai_writing_expression',
          skill: 'writing',
          topic: 'discourse_organization',
          label: `Viết tiếng Anh (${aiEval.writing.score}/100)`,
          severity: aiEval.writing.score < 50 ? 'high' : 'medium',
          score: clampScore(aiEval.writing.score),
          source: 'ai_placement',
        });
      }
      leafSeedNodes.push({
        node_key: 'seed:ai:writing',
        skill: 'writing',
        category: 'coherence',
        label: 'Viết phản hồi & lập luận bằng tiếng Anh',
        mastery_state: masteryStateForScore(aiEval.writing.score),
        mastery_score: clampScore(aiEval.writing.score),
        priority: aiEval.writing.score < 60 ? 1 : 3,
        evidence_source: 'ai_placement',
      });
    }

    if (aiEval.writing.tasks && aiEval.writing.tasks.length > 0) {
      for (const task of aiEval.writing.tasks) {
        if (task.status !== 'scored' || task.score === null) continue;
        const isTask1 = task.task_id === 'task1';
        const topic = isTask1 ? 'work_email' : 'discourse_organization';
        const label = isTask1
          ? `Viết phản hồi tình huống · Task 1 (${task.score}/100)`
          : `Viết đoạn nêu quan điểm · Task 2 (${task.score}/100)`;
        if (task.score < 70) {
          gaps.push({
            id: `ai_writing_${task.task_id}`,
            skill: 'writing',
            topic,
            label,
            severity: task.score < 50 ? 'high' : 'medium',
            score: clampScore(task.score),
            source: 'ai_placement',
          });
        }
        leafSeedNodes.push({
          node_key: `seed:ai:writing_${task.task_id}`,
          skill: 'writing',
          category: isTask1 ? 'vocabulary' : 'coherence',
          label: isTask1 ? 'Viết email & thông báo tình huống' : 'Lập luận & bố cục đoạn văn',
          mastery_state: masteryStateForScore(task.score),
          mastery_score: clampScore(task.score),
          priority: task.score < 60 ? 1 : 4,
          evidence_source: 'ai_placement',
        });
      }
    }
  } else if (input.assessment_mode === 'full' && deep) {
    entryCefr = deep.indicative_band;
    confidence = 'high';
    if (deep.listening_total > 0) {
      measuredSkills.add('listening');
      skillScores.listening = clampScore(
        Math.round((deep.listening_correct / deep.listening_total) * 100),
      );
    }
    if (deep.reading_total > 0) {
      measuredSkills.add('reading');
      skillScores.reading = clampScore(
        Math.round((deep.reading_correct / deep.reading_total) * 100),
      );
    }
    if (quick?.speaking_result) {
      measuredSkills.add('speaking');
      skillScores.speaking = computeSpeakingScoreFromQuickCheck(quick.speaking_result);
    }

    const priorityPartSet = new Set<DeepPartNumber>(deep.priority_gaps);
    const strengthPartSet = new Set<DeepPartNumber>(deep.strengths);

    for (const partRow of deep.part_breakdown) {
      if (partRow.total <= 0) continue;
      const meta = DEEP_PART_TOPIC_META[partRow.part];
      const isPriorityGap = priorityPartSet.has(partRow.part) || partRow.percent < 65;
      const isStrength = strengthPartSet.has(partRow.part) || partRow.percent >= 80;

      if (isPriorityGap) {
        const severity: LearnerPriorityGap['severity'] =
          partRow.percent < 45 || priorityPartSet.has(partRow.part)
            ? partRow.percent < 55
              ? 'high'
              : 'medium'
            : 'low';
        gaps.push({
          id: `deep_part_${partRow.part}`,
          skill: meta.skill,
          topic: meta.topic,
          label: meta.label,
          severity,
          score: clampScore(partRow.percent),
          source: 'deep_7part',
        });
        leafSeedNodes.push({
          node_key: `seed:deep:part_${partRow.part}`,
          skill: meta.skill,
          category: meta.category,
          label: meta.label,
          mastery_state: partRow.percent < 60 ? 'weak' : 'in_progress',
          mastery_score: clampScore(partRow.percent),
          priority: severity === 'high' ? 1 : severity === 'medium' ? 2 : 3,
          evidence_source: 'deep_7part',
        });
      } else if (isStrength) {
        strengths.push(`${meta.strengthLabel} (${partRow.percent}%)`);
        leafSeedNodes.push({
          node_key: `seed:deep:part_${partRow.part}`,
          skill: meta.skill,
          category: meta.category,
          label: meta.strengthLabel,
          mastery_state: 'mastered',
          mastery_score: clampScore(partRow.percent),
          priority: 8,
          evidence_source: 'deep_7part',
        });
      }
    }

    for (const cefrRow of deep.cefr_breakdown) {
      if (cefrRow.total <= 0) continue;
      if (cefrRow.band === 'A1_A2' && cefrRow.percent < 60) {
        gaps.push({
          id: 'deep_cefr_foundation',
          skill:
            (skillScores.reading ?? UNMEASURED_FOCUS_BASELINE) <=
            (skillScores.listening ?? UNMEASURED_FOCUS_BASELINE)
              ? 'reading'
              : 'listening',
          topic: 'cefr_a1_a2_foundation',
          label: 'Củng cố nền tảng từ vựng & cấu trúc câu cốt lõi A1–A2',
          severity: 'high',
          score: clampScore(cefrRow.percent),
          source: 'deep_7part',
        });
      }
    }
  } else if (input.assessment_mode === 'quick' && quick) {
    confidence = 'moderate';
    const listeningRes = quick.listening_result ?? null;
    const speakingRes = quick.speaking_result ?? null;
    const measuredQuickScores: number[] = [];
    if (listeningRes) {
      measuredSkills.add('listening');
      const listeningScore = clampScore(((listeningRes.gist + listeningRes.details) / 4) * 100);
      skillScores.listening = listeningScore;
      measuredQuickScores.push(listeningScore);
    }
    if (speakingRes) {
      measuredSkills.add('speaking');
      const speakingScore = computeSpeakingScoreFromQuickCheck(speakingRes);
      skillScores.speaking = speakingScore;
      measuredQuickScores.push(speakingScore);
    }
    const anchor =
      measuredQuickScores.length > 0
        ? Math.round(
            measuredQuickScores.reduce((sum, score) => sum + score, 0) / measuredQuickScores.length,
          )
        : CEFR_BASE_SCORE.A2;
    entryCefr = scoreToCefrBand(anchor);

    if (listeningRes) {
      if (listeningRes.gist < 2) {
        gaps.push({
          id: 'quick_listening_gist',
          skill: 'listening',
          topic: 'listening_gist_comprehension',
          label: 'Nghe nắm ý chính hội thoại ngắn',
          severity: listeningRes.gist === 0 ? 'high' : 'medium',
          score: listeningRes.gist * 50,
          source: 'quick_check',
        });
      } else {
        strengths.push('Nghe nắm ý chính hội thoại (Kiểm tra nhanh)');
      }
      if (listeningRes.details < 2) {
        gaps.push({
          id: 'quick_listening_details',
          skill: 'listening',
          topic: 'listening_key_details',
          label: 'Nghe bắt chi tiết thời gian, số liệu và điều kiện',
          severity: listeningRes.details === 0 ? 'high' : 'medium',
          score: listeningRes.details * 50,
          source: 'quick_check',
        });
      } else {
        strengths.push('Nghe bắt thông tin chi tiết (Kiểm tra nhanh)');
      }
    }

    if (speakingRes) {
      const criterionMeta: ReadonlyArray<{
        key: 'task' | 'organization' | 'intelligibility';
        topic: string;
        category: string;
        label: string;
        strengthLabel: string;
      }> = [
        {
          key: 'task',
          topic: 'speaking_task_response',
          category: 'fluency',
          label: 'Trả lời trực tiếp và bám sát trọng tâm câu hỏi nói',
          strengthLabel: 'Phản hồi nói đúng trọng tâm',
        },
        {
          key: 'organization',
          topic: 'speaking_idea_organization',
          category: 'coherence',
          label: 'Sắp xếp ý nói theo khung Ý chính → Ví dụ → Kết luận',
          strengthLabel: 'Bố cục trình bày ý nói rõ ràng',
        },
        {
          key: 'intelligibility',
          topic: 'speaking_pronunciation_clarity',
          category: 'pronunciation',
          label: 'Cải thiện độ rõ phát âm, trọng âm và ngắt nghỉ cụm câu',
          strengthLabel: 'Độ rõ ràng khi phát âm',
        },
      ];
      for (const meta of criterionMeta) {
        const val = speakingRes.criteria[meta.key];
        if (val === 'observed') {
          strengths.push(meta.strengthLabel);
          leafSeedNodes.push({
            node_key: `seed:quick:${meta.topic}`,
            skill: 'speaking',
            category: meta.category,
            label: meta.strengthLabel,
            mastery_state: 'mastered',
            mastery_score: 78,
            priority: 8,
            evidence_source: 'quick_check',
          });
        } else {
          const score = val === 'needs_practice' ? 42 : 28;
          gaps.push({
            id: `quick_${meta.topic}`,
            skill: 'speaking',
            topic: meta.topic,
            label: meta.label,
            severity: val === 'insufficient' ? 'high' : 'medium',
            score,
            source: 'quick_check',
          });
          leafSeedNodes.push({
            node_key: `seed:quick:${meta.topic}`,
            skill: 'speaking',
            category: meta.category,
            label: meta.label,
            mastery_state: 'weak',
            mastery_score: score,
            priority: val === 'insufficient' ? 1 : 2,
            evidence_source: 'quick_check',
          });
        }
      }
    }
  } else {
    // Policy skip (or fallback when diagnostic payload is omitted)
    const fromDeclaredCefr = skip?.declared_cefr ?? null;
    const fromDeclaredIelts =
      typeof skip?.declared_ielts_band === 'number'
        ? clampToCefrBand(mapIeltsBandToCefr(skip.declared_ielts_band))
        : null;
    const fromCertificate = parseCefrFromCertificate(skip?.declared_certificate);

    entryCefr = fromDeclaredCefr ?? fromDeclaredIelts ?? fromCertificate ?? 'A2';
    confidence =
      fromDeclaredCefr || fromDeclaredIelts || fromCertificate || skip?.skip_reason
        ? 'moderate'
        : 'low';

    if (fromDeclaredCefr || fromDeclaredIelts || fromCertificate) {
      strengths.push(
        `Nền tảng đầu vào ước tính ${entryCefr} (${skip?.declared_certificate ?? 'kê khai theo chính sách'})`,
      );
    }
  }

  // 2. Blend existing explicit skill scores & recent exam history
  if (input.existing_skill_scores) {
    for (const skill of SKILLS) {
      const existing = input.existing_skill_scores[skill];
      if (typeof existing === 'number' && Number.isFinite(existing)) {
        measuredSkills.add(skill);
        const current = skillScores[skill];
        skillScores[skill] =
          current === null ? clampScore(existing) : clampScore(existing * 0.7 + current * 0.3);
      }
    }
  }

  if (input.recent_exam_scores && input.recent_exam_scores.length > 0) {
    const sums: Partial<Record<Skill, { sum: number; count: number }>> = {};
    for (const item of input.recent_exam_scores) {
      const acc = sums[item.skill] ?? { sum: 0, count: 0 };
      acc.sum += item.percent;
      acc.count += 1;
      sums[item.skill] = acc;
    }
    for (const skill of SKILLS) {
      const acc = sums[skill];
      if (acc && acc.count > 0) {
        measuredSkills.add(skill);
        const avg = acc.sum / acc.count;
        const current = skillScores[skill];
        skillScores[skill] =
          current === null ? clampScore(avg) : clampScore(current * 0.65 + avg * 0.35);
        if (avg < 60) {
          gaps.push({
            id: `exam_history_${skill}`,
            skill,
            topic: `exam_remediation_${skill}`,
            label: `Củng cố kỹ năng ${SKILL_LABEL_VI[skill]} từ kết quả bài kiểm tra gần nhất`,
            severity: avg < 45 ? 'high' : 'medium',
            score: clampScore(avg),
            source: 'exam_history',
          });
        }
      }
    }
  }

  // 3. Merge interview barrier into gaps & seed nodes
  const speakingScoreForGap = skillScores.speaking ?? UNMEASURED_FOCUS_BASELINE;
  const listeningScoreForGap = skillScores.listening ?? UNMEASURED_FOCUS_BASELINE;
  const writingScoreForGap = skillScores.writing ?? UNMEASURED_FOCUS_BASELINE;
  if (barrier === 'finding_words') {
    gaps.push({
      id: 'barrier_finding_words',
      skill: 'speaking',
      topic: 'lexical_retrieval_speaking',
      label: 'Phản xạ gọi từ vựng & diễn đạt thay thế khi nói',
      severity: 'medium',
      score: speakingScoreForGap,
      source: 'interview_barrier',
    });
    leafSeedNodes.push({
      node_key: 'seed:barrier:finding_words',
      skill: 'speaking',
      category: 'vocabulary',
      label: 'Phản xạ gọi từ vựng khi nói',
      mastery_state: 'weak',
      mastery_score: speakingScoreForGap,
      priority: 2,
      evidence_source: 'interview_barrier',
    });
  } else if (barrier === 'confidence') {
    gaps.push({
      id: 'barrier_confidence',
      skill: 'speaking',
      topic: 'speaking_fluency_confidence',
      label: 'Tự tin phản xạ giao tiếp trong buổi học 1-1',
      severity: 'medium',
      score: speakingScoreForGap,
      source: 'interview_barrier',
    });
    leafSeedNodes.push({
      node_key: 'seed:barrier:confidence',
      skill: 'speaking',
      category: 'fluency',
      label: 'Tự tin phản xạ giao tiếp 1-1',
      mastery_state: 'weak',
      mastery_score: speakingScoreForGap,
      priority: 2,
      evidence_source: 'interview_barrier',
    });
  } else if (barrier === 'listening') {
    gaps.push({
      id: 'barrier_listening',
      skill: 'listening',
      topic: 'listening_natural_speed',
      label: 'Nghe hiểu tốc độ tự nhiên và nối âm trong hội thoại',
      severity: 'medium',
      score: listeningScoreForGap,
      source: 'interview_barrier',
    });
    leafSeedNodes.push({
      node_key: 'seed:barrier:listening',
      skill: 'listening',
      category: 'comprehension',
      label: 'Nghe tốc độ tự nhiên & nối âm',
      mastery_state: 'weak',
      mastery_score: listeningScoreForGap,
      priority: 2,
      evidence_source: 'interview_barrier',
    });
  } else if (barrier === 'organizing') {
    gaps.push({
      id: 'barrier_organizing',
      skill: 'writing',
      topic: 'discourse_organization',
      label: 'Sắp xếp bố cục đoạn văn và lập luận mạch lạc',
      severity: 'medium',
      score: writingScoreForGap,
      source: 'interview_barrier',
    });
    leafSeedNodes.push({
      node_key: 'seed:barrier:organizing',
      skill: 'writing',
      category: 'coherence',
      label: 'Cấu trúc hóa ý tưởng mạch lạc',
      mastery_state: 'weak',
      mastery_score: writingScoreForGap,
      priority: 2,
      evidence_source: 'interview_barrier',
    });
  }

  // 4. Merge KG recurring errors & FSRS retention risk
  if (input.kg_errors && input.kg_errors.length > 0) {
    const errorPenaltyBySkill: Record<Skill, number> = {
      listening: 0,
      speaking: 0,
      reading: 0,
      writing: 0,
    };
    for (const [idx, err] of input.kg_errors.entries()) {
      const skill = err.skill ?? defaultSkillForErrorCategory(err.category);
      const count = err.count ?? 1;
      errorPenaltyBySkill[skill] = Math.min(
        18,
        errorPenaltyBySkill[skill] + Math.min(4, count) * 3,
      );
      const severity: LearnerPriorityGap['severity'] =
        err.severity ?? (count >= 3 ? 'high' : count >= 2 ? 'medium' : 'low');
      const slug = slugifyKey(err.pattern) || `error_${idx + 1}`;
      const baseSkillScore = skillScores[skill] ?? UNMEASURED_FOCUS_BASELINE;
      gaps.push({
        id: `kg_err_${slug}`,
        skill,
        topic: err.pattern.trim(),
        label: `Khắc phục lỗi lặp (${err.category}): ${err.pattern.trim()}`,
        severity,
        score: clampScore(Math.max(20, baseSkillScore - count * 8)),
        source: 'kg_error',
      });
      leafSeedNodes.push({
        node_key: `seed:kg:${slug}`,
        skill,
        category: err.category,
        label: err.pattern.trim().slice(0, 200),
        mastery_state: 'weak',
        mastery_score: clampScore(Math.max(20, baseSkillScore - count * 8)),
        priority: severity === 'high' ? 0 : 1,
        evidence_source: 'kg_error',
      });
    }
    for (const skill of SKILLS) {
      const current = skillScores[skill];
      if (current !== null && errorPenaltyBySkill[skill] > 0) {
        skillScores[skill] = clampScore(current - errorPenaltyBySkill[skill]);
      }
    }
  }

  if (input.fsrs_summary) {
    const riskCount = (input.fsrs_summary.at_risk_count ?? 0) + (input.fsrs_summary.due_count ?? 0);
    if (riskCount > 0) {
      const penalty = Math.min(6, Math.ceil(riskCount / 3));
      for (const skill of SKILLS) {
        const current = skillScores[skill];
        if (current !== null) {
          skillScores[skill] = clampScore(current - penalty);
        }
      }
    }
    for (const topic of input.fsrs_summary.weak_topics ?? []) {
      const slug = slugifyKey(topic);
      if (!slug) continue;
      leafSeedNodes.push({
        node_key: `seed:fsrs:${slug}`,
        skill: 'reading',
        category: 'vocabulary',
        label: topic,
        mastery_state: 'weak',
        mastery_score: 45,
        priority: 2,
        evidence_source: 'fsrs_review',
      });
    }
  }

  // Ensure policy_skip or minimal inputs always have at least one constructive starter gap
  if (gaps.length === 0) {
    const goalFocus = deriveFocusSkills(interview, skillScores)[0] ?? 'speaking';
    const goalKey = interview?.goal?.trim().toLowerCase() || 'general_english';
    const goalLabelVi = formatGoalLabelVi(goalKey);
    const starterSeverity: LearnerPriorityGap['severity'] =
      CEFR_BAND_RANK[entryCefr] >= 5 ? 'low' : 'medium';
    gaps.push({
      id: `starter_${goalFocus}_${goalKey}`,
      skill: goalFocus,
      topic: `${goalKey}_${goalFocus}_calibration`,
      label: `Hiệu chỉnh kỹ năng ${SKILL_LABEL_VI[goalFocus]} theo mục tiêu ${goalLabelVi} (${entryCefr})`,
      severity: starterSeverity,
      score: skillScores[goalFocus] ?? UNMEASURED_FOCUS_BASELINE,
      source: 'policy_skip',
    });
  }

  // 5. Compute per-skill CEFR (null for unmeasured skills) and target CEFR
  const skillCefr: Record<Skill, CefrBand | null> = {
    listening: skillScores.listening !== null ? scoreToCefrBand(skillScores.listening) : null,
    speaking: skillScores.speaking !== null ? scoreToCefrBand(skillScores.speaking) : null,
    reading: skillScores.reading !== null ? scoreToCefrBand(skillScores.reading) : null,
    writing: skillScores.writing !== null ? scoreToCefrBand(skillScores.writing) : null,
  };

  const entryRank = CEFR_BAND_RANK[entryCefr];
  let desiredTargetRank = Math.min(6, entryRank + 1);
  if (interview?.target_cefr) {
    desiredTargetRank = Math.max(desiredTargetRank, CEFR_BAND_RANK[interview.target_cefr]);
  } else if (typeof interview?.target_band === 'number') {
    const mapped = clampToCefrBand(mapIeltsBandToCefr(interview.target_band));
    desiredTargetRank = Math.max(desiredTargetRank, CEFR_BAND_RANK[mapped]);
  }
  const targetCefr = cefrBandFromRank(Math.min(6, desiredTargetRank));

  // 6. Deterministic sort of gaps, weak topics, and KG seed nodes
  const sortedGaps = [...gaps].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.score - b.score ||
      a.id.localeCompare(b.id),
  );

  const weakTopicSet = new Set<string>();
  const weakTopics: string[] = [];
  for (const gap of sortedGaps) {
    if (!weakTopicSet.has(gap.topic)) {
      weakTopicSet.add(gap.topic);
      weakTopics.push(gap.topic);
    }
  }
  for (const fsrsTopic of input.fsrs_summary?.weak_topics ?? []) {
    if (!weakTopicSet.has(fsrsTopic)) {
      weakTopicSet.add(fsrsTopic);
      weakTopics.push(fsrsTopic);
    }
  }

  // Always emit 4 skill hub seed nodes + deduplicated leaf seed nodes
  const seedNodeMap = new Map<string, KgSeedNode>();
  for (const skill of SKILLS) {
    const score = skillScores[skill];
    const cefr = skillCefr[skill];
    const state: KgSeedNode['mastery_state'] =
      score === null || (input.assessment_mode === 'policy_skip' && confidence === 'low')
        ? 'unassessed'
        : masteryStateForScore(score);
    seedNodeMap.set(`seed:skill:${skill}`, {
      node_key: `seed:skill:${skill}`,
      skill,
      category: skill,
      label: cefr
        ? `Kỹ năng ${SKILL_LABEL_VI[skill]} (${cefr})`
        : `Kỹ năng ${SKILL_LABEL_VI[skill]} (Chưa đo)`,
      mastery_state: state,
      mastery_score: score ?? 0,
      priority: state === 'weak' ? 1 : state === 'in_progress' ? 4 : 7,
      evidence_source: input.assessment_mode,
    });
  }
  for (const node of leafSeedNodes) {
    if (!seedNodeMap.has(node.node_key)) {
      seedNodeMap.set(node.node_key, node);
    }
  }
  const kgSeedNodes = Array.from(seedNodeMap.values()).sort(
    (a, b) => a.priority - b.priority || a.node_key.localeCompare(b.node_key),
  );

  const goalSynthesis = buildGoalSynthesis(interview, skillScores);

  if (strengths.length === 0) {
    const measuredList = SKILLS.filter((skill) => {
      const score = skillScores[skill];
      return score !== null && score >= MIN_STRENGTH_SCORE;
    });
    const strongestSkill = [...measuredList].sort(
      (a, b) => (skillScores[b] ?? 0) - (skillScores[a] ?? 0) || a.localeCompare(b),
    )[0];
    if (strongestSkill && skillScores[strongestSkill] !== null && skillCefr[strongestSkill]) {
      strengths.push(
        `Kỹ năng nổi trội nhất: ${SKILL_LABEL_VI[strongestSkill]} (${skillScores[strongestSkill]}/100 · ${skillCefr[strongestSkill]})`,
      );
    }
  }

  const modeLabel =
    input.assessment_mode === 'ai_unique'
      ? 'Kiểm tra năng lực đầu vào'
      : input.assessment_mode === 'full'
        ? 'Đánh giá đầu vào Nghe – Đọc (7 phần)'
        : input.assessment_mode === 'quick'
          ? 'Kiểm tra nhanh đầu vào'
          : 'Hồ sơ kê khai đầu vào';
  const topGapLabels = selectDistinctGapLabels(sortedGaps, 2).join('; ');
  const formatSummaryScore = (score: number | null) => (score === null ? 'chưa đo' : String(score));
  const rawEvidenceSummary = [
    `${modeLabel} · Trình độ đầu vào ${entryCefr} → mục tiêu ${targetCefr}.`,
    `Điểm chuẩn hóa (Nghe ${formatSummaryScore(skillScores.listening)}, Nói ${formatSummaryScore(skillScores.speaking)}, Đọc ${formatSummaryScore(skillScores.reading)}, Viết ${formatSummaryScore(skillScores.writing)}).`,
    ...(topGapLabels ? [`Trọng tâm ưu tiên: ${topGapLabels}.`] : []),
  ].join(' ');
  const evidenceSummary = deduplicateVietnameseSummary(rawEvidenceSummary);

  const estimatedSkills = SKILLS.filter((skill) => !measuredSkills.has(skill));

  if (placement) {
    // A workplace task establishes performance on that task, not a CEFR level.
    if (!measuredSkills.has('speaking')) {
      skillScores.speaking = null;
      skillCefr.speaking = null;
    }
    goalSynthesis.focus_skills = [
      placement.skill,
      ...goalSynthesis.focus_skills.filter((s) => s !== placement.skill),
    ];
    weakTopics.unshift(placement.task_id);
  }
  return {
    assessment_mode: input.assessment_mode,
    entry_cefr: entryCefr,
    target_cefr: targetCefr,
    confidence,
    skill_scores: skillScores,
    skill_cefr: skillCefr,
    estimated_skills: estimatedSkills,
    strengths: Array.from(new Set(strengths)),
    priority_gaps: sortedGaps,
    weak_topics: weakTopics,
    kg_seed_nodes: kgSeedNodes,
    goal_synthesis: goalSynthesis,
    evidence_summary: (placement
      ? placement.goal + ' – ' + placement.title + '. ' + evidenceSummary
      : evidenceSummary
    ).slice(0, 800),
  };
}

export interface ExtractRemedialTargetsInput {
  errors: readonly LessonErrorSignal[];
  fallbackGaps?: readonly LearnerPriorityGap[] | undefined;
  entryCefr: CefrBand;
  targetCefr?: CefrBand | undefined;
  maxTargets?: number | undefined;
}

export interface RemedialTargetItem {
  id: string;
  skill: Skill;
  category: PceErrorCategory;
  pattern: string;
  severity: 'high' | 'medium' | 'low';
  count: number;
  notes: string | null;
  source: 'lesson_error' | 'learner_priority_gap';
}

export interface RemedialTargetPlan {
  source: 'lesson_errors' | 'fallback_gaps' | 'empty';
  target_cefr: CefrBand;
  focus_skills: Skill[];
  targets: RemedialTargetItem[];
  error_focus: Stage4ErrorFocus[];
  weak_topics: string[];
}

function normalizeErrorPatternKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function higherSeverity(
  a: RemedialTargetItem['severity'],
  b: RemedialTargetItem['severity'],
): RemedialTargetItem['severity'] {
  return SEVERITY_ORDER[a] <= SEVERITY_ORDER[b] ? a : b;
}

function inferCategoryFromGap(gap: LearnerPriorityGap): PceErrorCategory {
  const haystack = `${gap.topic} ${gap.label}`.toLowerCase();
  if (
    haystack.includes('grammar') ||
    haystack.includes('ngu phap') ||
    haystack.includes('ngữ pháp')
  ) {
    return 'grammar';
  }
  if (
    haystack.includes('vocab') ||
    haystack.includes('lexical') ||
    haystack.includes('collocation') ||
    haystack.includes('từ vựng') ||
    haystack.includes('tu vung')
  ) {
    return 'vocabulary';
  }
  if (
    haystack.includes('pronunc') ||
    haystack.includes('intelligib') ||
    haystack.includes('phát âm') ||
    haystack.includes('phat am')
  ) {
    return 'pronunciation';
  }
  if (
    haystack.includes('cohes') ||
    haystack.includes('coher') ||
    haystack.includes('organiz') ||
    haystack.includes('mạch lạc') ||
    haystack.includes('liên kết')
  ) {
    return 'coherence';
  }
  if (
    haystack.includes('fluen') ||
    haystack.includes('confiden') ||
    haystack.includes('phản xạ') ||
    haystack.includes('trôi chảy')
  ) {
    return 'fluency';
  }
  if (gap.skill === 'listening' || gap.skill === 'reading') {
    return 'comprehension';
  }
  return gap.skill === 'speaking' ? 'fluency' : 'coherence';
}

function resolveRemedialTargetCefr(
  entryCefr: CefrBand,
  targetCefr: CefrBand | undefined,
  targets: readonly RemedialTargetItem[],
): CefrBand {
  const entryRank = CEFR_BAND_RANK[entryCefr];
  const hasHighSeverity = targets.some((t) => t.severity === 'high');
  if (hasHighSeverity || !targetCefr) {
    return entryCefr;
  }
  const desiredRank = CEFR_BAND_RANK[targetCefr];
  const clampedRank = Math.max(entryRank, Math.min(6, Math.min(entryRank + 1, desiredRank)));
  return cefrBandFromRank(clampedRank);
}

function orderFocusSkillsFromTargets(targets: readonly RemedialTargetItem[]): Skill[] {
  const weights = new Map<Skill, number>();
  for (const target of targets) {
    const severityBoost = target.severity === 'high' ? 3 : target.severity === 'medium' ? 2 : 1;
    weights.set(target.skill, (weights.get(target.skill) ?? 0) + severityBoost * target.count);
  }
  return Array.from(weights.keys()).sort(
    (a, b) => (weights.get(b) ?? 0) - (weights.get(a) ?? 0) || a.localeCompare(b),
  );
}

/**
 * Pure deterministic helper extracting prioritized Stage 4 remedial targets from structured
 * lesson errors, falling back cleanly to the learner's real priority_gaps when a lesson has
 * zero recorded errors — emitting ZERO hardcoded filler topics.
 */
export function extractRemedialTargetsFromLessonErrors(
  input: ExtractRemedialTargetsInput,
): RemedialTargetPlan {
  const limit = Math.max(1, Math.min(5, Math.floor(input.maxTargets ?? 5)));

  // 1. Deduplicate and merge real structured lesson errors
  const mergedErrors = new Map<string, RemedialTargetItem>();
  for (const [idx, err] of input.errors.entries()) {
    const cleanPattern = err.pattern.trim().replace(/\s+/g, ' ');
    const normPattern = normalizeErrorPatternKey(cleanPattern);
    if (!cleanPattern || !normPattern) continue;

    const skill: Skill = err.skill ?? defaultSkillForErrorCategory(err.category);
    const dedupKey = `${skill}|${err.category}|${normPattern}`;
    const incomingCount = Math.max(1, Math.floor(err.count ?? 1));
    const incomingSeverity: RemedialTargetItem['severity'] =
      err.severity ?? (incomingCount >= 3 ? 'high' : incomingCount >= 2 ? 'medium' : 'low');
    const cleanNotes = err.notes?.trim() || null;

    const existing = mergedErrors.get(dedupKey);
    if (existing) {
      const nextCount = existing.count + incomingCount;
      let nextSeverity = higherSeverity(existing.severity, incomingSeverity);
      if (nextCount >= 3) {
        nextSeverity = 'high';
      } else if (nextCount >= 2 && nextSeverity === 'low') {
        nextSeverity = 'medium';
      }
      existing.count = nextCount;
      existing.severity = nextSeverity;
      if (!existing.notes && cleanNotes) {
        existing.notes = cleanNotes;
      }
    } else {
      const slug = slugifyKey(cleanPattern) || `err_${idx + 1}`;
      mergedErrors.set(dedupKey, {
        id: err.id?.trim() || `lesson_error_${slug}`,
        skill,
        category: err.category,
        pattern: cleanPattern.slice(0, 240),
        severity: incomingSeverity,
        count: incomingCount,
        notes: cleanNotes,
        source: 'lesson_error',
      });
    }
  }

  if (mergedErrors.size > 0) {
    const sortedTargets = Array.from(mergedErrors.values())
      .sort(
        (a, b) =>
          SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
          b.count - a.count ||
          a.skill.localeCompare(b.skill) ||
          a.category.localeCompare(b.category) ||
          a.pattern.localeCompare(b.pattern),
      )
      .slice(0, limit);

    return {
      source: 'lesson_errors',
      target_cefr: resolveRemedialTargetCefr(input.entryCefr, input.targetCefr, sortedTargets),
      focus_skills: orderFocusSkillsFromTargets(sortedTargets),
      targets: sortedTargets,
      error_focus: sortedTargets.map((t) => ({
        skill: t.skill,
        category: t.category,
        pattern: t.pattern,
      })),
      weak_topics: sortedTargets.map((t) => t.pattern),
    };
  }

  // 2. Fallback cleanly to real learner priority_gaps (ZERO hardcoded filler topics)
  const fallbackList = input.fallbackGaps ?? [];
  const mergedFallbacks = new Map<string, { item: RemedialTargetItem; score: number }>();
  for (const gap of fallbackList) {
    const cleanPattern = (gap.label.trim() || gap.topic.trim()).replace(/\s+/g, ' ');
    const normPattern = normalizeErrorPatternKey(cleanPattern);
    if (!cleanPattern || !normPattern) continue;

    const category = inferCategoryFromGap(gap);
    const dedupKey = `${gap.skill}|${category}|${normPattern}`;
    if (mergedFallbacks.has(dedupKey)) continue;

    mergedFallbacks.set(dedupKey, {
      score: gap.score,
      item: {
        id: gap.id,
        skill: gap.skill,
        category,
        pattern: cleanPattern.slice(0, 240),
        severity: gap.severity,
        count: 1,
        notes: null,
        source: 'learner_priority_gap',
      },
    });
  }

  if (mergedFallbacks.size > 0) {
    const sortedTargets = Array.from(mergedFallbacks.values())
      .sort(
        (a, b) =>
          SEVERITY_ORDER[a.item.severity] - SEVERITY_ORDER[b.item.severity] ||
          a.score - b.score ||
          a.item.id.localeCompare(b.item.id),
      )
      .slice(0, limit)
      .map((entry) => entry.item);

    return {
      source: 'fallback_gaps',
      target_cefr: resolveRemedialTargetCefr(input.entryCefr, input.targetCefr, sortedTargets),
      focus_skills: orderFocusSkillsFromTargets(sortedTargets),
      targets: sortedTargets,
      error_focus: sortedTargets.map((t) => ({
        skill: t.skill,
        category: t.category,
        pattern: t.pattern,
      })),
      weak_topics: sortedTargets.map((t) => t.pattern),
    };
  }

  return {
    source: 'empty',
    target_cefr: resolveRemedialTargetCefr(input.entryCefr, input.targetCefr, []),
    focus_skills: [],
    targets: [],
    error_focus: [],
    weak_topics: [],
  };
}

export interface Stage6ModuleEvalEvidence {
  module_index: number;
  module_title?: string | undefined;
  overall_score: number;
  achieved_cefr: CefrBand;
  skill_scores?: Partial<Record<Skill, number | undefined>> | undefined;
  mastered_topics?: readonly string[] | undefined;
  weak_remaining_topics?: readonly string[] | undefined;
}

export interface BuildStage6CompetencyDeltaInput {
  entryProfile: Pick<
    LearnerGapProfile,
    'entry_cefr' | 'target_cefr' | 'skill_scores' | 'weak_topics' | 'goal_synthesis'
  >;
  moduleEvaluations: readonly Stage6ModuleEvalEvidence[];
  latestSkillScores?: Partial<Record<Skill, number | undefined>> | undefined;
  completedModulesCount?: number | undefined;
  totalLessonsCompleted?: number | undefined;
}

export interface Stage6CompetencyDeltaResult {
  entry_cefr: CefrBand;
  exit_cefr: CefrBand;
  cefr_gain_steps: number;
  entry_skill_scores: Record<Skill, number>;
  exit_skill_scores: Record<Skill, number>;
  skill_deltas: Record<Skill, Stage6SkillDelta>;
  completed_modules_count: number;
  total_lessons_completed: number;
  key_achievements: string[];
  remaining_focus: string[];
  recommended_next_cefr: CefrBand;
  focus_skills: Skill[];
  summary_vi: string;
}

function roundTwoDecimals(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 100) / 100));
}

/**
 * Pure deterministic Stage 6 competency delta builder computing entry-vs-exit skill scores,
 * exact deltas, CEFR progression, achievements, and remaining focus strictly from real
 * evaluation & profile evidence (ZERO hardcoded filler).
 */
export function buildStage6CompetencyDelta(
  input: BuildStage6CompetencyDeltaInput,
): Stage6CompetencyDeltaResult {
  const sortedEvals = [...input.moduleEvaluations].sort((a, b) => a.module_index - b.module_index);

  const entryFallbackScore = CEFR_BASE_SCORE[input.entryProfile.entry_cefr];
  const entrySkillScores: Record<Skill, number> = {
    listening: roundTwoDecimals(input.entryProfile.skill_scores.listening ?? entryFallbackScore),
    speaking: roundTwoDecimals(input.entryProfile.skill_scores.speaking ?? entryFallbackScore),
    reading: roundTwoDecimals(input.entryProfile.skill_scores.reading ?? entryFallbackScore),
    writing: roundTwoDecimals(input.entryProfile.skill_scores.writing ?? entryFallbackScore),
  };

  const exitSkillScores: Record<Skill, number> = { ...entrySkillScores };
  for (const ev of sortedEvals) {
    if (!ev.skill_scores) continue;
    for (const skill of SKILLS) {
      const score = ev.skill_scores[skill];
      if (typeof score === 'number' && Number.isFinite(score)) {
        exitSkillScores[skill] = roundTwoDecimals(score);
      }
    }
  }
  if (input.latestSkillScores) {
    for (const skill of SKILLS) {
      const score = input.latestSkillScores[skill];
      if (typeof score === 'number' && Number.isFinite(score)) {
        exitSkillScores[skill] = roundTwoDecimals(score);
      }
    }
  }

  const skillDeltas: Record<Skill, Stage6SkillDelta> = {
    listening: {
      entry: entrySkillScores.listening,
      exit: exitSkillScores.listening,
      delta: Math.round((exitSkillScores.listening - entrySkillScores.listening) * 100) / 100,
    },
    speaking: {
      entry: entrySkillScores.speaking,
      exit: exitSkillScores.speaking,
      delta: Math.round((exitSkillScores.speaking - entrySkillScores.speaking) * 100) / 100,
    },
    reading: {
      entry: entrySkillScores.reading,
      exit: exitSkillScores.reading,
      delta: Math.round((exitSkillScores.reading - entrySkillScores.reading) * 100) / 100,
    },
    writing: {
      entry: entrySkillScores.writing,
      exit: exitSkillScores.writing,
      delta: Math.round((exitSkillScores.writing - entrySkillScores.writing) * 100) / 100,
    },
  };

  const avgExitScore =
    SKILLS.reduce((sum, skill) => sum + exitSkillScores[skill], 0) / SKILLS.length;
  const latestEval = sortedEvals.at(-1);
  const entryCefr = input.entryProfile.entry_cefr;
  const exitCefr: CefrBand = latestEval ? latestEval.achieved_cefr : scoreToCefrBand(avgExitScore);
  const cefrGainSteps = CEFR_BAND_RANK[exitCefr] - CEFR_BAND_RANK[entryCefr];

  const completedModulesCount = Math.max(
    0,
    Math.floor(input.completedModulesCount ?? sortedEvals.length),
  );
  const totalLessonsCompleted = Math.max(0, Math.floor(input.totalLessonsCompleted ?? 0));

  // Track mastered vs still-weak topics strictly across chronological evaluations
  const masteredTopicOrder: string[] = [];
  const masteredTopicSet = new Set<string>();
  const activeWeakTopicMap = new Map<string, string>();
  for (const ev of sortedEvals) {
    for (const topic of ev.mastered_topics ?? []) {
      const clean = topic.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      activeWeakTopicMap.delete(key);
      if (!masteredTopicSet.has(key)) {
        masteredTopicSet.add(key);
        masteredTopicOrder.push(clean);
      }
    }
    for (const topic of ev.weak_remaining_topics ?? []) {
      const clean = topic.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!masteredTopicSet.has(key)) {
        activeWeakTopicMap.set(key, clean);
      }
    }
  }

  // Derive 1..4 real achievements from CEFR gain, top positive skill deltas, and mastered topics
  const achievements: string[] = [];
  if (cefrGainSteps > 0) {
    achievements.push(`Nâng trình độ từ ${entryCefr} lên ${exitCefr} (+${cefrGainSteps} bậc CEFR)`);
  }

  const positiveSkillGains = [...SKILLS]
    .filter((s) => skillDeltas[s].delta > 0)
    .sort((a, b) => skillDeltas[b].delta - skillDeltas[a].delta || a.localeCompare(b));
  for (const skill of positiveSkillGains.slice(0, 2)) {
    const d = skillDeltas[skill];
    achievements.push(
      `Kỹ năng ${SKILL_LABEL_VI[skill]} tăng +${Math.round(d.delta)} điểm (${Math.round(d.entry)} → ${Math.round(d.exit)})`,
    );
  }

  for (const topic of masteredTopicOrder) {
    if (achievements.length >= 4) break;
    achievements.push(`Làm chủ: ${topic.slice(0, 160)}`);
  }

  if (achievements.length === 0) {
    const topSkill = [...SKILLS].sort(
      (a, b) => exitSkillScores[b] - exitSkillScores[a] || a.localeCompare(b),
    )[0];
    if (topSkill) {
      achievements.push(
        `Duy trì ổn định kỹ năng ${SKILL_LABEL_VI[topSkill]} ở mức ${Math.round(exitSkillScores[topSkill])}/100`,
      );
    }
  }

  // Derive 0..3 remaining focus areas strictly from unresolved eval weak topics & skills < 70
  const remainingFocus: string[] = [];
  const seenFocus = new Set<string>();
  for (const topic of activeWeakTopicMap.values()) {
    if (remainingFocus.length >= 3) break;
    const clean = topic.slice(0, 180);
    seenFocus.add(clean.toLowerCase());
    remainingFocus.push(clean);
  }
  const weakExitSkills = [...SKILLS]
    .filter((s) => exitSkillScores[s] < 70)
    .sort((a, b) => exitSkillScores[a] - exitSkillScores[b] || a.localeCompare(b));
  for (const skill of weakExitSkills) {
    if (remainingFocus.length >= 3) break;
    const item = `Củng cố ${SKILL_LABEL_VI[skill]} (${Math.round(exitSkillScores[skill])}/100)`;
    if (!seenFocus.has(item.toLowerCase())) {
      seenFocus.add(item.toLowerCase());
      remainingFocus.push(item);
    }
  }

  const recommendedNextCefr = cefrBandFromRank(Math.min(6, CEFR_BAND_RANK[exitCefr] + 1));
  const goalPriorityOrder = new Map<Skill, number>(
    input.entryProfile.goal_synthesis.focus_skills.map((skill, idx) => [skill, idx]),
  );
  const focusSkills = [...SKILLS]
    .sort(
      (a, b) =>
        exitSkillScores[a] - exitSkillScores[b] ||
        (goalPriorityOrder.get(a) ?? 9) - (goalPriorityOrder.get(b) ?? 9) ||
        a.localeCompare(b),
    )
    .slice(0, 3);

  const topGainSkill = positiveSkillGains[0];
  const gainPhrase = topGainSkill
    ? `, nổi bật ở ${SKILL_LABEL_VI[topGainSkill]} (+${Math.round(skillDeltas[topGainSkill].delta)} điểm)`
    : '';
  const summaryVi =
    `Hoàn thành ${completedModulesCount} chặng (${totalLessonsCompleted} buổi), trình độ ${entryCefr} → ${exitCefr}${gainPhrase}.`.slice(
      0,
      200,
    );

  return {
    entry_cefr: entryCefr,
    exit_cefr: exitCefr,
    cefr_gain_steps: cefrGainSteps,
    entry_skill_scores: entrySkillScores,
    exit_skill_scores: exitSkillScores,
    skill_deltas: skillDeltas,
    completed_modules_count: completedModulesCount,
    total_lessons_completed: totalLessonsCompleted,
    key_achievements: achievements.slice(0, 4),
    remaining_focus: remainingFocus.slice(0, 3),
    recommended_next_cefr: recommendedNextCefr,
    focus_skills: focusSkills,
    summary_vi: summaryVi,
  };
}
