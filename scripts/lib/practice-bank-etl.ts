import { createHash } from 'node:crypto';
import type {
  ExamQuestionRubric,
  ExamSourceMetadata,
} from '../../apps/api/src/modules/exams/content-validation.policy';
import type {
  CefrLevel,
  ExamOption,
  ExamQuestionType,
  ExamTrack,
} from '../../apps/api/src/modules/exams/exams.dto';
import type {
  DeepQuestionRecord,
  DeepStimulusGroupRecord,
} from '../../apps/api/src/modules/first-conversation/deep-assessment.types';
import type { Skill } from '../../apps/api/src/modules/learning/learning.public';

export interface ManifestAttachmentEntry {
  id: string;
  question_id: string | null;
  file_name: string;
  mime_type: string;
  local_path: string;
  sha256: string;
  alt_text?: string | undefined;
}

export interface ManifestQuestionEntry {
  id: string;
  skill: Skill;
  question_type: ExamQuestionType;
  passage: string | null;
  prompt: string;
  options: ExamOption[];
  correct_answer: string | null;
  accepted_answers?: string[] | undefined;
  explanation: string;
  points: number;
  cefr_level?: CefrLevel | undefined;
  topics?: string[] | undefined;
  transcript?: string | null | undefined;
  audio_attachment_id?: string | null | undefined;
  rubric?: ExamQuestionRubric | null | undefined;
}

export interface ManifestPaperEntry {
  id: string;
  title: string;
  summary: string;
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  duration_minutes: number;
  pass_percent: number;
  is_timed: boolean;
  topics: string[];
  source: ExamSourceMetadata;
  attachments?: ManifestAttachmentEntry[] | undefined;
  questions: ManifestQuestionEntry[];
}

export interface PracticeBankManifestV2 {
  schema_version: 2;
  papers: ManifestPaperEntry[];
}

export function deterministicUuid(seed: string): string {
  const hex = createHash('sha256').update(`fluentduo-practice-bank:${seed}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function truncateCleanly(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  const minSentenceIdx = Math.floor(maxLen * 0.72);
  const sentenceEnd = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? '),
  );
  if (sentenceEnd >= minSentenceIdx) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }
  const minWordIdx = Math.floor(maxLen * 0.6);
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace >= minWordIdx) {
    return slice
      .slice(0, lastSpace)
      .replace(/[,;:\-–—(]+$/, '')
      .trim();
  }
  return slice.trim();
}

export function sanitizeExamText(raw: string | null | undefined, maxLen: number): string {
  if (!raw) return '';
  const cleaned = raw
    .replace(/<[^>]{1,120}>/g, ' ')
    .replace(/\uFFFD/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return truncateCleanly(cleaned, maxLen);
}

export function sanitizeSingleLine(raw: string | null | undefined, maxLen: number): string {
  return sanitizeExamText(raw, maxLen).replace(/\s+/g, ' ').trim();
}

function stripOptionPrefix(text: string): string {
  return text.replace(/^[A-Fa-f][.)]\s+/, '').trim();
}

function stripLeadingNumber(text: string): string {
  return text.replace(/^\d+[.)]\s+/, '').trim();
}

function cleanTopics(items: Array<string | null | undefined>, max = 8): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = sanitizeSingleLine(item, 72);
    if (clean.length < 2) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

export function isNearDuplicatePrompt(a: string, b: string, threshold = 0.7): boolean {
  const toTokens = (raw: string) =>
    new Set(
      raw
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 3),
    );
  const setA = toTokens(a);
  const setB = toTokens(b);
  if (setA.size === 0 || setB.size === 0) return false;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 && intersection / union >= threshold;
}

function makeWritingRubric(input: {
  examTrack: ExamTrack;
  points: number;
  minWords?: number;
  maxWords?: number;
  bandDescriptors?: readonly string[];
  sampleAnswer?: string;
  task1?: boolean;
}): ExamQuestionRubric {
  const per = Math.round((input.points / 4) * 100) / 100;
  const descriptors = (input.bandDescriptors ?? [])
    .map((s) => sanitizeSingleLine(s, 240))
    .filter((d) => d.length >= 12);

  return {
    scale: input.examTrack === 'ielts' ? 'ielts_band_9' : 'points',
    min_words: input.minWords ?? (input.examTrack === 'ielts' ? 200 : 80),
    max_words: input.maxWords ?? (input.examTrack === 'ielts' ? 350 : 200),
    ...(input.sampleAnswer ? { sample_answer: sanitizeExamText(input.sampleAnswer, 3500) } : {}),
    criteria: [
      {
        code: input.task1 ? 'task_achievement' : 'task_response',
        title: input.task1 ? 'Task Achievement' : 'Task Response',
        description: input.task1
          ? 'Present a clear overview of the main trends, accurately report key figures, and make relevant comparisons from the visual data.'
          : 'Address every part of the prompt with a clear position and well-extended supporting arguments.',
        max_points: per,
        ...(descriptors.length > 0 ? { band_descriptors: descriptors.slice(0, 4) } : {}),
      },
      {
        code: 'coherence_cohesion',
        title: 'Coherence & Cohesion',
        description:
          'Organize ideas into logical paragraphs with clear central topics and natural cohesive devices.',
        max_points: per,
      },
      {
        code: 'lexical_resource',
        title: 'Lexical Resource',
        description:
          'Use precise academic vocabulary, natural collocations, and effective paraphrasing with minimal repetition.',
        max_points: per,
      },
      {
        code: 'grammatical_range',
        title: 'Grammatical Range & Accuracy',
        description:
          'Combine simple and complex sentence structures accurately with controlled punctuation and tense consistency.',
        max_points: per,
      },
    ],
  };
}

function makeSpeakingRubric(input: {
  examTrack: ExamTrack;
  points: number;
  minWords?: number;
  maxWords?: number;
  sampleAnswer?: string;
  guidance?: string;
  bandDescriptors?: readonly string[];
}): ExamQuestionRubric {
  const per = Math.round((input.points / 4) * 100) / 100;
  const descriptors = (input.bandDescriptors ?? [])
    .map((s) => sanitizeSingleLine(s, 240))
    .filter((d) => d.length >= 12);

  return {
    scale: input.examTrack === 'ielts' ? 'ielts_band_9' : 'points',
    min_words: input.minWords ?? 45,
    max_words: input.maxWords ?? 220,
    ...(input.sampleAnswer ? { sample_answer: sanitizeExamText(input.sampleAnswer, 3000) } : {}),
    criteria: [
      {
        code: 'fluency_coherence',
        title: 'Fluency & Coherence',
        description: sanitizeSingleLine(
          input.guidance ||
            'Develop the spoken answer naturally with logical transitions and minimal hesitation.',
          450,
        ),
        max_points: per,
        ...(descriptors.length > 0 ? { band_descriptors: descriptors.slice(0, 4) } : {}),
      },
      {
        code: 'lexical_resource',
        title: 'Lexical Resource',
        description:
          'Use topic-appropriate expressions, idiomatic phrasing, and accurate word choices.',
        max_points: per,
      },
      {
        code: 'grammatical_range',
        title: 'Grammatical Range & Accuracy',
        description:
          'Use varied spoken sentence structures with accurate verb tenses and clause linking.',
        max_points: per,
      },
      {
        code: 'pronunciation_delivery',
        title: 'Pronunciation & Delivery',
        description:
          'Articulate clearly with appropriate sentence stress, natural rhythm, and communicative tone.',
        max_points: per,
      },
    ],
  };
}

// ==================== 1. IELTS ACADEMIC READING (irfanhossainsust, MIT) ====================

export interface IrfanReadingRow {
  id: string;
  subject_area?: string;
  topic?: string;
  difficulty?: string;
  title?: string;
  subtitle?: string;
  paragraphs?: Array<{ label: string; text: string }>;
  question_groups?: Array<{
    type?: string;
    instructions?: string;
    options?: Array<{ label: string; text: string }>;
    questions?: Array<{
      number?: number;
      question?: string;
      options?: Array<{ label: string; text: string }>;
      answer?: string;
      evidence?: string;
      paragraph?: string;
      explanation?: string;
    }>;
  }>;
}

export function dedupeIrfanRowsBySubjectArea(rows: readonly IrfanReadingRow[]): IrfanReadingRow[] {
  const seenDomains = new Set<string>();
  const unique: IrfanReadingRow[] = [];
  for (const row of rows) {
    if (!row.id || !Array.isArray(row.paragraphs) || !Array.isArray(row.question_groups)) continue;
    const domainKey = sanitizeSingleLine(
      row.subject_area || row.topic || row.id,
      120,
    ).toLowerCase();
    if (!domainKey || seenDomains.has(domainKey)) continue;
    seenDomains.add(domainKey);
    unique.push(row);
  }
  return unique;
}

export function dedupeIrfanRowsByTopic(
  rows: readonly IrfanReadingRow[],
  options?: {
    excludeIds?: ReadonlySet<string>;
    preferNewSubjectAreas?: ReadonlySet<string>;
  },
): IrfanReadingRow[] {
  const seenIds = new Set<string>(options?.excludeIds ?? []);
  const seenTopics = new Set<string>();
  const unseenDomainRows: IrfanReadingRow[] = [];
  const otherTopicRows: IrfanReadingRow[] = [];
  const existingDomains = new Set<string>(
    Array.from(options?.preferNewSubjectAreas ?? []).map((d) => d.toLowerCase()),
  );

  for (const row of rows) {
    if (!row.id || !Array.isArray(row.paragraphs) || !Array.isArray(row.question_groups)) continue;
    if (seenIds.has(row.id)) continue;
    const topicKey = sanitizeSingleLine(row.topic || row.title || row.id, 140).toLowerCase();
    if (!topicKey || seenTopics.has(topicKey)) continue;
    seenIds.add(row.id);
    seenTopics.add(topicKey);
    const domainKey = sanitizeSingleLine(row.subject_area || '', 120).toLowerCase();
    if (domainKey && !existingDomains.has(domainKey)) {
      existingDomains.add(domainKey);
      unseenDomainRows.push(row);
    } else {
      otherTopicRows.push(row);
    }
  }
  return [...unseenDomainRows, ...otherTopicRows];
}

export function transformIrfanReadingRows(
  rows: readonly IrfanReadingRow[],
  verifiedOn: string,
  options?: {
    track?: ExamTrack;
    cefrOverride?: CefrLevel;
    idPrefix?: string;
    dedupeBySubjectArea?: boolean;
  },
): ManifestPaperEntry[] {
  const track = options?.track ?? 'ielts';
  const idPrefix = options?.idPrefix ?? `irfan-${track}`;
  const inputRows = options?.dedupeBySubjectArea ? dedupeIrfanRowsBySubjectArea(rows) : rows;
  const papers: ManifestPaperEntry[] = [];

  for (const row of inputRows) {
    if (!row.id || !Array.isArray(row.paragraphs) || !Array.isArray(row.question_groups)) continue;
    const rawPassage = row.paragraphs
      .map((p) => `[${sanitizeSingleLine(p.label, 8)}] ${sanitizeExamText(p.text, 1400)}`)
      .join('\n\n');
    const passage = sanitizeExamText(rawPassage, 5980);
    if (passage.length < 200) continue;

    const cefr: CefrLevel =
      options?.cefrOverride ?? (row.difficulty?.toLowerCase() === 'medium' ? 'B2' : 'C1');
    const questions: ManifestQuestionEntry[] = [];
    const seenPrompts = new Set<string>();

    for (const group of row.question_groups) {
      const groupType = (group.type ?? '').toLowerCase();
      const groupOptions = Array.isArray(group.options) ? group.options : [];
      for (const q of group.questions ?? []) {
        if (questions.length >= 10) break;
        const promptText = sanitizeSingleLine(q.question, 1600);
        const answerRaw = sanitizeSingleLine(q.answer, 200);
        if (promptText.length < 10 || !answerRaw) continue;

        let qType: ExamQuestionType | null = null;
        let mappedOptions: ExamOption[] = [];
        let correctAnswer = answerRaw;

        if (groupType === 'yes_no_not_given' || groupType === 'true_false_not_given') {
          const isYesNo = groupType === 'yes_no_not_given';
          const upper = answerRaw.toUpperCase().replace(/\s+/g, ' ');
          const validKeys = isYesNo ? ['YES', 'NO', 'NOT GIVEN'] : ['TRUE', 'FALSE', 'NOT GIVEN'];
          if (!validKeys.includes(upper)) continue;
          qType = 'mcq';
          mappedOptions = isYesNo
            ? [
                { key: 'YES', text: 'YES — agrees with the writer’s views' },
                { key: 'NO', text: 'NO — contradicts the writer’s views' },
                { key: 'NOT GIVEN', text: 'NOT GIVEN — impossible to know from the passage' },
              ]
            : [
                { key: 'TRUE', text: 'TRUE — agrees with the information' },
                { key: 'FALSE', text: 'FALSE — contradicts the information' },
                { key: 'NOT GIVEN', text: 'NOT GIVEN — no information in the passage' },
              ];
          correctAnswer = upper;
        } else {
          const rawChoices =
            Array.isArray(q.options) && q.options.length >= 2 ? q.options : groupOptions;
          if (rawChoices.length >= 2 && rawChoices.length <= 6) {
            const candidateOpts: ExamOption[] = [];
            const keys = new Set<string>();
            const texts = new Set<string>();
            for (const c of rawChoices) {
              const key = sanitizeSingleLine(c.label, 16).toUpperCase();
              const text = sanitizeSingleLine(c.text, 460);
              if (!key || !text || keys.has(key) || texts.has(text.toLowerCase())) continue;
              keys.add(key);
              texts.add(text.toLowerCase());
              candidateOpts.push({ key, text });
            }
            const normAns = answerRaw.toUpperCase();
            if (candidateOpts.length >= 2 && keys.has(normAns)) {
              qType = 'mcq';
              mappedOptions = candidateOpts;
              correctAnswer = normAns;
            }
          }
        }

        if (!qType) continue;
        const promptPrefix =
          groupType === 'yes_no_not_given'
            ? 'YES / NO / NOT GIVEN: '
            : groupType === 'true_false_not_given'
              ? 'TRUE / FALSE / NOT GIVEN: '
              : groupType.startsWith('matching')
                ? 'Match statement: '
                : '';
        const finalPrompt = sanitizeSingleLine(`${promptPrefix}${promptText}`, 1900);
        const fp = finalPrompt.toLowerCase();
        if (seenPrompts.has(fp)) continue;
        seenPrompts.add(fp);

        const explanationParts = [
          q.paragraph ? `[Paragraph ${sanitizeSingleLine(q.paragraph, 8)}]` : '',
          sanitizeSingleLine(q.explanation, 900),
          q.evidence ? `Evidence: "${sanitizeSingleLine(q.evidence, 600)}"` : '',
        ].filter(Boolean);

        questions.push({
          id: deterministicUuid(`${idPrefix}:${row.id}:q:${q.number ?? questions.length + 1}`),
          skill: 'reading',
          question_type: qType,
          passage,
          prompt: finalPrompt,
          options: mappedOptions,
          correct_answer: correctAnswer,
          explanation: sanitizeExamText(
            explanationParts.join(' — ') ||
              'Matches evidence directly stated in the reading passage.',
            1900,
          ),
          points: 1,
          cefr_level: cefr,
          topics: cleanTopics([row.subject_area, row.topic], 4),
        });
      }
    }

    if (questions.length < 4) continue;

    const cleanTitle = sanitizeSingleLine(row.title || row.topic || row.id, 110);
    const trackTag = track === 'cefr' ? `CEFR ${cefr} Reading` : `IELTS Reading (${cefr})`;
    papers.push({
      id: deterministicUuid(`${idPrefix}:paper:${row.id}`),
      title: sanitizeSingleLine(`${trackTag} · ${cleanTitle}`, 160),
      summary: sanitizeSingleLine(
        row.subtitle ||
          `Bài đọc học thuật chủ đề ${row.subject_area || row.topic || 'Academic Reading'} kèm dẫn chứng từng đoạn và giải thích chi tiết.`,
        580,
      ),
      exam_track: track,
      cefr_level: cefr,
      duration_minutes: Math.min(30, Math.max(15, questions.length * 2)),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics([row.subject_area, row.topic, 'academic reading'], 8),
      source: {
        publisher: 'HuggingFace · irfanhossainsust',
        title: 'ielts-style-reading-passage3',
        url: 'https://huggingface.co/datasets/irfanhossainsust/ielts-style-reading-passage3',
        rights_url:
          'https://huggingface.co/datasets/irfanhossainsust/ielts-style-reading-passage3/blob/main/README.md',
        license: 'MIT',
        usage:
          'Open MIT-licensed IELTS-style academic reading passages adapted for FluentDuo R2 practice bank.',
        verified_on: verifiedOn,
      },
      questions,
    });
  }

  return papers;
}

// ==================== 2. UNI-MOE LISTENING WITH REAL WAV AUDIO (Apache-2.0) ====================

export interface UniMoeListeningRow {
  audio: string;
  exam?: string;
  title?: number;
  subtitle?: number;
  text: string;
  prompt?: string;
  question: string;
  A: string;
  B: string;
  C: string;
  answer: string;
}

export interface VerifiedAudioAssetRef {
  fileName: string;
  localPath: string;
  sha256: string;
}

export function transformUniMoeListeningPapers(
  items: ReadonlyArray<{
    row: UniMoeListeningRow;
    audioAsset: VerifiedAudioAssetRef;
  }>,
  verifiedOn: string,
  specs: ReadonlyArray<{
    slug: string;
    title: string;
    summary: string;
    exam_track: ExamTrack;
    cefr_level: CefrLevel;
    topics: string[];
    sliceStart: number;
    sliceCount: number;
  }>,
): ManifestPaperEntry[] {
  const papers: ManifestPaperEntry[] = [];

  for (const spec of specs) {
    const chunk = items.slice(spec.sliceStart, spec.sliceStart + spec.sliceCount);
    if (chunk.length === 0) continue;

    const questions: ManifestQuestionEntry[] = [];
    const attachments: ManifestAttachmentEntry[] = [];
    const seenPrompts = new Set<string>();

    for (const [idx, entry] of chunk.entries()) {
      const { row, audioAsset } = entry;
      const optA = sanitizeSingleLine(stripOptionPrefix(row.A), 400);
      const optB = sanitizeSingleLine(stripOptionPrefix(row.B), 400);
      const optC = sanitizeSingleLine(stripOptionPrefix(row.C), 400);
      const ans = sanitizeSingleLine(row.answer, 4).toUpperCase();
      if (!optA || !optB || !optC || !['A', 'B', 'C'].includes(ans)) continue;
      if (new Set([optA.toLowerCase(), optB.toLowerCase(), optC.toLowerCase()]).size !== 3) {
        continue;
      }

      const rawPrompt = sanitizeSingleLine(stripLeadingNumber(row.question), 1600);
      if (rawPrompt.length < 6) continue;
      const finalPrompt = `[Audio ${idx + 1}] ${rawPrompt}`;
      if (seenPrompts.has(finalPrompt.toLowerCase())) continue;
      seenPrompts.add(finalPrompt.toLowerCase());

      const qId = deterministicUuid(`unimoe:${spec.slug}:q:${row.audio}:${idx}`);
      const attId = deterministicUuid(`unimoe:${spec.slug}:att:${row.audio}:${idx}`);
      const transcript = sanitizeExamText(row.text, 5500);

      attachments.push({
        id: attId,
        question_id: qId,
        file_name: audioAsset.fileName,
        mime_type: 'audio/wav',
        local_path: audioAsset.localPath,
        sha256: audioAsset.sha256,
      });

      questions.push({
        id: qId,
        skill: 'listening',
        question_type: 'mcq',
        passage: null,
        prompt: finalPrompt,
        options: [
          { key: 'A', text: optA },
          { key: 'B', text: optB },
          { key: 'C', text: optC },
        ],
        correct_answer: ans,
        explanation: sanitizeExamText(
          `Đáp án đúng là ${ans}. Kiểm tra transcript hội thoại: "${sanitizeSingleLine(transcript, 400)}"`,
          1800,
        ),
        points: 1,
        cefr_level: spec.cefr_level,
        topics: cleanTopics([...spec.topics, 'listening comprehension'], 6),
        transcript,
        audio_attachment_id: attId,
      });
    }

    if (questions.length < 2) continue;

    papers.push({
      id: deterministicUuid(`unimoe:paper:${spec.slug}`),
      title: sanitizeSingleLine(spec.title, 160),
      summary: sanitizeSingleLine(spec.summary, 580),
      exam_track: spec.exam_track,
      cefr_level: spec.cefr_level,
      duration_minutes: Math.max(10, questions.length * 3),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics([...spec.topics, 'listening'], 8),
      source: {
        publisher: 'HuggingFace · Uni-MoE',
        title: 'College-Entrance-English-Examination-Listening-Part',
        url: 'https://huggingface.co/datasets/Uni-MoE/College-Entrance-English-Examination-Listening-Part',
        rights_url:
          'https://huggingface.co/datasets/Uni-MoE/College-Entrance-English-Examination-Listening-Part/blob/main/README.md',
        license: 'Apache-2.0',
        usage:
          'Apache-2.0 licensed English listening audio recordings, transcripts, and MCQ keys verified for FluentDuo R2.',
        verified_on: verifiedOn,
      },
      attachments,
      questions,
    });
  }

  return papers;
}

// ==================== 3. CHILLIES IELTS WRITING TASK 2 (CC-BY-4.0) ====================

export interface ChilliesWritingRow {
  essay_id?: string;
  topic?: string;
  question?: string;
  essay_text?: string;
  gpt_advices?: string[];
  gpt_positive_highlights?: string[];
  overall_band?: number;
}

export function transformChilliesWritingRows(
  rows: readonly ChilliesWritingRow[],
  verifiedOn: string,
  specs: ReadonlyArray<{
    slug: string;
    title: string;
    exam_track: ExamTrack;
    cefr_level: CefrLevel;
    sliceStart: number;
    sliceCount: number;
  }>,
  excludePrompts: readonly string[] = [],
): ManifestPaperEntry[] {
  const uniqueRows: Array<{ row: ChilliesWritingRow; question: string }> = [];
  for (const row of rows) {
    const q = sanitizeSingleLine(row.question, 1600);
    if (q.length < 30) continue;
    if (excludePrompts.some((prev) => isNearDuplicatePrompt(prev, q, 0.65))) continue;
    if (uniqueRows.some((prev) => isNearDuplicatePrompt(prev.question, q, 0.65))) continue;
    uniqueRows.push({ row, question: q });
  }

  const papers: ManifestPaperEntry[] = [];
  for (const spec of specs) {
    const chunk = uniqueRows.slice(spec.sliceStart, spec.sliceStart + spec.sliceCount);
    if (chunk.length === 0) continue;

    const topics: string[] = [];
    const promptTag =
      spec.exam_track === 'ielts' ? 'IELTS Writing Task 2' : `CEFR ${spec.cefr_level} Essay`;
    const questions: ManifestQuestionEntry[] = chunk.map(({ row, question }, idx) => {
      const topic = sanitizeSingleLine(row.topic || 'Academic Argument', 64);
      topics.push(topic);
      const useSample =
        typeof row.overall_band === 'number' && row.overall_band >= 7.0 && row.essay_text;

      return {
        id: deterministicUuid(`chillies:${spec.slug}:q:${row.essay_id ?? idx}`),
        skill: 'writing',
        question_type: 'essay',
        passage: null,
        prompt: sanitizeSingleLine(
          `[${promptTag} · ${topic}] ${question} (Write 200–300 words.)`,
          1900,
        ),
        options: [],
        correct_answer: null,
        explanation:
          'Bài viết được chấm theo 4 tiêu chí chuẩn: Task Response (trả lời đủ ý và nêu lập trường rõ), Coherence & Cohesion (bố cục mạch lạc, liên kết tự nhiên), Lexical Resource (từ vựng học thuật chính xác) và Grammatical Range & Accuracy.',
        points: spec.exam_track === 'ielts' ? 9 : 8,
        cefr_level: spec.cefr_level,
        topics: cleanTopics([topic, 'writing task 2', 'essay'], 5),
        rubric: makeWritingRubric({
          examTrack: spec.exam_track,
          points: spec.exam_track === 'ielts' ? 9 : 8,
          bandDescriptors: [
            'Present a clear position throughout the essay and fully address every part of the prompt.',
            'Support main arguments with specific, relevant real-world examples and logical paragraphing.',
          ],
          ...(useSample ? { sampleAnswer: row.essay_text } : {}),
        }),
      };
    });

    papers.push({
      id: deterministicUuid(`chillies:paper:${spec.slug}`),
      title: sanitizeSingleLine(spec.title, 160),
      summary: sanitizeSingleLine(
        `Bộ đề luyện viết học thuật (${spec.cefr_level}) kèm Rubric 4 tiêu chí chuẩn hóa và hướng dẫn phát triển lập luận.`,
        580,
      ),
      exam_track: spec.exam_track,
      cefr_level: spec.cefr_level,
      duration_minutes: Math.min(60, questions.length * 25),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics([...topics, `${spec.exam_track} writing`, 'essay rubric'], 8),
      source: {
        publisher: 'HuggingFace · chillies',
        title: 'ielts-writing-task2-essays',
        url: 'https://huggingface.co/datasets/chillies/ielts-writing-task2-essays',
        rights_url: 'https://creativecommons.org/licenses/by/4.0/',
        license: 'CC-BY-4.0',
        usage:
          'CC-BY-4.0 IELTS Writing Task 2 prompts and examiner rubric guidance packaged for FluentDuo R2.',
        verified_on: verifiedOn,
      },
      questions,
    });
  }

  return papers;
}

// ==================== 4. JACKRONG IELTS WRITING FEEDBACK (Apache-2.0) ====================

export interface JackrongWritingRow {
  id?: string;
  topic?: string;
  evaluation?: string;
  band?: string;
}

export interface JackrongWritingPaperSpec {
  slug: string;
  title: string;
  summary: string;
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  topics: string[];
  sliceStart: number;
  sliceCount: number;
}

export function transformJackrongWritingRows(
  rows: readonly JackrongWritingRow[],
  verifiedOn: string,
  specs?: readonly JackrongWritingPaperSpec[],
  excludePrompts: readonly string[] = [],
): ManifestPaperEntry[] {
  const uniquePrompts: Array<{ id: string; prompt: string; band: string }> = [];

  for (const [idx, row] of rows.entries()) {
    const rawTopic = row.topic ?? '';
    const firstParagraph = sanitizeSingleLine(rawTopic.split(/\n\s*\n/)[0] ?? '', 1200);
    if (firstParagraph.length < 35) continue;
    if (excludePrompts.some((prev) => isNearDuplicatePrompt(prev, firstParagraph, 0.65))) {
      continue;
    }
    if (uniquePrompts.some((prev) => isNearDuplicatePrompt(prev.prompt, firstParagraph, 0.65))) {
      continue;
    }
    uniquePrompts.push({
      id: row.id ?? `jr-${idx}`,
      prompt: firstParagraph,
      band: sanitizeSingleLine(row.band ?? '7.0', 16),
    });
  }

  if (uniquePrompts.length === 0) return [];

  if (!specs) {
    const chunk = uniquePrompts.slice(0, 3);
    const questions: ManifestQuestionEntry[] = chunk.map((item, idx) => ({
      id: deterministicUuid(`jackrong:ielts-b2-c1:q:${item.id}:${idx}`),
      skill: 'writing',
      question_type: 'essay',
      passage: null,
      prompt: sanitizeSingleLine(
        `[IELTS Examiner Writing Task 2] ${item.prompt} (Write 220–320 words with balanced analysis and concrete examples.)`,
        1900,
      ),
      options: [],
      correct_answer: null,
      explanation:
        'Hướng dẫn chấm điểm chuẩn giám khảo IELTS theo 4 tiêu chí Task Response, Coherence & Cohesion, Lexical Resource và Grammatical Range & Accuracy. Cần giữ lập trường nhất quán, mở rộng luận điểm bằng dẫn chứng cụ thể và tránh lỗi chia thì hoặc lặp từ.',
      points: 9,
      cefr_level: 'C1',
      topics: cleanTopics(['ielts writing', 'examiner feedback', 'critical essay'], 5),
      rubric: makeWritingRubric({
        examTrack: 'ielts',
        points: 9,
        minWords: 220,
        maxWords: 340,
        bandDescriptors: [
          'Use topic-specific collocations and avoid repetitive basic verbs.',
          'Maintain clear paragraphing with topic sentences and explicit evidence.',
        ],
      }),
    }));

    return [
      {
        id: deterministicUuid('jackrong:paper:ielts-writing-examiner-c1'),
        title: 'IELTS Writing Task 2 (C1) · Đề phân tích & Rubric Giám khảo',
        summary:
          'Tuyển tập đề IELTS Writing Task 2 chuẩn học thuật kèm bộ Rubric 4 tiêu chí bám sát nhận xét giám khảo.',
        exam_track: 'ielts',
        cefr_level: 'C1',
        duration_minutes: 45,
        pass_percent: 70,
        is_timed: true,
        topics: ['ielts writing', 'examiner rubric', 'academic essay'],
        source: {
          publisher: 'HuggingFace · Jackrong',
          title: 'IELTS-writing-feedback-reasoning',
          url: 'https://huggingface.co/datasets/Jackrong/IELTS-writing-feedback-reasoning',
          rights_url: 'https://www.apache.org/licenses/LICENSE-2.0',
          license: 'Apache-2.0',
          usage:
            'Apache-2.0 licensed IELTS Writing Task 2 prompts and structured examiner rubric criteria for FluentDuo R2.',
          verified_on: verifiedOn,
        },
        questions,
      },
    ];
  }

  const papers: ManifestPaperEntry[] = [];
  for (const spec of specs) {
    const chunk = uniquePrompts.slice(spec.sliceStart, spec.sliceStart + spec.sliceCount);
    if (chunk.length === 0) continue;
    const isIelts = spec.exam_track === 'ielts';
    const points = isIelts ? 9 : 8;
    const promptTag = isIelts
      ? 'IELTS Examiner Writing Task 2'
      : `CEFR ${spec.cefr_level} Academic Essay`;

    const questions: ManifestQuestionEntry[] = chunk.map((item, idx) => ({
      id: deterministicUuid(`jackrong:${spec.slug}:q:${item.id}:${idx}`),
      skill: 'writing',
      question_type: 'essay',
      passage: null,
      prompt: sanitizeSingleLine(
        `[${promptTag}] ${item.prompt} (Write 200–320 words with balanced analysis and concrete examples.)`,
        1900,
      ),
      options: [],
      correct_answer: null,
      explanation:
        'Hướng dẫn chấm điểm chuẩn học thuật theo 4 tiêu chí Task Response, Coherence & Cohesion, Lexical Resource và Grammatical Range & Accuracy. Cần giữ lập trường nhất quán, mở rộng luận điểm bằng dẫn chứng cụ thể và tránh lặp từ.',
      points,
      cefr_level: spec.cefr_level,
      topics: cleanTopics([...spec.topics, 'examiner rubric', 'critical essay'], 5),
      rubric: makeWritingRubric({
        examTrack: spec.exam_track,
        points,
        minWords: isIelts ? 220 : 160,
        maxWords: isIelts ? 340 : 280,
        bandDescriptors: [
          'Use topic-specific collocations and avoid repetitive basic verbs.',
          'Maintain clear paragraphing with topic sentences and explicit evidence.',
        ],
      }),
    }));

    papers.push({
      id: deterministicUuid(`jackrong:paper:${spec.slug}`),
      title: sanitizeSingleLine(spec.title, 160),
      summary: sanitizeSingleLine(spec.summary, 580),
      exam_track: spec.exam_track,
      cefr_level: spec.cefr_level,
      duration_minutes: Math.min(60, Math.max(25, questions.length * 20)),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics([...spec.topics, `${spec.exam_track} writing`, 'examiner rubric'], 8),
      source: {
        publisher: 'HuggingFace · Jackrong',
        title: 'IELTS-writing-feedback-reasoning',
        url: 'https://huggingface.co/datasets/Jackrong/IELTS-writing-feedback-reasoning',
        rights_url: 'https://www.apache.org/licenses/LICENSE-2.0',
        license: 'Apache-2.0',
        usage:
          'Apache-2.0 licensed IELTS Writing Task 2 prompts and structured examiner rubric criteria for FluentDuo R2.',
        verified_on: verifiedOn,
      },
      questions,
    });
  }

  return papers;
}

// ==================== 5. IELTS SPEAKING Q&A (qwertyuiopasdfg, Apache-2.0) ====================

export interface SpeakingQaRow {
  instruction?: string;
  response?: string;
}

export function transformSpeakingQaRows(
  rows: readonly SpeakingQaRow[],
  verifiedOn: string,
  specs: ReadonlyArray<{
    slug: string;
    title: string;
    summary: string;
    exam_track: ExamTrack;
    cefr_level: CefrLevel;
    topics: string[];
    sliceStart: number;
    sliceCount: number;
  }>,
  excludePrompts: readonly string[] = [],
): ManifestPaperEntry[] {
  const cleanRows: Array<{ q: string; a: string }> = [];
  for (const row of rows) {
    const q = sanitizeSingleLine(row.instruction, 1000);
    const a = sanitizeExamText(row.response, 2800);
    if (q.length < 10 || a.length < 30) continue;
    if (excludePrompts.some((prev) => isNearDuplicatePrompt(prev, q, 0.72))) continue;
    if (cleanRows.some((prev) => isNearDuplicatePrompt(prev.q, q, 0.72))) continue;
    cleanRows.push({ q, a });
  }

  const papers: ManifestPaperEntry[] = [];
  for (const spec of specs) {
    const chunk = cleanRows.slice(spec.sliceStart, spec.sliceStart + spec.sliceCount);
    if (chunk.length === 0) continue;

    const questions: ManifestQuestionEntry[] = chunk.map((item, idx) => ({
      id: deterministicUuid(`speaking-qa:${spec.slug}:q:${idx}`),
      skill: 'speaking',
      question_type: 'essay',
      passage: null,
      prompt: sanitizeSingleLine(
        `[Speaking Interview · ${spec.cefr_level}] ${item.q} (Prepare and write a natural 45–120 word spoken response with one specific reason or example.)`,
        1900,
      ),
      options: [],
      correct_answer: null,
      explanation:
        'Trả lời trực tiếp câu hỏi ở câu mở đầu, mở rộng 1–2 ý bằng lý do hoặc trải nghiệm cá nhân và dùng từ nối tự nhiên.',
      points: 4,
      cefr_level: spec.cefr_level,
      topics: cleanTopics([...spec.topics, 'speaking fluency'], 6),
      rubric: makeSpeakingRubric({
        examTrack: spec.exam_track,
        points: 4,
        sampleAnswer: item.a,
      }),
    }));

    papers.push({
      id: deterministicUuid(`speaking-qa:paper:${spec.slug}`),
      title: sanitizeSingleLine(spec.title, 160),
      summary: sanitizeSingleLine(spec.summary, 580),
      exam_track: spec.exam_track,
      cefr_level: spec.cefr_level,
      duration_minutes: Math.max(10, questions.length * 4),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics([...spec.topics, 'speaking'], 8),
      source: {
        publisher: 'HuggingFace · qwertyuiopasdfg',
        title: 'IELTs-Speaking-answer',
        url: 'https://huggingface.co/datasets/qwertyuiopasdfg/IELTs-Speaking-answer',
        rights_url: 'https://www.apache.org/licenses/LICENSE-2.0',
        license: 'Apache-2.0',
        usage:
          'Apache-2.0 licensed speaking interview questions and reference answers paired with FluentDuo 4-criterion speaking rubric.',
        verified_on: verifiedOn,
      },
      questions,
    });
  }

  return papers;
}

// ==================== 6. GOOGLE BOOLQ READING TRUE/FALSE (CC-BY-SA-3.0) ====================

export interface BoolQRow {
  question?: string;
  answer?: boolean;
  passage?: string;
}

const BOOLQ_BAD_GRAMMAR_RE =
  /(?:\bis\b[^?]{1,40}\bare\b|\bare\b[^?]{1,40}\bis\b|\bdoes\b[^?]{1,40}\bmake that\b|\bdo\b[^?]{1,40}\bis\b|\bcan\b[^?]{1,20}\bcan\b|\bthe the\b|\ba a\b)/i;
const BOOLQ_VALID_STARTER_RE =
  /^(?:is|are|was|were|do|does|did|can|could|will|would|has|have|had|should)\s+/i;

export function transformBoolQReadingRows(
  rows: readonly BoolQRow[],
  verifiedOn: string,
  specs: ReadonlyArray<{
    slug: string;
    title: string;
    summary: string;
    exam_track: ExamTrack;
    cefr_level: CefrLevel;
    topics: string[];
    sliceStart: number;
    sliceCount: number;
  }>,
  excludePrompts: readonly string[] = [],
): ManifestPaperEntry[] {
  const cleanRows: Array<{ question: string; answer: boolean; passage: string }> = [];
  for (const row of rows) {
    if (typeof row.answer !== 'boolean') continue;
    const rawQ = sanitizeSingleLine(row.question, 600);
    const passage = sanitizeExamText(row.passage, 3500);
    if (rawQ.length < 18 || rawQ.length > 140 || passage.length < 150) continue;
    if (!BOOLQ_VALID_STARTER_RE.test(rawQ) || BOOLQ_BAD_GRAMMAR_RE.test(rawQ)) continue;
    const words = rawQ.split(/\s+/);
    if (words.length < 5 || words.length > 18) continue;
    const capitalized = rawQ.charAt(0).toUpperCase() + rawQ.slice(1);
    const formattedQ = capitalized.endsWith('?') ? capitalized : `${capitalized}?`;
    if (excludePrompts.some((prev) => isNearDuplicatePrompt(prev, formattedQ, 0.7))) continue;
    if (cleanRows.some((prev) => isNearDuplicatePrompt(prev.question, formattedQ, 0.7))) continue;
    cleanRows.push({ question: formattedQ, answer: row.answer, passage });
  }

  const papers: ManifestPaperEntry[] = [];
  for (const spec of specs) {
    const chunk = cleanRows.slice(spec.sliceStart, spec.sliceStart + spec.sliceCount);
    if (chunk.length < 3) continue;

    const questions: ManifestQuestionEntry[] = chunk.map((item, idx) => ({
      id: deterministicUuid(`boolq:${spec.slug}:q:${idx}`),
      skill: 'reading',
      question_type: 'true_false',
      passage: item.passage,
      prompt: `True or False: ${item.question}`,
      options: [
        { key: 'true', text: 'Đúng (True)' },
        { key: 'false', text: 'Sai (False)' },
      ],
      correct_answer: item.answer ? 'true' : 'false',
      explanation: sanitizeExamText(
        `Căn cứ vào đoạn đọc cung cấp, nhận định trên là ${item.answer ? 'Đúng (True)' : 'Sai (False)'}.`,
        1000,
      ),
      points: 1,
      cefr_level: spec.cefr_level,
      topics: cleanTopics([...spec.topics, 'reading comprehension'], 6),
    }));

    papers.push({
      id: deterministicUuid(`boolq:paper:${spec.slug}`),
      title: sanitizeSingleLine(spec.title, 160),
      summary: sanitizeSingleLine(spec.summary, 580),
      exam_track: spec.exam_track,
      cefr_level: spec.cefr_level,
      duration_minutes: Math.max(10, questions.length * 2),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics([...spec.topics, 'reading comprehension', 'true false'], 8),
      source: {
        publisher: 'Google Research (HuggingFace · google/boolq)',
        title: 'BoolQ Reading Comprehension Benchmark',
        url: 'https://huggingface.co/datasets/google/boolq',
        rights_url: 'https://creativecommons.org/licenses/by-sa/3.0/',
        license: 'CC-BY-SA-3.0',
        usage:
          'CC-BY-SA-3.0 human-verified Wikipedia reading passages and boolean comprehension labels adapted for CEFR/General reading practice.',
        verified_on: verifiedOn,
      },
      questions,
    });
  }

  return papers;
}

// ==================== 7 & 8. INTERNAL FLUENTDUO TOEIC BANKS (Listening + Reading) ====================

export interface InternalAssetLookup {
  /** Maps public path like "/audio/deep/p1-01.wav" -> verified local asset entry */
  get(
    publicPath: string,
  ): { fileName: string; mimeType: string; localPath: string; sha256: string } | undefined;
}

export function packageInternalToeicListeningPapers(
  groups: readonly DeepStimulusGroupRecord[],
  questions: readonly DeepQuestionRecord[],
  assets: InternalAssetLookup,
  verifiedOn: string,
): ManifestPaperEntry[] {
  const groupMap = new Map(groups.map((g) => [g.groupId, g]));
  const papers: ManifestPaperEntry[] = [];

  const specs: Array<{
    slug: string;
    title: string;
    summary: string;
    cefr: CefrLevel;
    part: 1 | 2 | 3 | 4;
    groupIds: string[];
    topics: string[];
  }> = [
    {
      slug: 'toeic-p1-set1-a2',
      title: 'TOEIC Listening Part 1 · Mô tả tranh Bộ 1 (A2)',
      summary:
        '5 câu nghe mô tả hình ảnh văn phòng, hội họp và dịch vụ kèm audio WAV & ảnh thật trên R2.',
      cefr: 'A2',
      part: 1,
      groupIds: ['p1-01', 'p1-02', 'p1-03', 'p1-04', 'p1-05'],
      topics: ['toeic part 1', 'photographs', 'workplace listening'],
    },
    {
      slug: 'toeic-p1-set2-a2',
      title: 'TOEIC Listening Part 1 · Mô tả tranh Bộ 2 (A2)',
      summary:
        '4 câu nghe mô tả hình ảnh sân ga, kỹ thuật, lễ tân và kho vận kèm audio WAV & ảnh thật.',
      cefr: 'A2',
      part: 1,
      groupIds: ['p1-06', 'p1-07', 'p1-08', 'p1-09'],
      topics: ['toeic part 1', 'photographs', 'logistics'],
    },
    {
      slug: 'toeic-p2-set1-a2',
      title: 'TOEIC Listening Part 2 · Hỏi – Đáp phản xạ Bộ 1 (A2–B1)',
      summary: '8 câu hỏi – đáp ngắn công sở rèn phản xạ Wh-questions và Yes/No questions.',
      cefr: 'A2',
      part: 2,
      groupIds: ['p2-01', 'p2-02', 'p2-03', 'p2-04', 'p2-05', 'p2-06', 'p2-07', 'p2-08'],
      topics: ['toeic part 2', 'question response', 'office communication'],
    },
    {
      slug: 'toeic-p2-set2-b1',
      title: 'TOEIC Listening Part 2 · Hỏi – Đáp phản xạ Bộ 2 (B1)',
      summary:
        '7 câu hỏi – đáp gián tiếp, câu hỏi phủ định và lựa chọn trong tình huống doanh nghiệp.',
      cefr: 'B1',
      part: 2,
      groupIds: ['p2-09', 'p2-10', 'p2-11', 'p2-12', 'p2-13', 'p2-14', 'p2-15'],
      topics: ['toeic part 2', 'indirect responses', 'workplace'],
    },
    {
      slug: 'toeic-p3-set1-b1',
      title: 'TOEIC Listening Part 3 · Hội thoại ngắn Bộ 1 (B1–B2)',
      summary:
        '3 đoạn hội thoại công sở (9 câu hỏi) về demo phần mềm, đặt phòng hội nghị và giao nhận.',
      cefr: 'B1',
      part: 3,
      groupIds: ['p3-g01', 'p3-g02', 'p3-g03'],
      topics: ['toeic part 3', 'short conversations', 'business meetings'],
    },
    {
      slug: 'toeic-p3-set2-b2',
      title: 'TOEIC Listening Part 3 · Hội thoại ngắn Bộ 2 (B2)',
      summary: '3 đoạn hội thoại xử lý sự cố workshop, in ấn và đào tạo nhân sự mới (9 câu hỏi).',
      cefr: 'B2',
      part: 3,
      groupIds: ['p3-g04', 'p3-g05', 'p3-g06'],
      topics: ['toeic part 3', 'problem solving', 'operations'],
    },
    {
      slug: 'toeic-p4-set1-b2',
      title: 'TOEIC Listening Part 4 · Bài nói ngắn Bộ 1 (B2)',
      summary:
        '3 bài thông báo/hướng dẫn tại sân bay, phòng khám và tham quan nhà máy (9 câu hỏi).',
      cefr: 'B2',
      part: 4,
      groupIds: ['p4-g01', 'p4-g02', 'p4-g03'],
      topics: ['toeic part 4', 'announcements', 'short talks'],
    },
    {
      slug: 'toeic-p4-set2-b2',
      title: 'TOEIC Listening Part 4 · Bài nói ngắn Bộ 2 (B2–C1)',
      summary:
        '3 bài phát biểu về chính sách làm việc linh hoạt, bản tin kinh doanh và hội thảo sản phẩm (9 câu).',
      cefr: 'B2',
      part: 4,
      groupIds: ['p4-g04', 'p4-g05', 'p4-g06'],
      topics: ['toeic part 4', 'business news', 'webinar'],
    },
  ];

  for (const spec of specs) {
    const groupSet = new Set(spec.groupIds);
    const matchingQuestions = questions.filter((q) => groupSet.has(q.groupId));
    const manifestQuestions: ManifestQuestionEntry[] = [];
    const manifestAttachments: ManifestAttachmentEntry[] = [];
    const groupAudioAttId = new Map<string, string>();

    // For Parts 3 & 4, multiple questions share one group audio clip -> attach at paper level and link via audio_attachment_id.
    const sharedAudioParts = spec.part === 3 || spec.part === 4;

    for (const groupId of spec.groupIds) {
      const group = groupMap.get(groupId);
      if (!group?.audioPath) continue;
      const audioMeta = assets.get(group.audioPath);
      if (!audioMeta) continue;
      if (sharedAudioParts) {
        const attId = deterministicUuid(`toeic:${spec.slug}:att:audio:${groupId}`);
        groupAudioAttId.set(groupId, attId);
        manifestAttachments.push({
          id: attId,
          question_id: null,
          file_name: audioMeta.fileName,
          mime_type: audioMeta.mimeType,
          local_path: audioMeta.localPath,
          sha256: audioMeta.sha256,
        });
      }
    }

    for (const [idx, q] of matchingQuestions.entries()) {
      const group = groupMap.get(q.groupId);
      if (!group?.audioPath) continue;
      const audioMeta = assets.get(group.audioPath);
      if (!audioMeta) continue;

      const qId = deterministicUuid(`toeic:${spec.slug}:q:${q.id}`);
      let audioAttId = groupAudioAttId.get(q.groupId);
      if (!audioAttId) {
        audioAttId = deterministicUuid(`toeic:${spec.slug}:att:audio:${q.id}`);
        manifestAttachments.push({
          id: audioAttId,
          question_id: qId,
          file_name: audioMeta.fileName,
          mime_type: audioMeta.mimeType,
          local_path: audioMeta.localPath,
          sha256: audioMeta.sha256,
        });
      }

      if (group.imagePath) {
        const imgMeta = assets.get(group.imagePath);
        if (imgMeta) {
          manifestAttachments.push({
            id: deterministicUuid(`toeic:${spec.slug}:att:img:${q.id}`),
            question_id: qId,
            file_name: imgMeta.fileName,
            mime_type: imgMeta.mimeType,
            local_path: imgMeta.localPath,
            sha256: imgMeta.sha256,
            alt_text: `TOEIC Part ${spec.part} visual stimulus #${idx + 1}`,
          });
        }
      }

      // Authentic TOEIC Parts 1 & 2 never print spoken option transcripts before submission;
      // the full English spoken script stays in `transcript` (masked until submit).
      const opts: ExamOption[] = (['a', 'b', 'c', 'd'] as const)
        .filter((k) => Boolean(q.options[k]))
        .map((k) => {
          const upper = k.toUpperCase();
          if (spec.part === 1) {
            return { key: upper, text: `Nghe audio — Mô tả (${upper})` };
          }
          if (spec.part === 2) {
            return { key: upper, text: `Nghe audio — Phản hồi (${upper})` };
          }
          return {
            key: upper,
            text: sanitizeSingleLine(q.options[k], 460),
          };
        });

      const qCefr: CefrLevel =
        spec.cefr === 'A2' && q.cefr === 'C1'
          ? 'B1'
          : spec.cefr === 'B2' && q.cefr === 'A1'
            ? 'B1'
            : q.cefr;

      manifestQuestions.push({
        id: qId,
        skill: 'listening',
        question_type: 'mcq',
        passage: null,
        prompt: sanitizeSingleLine(`[${group.title} · #${idx + 1}] ${q.prompt}`, 1800),
        options: opts,
        correct_answer: q.correctAnswer.toUpperCase(),
        explanation: sanitizeExamText(q.explanationVi, 1800),
        points: 1,
        cefr_level: qCefr,
        topics: cleanTopics([...spec.topics, q.subskill], 6),
        transcript: group.transcriptEn ? sanitizeExamText(group.transcriptEn, 5500) : null,
        audio_attachment_id: audioAttId,
      });
    }

    if (manifestQuestions.length === 0) continue;

    papers.push({
      id: deterministicUuid(`toeic:paper:${spec.slug}`),
      title: spec.title,
      summary: spec.summary,
      exam_track: 'toeic',
      cefr_level: spec.cefr,
      duration_minutes: Math.max(10, manifestQuestions.length * 2),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics(spec.topics, 8),
      source: {
        publisher: 'FluentDuo Academic Team',
        title: `FluentDuo Deep Assessment TOEIC Listening (${spec.title})`,
        license: 'FluentDuo-Internal',
        usage:
          'Original FluentDuo internal TOEIC listening stimulus bank, audio WAV tracks, and photographs packaged for private R2.',
        verified_on: verifiedOn,
      },
      attachments: manifestAttachments,
      questions: manifestQuestions,
    });
  }

  return papers;
}

export function packageInternalToeicReadingPapers(
  groups: readonly DeepStimulusGroupRecord[],
  questions: readonly DeepQuestionRecord[],
  verifiedOn: string,
): ManifestPaperEntry[] {
  const groupMap = new Map(groups.map((g) => [g.groupId, g]));
  const papers: ManifestPaperEntry[] = [];

  const specs: Array<{
    slug: string;
    title: string;
    summary: string;
    cefr: CefrLevel;
    filter: (q: DeepQuestionRecord) => boolean;
    topics: string[];
  }> = [
    {
      slug: 'toeic-p5-foundation-a2',
      title: 'TOEIC Reading Part 5 · Ngữ pháp & Từ vựng nền tảng (A2)',
      summary:
        '9 câu hoàn thành câu công sở tập trung thì động từ, giới từ, so sánh và từ vựng cơ bản.',
      cefr: 'A2',
      filter: (q) => q.part === 5 && (q.cefr === 'A1' || q.cefr === 'A2'),
      topics: ['toeic part 5', 'grammar', 'vocabulary'],
    },
    {
      slug: 'toeic-p5-intermediate-b1',
      title: 'TOEIC Reading Part 5 · Ngữ pháp & Collocation công sở (B1)',
      summary: '6 câu câu điều kiện, bị động, danh động từ và liên từ trong ngữ cảnh doanh nghiệp.',
      cefr: 'B1',
      filter: (q) => q.part === 5 && q.cefr === 'B1',
      topics: ['toeic part 5', 'business grammar', 'collocations'],
    },
    {
      slug: 'toeic-p5-upper-b2',
      title: 'TOEIC Reading Part 5 · Cấu trúc nâng cao & C1 (B2)',
      summary: '9 câu phân từ rút gọn, giả định, đảo ngữ và từ vựng thương mại trình độ B2–C1.',
      cefr: 'B2',
      filter: (q) => q.part === 5 && (q.cefr === 'B2' || q.cefr === 'C1'),
      topics: ['toeic part 5', 'advanced grammar', 'corporate vocabulary'],
    },
    {
      slug: 'toeic-p6-completion-b1',
      title: 'TOEIC Reading Part 6 · Hoàn thành đoạn thông báo & Email (B1–B2)',
      summary:
        '4 đoạn văn bản công sở (16 câu điền từ & điền câu) kèm giải thích ngữ pháp tiếng Việt.',
      cefr: 'B1',
      filter: (q) => q.part === 6,
      topics: ['toeic part 6', 'text completion', 'business emails'],
    },
    {
      slug: 'toeic-p7-single-b1',
      title: 'TOEIC Reading Part 7 · Đọc hiểu văn bản đơn (B1–B2)',
      summary:
        '4 bài đọc đơn về thông báo nhân sự, hội thảo, coworking và chính sách đổi trả (12 câu).',
      cefr: 'B1',
      filter: (q) => q.part === 7 && q.groupId.startsWith('p7-s'),
      topics: ['toeic part 7', 'single passages', 'reading comprehension'],
    },
    {
      slug: 'toeic-p7-double-b2',
      title: 'TOEIC Reading Part 7 · Đọc hiểu văn bản kép đối chiếu (B2–C1)',
      summary:
        '4 cặp văn bản kép đối chiếu lịch hội nghị, hóa đơn, chính sách công tác và đặt hàng (20 câu).',
      cefr: 'B2',
      filter: (q) => q.part === 7 && q.groupId.startsWith('p7-d'),
      topics: ['toeic part 7', 'double passages', 'cross document inference'],
    },
  ];

  for (const spec of specs) {
    const matched = questions.filter(spec.filter);
    if (matched.length === 0) continue;

    const manifestQuestions: ManifestQuestionEntry[] = matched.map((q) => {
      const group = groupMap.get(q.groupId);
      const passage = group?.passages?.length
        ? sanitizeExamText(
            group.passages
              .map((p) => `[${p.label}]${p.heading ? ` ${p.heading}` : ''}\n${p.body}`)
              .join('\n\n---\n\n'),
            5800,
          )
        : null;
      const opts: ExamOption[] = (['a', 'b', 'c', 'd'] as const)
        .filter((k) => Boolean(q.options[k]))
        .map((k) => ({
          key: k.toUpperCase(),
          text: sanitizeSingleLine(q.options[k], 460),
        }));

      const promptWithGroup = q.part === 6 && group ? `[${group.title}] ${q.prompt}` : q.prompt;

      return {
        id: deterministicUuid(`toeic:${spec.slug}:q:${q.id}`),
        skill: 'reading',
        question_type: 'mcq',
        passage,
        prompt: sanitizeSingleLine(promptWithGroup, 1800),
        options: opts,
        correct_answer: q.correctAnswer.toUpperCase(),
        explanation: sanitizeExamText(q.explanationVi, 1800),
        points: 1,
        cefr_level: q.cefr,
        topics: cleanTopics([...spec.topics, q.subskill], 6),
      };
    });

    papers.push({
      id: deterministicUuid(`toeic:paper:${spec.slug}`),
      title: spec.title,
      summary: spec.summary,
      exam_track: 'toeic',
      cefr_level: spec.cefr,
      duration_minutes: Math.min(45, Math.max(12, Math.ceil(manifestQuestions.length * 1.5))),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics(spec.topics, 8),
      source: {
        publisher: 'FluentDuo Academic Team',
        title: `FluentDuo Deep Assessment TOEIC Reading (${spec.title})`,
        license: 'FluentDuo-Internal',
        usage:
          'Original FluentDuo internal TOEIC reading question bank packaged for private R2 practice storage.',
        verified_on: verifiedOn,
      },
      questions: manifestQuestions,
    });
  }

  return papers;
}

// ==================== 9. INTERNAL CURATED WRITING & SPEAKING PACKS (TOEIC / CEFR / GENERAL) ====================

export function buildCuratedInternalProductivePapers(verifiedOn: string): ManifestPaperEntry[] {
  const internalSource = (title: string): ExamSourceMetadata => ({
    publisher: 'FluentDuo Academic Team',
    title,
    license: 'FluentDuo-Internal',
    usage:
      'Original FluentDuo curated productive-skill practice pack with structured 4-criterion grading rubrics.',
    verified_on: verifiedOn,
  });

  return [
    {
      id: deterministicUuid('internal:paper:toeic-writing-b1-b2'),
      title: 'TOEIC Writing · Email công sở & Lập luận doanh nghiệp (B1–B2)',
      summary:
        'Thực hành phản hồi email khách hàng và viết đoạn nêu quan điểm nơi làm việc theo tiêu chí chấm TOEIC Writing.',
      exam_track: 'toeic',
      cefr_level: 'B2',
      duration_minutes: 25,
      pass_percent: 70,
      is_timed: true,
      topics: ['toeic writing', 'business email', 'workplace opinion'],
      source: internalSource('FluentDuo TOEIC Writing Pack (B1-B2)'),
      questions: [
        {
          id: deterministicUuid('internal:toeic-writing:q1'),
          skill: 'writing',
          question_type: 'essay',
          passage:
            'From: Minh Tran, Logistics Coordinator — Our shipment of 120 smart monitors to your Da Nang showroom will arrive on Thursday morning instead of Wednesday due to port customs clearance. Please confirm whether your receiving team is available between 9:00 AM and 11:00 AM.',
          prompt:
            '[TOEIC Writing · Email Response] Write a polite business reply (70–110 words) confirming availability on Thursday at 9:30 AM, requesting the driver’s phone number in advance, and asking for the revised invoice.',
          options: [],
          correct_answer: null,
          explanation:
            'Email cần trả lời đủ 3 yêu cầu (xác nhận 9:30 thứ Năm, xin số tài xế trước, đề nghị hóa đơn cập nhật) với văn phong chuyên nghiệp.',
          points: 4,
          cefr_level: 'B1',
          topics: ['business email', 'logistics'],
          rubric: makeWritingRubric({
            examTrack: 'toeic',
            points: 4,
            minWords: 70,
            maxWords: 130,
            sampleAnswer:
              'Dear Minh,\n\nThank you for letting us know about the customs delay. Our receiving team will be available on Thursday at 9:30 AM to accept the 120 smart monitors at our Da Nang showroom.\n\nCould you please share the driver’s phone number by Wednesday afternoon so our security desk can prepare gate access? In addition, kindly email the revised invoice reflecting the updated delivery date for our accounting records.\n\nBest regards,\nOperations Team',
          }),
        },
        {
          id: deterministicUuid('internal:toeic-writing:q2'),
          skill: 'writing',
          question_type: 'essay',
          passage: null,
          prompt:
            '[TOEIC Writing · Opinion Essay] Many companies now offer flexible working hours instead of a fixed 9-to-5 schedule. Do the advantages of flexible hours outweigh the disadvantages for team collaboration? Write 140–220 words with specific workplace examples.',
          options: [],
          correct_answer: null,
          explanation:
            'Nêu quan điểm rõ ràng ở mở bài, trình bày 2 luận điểm có ví dụ công sở cụ thể và kết luận tóm gọn.',
          points: 5,
          cefr_level: 'B2',
          topics: ['flexible work', 'workplace opinion'],
          rubric: makeWritingRubric({
            examTrack: 'toeic',
            points: 5,
            minWords: 140,
            maxWords: 240,
          }),
        },
      ],
    },
    {
      id: deterministicUuid('internal:paper:toeic-speaking-b1-b2'),
      title: 'TOEIC Speaking · Phản xạ tình huống & Đề xuất giải pháp (B1–B2)',
      summary:
        'Luyện trả lời câu hỏi công việc và trình bày phương án xử lý sự cố khách hàng theo Rubric TOEIC Speaking.',
      exam_track: 'toeic',
      cefr_level: 'B2',
      duration_minutes: 20,
      pass_percent: 70,
      is_timed: true,
      topics: ['toeic speaking', 'propose a solution', 'workplace communication'],
      source: internalSource('FluentDuo TOEIC Speaking Pack (B1-B2)'),
      questions: [
        {
          id: deterministicUuid('internal:toeic-speaking:q1'),
          skill: 'speaking',
          question_type: 'essay',
          passage:
            'Voicemail: "Hi, this is Laura from Horizon Events. We booked your hotel’s conference projector package for tomorrow at 8:30 AM, but our keynote speaker just added a live video call and needs high-speed wired internet plus two extra lapel microphones. Please call back with a solution."',
          prompt:
            '[TOEIC Speaking · Propose a Solution] Prepare your spoken callback script (70–120 words): acknowledge the request politely, explain two concrete steps your team will take before 8:00 AM, and give a direct contact point.',
          options: [],
          correct_answer: null,
          explanation:
            'Bài nói cần thể hiện thái độ hỗ trợ chuyên nghiệp, xác nhận rõ yêu cầu kỹ thuật và nêu thời gian hoàn tất cụ thể.',
          points: 4,
          cefr_level: 'B2',
          topics: ['propose a solution', 'customer service'],
          rubric: makeSpeakingRubric({
            examTrack: 'toeic',
            points: 4,
            sampleAnswer:
              'Hello Laura, this is Alex from the hotel events desk calling back regarding your conference tomorrow morning. I completely understand the urgency for your keynote speaker’s live video call. First, our IT technician will install a dedicated wired Ethernet line in your hall by 7:45 AM and run a speed test. Second, we have reserved two additional wireless lapel microphones at no extra charge. Please call me directly at extension 204 if you need any further setup adjustments.',
          }),
        },
        {
          id: deterministicUuid('internal:toeic-speaking:q2'),
          skill: 'speaking',
          question_type: 'essay',
          passage: null,
          prompt:
            '[TOEIC Speaking · Express an Opinion] When learning a new software tool at work, do you prefer live team workshops or short self-paced video tutorials? Prepare a structured spoken response (65–110 words) with two reasons.',
          options: [],
          correct_answer: null,
          explanation:
            'Nêu rõ lựa chọn ngay câu đầu, đưa ra hai lý do thực tế kèm ví dụ ngắn và chốt ý tự nhiên.',
          points: 4,
          cefr_level: 'B1',
          topics: ['workplace training', 'expressing opinion'],
          rubric: makeSpeakingRubric({
            examTrack: 'toeic',
            points: 4,
          }),
        },
      ],
    },
    {
      id: deterministicUuid('internal:paper:general-writing-b1'),
      title: 'Giao tiếp tổng hợp · Viết Email & Phản hồi thực tế (B1)',
      summary:
        'Luyện viết email hẹn lịch, từ chối khéo và đoạn chia sẻ kinh nghiệm học tập hàng ngày có Rubric 4 tiêu chí.',
      exam_track: 'general',
      cefr_level: 'B1',
      duration_minutes: 20,
      pass_percent: 70,
      is_timed: true,
      topics: ['general writing', 'everyday emails', 'polite requests'],
      source: internalSource('FluentDuo General Communication Writing Pack (B1)'),
      questions: [
        {
          id: deterministicUuid('internal:general-writing:q1'),
          skill: 'writing',
          question_type: 'essay',
          passage: null,
          prompt:
            'Write a polite message (65–100 words) to a colleague explaining that you cannot attend Thursday’s study group because of a family appointment, and suggest two alternative times next week.',
          options: [],
          correct_answer: null,
          explanation:
            'Cần có lời xin lỗi lịch sự, nêu lý do ngắn gọn và đề xuất 2 khung giờ thay thế cụ thể.',
          points: 4,
          cefr_level: 'B1',
          topics: ['polite refusal', 'scheduling'],
          rubric: makeWritingRubric({
            examTrack: 'general',
            points: 4,
            minWords: 60,
            maxWords: 120,
          }),
        },
        {
          id: deterministicUuid('internal:general-writing:q2'),
          skill: 'writing',
          question_type: 'essay',
          passage: null,
          prompt:
            'Write a short reflection paragraph (80–120 words): What daily habit has helped you stay focused when learning a new skill? Give one clear example.',
          options: [],
          correct_answer: null,
          explanation:
            'Đoạn văn cần có câu chủ đề rõ ràng, một ví dụ thực tế và sử dụng đúng thì hiện tại hoàn thành/hiện tại đơn.',
          points: 4,
          cefr_level: 'B1',
          topics: ['daily habits', 'learning reflection'],
          rubric: makeWritingRubric({
            examTrack: 'general',
            points: 4,
            minWords: 75,
            maxWords: 140,
          }),
        },
      ],
    },
    {
      id: deterministicUuid('internal:paper:cefr-a2-writing-speaking'),
      title: 'CEFR A2 · Viết đoạn ngắn & Giao tiếp tình huống cơ bản',
      summary:
        'Đề luyện kết hợp Viết và Nói trình độ A2 cho người mới xây nền tảng giao tiếp hàng ngày.',
      exam_track: 'cefr',
      cefr_level: 'A2',
      duration_minutes: 20,
      pass_percent: 70,
      is_timed: true,
      topics: ['cefr a2', 'daily routine', 'travel planning'],
      source: internalSource('FluentDuo CEFR A2 Writing & Speaking Pack'),
      questions: [
        {
          id: deterministicUuid('internal:cefr-a2:q1'),
          skill: 'writing',
          question_type: 'essay',
          passage: null,
          prompt:
            '[CEFR A2 Writing] Write a short email (50–80 words) to a friend inviting them to visit your hometown this weekend. Mention where you will go, what food you will try, and what time to meet.',
          options: [],
          correct_answer: null,
          explanation:
            'Đủ 3 ý theo đề (địa điểm, món ăn, giờ hẹn), dùng câu đơn rõ ràng và chia thì tương lai (will / going to) chính xác.',
          points: 4,
          cefr_level: 'A2',
          topics: ['invitation email', 'hometown'],
          rubric: makeWritingRubric({
            examTrack: 'cefr',
            points: 4,
            minWords: 45,
            maxWords: 100,
          }),
        },
        {
          id: deterministicUuid('internal:cefr-a2:q2'),
          skill: 'speaking',
          question_type: 'essay',
          passage: null,
          prompt:
            '[CEFR A2 Speaking] Describe your favorite place to study or relax in your city (50–90 words). Explain where it is, how often you go there, and why you like it.',
          options: [],
          correct_answer: null,
          explanation:
            'Trả lời đầy đủ 3 ý gợi ý với từ vựng mô tả địa điểm cơ bản và cấu trúc "because / so" mạch lạc.',
          points: 4,
          cefr_level: 'A2',
          topics: ['favorite place', 'daily life'],
          rubric: makeSpeakingRubric({
            examTrack: 'cefr',
            points: 4,
          }),
        },
      ],
    },
    {
      id: deterministicUuid('internal:paper:toeic-writing-set2-b2'),
      title: 'TOEIC Writing · Phản hồi khiếu nại & Đề xuất doanh nghiệp Bộ 2 (B2)',
      summary:
        'Thực hành viết email giải quyết khiếu nại dịch vụ và bài luận ngắn đánh giá đào tạo nội bộ theo Rubric TOEIC Writing.',
      exam_track: 'toeic',
      cefr_level: 'B2',
      duration_minutes: 25,
      pass_percent: 70,
      is_timed: true,
      topics: ['toeic writing', 'customer complaint', 'corporate training'],
      source: internalSource('FluentDuo TOEIC Writing Pack Set 2 (B2)'),
      questions: [
        {
          id: deterministicUuid('internal:toeic-writing-set2:q1'),
          skill: 'writing',
          question_type: 'essay',
          passage:
            'From: Hannah Nguyen, Enterprise Client — We upgraded our team to 40 annual software seats last Monday, but six new employees still cannot access the shared analytics dashboard and our billing receipt shows an incorrect tax ID.',
          prompt:
            '[TOEIC Writing · Email Response] Write a concise, courteous support email (75–120 words) apologizing for the onboarding delay, confirming that IT will activate the six accounts within two hours, and asking her to verify the correct tax ID so finance can reissue the invoice today.',
          options: [],
          correct_answer: null,
          explanation:
            'Email cần thể hiện tinh thần hỗ trợ chuyên nghiệp, cam kết thời gian kích hoạt 6 tài khoản (trong 2 giờ) và xin xác nhận mã số thuế để xuất lại hóa đơn.',
          points: 4,
          cefr_level: 'B2',
          topics: ['customer support', 'business email'],
          rubric: makeWritingRubric({
            examTrack: 'toeic',
            points: 4,
            minWords: 70,
            maxWords: 135,
            sampleAnswer:
              'Dear Hannah,\n\nPlease accept our sincere apologies for the onboarding inconvenience following your upgrade. Our IT team has prioritized the six pending accounts and will enable full access to the shared analytics dashboard within two hours.\n\nRegarding the billing receipt, could you please confirm your company’s correct tax ID by replying to this message? Once verified, our finance department will issue an updated invoice before the end of the business day.\n\nKind regards,\nEnterprise Support Team',
          }),
        },
        {
          id: deterministicUuid('internal:toeic-writing-set2:q2'),
          skill: 'writing',
          question_type: 'essay',
          passage: null,
          prompt:
            '[TOEIC Writing · Opinion Essay] Should companies prioritize promoting existing employees into leadership roles or hiring experienced managers from outside? Write 140–220 words with specific workplace arguments and examples.',
          options: [],
          correct_answer: null,
          explanation:
            'Đưa ra lựa chọn rõ ràng ngay đoạn mở đầu, triển khai ít nhất 2 lý do thực tế (văn hóa nội bộ, động lực nhân sự hoặc tư duy đổi mới) và chốt ý ngắn gọn.',
          points: 5,
          cefr_level: 'B2',
          topics: ['leadership', 'workplace opinion'],
          rubric: makeWritingRubric({
            examTrack: 'toeic',
            points: 5,
            minWords: 140,
            maxWords: 240,
          }),
        },
      ],
    },
    {
      id: deterministicUuid('internal:paper:toeic-speaking-set2-b2'),
      title: 'TOEIC Speaking · Trình bày lịch trình & Đánh giá dự án Bộ 2 (B2)',
      summary:
        'Luyện phản hồi dựa trên bảng lịch hội thảo và trình bày quan điểm công sở rõ ràng theo Rubric TOEIC Speaking.',
      exam_track: 'toeic',
      cefr_level: 'B2',
      duration_minutes: 20,
      pass_percent: 70,
      is_timed: true,
      topics: ['toeic speaking', 'schedule inquiry', 'workplace preference'],
      source: internalSource('FluentDuo TOEIC Speaking Pack Set 2 (B2)'),
      questions: [
        {
          id: deterministicUuid('internal:toeic-speaking-set2:q1'),
          skill: 'speaking',
          question_type: 'essay',
          passage:
            'Annual Product Summit Schedule (Friday, Hall B):\n- 09:00–10:15: Keynote on Cloud Security (Speaker: Dr. Kenji Sato)\n- 10:30–11:45: Workshop: Customer Onboarding Metrics (Room 204 — registration required)\n- 12:00–13:15: Networking Lunch (Terrace Café)\n- 13:30–15:00: Live Q&A Panel with Product Leads (Hall B — moved from 14:00)',
          prompt:
            '[TOEIC Speaking · Respond Using Information Provided] A colleague calls to ask when the afternoon Q&A panel starts, whether the morning workshop requires registration, and where lunch will be served. Draft your clear spoken reply (65–115 words) covering all three questions accurately.',
          options: [],
          correct_answer: null,
          explanation:
            'Cần nêu chính xác cả 3 thông tin: Q&A Panel dời lên 13:30 tại Hall B, Workshop 10:30 ở Room 204 cần đăng ký trước, và bữa trưa tổ chức tại Terrace Café từ 12:00.',
          points: 4,
          cefr_level: 'B2',
          topics: ['schedule details', 'office communication'],
          rubric: makeSpeakingRubric({
            examTrack: 'toeic',
            points: 4,
            sampleAnswer:
              'Hi there, thanks for calling about Friday’s Product Summit. First, please note that the Live Q&A Panel with Product Leads has been moved up and now starts at 1:30 PM in Hall B instead of 2:00 PM. Second, yes, the 10:30 AM workshop on Customer Onboarding Metrics in Room 204 does require advance registration. Finally, our networking lunch will be served from 12:00 to 1:15 PM at the Terrace Café.',
          }),
        },
        {
          id: deterministicUuid('internal:toeic-speaking-set2:q2'),
          skill: 'speaking',
          question_type: 'essay',
          passage: null,
          prompt:
            '[TOEIC Speaking · Express an Opinion] When collaborating on a tight project deadline, do you prefer brief daily stand-up meetings or one detailed weekly review? Give a clear spoken response (65–115 words) supported by two workplace reasons.',
          options: [],
          correct_answer: null,
          explanation:
            'Khẳng định rõ phương án lựa chọn, giải thích hai ưu điểm liên quan đến tiến độ và gỡ vướng mắc kịp thời bằng từ nối mạch lạc.',
          points: 4,
          cefr_level: 'B2',
          topics: ['team collaboration', 'expressing opinion'],
          rubric: makeSpeakingRubric({
            examTrack: 'toeic',
            points: 4,
          }),
        },
      ],
    },
    {
      id: deterministicUuid('internal:paper:general-writing-set2-b2'),
      title: 'Giao tiếp tổng hợp · Thư góp ý dịch vụ & Bài viết trải nghiệm (B2)',
      summary:
        'Thực hành viết thư phản hồi dịch vụ lịch sự và đoạn văn bày tỏ quan điểm lối sống đô thị kèm Rubric 4 tiêu chí.',
      exam_track: 'general',
      cefr_level: 'B2',
      duration_minutes: 20,
      pass_percent: 70,
      is_timed: true,
      topics: ['general writing', 'service feedback', 'urban lifestyle'],
      source: internalSource('FluentDuo General Communication Writing Pack Set 2 (B2)'),
      questions: [
        {
          id: deterministicUuid('internal:general-writing-set2:q1'),
          skill: 'writing',
          question_type: 'essay',
          passage: null,
          prompt:
            'Write a polite feedback email (80–120 words) to a local fitness club manager praising the friendly trainers, mentioning that the evening locker area needs better ventilation, and suggesting one practical improvement.',
          options: [],
          correct_answer: null,
          explanation:
            'Thư cần giữ giọng văn xây dựng, ghi nhận điểm tích cực, nêu rõ vấn đề thông gió buổi tối và đề xuất giải pháp khả thi.',
          points: 4,
          cefr_level: 'B2',
          topics: ['service feedback', 'polite suggestions'],
          rubric: makeWritingRubric({
            examTrack: 'general',
            points: 4,
            minWords: 75,
            maxWords: 140,
          }),
        },
        {
          id: deterministicUuid('internal:general-writing-set2:q2'),
          skill: 'writing',
          question_type: 'essay',
          passage: null,
          prompt:
            'Write a well-structured paragraph (100–150 words): What is one small change that would make public spaces in your neighborhood more welcoming for both students and older residents? Explain why.',
          options: [],
          correct_answer: null,
          explanation:
            'Trình bày một đề xuất cụ thể (như ghế nghỉ có mái che, khu đọc sách ngoài trời hoặc lối đi bộ an toàn) và giải thích lợi ích cho cả hai nhóm tuổi.',
          points: 4,
          cefr_level: 'B2',
          topics: ['community spaces', 'everyday writing'],
          rubric: makeWritingRubric({
            examTrack: 'general',
            points: 4,
            minWords: 95,
            maxWords: 170,
          }),
        },
      ],
    },
  ];
}

// ==================== 10. GITHUB LUCHOBAZZ IELTS AI DATASET (CC-BY-4.0) ====================

export interface VerifiedMediaAssetRef {
  fileName: string;
  mimeType: string;
  localPath: string;
  sha256: string;
}

export interface LuchoBazzQuestionOptionObj {
  id?: string;
  label?: string;
  text?: string;
  is_correct?: boolean;
}

export type LuchoBazzOptionInput = string | LuchoBazzQuestionOptionObj;

export interface LuchoBazzListeningQuestion {
  id?: string;
  question_order?: number;
  text?: string;
  options?: LuchoBazzOptionInput[];
  answer?: string;
  accepted_answers?: Array<string | { id?: string; text?: string }>;
}

export interface LuchoBazzListeningGroup {
  id?: string;
  group_order?: number;
  question_type?: string;
  instructions?: string;
  questions?: LuchoBazzListeningQuestion[];
}

export interface LuchoBazzListeningSection {
  id?: string;
  section_number: number;
  title?: string;
  transcript?: string;
  question_groups?: LuchoBazzListeningGroup[];
}

export interface LuchoBazzListeningManifest {
  id?: string;
  title?: string;
  difficulty?: string | number;
  duration?: string | number;
  sections?: LuchoBazzListeningSection[];
}

export interface LuchoBazzReadingQuestion {
  id?: string;
  question_order?: number;
  text?: string;
  answer?: string;
  options?: LuchoBazzOptionInput[];
  matching_pairs?: Array<{ id?: string; left?: string; right?: string }>;
  accepted_answers?: Array<string | { id?: string; text?: string }>;
}

export interface LuchoBazzReadingGroup {
  id?: string;
  group_order?: number;
  question_type?: string;
  instructions?: string;
  word_limit?: string | number;
  has_word_bank?: boolean;
  word_bank?: string[];
  questions?: LuchoBazzReadingQuestion[];
}

export interface LuchoBazzReadingPassage {
  id?: string;
  passage_number: number;
  title?: string;
  content?: string;
  question_groups?: LuchoBazzReadingGroup[];
}

export interface LuchoBazzReadingTest {
  id?: string;
  title?: string;
  difficulty?: string | number;
  duration?: string | number;
  passages?: LuchoBazzReadingPassage[];
}

export interface LuchoBazzWritingTask {
  id?: string;
  task_number?: number;
  task_type?: string;
  title?: string;
  suggested_time?: string;
  prompt?: string;
  min_words?: number | string;
  max_words?: number | string;
  image_url?: string;
  figure_description?: string;
}

export interface LuchoBazzWritingTest {
  id?: string;
  title?: string;
  difficulty?: string | number;
  tasks?: LuchoBazzWritingTask[];
}

const LUCHOBAZZ_REPO_URL = 'https://github.com/LuchoBazz/ielts-ai-dataset';
const LUCHOBAZZ_RIGHTS_URL = 'https://github.com/LuchoBazz/ielts-ai-dataset/blob/main/LICENSE';

function buildLuchoBazzSource(verifiedOn: string, usage: string): ExamSourceMetadata {
  return {
    publisher: 'GitHub · LuchoBazz',
    title: 'ielts-ai-dataset',
    url: LUCHOBAZZ_REPO_URL,
    rights_url: LUCHOBAZZ_RIGHTS_URL,
    license: 'CC-BY-4.0',
    usage,
    verified_on: verifiedOn,
  };
}

function mapIeltsBandToCefr(
  rawDifficulty: string | number | undefined,
  fallback: CefrLevel = 'B2',
): CefrLevel {
  const num = Number.parseFloat(String(rawDifficulty ?? ''));
  if (!Number.isFinite(num)) return fallback;
  if (num >= 8.5) return 'C2';
  if (num >= 7.5) return 'C1';
  if (num >= 5.5) return 'B2';
  return 'B1';
}

function parseLuchoBazzOptions(
  rawOptions: readonly LuchoBazzOptionInput[] | undefined,
): ExamOption[] {
  if (!Array.isArray(rawOptions) || rawOptions.length < 2 || rawOptions.length > 6) return [];
  const options: ExamOption[] = [];
  const keys = new Set<string>();
  const texts = new Set<string>();

  for (const [idx, raw] of rawOptions.entries()) {
    let key = '';
    let text = '';
    if (typeof raw === 'string') {
      const cleaned = sanitizeSingleLine(raw, 480);
      const prefixed = /^([A-Fa-f])[.)]\s*(.+)$/.exec(cleaned);
      if (prefixed?.[1] && prefixed[2]) {
        key = prefixed[1].toUpperCase();
        text = sanitizeSingleLine(prefixed[2], 460);
      } else {
        // Bare single-letter map label (e.g. "A", "B") without descriptive text is not self-contained.
        if (/^[A-Za-z]$/.test(cleaned)) return [];
        key = String.fromCharCode(65 + idx);
        text = cleaned;
      }
    } else if (raw && typeof raw === 'object') {
      key = sanitizeSingleLine(
        raw.id ?? raw.label ?? String.fromCharCode(65 + idx),
        16,
      ).toUpperCase();
      text = sanitizeSingleLine(stripOptionPrefix(raw.text ?? ''), 460);
    }
    if (!key || !text || keys.has(key) || texts.has(text.toLowerCase())) continue;
    keys.add(key);
    texts.add(text.toLowerCase());
    options.push({ key, text });
  }

  return options.length >= 2 && options.length <= 6 ? options : [];
}

function extractAcceptedAnswersList(
  raw: ReadonlyArray<string | { id?: string; text?: string }> | undefined,
): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const val = sanitizeSingleLine(typeof item === 'string' ? item : item?.text, 120);
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
  }
  return out;
}

function extractWordLimitHint(instructions: string | undefined): string {
  if (!instructions) return '';
  const m = /NO MORE THAN (ONE|TWO|THREE|\d+) WORDS?(?: AND\/OR A NUMBER)?/i.exec(instructions);
  return m ? ` (${m[0].toLowerCase()})` : '';
}

function extractMatchingInstructionCue(instructions: string | undefined): string {
  if (!instructions) return '';
  const cleaned = sanitizeSingleLine(
    instructions
      .replace(/\b(?:Choose|Write|Select)\s+the\s+correct\s+letter[^.!?]*[.!?]?/gi, '')
      .replace(/\bYou\s+may\s+use\s+any\s+letter[^.!?]*[.!?]?/gi, '')
      .replace(/\bin\s+each\s+of\s+the\s+following\b/gi, 'in')
      .replace(/\bfor\s+each\s+of\s+the\s+following\b/gi, 'for')
      .replace(/\bof\s+the\s+following\b/gi, 'of'),
    220,
  );
  return cleaned.length >= 10 ? cleaned : '';
}

export function transformLuchoBazzListeningPaper(
  manifest: LuchoBazzListeningManifest,
  sectionAudioByNumber: ReadonlyMap<number, VerifiedMediaAssetRef>,
  verifiedOn: string,
  options?: { slug?: string; cefrOverride?: CefrLevel },
): ManifestPaperEntry | null {
  if (!Array.isArray(manifest.sections) || manifest.sections.length === 0) return null;

  const slug = sanitizeSingleLine(
    options?.slug || manifest.id || 'luchobazz-listening',
    80,
  ).toLowerCase();
  const cefr = options?.cefrOverride ?? mapIeltsBandToCefr(manifest.difficulty, 'C1');

  const questions: ManifestQuestionEntry[] = [];
  const attachments: ManifestAttachmentEntry[] = [];
  const sectionTitles: string[] = [];
  const seenPrompts = new Set<string>();

  for (const section of manifest.sections) {
    const audioAsset = sectionAudioByNumber.get(section.section_number);
    if (!audioAsset) continue;
    if (!audioAsset.mimeType.toLowerCase().startsWith('audio/')) continue;

    const sectionTitle = sanitizeSingleLine(
      section.title || `Section ${section.section_number}`,
      120,
    );
    const transcript = sanitizeExamText(section.transcript, 5800);
    if (transcript.length < 40) continue;

    const attId = deterministicUuid(
      `luchobazz:listening:${slug}:att:sec-${section.section_number}`,
    );
    const sectionQuestions: ManifestQuestionEntry[] = [];

    for (const group of section.question_groups ?? []) {
      const gType = (group.question_type ?? '').toLowerCase().trim();
      const instructions = sanitizeSingleLine(group.instructions, 320);

      // Skip unanswerable map-labeling items when no map image exists.
      if (/\blook at the map\b/i.test(instructions)) continue;

      for (const q of group.questions ?? []) {
        if (questions.length + sectionQuestions.length >= 50) break;
        const qOrder = q.question_order ?? sectionQuestions.length + 1;
        const rawText = sanitizeSingleLine(q.text, 1400);
        const rawAns = sanitizeSingleLine(q.answer, 200);
        if (!rawText || !rawAns) continue;

        let qType: ExamQuestionType | null = null;
        let mappedOptions: ExamOption[] = [];
        let correctAnswer = rawAns;
        let acceptedAnswers: string[] = [];
        let prompt = '';
        let explanation = '';

        if (
          gType === 'sentence-completion' ||
          gType === 'note-completion' ||
          gType === 'form-completion' ||
          gType === 'short-answer'
        ) {
          qType = 'short_answer';
          const limitHint = extractWordLimitHint(instructions);
          prompt = sanitizeSingleLine(
            `[Section ${section.section_number} · Q${qOrder}] ${rawText}${limitHint}`,
            1800,
          );
          const alts = extractAcceptedAnswersList(q.accepted_answers)
            .filter((a) => a.toLowerCase() !== rawAns.toLowerCase())
            .slice(0, 12);
          acceptedAnswers = alts;
          explanation = sanitizeExamText(
            `Đáp án chuẩn: "${rawAns}"${alts.length > 0 ? ` (chấp nhận: ${alts.slice(0, 3).join(', ')})` : ''}. Đối chiếu transcript Section ${section.section_number} (${sectionTitle}) sau khi nộp bài.`,
            1800,
          );
        } else if (gType === 'multiple-choice') {
          const parsedOpts = parseLuchoBazzOptions(q.options);
          const normAns = rawAns.toUpperCase();
          if (parsedOpts.length < 2 || !parsedOpts.some((o) => o.key === normAns)) continue;
          qType = 'mcq';
          mappedOptions = parsedOpts;
          correctAnswer = normAns;
          const matchingCue =
            rawText.length < 24 ? extractMatchingInstructionCue(instructions) : '';
          prompt =
            rawText.length < 24
              ? sanitizeSingleLine(
                  matchingCue
                    ? `[Section ${section.section_number} · Q${qOrder}] ${rawText} — ${matchingCue}`
                    : `[Section ${section.section_number} · Q${qOrder}] ${sectionTitle}: ${rawText}`,
                  1800,
                )
              : sanitizeSingleLine(
                  `[Section ${section.section_number} · Q${qOrder}] ${rawText}`,
                  1800,
                );
          const matchedOpt = parsedOpts.find((o) => o.key === normAns);
          explanation = sanitizeExamText(
            `Đáp án đúng là ${normAns}${matchedOpt ? ` (${matchedOpt.text})` : ''}. Xem transcript Section ${section.section_number} (${sectionTitle}) để kiểm tra dẫn chứng nghe.`,
            1800,
          );
        } else if (gType === 'true-false') {
          const upper = rawAns.toUpperCase();
          if (upper !== 'TRUE' && upper !== 'FALSE') continue;
          qType = 'true_false';
          mappedOptions = [
            { key: 'true', text: 'Đúng (True)' },
            { key: 'false', text: 'Sai (False)' },
          ];
          correctAnswer = upper === 'TRUE' ? 'true' : 'false';
          prompt = sanitizeSingleLine(
            `[Section ${section.section_number} · Q${qOrder}] True or False: ${rawText}`,
            1800,
          );
          explanation = sanitizeExamText(
            `Nhận định trên là ${upper}. Kiểm tra chi tiết trong transcript Section ${section.section_number}.`,
            1800,
          );
        } else if (gType === 'true-false-not-given' || gType === 'yes-no-not-given') {
          const isYesNo = gType === 'yes-no-not-given';
          const upper = rawAns.toUpperCase().replace(/\s+/g, ' ');
          const validKeys = isYesNo ? ['YES', 'NO', 'NOT GIVEN'] : ['TRUE', 'FALSE', 'NOT GIVEN'];
          if (!validKeys.includes(upper)) continue;
          qType = 'mcq';
          mappedOptions = isYesNo
            ? [
                { key: 'YES', text: 'YES — agrees with the speaker’s views' },
                { key: 'NO', text: 'NO — contradicts the speaker’s views' },
                { key: 'NOT GIVEN', text: 'NOT GIVEN — impossible to know from the audio' },
              ]
            : [
                { key: 'TRUE', text: 'TRUE — agrees with the audio' },
                { key: 'FALSE', text: 'FALSE — contradicts the audio' },
                { key: 'NOT GIVEN', text: 'NOT GIVEN — not mentioned in the audio' },
              ];
          correctAnswer = upper;
          prompt = sanitizeSingleLine(
            `[Section ${section.section_number} · Q${qOrder}] ${rawText}`,
            1800,
          );
          explanation = sanitizeExamText(
            `Đáp án đúng là ${upper} theo nội dung transcript Section ${section.section_number}.`,
            1800,
          );
        }

        if (!qType || !prompt) continue;
        const fp = `${section.section_number}|${prompt.toLowerCase()}`;
        if (seenPrompts.has(fp)) continue;
        seenPrompts.add(fp);

        sectionQuestions.push({
          id: deterministicUuid(
            `luchobazz:listening:${slug}:s${section.section_number}:q${qOrder}`,
          ),
          skill: 'listening',
          question_type: qType,
          passage: null,
          prompt,
          options: mappedOptions,
          correct_answer: correctAnswer,
          ...(acceptedAnswers.length > 0 ? { accepted_answers: acceptedAnswers } : {}),
          explanation,
          points: 1,
          cefr_level: cefr,
          topics: cleanTopics(
            ['ielts listening', sectionTitle, `section ${section.section_number}`],
            5,
          ),
          transcript,
          audio_attachment_id: attId,
        });
      }
    }

    if (sectionQuestions.length > 0 && attachments.length < 20) {
      attachments.push({
        id: attId,
        question_id: null,
        file_name: audioAsset.fileName,
        mime_type: audioAsset.mimeType,
        local_path: audioAsset.localPath,
        sha256: audioAsset.sha256,
      });
      questions.push(...sectionQuestions);
      sectionTitles.push(sectionTitle);
    }
  }

  if (questions.length < 4 || attachments.length === 0) return null;

  const parsedDuration = Number.parseInt(String(manifest.duration ?? ''), 10);
  const durationMinutes =
    Number.isFinite(parsedDuration) && parsedDuration >= 10 && parsedDuration <= 90
      ? parsedDuration
      : Math.min(45, Math.max(15, Math.ceil(questions.length * 1.1)));

  return {
    id: deterministicUuid(`luchobazz:listening:paper:${slug}`),
    title: sanitizeSingleLine(
      manifest.title || `IELTS Academic Listening (${cefr}) · Full Verified MP3 Test`,
      160,
    ),
    summary: sanitizeSingleLine(
      `Đề thi IELTS Listening đầy đủ ${attachments.length} Section với tệp MP3 xác thực trên R2, câu hỏi điền từ & trắc nghiệm và transcript mở khóa sau nộp bài (${sectionTitles.join(' · ')}).`,
      580,
    ),
    exam_track: 'ielts',
    cefr_level: cefr,
    duration_minutes: durationMinutes,
    pass_percent: 70,
    is_timed: true,
    topics: cleanTopics(['ielts listening', 'full mock', ...sectionTitles], 8),
    source: buildLuchoBazzSource(
      verifiedOn,
      'CC-BY-4.0 IELTS Listening test manifest, section transcripts, and verified MP3 audio tracks packaged for FluentDuo R2.',
    ),
    attachments,
    questions,
  };
}

function splitSentencesForSummary(raw: string): string[] {
  const cleaned = sanitizeSingleLine(raw, 4000);
  if (!cleaned) return [];
  const matched = cleaned.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g);
  return (matched ?? [cleaned]).map((s) => s.trim()).filter(Boolean);
}

export function transformLuchoBazzReadingTest(
  test: LuchoBazzReadingTest,
  verifiedOn: string,
  options?: { slugPrefix?: string; cefrOverride?: CefrLevel },
): ManifestPaperEntry[] {
  if (!Array.isArray(test.passages) || test.passages.length === 0) return [];

  const slugPrefix = sanitizeSingleLine(
    options?.slugPrefix || test.id || 'luchobazz-reading',
    64,
  ).toLowerCase();
  const cefr = options?.cefrOverride ?? mapIeltsBandToCefr(test.difficulty, 'B2');
  const bandLabel = test.difficulty
    ? `Band ${sanitizeSingleLine(String(test.difficulty), 8)}`
    : cefr;
  const papers: ManifestPaperEntry[] = [];

  for (const passageObj of test.passages) {
    const passage = sanitizeExamText(passageObj.content, 5980);
    if (passage.length < 200) continue;

    const passageTitle = sanitizeSingleLine(
      passageObj.title || `Passage ${passageObj.passage_number}`,
      115,
    );
    const questions: ManifestQuestionEntry[] = [];
    const seenPrompts = new Set<string>();

    for (const group of passageObj.question_groups ?? []) {
      const gType = (group.question_type ?? '').toLowerCase().trim();
      const groupQuestions = Array.isArray(group.questions) ? group.questions : [];
      if (groupQuestions.length === 0) continue;

      // Summary completion stores the multi-gap paragraph on questions[0].text and answers on each question.
      if (gType === 'summary-completion') {
        const template = groupQuestions[0]?.text ?? '';
        const sentences = splitSentencesForSummary(template);
        const wordBank = Array.isArray(group.word_bank)
          ? Array.from(
              new Set(group.word_bank.map((w) => sanitizeSingleLine(w, 60)).filter(Boolean)),
            ).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
          : [];
        const wordBankNote = wordBank.length > 0 ? ` [Word bank: ${wordBank.join(', ')}]` : '';

        for (const [gapIdx, q] of groupQuestions.entries()) {
          if (questions.length >= 20) break;
          const answer = sanitizeSingleLine(q.answer, 120);
          if (!answer) continue;
          const gapTokenRe = new RegExp(`\\{\\{gap_[^}]+_${gapIdx}\\}\\}`);
          const targetIdx = sentences.findIndex((s) => gapTokenRe.test(s));
          if (targetIdx < 0) continue;
          const targetSentence = sentences[targetIdx] ?? '';
          const prevSentence =
            gapIdx === 0 && targetIdx > 0 ? (sentences[targetIdx - 1] ?? '') : '';
          const contextPrefix =
            prevSentence && !/\{\{gap_[^}]+\}\}/.test(prevSentence) ? `${prevSentence} ` : '';
          const renderedSentence = `${contextPrefix}${targetSentence}`
            .replace(gapTokenRe, '________')
            .replace(/\{\{gap_[^}]+\}\}/g, '[...]');
          if (renderedSentence.includes('{{')) continue;
          const finalPrompt = sanitizeSingleLine(
            `Summary completion (Q${q.question_order ?? gapIdx + 1}): ${renderedSentence}${wordBankNote}`,
            1800,
          );
          if (seenPrompts.has(finalPrompt.toLowerCase())) continue;
          seenPrompts.add(finalPrompt.toLowerCase());

          const summaryAlts = extractAcceptedAnswersList(q.accepted_answers)
            .filter((a) => a.toLowerCase() !== answer.toLowerCase())
            .slice(0, 12);

          questions.push({
            id: deterministicUuid(
              `luchobazz:reading:${slugPrefix}:p${passageObj.passage_number}:q${q.question_order ?? questions.length + 1}`,
            ),
            skill: 'reading',
            question_type: 'short_answer',
            passage,
            prompt: finalPrompt,
            options: [],
            correct_answer: answer,
            ...(summaryAlts.length > 0 ? { accepted_answers: summaryAlts } : {}),
            explanation: sanitizeExamText(
              `Từ cần điền từ đoạn đọc / bảng từ gợi ý là "${answer}".`,
              1200,
            ),
            points: 1,
            cefr_level: cefr,
            topics: cleanTopics(['ielts academic reading', passageTitle, 'summary completion'], 5),
          });
        }
        continue;
      }

      // Skip multi-column table completion and >6 option heading matching that exceed 6-choice schema.
      if (gType === 'table-completion' || gType === 'matching-headings') continue;

      for (const q of groupQuestions) {
        if (questions.length >= 20) break;
        const rawText = sanitizeSingleLine(q.text, 1500);
        const rawAns = sanitizeSingleLine(q.answer, 200);
        if (rawText.length < 8 || !rawAns) continue;

        let qType: ExamQuestionType | null = null;
        let mappedOptions: ExamOption[] = [];
        let correctAnswer = rawAns;
        let acceptedAnswers: string[] = [];
        let prompt = '';
        let explanation = '';

        if (gType === 'true-false-not-given' || gType === 'yes-no-not-given') {
          const isYesNo = gType === 'yes-no-not-given';
          const upper = rawAns.toUpperCase().replace(/\s+/g, ' ');
          const validKeys = isYesNo ? ['YES', 'NO', 'NOT GIVEN'] : ['TRUE', 'FALSE', 'NOT GIVEN'];
          if (!validKeys.includes(upper)) continue;
          qType = 'mcq';
          mappedOptions = isYesNo
            ? [
                { key: 'YES', text: 'YES — agrees with the writer’s views' },
                { key: 'NO', text: 'NO — contradicts the writer’s views' },
                { key: 'NOT GIVEN', text: 'NOT GIVEN — impossible to know from the passage' },
              ]
            : [
                { key: 'TRUE', text: 'TRUE — agrees with the information' },
                { key: 'FALSE', text: 'FALSE — contradicts the information' },
                { key: 'NOT GIVEN', text: 'NOT GIVEN — no information in the passage' },
              ];
          correctAnswer = upper;
          prompt = sanitizeSingleLine(
            `${isYesNo ? 'YES / NO / NOT GIVEN' : 'TRUE / FALSE / NOT GIVEN'}: ${rawText}`,
            1800,
          );
          explanation = `Theo thông tin trong bài đọc "${passageTitle}", đáp án chính xác là ${upper}.`;
        } else if (gType === 'true-false') {
          const upper = rawAns.toUpperCase();
          if (upper !== 'TRUE' && upper !== 'FALSE') continue;
          qType = 'true_false';
          mappedOptions = [
            { key: 'true', text: 'Đúng (True)' },
            { key: 'false', text: 'Sai (False)' },
          ];
          correctAnswer = upper === 'TRUE' ? 'true' : 'false';
          prompt = sanitizeSingleLine(`True or False: ${rawText}`, 1800);
          explanation = `Căn cứ vào bài đọc "${passageTitle}", nhận định trên là ${upper}.`;
        } else if (gType === 'short-answer') {
          qType = 'short_answer';
          const limitNum = sanitizeSingleLine(String(group.word_limit ?? ''), 8);
          const limitPrefix = limitNum
            ? `[Short Answer · max ${limitNum} words] `
            : '[Short Answer] ';
          prompt = sanitizeSingleLine(`${limitPrefix}${rawText}`, 1800);
          const alts = extractAcceptedAnswersList(q.accepted_answers)
            .filter((a) => a.toLowerCase() !== rawAns.toLowerCase())
            .slice(0, 12);
          acceptedAnswers = alts;
          explanation = sanitizeExamText(
            `Đáp án ngắn trích trực tiếp từ bài đọc: "${rawAns}"${alts.length > 0 ? ` (chấp nhận: ${alts.slice(0, 3).join(', ')})` : ''}.`,
            1200,
          );
        } else if (gType === 'multiple-choice' || gType === 'matching-sentence-endings') {
          const parsedOpts = parseLuchoBazzOptions(q.options);
          const normAns = rawAns.toUpperCase();
          if (parsedOpts.length < 2 || !parsedOpts.some((o) => o.key === normAns)) continue;
          qType = 'mcq';
          mappedOptions = parsedOpts;
          correctAnswer = normAns;
          prompt =
            gType === 'matching-sentence-endings'
              ? sanitizeSingleLine(`Complete the sentence: ${rawText}`, 1800)
              : rawText;
          const matchedOpt = parsedOpts.find((o) => o.key === normAns);
          explanation = sanitizeExamText(
            `Đáp án đúng là ${normAns}${matchedOpt ? ` — ${matchedOpt.text}` : ''}.`,
            1400,
          );
        } else if (gType === 'matching-information') {
          const pairs = Array.isArray(q.matching_pairs) ? q.matching_pairs : [];
          const keys = Array.from(
            new Set(
              pairs
                .map((p) => sanitizeSingleLine(p.right, 8).toUpperCase())
                .filter((k) => /^[A-F]$/.test(k)),
            ),
          );
          const normAns = rawAns.toUpperCase();
          if (keys.length < 2 || keys.length > 6 || !keys.includes(normAns)) continue;
          qType = 'mcq';
          mappedOptions = keys.map((k) => ({ key: k, text: `Paragraph ${k}` }));
          correctAnswer = normAns;
          prompt = sanitizeSingleLine(
            `Which paragraph contains the following information? ${rawText}`,
            1800,
          );
          explanation = `Thông tin trên xuất hiện trực tiếp trong Paragraph ${normAns} của bài đọc.`;
        }

        if (!qType || !prompt) continue;
        if (seenPrompts.has(prompt.toLowerCase())) continue;
        seenPrompts.add(prompt.toLowerCase());

        questions.push({
          id: deterministicUuid(
            `luchobazz:reading:${slugPrefix}:p${passageObj.passage_number}:q${q.question_order ?? questions.length + 1}`,
          ),
          skill: 'reading',
          question_type: qType,
          passage,
          prompt,
          options: mappedOptions,
          correct_answer: correctAnswer,
          ...(acceptedAnswers.length > 0 ? { accepted_answers: acceptedAnswers } : {}),
          explanation,
          points: 1,
          cefr_level: cefr,
          topics: cleanTopics(['ielts academic reading', passageTitle], 5),
        });
      }
    }

    if (questions.length < 4) continue;

    papers.push({
      id: deterministicUuid(`luchobazz:reading:paper:${slugPrefix}:p${passageObj.passage_number}`),
      title: sanitizeSingleLine(`IELTS Reading (${bandLabel}) · ${passageTitle}`, 160),
      summary: sanitizeSingleLine(
        `Bài đọc IELTS Academic chủ đề "${passageTitle}" gồm ${questions.length} câu hỏi chuẩn dạng thi thật (TFNG/YNNG, MCQ, Matching, Short Answer).`,
        580,
      ),
      exam_track: 'ielts',
      cefr_level: cefr,
      duration_minutes: Math.min(25, Math.max(15, Math.ceil(questions.length * 1.8))),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics(['ielts academic reading', passageTitle, bandLabel.toLowerCase()], 8),
      source: buildLuchoBazzSource(
        verifiedOn,
        'CC-BY-4.0 IELTS Academic Reading passages and objective question keys packaged for FluentDuo R2.',
      ),
      questions,
    });
  }

  return papers;
}

export function transformLuchoBazzWritingPaper(
  test: LuchoBazzWritingTest,
  task1ImageAsset: VerifiedMediaAssetRef | null,
  verifiedOn: string,
  options?: { slug?: string; cefrOverride?: CefrLevel },
): ManifestPaperEntry | null {
  if (!Array.isArray(test.tasks) || test.tasks.length === 0) return null;

  const slug = sanitizeSingleLine(
    options?.slug || test.id || 'luchobazz-writing',
    80,
  ).toLowerCase();
  const cefr = options?.cefrOverride ?? mapIeltsBandToCefr(test.difficulty, 'B2');

  const questions: ManifestQuestionEntry[] = [];
  const attachments: ManifestAttachmentEntry[] = [];
  const topics: string[] = ['ielts academic writing'];

  for (const [idx, task] of test.tasks.entries()) {
    const isTask1 = (task.task_type ?? '').toLowerCase() === 'task1' || task.task_number === 1;
    const rawPrompt = sanitizeExamText(task.prompt, 1650);
    if (rawPrompt.length < 30) continue;

    // Academic Writing Task 1 references a chart/graph ("The line graph/bar chart below...");
    // require its verified image attachment so learners never receive a chartless prompt.
    if (isTask1 && (!task1ImageAsset || !task1ImageAsset.mimeType.startsWith('image/'))) {
      continue;
    }

    const taskTitle = sanitizeSingleLine(
      task.title || (isTask1 ? 'Writing Task 1' : 'Writing Task 2'),
      90,
    );
    topics.push(taskTitle);
    const minWords = Math.max(
      120,
      Number.parseInt(String(task.min_words ?? (isTask1 ? 150 : 250)), 10) || (isTask1 ? 150 : 250),
    );
    const maxWords = isTask1 ? Math.max(minWords + 120, 280) : Math.max(minWords + 150, 400);
    const qId = deterministicUuid(`luchobazz:writing:${slug}:task-${task.task_number ?? idx + 1}`);

    if (isTask1 && task1ImageAsset) {
      const firstDescSentence = splitSentencesForSummary(task.figure_description ?? '')[0] ?? '';
      attachments.push({
        id: deterministicUuid(`luchobazz:writing:${slug}:att:task1-chart`),
        question_id: qId,
        file_name: task1ImageAsset.fileName,
        mime_type: task1ImageAsset.mimeType,
        local_path: task1ImageAsset.localPath,
        sha256: task1ImageAsset.sha256,
        alt_text: sanitizeSingleLine(firstDescSentence || taskTitle, 280),
      });
    }

    const figureNotes = isTask1 ? sanitizeSingleLine(task.figure_description, 1550) : '';
    const explanation = isTask1
      ? sanitizeExamText(
          `Chấm IELTS Academic Writing Task 1 theo 4 tiêu chí (Task Achievement, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy).${figureNotes ? ` Điểm dữ liệu chính cần nêu trong bài: ${figureNotes}` : ''}`,
          1900,
        )
      : 'Chấm IELTS Academic Writing Task 2 theo 4 tiêu chí chuẩn giám khảo (Task Response, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy). Cần nêu lập trường nhất quán, phân tích cân bằng hai mặt vấn đề và đưa ví dụ thực tế.';

    questions.push({
      id: qId,
      skill: 'writing',
      question_type: 'essay',
      passage: null,
      prompt: sanitizeSingleLine(
        `[${taskTitle}] ${rawPrompt} (Write at least ${minWords} words.)`,
        1900,
      ),
      options: [],
      correct_answer: null,
      explanation,
      points: 9,
      cefr_level: cefr,
      topics: cleanTopics([isTask1 ? 'writing task 1' : 'writing task 2', taskTitle], 5),
      rubric: makeWritingRubric({
        examTrack: 'ielts',
        points: 9,
        minWords,
        maxWords,
        task1: isTask1,
        bandDescriptors: isTask1
          ? [
              'Include a clear overview summarizing the highest/lowest figures and overall trend across time.',
              'Support comparisons with accurate numeric data from the attached chart without inventing details.',
            ]
          : [
              'Address both sides of the argument and state a clear personal opinion throughout the essay.',
              'Extend main points with coherent paragraphing, precise academic vocabulary, and concrete examples.',
            ],
      }),
    });
  }

  if (questions.length === 0) return null;

  return {
    id: deterministicUuid(`luchobazz:writing:paper:${slug}`),
    title: sanitizeSingleLine(
      test.title || `IELTS Academic Writing (${cefr}) · Task 1 & Task 2`,
      160,
    ),
    summary: sanitizeSingleLine(
      'Đề IELTS Academic Writing hoàn chỉnh gồm Task 1 (kèm biểu đồ ảnh JPEG xác thực trên R2) và Task 2 với Rubric 4 tiêu chí thang Band 9.',
      580,
    ),
    exam_track: 'ielts',
    cefr_level: cefr,
    duration_minutes: questions.length >= 2 ? 60 : 25,
    pass_percent: 70,
    is_timed: true,
    topics: cleanTopics([...topics, 'task 1 chart', 'ielts band 9 rubric'], 8),
    source: buildLuchoBazzSource(
      verifiedOn,
      'CC-BY-4.0 IELTS Academic Writing Task 1 (with verified chart JPEG) and Task 2 prompts paired with 4-criterion ielts_band_9 rubrics.',
    ),
    ...(attachments.length > 0 ? { attachments } : {}),
    questions,
  };
}

// ==================== 11. GITHUB TYA123233 IELTS SPEAKING PART 1/2/3 (CC-BY-4.0) ====================

export interface TyaSpeakingPart1Topic {
  slug: string;
  status?: string;
  topic: string;
  questions: string[];
}

export interface TyaSpeakingPart2Card {
  slug: string;
  category?: string;
  status?: string;
  topic: string;
  prompt: string;
  bullets: string[];
  closing?: string;
  part3?: string[];
  url?: string;
}

export interface TyaSpeakingPaperSpec {
  slug: string;
  title: string;
  summary: string;
  cefr_level: CefrLevel;
  part1Slug?: string;
  part2Category: 'person' | 'place' | 'object' | 'event';
  topics: string[];
}

const TYA_SPEAKING_REPO_URL = 'https://github.com/tya123233/ielts-speaking-questions-2026-sep-dec';
const TYA_SPEAKING_RIGHTS_URL =
  'https://github.com/tya123233/ielts-speaking-questions-2026-sep-dec/blob/main/LICENSE';
const REGION_SPECIFIC_RE = /\bin\s+china\b/i;

export function transformTyaSpeakingPapers(
  part1Topics: readonly TyaSpeakingPart1Topic[],
  part2Cards: readonly TyaSpeakingPart2Card[],
  verifiedOn: string,
  specs: readonly TyaSpeakingPaperSpec[],
): ManifestPaperEntry[] {
  const usedPart1Slugs = new Set<string>();
  const usedPart2Slugs = new Set<string>();
  const papers: ManifestPaperEntry[] = [];

  for (const spec of specs) {
    // 1. Select an unused Part 1 topic with at least 3 valid questions.
    const validPart1Pool = part1Topics.filter(
      (t) =>
        t.slug &&
        !usedPart1Slugs.has(t.slug) &&
        Array.isArray(t.questions) &&
        t.questions.filter((q) => sanitizeSingleLine(q, 300).length >= 10).length >= 3,
    );
    const chosenPart1 =
      (spec.part1Slug ? validPart1Pool.find((t) => t.slug === spec.part1Slug) : undefined) ??
      validPart1Pool[0];

    // 2. Select an unused Part 2 Cue Card matching the requested category with Part 3 follow-ups.
    const categoryCards = part2Cards.filter(
      (c) =>
        c.slug &&
        !usedPart2Slugs.has(c.slug) &&
        (c.category ?? '').toLowerCase() === spec.part2Category &&
        sanitizeSingleLine(c.prompt, 400).length >= 15 &&
        Array.isArray(c.bullets) &&
        c.bullets.length >= 2 &&
        Array.isArray(c.part3) &&
        c.part3.filter((q) => sanitizeSingleLine(q, 300).length >= 12).length >= 2,
    );
    const universalCard = categoryCards.find(
      (c) => !(c.part3 ?? []).some((q) => REGION_SPECIFIC_RE.test(q)),
    );
    const chosenCard = universalCard ?? categoryCards[0];

    if (!chosenPart1 || !chosenCard) continue;
    usedPart1Slugs.add(chosenPart1.slug);
    usedPart2Slugs.add(chosenCard.slug);

    const questions: ManifestQuestionEntry[] = [];

    // Q1: Part 1 Interview (3 connected questions)
    const p1Qs = chosenPart1.questions
      .map((q) => sanitizeSingleLine(q, 260))
      .filter((q) => q.length >= 10)
      .slice(0, 3);
    const p1TopicName = sanitizeSingleLine(chosenPart1.topic, 80);
    questions.push({
      id: deterministicUuid(`tya-speaking:${spec.slug}:part1:${chosenPart1.slug}`),
      skill: 'speaking',
      question_type: 'essay',
      passage: null,
      prompt: sanitizeExamText(
        `[IELTS Speaking Part 1 · Interview: ${p1TopicName}]\nAnswer all three short interview questions naturally (2–3 sentences each, 70–150 words total):\n1) ${p1Qs[0]}\n2) ${p1Qs[1]}\n3) ${p1Qs[2]}`,
        1900,
      ),
      options: [],
      correct_answer: null,
      explanation:
        'IELTS Speaking Part 1 đánh giá khả năng trả lời trực tiếp, mở rộng ý ngắn gọn bằng 1 lý do hoặc ví dụ cá nhân và sử dụng ngữ điệu tự nhiên.',
      points: 9,
      cefr_level: spec.cefr_level,
      topics: cleanTopics(['ielts speaking part 1', p1TopicName, ...spec.topics], 5),
      rubric: makeSpeakingRubric({
        examTrack: 'ielts',
        points: 9,
        minWords: 60,
        maxWords: 200,
        guidance:
          'Answer each Part 1 prompt directly, extend with a brief reason or personal detail, and avoid memorized one-word replies.',
        bandDescriptors: [
          'Keep answers natural, concise, and relevant to all three interview questions.',
          'Use everyday collocations and smooth discourse markers (actually, to be honest, mainly because).',
        ],
      }),
    });

    // Q2: Part 2 Cue Card (prompt + bullets + closing)
    const cueBullets = chosenCard.bullets
      .map((b) => sanitizeSingleLine(b, 200))
      .filter((b) => b.length >= 3);
    const cueClosing = sanitizeSingleLine(chosenCard.closing, 240);
    const cueTopicName = sanitizeSingleLine(chosenCard.topic, 90);
    const cueLines = [
      `[IELTS Speaking Part 2 · Cue Card: ${cueTopicName}]`,
      sanitizeSingleLine(chosenCard.prompt, 360),
      '',
      'You should say:',
      ...cueBullets.map((b) => `- ${b}`),
      ...(cueClosing ? [cueClosing] : []),
      '',
      '(1 minute preparation, 1–2 minutes long turn; draft a structured spoken script of 140–240 words.)',
    ];
    questions.push({
      id: deterministicUuid(`tya-speaking:${spec.slug}:part2:${chosenCard.slug}`),
      skill: 'speaking',
      question_type: 'essay',
      passage: null,
      prompt: sanitizeExamText(cueLines.join('\n'), 1900),
      options: [],
      correct_answer: null,
      explanation:
        'IELTS Speaking Part 2 yêu cầu nói liên tục 1–2 phút, bao quát đầy đủ các ý gợi ý (bullet points) và ý kết luận (explain why/how) với mạch kể chuyện rõ ràng.',
      points: 9,
      cefr_level: spec.cefr_level,
      topics: cleanTopics(
        ['ielts speaking part 2', 'cue card', spec.part2Category, cueTopicName],
        5,
      ),
      rubric: makeSpeakingRubric({
        examTrack: 'ielts',
        points: 9,
        minWords: 120,
        maxWords: 280,
        guidance:
          'Sustain a well-structured 1–2 minute monologue covering every bullet point and the closing explanation with natural signposting.',
        bandDescriptors: [
          'Address every cue-card bullet and dedicate strong detail to the final explanation prompt.',
          'Demonstrate narrative cohesion, descriptive vocabulary, and accurate past/present tense control.',
        ],
      }),
    });

    // Q3 & Q4: Part 3 Analytical Follow-up Discussions
    const p3Pool = (chosenCard.part3 ?? [])
      .map((q) => sanitizeSingleLine(q, 320))
      .filter((q) => q.length >= 12);
    const wrapP3Prompt = (p3Q: string, p3Idx: number) =>
      sanitizeSingleLine(
        `[IELTS Speaking Part 3 · Follow-up Discussion ${p3Idx + 1}] ${p3Q} (Develop an analytical spoken response of 75–160 words with clear reasoning and a broader societal example.)`,
        1900,
      );
    const pickedP3: string[] = [];
    for (const q of p3Pool) {
      if (pickedP3.length >= 2) break;
      const candidateWrapped = wrapP3Prompt(q, pickedP3.length);
      if (
        pickedP3.some(
          (prev, prevIdx) =>
            isNearDuplicatePrompt(prev, q, 0.72) ||
            isNearDuplicatePrompt(wrapP3Prompt(prev, prevIdx), candidateWrapped, 0.82),
        )
      ) {
        continue;
      }
      pickedP3.push(q);
    }

    for (const [p3Idx, p3Q] of pickedP3.entries()) {
      questions.push({
        id: deterministicUuid(`tya-speaking:${spec.slug}:part3:${chosenCard.slug}:${p3Idx}`),
        skill: 'speaking',
        question_type: 'essay',
        passage: null,
        prompt: wrapP3Prompt(p3Q, p3Idx),
        options: [],
        correct_answer: null,
        explanation:
          'IELTS Speaking Part 3 tập trung vào tư duy trừu tượng, so sánh đa chiều và giải thích nguyên nhân – hệ quả ở góc độ xã hội thay vì chỉ kể trải nghiệm cá nhân.',
        points: 9,
        cefr_level: spec.cefr_level,
        topics: cleanTopics(['ielts speaking part 3', spec.part2Category, cueTopicName], 5),
        rubric: makeSpeakingRubric({
          examTrack: 'ielts',
          points: 9,
          minWords: 65,
          maxWords: 220,
          guidance:
            'Present a clear analytical perspective, compare contrasting viewpoints where relevant, and support ideas with concrete examples.',
          bandDescriptors: [
            'Move beyond personal anecdotes to discuss broader trends, causes, and implications.',
            'Use complex clauses (conditionals, concessions, hedging) and precise topic vocabulary.',
          ],
        }),
      });
    }

    if (questions.length < 3) continue;

    papers.push({
      id: deterministicUuid(`tya-speaking:paper:${spec.slug}`),
      title: sanitizeSingleLine(spec.title, 160),
      summary: sanitizeSingleLine(spec.summary, 580),
      exam_track: 'ielts',
      cefr_level: spec.cefr_level,
      duration_minutes: 15,
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics(
        [
          'ielts speaking',
          'part 1 2 3',
          spec.part2Category,
          p1TopicName,
          cueTopicName,
          ...spec.topics,
        ],
        8,
      ),
      source: {
        publisher: 'GitHub · tya123233',
        title: 'ielts-speaking-questions-2026-sep-dec',
        url: TYA_SPEAKING_REPO_URL,
        rights_url: TYA_SPEAKING_RIGHTS_URL,
        license: 'CC-BY-4.0',
        usage:
          'CC-BY-4.0 IELTS Speaking Part 1 interview topics, Part 2 cue cards, and Part 3 discussion questions packaged with 4-criterion ielts_band_9 rubrics.',
        verified_on: verifiedOn,
      },
      questions,
    });
  }

  return papers;
}
