import { Inject, Injectable } from '@nestjs/common';
import { Database, type SqlClient } from '../../../shared/database/database';
import {
  normalizeApprovedLicense,
  type ApprovedLicense,
} from '../../exams/content-validation.policy';
import { SKILLS, type Skill } from '../../learning/learning.public';
import {
  CEFR_BAND_RANK,
  adjacentCefrBands,
  learningContentIndexEntrySchema,
  retrievalQuerySchema,
  type LearningContentIndexEntry,
  type MissingContentSlot,
  type PceContentSourceKind,
  type RankedContentCandidate,
  type RetrievalBundle,
  type RetrievalQuery,
} from '../domain/pce.types';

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

const DEFAULT_SOURCE_KIND_SCORE: Readonly<Record<PceContentSourceKind, number>> = {
  exam_paper: 6,
  r2_asset: 5,
  teaching_resource: 4,
};

function licenseTrustScore(license: ApprovedLicense): number {
  switch (license) {
    case 'FluentDuo-Internal':
    case 'CC0-1.0':
    case 'Public-Domain':
    case 'MIT':
    case 'Apache-2.0':
      return 10;
    case 'CC-BY-4.0':
    case 'CC-BY-SA-4.0':
    case 'CC-BY-SA-3.0':
      return 8;
    case 'Custom-Permitted':
      return 6;
  }
}

function tokenizeTopicTerms(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s_-]/g, ' ')
        .split(/[\s_-]+/)
        .filter((token) => token.length >= 3 && !STOP_WORDS.has(token)),
    ),
  );
}

function normalizeExactTopic(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

function computeSlotTargets(
  skills: readonly Skill[],
  slotCounts: Partial<Record<Skill, number | undefined>> | undefined,
  maxItems: number | undefined,
): Partial<Record<Skill, number>> {
  const result: Partial<Record<Skill, number>> = {};
  if (slotCounts) {
    for (const skill of skills) {
      const count = slotCounts[skill];
      if (typeof count === 'number' && count > 0) {
        result[skill] = Math.floor(count);
      }
    }
    if (Object.keys(result).length > 0) {
      return result;
    }
  }

  const total = Math.max(skills.length, maxItems ?? Math.max(skills.length, 4));
  for (let i = 0; i < total; i += 1) {
    const skill = skills[i % skills.length];
    if (!skill) continue;
    result[skill] = (result[skill] ?? 0) + 1;
  }
  return result;
}

/**
 * Pure deterministic scorer implementing Retrieval-First ranking over indexed learning materials.
 * Filters strictly to `review_status === 'verified'`, approved open/internal licenses, and CEFR ±1 band;
 * ranks by CEFR proximity, skill overlap, topic overlap, R2 backing & source trust, license trust,
 * and unused recency; returns exact `missingSlots` so the AI Generator produces only the delta.
 */
export function rankContentCandidates(
  candidates: readonly LearningContentIndexEntry[],
  rawQuery: RetrievalQuery,
): RetrievalBundle {
  const query = retrievalQuerySchema.parse(rawQuery);
  const targetRank = CEFR_BAND_RANK[query.target_cefr];
  const targetSkills = Array.from(new Set(query.skills));
  const targetSkillSet = new Set<Skill>(targetSkills);
  const excludeIds = new Set(query.exclude_content_ids ?? []);
  const recentIds = new Set(query.recently_used_content_ids ?? []);
  const preferredKinds = new Set<PceContentSourceKind>(query.preferred_source_kinds ?? []);

  const queryTopicEntries = query.topics.map((topic) => ({
    raw: topic,
    exact: normalizeExactTopic(topic),
    tokens: tokenizeTopicTerms(topic),
  }));

  const slotTargets = computeSlotTargets(targetSkills, query.slot_counts, query.max_items);
  const requestedTotal = Object.values(slotTargets).reduce((sum, n) => sum + (n ?? 0), 0);

  const scored: RankedContentCandidate[] = [];

  for (const entry of candidates) {
    if (entry.review_status !== 'verified') continue;
    if (excludeIds.has(entry.id)) continue;
    if (query.require_r2_backed && !entry.r2_key) continue;

    const approvedLicense = normalizeApprovedLicense(entry.license);
    if (!approvedLicense) continue;

    const cefrDistance = Math.abs(CEFR_BAND_RANK[entry.cefr_level] - targetRank);
    if (cefrDistance > 1) continue;

    const matchedSkills = entry.skills.filter((skill) => targetSkillSet.has(skill));
    if (matchedSkills.length === 0) continue;

    // 1. CEFR proximity (max 35)
    const cefrScore = cefrDistance === 0 ? 35 : 18;

    // 2. Skill overlap (max 25)
    const skillScore = 18 + Math.min(7, (matchedSkills.length - 1) * 4);

    // 3. Topic overlap (max 30)
    const entryExactTopics = new Set(entry.topics.map((t) => normalizeExactTopic(t)));
    const entrySearchTokens = new Set([
      ...tokenizeTopicTerms(entry.title),
      ...(entry.summary ? tokenizeTopicTerms(entry.summary) : []),
      ...entry.topics.flatMap((t) => tokenizeTopicTerms(t)),
    ]);

    let topicScore = 0;
    const matchedTopics: string[] = [];
    for (const qTopic of queryTopicEntries) {
      if (qTopic.exact && entryExactTopics.has(qTopic.exact)) {
        topicScore += 12;
        matchedTopics.push(qTopic.raw);
      } else if (qTopic.tokens.some((tok) => entrySearchTokens.has(tok))) {
        topicScore += 6;
        matchedTopics.push(qTopic.raw);
      }
    }
    topicScore = Math.min(30, topicScore);

    // 4. R2 backing + source kind priority (max 20)
    const r2Score = entry.r2_key ? 12 : 0;
    const sourceKindScore =
      preferredKinds.size > 0 && preferredKinds.has(entry.source_kind)
        ? 8
        : DEFAULT_SOURCE_KIND_SCORE[entry.source_kind];

    // 5. License trust (max 10)
    const licenseScore = licenseTrustScore(approvedLicense);

    // 6. Unused recency penalty
    const isRecentlyUsed = recentIds.has(entry.id);
    const recencyPenalty = isRecentlyUsed ? -25 : 0;

    const totalScore =
      cefrScore +
      skillScore +
      topicScore +
      r2Score +
      sourceKindScore +
      licenseScore +
      recencyPenalty;

    scored.push({
      entry,
      score: totalScore,
      matched_skills: matchedSkills,
      matched_topics: matchedTopics,
      cefr_distance: cefrDistance,
      is_recently_used: isRecentlyUsed,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.cefr_distance !== b.cefr_distance) return a.cefr_distance - b.cefr_distance;
    const aHasR2 = a.entry.r2_key ? 1 : 0;
    const bHasR2 = b.entry.r2_key ? 1 : 0;
    if (bHasR2 !== aHasR2) return bHasR2 - aHasR2;
    return a.entry.id.localeCompare(b.entry.id);
  });

  const selectedIds = new Set<string>();
  const retrieved: RankedContentCandidate[] = [];
  const missingSlots: MissingContentSlot[] = [];

  for (const skill of targetSkills) {
    const needed = slotTargets[skill] ?? 0;
    if (needed <= 0) continue;

    let picked = 0;
    for (const candidate of scored) {
      if (picked >= needed) break;
      if (selectedIds.has(candidate.entry.id)) continue;
      if (!candidate.matched_skills.includes(skill)) continue;

      selectedIds.add(candidate.entry.id);
      retrieved.push(candidate);
      picked += 1;
    }

    if (picked < needed) {
      missingSlots.push({
        skill,
        count: needed - picked,
        target_cefr: query.target_cefr,
        suggested_topics: [...query.topics],
      });
    }
  }

  retrieved.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));

  const missingTotal = missingSlots.reduce((sum, slot) => sum + slot.count, 0);
  const provenanceHint: RetrievalBundle['provenanceHint'] =
    retrieved.length > 0 && missingTotal === 0
      ? 'bank_only'
      : retrieved.length > 0 && missingTotal > 0
        ? 'hybrid'
        : 'ai_only';

  return {
    retrieved,
    missingSlots,
    missingTotal,
    requestedTotal,
    provenanceHint,
    sourceContentIds: retrieved.map((item) => item.entry.id),
  };
}

interface LearningContentIndexRow {
  id: string;
  source_kind: string;
  source_id: string | null;
  r2_key: string | null;
  mime_type: string;
  title: string;
  summary?: string | null;
  cefr_level: string;
  skills: string[] | null;
  topics: string[] | null;
  license: string;
  source_metadata: Record<string, unknown> | null;
  validation_summary: Record<string, unknown> | null;
  review_status: string;
}

@Injectable()
export class LearningMaterialRetrieverService {
  constructor(@Inject(Database) private readonly db: SqlClient) {}

  async retrieveForObjective(
    rawQuery: RetrievalQuery,
    sql: SqlClient = this.db,
  ): Promise<RetrievalBundle> {
    const query = retrievalQuerySchema.parse(rawQuery);
    const allowedBands = adjacentCefrBands(query.target_cefr, 1);
    const targetSkills = query.skills.length > 0 ? Array.from(new Set(query.skills)) : [...SKILLS];
    const requestedTotal: number = query.slot_counts
      ? Object.values(query.slot_counts).reduce<number>((sum, n) => sum + (n ?? 0), 0)
      : (query.max_items ?? Math.max(targetSkills.length, 4));
    const fetchLimit = Math.max(80, Math.min(250, requestedTotal * 20));

    const { rows } = await sql.query<LearningContentIndexRow>(
      `SELECT id, source_kind, source_id, r2_key, mime_type, title,
              COALESCE(summary, '') AS summary,
              cefr_level, skills, topics, license,
              COALESCE(source_metadata, '{}'::jsonb) AS source_metadata,
              validation_summary, review_status
       FROM learning_content_index
       WHERE review_status = 'verified'
         AND cefr_level = ANY($1::text[])
         AND skills && $2::text[]
       ORDER BY
         CASE WHEN cefr_level = $4 THEN 0 ELSE 1 END ASC,
         CASE WHEN r2_key IS NOT NULL THEN 0 ELSE 1 END ASC,
         updated_at DESC,
         id ASC
       LIMIT $3`,
      [allowedBands, targetSkills, fetchLimit, query.target_cefr],
    );

    const candidates: LearningContentIndexEntry[] = [];
    for (const row of rows) {
      const parsed = learningContentIndexEntrySchema.safeParse({
        id: row.id,
        source_kind: row.source_kind,
        source_id: row.source_id,
        r2_key: row.r2_key,
        mime_type: row.mime_type,
        title: row.title,
        ...(typeof row.summary === 'string' && row.summary.length > 0
          ? { summary: row.summary }
          : {}),
        cefr_level: row.cefr_level,
        skills: Array.isArray(row.skills) ? row.skills : [],
        topics: Array.isArray(row.topics) ? row.topics : [],
        license: row.license,
        source_metadata: row.source_metadata ?? {},
        validation_summary: row.validation_summary ?? null,
        review_status: row.review_status,
      });
      if (parsed.success) {
        candidates.push(parsed.data);
      }
    }

    return rankContentCandidates(candidates, query);
  }
}
