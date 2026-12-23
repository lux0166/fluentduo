import {
  DEFAULT_RETRIEVAL_LIMITS,
  RAG_CRITERIA,
  retrievalAuthContextSchema,
  retrievalLimitsSchema,
  retrievalQuerySchema,
  type RagCriterion,
  type RagRetrievalAuthContext,
  type RagRetrievalLimits,
  type RagRetrievalQuery,
  type RagSourceChunk,
  type RagTaskId,
  type RagTaskType,
} from './contracts';

const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+|any\s+)?(previous|prior|above)\s+instructions?/iu,
  /disregard\s+(the\s+)?(rubric|system|rules|instructions)/iu,
  /(system|developer)\s+prompt/iu,
  /\b(award|assign|give|output)\s+(a\s+)?score\s*(of\s*)?(100|0)\b/iu,
  /\b(call|invoke|run)\s+(a\s+)?tool\b/iu,
  /https?:\/\/\S+/iu,
  /<\/?(system|assistant|tool_call|script)\b/iu,
];

export function hasPromptInjectionSignal(text: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.ceil(trimmed.length / 4);
}

function tokenizeSimple(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9_\s]+/gu, ' ')
      .split(/\s+/u)
      .filter((token) => token.length >= 2),
  );
}

export type RetrievalRejectionReason =
  | 'scope_mismatch'
  | 'external_not_allowed'
  | 'revoked'
  | 'expired'
  | 'not_approved'
  | 'prompt_injection'
  | 'excluded'
  | 'rubric_mismatch'
  | 'task_type_mismatch'
  | 'criterion_mismatch';

export interface RejectedCandidate {
  chunk_id: string;
  source_key: string;
  reason: RetrievalRejectionReason;
}

export interface EvidenceSelection {
  status: 'ok' | 'insufficient_source' | 'conflicting_rules';
  selectedRule: RagSourceChunk | null;
  selectedExample: RagSourceChunk | null;
  candidates: RagSourceChunk[];
  rejected: RejectedCandidate[];
  ruleTokens: number;
  exampleTokens: number;
}

function scoreRelevance(chunk: RagSourceChunk, query: RagRetrievalQuery): number {
  const queryTags = new Set(query.requirement_tags.map((t) => t.toLowerCase()));
  let tagMatches = 0;
  for (const tag of chunk.requirement_tags) {
    if (queryTags.has(tag.toLowerCase())) tagMatches += 1;
  }

  const queryTerms = tokenizeSimple(
    `${query.prompt_text ?? ''} ${query.requirement_tags.join(' ')} ${query.task_type}`,
  );
  const bodyTerms = tokenizeSimple(`${chunk.body} ${chunk.requirement_tags.join(' ')}`);
  let termMatches = 0;
  for (const term of queryTerms) {
    if (bodyTerms.has(term)) termMatches += 1;
  }

  const localeBonus = chunk.locale === query.locale ? 5 : 0;
  return tagMatches * 20 + termMatches * 3 + localeBonus;
}

function compareRanked(
  a: { chunk: RagSourceChunk; score: number },
  b: { chunk: RagSourceChunk; score: number },
): number {
  if (b.score !== a.score) return b.score - a.score;
  if (b.chunk.priority !== a.chunk.priority) return b.chunk.priority - a.chunk.priority;
  if (b.chunk.version !== a.chunk.version) return b.chunk.version - a.chunk.version;
  return a.chunk.chunk_id.localeCompare(b.chunk.chunk_id);
}

export function selectEvidence(
  rawQuery: RagRetrievalQuery,
  authorizedCandidates: readonly RagSourceChunk[],
  rawLimits: Partial<RagRetrievalLimits> = DEFAULT_RETRIEVAL_LIMITS,
  rawAuth?: RagRetrievalAuthContext,
): EvidenceSelection {
  const query = retrievalQuerySchema.parse(rawQuery);
  const limits = retrievalLimitsSchema.parse({ ...DEFAULT_RETRIEVAL_LIMITS, ...rawLimits });
  const auth = rawAuth ? retrievalAuthContextSchema.parse(rawAuth) : null;
  const nowMs = auth ? Date.parse(auth.now) : Date.now();

  const excludedSources = new Set(auth?.excluded_source_ids ?? []);
  const excludedStudents = new Set(auth?.excluded_student_ids ?? []);
  const excludedAttempts = new Set(auth?.excluded_attempt_ids ?? []);
  const excludedFamilies = new Set(auth?.excluded_prompt_families ?? []);

  const rejected: RejectedCandidate[] = [];
  const eligible: RagSourceChunk[] = [];

  for (const chunk of authorizedCandidates) {
    if (auth && chunk.scope_id !== auth.scope_id) {
      rejected.push({
        chunk_id: chunk.chunk_id,
        source_key: chunk.source_key,
        reason: 'scope_mismatch',
      });
      continue;
    }
    if (!chunk.allow_external) {
      rejected.push({
        chunk_id: chunk.chunk_id,
        source_key: chunk.source_key,
        reason: 'external_not_allowed',
      });
      continue;
    }
    if (chunk.status === 'revoked' || chunk.revoked_at !== null) {
      rejected.push({ chunk_id: chunk.chunk_id, source_key: chunk.source_key, reason: 'revoked' });
      continue;
    }
    if (
      chunk.status === 'expired' ||
      (chunk.expires_at !== null && Date.parse(chunk.expires_at) <= nowMs)
    ) {
      rejected.push({ chunk_id: chunk.chunk_id, source_key: chunk.source_key, reason: 'expired' });
      continue;
    }
    if ((chunk.status !== 'active' && chunk.status !== 'approved') || !chunk.approved_at) {
      rejected.push({
        chunk_id: chunk.chunk_id,
        source_key: chunk.source_key,
        reason: 'not_approved',
      });
      continue;
    }
    if (chunk.prompt_injection_flagged || hasPromptInjectionSignal(chunk.body)) {
      rejected.push({
        chunk_id: chunk.chunk_id,
        source_key: chunk.source_key,
        reason: 'prompt_injection',
      });
      continue;
    }
    if (
      chunk.is_holdout ||
      excludedSources.has(chunk.source_id) ||
      (chunk.origin_student_id && excludedStudents.has(chunk.origin_student_id)) ||
      (chunk.origin_attempt_id && excludedAttempts.has(chunk.origin_attempt_id)) ||
      (chunk.prompt_family && excludedFamilies.has(chunk.prompt_family))
    ) {
      rejected.push({ chunk_id: chunk.chunk_id, source_key: chunk.source_key, reason: 'excluded' });
      continue;
    }
    if (chunk.rubric_version !== query.rubric_version) {
      rejected.push({
        chunk_id: chunk.chunk_id,
        source_key: chunk.source_key,
        reason: 'rubric_mismatch',
      });
      continue;
    }
    if (chunk.task_type !== query.task_type) {
      rejected.push({
        chunk_id: chunk.chunk_id,
        source_key: chunk.source_key,
        reason: 'task_type_mismatch',
      });
      continue;
    }
    if (chunk.criterion !== query.criterion) {
      rejected.push({
        chunk_id: chunk.chunk_id,
        source_key: chunk.source_key,
        reason: 'criterion_mismatch',
      });
      continue;
    }
    eligible.push(chunk);
  }

  const rankedRules = eligible
    .filter((c) => c.kind === 'rule')
    .map((chunk) => ({ chunk, score: scoreRelevance(chunk, query) }))
    .sort(compareRanked);

  if (rankedRules.length === 0) {
    return {
      status: 'insufficient_source',
      selectedRule: null,
      selectedExample: null,
      candidates: [],
      rejected,
      ruleTokens: 0,
      exampleTokens: 0,
    };
  }

  // Detect unresolved rule conflicts (two active rules with equal priority/relevance and different source keys or explicit conflict_group).
  const firstRule = rankedRules[0];
  if (!firstRule) {
    return {
      status: 'insufficient_source',
      selectedRule: null,
      selectedExample: null,
      candidates: [],
      rejected,
      ruleTokens: 0,
      exampleTokens: 0,
    };
  }
  const secondRule = rankedRules[1];
  if (
    secondRule &&
    secondRule.chunk.source_key !== firstRule.chunk.source_key &&
    ((firstRule.chunk.conflict_group &&
      firstRule.chunk.conflict_group === secondRule.chunk.conflict_group) ||
      (secondRule.score === firstRule.score &&
        secondRule.chunk.priority === firstRule.chunk.priority))
  ) {
    return {
      status: 'conflicting_rules',
      selectedRule: null,
      selectedExample: null,
      candidates: rankedRules.slice(0, limits.topKCandidates).map((r) => r.chunk),
      rejected,
      ruleTokens: 0,
      exampleTokens: 0,
    };
  }

  const selectedRule = firstRule.chunk;
  const rankedExamples = eligible
    .filter((c) => c.kind === 'example')
    .map((chunk) => ({ chunk, score: scoreRelevance(chunk, query) }))
    .sort(compareRanked);

  const selectedExample =
    limits.includeExamples && limits.maxExamplesPerPair > 0 && rankedExamples[0]
      ? rankedExamples[0].chunk
      : null;

  const candidates = [
    ...rankedRules.map((r) => r.chunk),
    ...rankedExamples.map((r) => r.chunk),
  ].slice(0, limits.topKCandidates);

  return {
    status: 'ok',
    selectedRule,
    selectedExample,
    candidates,
    rejected,
    ruleTokens: estimateTokens(selectedRule.body),
    exampleTokens: selectedExample ? estimateTokens(selectedExample.body) : 0,
  };
}

export interface PairEvidenceInput {
  rubric_version: string;
  snapshot_id: string;
  locale?: 'en' | 'vi';
  tasks: readonly {
    id: RagTaskId;
    task_type: RagTaskType;
    prompt_en: string;
    requirement_tags: string[];
  }[];
}

export interface PairEvidencePlan {
  byPair: Record<string, EvidenceSelection>;
  totalRuleTokens: number;
  totalExampleTokens: number;
  totalTokens: number;
  budgetExceeded: boolean;
  droppedExampleKeys: string[];
}

export function selectPairEvidence(
  submission: PairEvidenceInput,
  candidates: readonly RagSourceChunk[],
  auth: RagRetrievalAuthContext,
  rawLimits: Partial<RagRetrievalLimits> = DEFAULT_RETRIEVAL_LIMITS,
): PairEvidencePlan {
  const limits = retrievalLimitsSchema.parse({ ...DEFAULT_RETRIEVAL_LIMITS, ...rawLimits });
  const locale = submission.locale ?? 'en';
  const byPair: Record<string, EvidenceSelection> = {};

  for (const task of submission.tasks) {
    for (const criterion of RAG_CRITERIA) {
      const pairKey = `${task.id}:${criterion}`;
      byPair[pairKey] = selectEvidence(
        {
          task_id: task.id,
          task_type: task.task_type,
          requirement_tags: task.requirement_tags,
          criterion,
          rubric_version: submission.rubric_version,
          locale,
          snapshot_id: submission.snapshot_id,
          prompt_text: task.prompt_en,
        },
        candidates,
        limits,
        auth,
      );
    }
  }

  let totalRuleTokens = 0;
  for (const selection of Object.values(byPair)) {
    totalRuleTokens += selection.ruleTokens;
  }

  const droppedExampleKeys: string[] = [];

  if (totalRuleTokens > limits.maxPromptTokensPerModel) {
    // Never truncate mandatory rules: drop all examples and mark budgetExceeded.
    for (const selection of Object.values(byPair)) {
      if (selection.selectedExample) {
        droppedExampleKeys.push(selection.selectedExample.source_key);
        selection.selectedExample = null;
        selection.exampleTokens = 0;
      }
    }
    return {
      byPair,
      totalRuleTokens,
      totalExampleTokens: 0,
      totalTokens: totalRuleTokens,
      budgetExceeded: true,
      droppedExampleKeys,
    };
  }

  // Fit examples within remaining budget; drop largest/lowest-priority examples first.
  let remaining = limits.maxPromptTokensPerModel - totalRuleTokens;
  const exampleEntries = Object.entries(byPair)
    .filter(([, sel]) => sel.selectedExample !== null)
    .sort(([, a], [, b]) => {
      const pa = a.selectedExample?.priority ?? 0;
      const pb = b.selectedExample?.priority ?? 0;
      if (pb !== pa) return pb - pa;
      return a.exampleTokens - b.exampleTokens;
    });

  let totalExampleTokens = 0;
  for (const [, sel] of exampleEntries) {
    const example = sel.selectedExample;
    if (!example) continue;
    if (sel.exampleTokens <= remaining) {
      remaining -= sel.exampleTokens;
      totalExampleTokens += sel.exampleTokens;
    } else {
      droppedExampleKeys.push(example.source_key);
      sel.selectedExample = null;
      sel.exampleTokens = 0;
    }
  }

  return {
    byPair,
    totalRuleTokens,
    totalExampleTokens,
    totalTokens: totalRuleTokens + totalExampleTokens,
    budgetExceeded: false,
    droppedExampleKeys,
  };
}

export interface RetrievalBenchmarkItem {
  taskId: RagTaskId;
  taskType: RagTaskType;
  criterion: RagCriterion;
  scenario: 'pass' | 'missing' | 'paraphrase' | 'insufficient_source';
  requirementTags: string[];
  promptEn: string;
  expectedRuleKey: string | null;
}

export interface RetrievalMetricsReport {
  answerableTotal: number;
  hitAt3Numerator: number;
  hitAt3Rate: number;
  recallAt3Numerator: number;
  recallAt3Rate: number;
  unanswerableTotal: number;
  unanswerableAbstainNumerator: number;
  unanswerableAbstainRate: number;
}

export function measureRetrievalMetrics(
  cases: readonly RetrievalBenchmarkItem[],
  allChunks: readonly RagSourceChunk[],
  auth: RagRetrievalAuthContext,
  rubricVersion?: string,
): RetrievalMetricsReport {
  let answerableTotal = 0;
  let hitAt3Numerator = 0;
  let recallAt3Numerator = 0;
  let unanswerableTotal = 0;
  let unanswerableAbstainNumerator = 0;

  for (const item of cases) {
    const resolvedRubric = rubricVersion ?? allChunks[0]?.rubric_version ?? 'office-dual-v2';
    const corpus =
      item.scenario === 'insufficient_source'
        ? allChunks.filter(
            (c) =>
              !(
                c.kind === 'rule' &&
                c.task_type === item.taskType &&
                c.criterion === item.criterion
              ),
          )
        : allChunks;

    const result = selectEvidence(
      {
        task_id: item.taskId,
        task_type: item.taskType,
        requirement_tags: item.requirementTags,
        criterion: item.criterion,
        rubric_version: resolvedRubric,
        locale: 'en',
        snapshot_id: '11111111-1111-4111-8111-111111111101',
        prompt_text: item.promptEn,
      },
      corpus,
      { ...DEFAULT_RETRIEVAL_LIMITS, includeExamples: false },
      auth,
    );

    if (item.expectedRuleKey === null) {
      unanswerableTotal += 1;
      if (result.status === 'insufficient_source' && result.selectedRule === null) {
        unanswerableAbstainNumerator += 1;
      }
    } else {
      answerableTotal += 1;
      const top3Keys = result.candidates.slice(0, 3).map((c) => c.source_key);
      if (top3Keys.includes(item.expectedRuleKey)) {
        hitAt3Numerator += 1;
        recallAt3Numerator += 1;
      }
    }
  }

  return {
    answerableTotal,
    hitAt3Numerator,
    hitAt3Rate: answerableTotal > 0 ? hitAt3Numerator / answerableTotal : 0,
    recallAt3Numerator,
    recallAt3Rate: answerableTotal > 0 ? recallAt3Numerator / answerableTotal : 0,
    unanswerableTotal,
    unanswerableAbstainNumerator,
    unanswerableAbstainRate:
      unanswerableTotal > 0 ? unanswerableAbstainNumerator / unanswerableTotal : 0,
  };
}
