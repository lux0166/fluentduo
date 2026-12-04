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

export function sanitizeExamText(raw: string | null | undefined, maxLen: number): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]{1,120}>/g, ' ')
    .replace(/\uFFFD/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
    .slice(0, maxLen)
    .trim();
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

function makeIeltsWritingRubric(input: {
  points: number;
  minWords?: number;
  maxWords?: number;
  highlights?: readonly string[];
  advices?: readonly string[];
  sampleAnswer?: string;
}): ExamQuestionRubric {
  const per = Math.round((input.points / 4) * 100) / 100;
  const descriptors = [
    ...(input.highlights ?? []).slice(0, 2).map((s) => `Strength: ${sanitizeSingleLine(s, 240)}`),
    ...(input.advices ?? []).slice(0, 2).map((s) => `Target: ${sanitizeSingleLine(s, 240)}`),
  ].filter((d) => d.length >= 12);

  return {
    scale: 'ielts_band_9',
    min_words: input.minWords ?? 200,
    max_words: input.maxWords ?? 350,
    ...(input.sampleAnswer ? { sample_answer: sanitizeExamText(input.sampleAnswer, 3500) } : {}),
    criteria: [
      {
        code: 'task_response',
        title: 'Task Response',
        description:
          'Address every part of the prompt with a clear position and well-extended supporting arguments.',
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
  sampleAnswer?: string;
  guidance?: string;
}): ExamQuestionRubric {
  const per = Math.round((input.points / 4) * 100) / 100;
  return {
    scale: input.examTrack === 'ielts' ? 'ielts_band_9' : 'points',
    min_words: 45,
    max_words: 220,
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

export function transformIrfanReadingRows(
  rows: readonly IrfanReadingRow[],
  verifiedOn: string,
  options?: { track?: ExamTrack; cefrOverride?: CefrLevel; idPrefix?: string },
): ManifestPaperEntry[] {
  const track = options?.track ?? 'ielts';
  const idPrefix = options?.idPrefix ?? `irfan-${track}`;
  const papers: ManifestPaperEntry[] = [];

  for (const row of rows) {
    if (!row.id || !Array.isArray(row.paragraphs) || !Array.isArray(row.question_groups)) continue;
    const rawPassage = row.paragraphs
      .map((p) => `[${sanitizeSingleLine(p.label, 8)}] ${sanitizeExamText(p.text, 1400)}`)
      .join('\n\n');
    const passage = sanitizeExamText(rawPassage, 5800);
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
): ManifestPaperEntry[] {
  const uniqueRows: ChilliesWritingRow[] = [];
  const seenQ = new Set<string>();
  for (const row of rows) {
    const q = sanitizeSingleLine(row.question, 1600);
    if (q.length < 30 || seenQ.has(q.toLowerCase())) continue;
    seenQ.add(q.toLowerCase());
    uniqueRows.push(row);
  }

  const papers: ManifestPaperEntry[] = [];
  for (const spec of specs) {
    const chunk = uniqueRows.slice(spec.sliceStart, spec.sliceStart + spec.sliceCount);
    if (chunk.length === 0) continue;

    const topics: string[] = [];
    const questions: ManifestQuestionEntry[] = chunk.map((row, idx) => {
      const topic = sanitizeSingleLine(row.topic || 'Academic Argument', 64);
      topics.push(topic);
      const advices = (row.gpt_advices ?? []).slice(0, 3);
      const highlights = (row.gpt_positive_highlights ?? []).slice(0, 2);
      const useSample =
        typeof row.overall_band === 'number' && row.overall_band >= 6.5 && row.essay_text;

      return {
        id: deterministicUuid(`chillies:${spec.slug}:q:${row.essay_id ?? idx}`),
        skill: 'writing',
        question_type: 'essay',
        passage: null,
        prompt: sanitizeSingleLine(
          `[IELTS Writing Task 2 · ${topic}] ${sanitizeSingleLine(row.question, 1500)} (Write 200–300 words.)`,
          1900,
        ),
        options: [],
        correct_answer: null,
        explanation: sanitizeExamText(
          advices.length > 0
            ? `Tiêu chí chấm IELTS Writing: ${advices.map((a) => sanitizeSingleLine(a, 350)).join(' ')}`
            : 'Chấm theo 4 tiêu chí chuẩn IELTS Writing: Task Response, Coherence & Cohesion, Lexical Resource và Grammatical Range.',
          1800,
        ),
        points: 9,
        cefr_level: spec.cefr_level,
        topics: cleanTopics([topic, 'writing task 2', 'essay'], 5),
        rubric: makeIeltsWritingRubric({
          points: 9,
          highlights,
          advices,
          ...(useSample ? { sampleAnswer: row.essay_text } : {}),
        }),
      };
    });

    papers.push({
      id: deterministicUuid(`chillies:paper:${spec.slug}`),
      title: sanitizeSingleLine(spec.title, 160),
      summary: sanitizeSingleLine(
        `Bộ đề luyện viết học thuật (${spec.cefr_level}) kèm Rubric 4 tiêu chí chuẩn IELTS và hướng dẫn cải thiện lập luận.`,
        580,
      ),
      exam_track: spec.exam_track,
      cefr_level: spec.cefr_level,
      duration_minutes: Math.min(60, questions.length * 25),
      pass_percent: 70,
      is_timed: true,
      topics: cleanTopics([...topics, 'ielts writing', 'essay rubric'], 8),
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

export function transformJackrongWritingRows(
  rows: readonly JackrongWritingRow[],
  verifiedOn: string,
): ManifestPaperEntry[] {
  const uniquePrompts: Array<{ id: string; prompt: string; band: string; notes: string }> = [];
  const seen = new Set<string>();

  for (const [idx, row] of rows.entries()) {
    const rawTopic = row.topic ?? '';
    const firstParagraph = sanitizeSingleLine(rawTopic.split(/\n\s*\n/)[0] ?? '', 1200);
    if (firstParagraph.length < 35 || seen.has(firstParagraph.toLowerCase())) continue;
    seen.add(firstParagraph.toLowerCase());
    const evalSummary = sanitizeSingleLine(
      (row.evaluation ?? '').replace(/[#*|>`]/g, ' ').replace(/\s+/g, ' '),
      600,
    );
    uniquePrompts.push({
      id: row.id ?? `jr-${idx}`,
      prompt: firstParagraph,
      band: sanitizeSingleLine(row.band ?? '7.0', 16),
      notes: evalSummary,
    });
  }

  if (uniquePrompts.length === 0) return [];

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
    explanation: sanitizeExamText(
      `Hướng dẫn chấm điểm chuẩn giám khảo IELTS (4 tiêu chí TA/CC/LR/GRA). Tham khảo nhận xét chuyên sâu: ${item.notes || 'Giữ lập trường nhất quán, dùng collocation học thuật và kiểm soát cấu trúc câu phức.'}`,
      1800,
    ),
    points: 9,
    cefr_level: 'C1',
    topics: cleanTopics(['ielts writing', 'examiner feedback', 'critical essay'], 5),
    rubric: makeIeltsWritingRubric({
      points: 9,
      minWords: 220,
      maxWords: 340,
      advices: [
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
): ManifestPaperEntry[] {
  const cleanRows: Array<{ q: string; a: string }> = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const q = sanitizeSingleLine(row.instruction, 1000);
    const a = sanitizeExamText(row.response, 2800);
    if (q.length < 10 || a.length < 30 || seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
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
): ManifestPaperEntry[] {
  const cleanRows: Array<{ question: string; answer: boolean; passage: string }> = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (typeof row.answer !== 'boolean') continue;
    const rawQ = sanitizeSingleLine(row.question, 600);
    const passage = sanitizeExamText(row.passage, 3500);
    if (rawQ.length < 12 || passage.length < 120) continue;
    const capitalized = rawQ.charAt(0).toUpperCase() + rawQ.slice(1);
    const formattedQ = capitalized.endsWith('?') ? capitalized : `${capitalized}?`;
    if (seen.has(formattedQ.toLowerCase())) continue;
    seen.add(formattedQ.toLowerCase());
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
            ...(group.imageAlt ? { alt_text: sanitizeSingleLine(group.imageAlt, 280) } : {}),
          });
        }
      }

      const opts: ExamOption[] = (['a', 'b', 'c', 'd'] as const)
        .filter((k) => Boolean(q.options[k]))
        .map((k) => ({
          key: k.toUpperCase(),
          text: sanitizeSingleLine(q.options[k], 460),
        }));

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
          rubric: makeIeltsWritingRubric({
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
          rubric: makeIeltsWritingRubric({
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
          rubric: makeIeltsWritingRubric({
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
          rubric: makeIeltsWritingRubric({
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
          rubric: makeIeltsWritingRubric({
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
  ];
}
