import { createHash, randomInt } from 'node:crypto';
import { z } from 'zod';
import {
  AI_PLACEMENT_V1_BLUEPRINT_ID,
  AI_PLACEMENT_V1_RECOMMENDED_MINUTES,
  AI_PLACEMENT_V2_BLUEPRINT_ID,
  AI_PLACEMENT_RECOMMENDED_MINUTES,
  aiCefrLevelSchema,
  aiExamQuestionSnapshotSchema,
  aiExamSnapshotV1Schema,
  aiExamSnapshotV2Schema,
  aiPassageSnapshotSchema,
  aiReadingPassageSnapshotSchema,
  aiWritingCorrectionSchema,
  aiWritingCriteriaSetSchema,
  aiWritingCriterionSchema,
  aiWritingTaskItemSchema,
  aiWritingTaskSnapshotSchema,
  type AiCefrLevel,
  type AiEvaluationResult,
  type AiExamSnapshot,
  type AiExamSnapshotV1,
  type AiExamSnapshotV2,
  type AiExamView,
  type AiOptionKey,
  type AiPassageSnapshot,
  type AiSectionKey,
  type AiWritingCriteriaSet,
  type AiWritingDrafts,
  type AiWritingEvaluation,
  type AiWritingTaskEvaluation,
  type AiWritingTaskId,
  type AiWritingTaskItem,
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
    labelVi: 'Chuyển tuyến hàng không & xử lý lịch trình',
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
  'select',
  'option',
  'blank',
  'word',
  'phrase',
]);

export const SECTION_LABELS_VI: Readonly<Record<AiSectionKey, string>> = {
  grammar_vocab: 'Ngữ pháp & Từ vựng',
  cloze: 'Điền đoạn văn',
  reading_single: 'Đọc hiểu văn bản đơn',
  reading_double: 'Đọc hiểu văn bản kép',
  pragmatics: 'Giao tiếp tình huống',
  reading: 'Đọc hiểu văn bản',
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

const BOILERPLATE_EXAM_TOKENS = new Set([
  'primary',
  'main',
  'function',
  'purpose',
  'notice',
  'email',
  'memo',
  'article',
  'document',
  'documents',
  'paragraph',
  'author',
  'writer',
  'speaker',
  'reader',
  'audience',
  'intended',
  'closest',
  'meaning',
  'implies',
  'implied',
  'infer',
  'inferred',
  'inference',
  'suggests',
  'suggested',
  'mentioned',
  'stated',
  'true',
  'false',
  'natural',
  'appropriate',
  'reply',
  'polite',
  'tone',
  'attitude',
  'refer',
  'refers',
  'referred',
  'pronoun',
  'context',
  'likely',
  'probably',
  'statement',
  'detail',
  'details',
  'information',
  'correctly',
  'accurately',
  'describes',
  'indicates',
]);

const EXAM_DUPLICATION_RATIO_THRESHOLD = 0.25;
const CROSS_QUESTION_CONTEXT_SIM_THRESHOLD = 0.5;
const CROSS_QUESTION_SUBSTANTIVE_STEM_SIM_THRESHOLD = 0.65;
const INTERNAL_QUESTION_CONTEXT_SIM_THRESHOLD = 0.8;
const PASSAGE_SIM_THRESHOLD = 0.45;
const PASSAGE_VERBATIM_SIM_THRESHOLD = 0.75;
const WRITING_SIM_THRESHOLD = 0.58;
const WRITING_VERBATIM_SIM_THRESHOLD = 0.78;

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

function normalizeSubstantiveTokensForUniqueness(text: string): Set<string> {
  const base = normalizeTokensForUniqueness(text);
  const substantive = new Set<string>();
  for (const token of base) {
    if (!BOILERPLATE_EXAM_TOKENS.has(token) && !/^\d+$/.test(token)) {
      substantive.add(token);
    }
  }
  return substantive;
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

function stemTextForQuestion(q: AiExamSnapshot['questions'][number]): string {
  return q.context_line ? `${q.context_line} ${q.prompt}` : q.prompt;
}

function buildPassageHeadingMap(snapshot: AiExamSnapshot): Map<string, string> {
  const map = new Map<string, string>();
  if (snapshot.version === AI_PLACEMENT_V2_BLUEPRINT_ID) {
    for (const p of snapshot.passages) {
      map.set(p.id, p.heading);
    }
  } else {
    map.set('reading', snapshot.reading_passage.heading);
  }
  return map;
}

function isGenericBoilerplateQuestion(q: AiExamSnapshot['questions'][number]): boolean {
  return normalizeSubstantiveTokensForUniqueness(stemTextForQuestion(q)).size < 4;
}

function internalSignatureForQuestion(q: AiExamSnapshot['questions'][number]): string {
  if (isGenericBoilerplateQuestion(q)) {
    const parts: string[] = [];
    if (q.passage_id) parts.push(q.passage_id);
    if (q.context_line) parts.push(q.context_line);
    parts.push(q.prompt);
    parts.push(...Object.values(q.options));
    return parts.join(' ');
  }
  return q.passage_id ? `${q.passage_id} ${stemTextForQuestion(q)}` : stemTextForQuestion(q);
}

function contextualTextForQuestion(
  q: AiExamSnapshot['questions'][number],
  passageHeadings: ReadonlyMap<string, string>,
): string {
  const parts: string[] = [];
  if (q.passage_id) {
    const passageContext = passageHeadings.get(q.passage_id);
    if (passageContext) parts.push(passageContext);
  } else if (q.section === 'reading') {
    const readingContext = passageHeadings.get('reading');
    if (readingContext) parts.push(readingContext);
  }
  if (q.context_line) parts.push(q.context_line);
  parts.push(q.prompt);
  if (isGenericBoilerplateQuestion(q)) {
    parts.push(...Object.values(q.options));
  }
  return parts.join(' ');
}

function clozeSignatureTokens(q: AiExamSnapshot['questions'][number]): Set<string> {
  const raw = `${q.passage_id ?? ''} ${q.prompt} ${Object.values(q.options).join(' ')}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ');
  return new Set(
    raw
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2),
  );
}

export function extractSnapshotStems(snapshot: AiExamSnapshot): string[] {
  const passageHeadings = buildPassageHeadingMap(snapshot);
  const questionStems = snapshot.questions
    .filter((q) => q.section !== 'cloze')
    .map((q) => contextualTextForQuestion(q, passageHeadings));
  if (snapshot.version === AI_PLACEMENT_V2_BLUEPRINT_ID) {
    return [
      ...snapshot.passages.map((p) => `${p.heading} ${p.body.slice(0, 260)}`),
      ...snapshot.writing_tasks.map((wt) => wt.prompt_en),
      ...questionStems,
    ];
  }
  return [
    `${snapshot.reading_passage.heading} ${snapshot.reading_passage.body.slice(0, 260)}`,
    snapshot.writing_task.prompt_en,
    ...questionStems,
  ];
}

export function checkAiExamUniqueness(
  candidate: AiExamSnapshot,
  recentStems: readonly string[],
): UniquenessCheckResult {
  const overlappingStems: string[] = [];
  let maxSimilarity = 0;
  const passageHeadings = buildPassageHeadingMap(candidate);

  // 1. Check internal uniqueness across generated MCQ items using full contextual substance
  //    (passage context + dialogue context + prompt + options) so standard English question
  //    templates on distinct passages do not false-positive against each other.
  const nonClozeQuestions = candidate.questions.filter((q) => q.section !== 'cloze');
  const nonClozeInternalTokenSets = nonClozeQuestions.map((q) =>
    normalizeTokensForUniqueness(internalSignatureForQuestion(q)),
  );
  const nonClozeContextTokenSets = nonClozeQuestions.map((q) =>
    normalizeTokensForUniqueness(contextualTextForQuestion(q, passageHeadings)),
  );
  const nonClozeSubstantiveStemSets = nonClozeQuestions.map((q) =>
    normalizeSubstantiveTokensForUniqueness(stemTextForQuestion(q)),
  );

  let internalDuplicateCount = 0;
  for (let i = 0; i < nonClozeInternalTokenSets.length; i += 1) {
    const tokensI = nonClozeInternalTokenSets[i];
    if (!tokensI || tokensI.size < 4) continue;
    for (let j = i + 1; j < nonClozeInternalTokenSets.length; j += 1) {
      const tokensJ = nonClozeInternalTokenSets[j];
      const questionJ = nonClozeQuestions[j];
      if (!tokensJ || !questionJ || tokensJ.size < 4) continue;
      const sim = jaccardSimilarity(tokensI, tokensJ);
      if (sim > maxSimilarity) maxSimilarity = sim;
      if (sim >= INTERNAL_QUESTION_CONTEXT_SIM_THRESHOLD) {
        internalDuplicateCount += 1;
        overlappingStems.push(questionJ.prompt);
      }
    }
  }

  // Cloze items legitimately share short blank-selection templates while testing function words;
  // check internal cloze uniqueness using raw prompt + options (preserving function words).
  const clozeQuestions = candidate.questions.filter((q) => q.section === 'cloze');
  const clozeOptionSignatures = clozeQuestions.map((q) =>
    Object.values(q.options)
      .map((opt) => opt.trim().toLowerCase())
      .sort()
      .join('|'),
  );
  let clozeDuplicateCount = 0;
  for (let i = 0; i < clozeQuestions.length; i += 1) {
    for (let j = i + 1; j < clozeQuestions.length; j += 1) {
      const qJ = clozeQuestions[j];
      if (!qJ) continue;
      if (clozeOptionSignatures[i] === clozeOptionSignatures[j]) {
        maxSimilarity = Math.max(maxSimilarity, 1);
        clozeDuplicateCount += 1;
        overlappingStems.push(qJ.prompt);
      } else {
        const qI = clozeQuestions[i];
        if (qI && qI.passage_id === qJ.passage_id) {
          const sim = jaccardSimilarity(clozeSignatureTokens(qI), clozeSignatureTokens(qJ));
          if (sim >= 0.85) {
            maxSimilarity = Math.max(maxSimilarity, sim);
            clozeDuplicateCount += 1;
            overlappingStems.push(qJ.prompt);
          }
        }
      }
    }
  }

  // 2. Check cross-learner uniqueness against recent DB exam stems.
  //    Filter out short generic exam boilerplate templates (e.g. "What is the primary function
  //    of this notice?", "Choose the most natural and appropriate reply.") and reject only on
  //    meaningful exam-level duplication (>= 25% genuinely duplicate items), never 1/30.
  const recentEntries = recentStems
    .map((s) => ({
      raw: s,
      tokens: normalizeTokensForUniqueness(s),
      substantive: normalizeSubstantiveTokensForUniqueness(s),
    }))
    .filter((entry) => entry.substantive.size >= 4);

  let crossDuplicateQuestions = 0;
  for (let i = 0; i < nonClozeQuestions.length; i += 1) {
    const qContextTokens = nonClozeContextTokenSets[i];
    const qSubstantiveStem = nonClozeSubstantiveStemSets[i];
    const questionI = nonClozeQuestions[i];
    if (!qContextTokens || !qSubstantiveStem || !questionI || qContextTokens.size < 4) continue;
    for (const prev of recentEntries) {
      const ctxSim = jaccardSimilarity(qContextTokens, prev.tokens);
      const stemSim =
        qSubstantiveStem.size >= 6 && prev.substantive.size >= 6
          ? jaccardSimilarity(qSubstantiveStem, prev.substantive)
          : 0;
      const sim = Math.max(ctxSim, stemSim);
      if (sim > maxSimilarity) maxSimilarity = sim;
      if (
        ctxSim >= CROSS_QUESTION_CONTEXT_SIM_THRESHOLD ||
        stemSim >= CROSS_QUESTION_SUBSTANTIVE_STEM_SIM_THRESHOLD
      ) {
        crossDuplicateQuestions += 1;
        overlappingStems.push(questionI.prompt);
        break;
      }
    }
  }

  const passageEntries: Array<{ heading: string; body: string }> =
    candidate.version === AI_PLACEMENT_V2_BLUEPRINT_ID
      ? candidate.passages
      : [candidate.reading_passage];

  let duplicatePassages = 0;
  let hasVerbatimPassage = false;
  for (const passage of passageEntries) {
    const passageTokens = normalizeTokensForUniqueness(
      `${passage.heading} ${passage.body.slice(0, 260)}`,
    );
    if (passageTokens.size < 6) continue;
    for (const prev of recentEntries) {
      if (prev.tokens.size < 8) continue;
      const sim = jaccardSimilarity(passageTokens, prev.tokens);
      if (sim > maxSimilarity) maxSimilarity = sim;
      if (sim >= PASSAGE_SIM_THRESHOLD) {
        duplicatePassages += 1;
        if (sim >= PASSAGE_VERBATIM_SIM_THRESHOLD) hasVerbatimPassage = true;
        overlappingStems.push(passage.heading);
        break;
      }
    }
  }

  const writingPrompts =
    candidate.version === AI_PLACEMENT_V2_BLUEPRINT_ID
      ? candidate.writing_tasks.map((wt) => wt.prompt_en)
      : [candidate.writing_task.prompt_en];

  let duplicateWritings = 0;
  let hasVerbatimWriting = false;
  for (const promptEn of writingPrompts) {
    const writingTokens = normalizeTokensForUniqueness(promptEn);
    const writingSubstantive = normalizeSubstantiveTokensForUniqueness(promptEn);
    if (writingTokens.size < 5 || writingSubstantive.size < 4) continue;
    for (const prev of recentEntries) {
      const sim = jaccardSimilarity(writingTokens, prev.tokens);
      if (sim > maxSimilarity) maxSimilarity = sim;
      if (sim >= WRITING_SIM_THRESHOLD) {
        duplicateWritings += 1;
        if (sim >= WRITING_VERBATIM_SIM_THRESHOLD) hasVerbatimWriting = true;
        overlappingStems.push(promptEn);
        break;
      }
    }
  }

  const questionDuplicateRatio =
    nonClozeQuestions.length > 0 ? crossDuplicateQuestions / nonClozeQuestions.length : 0;
  const minPassageDuplicatesToReject = Math.max(
    1,
    Math.ceil(passageEntries.length * EXAM_DUPLICATION_RATIO_THRESHOLD),
  );
  const minWritingDuplicatesToReject = Math.max(1, Math.ceil(writingPrompts.length * 0.5));
  const internalExceeded =
    clozeDuplicateCount > 0 ||
    internalDuplicateCount >=
      Math.max(2, Math.ceil(nonClozeQuestions.length * EXAM_DUPLICATION_RATIO_THRESHOLD));
  const questionsExceeded = questionDuplicateRatio >= EXAM_DUPLICATION_RATIO_THRESHOLD;
  const passagesExceeded = hasVerbatimPassage || duplicatePassages >= minPassageDuplicatesToReject;
  const writingExceeded = hasVerbatimWriting || duplicateWritings >= minWritingDuplicatesToReject;
  const unique = !internalExceeded && !questionsExceeded && !passagesExceeded && !writingExceeded;

  const dedupedOverlaps = unique ? [] : Array.from(new Set(overlappingStems)).slice(0, 6);
  return {
    unique,
    maxSimilarity: Number(maxSimilarity.toFixed(3)),
    overlappingStems: dedupedOverlaps,
  };
}

export function computeAiExamFingerprint(
  snapshot:
    | Pick<AiExamSnapshotV1, 'reading_passage' | 'questions' | 'writing_task'>
    | Pick<AiExamSnapshotV2, 'passages' | 'questions' | 'writing_tasks'>,
): string {
  const canonical: string[] = [];
  if ('passages' in snapshot && Array.isArray(snapshot.passages)) {
    canonical.push(...snapshot.passages.map((p) => p.heading.trim().toLowerCase()));
  } else if ('reading_passage' in snapshot) {
    canonical.push(snapshot.reading_passage.heading.trim().toLowerCase());
  }
  canonical.push(...snapshot.questions.map((q) => q.prompt.trim().toLowerCase()));
  if ('writing_tasks' in snapshot && Array.isArray(snapshot.writing_tasks)) {
    canonical.push(...snapshot.writing_tasks.map((wt) => wt.prompt_en.trim().toLowerCase()));
  } else if ('writing_task' in snapshot) {
    canonical.push(snapshot.writing_task.prompt_en.trim().toLowerCase());
  }
  return createHash('sha256').update(canonical.join('\n')).digest('hex');
}

export const rawGeneratedAiExamSchema = z.object({
  theme_label: z.string().trim().min(4).max(180),
  reading_passage: aiReadingPassageSnapshotSchema,
  questions: z.array(aiExamQuestionSnapshotSchema).length(10),
  writing_task: aiWritingTaskSnapshotSchema,
  speaking_prompt: z.string().trim().min(15).max(450),
});
export type RawGeneratedAiExam = z.infer<typeof rawGeneratedAiExamSchema>;

export const rawGeneratedAiExamV2Schema = z.object({
  theme_label: z.string().trim().min(4).max(180),
  passages: z.array(aiPassageSnapshotSchema).length(6),
  questions: z.array(aiExamQuestionSnapshotSchema).length(30),
  writing_tasks: z.array(aiWritingTaskItemSchema).length(2),
  speaking_prompt: z.string().trim().min(15).max(450),
});
export type RawGeneratedAiExamV2 = z.infer<typeof rawGeneratedAiExamV2Schema>;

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
): { ok: true; data: AiExamSnapshotV1 } | { ok: false; reason: string } {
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

  const snapshot: AiExamSnapshotV1 = {
    version: AI_PLACEMENT_V1_BLUEPRINT_ID,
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

  const strictCheck = aiExamSnapshotV1Schema.safeParse(snapshot);
  if (!strictCheck.success) {
    return {
      ok: false,
      reason: strictCheck.error.issues[0]?.message ?? 'Snapshot failed strict validation',
    };
  }
  return { ok: true, data: strictCheck.data };
}

export function validateGeneratedAiExamV2(
  raw: unknown,
  meta: {
    generationId: string;
    generatedAt: string;
    provenance: AiExamSnapshotV2['provenance'];
    provider: string;
    model: string;
    themeKey: string;
    targetGoal: string;
  },
): { ok: true; data: AiExamSnapshotV2 } | { ok: false; reason: string } {
  const parsed = rawGeneratedAiExamV2Schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      reason: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid AI v2 exam payload',
    };
  }

  const data = parsed.data;
  const clozePassages = data.passages.filter((p) => p.kind === 'cloze');
  const singlePassages = data.passages.filter((p) => p.kind === 'single');
  const doubleA = data.passages.filter((p) => p.kind === 'double_a');
  const doubleB = data.passages.filter((p) => p.kind === 'double_b');

  if (
    clozePassages.length !== 2 ||
    singlePassages.length !== 2 ||
    doubleA.length !== 1 ||
    doubleB.length !== 1
  ) {
    return {
      ok: false,
      reason: `Expected 2 cloze, 2 single, 1 double_a, 1 double_b passages (got ${clozePassages.length}/${singlePassages.length}/${doubleA.length}/${doubleB.length})`,
    };
  }

  const passageIds = new Set(data.passages.map((p) => p.id));
  if (passageIds.size !== 6) {
    return { ok: false, reason: 'All 6 passages must have distinct IDs' };
  }

  const cloze1 = clozePassages[0];
  const cloze2 = clozePassages[1];
  const single1 = singlePassages[0];
  const single2 = singlePassages[1];
  const docA = doubleA[0];
  const docB = doubleB[0];
  if (!cloze1 || !cloze2 || !single1 || !single2 || !docA || !docB) {
    return { ok: false, reason: 'Missing required passage slots' };
  }

  for (const cp of [cloze1, cloze2]) {
    if (!cp.body.includes('[1]') || !cp.body.includes('[2]') || !cp.body.includes('[3]')) {
      return {
        ok: false,
        reason: `Cloze passage ${cp.id} must contain [1], [2], and [3] blank markers`,
      };
    }
  }

  if (!docA.group_key || !docB.group_key || docA.group_key !== docB.group_key) {
    return { ok: false, reason: 'Double passages double_a and double_b must share group_key' };
  }

  const orderedPassages: AiPassageSnapshot[] = [cloze1, cloze2, single1, single2, docA, docB];

  const grammar = data.questions.filter((q) => q.section === 'grammar_vocab');
  const cloze = data.questions.filter((q) => q.section === 'cloze');
  const readingSingle = data.questions.filter((q) => q.section === 'reading_single');
  const readingDouble = data.questions.filter((q) => q.section === 'reading_double');
  const pragmatics = data.questions.filter((q) => q.section === 'pragmatics');

  if (
    grammar.length !== 8 ||
    cloze.length !== 6 ||
    readingSingle.length !== 8 ||
    readingDouble.length !== 4 ||
    pragmatics.length !== 4
  ) {
    return {
      ok: false,
      reason: `Expected 8 grammar_vocab, 6 cloze, 8 reading_single, 4 reading_double, 4 pragmatics (got ${grammar.length}/${cloze.length}/${readingSingle.length}/${readingDouble.length}/${pragmatics.length})`,
    };
  }

  // Validate passage references
  const cloze1Qs = cloze.filter((q) => q.passage_id === cloze1.id);
  const cloze2Qs = cloze.filter((q) => q.passage_id === cloze2.id);
  if (cloze1Qs.length !== 3 || cloze2Qs.length !== 3) {
    return {
      ok: false,
      reason: `Cloze questions must split 3/3 across ${cloze1.id} and ${cloze2.id}`,
    };
  }

  const single1Qs = readingSingle.filter((q) => q.passage_id === single1.id);
  const single2Qs = readingSingle.filter((q) => q.passage_id === single2.id);
  if (single1Qs.length !== 4 || single2Qs.length !== 4) {
    return {
      ok: false,
      reason: `Reading single questions must split 4/4 across ${single1.id} and ${single2.id}`,
    };
  }

  if (!readingDouble.every((q) => q.passage_id === docA.id)) {
    return {
      ok: false,
      reason: `All 4 reading_double questions must reference passage_id="${docA.id}"`,
    };
  }

  if (
    !pragmatics.every((q) => typeof q.context_line === 'string' && q.context_line.trim().length > 0)
  ) {
    return { ok: false, reason: 'All 4 pragmatics questions must include a dialogue context_line' };
  }

  const stripOptionalFields = (
    q: AiExamSnapshot['questions'][number],
    opts: { keepContext?: boolean; passageId?: string },
  ): AiExamSnapshot['questions'][number] => ({
    id: q.id,
    section: q.section,
    cefr: q.cefr,
    subskill: q.subskill,
    ...(opts.passageId !== undefined ? { passage_id: opts.passageId } : {}),
    ...(opts.keepContext && q.context_line !== undefined ? { context_line: q.context_line } : {}),
    prompt: q.prompt,
    options: q.options,
    correct_answer: q.correct_answer,
    explanation_vi: q.explanation_vi,
  });

  const orderedQuestions = [
    ...grammar.map((q) => stripOptionalFields(q, {})),
    ...cloze1Qs.map((q) => stripOptionalFields(q, { passageId: cloze1.id })),
    ...cloze2Qs.map((q) => stripOptionalFields(q, { passageId: cloze2.id })),
    ...single1Qs.map((q) => stripOptionalFields(q, { passageId: single1.id })),
    ...single2Qs.map((q) => stripOptionalFields(q, { passageId: single2.id })),
    ...readingDouble.map((q) => stripOptionalFields(q, { passageId: docA.id })),
    ...pragmatics.map((q) => stripOptionalFields(q, { keepContext: true })),
  ].map((q, idx) => ({
    ...q,
    id: `q${idx + 1}`,
  }));

  for (const q of orderedQuestions) {
    const uniqueOpts = new Set(Object.values(q.options).map((opt) => opt.trim().toLowerCase()));
    if (uniqueOpts.size !== 4) {
      return { ok: false, reason: `Question ${q.id} must have 4 distinct options` };
    }
  }

  const cefrBuckets = new Set(
    orderedQuestions.map((q) => (q.cefr === 'A1' || q.cefr === 'A2' ? 'A1_A2' : q.cefr)),
  );
  if (cefrBuckets.size < 4) {
    return {
      ok: false,
      reason: 'Questions must span all 4 CEFR diagnostic bands (A1_A2, B1, B2, C1)',
    };
  }

  const task1 = data.writing_tasks.find((wt) => wt.id === 'task1');
  const task2 = data.writing_tasks.find((wt) => wt.id === 'task2');
  if (!task1 || !task2) {
    return { ok: false, reason: 'writing_tasks must include both task1 and task2' };
  }
  if (task1.max_words < task1.min_words + 20 || task2.max_words < task2.min_words + 20) {
    return { ok: false, reason: 'Writing task max_words must exceed min_words by at least 20' };
  }
  if (task1.prompt_en.trim().toLowerCase() === task2.prompt_en.trim().toLowerCase()) {
    return { ok: false, reason: 'Task 1 and Task 2 prompts must be distinct' };
  }

  const primaryTask: AiWritingTaskItem = { ...task1, id: 'task1', weight: 0.4 };
  const secondaryTask: AiWritingTaskItem = { ...task2, id: 'task2', weight: 0.6 };
  const orderedWritingTasks: AiWritingTaskItem[] = [primaryTask, secondaryTask];

  const snapshot: AiExamSnapshotV2 = {
    version: AI_PLACEMENT_V2_BLUEPRINT_ID,
    generation_id: meta.generationId,
    generated_at: meta.generatedAt,
    provenance: meta.provenance,
    provider: meta.provider,
    model: meta.model,
    theme_key: meta.themeKey,
    theme_label: data.theme_label,
    target_goal: meta.targetGoal,
    prompt_fingerprint: computeAiExamFingerprint({
      passages: orderedPassages,
      questions: orderedQuestions,
      writing_tasks: orderedWritingTasks,
    }),
    passages: orderedPassages,
    reading_passage: {
      label: single1.label,
      heading: single1.heading,
      body: single1.body,
      translation_vi: single1.translation_vi,
    },
    questions: orderedQuestions,
    writing_tasks: orderedWritingTasks,
    writing_task: primaryTask,
    speaking_prompt: data.speaking_prompt,
  };

  const strictCheck = aiExamSnapshotV2Schema.safeParse(snapshot);
  if (!strictCheck.success) {
    return {
      ok: false,
      reason: strictCheck.error.issues[0]?.message ?? 'Snapshot failed strict v2 validation',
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
  snapshot: {
    generation_id: string;
    questions: readonly { id: string; correct_answer: AiOptionKey }[];
  },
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
  const isV2 = snapshot.version === AI_PLACEMENT_V2_BLUEPRINT_ID;
  const expected = revealReview ? expectedAnswersForAiExam(snapshot, studentId) : null;

  const passages: AiExamView['passages'] = isV2
    ? snapshot.passages.map((p) => ({
        id: p.id,
        kind: p.kind,
        ...(p.group_key !== undefined ? { group_key: p.group_key } : {}),
        label: p.label,
        heading: p.heading,
        body: p.body,
        ...(revealReview ? { translation_vi: p.translation_vi } : {}),
      }))
    : [
        {
          id: 'p_v1_reading',
          kind: 'single',
          label: snapshot.reading_passage.label,
          heading: snapshot.reading_passage.heading,
          body: snapshot.reading_passage.body,
          ...(revealReview ? { translation_vi: snapshot.reading_passage.translation_vi } : {}),
        },
      ];

  const primaryReading = isV2
    ? (snapshot.passages.find((p) => p.kind === 'single') ?? snapshot.reading_passage)
    : snapshot.reading_passage;

  const writingTasks: AiWritingTaskItem[] = isV2
    ? snapshot.writing_tasks
    : [
        {
          ...snapshot.writing_task,
          id: 'task1',
          weight: 1,
        },
      ];

  return {
    version: snapshot.version,
    generation_id: snapshot.generation_id,
    generated_at: snapshot.generated_at,
    provenance: snapshot.provenance,
    model: snapshot.model,
    theme_label: snapshot.theme_label,
    recommended_minutes: isV2
      ? AI_PLACEMENT_RECOMMENDED_MINUTES
      : AI_PLACEMENT_V1_RECOMMENDED_MINUTES,
    total_questions: snapshot.questions.length,
    passages,
    reading_passage: {
      label: primaryReading.label,
      heading: primaryReading.heading,
      body: primaryReading.body,
      ...(revealReview ? { translation_vi: primaryReading.translation_vi } : {}),
    },
    questions: snapshot.questions.map((q, idx) => {
      const perm = optionPermutationForAiQuestion(studentId, snapshot.generation_id, q.id);
      const options = DISPLAY_KEYS_4.map((displayKey, optIdx) => {
        const sourceKey = perm[optIdx] ?? displayKey;
        return { key: displayKey, text: q.options[sourceKey] };
      });
      const correct = expected?.[q.id] ?? 'a';
      const userAnswer = responses[q.id] ?? null;
      const passageId =
        q.passage_id ?? (!isV2 && q.section === 'reading' ? 'p_v1_reading' : undefined);
      return {
        id: q.id,
        order_index: idx + 1,
        section: q.section,
        cefr: q.cefr,
        ...(passageId !== undefined ? { passage_id: passageId } : {}),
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
    writing_tasks: writingTasks,
    writing_task: writingTasks[0] ?? snapshot.writing_task,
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
    cloze?: number;
    reading_single?: number;
    reading_double?: number;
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
  const isV2 = snapshot.version === AI_PLACEMENT_V2_BLUEPRINT_ID;
  const expected = expectedAnswersForAiExam(snapshot, studentId);
  const view = presentAiExamForLearner(snapshot, studentId, true, responses);

  const orderedSections: readonly AiSectionKey[] = isV2
    ? (['grammar_vocab', 'cloze', 'reading_single', 'reading_double', 'pragmatics'] as const)
    : (['grammar_vocab', 'reading', 'pragmatics'] as const);

  const sectionStats = new Map<AiSectionKey, { correct: number; total: number }>(
    orderedSections.map((sec) => [sec, { correct: 0, total: 0 }]),
  );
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

  const sectionBreakdown: AiEvaluationResult['section_breakdown'] = orderedSections.map(
    (section) => {
      const stat = sectionStats.get(section) ?? { correct: 0, total: 0 };
      return {
        section,
        label: SECTION_LABELS_VI[section],
        correct: stat.correct,
        total: stat.total,
        percent: stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0,
      };
    },
  );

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
  const pragmaticsStat = sectionBreakdown.find((s) => s.section === 'pragmatics');

  if (isV2) {
    const clozeStat = sectionBreakdown.find((s) => s.section === 'cloze');
    const singleStat = sectionBreakdown.find((s) => s.section === 'reading_single');
    const doubleStat = sectionBreakdown.find((s) => s.section === 'reading_double');
    const readingTotal = (singleStat?.total ?? 0) + (doubleStat?.total ?? 0);
    const readingCorrect = (singleStat?.correct ?? 0) + (doubleStat?.correct ?? 0);
    const readingAggregate =
      readingTotal > 0 ? Math.round((readingCorrect / readingTotal) * 100) : 0;

    return {
      total_correct: totalCorrect,
      total_questions: totalQuestions,
      total_percent: totalPercent,
      section_breakdown: sectionBreakdown,
      cefr_breakdown: cefrBreakdown,
      skill_scores: {
        grammar_vocab: grammarStat?.percent ?? 0,
        cloze: clozeStat?.percent ?? 0,
        reading_single: singleStat?.percent ?? 0,
        reading_double: doubleStat?.percent ?? 0,
        reading: readingAggregate,
        pragmatics: pragmaticsStat?.percent ?? 0,
      },
      objective_band: calibrateObjectiveCefr(totalPercent, cefrBreakdown),
      item_results: itemResults,
    };
  }

  const readingStat = sectionBreakdown.find((s) => s.section === 'reading');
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

export function normalizeWritingDrafts(params: {
  writingDraft?: string | null | undefined;
  writingDrafts?: AiWritingDrafts | null | undefined;
  existingDraft?: string | null | undefined;
  existingDrafts?: AiWritingDrafts | null | undefined;
  isV2: boolean;
}): { task1: string; task2: string; combined: string } {
  const hasDraftsInput = params.writingDrafts !== undefined && params.writingDrafts !== null;
  const hasSingleInput = params.writingDraft !== undefined && params.writingDraft !== null;

  let task1: string;
  let task2: string;

  if (hasDraftsInput) {
    task1 = (
      params.writingDrafts?.task1 ??
      params.existingDrafts?.task1 ??
      params.existingDraft ??
      ''
    ).slice(0, 4000);
    task2 = (params.writingDrafts?.task2 ?? params.existingDrafts?.task2 ?? '').slice(0, 4000);
  } else if (hasSingleInput) {
    task1 = (params.writingDraft ?? '').slice(0, 4000);
    task2 = (params.existingDrafts?.task2 ?? '').slice(0, 4000);
  } else {
    task1 = (params.existingDrafts?.task1 ?? params.existingDraft ?? '').slice(0, 4000);
    task2 = (params.existingDrafts?.task2 ?? '').slice(0, 4000);
  }

  let combined: string;
  if (!params.isV2 || task2.trim().length === 0) {
    combined = task1.slice(0, 4000);
  } else if (task1.trim().length === 0) {
    combined = task2.slice(0, 4000);
  } else {
    combined = `[Task 1]\n${task1.trim()}\n\n[Task 2]\n${task2.trim()}`.slice(0, 4000);
  }

  return { task1, task2, combined };
}

export function calibrateAiPlacementCefr(
  objectiveBand: AiCefrLevel,
  writingScore: number | null,
  writingWordCount: number,
  rawAiCefr: AiCefrLevel,
  minWordsForInfluence = 10,
): AiCefrLevel {
  const objIdx = CEFR_ORDER.indexOf(objectiveBand);
  if (writingScore === null || writingWordCount < minWordsForInfluence) {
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

export const rawAiWritingTaskGradingSchema = z.object({
  score: z.number().min(0).max(100),
  cefr: aiCefrLevelSchema,
  criteria: aiWritingCriteriaSetSchema,
  feedback_vi: z.string().trim().min(6).max(600),
});
export type RawAiWritingTaskGrading = z.infer<typeof rawAiWritingTaskGradingSchema>;

export const rawAiGradingOutputV2Schema = z.object({
  task1_evaluation: rawAiWritingTaskGradingSchema.nullable(),
  task2_evaluation: rawAiWritingTaskGradingSchema.nullable(),
  corrections: z.array(aiWritingCorrectionSchema).max(6),
  overall_writing_feedback_vi: z.string().trim().min(4).max(800).optional(),
  overall_cefr: aiCefrLevelSchema,
  strengths_vi: z.array(z.string().trim().min(3).max(200)).min(1).max(4),
  priority_gaps_vi: z.array(z.string().trim().min(3).max(200)).min(1).max(4),
  overall_feedback_vi: z.string().trim().min(10).max(900),
});
export type RawAiGradingOutputV2 = z.infer<typeof rawAiGradingOutputV2Schema>;

function clampIntScore(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

function scoreToWritingCefr(score: number): AiCefrLevel {
  if (score >= 85) return 'C1';
  if (score >= 70) return 'B2';
  if (score >= 55) return 'B1';
  if (score >= 38) return 'A2';
  return 'A1';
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
        'Bạn chưa làm phần Viết nên mục này không bị tính 0 điểm và sẽ được giáo viên xác nhận thêm trong buổi 1-1.',
    };
  } else if (wordCount < 10) {
    writing = {
      status: 'insufficient',
      word_count: wordCount,
      score: null,
      cefr: null,
      criteria: null,
      corrections: [],
      feedback_vi: `Bài viết hiện có ${wordCount} từ tiếng Anh — cần tối thiểu 10 từ để chấm điểm theo 4 tiêu chí.`,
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
      feedback_vi: 'Bài viết chưa đủ rõ nghĩa bằng tiếng Anh để chấm đủ 4 tiêu chí.',
    };
  }

  const indicativeBand = calibrateAiPlacementCefr(
    params.objective.objective_band,
    writing.score,
    wordCount,
    params.rawGrading.overall_cefr,
    10,
  );

  return {
    version: params.snapshot.version,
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
      ...(params.objective.skill_scores.cloze !== undefined
        ? { cloze: params.objective.skill_scores.cloze }
        : {}),
      ...(params.objective.skill_scores.reading_single !== undefined
        ? { reading_single: params.objective.skill_scores.reading_single }
        : {}),
      ...(params.objective.skill_scores.reading_double !== undefined
        ? { reading_double: params.objective.skill_scores.reading_double }
        : {}),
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

function evaluateSingleTaskV2(params: {
  taskId: AiWritingTaskId;
  taskMeta: AiWritingTaskItem;
  draft: string;
  rawEval:
    | (Pick<RawAiWritingTaskGrading, 'criteria' | 'feedback_vi'> &
        Partial<Pick<RawAiWritingTaskGrading, 'cefr'>>)
    | null;
}): AiWritingTaskEvaluation {
  const trimmed = params.draft.trim();
  const wordCount = countEnglishWords(trimmed);
  const label = params.taskId === 'task1' ? 'Task 1' : 'Task 2';

  if (trimmed.length === 0) {
    return {
      task_id: params.taskId,
      title_vi: params.taskMeta.title_vi,
      weight: params.taskMeta.weight,
      status: 'not_attempted',
      word_count: 0,
      score: null,
      cefr: null,
      criteria: null,
      feedback_vi: `Bạn chưa làm ${label}; mục này không bị tính 0 điểm.`,
    };
  }

  if (wordCount < 15) {
    return {
      task_id: params.taskId,
      title_vi: params.taskMeta.title_vi,
      weight: params.taskMeta.weight,
      status: 'insufficient',
      word_count: wordCount,
      score: null,
      cefr: null,
      criteria: null,
      feedback_vi: `${label} hiện có ${wordCount} từ tiếng Anh, cần tối thiểu 15 từ để chấm đủ 4 tiêu chí.`,
    };
  }

  if (!params.rawEval) {
    return {
      task_id: params.taskId,
      title_vi: params.taskMeta.title_vi,
      weight: params.taskMeta.weight,
      status: 'insufficient',
      word_count: wordCount,
      score: null,
      cefr: null,
      criteria: null,
      feedback_vi: `${label} chưa đủ rõ nghĩa bằng tiếng Anh để chấm đủ 4 tiêu chí.`,
    };
  }

  const tScore = clampIntScore(params.rawEval.criteria.task_achievement.score);
  const cScore = clampIntScore(params.rawEval.criteria.coherence.score);
  const lScore = clampIntScore(params.rawEval.criteria.lexical_resource.score);
  const gScore = clampIntScore(params.rawEval.criteria.grammar_accuracy.score);
  const avgScore = Math.round((tScore + cScore + lScore + gScore) / 4);
  const shortCap = params.taskId === 'task1' ? 35 : 65;
  const boundedScore = wordCount < shortCap ? Math.min(avgScore, 65) : avgScore;

  return {
    task_id: params.taskId,
    title_vi: params.taskMeta.title_vi,
    weight: params.taskMeta.weight,
    status: 'scored',
    word_count: wordCount,
    score: boundedScore,
    cefr: scoreToWritingCefr(boundedScore),
    criteria: {
      task_achievement: {
        score: tScore,
        note_vi: params.rawEval.criteria.task_achievement.note_vi,
      },
      coherence: { score: cScore, note_vi: params.rawEval.criteria.coherence.note_vi },
      lexical_resource: {
        score: lScore,
        note_vi: params.rawEval.criteria.lexical_resource.note_vi,
      },
      grammar_accuracy: {
        score: gScore,
        note_vi: params.rawEval.criteria.grammar_accuracy.note_vi,
      },
    },
    feedback_vi: params.rawEval.feedback_vi,
  };
}

function combineCriteriaWeighted(
  c1: AiWritingCriteriaSet,
  w1: number,
  c2: AiWritingCriteriaSet,
  w2: number,
): AiWritingCriteriaSet {
  const combineNote = (n1: string, n2: string): string => {
    const joined = `Task 1: ${n1} Task 2: ${n2}`;
    return joined.length <= 240 ? joined : n2.slice(0, 240);
  };
  return {
    task_achievement: {
      score: clampIntScore(c1.task_achievement.score * w1 + c2.task_achievement.score * w2),
      note_vi: combineNote(c1.task_achievement.note_vi, c2.task_achievement.note_vi),
    },
    coherence: {
      score: clampIntScore(c1.coherence.score * w1 + c2.coherence.score * w2),
      note_vi: combineNote(c1.coherence.note_vi, c2.coherence.note_vi),
    },
    lexical_resource: {
      score: clampIntScore(c1.lexical_resource.score * w1 + c2.lexical_resource.score * w2),
      note_vi: combineNote(c1.lexical_resource.note_vi, c2.lexical_resource.note_vi),
    },
    grammar_accuracy: {
      score: clampIntScore(c1.grammar_accuracy.score * w1 + c2.grammar_accuracy.score * w2),
      note_vi: combineNote(c1.grammar_accuracy.note_vi, c2.grammar_accuracy.note_vi),
    },
  };
}

export function buildWritingV2(params: {
  snapshot: AiExamSnapshotV2;
  writingDrafts: { task1: string; task2: string };
  rawGrading: Pick<RawAiGradingOutputV2, 'corrections' | 'overall_writing_feedback_vi'> & {
    task1_evaluation: Parameters<typeof evaluateSingleTaskV2>[0]['rawEval'];
    task2_evaluation: Parameters<typeof evaluateSingleTaskV2>[0]['rawEval'];
  };
}) {
  const task1Meta = params.snapshot.writing_tasks[0];
  const task2Meta = params.snapshot.writing_tasks[1];
  if (!task1Meta || !task2Meta) {
    throw new Error('v2 exam snapshot must contain two writing tasks');
  }

  const task1Eval = evaluateSingleTaskV2({
    taskId: 'task1',
    taskMeta: task1Meta,
    draft: params.writingDrafts.task1,
    rawEval: params.rawGrading.task1_evaluation,
  });
  const task2Eval = evaluateSingleTaskV2({
    taskId: 'task2',
    taskMeta: task2Meta,
    draft: params.writingDrafts.task2,
    rawEval: params.rawGrading.task2_evaluation,
  });

  const totalWordCount = task1Eval.word_count + task2Eval.word_count;
  const tasks: AiWritingTaskEvaluation[] = [task1Eval, task2Eval];

  let overallWritingStatus: AiWritingEvaluation['status'];
  let overallWritingScore: number | null = null;
  let overallWritingCefr: AiCefrLevel | null = null;
  let overallCriteria: AiWritingCriteriaSet | null = null;
  let scoredWordCount = 0;

  if (
    task1Eval.status === 'scored' &&
    task1Eval.score !== null &&
    task1Eval.criteria !== null &&
    task2Eval.status === 'scored' &&
    task2Eval.score !== null &&
    task2Eval.criteria !== null
  ) {
    overallWritingStatus = 'scored';
    overallWritingScore = clampIntScore(task1Eval.score * 0.4 + task2Eval.score * 0.6);
    overallWritingCefr = scoreToWritingCefr(overallWritingScore);
    overallCriteria = combineCriteriaWeighted(task1Eval.criteria, 0.4, task2Eval.criteria, 0.6);
    scoredWordCount = totalWordCount;
  } else if (
    task1Eval.status === 'scored' &&
    task1Eval.score !== null &&
    task1Eval.criteria !== null
  ) {
    overallWritingStatus = 'scored';
    overallWritingScore = task1Eval.score;
    overallWritingCefr = task1Eval.cefr ?? scoreToWritingCefr(task1Eval.score);
    overallCriteria = task1Eval.criteria;
    scoredWordCount = task1Eval.word_count;
  } else if (
    task2Eval.status === 'scored' &&
    task2Eval.score !== null &&
    task2Eval.criteria !== null
  ) {
    overallWritingStatus = 'scored';
    overallWritingScore = task2Eval.score;
    overallWritingCefr = task2Eval.cefr ?? scoreToWritingCefr(task2Eval.score);
    overallCriteria = task2Eval.criteria;
    scoredWordCount = task2Eval.word_count;
  } else if (task1Eval.status === 'insufficient' || task2Eval.status === 'insufficient') {
    overallWritingStatus = 'insufficient';
  } else {
    overallWritingStatus = 'not_attempted';
  }

  const defaultWritingFeedback =
    overallWritingStatus === 'scored'
      ? [task1Eval.feedback_vi, task2Eval.feedback_vi].join(' ')
      : overallWritingStatus === 'insufficient'
        ? `Phần Viết hiện có ${totalWordCount} từ tiếng Anh, chưa đạt tối thiểu 15 từ ở một bài để chấm đủ 4 tiêu chí.`
        : 'Bạn chưa làm phần Viết nên mục này không bị tính 0 điểm và sẽ được giáo viên xác nhận thêm trong buổi 1-1.';

  const writingFeedback =
    overallWritingStatus === 'scored' && params.rawGrading.overall_writing_feedback_vi
      ? params.rawGrading.overall_writing_feedback_vi
      : defaultWritingFeedback;

  const writing: AiWritingEvaluation = {
    status: overallWritingStatus,
    word_count: totalWordCount,
    score: overallWritingScore,
    cefr: overallWritingCefr,
    criteria: overallCriteria,
    tasks,
    corrections: overallWritingStatus === 'scored' ? params.rawGrading.corrections.slice(0, 6) : [],
    feedback_vi: writingFeedback.slice(0, 800),
  };

  return { writing, scoredWordCount };
}

export function buildAiEvaluationFromGradingV2(params: {
  snapshot: AiExamSnapshotV2;
  objective: AiObjectiveScoringSummary;
  writingDrafts: { task1: string; task2: string };
  elapsedSeconds: number;
  gradedAt: string;
  provider: string;
  model: string;
  provenance: 'ai_live' | 'fixture';
  rawGrading: RawAiGradingOutputV2;
}): AiEvaluationResult {
  const { writing, scoredWordCount } = buildWritingV2(params);
  const indicativeBand = calibrateAiPlacementCefr(
    params.objective.objective_band,
    writing.score,
    scoredWordCount,
    params.rawGrading.overall_cefr,
    15,
  );

  return {
    version: AI_PLACEMENT_V2_BLUEPRINT_ID,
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
      cloze: params.objective.skill_scores.cloze ?? 0,
      reading_single: params.objective.skill_scores.reading_single ?? 0,
      reading_double: params.objective.skill_scores.reading_double ?? 0,
      reading: params.objective.skill_scores.reading,
      pragmatics: params.objective.skill_scores.pragmatics,
      writing: writing.score,
    },
    strengths_vi: params.rawGrading.strengths_vi.slice(0, 4),
    priority_gaps_vi: params.rawGrading.priority_gaps_vi.slice(0, 4),
    overall_feedback_vi: params.rawGrading.overall_feedback_vi,
    evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
  };
}

export function buildObjectiveOnlyFallbackEvaluation(params: {
  snapshot: AiExamSnapshot;
  objective: AiObjectiveScoringSummary;
  writingDraft?: string;
  writingDrafts?: AiWritingDrafts;
  elapsedSeconds: number;
  gradedAt: string;
}): AiEvaluationResult {
  const sortedSections = [...params.objective.section_breakdown].sort(
    (a, b) => a.percent - b.percent,
  );
  const weakest = sortedSections[0];
  const strongest = sortedSections[sortedSections.length - 1];

  const strengthsVi =
    strongest && strongest.percent >= 60
      ? [`${strongest.label} đạt ${strongest.correct}/${strongest.total} (${strongest.percent}%)`]
      : ['Hoàn thành đầy đủ phần trắc nghiệm đầu vào làm căn cứ xếp lộ trình'];

  const priorityGapsVi =
    weakest && weakest.percent < 80
      ? [`Cần củng cố ${weakest.label} (${weakest.correct}/${weakest.total}, ${weakest.percent}%)`]
      : ['Tiếp tục nâng độ chính xác ở các câu hỏi cấp độ B2–C1'];

  let writing: AiWritingEvaluation;
  if (params.snapshot.version === AI_PLACEMENT_V2_BLUEPRINT_ID) {
    const drafts = normalizeWritingDrafts({
      writingDraft: params.writingDraft,
      writingDrafts: params.writingDrafts,
      isV2: true,
    });
    const buildTaskFallback = (
      taskId: AiWritingTaskId,
      meta: AiWritingTaskItem,
      text: string,
    ): AiWritingTaskEvaluation => {
      const trimmed = text.trim();
      const wc = countEnglishWords(trimmed);
      const label = taskId === 'task1' ? 'Task 1' : 'Task 2';
      if (trimmed.length === 0) {
        return {
          task_id: taskId,
          title_vi: meta.title_vi,
          weight: meta.weight,
          status: 'not_attempted',
          word_count: 0,
          score: null,
          cefr: null,
          criteria: null,
          feedback_vi: `Bạn chưa làm ${label}; mục này không bị tính 0 điểm.`,
        };
      }
      if (wc < 15) {
        return {
          task_id: taskId,
          title_vi: meta.title_vi,
          weight: meta.weight,
          status: 'insufficient',
          word_count: wc,
          score: null,
          cefr: null,
          criteria: null,
          feedback_vi: `${label} hiện có ${wc} từ tiếng Anh, cần tối thiểu 15 từ để chấm điểm.`,
        };
      }
      return {
        task_id: taskId,
        title_vi: meta.title_vi,
        weight: meta.weight,
        status: 'pending_ai_retry',
        word_count: wc,
        score: null,
        cefr: null,
        criteria: null,
        feedback_vi: `Bài viết ${label} đã được lưu. Hãy bấm "Chấm lại bài viết" để nhận điểm chi tiết theo 4 tiêu chí.`,
      };
    };

    const task1Meta = params.snapshot.writing_tasks[0];
    const task2Meta = params.snapshot.writing_tasks[1];
    if (!task1Meta || !task2Meta) {
      throw new Error('v2 exam snapshot must contain two writing tasks');
    }
    const t1 = buildTaskFallback('task1', task1Meta, drafts.task1);
    const t2 = buildTaskFallback('task2', task2Meta, drafts.task2);
    const totalWords = t1.word_count + t2.word_count;
    const status: AiWritingEvaluation['status'] =
      t1.status === 'pending_ai_retry' || t2.status === 'pending_ai_retry'
        ? 'pending_ai_retry'
        : t1.status === 'insufficient' || t2.status === 'insufficient'
          ? 'insufficient'
          : 'not_attempted';

    writing = {
      status,
      word_count: totalWords,
      score: null,
      cefr: null,
      criteria: null,
      tasks: [t1, t2],
      corrections: [],
      feedback_vi:
        status === 'pending_ai_retry'
          ? 'Bài viết của bạn đã được lưu an toàn. Hệ thống chấm bài đang bận — hãy bấm "Chấm lại bài viết" để nhận điểm chi tiết theo 4 tiêu chí.'
          : status === 'insufficient'
            ? `Phần Viết hiện có ${totalWords} từ tiếng Anh, cần tối thiểu 15 từ ở mỗi bài để chấm điểm.`
            : 'Bạn chưa làm phần Viết nên mục này không bị tính 0 điểm và sẽ được giáo viên đánh giá thêm trong buổi 1-1.',
    };
  } else {
    const trimmedWriting = (params.writingDraft ?? params.writingDrafts?.task1 ?? '').trim();
    const wordCount = countEnglishWords(trimmedWriting);
    writing =
      trimmedWriting.length === 0
        ? {
            status: 'not_attempted',
            word_count: 0,
            score: null,
            cefr: null,
            criteria: null,
            corrections: [],
            feedback_vi:
              'Bạn chưa viết phản hồi nên mục Viết không bị tính 0 điểm và sẽ được xác nhận trong buổi 1-1.',
          }
        : wordCount < 10
          ? {
              status: 'insufficient',
              word_count: wordCount,
              score: null,
              cefr: null,
              criteria: null,
              corrections: [],
              feedback_vi: `Bài viết có ${wordCount} từ tiếng Anh — cần tối thiểu 10 từ để chấm điểm.`,
            }
          : {
              status: 'pending_ai_retry',
              word_count: wordCount,
              score: null,
              cefr: null,
              criteria: null,
              corrections: [],
              feedback_vi:
                'Bài viết của bạn đã được lưu an toàn. Hệ thống chấm bài đang bận — hãy bấm "Chấm lại bài viết" để nhận điểm chi tiết 4 tiêu chí.',
            };
  }

  return {
    version: params.snapshot.version,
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
      ...(params.objective.skill_scores.cloze !== undefined
        ? { cloze: params.objective.skill_scores.cloze }
        : {}),
      ...(params.objective.skill_scores.reading_single !== undefined
        ? { reading_single: params.objective.skill_scores.reading_single }
        : {}),
      ...(params.objective.skill_scores.reading_double !== undefined
        ? { reading_double: params.objective.skill_scores.reading_double }
        : {}),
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

export function buildFixtureAiExamV1(params: {
  generationId: string;
  generatedAt: string;
  themeSeed: AiThemeSeed;
  answers?: ConversationAnswers | undefined;
}): AiExamSnapshotV1 {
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
        options: { a: 'reviewed', b: 'reviewing', c: 'reviews to', d: 'was review' },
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
        options: { a: 'reliable', b: 'reliably', c: 'reliance', d: 'rely' },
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
        options: { a: 'mitigate', b: 'provoke', c: 'postpone', d: 'accumulate' },
        correct_answer: 'a',
        explanation_vi:
          '"Mitigate risk" là collocation chuẩn học thuật và công sở mang nghĩa giảm thiểu rủi ro.',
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
      scenario_context_vi: `Bạn đang phối hợp trong tình huống ${params.themeSeed.labelVi} và cần gửi cập nhật rõ ràng cho đồng nghiệp hoặc đối tác bằng tiếng Anh.`,
      prompt_en: `Write a concise 40–100 word English message (scenario ${shortTag}) about ${domain} regarding ${situation}. State the current status, explain one key priority, and propose a clear next step.`,
      instruction_vi:
        'Viết 3–6 câu tiếng Anh tự nhiên (40–100 từ). Bài viết sẽ được chấm theo 4 tiêu chí kèm gợi ý chỉnh sửa cụ thể.',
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
    throw new Error(`Invalid fixture v1 AI exam: ${validated.reason}`);
  }
  return validated.data;
}

export function buildFixtureAiExam(params: {
  generationId: string;
  generatedAt: string;
  themeSeed: AiThemeSeed;
  answers?: ConversationAnswers | undefined;
}): AiExamSnapshotV2 {
  const shortTag = params.generationId.slice(0, 6).toUpperCase();
  const domain = params.themeSeed.domain;
  const situation = params.themeSeed.situation;

  const raw: RawGeneratedAiExamV2 = {
    theme_label: `${params.themeSeed.labelVi} (#${shortTag})`,
    passages: [
      {
        id: 'p_cloze_1',
        kind: 'cloze',
        label: `Đoạn điền từ 1 · ${params.themeSeed.format}`,
        heading: `Weekly Handover Note (${shortTag}): ${domain}`,
        body:
          `Coordinators working on ${domain} updated our shared folder this morning [1] every regional lead can inspect the latest metrics before Friday. ` +
          `Because we are currently ${situation}, department managers asked analysts to summarize open dependencies in plain bullet points [2] attaching raw spreadsheets. ` +
          `Once the audit checklist passes sign-off on Thursday afternoon, the updated handbook will be distributed [3] all partner offices.`,
        translation_vi:
          `Nhóm điều phối ${params.themeSeed.labelVi} đã cập nhật thư mục chung sáng nay để các trưởng nhóm khu vực xem số liệu mới nhất trước thứ Sáu. ` +
          `Trong giai đoạn ${params.themeSeed.situation}, quản lý yêu cầu tóm tắt các điểm phụ thuộc ngắn gọn thay vì đính kèm bảng tính thô, sau đó gửi sổ tay tới tất cả văn phòng đối tác.`,
      },
      {
        id: 'p_cloze_2',
        kind: 'cloze',
        label: 'Đoạn điền từ 2 · Thông báo nội bộ',
        heading: `Cross-Team Sync Bulletin (${shortTag})`,
        body:
          `During yesterday's steering review (${shortTag}), project specialists agreed that brief fifteen-minute check-ins reduce rework far more effectively [1] lengthy monthly meetings. ` +
          `However, teams operating across three time zones still struggle when meeting summaries arrive late, [2] delays follow-up decisions by an entire day. ` +
          `Starting next Monday, rotating note-takers will post concise action logs within two hours [3] each session ends.`,
        translation_vi:
          `Trong cuộc họp rà soát hôm qua (${shortTag}), các chuyên viên thống nhất rằng họp nhanh 15 phút giúp giảm làm lại tốt hơn họp dài hằng tháng. ` +
          `Tuy nhiên, biên bản gửi trễ khiến nhóm khác múi giờ mất thêm một ngày chờ quyết định, nên từ thứ Hai tới người ghi biên bản sẽ cập nhật trong vòng hai giờ sau khi kết thúc.`,
      },
      {
        id: 'p_single_1',
        kind: 'single',
        label: `Văn bản đơn 1 · ${params.themeSeed.format}`,
        heading: `Operations Brief ${shortTag}: ${domain}`,
        body:
          `Team Update (${shortTag}): Our ${domain} division is currently focused on ${situation}. ` +
          `Earlier this week, regional coordinators audited partner milestones and found that two handover checklists lacked explicit ownership dates ahead of Thursday afternoon. ` +
          `Rather than postponing the entire rollout by a full month, operations director Maya Tran proposed splitting final verification into two short sprints so specialists can validate critical numbers without blocking downstream onboarding. ` +
          `In addition, the training group will host an optional twenty-minute walkthrough at 10:30 A.M. Wednesday for newly assigned reviewers. ` +
          `Please submit your concise status summary by 3:00 P.M. Wednesday and flag any supplier dependency that could shift next week's sign-off.`,
        translation_vi:
          `Cập nhật nhóm (${shortTag}): Bộ phận ${params.themeSeed.labelVi} đang tập trung xử lý nội dung ${params.themeSeed.situation}. ` +
          `Hai bảng kiểm tra bàn giao còn thiếu mốc chịu trách nhiệm rõ ràng, nên giám đốc vận hành Maya Tran đề xuất tách bước kiểm định thành hai đợt ngắn thay vì hoãn cả tháng. ` +
          `Nhóm đào tạo sẽ tổ chức hướng dẫn nhanh 20 phút lúc 10:30 sáng thứ Tư và hạn nộp báo cáo tiến độ là 15:00 thứ Tư.`,
      },
      {
        id: 'p_single_2',
        kind: 'single',
        label: 'Văn bản đơn 2 · Báo cáo thử nghiệm',
        heading: `Pilot Evaluation Digest ${shortTag}`,
        body:
          `Over the past six weeks, our regional operations lab (${shortTag}) piloted an automated quality tracker across four partner hubs handling ${domain}. ` +
          `Initial metrics indicate that average exception turnaround dropped from forty-two hours to nineteen hours once reviewers switched from fragmented chat threads to a single structured ticket form. ` +
          `Even so, senior auditors cautioned that speed alone cannot measure readiness: roughly twelve percent of closed tickets still omitted root-cause tags needed for quarterly forecasting. ` +
          `To close that gap before full deployment in January, the product lead will add a mandatory two-field verification prompt and review adoption scores with hub supervisors every Friday.`,
        translation_vi:
          `Trong sáu tuần qua, nhóm vận hành (${shortTag}) thử nghiệm công cụ theo dõi chất lượng tại bốn đầu mối đối tác. ` +
          `Thời gian xử lý ngoại lệ giảm từ 42 giờ xuống còn 19 giờ nhờ chuyển từ tin nhắn rời rạc sang biểu mẫu tập trung. ` +
          `Tuy vậy, 12% phiếu đóng vẫn thiếu nhãn nguyên nhân gốc nên trưởng nhóm sẽ thêm hai trường kiểm tra bắt buộc trước khi triển khai toàn diện vào tháng Giêng.`,
      },
      {
        id: 'p_double_a',
        kind: 'double_a',
        group_key: 'double_1',
        label: 'Văn bản A · Lịch trình hội thảo',
        heading: `Stakeholder Readiness Forum (${shortTag})`,
        body:
          `Regional leads involved in ${domain} are invited to the Stakeholder Readiness Forum on Friday, October 18, at Harbor Conference Hall (Room 4B). ` +
          `Session 1 (09:00–10:15): Walkthrough of revised compliance checklists led by Daniel Sato. ` +
          `Session 2 (10:30–11:45): Live Q&A on ${situation} with partner account managers. ` +
          `Printed briefing packs will be handed out at registration starting at 08:30, and remote branches may join via the internal broadcast link.`,
        translation_vi:
          `Các trưởng nhóm khu vực được mời tham dự Diễn đàn Sẵn sàng Đối tác vào thứ Sáu 18/10 tại Phòng 4B. ` +
          `Phiên 1 (09:00–10:15) hướng dẫn danh mục tuân thủ do Daniel Sato phụ trách; Phiên 2 (10:30–11:45) hỏi đáp trực tiếp cùng quản lý đối tác. Tài liệu in phát từ 08:30.`,
      },
      {
        id: 'p_double_b',
        kind: 'double_b',
        group_key: 'double_1',
        label: 'Văn bản B · Email cập nhật',
        heading: `Re: Room Change & Digital Packs — Forum ${shortTag}`,
        body:
          `From: Daniel Sato <d.sato@operations-hub.example>\n` +
          `To: Regional Leads\n` +
          `Subject: Updated room and materials for Friday's Readiness Forum\n\n` +
          `Hello everyone, because facility maintenance in Room 4B will run until Friday noon, both forum sessions have been relocated to Riverview Auditorium on Floor 2 with the same start times. ` +
          `Additionally, to avoid printing delays after last night's checklist revision, we will NOT hand out paper packs at 08:30; instead, please download the annotated PDF from the portal before 08:45. ` +
          `Remote broadcast links remain unchanged.`,
        translation_vi:
          `Từ Daniel Sato: Do phòng 4B bảo trì tới trưa thứ Sáu, cả hai phiên chuyển sang Hội trường Riverview tầng 2, giữ nguyên giờ bắt đầu. ` +
          `Thay vì phát tài liệu giấy lúc 08:30, người tham dự vui lòng tải bản PDF có chú thích trên cổng nội bộ trước 08:45; đường dẫn trực tuyến giữ nguyên.`,
      },
    ],
    questions: [
      // Part 1: grammar_vocab (8 items: 2xA2, 2xB1, 2xB2, 2xC1)
      {
        id: 'q1',
        section: 'grammar_vocab',
        cefr: 'A2',
        subskill: 'past_tense',
        prompt: `During yesterday's ${domain} kickoff (${shortTag}), the team ______ the initial checklist before noon.`,
        options: { a: 'reviewed', b: 'reviewing', c: 'reviews to', d: 'was review' },
        correct_answer: 'a',
        explanation_vi: 'Mốc thời gian "yesterday" yêu cầu động từ ở thì quá khứ đơn "reviewed".',
      },
      {
        id: 'q2',
        section: 'grammar_vocab',
        cefr: 'A2',
        subskill: 'prepositions',
        prompt: `All revised shipping forms (${shortTag}) must be uploaded ______ Friday afternoon.`,
        options: { a: 'by', b: 'since', c: 'among', d: 'between' },
        correct_answer: 'a',
        explanation_vi: 'Giới từ "by" dùng để chỉ hạn chót trước hoặc đúng một mốc thời gian.',
      },
      {
        id: 'q3',
        section: 'grammar_vocab',
        cefr: 'B1',
        subskill: 'word_form',
        prompt: `While ${situation} (${shortTag}), managers need a ______ timeline that every regional office can follow.`,
        options: { a: 'reliable', b: 'reliably', c: 'reliance', d: 'rely' },
        correct_answer: 'a',
        explanation_vi: 'Trước danh từ "timeline" cần tính từ "reliable" (đáng tin cậy).',
      },
      {
        id: 'q4',
        section: 'grammar_vocab',
        cefr: 'B1',
        subskill: 'connectors',
        prompt: `______ the testing server went offline briefly (${shortTag}), the analysts finished the report on time.`,
        options: { a: 'Although', b: 'Despite', c: 'Because of', d: 'During' },
        correct_answer: 'a',
        explanation_vi:
          'Sau chỗ trống là một mệnh đề đầy đủ (S + V) mang nghĩa nhượng bộ nên dùng "Although".',
      },
      {
        id: 'q5',
        section: 'grammar_vocab',
        cefr: 'B2',
        subskill: 'inversion',
        prompt: `Had the ${domain} lead received the revised vendor specs earlier (${shortTag}), the team ______ final approval on Tuesday.`,
        options: {
          a: 'would have secured',
          b: 'will secure',
          c: 'has secured',
          d: 'would securing',
        },
        correct_answer: 'a',
        explanation_vi:
          'Đảo ngữ điều kiện loại 3 ("Had + S + V3") kết hợp với mệnh đề chính "would have + V3".',
      },
      {
        id: 'q6',
        section: 'grammar_vocab',
        cefr: 'B2',
        subskill: 'collocation',
        prompt: `Coordinators agreed to ______ temporary buffers into the rollout plan (${shortTag}) to protect service quality.`,
        options: { a: 'build', b: 'say', c: 'happen', d: 'arrive' },
        correct_answer: 'a',
        explanation_vi:
          '"Build buffers into a plan" là cụm động từ tự nhiên nghĩa là bố trí khoảng dự phòng vào kế hoạch.',
      },
      {
        id: 'q7',
        section: 'grammar_vocab',
        cefr: 'C1',
        subskill: 'academic_collocation',
        prompt: `To ______ any risk of conflicting handover notes while ${situation} (${shortTag}), the director maintained a single decision log.`,
        options: { a: 'mitigate', b: 'provoke', c: 'accumulate', d: 'escalate' },
        correct_answer: 'a',
        explanation_vi: '"Mitigate risk" là collocation chuẩn cấp C1 mang nghĩa giảm thiểu rủi ro.',
      },
      {
        id: 'q8',
        section: 'grammar_vocab',
        cefr: 'C1',
        subskill: 'cleft_emphasis',
        prompt: `Not until the second verification sprint ended (${shortTag}) ______ the underlying billing mismatch.`,
        options: {
          a: 'did the auditors uncover',
          b: 'the auditors uncovered',
          c: 'have uncovered the auditors',
          d: 'the auditors did uncover',
        },
        correct_answer: 'a',
        explanation_vi:
          'Cấu trúc đảo ngữ phủ định đầu câu "Not until ... + did + S + V nguyên mẫu".',
      },

      // Part 2: cloze (6 items: 3 for p_cloze_1, 3 for p_cloze_2)
      {
        id: 'q9',
        section: 'cloze',
        cefr: 'A2',
        subskill: 'purpose_clause',
        passage_id: 'p_cloze_1',
        prompt: `Select the best expression to complete blank [1] in Weekly Handover Note (${shortTag}).`,
        options: { a: 'so that', b: 'unless', c: 'because of', d: 'whereas' },
        correct_answer: 'a',
        explanation_vi:
          '"So that" mở đầu mệnh đề chỉ mục đích ("để các trưởng nhóm có thể kiểm tra").',
      },
      {
        id: 'q10',
        section: 'cloze',
        cefr: 'B1',
        subskill: 'prepositional_contrast',
        passage_id: 'p_cloze_1',
        prompt: `Select the best expression to complete blank [2] in Weekly Handover Note (${shortTag}).`,
        options: { a: 'instead of', b: 'in order to', c: 'as soon as', d: 'even though' },
        correct_answer: 'a',
        explanation_vi: 'Trước danh động từ "attaching" để chỉ sự thay thế cần dùng "instead of".',
      },
      {
        id: 'q11',
        section: 'cloze',
        cefr: 'B2',
        subskill: 'preposition_collocation',
        passage_id: 'p_cloze_1',
        prompt: `Select the best word to complete blank [3] in Weekly Handover Note (${shortTag}).`,
        options: { a: 'across', b: 'until', c: 'despite', d: 'beside' },
        correct_answer: 'a',
        explanation_vi:
          '"Distributed across all partner offices" diễn tả phạm vi phân phối tới toàn bộ các văn phòng đối tác.',
      },
      {
        id: 'q12',
        section: 'cloze',
        cefr: 'B1',
        subskill: 'comparison',
        passage_id: 'p_cloze_2',
        prompt: `Select the best word to complete blank [1] in Cross-Team Sync Bulletin (${shortTag}).`,
        options: { a: 'than', b: 'that', c: 'from', d: 'as' },
        correct_answer: 'a',
        explanation_vi: 'Cấu trúc so sánh hơn "more effectively than" bắt buộc dùng "than".',
      },
      {
        id: 'q13',
        section: 'cloze',
        cefr: 'B2',
        subskill: 'relative_clause',
        passage_id: 'p_cloze_2',
        prompt: `Select the best word to complete blank [2] in Cross-Team Sync Bulletin (${shortTag}).`,
        options: { a: 'which', b: 'who', c: 'where', d: 'what' },
        correct_answer: 'a',
        explanation_vi: 'Đại từ quan hệ "which" sau dấu phẩy thay thế cho cả mệnh đề phía trước.',
      },
      {
        id: 'q14',
        section: 'cloze',
        cefr: 'C1',
        subskill: 'time_conjunction',
        passage_id: 'p_cloze_2',
        prompt: `Select the best expression to complete blank [3] in Cross-Team Sync Bulletin (${shortTag}).`,
        options: { a: 'after', b: 'during', c: 'without', d: 'despite' },
        correct_answer: 'a',
        explanation_vi:
          '"Within two hours after each session ends" chỉ khoảng thời gian ngay sau khi phiên họp kết thúc.',
      },

      // Part 3: reading_single (8 items: 4 for p_single_1, 4 for p_single_2)
      {
        id: 'q15',
        section: 'reading_single',
        cefr: 'A2',
        subskill: 'reading_detail',
        passage_id: 'p_single_1',
        prompt: `According to Operations Brief ${shortTag}, what is the deadline for submitting the concise status summary?`,
        options: {
          a: '3:00 P.M. on Wednesday',
          b: '10:30 A.M. on Tuesday',
          c: 'Thursday evening',
          d: 'Monday at noon',
        },
        correct_answer: 'a',
        explanation_vi: 'Đoạn văn ghi rõ hạn gửi tóm tắt tiến độ là "by 3:00 P.M. Wednesday".',
      },
      {
        id: 'q16',
        section: 'reading_single',
        cefr: 'B1',
        subskill: 'reading_purpose',
        passage_id: 'p_single_1',
        prompt: `Why did Maya Tran propose splitting final verification into two short sprints in Brief ${shortTag}?`,
        options: {
          a: 'To validate key numbers without delaying downstream onboarding by a month',
          b: 'To cancel the optional training walkthrough permanently',
          c: 'To replace all regional coordinators with external auditors',
          d: 'To shorten the project budget by fifty percent',
        },
        correct_answer: 'a',
        explanation_vi:
          'Đoạn văn nêu rõ tách làm hai đợt ngắn giúp xác thực số liệu mà không phải hoãn triển khai cả tháng.',
      },
      {
        id: 'q17',
        section: 'reading_single',
        cefr: 'B2',
        subskill: 'reading_inference',
        passage_id: 'p_single_1',
        prompt: `What is implied about the two handover checklists reviewed earlier in Brief ${shortTag}?`,
        options: {
          a: 'They did not clearly state who was responsible by which date',
          b: 'They were already archived after final sign-off',
          c: 'They applied only to travel reimbursement claims',
          d: 'They had been prepared by the training group on Wednesday',
        },
        correct_answer: 'a',
        explanation_vi:
          'Cụm "lacked explicit ownership dates" hàm ý bảng kiểm tra chưa nêu rõ người phụ trách và mốc thời gian.',
      },
      {
        id: 'q18',
        section: 'reading_single',
        cefr: 'C1',
        subskill: 'vocab_in_context',
        passage_id: 'p_single_1',
        prompt: `In Operations Brief ${shortTag}, the word "flag" in the final sentence is closest in meaning to ______.`,
        options: {
          a: 'highlight for attention',
          b: 'discard quietly',
          c: 'approve automatically',
          d: 'delay indefinitely',
        },
        correct_answer: 'a',
        explanation_vi:
          'Trong văn cảnh báo cáo công việc, "flag a dependency" nghĩa là đánh dấu hoặc nêu bật rủi ro cần chú ý.',
      },
      {
        id: 'q19',
        section: 'reading_single',
        cefr: 'A2',
        subskill: 'reading_detail',
        passage_id: 'p_single_2',
        prompt: `According to Pilot Evaluation Digest ${shortTag}, how long did average exception turnaround take after adopting the structured form?`,
        options: {
          a: 'Nineteen hours',
          b: 'Forty-two hours',
          c: 'Six weeks',
          d: 'Twelve hours',
        },
        correct_answer: 'a',
        explanation_vi:
          'Báo cáo nêu thời gian xử lý giảm từ 42 giờ xuống còn 19 giờ ("dropped from forty-two hours to nineteen hours").',
      },
      {
        id: 'q20',
        section: 'reading_single',
        cefr: 'B1',
        subskill: 'reading_cause',
        passage_id: 'p_single_2',
        prompt: `What primarily helped partner hubs process exceptions faster in Digest ${shortTag}?`,
        options: {
          a: 'Moving from scattered chat messages to a unified structured ticket form',
          b: 'Hiring twelve additional quarterly forecasters',
          c: 'Removing all Friday review meetings with hub supervisors',
          d: 'Postponing the January launch until summer',
        },
        correct_answer: 'a',
        explanation_vi:
          'Tác giả giải thích tốc độ cải thiện sau khi chuyển từ "fragmented chat threads" sang "a single structured ticket form".',
      },
      {
        id: 'q21',
        section: 'reading_single',
        cefr: 'B2',
        subskill: 'reading_attitude',
        passage_id: 'p_single_2',
        prompt: `What reservation did senior auditors express about the pilot results in Digest ${shortTag}?`,
        options: {
          a: 'Faster ticket closure still left some forecasting root-cause data incomplete',
          b: 'The tracker increased turnaround time above forty-two hours',
          c: 'Hub supervisors refused to attend weekly reviews',
          d: 'Four partner hubs stopped using the tool after one week',
        },
        correct_answer: 'a',
        explanation_vi:
          'Kiểm toán viên lưu ý tốc độ chưa đủ vì khoảng 12% phiếu đóng vẫn thiếu nhãn nguyên nhân gốc phục vụ dự báo quý.',
      },
      {
        id: 'q22',
        section: 'reading_single',
        cefr: 'C1',
        subskill: 'reading_inference',
        passage_id: 'p_single_2',
        prompt: `Why is the product lead adding a mandatory two-field verification prompt before January in Digest ${shortTag}?`,
        options: {
          a: 'To ensure closed tickets consistently capture data needed for quarterly forecasting',
          b: 'To eliminate structured ticket forms across regional hubs',
          c: 'To allow reviewers to close tickets without root-cause tags',
          d: 'To shift exception tracking back to informal chat groups',
        },
        correct_answer: 'a',
        explanation_vi:
          'Hai trường xác nhận bắt buộc nhằm khắc phục tình trạng thiếu nhãn nguyên nhân gốc trước khi mở rộng vào tháng Giêng.',
      },

      // Part 4a: reading_double (4 items: B1, B2, B2, C1, referencing p_double_a)
      {
        id: 'q23',
        section: 'reading_double',
        cefr: 'B1',
        subskill: 'cross_doc_detail',
        passage_id: 'p_double_a',
        prompt: `Based on both Forum ${shortTag} documents, where will Daniel Sato lead Session 1 at 09:00 on Friday?`,
        options: {
          a: 'Riverview Auditorium on Floor 2',
          b: 'Harbor Conference Hall Room 4B',
          c: 'The regional supplier warehouse',
          d: 'Training Annex Room 1A',
        },
        correct_answer: 'a',
        explanation_vi:
          'Văn bản A ghi phòng 4B, nhưng email cập nhật ở Văn bản B thông báo chuyển cả hai phiên sang Hội trường Riverview tầng 2.',
      },
      {
        id: 'q24',
        section: 'reading_double',
        cefr: 'B2',
        subskill: 'cross_doc_change',
        passage_id: 'p_double_a',
        prompt: `Which detail from the original Forum ${shortTag} schedule was explicitly canceled in the follow-up email?`,
        options: {
          a: 'Distributing printed briefing packs at 08:30 registration',
          b: 'Holding Session 2 from 10:30 to 11:45',
          c: 'Allowing remote branches to join via broadcast link',
          d: 'Inviting partner account managers to the live Q&A',
        },
        correct_answer: 'a',
        explanation_vi:
          'Văn bản A nêu phát tài liệu in lúc 08:30, còn Văn bản B hủy phát bản giấy và yêu cầu tải PDF trước 08:45.',
      },
      {
        id: 'q25',
        section: 'reading_double',
        cefr: 'B2',
        subskill: 'cross_doc_synthesis',
        passage_id: 'p_double_a',
        prompt: `What should an in-person attendee do before 08:45 on Friday according to both Forum ${shortTag} texts?`,
        options: {
          a: 'Download the annotated PDF from the internal portal and head to Floor 2',
          b: 'Wait outside Room 4B until noon for printed packs',
          c: 'Request a brand-new remote broadcast URL from Daniel Sato',
          d: 'Reschedule Session 1 to Friday afternoon',
        },
        correct_answer: 'a',
        explanation_vi:
          'Kết hợp hai văn bản: người tham dự cần tải PDF trước 08:45 và tới Hội trường Riverview ở tầng 2 cho phiên 09:00.',
      },
      {
        id: 'q26',
        section: 'reading_double',
        cefr: 'C1',
        subskill: 'cross_doc_inference',
        passage_id: 'p_double_a',
        prompt: `What can be inferred from both Forum ${shortTag} documents about the checklist revision?`,
        options: {
          a: 'It happened late enough that printing updated paper packs on time was no longer practical',
          b: 'It forced organizers to cancel the remote broadcast for branch offices',
          c: 'It delayed the start time of Session 2 until Friday afternoon',
          d: 'It replaced Daniel Sato with an external facility technician',
        },
        correct_answer: 'a',
        explanation_vi:
          'Email nêu lý do bỏ bản in là "to avoid printing delays after last night\'s checklist revision", suy ra bản sửa diễn ra sát giờ.',
      },

      // Part 4b: pragmatics (4 items: A2, B1, B2, C1)
      {
        id: 'q27',
        section: 'pragmatics',
        cefr: 'A2',
        subskill: 'pragmatics_clarification',
        context_line: `Colleague (${shortTag}): "Could you walk me through the updated schedule for ${domain}?"`,
        prompt: 'Which reply is the most natural and helpful?',
        options: {
          a: 'Sure, let me highlight the three main milestones first and then answer your questions.',
          b: 'Yes, I walked outside the lobby ten minutes ago.',
          c: 'No, there are fifty-two weeks in a calendar year.',
          d: 'Thank you for lending me your umbrella yesterday.',
        },
        correct_answer: 'a',
        explanation_vi:
          '"Walk someone through" nghĩa là giải thích từng bước; phương án A đáp lại trực tiếp và hữu ích nhất.',
      },
      {
        id: 'q28',
        section: 'pragmatics',
        cefr: 'B1',
        subskill: 'pragmatics_deescalation',
        context_line: `Partner (${shortTag}): "We are worried that ${situation} could push back Friday's sign-off."`,
        prompt: 'How should you respond professionally to keep collaboration constructive?',
        options: {
          a: 'I understand the concern—let us prioritize the critical checks today so Friday stays realistic.',
          b: 'You should stop emailing us whenever timelines change.',
          c: 'That issue belongs solely to your regional office, not ours.',
          d: 'Let us skip verification altogether until next quarter.',
        },
        correct_answer: 'a',
        explanation_vi:
          'Câu trả lời thừa nhận mối lo ngại và đề xuất bước ưu tiên rõ ràng để giữ tiến độ hợp tác.',
      },
      {
        id: 'q29',
        section: 'pragmatics',
        cefr: 'B2',
        subskill: 'pragmatics_nuance',
        context_line: `Director (${shortTag}): "Before we lock in ${domain} priorities, what trade-off should we keep in mind?"`,
        prompt: 'Which response conveys a balanced executive-level trade-off clearly?',
        options: {
          a: 'Compressing the rollout saves a week, though we should keep a two-day buffer for quality checks.',
          b: 'There are never any trade-offs when teams work hard enough.',
          c: 'I forgot to open the folder you shared last month.',
          d: 'Maybe the weather forecast will tell us what to prioritize.',
        },
        correct_answer: 'a',
        explanation_vi:
          'Phương án A cân bằng chính xác giữa lợi ích rút ngắn thời gian và yêu cầu dự phòng kiểm định chất lượng.',
      },
      {
        id: 'q30',
        section: 'pragmatics',
        cefr: 'C1',
        subskill: 'pragmatics_diplomacy',
        context_line: `Executive Sponsor (${shortTag}): "Why did we delay the full rollout if the pilot turnaround dropped to nineteen hours?"`,
        prompt: 'Which reply addresses the concern tactfully while defending data quality?',
        options: {
          a: 'The speed gain is encouraging, yet closing the missing root-cause tags now prevents costly forecasting errors after launch.',
          b: 'Because you clearly did not read the second paragraph of our digest.',
          c: 'Nineteen hours is meaningless so we should abandon the whole pilot.',
          d: 'We simply prefer waiting until January regardless of what the metrics show.',
        },
        correct_answer: 'a',
        explanation_vi:
          'Phản hồi khéo léo ghi nhận kết quả tích cực của thử nghiệm rồi giải thích trực diện lợi ích quản trị rủi ro khi bổ sung dữ liệu còn thiếu.',
      },
    ],
    writing_tasks: [
      {
        id: 'task1',
        weight: 0.4,
        title_vi: `Task 1 · Phản hồi tình huống (${params.themeSeed.labelVi} · #${shortTag})`,
        scenario_context_vi: `Bạn đang phối hợp xử lý tình huống ${params.themeSeed.labelVi} và cần gửi email hoặc tin nhắn công việc ngắn cho đồng nghiệp hoặc đối tác.`,
        prompt_en: `Write a concise 50–120 word English email or workplace message (scenario ${shortTag}) about ${domain} regarding ${situation}. State the current status, explain one priority adjustment, and confirm the next deadline.`,
        instruction_vi:
          'Viết 50–120 từ tiếng Anh theo đúng ngữ cảnh công việc, nêu rõ thông tin chính và đề xuất bước tiếp theo.',
        min_words: 50,
        max_words: 120,
        rubric_focus: [
          'Nêu đủ bối cảnh, thay đổi ưu tiên và mốc thời gian tiếp theo',
          'Văn phong rõ ràng, lịch sự và mạch lạc',
          'Từ vựng và ngữ pháp chính xác trong ngữ cảnh thực tế',
        ],
      },
      {
        id: 'task2',
        weight: 0.6,
        title_vi: `Task 2 · Nêu quan điểm và lập luận (#${shortTag})`,
        scenario_context_vi: `Từ chủ đề ${params.themeSeed.labelVi}, hãy trình bày quan điểm cá nhân về cách cân bằng giữa tốc độ triển khai và độ chính xác kiểm định.`,
        prompt_en: `Write a 100–220 word English paragraph (topic ${shortTag}) discussing whether teams handling ${domain} should prioritize faster delivery or stricter quality verification when ${situation}. State a clear position, support it with two concrete reasons or examples, and briefly acknowledge one counterargument.`,
        instruction_vi:
          'Viết 100–220 từ tiếng Anh nêu rõ quan điểm, ít nhất 2 lập luận có dẫn chứng cụ thể và câu kết chặt chẽ.',
        min_words: 100,
        max_words: 220,
        rubric_focus: [
          'Lập trường rõ ràng, bám sát yêu cầu đánh đổi của đề bài',
          'Liên kết ý chặt chẽ bằng từ nối hợp lý',
          'Đa dạng cấu trúc câu và từ vựng chính xác',
        ],
      },
    ],
    speaking_prompt: `Explain to a colleague in 45–60 seconds how you would handle ${situation} in a ${domain} project (${shortTag}). Mention one priority and your immediate next step.`,
  };

  const validated = validateGeneratedAiExamV2(raw, {
    generationId: params.generationId,
    generatedAt: params.generatedAt,
    provenance: 'fixture',
    provider: 'deterministic_fixture',
    model: 'fixture-ai-placement-v2',
    themeKey: params.themeSeed.key,
    targetGoal: params.answers?.goal ?? 'explore',
  });
  if (!validated.ok) {
    throw new Error(`Invalid fixture v2 AI exam: ${validated.reason}`);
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
              note_vi: 'Bám sát bối cảnh yêu cầu và nêu được hướng xử lý chính.',
            },
            coherence: {
              score: 70,
              note_vi: 'Các câu liên kết ý cơ bản; nên thêm từ nối chỉ nguyên nhân – kết quả.',
            },
            lexical_resource: {
              score: 68,
              note_vi: 'Từ vựng diễn đạt rõ ý; cần mở rộng thêm cụm động từ theo chủ đề.',
            },
            grammar_accuracy: {
              score: 72,
              note_vi: 'Cấu trúc câu tương đối ổn định, cần rà soát thì động từ và mạo từ.',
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
      `Đạt ${objective.total_correct}/${objective.total_questions} câu trắc nghiệm (${objective.total_percent}%).`,
    ],
    priority_gaps_vi: [
      'Củng cố độ chính xác ngữ pháp nâng cao và phản xạ diễn đạt trong ngữ cảnh thực tế.',
    ],
    overall_feedback_vi: `Kết quả bài kiểm tra đầu vào cho thấy trình độ sơ bộ của bạn là ${objective.objective_band} (${objective.total_correct}/${objective.total_questions} câu trắc nghiệm).`,
  };
}

export function buildFixtureAiGradingV2(
  objective: AiObjectiveScoringSummary,
  drafts: { task1: string; task2: string },
): RawAiGradingOutputV2 {
  const w1 = countEnglishWords(drafts.task1);
  const w2 = countEnglishWords(drafts.task2);

  const buildTask = (words: number, baseOffset: number): RawAiWritingTaskGrading | null => {
    if (words < 15) return null;
    const score = Math.min(86, Math.max(52, baseOffset + Math.min(28, Math.floor(words / 3))));
    return {
      score,
      cefr: scoreToWritingCefr(score),
      criteria: {
        task_achievement: {
          score: Math.min(90, score + 2),
          note_vi: 'Đáp ứng đúng trọng tâm yêu cầu và nêu rõ hướng xử lý.',
        },
        coherence: {
          score,
          note_vi: 'Bố cục rõ ý; có thể tăng độ mượt khi chuyển giữa các luận điểm.',
        },
        lexical_resource: {
          score: Math.max(45, score - 2),
          note_vi: 'Từ vựng phù hợp bối cảnh, nên mở rộng thêm cụm collocation chính xác.',
        },
        grammar_accuracy: {
          score,
          note_vi: 'Kiểm soát tốt cấu trúc câu cơ bản, cần chú ý mệnh đề phụ và thì động từ.',
        },
      },
      feedback_vi:
        'Bài viết rõ thông điệp và bám sát tình huống. Cần mở rộng thêm chi tiết cụ thể và đa dạng cấu trúc câu phức.',
    };
  };

  const task1Eval = buildTask(w1, 56);
  const task2Eval = buildTask(w2, 54);
  const corrections: RawAiGradingOutputV2['corrections'] = [];
  if (task1Eval) {
    corrections.push({
      task_id: 'task1',
      original: 'will send the checklist',
      improved: 'will circulate the finalized checklist',
      reason_vi: 'Dùng động từ cụ thể hơn trong văn phong email công việc.',
    });
  }
  if (task2Eval) {
    corrections.push({
      task_id: 'task2',
      original: 'helps teams',
      improved: 'enables cross-functional teams to',
      reason_vi: 'Diễn đạt rõ đối tượng và tăng độ chính xác học thuật cho đoạn lập luận.',
    });
  }

  return {
    task1_evaluation: task1Eval,
    task2_evaluation: task2Eval,
    corrections,
    overall_writing_feedback_vi:
      task1Eval && task2Eval
        ? 'Cả hai bài Viết truyền đạt được ý chính; cần tăng độ cụ thể ở lập luận và đa dạng từ nối.'
        : task1Eval || task2Eval
          ? 'Bài viết đã làm đáp ứng yêu cầu cơ bản; nên hoàn thiện thêm bài còn lại khi luyện tập.'
          : 'Chưa đủ dữ liệu phần Viết để chấm 4 tiêu chí.',
    overall_cefr: objective.objective_band,
    strengths_vi: [
      `Đạt ${objective.total_correct}/${objective.total_questions} câu trắc nghiệm (${objective.total_percent}%).`,
    ],
    priority_gaps_vi: [
      'Củng cố đọc hiểu đối chiếu nhiều văn bản và độ chính xác cấu trúc câu ở mức B2–C1.',
    ],
    overall_feedback_vi: `Kết quả bài kiểm tra đầu vào ghi nhận trình độ sơ bộ ${objective.objective_band} (${objective.total_correct}/${objective.total_questions} câu trắc nghiệm). Giáo viên sẽ xác nhận thêm kỹ năng Nói trong buổi 1-1.`,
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
      ? `, phần Viết đạt ${evaluation.writing.score}/100`
      : '';
  const summaryNote = `Bài kiểm tra đầu vào ước lượng trình độ sơ bộ ${evaluation.indicative_band} (${evaluation.total_correct}/${evaluation.total_questions} câu trắc nghiệm${writingPart}).`;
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
