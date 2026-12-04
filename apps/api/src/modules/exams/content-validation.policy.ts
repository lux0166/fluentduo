import { z } from 'zod';
import { httpsPublicUrl } from '../../bootstrap/input';
import { isSafeOutboundHttpsUrl } from '../../shared/config/app-config';
import { containsPromptInjectionMarkup } from '../ai/domain/output-validator';
import type { Skill } from '../learning/learning.public';

export const APPROVED_OPEN_LICENSES = [
  'MIT',
  'Apache-2.0',
  'CC-BY-4.0',
  'CC-BY-SA-4.0',
  'CC-BY-SA-3.0',
  'CC0-1.0',
  'Public-Domain',
  'FluentDuo-Internal',
  'Custom-Permitted',
] as const;

export type ApprovedLicense = (typeof APPROVED_OPEN_LICENSES)[number];

const LICENSE_CANONICAL_MAP = new Map<string, ApprovedLicense>(
  APPROVED_OPEN_LICENSES.map((lic) => [lic.toLowerCase(), lic]),
);

const CEFR_RANK: Record<string, number> = {
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6,
};

const PLACEHOLDER_RE =
  /^(?:todo|tbd|placeholder|lorem ipsum|\?{3,}|coming soon|insert question|sample prompt)$/i;
const COPYRIGHT_LEAK_RE =
  /\b(?:cambridge\s+ielts\s+\d+\s+pdf|ets\s+official\s+confidential|leaked\s+(?:ielts|toeic)\s+exam|all\s+rights\s+reserved\s+do\s+not\s+distribute)\b/i;

export const examRubricCriterionSchema = z
  .object({
    code: z.string().trim().min(1).max(64),
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().min(4).max(500),
    max_points: z.number().positive().max(100),
    band_descriptors: z.array(z.string().trim().min(2).max(300)).max(6).optional(),
  })
  .strict();
export type ExamRubricCriterion = z.infer<typeof examRubricCriterionSchema>;

export const examQuestionRubricSchema = z
  .object({
    scale: z.string().trim().min(1).max(64).default('points'),
    min_words: z.number().int().min(1).max(2000).optional(),
    max_words: z.number().int().min(1).max(5000).optional(),
    sample_answer: z.string().trim().max(4000).optional(),
    criteria: z.array(examRubricCriterionSchema).min(1).max(8),
  })
  .strict();
export type ExamQuestionRubric = z.infer<typeof examQuestionRubricSchema>;

export const examSourceMetadataSchema = z
  .object({
    publisher: z.string().trim().min(1).max(160),
    title: z.string().trim().min(1).max(300),
    url: httpsPublicUrl.optional(),
    rights_url: httpsPublicUrl.optional(),
    license: z.string().trim().min(1).max(80).optional(),
    usage: z.string().trim().min(1).max(600),
    verified_on: z.iso.date(),
  })
  .strict()
  .refine((source) => Boolean(source.url) === Boolean(source.rights_url), {
    path: ['rights_url'],
    message: 'External sources require both the source URL and its rights reference',
  });
export type ExamSourceMetadata = z.infer<typeof examSourceMetadataSchema>;

export interface ContentValidationIssue {
  axis: 'difficulty' | 'accuracy' | 'copyright' | 'rubric';
  path: string;
  reason: string;
  message: string;
}

export interface ContentValidationAxisResult {
  passed: boolean;
  score: number;
  notes: string[];
  issues: ContentValidationIssue[];
}

export interface ContentValidationReport {
  passed: boolean;
  validated_at: string;
  axes: {
    difficulty: ContentValidationAxisResult;
    accuracy: ContentValidationAxisResult;
    copyright: ContentValidationAxisResult;
    rubric: ContentValidationAxisResult;
  };
  issues: ContentValidationIssue[];
}

export interface ContentValidationSummary {
  passed: boolean;
  difficulty_ok: boolean;
  accuracy_ok: boolean;
  copyright_ok: boolean;
  rubric_ok: boolean;
  summary: string;
}

export interface ValidatableAttachmentRef {
  id: string;
  question_id?: string | null | undefined;
  mime_type: string;
  file_name: string;
}

export interface ValidatableQuestion {
  id?: string | undefined;
  skill: Skill;
  question_type: 'mcq' | 'true_false' | 'short_answer' | 'essay';
  cefr_level?: string | undefined;
  passage?: string | null | undefined;
  prompt: string;
  options: ReadonlyArray<{ key: string; text: string }>;
  correct_answer?: string | null | undefined;
  accepted_answers?: readonly string[] | undefined;
  explanation?: string | undefined;
  points: number;
  rubric?: ExamQuestionRubric | null | undefined;
  transcript?: string | null | undefined;
  audio_attachment_id?: string | null | undefined;
  provenance?: 'retrieved' | 'generated' | 'bank' | 'teacher' | undefined;
  source_paper_id?: string | null | undefined;
  source_attribution?: string | null | undefined;
}

export interface ValidatePaperContentInput {
  mode: 'bank' | 'learning_package';
  paperPathPrefix?: string | undefined;
  title: string;
  summary?: string | undefined;
  exam_track: 'ielts' | 'toeic' | 'cefr' | 'general';
  cefr_level: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  duration_minutes: number;
  pass_percent?: number | undefined;
  source?: ExamSourceMetadata | null | undefined;
  questions: readonly ValidatableQuestion[];
  attachments?: readonly ValidatableAttachmentRef[] | undefined;
  requireStructuredRubric?: boolean | undefined;
  requireLicense?: boolean | undefined;
  nowIso?: string | undefined;
}

function normalizeAnswerToken(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeApprovedLicense(raw: string | null | undefined): ApprovedLicense | null {
  if (!raw) return null;
  return LICENSE_CANONICAL_MAP.get(raw.trim().toLowerCase()) ?? null;
}

export function hasVerifiedAudioForQuestion(
  question: Pick<ValidatableQuestion, 'id' | 'audio_attachment_id'>,
  attachments: readonly ValidatableAttachmentRef[],
): boolean {
  const audioAttachments = attachments.filter((att) =>
    att.mime_type.split(';')[0]?.trim().toLowerCase().startsWith('audio/'),
  );
  if (audioAttachments.length === 0) return false;
  if (question.audio_attachment_id) {
    return audioAttachments.some(
      (att) =>
        att.id === question.audio_attachment_id &&
        (att.question_id == null || !question.id || att.question_id === question.id),
    );
  }
  return audioAttachments.some(
    (att) => att.question_id == null || (Boolean(question.id) && att.question_id === question.id),
  );
}

function normalizedPromptTokens(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 1);
}

function tokenJaccardSimilarity(a: readonly string[], b: readonly string[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function joinPath(prefix: string | undefined, segment: string): string {
  return prefix ? `${prefix}.${segment}` : segment;
}

export function validatePaperContent(input: ValidatePaperContentInput): ContentValidationReport {
  const prefix = input.paperPathPrefix;
  const difficultyIssues: ContentValidationIssue[] = [];
  const accuracyIssues: ContentValidationIssue[] = [];
  const copyrightIssues: ContentValidationIssue[] = [];
  const rubricIssues: ContentValidationIssue[] = [];

  const difficultyNotes: string[] = [];
  const accuracyNotes: string[] = [];
  const copyrightNotes: string[] = [];
  const rubricNotes: string[] = [];

  const attachments = input.attachments ?? [];

  // ==================== AXIS 1: DIFFICULTY (Độ khó / CEFR) ====================
  const paperRank = CEFR_RANK[input.cefr_level] ?? 0;
  if (!paperRank) {
    difficultyIssues.push({
      axis: 'difficulty',
      path: joinPath(prefix, 'cefr_level'),
      reason: 'invalid_cefr_level',
      message: `Unsupported CEFR level: ${String(input.cefr_level)}`,
    });
  }
  if (input.duration_minutes < 5 || input.duration_minutes > 180) {
    difficultyIssues.push({
      axis: 'difficulty',
      path: joinPath(prefix, 'duration_minutes'),
      reason: 'invalid_duration',
      message: 'Duration must be between 5 and 180 minutes',
    });
  }
  if (input.questions.length === 0) {
    difficultyIssues.push({
      axis: 'difficulty',
      path: joinPath(prefix, 'questions'),
      reason: 'empty_questions',
      message: 'Exam paper must contain at least 1 question',
    });
  }

  let totalWords = 0;
  let totalCharLen = 0;
  for (const [idx, q] of input.questions.entries()) {
    const qPath = joinPath(prefix, `questions.${idx}`);
    const promptTrim = q.prompt.trim();
    if (PLACEHOLDER_RE.test(promptTrim) || promptTrim.includes('\uFFFD')) {
      difficultyIssues.push({
        axis: 'difficulty',
        path: `${qPath}.prompt`,
        reason: 'low_quality_text',
        message: 'Question prompt appears to contain placeholder or corrupted text',
      });
    }
    if (q.passage && (PLACEHOLDER_RE.test(q.passage.trim()) || q.passage.includes('\uFFFD'))) {
      difficultyIssues.push({
        axis: 'difficulty',
        path: `${qPath}.passage`,
        reason: 'low_quality_text',
        message: 'Passage contains placeholder or corrupted characters',
      });
    }
    if (q.cefr_level) {
      const qRank = CEFR_RANK[q.cefr_level];
      if (!qRank) {
        difficultyIssues.push({
          axis: 'difficulty',
          path: `${qPath}.cefr_level`,
          reason: 'invalid_cefr_level',
          message: `Unsupported question CEFR level: ${q.cefr_level}`,
        });
      } else if (paperRank && Math.abs(qRank - paperRank) > 1) {
        difficultyIssues.push({
          axis: 'difficulty',
          path: `${qPath}.cefr_level`,
          reason: 'difficulty_mismatch',
          message: `Question level ${q.cefr_level} diverges by more than 1 CEFR band from paper level ${input.cefr_level}`,
        });
      }
    }
    const words = `${q.passage ?? ''} ${q.prompt}`.split(/\s+/).filter(Boolean);
    totalWords += words.length;
    totalCharLen += words.reduce((acc, w) => acc + w.replace(/[^a-zA-Z]/g, '').length, 0);
  }
  const avgWordLen = totalWords > 0 ? Math.round((totalCharLen / totalWords) * 100) / 100 : 0;
  difficultyNotes.push(
    `Track ${input.exam_track.toUpperCase()} · CEFR ${input.cefr_level} · ${input.questions.length} câu · avgWordLen=${avgWordLen}`,
  );

  // ==================== AXIS 2: ACCURACY (Chính xác đáp án & An toàn) ====================
  if (
    containsPromptInjectionMarkup(input.title) ||
    (input.summary && containsPromptInjectionMarkup(input.summary))
  ) {
    accuracyIssues.push({
      axis: 'accuracy',
      path: joinPath(prefix, 'title'),
      reason: 'prompt_injection',
      message: 'Prompt injection or raw markup detected in paper header',
    });
  }

  const seenFingerprints = new Set<string>();
  const seenNearDupes: Array<{
    scope: string;
    tokens: string[];
  }> = [];
  let objectiveCount = 0;
  let listeningCount = 0;
  for (const [idx, q] of input.questions.entries()) {
    const qPath = joinPath(prefix, `questions.${idx}`);
    if (
      containsPromptInjectionMarkup(q.prompt) ||
      (q.passage && containsPromptInjectionMarkup(q.passage)) ||
      (q.explanation && containsPromptInjectionMarkup(q.explanation)) ||
      (q.transcript && containsPromptInjectionMarkup(q.transcript)) ||
      q.options.some((opt) => containsPromptInjectionMarkup(opt.text)) ||
      (q.accepted_answers ?? []).some((ans) => containsPromptInjectionMarkup(ans))
    ) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: `${qPath}.prompt`,
        reason: 'prompt_injection',
        message: 'Prompt injection or forbidden markup detected in question content',
      });
    }

    if (q.skill === 'listening') {
      listeningCount += 1;
      if (!hasVerifiedAudioForQuestion(q, attachments)) {
        accuracyIssues.push({
          axis: 'accuracy',
          path: `${qPath}.skill`,
          reason: 'missing_audio',
          message: 'Listening questions require a separately verified audio asset',
        });
      }
    } else if (q.audio_attachment_id && !hasVerifiedAudioForQuestion(q, attachments)) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: `${qPath}.audio_attachment_id`,
        reason: 'invalid_attachment_ref',
        message: 'Referenced audio_attachment_id must point to an audio attachment on this paper',
      });
    }

    const answer = normalizeAnswerToken(q.correct_answer);
    const keys = q.options.map((opt) => normalizeAnswerToken(opt.key));
    const uniqueKeys = new Set(keys);
    const texts = q.options.map((opt) => opt.text.trim().toLowerCase());
    const uniqueTexts = new Set(texts);

    const validChoiceStructure =
      (q.question_type === 'mcq' &&
        keys.length >= 2 &&
        uniqueKeys.size === keys.length &&
        keys.every(Boolean) &&
        uniqueTexts.size === texts.length &&
        texts.every(Boolean) &&
        uniqueKeys.has(answer)) ||
      (q.question_type === 'true_false' &&
        keys.length === 2 &&
        uniqueKeys.has('true') &&
        uniqueKeys.has('false') &&
        uniqueKeys.has(answer)) ||
      (q.question_type === 'short_answer' && keys.length === 0 && Boolean(answer)) ||
      (q.question_type === 'essay' && keys.length === 0 && q.correct_answer == null);

    if (!validChoiceStructure) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: `${qPath}.correct_answer`,
        reason: q.question_type !== 'essay' && !answer ? 'missing_answer' : 'invalid_answer',
        message: 'Answer and choices must match the question type',
      });
    }

    if (q.question_type !== 'essay') {
      objectiveCount += 1;
    }

    const audioScope = q.skill === 'listening' ? (q.audio_attachment_id ?? '') : '';
    const scopeKey = `${q.skill}|${q.question_type}|${(q.passage ?? '').trim().toLowerCase()}|${audioScope}|${texts.join('|')}`;
    const fingerprint = `${scopeKey}|${q.prompt.trim().toLowerCase()}`;
    const tokens = normalizedPromptTokens(q.prompt);
    const isNearDupe =
      tokens.length >= 8 &&
      seenNearDupes.some(
        (prev) => prev.scope === scopeKey && tokenJaccardSimilarity(prev.tokens, tokens) >= 0.85,
      );
    if (seenFingerprints.has(fingerprint) || isNearDupe) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: `${qPath}.prompt`,
        reason: 'duplicate_question',
        message: 'Duplicate or near-duplicate question detected within the same exam paper',
      });
    } else {
      seenFingerprints.add(fingerprint);
      if (tokens.length >= 8) {
        seenNearDupes.push({ scope: scopeKey, tokens });
      }
    }
  }
  accuracyNotes.push(
    `${objectiveCount} câu chấm tự động${listeningCount > 0 ? ` · ${listeningCount} câu Nghe có audio xác thực` : ''}`,
  );

  // ==================== AXIS 3: COPYRIGHT (Bản quyền & Nguồn gốc) ====================
  if (input.mode === 'bank') {
    if (!input.source) {
      copyrightIssues.push({
        axis: 'copyright',
        path: joinPath(prefix, 'source'),
        reason: 'missing_source',
        message: 'Practice bank papers require source and rights metadata',
      });
    } else {
      const { publisher, title: srcTitle, url, rights_url, license, usage } = input.source;
      if (Boolean(url) !== Boolean(rights_url)) {
        copyrightIssues.push({
          axis: 'copyright',
          path: joinPath(prefix, 'source.rights_url'),
          reason: 'missing_rights_url',
          message: 'External sources require both the source URL and its rights reference',
        });
      }
      if (url && !isSafeOutboundHttpsUrl(url)) {
        copyrightIssues.push({
          axis: 'copyright',
          path: joinPath(prefix, 'source.url'),
          reason: 'invalid_source_url',
          message: 'Source URL must be a safe public HTTPS URL',
        });
      }
      if (rights_url && !isSafeOutboundHttpsUrl(rights_url)) {
        copyrightIssues.push({
          axis: 'copyright',
          path: joinPath(prefix, 'source.rights_url'),
          reason: 'invalid_rights_url',
          message: 'Rights reference URL must be a safe public HTTPS URL',
        });
      }
      if (input.requireLicense && !license) {
        copyrightIssues.push({
          axis: 'copyright',
          path: joinPath(prefix, 'source.license'),
          reason: 'missing_license',
          message: 'Schema v2 manifests require an explicit verified license identifier',
        });
      }
      if (license) {
        const normalized = normalizeApprovedLicense(license);
        if (!normalized) {
          copyrightIssues.push({
            axis: 'copyright',
            path: joinPath(prefix, 'source.license'),
            reason: 'invalid_license',
            message: `License "${license}" is not in the approved open/internal license allowlist`,
          });
        } else if (url && normalized === 'FluentDuo-Internal') {
          copyrightIssues.push({
            axis: 'copyright',
            path: joinPath(prefix, 'source.license'),
            reason: 'invalid_license',
            message: 'External URL sources cannot declare FluentDuo-Internal license',
          });
        } else {
          copyrightNotes.push(`License ${normalized} · Publisher: ${publisher}`);
        }
      } else {
        copyrightNotes.push(`Publisher: ${publisher} · Usage verified`);
      }

      const combinedText = `${input.title} ${publisher} ${srcTitle} ${usage}`;
      if (COPYRIGHT_LEAK_RE.test(combinedText)) {
        copyrightIssues.push({
          axis: 'copyright',
          path: joinPath(prefix, 'source.usage'),
          reason: 'copyright_violation',
          message: 'Detected disallowed third-party confidential/copyrighted exam markers',
        });
      }
    }
  } else {
    let retrievedCount = 0;
    let generatedCount = 0;
    for (const [idx, q] of input.questions.entries()) {
      const qPath = joinPath(prefix, `questions.${idx}`);
      if (q.provenance === 'retrieved') {
        retrievedCount += 1;
        if (!q.source_paper_id) {
          copyrightIssues.push({
            axis: 'copyright',
            path: `${qPath}.source_paper_id`,
            reason: 'missing_provenance',
            message: 'Retrieved questions must reference their verified source bank paper ID',
          });
        }
      } else {
        generatedCount += 1;
      }
      if (COPYRIGHT_LEAK_RE.test(`${q.passage ?? ''} ${q.prompt}`)) {
        copyrightIssues.push({
          axis: 'copyright',
          path: `${qPath}.prompt`,
          reason: 'copyright_violation',
          message: 'Question text contains restricted third-party copyright leak markers',
        });
      }
    }
    copyrightNotes.push(
      `Provenance: ${retrievedCount} từ kho R2 đã kiểm định, ${generatedCount} biên soạn AI mới`,
    );
  }

  // ==================== AXIS 4: RUBRIC (Tiêu chí chấm điểm) ====================
  let essayCount = 0;
  let structuredRubricCount = 0;
  for (const [idx, q] of input.questions.entries()) {
    const qPath = joinPath(prefix, `questions.${idx}`);
    if (q.rubric) {
      structuredRubricCount += 1;
      const parsedRubric = examQuestionRubricSchema.safeParse(q.rubric);
      if (!parsedRubric.success) {
        rubricIssues.push({
          axis: 'rubric',
          path: `${qPath}.rubric`,
          reason: 'invalid_rubric',
          message: parsedRubric.error.issues[0]?.message ?? 'Invalid rubric structure',
        });
      } else {
        const rubric = parsedRubric.data;
        if (
          rubric.min_words !== undefined &&
          rubric.max_words !== undefined &&
          rubric.min_words > rubric.max_words
        ) {
          rubricIssues.push({
            axis: 'rubric',
            path: `${qPath}.rubric.min_words`,
            reason: 'invalid_rubric',
            message: 'Rubric min_words cannot exceed max_words',
          });
        }
        const codes = new Set<string>();
        for (const [cIdx, criterion] of rubric.criteria.entries()) {
          const normCode = criterion.code.toLowerCase();
          if (codes.has(normCode)) {
            rubricIssues.push({
              axis: 'rubric',
              path: `${qPath}.rubric.criteria.${cIdx}.code`,
              reason: 'invalid_rubric',
              message: `Duplicate rubric criterion code "${criterion.code}"`,
            });
          }
          codes.add(normCode);
          if (
            containsPromptInjectionMarkup(criterion.title) ||
            containsPromptInjectionMarkup(criterion.description) ||
            (criterion.band_descriptors ?? []).some((d) => containsPromptInjectionMarkup(d))
          ) {
            rubricIssues.push({
              axis: 'rubric',
              path: `${qPath}.rubric.criteria.${cIdx}`,
              reason: 'prompt_injection',
              message: 'Prompt injection markup detected in rubric criterion',
            });
          }
        }
        if (rubric.sample_answer && containsPromptInjectionMarkup(rubric.sample_answer)) {
          rubricIssues.push({
            axis: 'rubric',
            path: `${qPath}.rubric.sample_answer`,
            reason: 'prompt_injection',
            message: 'Prompt injection markup detected in rubric sample answer',
          });
        }
      }
    }
    if (q.question_type === 'essay') {
      essayCount += 1;
      if (!q.rubric) {
        if (input.requireStructuredRubric) {
          rubricIssues.push({
            axis: 'rubric',
            path: `${qPath}.rubric`,
            reason: 'missing_rubric',
            message: 'Essay / productive questions require a structured grading rubric',
          });
        } else if (!q.explanation?.trim()) {
          rubricIssues.push({
            axis: 'rubric',
            path: `${qPath}.explanation`,
            reason: 'missing_rubric',
            message: 'Essay questions require grading criteria or rubric notes',
          });
        }
      }
    }
  }
  rubricNotes.push(
    essayCount > 0
      ? `${structuredRubricCount}/${essayCount} câu tự luận/sản sinh có rubric cấu trúc`
      : '100% câu hỏi chấm khách quan theo đáp án chuẩn',
  );

  const buildAxis = (
    issues: ContentValidationIssue[],
    notes: string[],
  ): ContentValidationAxisResult => ({
    passed: issues.length === 0,
    score: issues.length === 0 ? 100 : Math.max(0, 100 - issues.length * 25),
    notes,
    issues,
  });

  const axes = {
    difficulty: buildAxis(difficultyIssues, difficultyNotes),
    accuracy: buildAxis(accuracyIssues, accuracyNotes),
    copyright: buildAxis(copyrightIssues, copyrightNotes),
    rubric: buildAxis(rubricIssues, rubricNotes),
  };
  const issues = [...difficultyIssues, ...accuracyIssues, ...copyrightIssues, ...rubricIssues];

  return {
    passed: issues.length === 0,
    validated_at: input.nowIso ?? new Date().toISOString(),
    axes,
    issues,
  };
}

export function summarizeContentValidation(
  report: ContentValidationReport,
): ContentValidationSummary {
  const passedAxes = [
    report.axes.difficulty.passed && 'Độ khó',
    report.axes.accuracy.passed && 'Chính xác',
    report.axes.copyright.passed && 'Bản quyền',
    report.axes.rubric.passed && 'Rubric',
  ].filter(Boolean);
  return {
    passed: report.passed,
    difficulty_ok: report.axes.difficulty.passed,
    accuracy_ok: report.axes.accuracy.passed,
    copyright_ok: report.axes.copyright.passed,
    rubric_ok: report.axes.rubric.passed,
    summary: report.passed
      ? `Đạt kiểm định 4 trục (${passedAxes.join(' · ')})`
      : `Cần rà soát ${report.issues.length} lỗi kiểm định (${passedAxes.length}/4 trục đạt)`,
  };
}

export function buildDefaultRubricForQuestion(
  skill: Skill,
  examTrack: 'ielts' | 'toeic' | 'cefr' | 'general',
  maxPoints: number,
  sampleAnswer?: string,
): ExamQuestionRubric {
  const perCriterion = Math.max(0.5, Math.round((maxPoints / 4) * 100) / 100);
  if (skill === 'speaking') {
    return {
      scale: examTrack === 'ielts' ? 'ielts_band_9' : 'points',
      min_words: 45,
      max_words: 220,
      ...(sampleAnswer ? { sample_answer: sampleAnswer } : {}),
      criteria: [
        {
          code: 'fluency_coherence',
          title: 'Fluency & Coherence',
          description: 'Trả lời trôi chảy, phát triển ý đầy đủ và liên kết mạch lạc.',
          max_points: perCriterion,
        },
        {
          code: 'lexical_resource',
          title: 'Lexical Resource',
          description: 'Sử dụng từ vựng tự nhiên, đúng ngữ cảnh và có collocation phù hợp.',
          max_points: perCriterion,
        },
        {
          code: 'grammatical_range',
          title: 'Grammatical Range & Accuracy',
          description: 'Đa dạng cấu trúc câu và hạn chế lỗi ngữ pháp gây hiểu nhầm.',
          max_points: perCriterion,
        },
        {
          code: 'task_relevance',
          title: 'Task Relevance & Pronunciation Clarity',
          description: 'Bám sát câu hỏi, nhấn trọng âm và diễn đạt rõ ràng tự tin.',
          max_points: perCriterion,
        },
      ],
    };
  }
  return {
    scale: examTrack === 'ielts' ? 'ielts_band_9' : 'points',
    min_words: examTrack === 'ielts' ? 120 : 60,
    max_words: examTrack === 'ielts' ? 320 : 180,
    ...(sampleAnswer ? { sample_answer: sampleAnswer } : {}),
    criteria: [
      {
        code: 'task_achievement',
        title: 'Task Achievement',
        description: 'Trả lời đầy đủ yêu cầu đề bài, nêu lập trường rõ và có dẫn chứng.',
        max_points: perCriterion,
      },
      {
        code: 'coherence_cohesion',
        title: 'Coherence & Cohesion',
        description: 'Bố cục đoạn văn rõ ràng, dùng từ nối tự nhiên và logic.',
        max_points: perCriterion,
      },
      {
        code: 'lexical_resource',
        title: 'Lexical Resource',
        description: 'Dùng từ vựng học thuật/chuyên môn chính xác, tránh lặp từ.',
        max_points: perCriterion,
      },
      {
        code: 'grammatical_range',
        title: 'Grammatical Range & Accuracy',
        description: 'Kết hợp câu đơn và câu phức đúng thì, đúng chính tả và dấu câu.',
        max_points: perCriterion,
      },
    ],
  };
}
