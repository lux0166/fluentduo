import { createHash, randomInt } from 'node:crypto';
import { z } from 'zod';
import {
  AI_PLACEMENT_BLUEPRINT_ID,
  AI_PLACEMENT_RECOMMENDED_MINUTES,
  aiCefrLevelSchema,
  aiExamQuestionSnapshotSchema,
  aiExamSnapshotSchema,
  aiReadingPassageSnapshotSchema,
  aiWritingCorrectionSchema,
  aiWritingCriterionSchema,
  aiWritingTaskSnapshotSchema,
  type AiCefrLevel,
  type AiEvaluationResult,
  type AiExamSnapshot,
  type AiExamView,
  type AiOptionKey,
  type AiSectionKey,
  type AiWritingEvaluation,
} from './ai-assessment.types';
import type { ConversationAnswers, ConversationProposal } from './first-conversation.schemas';

export interface AiThemeSeed {
  key: string;
  domain: string;
  situation: string;
  format: string;
  labelVi: string;
  goalLabelEn: string;
}

interface ThemeDomain {
  id: string;
  nameEn: string;
  labelVi: string;
  goals: readonly string[];
}

interface ThemeSituation {
  id: string;
  nameEn: string;
  labelVi: string;
}

interface ThemeFormat {
  id: string;
  nameEn: string;
}

const THEME_DOMAINS: readonly ThemeDomain[] = [
  {
    id: 'saas_product',
    nameEn: 'B2B cloud software product launch',
    labelVi: 'Ra mắt sản phẩm phần mềm B2B',
    goals: ['work', 'explore'],
  },
  {
    id: 'supply_chain',
    nameEn: 'international freight and supply-chain logistics',
    labelVi: 'Chuỗi cung ứng & vận tải quốc tế',
    goals: ['work', 'explore'],
  },
  {
    id: 'fintech_ops',
    nameEn: 'digital banking and payment compliance',
    labelVi: 'Ngân hàng số & vận hành tài chính',
    goals: ['work', 'ielts'],
  },
  {
    id: 'green_energy',
    nameEn: 'renewable solar microgrid engineering',
    labelVi: 'Năng lượng tái tạo & kỹ thuật xanh',
    goals: ['work', 'study', 'ielts'],
  },
  {
    id: 'healthcare_clinic',
    nameEn: 'telemedicine and patient care coordination',
    labelVi: 'Y tế số & chăm sóc bệnh nhân',
    goals: ['work', 'communication', 'ielts'],
  },
  {
    id: 'hospitality_resort',
    nameEn: 'boutique eco-resort guest experience',
    labelVi: 'Dịch vụ lưu trú & khu nghỉ dưỡng xanh',
    goals: ['travel', 'communication', 'work'],
  },
  {
    id: 'aviation_transit',
    nameEn: 'international airport transfers and itinerary recovery',
    labelVi: 'Hành trình bay & xử lý sự cố du lịch',
    goals: ['travel', 'communication'],
  },
  {
    id: 'culinary_exchange',
    nameEn: 'specialty coffee roasting and regional gastronomy',
    labelVi: 'Ẩm thực địa phương & văn hóa cà phê',
    goals: ['travel', 'communication', 'explore'],
  },
  {
    id: 'urban_mobility',
    nameEn: 'smart public transit and bike-sharing networks',
    labelVi: 'Giao thông đô thị thông minh',
    goals: ['ielts', 'study', 'travel'],
  },
  {
    id: 'edtech_campus',
    nameEn: 'university research exchange and lab collaboration',
    labelVi: 'Trao đổi nghiên cứu đại học',
    goals: ['study', 'ielts'],
  },
  {
    id: 'marine_ecology',
    nameEn: 'coastal reef conservation and field data reporting',
    labelVi: 'Bảo tồn sinh thái biển & báo cáo thực địa',
    goals: ['ielts', 'study'],
  },
  {
    id: 'ecommerce_retail',
    nameEn: 'cross-border e-commerce merchandising',
    labelVi: 'Thương mại điện tử xuyên biên giới',
    goals: ['work', 'explore'],
  },
  {
    id: 'architecture_studio',
    nameEn: 'sustainable urban housing and studio critique',
    labelVi: 'Kiến trúc bền vững & phản biện thiết kế',
    goals: ['work', 'study', 'ielts'],
  },
  {
    id: 'creative_media',
    nameEn: 'documentary podcast production and audience outreach',
    labelVi: 'Sản xuất nội dung số & truyền thông',
    goals: ['communication', 'work', 'explore'],
  },
  {
    id: 'cybersecurity_team',
    nameEn: 'enterprise cloud security incident readiness',
    labelVi: 'An ninh mạng & ứng phó sự cố hệ thống',
    goals: ['work', 'study'],
  },
  {
    id: 'museum_culture',
    nameEn: 'international art exhibition curation and visitor tours',
    labelVi: 'Triển lãm văn hóa & hướng dẫn quốc tế',
    goals: ['travel', 'communication', 'ielts'],
  },
  {
    id: 'agritech_export',
    nameEn: 'precision agriculture and specialty fruit export',
    labelVi: 'Nông nghiệp công nghệ cao & xuất khẩu',
    goals: ['work', 'ielts'],
  },
  {
    id: 'remote_teamwork',
    nameEn: 'distributed engineering sprints across time zones',
    labelVi: 'Làm việc nhóm xuyên múi giờ',
    goals: ['work', 'communication'],
  },
  {
    id: 'sports_wellness',
    nameEn: 'community marathon organization and athlete coaching',
    labelVi: 'Tổ chức giải chạy & sức khỏe cộng đồng',
    goals: ['communication', 'travel', 'explore'],
  },
  {
    id: 'library_archive',
    nameEn: 'digital humanities archive and student seminar',
    labelVi: 'Hội thảo học thuật & thư viện số',
    goals: ['study', 'ielts'],
  },
  {
    id: 'manufacturing_qa',
    nameEn: 'precision electronics assembly and quality audits',
    labelVi: 'Kiểm định chất lượng & sản xuất điện tử',
    goals: ['work'],
  },
  {
    id: 'civic_volunteering',
    nameEn: 'neighborhood green-space festival and local partnership',
    labelVi: 'Dự án cộng đồng & không gian xanh',
    goals: ['communication', 'explore', 'ielts'],
  },
  {
    id: 'biotech_seminar',
    nameEn: 'clinical nutrition study and peer review',
    labelVi: 'Nghiên cứu dinh dưỡng & phản biện học thuật',
    goals: ['study', 'ielts'],
  },
  {
    id: 'fashion_sourcing',
    nameEn: 'ethical textile sourcing and seasonal showroom planning',
    labelVi: 'Chuỗi cung ứng dệt may bền vững',
    goals: ['work', 'explore'],
  },
];

const THEME_SITUATIONS: readonly ThemeSituation[] = [
  {
    id: 'timeline_shift',
    nameEn: 'renegotiating a tight milestone deadline',
    labelVi: 'điều chỉnh mốc tiến độ',
  },
  {
    id: 'client_feedback',
    nameEn: 'responding to unexpected stakeholder feedback',
    labelVi: 'phản hồi góp ý từ đối tác',
  },
  {
    id: 'budget_tradeoff',
    nameEn: 'justifying resource allocation trade-offs',
    labelVi: 'cân đối nguồn lực và ngân sách',
  },
  {
    id: 'onboarding_brief',
    nameEn: 'briefing a newly joined international member',
    labelVi: 'định hướng thành viên mới',
  },
  {
    id: 'vendor_issue',
    nameEn: 'resolving a supplier specification discrepancy',
    labelVi: 'xử lý sai lệch nhà cung cấp',
  },
  {
    id: 'pilot_results',
    nameEn: 'presenting early findings from a pilot trial',
    labelVi: 'trình bày kết quả thử nghiệm',
  },
  {
    id: 'policy_rollout',
    nameEn: 'announcing a new operational procedure',
    labelVi: 'triển khai quy trình mới',
  },
  {
    id: 'event_contingency',
    nameEn: 'handling a last-minute venue or schedule change',
    labelVi: 'xử lý thay đổi lịch đột xuất',
  },
  {
    id: 'quality_review',
    nameEn: 'auditing quality metrics before final sign-off',
    labelVi: 'rà soát chất lượng trước bàn giao',
  },
  {
    id: 'partnership_pitch',
    nameEn: 'proposing a joint cross-team initiative',
    labelVi: 'đề xuất sáng kiến hợp tác',
  },
  {
    id: 'service_recovery',
    nameEn: 'turning around a delayed customer request',
    labelVi: 'khắc phục trải nghiệm khách hàng',
  },
  {
    id: 'research_debate',
    nameEn: 'comparing competing interpretations of recent data',
    labelVi: 'so sánh góc nhìn từ dữ liệu',
  },
];

const THEME_FORMATS: readonly ThemeFormat[] = [
  { id: 'internal_memo', nameEn: 'internal team memo' },
  { id: 'client_email', nameEn: 'professional client email' },
  { id: 'project_brief', nameEn: 'short project status brief' },
  { id: 'newsletter_note', nameEn: 'community or industry bulletin' },
  { id: 'meeting_recap', nameEn: 'post-meeting action summary' },
  { id: 'policy_notice', nameEn: 'operational policy announcement' },
];

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'in',
  'on',
  'at',
  'for',
  'by',
  'with',
  'from',
  'as',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'do',
  'does',
  'did',
  'will',
  'would',
  'can',
  'could',
  'should',
  'may',
  'might',
  'must',
  'and',
  'or',
  'but',
  'if',
  'that',
  'this',
  'these',
  'those',
  'it',
  'its',
  'we',
  'our',
  'you',
  'your',
  'they',
  'their',
  'he',
  'she',
  'his',
  'her',
  'not',
  'no',
  'so',
  'about',
  'into',
  'than',
  'which',
  'who',
  'what',
  'when',
  'where',
  'why',
  'how',
  'most',
  'best',
  'following',
  'according',
  'passage',
  'response',
  'sentence',
  'complete',
  'choose',
]);

const SECTION_LABELS_VI: Readonly<Record<AiSectionKey, string>> = {
  grammar_vocab: 'Ngữ pháp & Từ vựng',
  reading: 'Đọc hiểu văn bản',
  pragmatics: 'Phản xạ giao tiếp',
};

const GOAL_LABEL_EN: Readonly<Record<string, string>> = {
  work: 'workplace English communication',
  communication: 'everyday and social spoken interaction',
  study: 'academic study and seminar comprehension',
  ielts: 'IELTS Academic and general fluency',
  travel: 'international travel and hospitality communication',
  explore: 'practical general English communication',
};

const PERM_4: readonly (readonly [AiOptionKey, AiOptionKey, AiOptionKey, AiOptionKey])[] = [
  ['a', 'b', 'c', 'd'],
  ['a', 'b', 'd', 'c'],
  ['a', 'c', 'b', 'd'],
  ['a', 'c', 'd', 'b'],
  ['a', 'd', 'b', 'c'],
  ['a', 'd', 'c', 'b'],
  ['b', 'a', 'c', 'd'],
  ['b', 'a', 'd', 'c'],
  ['b', 'c', 'a', 'd'],
  ['b', 'c', 'd', 'a'],
  ['b', 'd', 'a', 'c'],
  ['b', 'd', 'c', 'a'],
  ['c', 'a', 'b', 'd'],
  ['c', 'a', 'd', 'b'],
  ['c', 'b', 'a', 'd'],
  ['c', 'b', 'd', 'a'],
  ['c', 'd', 'a', 'b'],
  ['c', 'd', 'b', 'a'],
  ['d', 'a', 'b', 'c'],
  ['d', 'a', 'c', 'b'],
  ['d', 'b', 'a', 'c'],
  ['d', 'b', 'c', 'a'],
  ['d', 'c', 'a', 'b'],
  ['d', 'c', 'b', 'a'],
];
const DISPLAY_KEYS_4: readonly AiOptionKey[] = ['a', 'b', 'c', 'd'];

const CEFR_ORDER: readonly AiCefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];

export function pickFreshThemeSeed(
  answers: ConversationAnswers | undefined,
  recentThemeKeys: readonly string[],
  nextInt: (maxExclusive: number) => number = (max) => randomInt(max),
): AiThemeSeed {
  const goal = answers?.goal ?? 'explore';
  const recentKeySet = new Set(recentThemeKeys);
  const recentDomainCounts = new Map<string, number>();
  const recentSituationCounts = new Map<string, number>();

  for (const key of recentThemeKeys) {
    const [domainId, situationId] = key.split(':');
    if (domainId) recentDomainCounts.set(domainId, (recentDomainCounts.get(domainId) ?? 0) + 1);
    if (situationId) {
      recentSituationCounts.set(situationId, (recentSituationCounts.get(situationId) ?? 0) + 1);
    }
  }

  const alignedDomains = THEME_DOMAINS.filter((d) => d.goals.includes(goal));
  const domainPool = alignedDomains.length >= 6 ? alignedDomains : THEME_DOMAINS;

  const minDomainUsage = Math.min(...domainPool.map((d) => recentDomainCounts.get(d.id) ?? 0));
  const freshDomains = domainPool.filter(
    (d) => (recentDomainCounts.get(d.id) ?? 0) === minDomainUsage,
  );
  const domain = freshDomains[nextInt(freshDomains.length)] ?? domainPool[0] ?? THEME_DOMAINS[0];
  if (!domain) throw new Error('THEME_DOMAINS is empty');

  const minSituationUsage = Math.min(
    ...THEME_SITUATIONS.map((s) => recentSituationCounts.get(s.id) ?? 0),
  );
  const freshSituations = THEME_SITUATIONS.filter(
    (s) => (recentSituationCounts.get(s.id) ?? 0) === minSituationUsage,
  );
  const situation = freshSituations[nextInt(freshSituations.length)] ?? THEME_SITUATIONS[0];
  if (!situation) throw new Error('THEME_SITUATIONS is empty');

  const candidateFormats = THEME_FORMATS.filter(
    (f) => !recentKeySet.has(`${domain.id}:${situation.id}:${f.id}`),
  );
  const formatPool = candidateFormats.length > 0 ? candidateFormats : THEME_FORMATS;
  const format = formatPool[nextInt(formatPool.length)] ?? THEME_FORMATS[0];
  if (!format) throw new Error('THEME_FORMATS is empty');

  return {
    key: `${domain.id}:${situation.id}:${format.id}`,
    domain: domain.nameEn,
    situation: situation.nameEn,
    format: format.nameEn,
    labelVi: `${domain.labelVi} · ${situation.labelVi}`,
    goalLabelEn: GOAL_LABEL_EN[goal] ?? 'practical general English communication',
  };
}

export function normalizeTokensForUniqueness(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/_{2,}/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ');
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

export function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export interface UniquenessCheckResult {
  unique: boolean;
  maxSimilarity: number;
  overlappingStems: string[];
}

export function extractSnapshotStems(snapshot: AiExamSnapshot): string[] {
  return [
    ...snapshot.questions.map((q) => (q.context_line ? `${q.context_line} ${q.prompt}` : q.prompt)),
    `${snapshot.reading_passage.heading} ${snapshot.reading_passage.body.slice(0, 260)}`,
    snapshot.writing_task.prompt_en,
  ];
}

export function checkAiExamUniqueness(
  candidate: AiExamSnapshot,
  recentStems: readonly string[],
): UniquenessCheckResult {
  const overlappingStems: string[] = [];
  let maxSimilarity = 0;

  // 1. Check internal uniqueness across the 10 generated MCQ items
  const questionTokenSets = candidate.questions.map((q) =>
    normalizeTokensForUniqueness(q.context_line ? `${q.context_line} ${q.prompt}` : q.prompt),
  );
  for (let i = 0; i < questionTokenSets.length; i += 1) {
    const tokensI = questionTokenSets[i];
    if (!tokensI) continue;
    for (let j = i + 1; j < questionTokenSets.length; j += 1) {
      const tokensJ = questionTokenSets[j];
      const questionJ = candidate.questions[j];
      if (!tokensJ || !questionJ) continue;
      const sim = jaccardSimilarity(tokensI, tokensJ);
      if (sim > maxSimilarity) maxSimilarity = sim;
      if (sim >= 0.65) {
        overlappingStems.push(questionJ.prompt);
      }
    }
  }

  // 2. Check cross-learner uniqueness against recent DB exam stems
  const recentTokenSets = recentStems
    .map((s) => ({ raw: s, tokens: normalizeTokensForUniqueness(s) }))
    .filter((entry) => entry.tokens.size >= 3);

  for (let i = 0; i < candidate.questions.length; i += 1) {
    const qTokens = questionTokenSets[i];
    const questionI = candidate.questions[i];
    if (!qTokens || !questionI || qTokens.size < 3) continue;
    for (const prev of recentTokenSets) {
      const sim = jaccardSimilarity(qTokens, prev.tokens);
      if (sim > maxSimilarity) maxSimilarity = sim;
      if (sim >= 0.45) {
        overlappingStems.push(questionI.prompt);
        break;
      }
    }
  }

  const passageTokens = normalizeTokensForUniqueness(
    `${candidate.reading_passage.heading} ${candidate.reading_passage.body.slice(0, 260)}`,
  );
  for (const prev of recentTokenSets) {
    const sim = jaccardSimilarity(passageTokens, prev.tokens);
    if (sim > maxSimilarity) maxSimilarity = sim;
    if (sim >= 0.38) {
      overlappingStems.push(candidate.reading_passage.heading);
      break;
    }
  }

  const writingTokens = normalizeTokensForUniqueness(candidate.writing_task.prompt_en);
  for (const prev of recentTokenSets) {
    const sim = jaccardSimilarity(writingTokens, prev.tokens);
    if (sim > maxSimilarity) maxSimilarity = sim;
    if (sim >= 0.48) {
      overlappingStems.push(candidate.writing_task.prompt_en);
      break;
    }
  }

  const dedupedOverlaps = Array.from(new Set(overlappingStems)).slice(0, 6);
  return {
    unique: dedupedOverlaps.length === 0,
    maxSimilarity: Number(maxSimilarity.toFixed(3)),
    overlappingStems: dedupedOverlaps,
  };
}

export function computeAiExamFingerprint(
  snapshot: Pick<AiExamSnapshot, 'reading_passage' | 'questions' | 'writing_task'>,
): string {
  const canonical = [
    snapshot.reading_passage.heading.trim().toLowerCase(),
    ...snapshot.questions.map((q) => q.prompt.trim().toLowerCase()),
    snapshot.writing_task.prompt_en.trim().toLowerCase(),
  ].join('\n');
  return createHash('sha256').update(canonical).digest('hex');
}

export const rawGeneratedAiExamSchema = z.object({
  theme_label: z.string().trim().min(4).max(180),
  reading_passage: aiReadingPassageSnapshotSchema,
  questions: z.array(aiExamQuestionSnapshotSchema).length(10),
  writing_task: aiWritingTaskSnapshotSchema,
  speaking_prompt: z.string().trim().min(15).max(450),
});

export type RawGeneratedAiExam = z.infer<typeof rawGeneratedAiExamSchema>;

export function validateGeneratedAiExam(
  raw: unknown,
  meta: {
    generationId: string;
    generatedAt: string;
    provenance: 'ai_live' | 'fixture';
    provider: string;
    model: string;
    themeKey: string;
    targetGoal: string;
  },
): { ok: true; data: AiExamSnapshot } | { ok: false; reason: string } {
  const parsed = rawGeneratedAiExamSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      reason: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid AI exam payload',
    };
  }

  const data = parsed.data;
  const grammar = data.questions.filter((q) => q.section === 'grammar_vocab');
  const reading = data.questions.filter((q) => q.section === 'reading');
  const pragmatics = data.questions.filter((q) => q.section === 'pragmatics');

  if (grammar.length !== 4 || reading.length !== 3 || pragmatics.length !== 3) {
    return {
      ok: false,
      reason: `Expected 4 grammar_vocab, 3 reading, 3 pragmatics questions (got ${grammar.length}/${reading.length}/${pragmatics.length})`,
    };
  }

  const ordered = [...grammar, ...reading, ...pragmatics].map((q, idx) => ({
    ...q,
    id: `q${idx + 1}`,
  }));

  for (const q of ordered) {
    const uniqueOpts = new Set(Object.values(q.options).map((opt) => opt.trim().toLowerCase()));
    if (uniqueOpts.size !== 4) {
      return { ok: false, reason: `Question ${q.id} must have 4 distinct options` };
    }
  }

  const cefrLevels = new Set(ordered.map((q) => q.cefr));
  if (cefrLevels.size < 3) {
    return {
      ok: false,
      reason: 'Questions must span at least 3 distinct CEFR levels across A2-C1',
    };
  }

  if (data.writing_task.max_words < data.writing_task.min_words + 20) {
    return { ok: false, reason: 'Writing task max_words must exceed min_words by at least 20' };
  }

  const snapshot: AiExamSnapshot = {
    version: AI_PLACEMENT_BLUEPRINT_ID,
    generation_id: meta.generationId,
    generated_at: meta.generatedAt,
    provenance: meta.provenance,
    provider: meta.provider,
    model: meta.model,
    theme_key: meta.themeKey,
    theme_label: data.theme_label,
    target_goal: meta.targetGoal,
    prompt_fingerprint: computeAiExamFingerprint({
      reading_passage: data.reading_passage,
      questions: ordered,
      writing_task: data.writing_task,
    }),
    reading_passage: data.reading_passage,
    questions: ordered,
    writing_task: data.writing_task,
    speaking_prompt: data.speaking_prompt,
  };

  const strictCheck = aiExamSnapshotSchema.safeParse(snapshot);
  if (!strictCheck.success) {
    return {
      ok: false,
      reason: strictCheck.error.issues[0]?.message ?? 'Snapshot failed strict validation',
    };
  }
  return { ok: true, data: strictCheck.data };
}

function optionPermutationForAiQuestion(
  studentId: string,
  generationId: string,
  questionId: string,
): readonly [AiOptionKey, AiOptionKey, AiOptionKey, AiOptionKey] {
  const digest = createHash('sha256').update(`${studentId}:${generationId}:${questionId}`).digest();
  const idx = (digest[0] ?? 0) % PERM_4.length;
  return PERM_4[idx] ?? ['a', 'b', 'c', 'd'];
}

export function expectedAnswersForAiExam(
  snapshot: AiExamSnapshot,
  studentId: string,
): Record<string, AiOptionKey> {
  const expected: Record<string, AiOptionKey> = {};
  for (const q of snapshot.questions) {
    const perm = optionPermutationForAiQuestion(studentId, snapshot.generation_id, q.id);
    const pos = perm.indexOf(q.correct_answer);
    expected[q.id] = DISPLAY_KEYS_4[pos >= 0 ? pos : 0] ?? 'a';
  }
  return expected;
}

export function presentAiExamForLearner(
  snapshot: AiExamSnapshot,
  studentId: string,
  revealReview: boolean,
  responses: Readonly<Record<string, AiOptionKey>> = {},
): AiExamView {
  const expected = revealReview ? expectedAnswersForAiExam(snapshot, studentId) : null;

  return {
    version: snapshot.version,
    generation_id: snapshot.generation_id,
    generated_at: snapshot.generated_at,
    provenance: snapshot.provenance,
    model: snapshot.model,
    theme_label: snapshot.theme_label,
    recommended_minutes: AI_PLACEMENT_RECOMMENDED_MINUTES,
    total_questions: snapshot.questions.length,
    reading_passage: {
      label: snapshot.reading_passage.label,
      heading: snapshot.reading_passage.heading,
      body: snapshot.reading_passage.body,
      ...(revealReview ? { translation_vi: snapshot.reading_passage.translation_vi } : {}),
    },
    questions: snapshot.questions.map((q, idx) => {
      const perm = optionPermutationForAiQuestion(studentId, snapshot.generation_id, q.id);
      const options = DISPLAY_KEYS_4.map((displayKey, optIdx) => {
        const sourceKey = perm[optIdx] ?? displayKey;
        return { key: displayKey, text: q.options[sourceKey] };
      });
      const correct = expected?.[q.id] ?? 'a';
      const userAnswer = responses[q.id] ?? null;
      return {
        id: q.id,
        order_index: idx + 1,
        section: q.section,
        cefr: q.cefr,
        ...(q.context_line !== undefined ? { context_line: q.context_line } : {}),
        prompt: q.prompt,
        options,
        ...(revealReview
          ? {
              review: {
                user_answer: userAnswer,
                correct_answer: correct,
                is_correct: userAnswer === correct,
                explanation_vi: q.explanation_vi,
              },
            }
          : {}),
      };
    }),
    writing_task: snapshot.writing_task,
  };
}

export interface AiObjectiveScoringSummary {
  total_correct: number;
  total_questions: number;
  total_percent: number;
  section_breakdown: AiEvaluationResult['section_breakdown'];
  cefr_breakdown: AiEvaluationResult['cefr_breakdown'];
  skill_scores: {
    grammar_vocab: number;
    reading: number;
    pragmatics: number;
  };
  objective_band: AiCefrLevel;
  item_results: Array<{
    id: string;
    section: AiSectionKey;
    cefr: AiCefrLevel;
    subskill: string;
    prompt: string;
    user_answer_text: string | null;
    correct_answer_text: string;
    is_correct: boolean;
  }>;
}

export function calibrateObjectiveCefr(
  totalPercent: number,
  cefrBreakdown: readonly AiEvaluationResult['cefr_breakdown'][number][],
): AiCefrLevel {
  const byBand = new Map(cefrBreakdown.map((b) => [b.band, b]));
  const a1a2 = byBand.get('A1_A2');
  const b1 = byBand.get('B1');
  const b2 = byBand.get('B2');
  const c1 = byBand.get('C1');

  const upperTotal = (b2?.total ?? 0) + (c1?.total ?? 0);
  const upperCorrect = (b2?.correct ?? 0) + (c1?.correct ?? 0);
  const upperPct = upperTotal > 0 ? Math.round((upperCorrect / upperTotal) * 100) : 0;

  const a1a2Pct = a1a2 && a1a2.total > 0 ? a1a2.percent : 100;
  const b1Pct = b1 && b1.total > 0 ? b1.percent : totalPercent;
  const b2Pct = b2 && b2.total > 0 ? b2.percent : upperPct;
  const c1Pct = c1 && c1.total > 0 ? c1.percent : upperPct;

  if (totalPercent >= 88 && upperPct >= 75 && c1Pct >= 50) return 'C1';
  if (totalPercent >= 70 && (b2Pct >= 50 || upperPct >= 55)) return 'B2';
  if (totalPercent >= 50 && (b1Pct >= 40 || upperPct >= 40)) return 'B1';
  if (totalPercent >= 30 && a1a2Pct >= 50) return 'A2';
  return 'A1';
}

export function scoreAiObjectiveAnswers(
  snapshot: AiExamSnapshot,
  studentId: string,
  responses: Readonly<Record<string, AiOptionKey>>,
): AiObjectiveScoringSummary {
  const expected = expectedAnswersForAiExam(snapshot, studentId);
  const view = presentAiExamForLearner(snapshot, studentId, true, responses);

  const sectionStats = new Map<AiSectionKey, { correct: number; total: number }>([
    ['grammar_vocab', { correct: 0, total: 0 }],
    ['reading', { correct: 0, total: 0 }],
    ['pragmatics', { correct: 0, total: 0 }],
  ]);
  const cefrStats = new Map<
    AiEvaluationResult['cefr_breakdown'][number]['band'],
    { correct: number; total: number }
  >([
    ['A1_A2', { correct: 0, total: 0 }],
    ['B1', { correct: 0, total: 0 }],
    ['B2', { correct: 0, total: 0 }],
    ['C1', { correct: 0, total: 0 }],
  ]);

  let totalCorrect = 0;
  const itemResults: AiObjectiveScoringSummary['item_results'] = [];

  for (let i = 0; i < snapshot.questions.length; i += 1) {
    const q = snapshot.questions[i];
    if (!q) continue;
    const vq = view.questions[i];
    const userKey = responses[q.id];
    const expectedKey = expected[q.id] ?? 'a';
    const isCorrect = userKey !== undefined && userKey === expectedKey;
    if (isCorrect) totalCorrect += 1;

    const sStat = sectionStats.get(q.section);
    if (sStat) {
      sStat.total += 1;
      if (isCorrect) sStat.correct += 1;
    }

    const bandKey: AiEvaluationResult['cefr_breakdown'][number]['band'] =
      q.cefr === 'A1' || q.cefr === 'A2' ? 'A1_A2' : q.cefr;
    const cStat = cefrStats.get(bandKey);
    if (cStat) {
      cStat.total += 1;
      if (isCorrect) cStat.correct += 1;
    }

    const userText = userKey ? (vq?.options.find((o) => o.key === userKey)?.text ?? null) : null;
    const correctText =
      vq?.options.find((o) => o.key === expectedKey)?.text ?? q.options[q.correct_answer];

    itemResults.push({
      id: q.id,
      section: q.section,
      cefr: q.cefr,
      subskill: q.subskill,
      prompt: q.prompt,
      user_answer_text: userText,
      correct_answer_text: correctText,
      is_correct: isCorrect,
    });
  }

  const totalQuestions = snapshot.questions.length;
  const totalPercent = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

  const sectionBreakdown: AiEvaluationResult['section_breakdown'] = (
    ['grammar_vocab', 'reading', 'pragmatics'] as const
  ).map((section) => {
    const stat = sectionStats.get(section) ?? { correct: 0, total: 0 };
    return {
      section,
      label: SECTION_LABELS_VI[section],
      correct: stat.correct,
      total: stat.total,
      percent: stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0,
    };
  });

  const cefrBreakdown: AiEvaluationResult['cefr_breakdown'] = (
    ['A1_A2', 'B1', 'B2', 'C1'] as const
  ).map((band) => {
    const stat = cefrStats.get(band) ?? { correct: 0, total: 0 };
    return {
      band,
      correct: stat.correct,
      total: stat.total,
      percent: stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0,
    };
  });

  const grammarStat = sectionBreakdown.find((s) => s.section === 'grammar_vocab');
  const readingStat = sectionBreakdown.find((s) => s.section === 'reading');
  const pragmaticsStat = sectionBreakdown.find((s) => s.section === 'pragmatics');

  return {
    total_correct: totalCorrect,
    total_questions: totalQuestions,
    total_percent: totalPercent,
    section_breakdown: sectionBreakdown,
    cefr_breakdown: cefrBreakdown,
    skill_scores: {
      grammar_vocab: grammarStat?.percent ?? 0,
      reading: readingStat?.percent ?? 0,
      pragmatics: pragmaticsStat?.percent ?? 0,
    },
    objective_band: calibrateObjectiveCefr(totalPercent, cefrBreakdown),
    item_results: itemResults,
  };
}

export function countEnglishWords(text: string): number {
  const matches = text.match(/\b(?:[a-zA-Z]{2,}|[aAI])\b/g);
  return matches ? matches.length : 0;
}

export function calibrateAiPlacementCefr(
  objectiveBand: AiCefrLevel,
  writingScore: number | null,
  writingWordCount: number,
  rawAiCefr: AiCefrLevel,
): AiCefrLevel {
  const objIdx = CEFR_ORDER.indexOf(objectiveBand);
  if (writingScore === null || writingWordCount < 10) {
    return objectiveBand;
  }
  const aiIdx = CEFR_ORDER.indexOf(rawAiCefr);
  // Prevent prompt-injection inflation: never jump more than 1 band above or below verified MCQ band.
  const maxAllowed = Math.min(CEFR_ORDER.length - 1, objIdx + (writingScore >= 72 ? 1 : 0));
  const minAllowed = Math.max(0, objIdx - 1);
  const clamped = Math.max(minAllowed, Math.min(maxAllowed, aiIdx));
  return CEFR_ORDER[clamped] ?? objectiveBand;
}

export const rawAiGradingOutputSchema = z.object({
  writing_evaluation: z
    .object({
      score: z.number().min(0).max(100),
      cefr: aiCefrLevelSchema,
      criteria: z.object({
        task_achievement: aiWritingCriterionSchema,
        coherence: aiWritingCriterionSchema,
        lexical_resource: aiWritingCriterionSchema,
        grammar_accuracy: aiWritingCriterionSchema,
      }),
      corrections: z.array(aiWritingCorrectionSchema).max(5),
      feedback_vi: z.string().trim().min(8).max(600),
    })
    .nullable(),
  overall_cefr: aiCefrLevelSchema,
  strengths_vi: z.array(z.string().trim().min(3).max(200)).min(1).max(3),
  priority_gaps_vi: z.array(z.string().trim().min(3).max(200)).min(1).max(3),
  overall_feedback_vi: z.string().trim().min(12).max(850),
});

export type RawAiGradingOutput = z.infer<typeof rawAiGradingOutputSchema>;

function clampIntScore(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

export function buildAiEvaluationFromGrading(params: {
  snapshot: AiExamSnapshot;
  objective: AiObjectiveScoringSummary;
  writingDraft: string;
  elapsedSeconds: number;
  gradedAt: string;
  provider: string;
  model: string;
  provenance: 'ai_live' | 'fixture';
  rawGrading: RawAiGradingOutput;
}): AiEvaluationResult {
  const trimmedWriting = params.writingDraft.trim();
  const wordCount = countEnglishWords(trimmedWriting);

  let writing: AiWritingEvaluation;
  if (trimmedWriting.length === 0) {
    writing = {
      status: 'not_attempted',
      word_count: 0,
      score: null,
      cefr: null,
      criteria: null,
      corrections: [],
      feedback_vi:
        'Bạn chưa hoàn thành phần Viết nên kỹ năng Viết không bị tính 0 điểm và sẽ được giáo viên đánh giá thêm trong buổi 1-1.',
    };
  } else if (wordCount < 10) {
    writing = {
      status: 'insufficient',
      word_count: wordCount,
      score: null,
      cefr: null,
      criteria: null,
      corrections: [],
      feedback_vi: `Bài viết hiện có ${wordCount} từ tiếng Anh — chưa đủ dữ liệu (cần tối thiểu 10 từ) để AI chấm điểm theo 4 tiêu chí.`,
    };
  } else if (params.rawGrading.writing_evaluation) {
    const we = params.rawGrading.writing_evaluation;
    const taskScore = clampIntScore(we.criteria.task_achievement.score);
    const cohScore = clampIntScore(we.criteria.coherence.score);
    const lexScore = clampIntScore(we.criteria.lexical_resource.score);
    const graScore = clampIntScore(we.criteria.grammar_accuracy.score);
    const avgScore = Math.round((taskScore + cohScore + lexScore + graScore) / 4);
    const boundedWritingScore = wordCount < 25 ? Math.min(avgScore, 62) : avgScore;
    writing = {
      status: 'scored',
      word_count: wordCount,
      score: boundedWritingScore,
      cefr: we.cefr,
      criteria: {
        task_achievement: { score: taskScore, note_vi: we.criteria.task_achievement.note_vi },
        coherence: { score: cohScore, note_vi: we.criteria.coherence.note_vi },
        lexical_resource: { score: lexScore, note_vi: we.criteria.lexical_resource.note_vi },
        grammar_accuracy: { score: graScore, note_vi: we.criteria.grammar_accuracy.note_vi },
      },
      corrections: we.corrections.slice(0, 5),
      feedback_vi: we.feedback_vi,
    };
  } else {
    writing = {
      status: 'insufficient',
      word_count: wordCount,
      score: null,
      cefr: null,
      criteria: null,
      corrections: [],
      feedback_vi: 'Bài viết chưa đủ rõ nghĩa bằng tiếng Anh để AI chấm đủ 4 tiêu chí.',
    };
  }

  const indicativeBand = calibrateAiPlacementCefr(
    params.objective.objective_band,
    writing.score,
    wordCount,
    params.rawGrading.overall_cefr,
  );

  return {
    version: AI_PLACEMENT_BLUEPRINT_ID,
    provenance: params.provenance,
    provider: params.provider,
    model: params.model,
    graded_at: params.gradedAt,
    generation_id: params.snapshot.generation_id,
    theme_label: params.snapshot.theme_label,
    elapsed_seconds: Math.max(0, Math.min(7200, Math.round(params.elapsedSeconds))),
    total_correct: params.objective.total_correct,
    total_questions: params.objective.total_questions,
    total_percent: params.objective.total_percent,
    section_breakdown: params.objective.section_breakdown,
    cefr_breakdown: params.objective.cefr_breakdown,
    writing,
    indicative_band: indicativeBand,
    skill_scores: {
      grammar_vocab: params.objective.skill_scores.grammar_vocab,
      reading: params.objective.skill_scores.reading,
      pragmatics: params.objective.skill_scores.pragmatics,
      writing: writing.score,
    },
    strengths_vi: params.rawGrading.strengths_vi.slice(0, 3),
    priority_gaps_vi: params.rawGrading.priority_gaps_vi.slice(0, 3),
    overall_feedback_vi: params.rawGrading.overall_feedback_vi,
    evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
  };
}

export function buildObjectiveOnlyFallbackEvaluation(params: {
  snapshot: AiExamSnapshot;
  objective: AiObjectiveScoringSummary;
  writingDraft: string;
  elapsedSeconds: number;
  gradedAt: string;
}): AiEvaluationResult {
  const trimmedWriting = params.writingDraft.trim();
  const wordCount = countEnglishWords(trimmedWriting);

  const sortedSections = [...params.objective.section_breakdown].sort(
    (a, b) => a.percent - b.percent,
  );
  const weakest = sortedSections[0];
  const strongest = sortedSections[sortedSections.length - 1];

  const strengthsVi =
    strongest && strongest.percent >= 60
      ? [`${strongest.label} đạt ${strongest.correct}/${strongest.total} (${strongest.percent}%)`]
      : ['Hoàn thành đầy đủ bài đánh giá AI sinh riêng làm dữ liệu đầu vào'];

  const priorityGapsVi =
    weakest && weakest.percent < 80
      ? [`Cần củng cố ${weakest.label} (${weakest.correct}/${weakest.total}, ${weakest.percent}%)`]
      : ['Tiếp tục nâng độ chính xác ở các câu hỏi cấp độ B2–C1'];

  const writing: AiWritingEvaluation =
    trimmedWriting.length === 0
      ? {
          status: 'not_attempted',
          word_count: 0,
          score: null,
          cefr: null,
          criteria: null,
          corrections: [],
          feedback_vi:
            'Bạn chưa viết phản hồi nên kỹ năng Viết không bị tính 0 điểm và sẽ được xác nhận trong buổi 1-1.',
        }
      : wordCount < 10
        ? {
            status: 'insufficient',
            word_count: wordCount,
            score: null,
            cefr: null,
            criteria: null,
            corrections: [],
            feedback_vi: `Bài viết có ${wordCount} từ tiếng Anh — cần tối thiểu 10 từ để AI chấm điểm.`,
          }
        : {
            status: 'pending_ai_retry',
            word_count: wordCount,
            score: null,
            cefr: null,
            criteria: null,
            corrections: [],
            feedback_vi:
              'Bài viết của bạn đã được lưu an toàn. AI đang tạm bận — hãy bấm "Chấm lại bài viết bằng AI" để nhận điểm chi tiết 4 tiêu chí.',
          };

  return {
    version: AI_PLACEMENT_BLUEPRINT_ID,
    provenance: 'objective_only_fallback',
    provider: 'deterministic_objective',
    model: 'objective_scorer',
    graded_at: params.gradedAt,
    generation_id: params.snapshot.generation_id,
    theme_label: params.snapshot.theme_label,
    elapsed_seconds: Math.max(0, Math.min(7200, Math.round(params.elapsedSeconds))),
    total_correct: params.objective.total_correct,
    total_questions: params.objective.total_questions,
    total_percent: params.objective.total_percent,
    section_breakdown: params.objective.section_breakdown,
    cefr_breakdown: params.objective.cefr_breakdown,
    writing,
    indicative_band: params.objective.objective_band,
    skill_scores: {
      grammar_vocab: params.objective.skill_scores.grammar_vocab,
      reading: params.objective.skill_scores.reading,
      pragmatics: params.objective.skill_scores.pragmatics,
      writing: null,
    },
    strengths_vi: strengthsVi,
    priority_gaps_vi: priorityGapsVi,
    overall_feedback_vi: `Bạn đạt ${params.objective.total_correct}/${params.objective.total_questions} câu trắc nghiệm (${params.objective.total_percent}%), trình độ sơ bộ ${params.objective.objective_band}. ${priorityGapsVi[0] ?? ''}`,
    evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
  };
}

export function buildFixtureAiExam(params: {
  generationId: string;
  generatedAt: string;
  themeSeed: AiThemeSeed;
  answers?: ConversationAnswers | undefined;
}): AiExamSnapshot {
  const shortTag = params.generationId.slice(0, 6).toUpperCase();
  const domain = params.themeSeed.domain;
  const situation = params.themeSeed.situation;

  const raw: RawGeneratedAiExam = {
    theme_label: `${params.themeSeed.labelVi} (#${shortTag})`,
    reading_passage: {
      label: `Tài liệu tình huống · ${params.themeSeed.format}`,
      heading: `Operations Brief ${shortTag}: ${domain}`,
      body:
        `Team Update (${shortTag}): Our ${domain} unit is currently focused on ${situation}. ` +
        `Earlier this week, coordinators reviewed partner timelines and noticed that two regional checklists needed clearer handover notes before Thursday afternoon. ` +
        `Rather than postponing the entire rollout, the operations lead proposed splitting verification into two focused sprints so every specialist can confirm key figures without delaying downstream teams. ` +
        `Please send your short status note by 3:00 P.M. Wednesday and flag any dependency that could affect next week's milestone.`,
      translation_vi:
        `Cập nhật nhóm (${shortTag}): Bộ phận ${params.themeSeed.labelVi} đang tập trung xử lý nội dung liên quan đến ${params.themeSeed.situation}. ` +
        `Đầu tuần này, nhóm điều phối nhận thấy hai danh mục kiểm tra cần ghi chú bàn giao rõ hơn trước chiều thứ Năm nên đã chia thành hai chặng ngắn để đảm bảo đúng tiến độ.`,
    },
    questions: [
      {
        id: 'q1',
        section: 'grammar_vocab',
        cefr: 'A2',
        subskill: 'grammar',
        prompt: `During the ${domain} briefing (${shortTag}), the team ______ the updated checklist before lunch.`,
        options: {
          a: 'reviewed',
          b: 'reviewing',
          c: 'reviews to',
          d: 'was review',
        },
        correct_answer: 'a',
        explanation_vi:
          'Câu diễn tả hành động đã hoàn thành trong buổi họp nên dùng quá khứ đơn "reviewed".',
      },
      {
        id: 'q2',
        section: 'grammar_vocab',
        cefr: 'B1',
        subskill: 'vocabulary',
        prompt: `Because of ${situation} (${shortTag}), we need a ______ schedule that everyone across departments can follow.`,
        options: {
          a: 'reliable',
          b: 'reliably',
          c: 'reliance',
          d: 'rely',
        },
        correct_answer: 'a',
        explanation_vi:
          'Trước danh từ "schedule" cần một tính từ — "reliable" (đáng tin cậy) là lựa chọn đúng.',
      },
      {
        id: 'q3',
        section: 'grammar_vocab',
        cefr: 'B2',
        subskill: 'grammar',
        prompt: `Had the ${domain} coordinator received the revised scope earlier (${shortTag}), the team ______ the final review on Tuesday.`,
        options: {
          a: 'would have completed',
          b: 'will complete',
          c: 'has completed',
          d: 'would completing',
        },
        correct_answer: 'a',
        explanation_vi:
          'Đảo ngữ điều kiện loại 3 ("Had + S + V3") đi với mệnh đề chính "would have + V3".',
      },
      {
        id: 'q4',
        section: 'grammar_vocab',
        cefr: 'C1',
        subskill: 'vocabulary',
        prompt: `To ______ any risk of miscommunication while ${situation} (${shortTag}), the lead circulated a single decision log.`,
        options: {
          a: 'mitigate',
          b: 'provoke',
          c: 'postpone',
          d: 'accumulate',
        },
        correct_answer: 'a',
        explanation_vi:
          '"Mitigate risk" là collocation chuẩn học thuật/công sở mang nghĩa giảm thiểu rủi ro.',
      },
      {
        id: 'q5',
        section: 'reading',
        cefr: 'A2',
        subskill: 'reading_detail',
        prompt: `According to Operations Brief ${shortTag}, when should team members submit their short status note?`,
        options: {
          a: 'By 3:00 P.M. on Wednesday',
          b: 'On Monday morning',
          c: 'After Thursday evening',
          d: 'At the end of the month',
        },
        correct_answer: 'a',
        explanation_vi: 'Đoạn văn nêu rõ hạn gửi ghi chú tiến độ là "by 3:00 P.M. Wednesday".',
      },
      {
        id: 'q6',
        section: 'reading',
        cefr: 'B1',
        subskill: 'reading_inference',
        prompt: `Why did the operations lead split verification into two focused sprints in brief ${shortTag}?`,
        options: {
          a: 'To confirm key figures without postponing the entire rollout',
          b: 'To cancel the project permanently',
          c: 'To replace all external vendors immediately',
          d: 'To reduce the number of team specialists',
        },
        correct_answer: 'a',
        explanation_vi:
          'Đoạn văn giải thích chia 2 chặng ngắn để kiểm tra số liệu mà không phải hoãn toàn bộ kế hoạch.',
      },
      {
        id: 'q7',
        section: 'reading',
        cefr: 'B2',
        subskill: 'reading_inference',
        prompt: `What is implied about the two regional checklists mentioned in brief ${shortTag}?`,
        options: {
          a: 'They lacked enough handover clarity for smooth coordination',
          b: 'They had already been approved by external auditors',
          c: 'They were no longer needed after Wednesday',
          d: 'They only covered budget travel expenses',
        },
        correct_answer: 'a',
        explanation_vi:
          'Tác giả nêu hai danh mục cần "clearer handover notes", hàm ý ghi chú bàn giao ban đầu chưa đủ rõ.',
      },
      {
        id: 'q8',
        section: 'pragmatics',
        cefr: 'A2',
        subskill: 'pragmatics',
        context_line: `Colleague (${shortTag}): "Could you walk me through the updated plan for ${domain}?"`,
        prompt: 'Which reply is the most natural and helpful?',
        options: {
          a: 'Sure, let me share the three main milestones first and then answer your questions.',
          b: 'Yes, I walked outside the building five minutes ago.',
          c: 'No, the calendar has twelve months this year.',
          d: 'Thank you for buying coffee yesterday.',
        },
        correct_answer: 'a',
        explanation_vi:
          '"Walk someone through" nghĩa là giải thích từng bước; phương án A phản hồi trực tiếp và tự nhiên nhất.',
      },
      {
        id: 'q9',
        section: 'pragmatics',
        cefr: 'B1',
        subskill: 'pragmatics',
        context_line: `Partner (${shortTag}): "We are concerned that ${situation} might push back Friday's sign-off."`,
        prompt: 'How should you respond professionally to keep collaboration constructive?',
        options: {
          a: 'I understand the concern—let us prioritize the critical checks today so Friday stays on track.',
          b: 'You should never send us questions before the weekend.',
          c: 'That is completely your problem, not our department.',
          d: 'Let us ignore the checklist until next quarter.',
        },
        correct_answer: 'a',
        explanation_vi:
          'Phản hồi ghi nhận lo ngại và đề xuất phương án ưu tiên cụ thể giúp giữ tiến độ hợp tác tích cực.',
      },
      {
        id: 'q10',
        section: 'pragmatics',
        cefr: 'B2',
        subskill: 'pragmatics',
        context_line: `Director (${shortTag}): "Before we finalize ${domain} priorities, what trade-off should we watch closely?"`,
        prompt: 'Which response communicates an executive-level nuance clearly?',
        options: {
          a: 'Accelerating delivery saves a week, though we should reserve buffer time for quality checks.',
          b: 'Everything is always perfect so there are never any trade-offs.',
          c: 'I forgot to open the file you sent last month.',
          d: 'Maybe someone else knows whether it will rain tomorrow.',
        },
        correct_answer: 'a',
        explanation_vi:
          'Câu trả lời cân bằng giữa lợi ích rút ngắn tiến độ và rủi ro cần dự phòng kiểm định chất lượng.',
      },
    ],
    writing_task: {
      title_vi: `Viết phản hồi ngắn · ${params.themeSeed.labelVi} (#${shortTag})`,
      scenario_context_vi: `Bạn đang phối hợp trong tình huống ${params.themeSeed.labelVi} và cần gửi cập nhật rõ ràng cho đồng nghiệp/đối tác bằng tiếng Anh.`,
      prompt_en: `Write a concise 40–100 word English message (scenario ${shortTag}) about ${domain} regarding ${situation}. State the current status, explain one key priority, and propose a clear next step.`,
      instruction_vi:
        'Viết 3–6 câu tiếng Anh tự nhiên (40–100 từ). AI sẽ chấm trực tiếp theo 4 tiêu chí và chỉ ra gợi ý sửa cụ thể trên câu bạn viết.',
      min_words: 30,
      max_words: 150,
      rubric_focus: [
        'Nêu rõ trạng thái hiện tại và mục tiêu hành động',
        'Liên kết mạch lạc giữa bối cảnh và bước tiếp theo',
        'Dùng từ vựng và ngữ pháp tự nhiên, chính xác',
      ],
    },
    speaking_prompt: `Explain to a colleague in 45–60 seconds how you would handle ${situation} in a ${domain} project (${shortTag}). Mention one priority and your immediate next step.`,
  };

  const validated = validateGeneratedAiExam(raw, {
    generationId: params.generationId,
    generatedAt: params.generatedAt,
    provenance: 'fixture',
    provider: 'deterministic_fixture',
    model: 'fixture-ai-placement-v1',
    themeKey: params.themeSeed.key,
    targetGoal: params.answers?.goal ?? 'explore',
  });
  if (!validated.ok) {
    throw new Error(`Invalid fixture AI exam: ${validated.reason}`);
  }
  return validated.data;
}

export function buildFixtureAiGrading(
  objective: AiObjectiveScoringSummary,
  writingDraft: string,
): RawAiGradingOutput {
  const words = countEnglishWords(writingDraft);
  const writingEval =
    words >= 10
      ? {
          score: Math.min(85, Math.max(48, 52 + Math.min(30, Math.floor(words / 2)))),
          cefr: objective.objective_band,
          criteria: {
            task_achievement: {
              score: 74,
              note_vi: 'Đã bám sát bối cảnh yêu cầu và nêu được hướng xử lý chính.',
            },
            coherence: {
              score: 70,
              note_vi:
                'Các câu có liên kết ý cơ bản; có thể thêm từ nối chỉ nguyên nhân – kết quả.',
            },
            lexical_resource: {
              score: 68,
              note_vi: 'Từ vựng diễn đạt rõ ý; nên mở rộng thêm cụm động từ chuyên ngành.',
            },
            grammar_accuracy: {
              score: 72,
              note_vi: 'Cấu trúc câu tương đối ổn định, cần chú ý thì động từ và mạo từ.',
            },
          },
          corrections: [],
          feedback_vi:
            'Bài viết truyền đạt được thông điệp chính. Luyện thêm liên kết ý và cụm từ tự nhiên sẽ giúp câu văn thuyết phục hơn.',
        }
      : null;

  return {
    writing_evaluation: writingEval,
    overall_cefr: objective.objective_band,
    strengths_vi: [
      `Đạt ${objective.total_correct}/${objective.total_questions} câu hỏi AI sinh riêng (${objective.total_percent}%)`,
    ],
    priority_gaps_vi: [
      'Củng cố độ chính xác ngữ pháp nâng cao và phản xạ diễn đạt trong ngữ cảnh thực tế',
    ],
    overall_feedback_vi: `Kết quả bài đánh giá AI độc nhất cho thấy trình độ sơ bộ của bạn là ${objective.objective_band} (${objective.total_correct}/${objective.total_questions} câu trắc nghiệm).`,
  };
}

export function applyAiPlacementEvidence(
  proposal: ConversationProposal,
  contextVersion: number,
  evaluation: AiEvaluationResult,
  revision: number,
  speakingCriteria?: {
    task: 'observed' | 'needs_practice' | 'insufficient';
    organization: 'observed' | 'needs_practice' | 'insufficient';
    intelligibility: 'observed' | 'needs_practice' | 'insufficient';
  } | null,
): ConversationProposal {
  const mode = speakingCriteria ? ('ai_placement_speaking' as const) : ('ai_placement' as const);
  const leadGap = evaluation.priority_gaps_vi[0] ?? '';
  const writingPart =
    evaluation.writing.status === 'scored' && evaluation.writing.score !== null
      ? `, bài Viết AI chấm ${evaluation.writing.score}/100`
      : '';
  const summaryNote = `Đánh giá AI độc nhất ước lượng sơ bộ ${evaluation.indicative_band} (${evaluation.total_correct}/${evaluation.total_questions} câu${writingPart}).`;
  const lead = leadGap ? `${summaryNote} ${leadGap}.` : summaryNote;
  const first = proposal.activities[0];

  return {
    ...proposal,
    reason: `${lead} ${proposal.reason}`,
    ...(first && {
      activities: [
        { ...first, instruction: `${leadGap || summaryNote} ${first.instruction}` },
        ...proposal.activities.slice(1),
      ],
    }),
    basis: { mode, context_version: contextVersion, assessment_revision: revision },
  };
}
