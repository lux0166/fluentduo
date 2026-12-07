import { randomUUID } from 'node:crypto';
import type { Skill } from '../learning/learning.public';
import {
  buildDefaultRubricForQuestion,
  hasVerifiedAudioForQuestion,
  summarizeContentValidation,
  validatePaperContent,
  type ContentValidationReport,
  type ContentValidationSummary,
} from './content-validation.policy';
import type { CefrLevel, ExamGenerationMode, ExamProvenanceMode, ExamTrack } from './exams.dto';
import type { AiExamDraftQuestion, ExamQuestionRecord } from './exams.policy';

const CEFR_RANK: Record<CefrLevel, number> = {
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6,
};

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'have',
  'into',
  'about',
  'your',
  'will',
  'are',
  'was',
  'were',
  'can',
  'not',
  'but',
  'all',
  'cua',
  'cho',
  'voi',
  'trong',
  'nhung',
  'cac',
  'mot',
  'khi',
  'theo',
]);

export interface BankCandidateAttachment {
  id: string;
  paper_id: string;
  question_id: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  r2_key: string;
}

export interface BankCandidatePaper {
  id: string;
  title: string;
  summary: string;
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  focus_skills: Skill[];
  content_r2_key: string | null;
  topics: string[];
  source_attribution: string;
  questions: readonly ExamQuestionRecord[];
  attachments: readonly BankCandidateAttachment[];
}

export interface ExamTargetBlueprint {
  totalTarget: number;
  bySkill: Partial<Record<Skill, number>>;
}

export interface RetrievedQuestionItem {
  newQuestionId: string;
  originalPaperId: string;
  originalQuestionId: string;
  originalAudioAttachmentId?: string | null | undefined;
  score: number;
  matchedTerms: string[];
  question: AiExamDraftQuestion & { id: string };
  linkedAttachments: BankCandidateAttachment[];
}

export interface BankRetrievalResult {
  blueprint: ExamTargetBlueprint;
  retrieved: RetrievedQuestionItem[];
  missingBySkill: Partial<Record<Skill, number>>;
  missingTotal: number;
  sourcePaperIds: string[];
  matchedWeakTopics: string[];
}

export interface LearningPackageMeta {
  strategy: ExamGenerationMode;
  provenance: ExamProvenanceMode;
  retrieved_count: number;
  generated_count: number;
  source_paper_ids: string[];
  weak_topics_targeted: string[];
  validation: ContentValidationSummary;
}

export interface AssembledLearningPackage {
  title: string;
  summary: string;
  questions: Array<AiExamDraftQuestion & { id: string }>;
  attachmentsToLink: Array<{
    attachmentId: string;
    targetQuestionId: string | null;
    sourceAttachment: BankCandidateAttachment;
  }>;
  provenance: ExamProvenanceMode;
  retrievedCount: number;
  generatedCount: number;
  sourcePaperIds: string[];
  validation: ContentValidationReport;
  learningPackage: LearningPackageMeta;
}

function tokenizeKeywords(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/[\s-]+/)
        .filter((token) => token.length >= 3 && !STOP_WORDS.has(token)),
    ),
  );
}

const SKILL_WEIGHTS: Record<Skill, number> = {
  listening: 28,
  reading: 34,
  writing: 22,
  speaking: 16,
};

export function computeTargetBlueprint(
  durationMinutes: number,
  focusSkills: readonly Skill[],
  requestedQuestionCount?: number,
): ExamTargetBlueprint {
  const uniqueSkills = Array.from(new Set<Skill>(focusSkills));
  if (uniqueSkills.length === 0) {
    const fallbackCount =
      typeof requestedQuestionCount === 'number' && Number.isFinite(requestedQuestionCount)
        ? Math.max(4, Math.min(40, Math.round(requestedQuestionCount)))
        : 5;
    return { totalTarget: fallbackCount, bySkill: { reading: fallbackCount } };
  }

  const productiveSkills = uniqueSkills.filter((s) => s === 'writing' || s === 'speaking');
  const objectiveSkills = uniqueSkills.filter((s) => s === 'reading' || s === 'listening');
  const bySkill: Partial<Record<Skill, number>> = {};

  if (typeof requestedQuestionCount === 'number' && Number.isFinite(requestedQuestionCount)) {
    const total = Math.max(4, Math.min(40, Math.round(requestedQuestionCount)));
    const only = uniqueSkills[0];
    if (uniqueSkills.length === 1 && only) {
      return { totalTarget: total, bySkill: { [only]: total } };
    }
    const weightSum = uniqueSkills.reduce((acc, s) => acc + SKILL_WEIGHTS[s], 0);
    let allocated = 0;
    for (const skill of uniqueSkills) {
      const share = Math.max(1, Math.round((total * SKILL_WEIGHTS[skill]) / weightSum));
      bySkill[skill] = share;
      allocated += share;
    }
    // Keep essay/speaking count practical on mixed exams (never more than 35% combined when objective skills exist).
    if (objectiveSkills.length > 0 && productiveSkills.length > 0) {
      const maxProductiveTotal = Math.max(
        productiveSkills.length,
        Math.min(14, Math.round(total * 0.35)),
      );
      let prodSum = productiveSkills.reduce((acc, s) => acc + (bySkill[s] ?? 0), 0);
      while (prodSum > maxProductiveTotal) {
        const largestProd = [...productiveSkills].sort(
          (a, b) => (bySkill[b] ?? 0) - (bySkill[a] ?? 0),
        )[0];
        if (!largestProd || (bySkill[largestProd] ?? 0) <= 1) break;
        bySkill[largestProd] = (bySkill[largestProd] ?? 1) - 1;
        prodSum -= 1;
        allocated -= 1;
      }
    }
    const adjustPool = objectiveSkills.length > 0 ? objectiveSkills : uniqueSkills;
    let cursor = 0;
    while (allocated < total) {
      const s = adjustPool[cursor % adjustPool.length];
      if (!s) break;
      bySkill[s] = (bySkill[s] ?? 0) + 1;
      allocated += 1;
      cursor += 1;
    }
    while (allocated > total) {
      const largest = [...uniqueSkills].sort((a, b) => (bySkill[b] ?? 0) - (bySkill[a] ?? 0))[0];
      if (!largest || (bySkill[largest] ?? 0) <= 1) break;
      bySkill[largest] = (bySkill[largest] ?? 1) - 1;
      allocated -= 1;
    }
    const computedTotal = Object.values(bySkill).reduce((acc, n) => acc + (n ?? 0), 0);
    return { totalTarget: computedTotal, bySkill };
  }

  if (objectiveSkills.length === 0) {
    const productiveTotal = Math.min(
      4,
      Math.max(productiveSkills.length, Math.floor(durationMinutes / 10) + 1),
    );
    for (let i = 0; i < productiveTotal; i += 1) {
      const skill = productiveSkills[i % productiveSkills.length];
      if (!skill) continue;
      bySkill[skill] = (bySkill[skill] ?? 0) + 1;
    }
    return { totalTarget: productiveTotal, bySkill };
  }

  const totalTarget =
    durationMinutes < 15 ? 5 : durationMinutes < 25 ? 6 : durationMinutes <= 40 ? 8 : 10;

  let remaining = totalTarget;
  for (const skill of productiveSkills) {
    if (remaining <= objectiveSkills.length) break;
    bySkill[skill] = 1;
    remaining -= 1;
  }

  for (let i = 0; i < remaining; i += 1) {
    const skill = objectiveSkills[i % objectiveSkills.length];
    if (!skill) continue;
    bySkill[skill] = (bySkill[skill] ?? 0) + 1;
  }

  const computedTotal = Object.values(bySkill).reduce((acc, n) => acc + (n ?? 0), 0);
  return { totalTarget: computedTotal, bySkill };
}

function isAudioMime(mimeType: string): boolean {
  return mimeType.split(';')[0]?.trim().toLowerCase().startsWith('audio/') ?? false;
}

function resolveQuestionAttachments(
  question: ExamQuestionRecord,
  paperAttachments: readonly BankCandidateAttachment[],
): BankCandidateAttachment[] {
  const direct = paperAttachments.filter(
    (att) =>
      att.question_id === question.id ||
      (Boolean(question.audio_attachment_id) && att.id === question.audio_attachment_id),
  );
  const sharedNonAudio = paperAttachments.filter(
    (att) => att.question_id === null && !isAudioMime(att.mime_type),
  );
  const merged: BankCandidateAttachment[] = [];
  const seen = new Set<string>();
  const add = (att: BankCandidateAttachment) => {
    if (seen.has(att.id)) return;
    seen.add(att.id);
    merged.push(att);
  };
  for (const att of direct) add(att);
  for (const att of sharedNonAudio) add(att);

  // Only inherit paper-level audio when the question is a listening item without an explicit audio_attachment_id
  // and without a directly attached audio clip.
  if (
    question.skill === 'listening' &&
    !question.audio_attachment_id &&
    !merged.some((att) => isAudioMime(att.mime_type))
  ) {
    for (const att of paperAttachments) {
      if (att.question_id === null && isAudioMime(att.mime_type)) add(att);
    }
  }
  return merged;
}

export function retrieveBankQuestionsForLearner(input: {
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  focus_skills: readonly Skill[];
  duration_minutes: number;
  question_count?: number | undefined;
  topic_hint?: string | undefined;
  weak_topics: readonly string[];
  candidates: readonly BankCandidatePaper[];
  recently_answered_question_ids?: ReadonlySet<string> | undefined;
  relaxTrackFilter?: boolean | undefined;
  makeId?: () => string;
}): BankRetrievalResult {
  const blueprint = computeTargetBlueprint(
    input.duration_minutes,
    input.focus_skills,
    input.question_count,
  );
  const targetRank = CEFR_RANK[input.cefr_level];
  const makeId = input.makeId ?? randomUUID;
  const recentIds = input.recently_answered_question_ids ?? new Set<string>();

  const hintKeywords = input.topic_hint ? tokenizeKeywords(input.topic_hint) : [];
  const weakTopicEntries = input.weak_topics.map((topic) => ({
    topic,
    keywords: tokenizeKeywords(topic),
  }));

  interface ScoredCandidate {
    paper: BankCandidatePaper;
    question: ExamQuestionRecord;
    linkedAttachments: BankCandidateAttachment[];
    score: number;
    matchedTerms: string[];
    matchedWeakTopics: string[];
  }

  const scoredBySkill = new Map<Skill, ScoredCandidate[]>();

  for (const paper of input.candidates) {
    let trackScore = 0;
    if (paper.exam_track === input.exam_track) {
      trackScore = 45;
    } else if (input.exam_track === 'general' && paper.exam_track === 'cefr') {
      trackScore = 20;
    } else if (input.relaxTrackFilter) {
      trackScore = 10;
    } else {
      continue;
    }

    const paperSearchText = [paper.title, paper.summary, ...paper.topics].join(' ').toLowerCase();

    for (const question of paper.questions) {
      if (!(question.skill in blueprint.bySkill)) continue;
      // Never select unhydrated R2 stub rows when R2 storage is disabled/unavailable.
      if (!question.prompt || question.prompt.trim() === '[R2]') continue;

      const qCefr = question.cefr_level ?? paper.cefr_level;
      const cefrDiff = Math.abs(CEFR_RANK[qCefr] - targetRank);
      if (cefrDiff > 1) continue;
      const cefrScore = cefrDiff === 0 ? 30 : 15;

      const linkedAttachments = resolveQuestionAttachments(question, paper.attachments);
      if (question.skill === 'listening') {
        const hasAudio = hasVerifiedAudioForQuestion(
          question,
          linkedAttachments.map((a) => ({
            id: a.id,
            question_id: a.question_id,
            mime_type: a.mime_type,
            file_name: a.file_name,
          })),
        );
        if (!hasAudio) continue;
      }

      const fullSearchText = [
        paperSearchText,
        ...(question.topics ?? []),
        question.passage ?? '',
        question.prompt,
        question.explanation,
      ]
        .join(' ')
        .toLowerCase();

      let topicScore = 0;
      const matchedTerms: string[] = [];
      for (const kw of hintKeywords) {
        if (fullSearchText.includes(kw)) {
          topicScore += 12;
          matchedTerms.push(kw);
        }
      }
      const matchedWeakTopics: string[] = [];
      for (const entry of weakTopicEntries) {
        if (entry.keywords.some((kw) => fullSearchText.includes(kw))) {
          topicScore += 8;
          matchedWeakTopics.push(entry.topic);
        }
      }
      topicScore = Math.min(35, topicScore);

      const r2Score = paper.content_r2_key ? 10 : 0;
      const rubricScore = question.question_type === 'essay' && question.rubric ? 10 : 0;
      const noveltyPenalty = recentIds.has(question.id) ? -18 : 0;

      const totalScore =
        trackScore + cefrScore + topicScore + r2Score + rubricScore + noveltyPenalty;
      const bucket = scoredBySkill.get(question.skill) ?? [];
      bucket.push({
        paper,
        question,
        linkedAttachments,
        score: totalScore,
        matchedTerms,
        matchedWeakTopics,
      });
      scoredBySkill.set(question.skill, bucket);
    }
  }

  const retrieved: RetrievedQuestionItem[] = [];
  const missingBySkill: Partial<Record<Skill, number>> = {};
  const seenPrompts = new Set<string>();
  const sourcePaperIds = new Set<string>();
  const matchedWeakTopicsSet = new Set<string>();

  for (const [skill, neededRaw] of Object.entries(blueprint.bySkill) as Array<
    [Skill, number | undefined]
  >) {
    const needed = neededRaw ?? 0;
    if (needed <= 0) continue;

    const pool = (scoredBySkill.get(skill) ?? []).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.paper.id !== b.paper.id) return a.paper.id.localeCompare(b.paper.id);
      return a.question.order_index - b.question.order_index;
    });

    let picked = 0;
    for (const candidate of pool) {
      if (picked >= needed) break;
      const fp = `${candidate.question.skill}|${candidate.question.audio_attachment_id ?? ''}|${candidate.question.prompt.trim().toLowerCase()}|${(candidate.question.passage ?? '').trim().toLowerCase().slice(0, 120)}`;
      if (seenPrompts.has(fp)) continue;
      seenPrompts.add(fp);

      const newQuestionId = makeId();
      const rubric =
        candidate.question.question_type === 'essay'
          ? (candidate.question.rubric ??
            buildDefaultRubricForQuestion(
              candidate.question.skill,
              input.exam_track,
              candidate.question.points,
            ))
          : candidate.question.rubric;

      retrieved.push({
        newQuestionId,
        originalPaperId: candidate.paper.id,
        originalQuestionId: candidate.question.id,
        originalAudioAttachmentId: candidate.question.audio_attachment_id ?? null,
        score: candidate.score,
        matchedTerms: candidate.matchedTerms,
        linkedAttachments: candidate.linkedAttachments,
        question: {
          id: newQuestionId,
          skill: candidate.question.skill,
          question_type: candidate.question.question_type,
          passage: candidate.question.passage,
          prompt: candidate.question.prompt,
          options: candidate.question.options,
          correct_answer: candidate.question.correct_answer,
          ...(candidate.question.accepted_answers?.length
            ? { accepted_answers: candidate.question.accepted_answers }
            : {}),
          explanation: candidate.question.explanation,
          points: candidate.question.points,
          cefr_level: candidate.question.cefr_level ?? candidate.paper.cefr_level,
          ...(rubric !== undefined ? { rubric } : {}),
          ...(candidate.question.topics ? { topics: candidate.question.topics } : {}),
          ...(candidate.question.transcript !== undefined
            ? { transcript: candidate.question.transcript }
            : {}),
          provenance: 'retrieved',
          source_paper_id: candidate.paper.id,
          source_attribution: candidate.paper.source_attribution,
        },
      });
      sourcePaperIds.add(candidate.paper.id);
      for (const topic of candidate.matchedWeakTopics) {
        matchedWeakTopicsSet.add(topic);
      }
      picked += 1;
    }

    if (picked < needed) {
      missingBySkill[skill] = needed - picked;
    }
  }

  const missingTotal = Object.values(missingBySkill).reduce((acc, n) => acc + (n ?? 0), 0);

  return {
    blueprint,
    retrieved,
    missingBySkill,
    missingTotal,
    sourcePaperIds: Array.from(sourcePaperIds),
    matchedWeakTopics: Array.from(matchedWeakTopicsSet),
  };
}

export function assembleLearningPackage(input: {
  strategy: ExamGenerationMode;
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  duration_minutes: number;
  topic_hint?: string | undefined;
  weak_topics: readonly string[];
  retrieved: readonly RetrievedQuestionItem[];
  generatedQuestions: readonly AiExamDraftQuestion[];
  generatedTitle?: string | undefined;
  generatedSummary?: string | undefined;
  makeId?: () => string;
  nowIso?: string | undefined;
}): AssembledLearningPackage {
  const makeId = input.makeId ?? randomUUID;
  const trackLabel = input.exam_track.toUpperCase();
  const topicText =
    input.topic_hint?.trim() || input.weak_topics[0] || 'Lộ trình luyện đề cá nhân hóa';
  const safeTopic = topicText.replace(/[<>]/g, '').slice(0, 72);

  const normalizedGenerated: Array<AiExamDraftQuestion & { id: string }> =
    input.generatedQuestions.map((q) => {
      const rubric =
        q.question_type === 'essay'
          ? (q.rubric ?? buildDefaultRubricForQuestion(q.skill, input.exam_track, q.points))
          : q.rubric;
      return {
        ...q,
        id: makeId(),
        cefr_level: q.cefr_level ?? input.cefr_level,
        ...(rubric !== undefined ? { rubric } : {}),
        provenance: 'generated' as const,
        source_paper_id: null,
        source_attribution: 'FluentDuo AI Generator (verified)',
      };
    });

  const r2KeyRefCount = new Map<string, number>();
  for (const item of input.retrieved) {
    const itemKeys = new Set(item.linkedAttachments.map((a) => a.r2_key));
    for (const key of itemKeys) {
      r2KeyRefCount.set(key, (r2KeyRefCount.get(key) ?? 0) + 1);
    }
  }

  const r2KeyToAttachmentId = new Map<string, string>();
  const attachmentsToLink: Array<{
    attachmentId: string;
    targetQuestionId: string | null;
    sourceAttachment: BankCandidateAttachment;
  }> = [];
  for (const item of input.retrieved) {
    for (const att of item.linkedAttachments) {
      if (r2KeyToAttachmentId.has(att.r2_key)) continue;
      const attachmentId = makeId();
      r2KeyToAttachmentId.set(att.r2_key, attachmentId);
      const isSharedAcrossQuestions = (r2KeyRefCount.get(att.r2_key) ?? 0) > 1;
      attachmentsToLink.push({
        attachmentId,
        targetQuestionId: isSharedAcrossQuestions ? null : item.newQuestionId,
        sourceAttachment: att,
      });
    }
  }

  const remappedRetrievedQuestions: Array<AiExamDraftQuestion & { id: string }> =
    input.retrieved.map((item) => {
      const matchedAudio =
        (item.originalAudioAttachmentId
          ? item.linkedAttachments.find((att) => att.id === item.originalAudioAttachmentId)
          : undefined) ?? item.linkedAttachments.find((att) => isAudioMime(att.mime_type));
      const newAudioAttId = matchedAudio ? r2KeyToAttachmentId.get(matchedAudio.r2_key) : undefined;
      return {
        ...item.question,
        ...(newAudioAttId ? { audio_attachment_id: newAudioAttId } : {}),
      };
    });

  const combinedQuestions: Array<AiExamDraftQuestion & { id: string }> = [
    ...remappedRetrievedQuestions,
    ...normalizedGenerated,
  ];

  const retrievedCount = input.retrieved.length;
  const generatedCount = normalizedGenerated.length;
  const provenance: ExamProvenanceMode =
    retrievedCount > 0 && generatedCount === 0
      ? 'retrieved'
      : retrievedCount > 0 && generatedCount > 0
        ? 'hybrid'
        : 'generated';

  const sourcePaperIds = Array.from(new Set(input.retrieved.map((r) => r.originalPaperId)));

  const provenanceLabel =
    provenance === 'retrieved'
      ? 'Truy xuất kho R2'
      : provenance === 'hybrid'
        ? `Kết hợp R2 (${retrievedCount}) + AI (${generatedCount})`
        : 'AI biên soạn';

  const title = (
    input.generatedTitle?.trim() || `Đề ${trackLabel} (${input.cefr_level}) · ${safeTopic}`
  ).slice(0, 160);

  const summaryBase =
    input.generatedSummary?.trim() ||
    (input.weak_topics.length > 0
      ? `Gói học liệu cá nhân hóa (${provenanceLabel}) bám sát điểm yếu Knowledge Graph (${input.weak_topics.slice(0, 2).join(', ')}) trong ${input.duration_minutes} phút.`
      : `Gói học liệu cá nhân hóa (${provenanceLabel}) theo chuẩn ${trackLabel} ${input.cefr_level}, thời lượng ${input.duration_minutes} phút.`);
  const summary = summaryBase.slice(0, 600);

  const validation = validatePaperContent({
    mode: 'learning_package',
    title,
    summary,
    exam_track: input.exam_track,
    cefr_level: input.cefr_level,
    duration_minutes: input.duration_minutes,
    questions: combinedQuestions,
    attachments: attachmentsToLink.map((link) => ({
      id: link.attachmentId,
      question_id: link.targetQuestionId,
      mime_type: link.sourceAttachment.mime_type,
      file_name: link.sourceAttachment.file_name,
    })),
    requireStructuredRubric: true,
    nowIso: input.nowIso,
  });

  const validationSummary = summarizeContentValidation(validation);

  return {
    title,
    summary,
    questions: combinedQuestions,
    attachmentsToLink,
    provenance,
    retrievedCount,
    generatedCount,
    sourcePaperIds,
    validation,
    learningPackage: {
      strategy: input.strategy,
      provenance,
      retrieved_count: retrievedCount,
      generated_count: generatedCount,
      source_paper_ids: sourcePaperIds,
      weak_topics_targeted: [...input.weak_topics],
      validation: validationSummary,
    },
  };
}
