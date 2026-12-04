import type { SqlClient } from '../../shared/database/database';
import { APPROVED_OPEN_LICENSES } from './content-validation.policy';

export interface LearningContentIndexSyncResult {
  /** True when the target database has not yet created learning_content_index (pre-0078). */
  skipped: boolean;
  /** Number of exam_paper rows inserted or updated in learning_content_index. */
  synced: number;
  /** Number of stale exam_paper rows downgraded to draft/retired in learning_content_index. */
  retired: number;
}

const LICENSE_CASE_WHEN_CLAUSES = APPROVED_OPEN_LICENSES.map(
  (lic) => `WHEN '${lic.toLowerCase()}' THEN '${lic}'`,
).join('\n        ');

const APPROVED_OPEN_LICENSES_LOWER_SQL = APPROVED_OPEN_LICENSES.map(
  (lic) => `'${lic.toLowerCase()}'`,
).join(', ');

const SQL_WHITESPACE_CHARS = "E' \\t\\r\\n'";

export const LEARNING_CONTENT_INDEX_EXISTS_SQL =
  "SELECT to_regclass('learning_content_index') IS NOT NULL AS present";

export function buildExamPaperContentIndexUpsertSql(scopedToIds: boolean): string {
  const scopeFilter = scopedToIds ? '\n    AND ep.id = ANY($1::uuid[])' : '';
  return `WITH candidate_papers AS (
  SELECT
    ep.id,
    NULLIF(BTRIM(ep.content_r2_key, ${SQL_WHITESPACE_CHARS}), '') AS r2_key,
    COALESCE(
      NULLIF(BTRIM(LEFT(BTRIM(ep.title, ${SQL_WHITESPACE_CHARS}), 240), ${SQL_WHITESPACE_CHARS}), ''),
      LEFT(BTRIM(ep.title), 240)
    ) AS title,
    LEFT(COALESCE(ep.summary, ''), 1000) AS summary,
    ep.cefr_level,
    COALESCE(
      NULLIF(
        (
          SELECT ARRAY_AGG(s.skill ORDER BY s.first_ord)
          FROM (
            SELECT DISTINCT ON (u.skill) u.skill, u.ord AS first_ord
            FROM unnest(COALESCE(ep.focus_skills, ARRAY[]::TEXT[])) WITH ORDINALITY AS u(skill, ord)
            WHERE u.skill IN ('speaking', 'listening', 'reading', 'writing')
            ORDER BY u.skill, u.ord ASC
          ) s
        ),
        ARRAY[]::TEXT[]
      ),
      (
        SELECT ARRAY_AGG(DISTINCT eq.skill ORDER BY eq.skill)
        FROM exam_questions eq
        WHERE eq.paper_id = ep.id
          AND eq.skill IN ('speaking', 'listening', 'reading', 'writing')
      ),
      ARRAY[]::TEXT[]
    ) AS skills,
    COALESCE(
      (
        SELECT ARRAY_AGG(t.topic ORDER BY t.first_ord)
        FROM (
          SELECT DISTINCT ON (LOWER(raw.topic))
            raw.topic,
            raw.ord AS first_ord
          FROM (
            SELECT BTRIM(LEFT(BTRIM(v.topic, ${SQL_WHITESPACE_CHARS}), 160), ${SQL_WHITESPACE_CHARS}) AS topic, v.ord
            FROM (
              SELECT ep.exam_track AS topic, 1 AS ord
              UNION ALL
              SELECT ep.source_type AS topic, 2 AS ord
              UNION ALL
              SELECT elem.val #>> '{}' AS topic, 2 + elem.idx::int AS ord
              FROM jsonb_array_elements(
                CASE
                  WHEN jsonb_typeof(ep.source_metadata->'topics') = 'array'
                    THEN ep.source_metadata->'topics'
                  ELSE '[]'::jsonb
                END
              ) WITH ORDINALITY AS elem(val, idx)
              WHERE jsonb_typeof(elem.val) = 'string'
            ) v
            WHERE v.topic IS NOT NULL AND BTRIM(v.topic, ${SQL_WHITESPACE_CHARS}) <> ''
          ) raw
          WHERE raw.topic <> ''
          ORDER BY LOWER(raw.topic), raw.ord ASC
        ) t
      ),
      ARRAY[ep.exam_track, ep.source_type]::TEXT[]
    ) AS topics,
    COALESCE(
      CASE
        WHEN jsonb_typeof(ep.source_metadata->'source'->'license') = 'string'
          THEN NULLIF(BTRIM(ep.source_metadata->'source'->>'license', ${SQL_WHITESPACE_CHARS}), '')
        ELSE NULL
      END,
      CASE
        WHEN jsonb_typeof(ep.source_metadata->'license') = 'string'
          THEN NULLIF(BTRIM(ep.source_metadata->>'license', ${SQL_WHITESPACE_CHARS}), '')
        ELSE NULL
      END
    ) AS raw_license,
    COALESCE(
      (
        jsonb_typeof(ep.source_metadata->'source'->'url') = 'string'
        AND NULLIF(BTRIM(ep.source_metadata->'source'->>'url', ${SQL_WHITESPACE_CHARS}), '') IS NOT NULL
      )
      OR (
        jsonb_typeof(ep.source_metadata->'url') = 'string'
        AND NULLIF(BTRIM(ep.source_metadata->>'url', ${SQL_WHITESPACE_CHARS}), '') IS NOT NULL
      ),
      FALSE
    ) AS has_external_url,
    COALESCE(
      jsonb_typeof(ep.source_metadata->'validation') = 'object'
      AND LOWER(BTRIM(COALESCE(ep.source_metadata->'validation'->>'passed', ''), ${SQL_WHITESPACE_CHARS})) = 'false',
      FALSE
    ) AS validation_failed,
    COALESCE(
      CASE
        WHEN jsonb_typeof(ep.source_metadata) = 'object' THEN ep.source_metadata
        ELSE NULL
      END,
      jsonb_build_object('publisher', 'FluentDuo')
    )
    || jsonb_build_object(
      'exam_track', ep.exam_track,
      'source_type', ep.source_type,
      'duration_minutes', ep.duration_minutes,
      'pass_percent', ep.pass_percent,
      'is_timed', ep.is_timed,
      'attachment_count', COALESCE(att.attachment_count, 0),
      'has_audio', COALESCE(att.has_audio, FALSE),
      'has_image', COALESCE(att.has_image, FALSE),
      'attachments', COALESCE(att.attachments_json, '[]'::jsonb)
    )
    || CASE
      WHEN ep.content_sha256 IS NOT NULL
        THEN jsonb_build_object('content_sha256', ep.content_sha256)
      ELSE '{}'::jsonb
    END AS source_metadata,
    CASE
      WHEN jsonb_typeof(ep.source_metadata->'validation') = 'object'
        THEN ep.source_metadata->'validation'
      ELSE jsonb_build_object(
        'passed', TRUE,
        'difficulty_ok', TRUE,
        'accuracy_ok', TRUE,
        'copyright_ok', TRUE,
        'rubric_ok', TRUE,
        'summary', 'Synced from published exam_papers library'
      )
    END AS validation_summary,
    ep.created_at,
    ep.updated_at
  FROM exam_papers ep
  LEFT JOIN LATERAL (
    SELECT
      COUNT(*)::int AS attachment_count,
      BOOL_OR(LOWER(ea.mime_type) LIKE 'audio/%') AS has_audio,
      BOOL_OR(LOWER(ea.mime_type) LIKE 'image/%') AS has_image,
      COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', ea.id,
            'question_id', ea.question_id,
            'file_name', ea.file_name,
            'mime_type', ea.mime_type,
            'r2_key', ea.r2_key,
            'sha256', ea.sha256,
            'size_bytes', ea.size_bytes
          )
          ORDER BY ea.created_at ASC, ea.id ASC
        ),
        '[]'::jsonb
      ) AS attachments_json
    FROM exam_attachments ea
    WHERE ea.paper_id = ep.id
      AND ea.deleted_at IS NULL
  ) att ON TRUE
  WHERE ep.status = 'published'
    AND ep.visibility = 'library'${scopeFilter}
  ORDER BY ep.id ASC
),
resolved_papers AS (
  SELECT
    cp.*,
    CASE
      WHEN cp.raw_license IS NULL THEN
        CASE
          WHEN cp.has_external_url THEN 'Unverified-External'
          ELSE 'FluentDuo-Internal'
        END
      ELSE CASE LOWER(cp.raw_license)
        ${LICENSE_CASE_WHEN_CLAUSES}
        ELSE BTRIM(LEFT(cp.raw_license, 80), ${SQL_WHITESPACE_CHARS})
      END
    END AS resolved_license,
    CASE
      WHEN cp.raw_license IS NULL THEN NOT cp.has_external_url
      WHEN LOWER(cp.raw_license) = 'fluentduo-internal' THEN NOT cp.has_external_url
      WHEN LOWER(cp.raw_license) IN (${APPROVED_OPEN_LICENSES_LOWER_SQL}) THEN TRUE
      ELSE FALSE
    END AS license_approved
  FROM candidate_papers cp
)
INSERT INTO learning_content_index (
  source_kind,
  source_id,
  r2_key,
  mime_type,
  title,
  summary,
  cefr_level,
  skills,
  topics,
  license,
  source_metadata,
  validation_summary,
  review_status,
  created_at,
  updated_at
)
SELECT
  'exam_paper',
  rp.id,
  rp.r2_key,
  'application/json',
  rp.title,
  rp.summary,
  rp.cefr_level,
  rp.skills,
  rp.topics,
  rp.resolved_license,
  rp.source_metadata,
  rp.validation_summary,
  CASE
    WHEN rp.license_approved AND NOT rp.validation_failed THEN 'verified'
    ELSE 'draft'
  END,
  rp.created_at,
  rp.updated_at
FROM resolved_papers rp
ORDER BY rp.id ASC
ON CONFLICT (source_kind, source_id) WHERE source_id IS NOT NULL
DO UPDATE SET
  r2_key = EXCLUDED.r2_key,
  mime_type = EXCLUDED.mime_type,
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  cefr_level = EXCLUDED.cefr_level,
  skills = EXCLUDED.skills,
  topics = EXCLUDED.topics,
  license = EXCLUDED.license,
  source_metadata = EXCLUDED.source_metadata,
  validation_summary = EXCLUDED.validation_summary,
  review_status = EXCLUDED.review_status,
  updated_at = CURRENT_TIMESTAMP
WHERE learning_content_index.r2_key IS DISTINCT FROM EXCLUDED.r2_key
   OR learning_content_index.mime_type IS DISTINCT FROM EXCLUDED.mime_type
   OR learning_content_index.title IS DISTINCT FROM EXCLUDED.title
   OR learning_content_index.summary IS DISTINCT FROM EXCLUDED.summary
   OR learning_content_index.cefr_level IS DISTINCT FROM EXCLUDED.cefr_level
   OR learning_content_index.skills IS DISTINCT FROM EXCLUDED.skills
   OR learning_content_index.topics IS DISTINCT FROM EXCLUDED.topics
   OR learning_content_index.license IS DISTINCT FROM EXCLUDED.license
   OR learning_content_index.source_metadata IS DISTINCT FROM EXCLUDED.source_metadata
   OR learning_content_index.validation_summary IS DISTINCT FROM EXCLUDED.validation_summary
   OR learning_content_index.review_status IS DISTINCT FROM EXCLUDED.review_status
RETURNING source_id`;
}

export function buildExamPaperContentIndexRetireSql(scopedToIds: boolean): string {
  if (scopedToIds) {
    return `UPDATE learning_content_index lci
SET review_status = CASE
      WHEN ep.id IS NOT NULL AND ep.status = 'draft' AND ep.visibility = 'library'
        THEN 'draft'
      ELSE 'retired'
    END,
    updated_at = CURRENT_TIMESTAMP
FROM (
  SELECT id
  FROM UNNEST($1::uuid[]) AS id
  ORDER BY id ASC
) target
LEFT JOIN exam_papers ep ON ep.id = target.id
WHERE lci.source_kind = 'exam_paper'
  AND lci.source_id = target.id
  AND (ep.id IS NULL OR NOT (ep.status = 'published' AND ep.visibility = 'library'))
  AND lci.review_status IS DISTINCT FROM (
    CASE
      WHEN ep.id IS NOT NULL AND ep.status = 'draft' AND ep.visibility = 'library'
        THEN 'draft'
      ELSE 'retired'
    END
  )
RETURNING lci.source_id`;
  }

  return `UPDATE learning_content_index lci
SET review_status = CASE
      WHEN stale.paper_id IS NOT NULL AND stale.status = 'draft' AND stale.visibility = 'library'
        THEN 'draft'
      ELSE 'retired'
    END,
    updated_at = CURRENT_TIMESTAMP
FROM (
  SELECT lci2.id AS index_id, ep2.id AS paper_id, ep2.status, ep2.visibility
  FROM learning_content_index lci2
  LEFT JOIN exam_papers ep2 ON ep2.id = lci2.source_id
  WHERE lci2.source_kind = 'exam_paper'
    AND lci2.source_id IS NOT NULL
    AND (ep2.id IS NULL OR NOT (ep2.status = 'published' AND ep2.visibility = 'library'))
  ORDER BY lci2.id ASC
) stale
WHERE lci.id = stale.index_id
  AND lci.review_status IS DISTINCT FROM (
    CASE
      WHEN stale.paper_id IS NOT NULL AND stale.status = 'draft' AND stale.visibility = 'library'
        THEN 'draft'
      ELSE 'retired'
    END
  )
RETURNING lci.source_id`;
}

export async function hasLearningContentIndexTable(sql: SqlClient): Promise<boolean> {
  const res = await sql.query<{ present: boolean }>(LEARNING_CONTENT_INDEX_EXISTS_SQL);
  return Boolean(res.rows[0]?.present);
}

/**
 * Idempotently syncs a batch of exam_papers rows (and their active R2 attachments metadata)
 * into PCE's `learning_content_index`. Safely no-ops on databases that have not yet run
 * migration 0078 (where `learning_content_index` does not exist).
 */
export async function syncExamPapersToLearningContentIndex(
  sql: SqlClient,
  paperIds: readonly string[],
): Promise<LearningContentIndexSyncResult> {
  const uniqueIds = Array.from(
    new Set(paperIds.map((id) => id.trim()).filter((id) => id.length > 0)),
  );
  if (uniqueIds.length === 0) {
    return { skipped: false, synced: 0, retired: 0 };
  }
  if (!(await hasLearningContentIndexTable(sql))) {
    return { skipped: true, synced: 0, retired: 0 };
  }

  const upserted = await sql.query<{ source_id: string }>(
    buildExamPaperContentIndexUpsertSql(true),
    [uniqueIds],
  );
  const retired = await sql.query<{ source_id: string }>(
    buildExamPaperContentIndexRetireSql(true),
    [uniqueIds],
  );

  return {
    skipped: false,
    synced: upserted.rows.length,
    retired: retired.rows.length,
  };
}

export function syncExamPaperToLearningContentIndex(
  sql: SqlClient,
  paperId: string,
): Promise<LearningContentIndexSyncResult> {
  return syncExamPapersToLearningContentIndex(sql, [paperId]);
}

/**
 * Idempotently syncs ALL published library `exam_papers` into `learning_content_index`
 * and downgrades any previously indexed `exam_paper` entries that are no longer published/library.
 */
export async function syncAllPublishedExamPapersToLearningContentIndex(
  sql: SqlClient,
): Promise<LearningContentIndexSyncResult> {
  if (!(await hasLearningContentIndexTable(sql))) {
    return { skipped: true, synced: 0, retired: 0 };
  }

  const upserted = await sql.query<{ source_id: string }>(
    buildExamPaperContentIndexUpsertSql(false),
  );
  const retired = await sql.query<{ source_id: string }>(
    buildExamPaperContentIndexRetireSql(false),
  );

  return {
    skipped: false,
    synced: upserted.rows.length,
    retired: retired.rows.length,
  };
}
