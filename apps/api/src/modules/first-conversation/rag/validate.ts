import {
  rawRagRatingSchema,
  validatedRagRatingSchema,
  type RagAbstainCode,
  type RagCriterion,
  type RagSourceChunk,
  type RagTaskId,
  type ValidatedRagRating,
} from './contracts';
import { hasPromptInjectionSignal } from './retrieve';

export interface ValidateRatingOptions {
  allowNoChunks?: boolean;
}

export interface ValidateRatingResult {
  ok: boolean;
  abstainCode: RagAbstainCode | null;
  rejectedReasons: string[];
  rating: ValidatedRagRating;
}

function buildAbstainRating(
  taskId: RagTaskId,
  criterion: RagCriterion,
  abstainCode: RagAbstainCode,
  reason: string,
): ValidatedRagRating {
  return validatedRagRatingSchema.parse({
    task_id: taskId,
    criterion,
    score: null,
    sentence_ids: [],
    chunk_ids: [],
    evidence_kind: 'abstain',
    full_text_checked: true,
    reason,
    sufficient_evidence: false,
    abstain_code: abstainCode,
    quotes: [],
    citations: [],
  });
}

export function validateRating(
  raw: unknown,
  sentenceMap: ReadonlyMap<number, string>,
  allowedChunks: ReadonlyMap<string, RagSourceChunk>,
  expectedCriterion: RagCriterion,
  expectedTaskId: RagTaskId = 'task1',
  options?: ValidateRatingOptions,
): ValidateRatingResult {
  const allowNoChunks = options?.allowNoChunks ?? false;
  const parsed = rawRagRatingSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      abstainCode: 'schema_invalid',
      rejectedReasons: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      rating: buildAbstainRating(
        expectedTaskId,
        expectedCriterion,
        'schema_invalid',
        'Đầu ra đánh giá không khớp lược đồ bắt buộc.',
      ),
    };
  }

  const data = parsed.data;
  const rejectedReasons: string[] = [];

  if (data.task_id !== expectedTaskId) {
    rejectedReasons.push(`task_id mismatch: expected ${expectedTaskId}, got ${data.task_id}`);
  }
  if (data.criterion !== expectedCriterion) {
    rejectedReasons.push(
      `criterion mismatch: expected ${expectedCriterion}, got ${data.criterion}`,
    );
  }

  if (rejectedReasons.length > 0) {
    return {
      ok: false,
      abstainCode: 'invalid_citation',
      rejectedReasons,
      rating: buildAbstainRating(
        expectedTaskId,
        expectedCriterion,
        'invalid_citation',
        'Dẫn chứng không khớp bài hoặc tiêu chí yêu cầu.',
      ),
    };
  }

  // Explicit abstain / insufficient evidence must keep score strictly null (never 0).
  if (!data.sufficient_evidence || data.abstain_code !== null || data.evidence_kind === 'abstain') {
    const code = data.abstain_code ?? 'model_abstain';
    return {
      ok: true,
      abstainCode: code,
      rejectedReasons: [],
      rating: buildAbstainRating(expectedTaskId, expectedCriterion, code, data.reason),
    };
  }

  if (data.score === null) {
    return {
      ok: false,
      abstainCode: 'schema_invalid',
      rejectedReasons: ['score is null while sufficient_evidence=true'],
      rating: buildAbstainRating(
        expectedTaskId,
        expectedCriterion,
        'schema_invalid',
        'Thiếu điểm số cho đánh giá đủ căn cứ.',
      ),
    };
  }

  // Validate chunk citations against server-authorized allowedChunks for this exact criterion.
  const seenChunks = new Set<string>();
  const citations: ValidatedRagRating['citations'] = [];
  let hasRuleCitation = false;

  for (const chunkId of data.chunk_ids) {
    if (seenChunks.has(chunkId)) {
      rejectedReasons.push(`duplicate chunk_id ${chunkId}`);
      continue;
    }
    seenChunks.add(chunkId);
    const chunk = allowedChunks.get(chunkId);
    if (!chunk) {
      rejectedReasons.push(`chunk_id ${chunkId} not in allowed sent set`);
      continue;
    }
    if (chunk.criterion !== expectedCriterion) {
      rejectedReasons.push(
        `chunk_id ${chunkId} criterion ${chunk.criterion} != ${expectedCriterion}`,
      );
      continue;
    }
    if (
      chunk.status === 'revoked' ||
      chunk.revoked_at !== null ||
      !chunk.allow_external ||
      chunk.prompt_injection_flagged ||
      hasPromptInjectionSignal(chunk.body)
    ) {
      rejectedReasons.push(`chunk_id ${chunkId} is no longer authorized`);
      continue;
    }
    if (chunk.kind === 'rule') hasRuleCitation = true;
    citations.push({
      chunk_id: chunk.chunk_id,
      source_id: chunk.source_id,
      source_key: chunk.source_key,
      version: chunk.version,
      kind: chunk.kind,
    });
  }

  if (!allowNoChunks && !hasRuleCitation) {
    rejectedReasons.push('missing mandatory rule chunk citation');
  }

  // Validate sentence IDs strictly against this task's sentenceMap and reconstruct quotes server-side.
  const seenSentences = new Set<number>();
  const quotes: ValidatedRagRating['quotes'] = [];

  for (const sid of data.sentence_ids) {
    if (seenSentences.has(sid)) {
      rejectedReasons.push(`duplicate sentence_id ${sid}`);
      continue;
    }
    seenSentences.add(sid);
    const text = sentenceMap.get(sid);
    if (!text) {
      rejectedReasons.push(`sentence_id ${sid} does not exist in ${expectedTaskId}`);
      continue;
    }
    if (text.includes('[REDACTED')) {
      rejectedReasons.push(`sentence_id ${sid} contains redacted content`);
      continue;
    }
    quotes.push({ sentence_id: sid, text });
  }

  if (data.evidence_kind === 'cited' && quotes.length === 0) {
    rejectedReasons.push('cited evidence requires at least one valid sentence_id');
  }
  if (data.evidence_kind === 'missing_requirement') {
    if (!data.full_text_checked) {
      rejectedReasons.push('missing_requirement requires full_text_checked=true');
    }
    if (data.sentence_ids.length > 0) {
      rejectedReasons.push('missing_requirement must not fabricate sentence citations');
    }
  }

  if (rejectedReasons.length > 0) {
    return {
      ok: false,
      abstainCode: 'invalid_citation',
      rejectedReasons,
      rating: buildAbstainRating(
        expectedTaskId,
        expectedCriterion,
        'invalid_citation',
        'Dẫn chứng câu hoặc tài liệu không hợp lệ đã bị máy chủ loại bỏ.',
      ),
    };
  }

  return {
    ok: true,
    abstainCode: null,
    rejectedReasons: [],
    rating: validatedRagRatingSchema.parse({
      ...data,
      quotes,
      citations,
    }),
  };
}
