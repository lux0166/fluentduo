import { createHash } from 'node:crypto';
import type { SqlClient } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import type {
  RagCriterion,
  RagSourceChunk,
  RagSourceKind,
  RagSourceStatus,
  RagTaskType,
} from './contracts';
import { hasPromptInjectionSignal } from './retrieve';

export interface IngestChunkInput {
  ordinal: number;
  task_type: RagTaskType;
  criterion: RagCriterion;
  locale: 'en' | 'vi';
  requirement_tags: string[];
  band: string;
  body: string;
  offsets: { start: number; end: number };
}

export interface IngestSourceInput {
  scope_id: string;
  source_key: string;
  version: number;
  kind: RagSourceKind;
  rubric_version: string;
  license_scope: string;
  allow_external: boolean;
  status: Extract<RagSourceStatus, 'draft' | 'approved' | 'active'>;
  priority?: number;
  conflict_group?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  expires_at?: string | null;
  actor_id?: string | null;
  chunks: readonly IngestChunkInput[];
}

export interface IngestSourceResult {
  source_id: string;
  checksum: string;
  inserted: boolean;
  deduplicated: boolean;
  quarantinedChunks: number;
}

const MAX_CHUNK_BODY_BYTES = 16_384;

export function computeSourceChecksum(input: {
  source_key: string;
  version: number;
  kind: RagSourceKind;
  rubric_version: string;
  chunks: readonly IngestChunkInput[];
}): string {
  const canonical = {
    source_key: input.source_key,
    version: input.version,
    kind: input.kind,
    rubric_version: input.rubric_version,
    chunks: [...input.chunks]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((c) => ({
        ordinal: c.ordinal,
        task_type: c.task_type,
        criterion: c.criterion,
        locale: c.locale,
        requirement_tags: [...c.requirement_tags].sort(),
        band: c.band,
        body: c.body.trim(),
        offsets: c.offsets,
      })),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function computeSnapshotManifestHash(
  sources: readonly { id: string; source_key: string; version: number; checksum: string }[],
): string {
  const ordered = [...sources]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => `${s.id}:${s.source_key}:${s.version}:${s.checksum}`);
  return createHash('sha256').update(JSON.stringify(ordered)).digest('hex');
}

export async function ingestAssessmentSource(
  sql: SqlClient,
  input: IngestSourceInput,
): Promise<IngestSourceResult> {
  if (!input.chunks.length) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Source must contain at least one chunk');
  }
  for (const chunk of input.chunks) {
    if (Buffer.byteLength(chunk.body, 'utf8') > MAX_CHUNK_BODY_BYTES) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Chunk exceeds maximum allowed size');
    }
    if (/<\s*script\b/iu.test(chunk.body)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Executable content is prohibited in RAG sources',
      );
    }
  }

  const checksum = computeSourceChecksum(input);

  const existing = (
    await sql.query<{ id: string; checksum: string }>(
      `SELECT id, checksum FROM assessment_sources
       WHERE scope_id = $1 AND source_key = $2 AND version = $3`,
      [input.scope_id, input.source_key, input.version],
    )
  ).rows[0];

  if (existing) {
    if (existing.checksum !== checksum) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'Existing source version is immutable; bump version for modified content',
      );
    }
    return {
      source_id: existing.id,
      checksum,
      inserted: false,
      deduplicated: true,
      quarantinedChunks: 0,
    };
  }

  const approvedAt =
    input.status === 'approved' || input.status === 'active'
      ? (input.approved_at ?? new Date().toISOString())
      : null;

  const insertedSource = (
    await sql.query<{ id: string }>(
      `INSERT INTO assessment_sources(
         scope_id, source_key, version, kind, rubric_version, license_scope,
         allow_external, checksum, status, priority, conflict_group,
         approved_by, approved_at, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING id`,
      [
        input.scope_id,
        input.source_key,
        input.version,
        input.kind,
        input.rubric_version,
        input.license_scope,
        input.allow_external,
        checksum,
        input.status,
        input.priority ?? 0,
        input.conflict_group ?? null,
        input.approved_by ?? null,
        approvedAt,
        input.expires_at ?? null,
      ],
    )
  ).rows[0];

  if (!insertedSource) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Failed to insert assessment source');
  }

  let quarantinedChunks = 0;
  for (const chunk of input.chunks) {
    const flagged = hasPromptInjectionSignal(chunk.body);
    if (flagged) quarantinedChunks += 1;
    await sql.query(
      `INSERT INTO assessment_chunks(
         scope_id, source_id, ordinal, task_type, criterion, locale,
         requirement_tags, band, body, offsets, prompt_injection_flagged
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        input.scope_id,
        insertedSource.id,
        chunk.ordinal,
        chunk.task_type,
        chunk.criterion,
        chunk.locale,
        chunk.requirement_tags,
        chunk.band,
        chunk.body.trim(),
        JSON.stringify(chunk.offsets),
        flagged,
      ],
    );
  }

  await sql.query(
    `INSERT INTO assessment_rag_events(scope_id, actor_id, event_type, entity_id, to_version, reason_code)
     VALUES ($1, $2, 'source_ingested', $3, $4, $5)`,
    [
      input.scope_id,
      input.actor_id ?? null,
      insertedSource.id,
      String(input.version),
      quarantinedChunks > 0 ? 'quarantined_chunks' : null,
    ],
  );

  return {
    source_id: insertedSource.id,
    checksum,
    inserted: true,
    deduplicated: false,
    quarantinedChunks,
  };
}

export interface SnapshotBuildSummary {
  snapshot_id: string | null;
  manifest_hash: string;
  parent_id: string | null;
  includedCount: number;
  skippedCount: number;
  blockedCount: number;
  duplicateKeyCount: number;
  includedSourceIds: string[];
  dryRun: boolean;
}

export async function buildFrozenSnapshot(
  sql: SqlClient,
  params: {
    scope_id: string;
    rubric_version: string;
    actor_id?: string | null;
    dryRun?: boolean;
    includeExamples?: boolean;
  },
): Promise<SnapshotBuildSummary> {
  const includeExamples = params.includeExamples ?? true;
  const rows = (
    await sql.query<{
      id: string;
      source_key: string;
      version: number;
      kind: RagSourceKind;
      checksum: string;
      status: RagSourceStatus;
      allow_external: boolean;
      revoked_at: Date | null;
      expires_at: Date | null;
      clean_chunks: number;
    }>(
      `SELECT s.id, s.source_key, s.version, s.kind, s.checksum, s.status,
              s.allow_external, s.revoked_at, s.expires_at,
              COUNT(c.id) FILTER (WHERE c.prompt_injection_flagged = FALSE)::int AS clean_chunks
       FROM assessment_sources s
       LEFT JOIN assessment_chunks c ON c.scope_id = s.scope_id AND c.source_id = s.id
       WHERE s.scope_id = $1 AND s.rubric_version = $2
       GROUP BY s.id
       ORDER BY s.source_key ASC, s.version DESC`,
      [params.scope_id, params.rubric_version],
    )
  ).rows;

  const nowMs = Date.now();
  const seenKeys = new Set<string>();
  const included: Array<{ id: string; source_key: string; version: number; checksum: string }> = [];
  let skippedCount = 0;
  let blockedCount = 0;
  let duplicateKeyCount = 0;

  for (const row of rows) {
    if (!includeExamples && row.kind === 'example') {
      skippedCount += 1;
      continue;
    }
    if (
      !row.allow_external ||
      row.status === 'revoked' ||
      row.revoked_at !== null ||
      row.status === 'expired' ||
      (row.expires_at !== null && row.expires_at.getTime() <= nowMs) ||
      row.clean_chunks === 0
    ) {
      blockedCount += 1;
      continue;
    }
    if (row.status !== 'approved' && row.status !== 'active') {
      skippedCount += 1;
      continue;
    }
    if (seenKeys.has(row.source_key)) {
      duplicateKeyCount += 1;
      continue;
    }
    seenKeys.add(row.source_key);
    included.push({
      id: row.id,
      source_key: row.source_key,
      version: row.version,
      checksum: row.checksum,
    });
  }

  const currentActive = (
    await sql.query<{ id: string }>(
      `SELECT id FROM assessment_snapshots
       WHERE scope_id = $1 AND rubric_version = $2 AND status = 'active'`,
      [params.scope_id, params.rubric_version],
    )
  ).rows[0];

  const manifest_hash = computeSnapshotManifestHash(included);

  if (params.dryRun) {
    return {
      snapshot_id: null,
      manifest_hash,
      parent_id: currentActive?.id ?? null,
      includedCount: included.length,
      skippedCount,
      blockedCount,
      duplicateKeyCount,
      includedSourceIds: included.map((s) => s.id),
      dryRun: true,
    };
  }

  if (included.length === 0) {
    throw new AppError(409, 'INVALID_STATE', 'No eligible sources available to build a snapshot');
  }

  const created = (
    await sql.query<{ id: string }>(
      `INSERT INTO assessment_snapshots(scope_id, rubric_version, status, manifest_hash, parent_id)
       VALUES ($1, $2, 'draft', $3, $4)
       RETURNING id`,
      [params.scope_id, params.rubric_version, manifest_hash, currentActive?.id ?? null],
    )
  ).rows[0];

  if (!created) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Failed to create draft snapshot');
  }

  for (const src of included) {
    await sql.query(
      `INSERT INTO assessment_snapshot_items(scope_id, snapshot_id, source_id)
       VALUES ($1, $2, $3)`,
      [params.scope_id, created.id, src.id],
    );
  }

  await sql.query(
    `UPDATE assessment_snapshots SET status = 'frozen'
     WHERE scope_id = $1 AND id = $2 AND status = 'draft'`,
    [params.scope_id, created.id],
  );

  await sql.query(
    `INSERT INTO assessment_rag_events(scope_id, actor_id, event_type, entity_id, from_version, to_version)
     VALUES ($1, $2, 'snapshot_frozen', $3, $4, $5)`,
    [
      params.scope_id,
      params.actor_id ?? null,
      created.id,
      currentActive?.id ?? null,
      manifest_hash,
    ],
  );

  return {
    snapshot_id: created.id,
    manifest_hash,
    parent_id: currentActive?.id ?? null,
    includedCount: included.length,
    skippedCount,
    blockedCount,
    duplicateKeyCount,
    includedSourceIds: included.map((s) => s.id),
    dryRun: false,
  };
}

export async function recordSnapshotBenchmarkPass(
  sql: SqlClient,
  params: {
    scope_id: string;
    snapshot_id: string;
    manifest_hash: string;
    benchmark_report_hash: string;
  },
): Promise<void> {
  const res = await sql.query(
    `UPDATE assessment_snapshots
     SET benchmark_passed = TRUE, benchmark_report_hash = $4
     WHERE scope_id = $1 AND id = $2 AND manifest_hash = $3 AND status = 'frozen'`,
    [params.scope_id, params.snapshot_id, params.manifest_hash, params.benchmark_report_hash],
  );
  if (!res.rowCount) {
    throw new AppError(409, 'VERSION_CONFLICT', 'Frozen snapshot or manifest hash mismatch');
  }
}

export async function activateAssessmentSnapshot(
  sql: SqlClient,
  params: {
    scope_id: string;
    snapshot_id: string;
    expected_parent_id: string | null;
    expected_manifest_hash: string;
    actor_id: string;
  },
): Promise<{ snapshot_id: string; retired_snapshot_id: string | null; manifest_hash: string }> {
  // Serialize activations for this (scope, rubric) pair using advisory xact lock.
  const target = (
    await sql.query<{
      id: string;
      rubric_version: string;
      status: string;
      manifest_hash: string;
      benchmark_passed: boolean;
      benchmark_report_hash: string | null;
    }>(
      `SELECT id, rubric_version, status, manifest_hash, benchmark_passed, benchmark_report_hash
       FROM assessment_snapshots
       WHERE scope_id = $1 AND id = $2
       FOR UPDATE`,
      [params.scope_id, params.snapshot_id],
    )
  ).rows[0];

  if (!target) {
    throw new AppError(404, 'NOT_FOUND');
  }

  await sql.query(`SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2))`, [
    params.scope_id,
    target.rubric_version,
  ]);

  if (target.status !== 'frozen') {
    throw new AppError(409, 'INVALID_STATE', 'Only a frozen snapshot may be activated');
  }
  if (target.manifest_hash !== params.expected_manifest_hash) {
    throw new AppError(409, 'VERSION_CONFLICT', 'Manifest hash does not match frozen snapshot');
  }
  if (!target.benchmark_passed || !target.benchmark_report_hash) {
    throw new AppError(409, 'INVALID_STATE', 'Server-recorded benchmark pass is required');
  }

  // Verify every source in the snapshot is still approved/active, external-allowed, non-revoked, non-expired.
  const invalidSources = (
    await sql.query<{ bad_count: number; total_count: number }>(
      `SELECT
         COUNT(*)::int AS total_count,
         COUNT(*) FILTER (
           WHERE s.status NOT IN ('approved', 'active')
              OR s.revoked_at IS NOT NULL
              OR s.allow_external = FALSE
              OR (s.expires_at IS NOT NULL AND s.expires_at <= CURRENT_TIMESTAMP)
         )::int AS bad_count
       FROM assessment_snapshot_items si
       JOIN assessment_sources s ON s.scope_id = si.scope_id AND s.id = si.source_id
       WHERE si.scope_id = $1 AND si.snapshot_id = $2`,
      [params.scope_id, target.id],
    )
  ).rows[0];

  if (!invalidSources || invalidSources.total_count === 0 || invalidSources.bad_count > 0) {
    throw new AppError(
      409,
      'INVALID_STATE',
      'Snapshot contains revoked, expired, or unauthorized sources',
    );
  }

  const currentActive = (
    await sql.query<{ id: string }>(
      `SELECT id FROM assessment_snapshots
       WHERE scope_id = $1 AND rubric_version = $2 AND status = 'active'
       FOR UPDATE`,
      [params.scope_id, target.rubric_version],
    )
  ).rows[0];

  const currentActiveId = currentActive?.id ?? null;
  if (currentActiveId !== params.expected_parent_id) {
    throw new AppError(409, 'VERSION_CONFLICT', 'Active parent snapshot changed concurrently');
  }

  if (currentActiveId) {
    await sql.query(
      `UPDATE assessment_snapshots SET status = 'retired'
       WHERE scope_id = $1 AND id = $2 AND status = 'active'`,
      [params.scope_id, currentActiveId],
    );
  }

  await sql.query(
    `UPDATE assessment_snapshots
     SET status = 'active', activated_by = $3, activated_at = CURRENT_TIMESTAMP
     WHERE scope_id = $1 AND id = $2 AND status = 'frozen'`,
    [params.scope_id, target.id, params.actor_id],
  );

  // Promote approved sources inside the activated snapshot to active status.
  await sql.query(
    `UPDATE assessment_sources s
     SET status = 'active'
     FROM assessment_snapshot_items si
     WHERE si.scope_id = $1 AND si.snapshot_id = $2
       AND s.scope_id = si.scope_id AND s.id = si.source_id
       AND s.status = 'approved'`,
    [params.scope_id, target.id],
  );

  await sql.query(
    `INSERT INTO assessment_rag_events(scope_id, actor_id, event_type, entity_id, from_version, to_version)
     VALUES ($1, $2, 'snapshot_activated', $3, $4, $5)`,
    [params.scope_id, params.actor_id, target.id, currentActiveId, target.manifest_hash],
  );

  return {
    snapshot_id: target.id,
    retired_snapshot_id: currentActiveId,
    manifest_hash: target.manifest_hash,
  };
}

export async function revokeAssessmentSource(
  sql: SqlClient,
  params: {
    scope_id: string;
    source_id: string;
    actor_id: string;
    reason_code: string;
  },
): Promise<{ source_id: string; already_revoked: boolean; invalidated_runs: number }> {
  const existing = (
    await sql.query<{ id: string; status: string }>(
      `SELECT id, status FROM assessment_sources
       WHERE scope_id = $1 AND id = $2
       FOR UPDATE`,
      [params.scope_id, params.source_id],
    )
  ).rows[0];

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND');
  }

  const alreadyRevoked = existing.status === 'revoked';
  if (!alreadyRevoked) {
    await sql.query(
      `UPDATE assessment_sources
       SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP, revoke_reason = $3
       WHERE scope_id = $1 AND id = $2`,
      [params.scope_id, params.source_id, params.reason_code],
    );
  }

  // Cancel queued runs and mark running/complete/partial runs referencing any snapshot containing this source as stale.
  const cancelled = await sql.query(
    `UPDATE assessment_rag_runs r
     SET status = 'cancelled', lease_token = NULL, lease_until = NULL, error_code = 'SOURCE_REVOKED'
     WHERE r.scope_id = $1
       AND r.status = 'queued'
       AND EXISTS (
         SELECT 1 FROM assessment_snapshot_items si
         WHERE si.scope_id = r.scope_id AND si.snapshot_id = r.snapshot_id AND si.source_id = $2
       )`,
    [params.scope_id, params.source_id],
  );

  const staled = await sql.query(
    `UPDATE assessment_rag_runs r
     SET status = 'stale', lease_token = NULL, lease_until = NULL, error_code = 'SOURCE_REVOKED'
     WHERE r.scope_id = $1
       AND r.status IN ('running', 'complete', 'partial')
       AND EXISTS (
         SELECT 1 FROM assessment_snapshot_items si
         WHERE si.scope_id = r.scope_id AND si.snapshot_id = r.snapshot_id AND si.source_id = $2
       )`,
    [params.scope_id, params.source_id],
  );

  const invalidatedRuns = (cancelled.rowCount ?? 0) + (staled.rowCount ?? 0);

  if (!alreadyRevoked || invalidatedRuns > 0) {
    await sql.query(
      `INSERT INTO assessment_rag_events(scope_id, actor_id, event_type, entity_id, reason_code)
       VALUES ($1, $2, 'source_revoked', $3, $4)`,
      [params.scope_id, params.actor_id, params.source_id, params.reason_code],
    );
  }

  return {
    source_id: params.source_id,
    already_revoked: alreadyRevoked,
    invalidated_runs: invalidatedRuns,
  };
}

export async function queryAuthorizedChunks(
  sql: SqlClient,
  params: {
    scope_id: string;
    snapshot_id: string;
    rubric_version: string;
    task_type: RagTaskType;
    criterion: RagCriterion;
    locale?: 'en' | 'vi';
    requirement_tags?: readonly string[];
    keyword_query?: string;
    exclude_student_id?: string | null;
    exclude_attempt_id?: string | null;
    limit?: number;
  },
): Promise<RagSourceChunk[]> {
  const limit = Math.max(1, Math.min(20, params.limit ?? 10));
  const tags = params.requirement_tags ? [...params.requirement_tags] : [];
  const keywordQuery = (params.keyword_query ?? '').trim();

  // Queries ONLY the restricted view assessment_retrieval_chunks; filters scope/snapshot/auth/exclusion BEFORE LIMIT.
  const rows = (
    await sql.query<{
      chunk_id: string;
      scope_id: string;
      source_id: string;
      source_key: string;
      version: number;
      kind: RagSourceKind;
      rubric_version: string;
      priority: number;
      conflict_group: string | null;
      status: RagSourceStatus;
      allow_external: boolean;
      approved_at: Date | null;
      expires_at: Date | null;
      revoked_at: Date | null;
      ordinal: number;
      task_type: RagTaskType;
      criterion: RagCriterion;
      locale: 'en' | 'vi';
      requirement_tags: string[];
      band: string;
      body: string;
      offsets: { start: number; end: number };
      prompt_injection_flagged: boolean;
    }>(
      `SELECT v.chunk_id, v.scope_id, v.source_id, v.source_key, v.version, v.kind,
              v.rubric_version, v.priority, v.conflict_group, v.status, v.allow_external,
              v.approved_at, v.expires_at, v.revoked_at, v.ordinal, v.task_type,
              v.criterion, v.locale, v.requirement_tags, v.band, v.body, v.offsets,
              v.prompt_injection_flagged
       FROM assessment_retrieval_chunks v
       WHERE v.scope_id = $1
         AND v.snapshot_id = $2
         AND v.rubric_version = $3
         AND v.task_type = $4
         AND v.criterion = $5
         AND (
           $8::uuid IS NULL
           OR NOT EXISTS (
             SELECT 1
             FROM assessment_example_reviews er
             JOIN assessment_feedback fb
               ON fb.scope_id = er.scope_id AND fb.id = er.feedback_id
             WHERE er.scope_id = v.scope_id
               AND er.published_source_id = v.source_id
               AND (fb.student_id = $8::uuid OR ($9::uuid IS NOT NULL AND fb.attempt_id = $9::uuid))
           )
         )
       ORDER BY
         (v.kind = 'rule') DESC,
         COALESCE(cardinality(ARRAY(SELECT unnest(v.requirement_tags) INTERSECT SELECT unnest($6::text[]))), 0) DESC,
         CASE WHEN $7 <> '' THEN ts_rank_cd(v.search_vector, plainto_tsquery('simple', $7)) ELSE 0 END DESC,
         (v.locale = $10) DESC,
         v.priority DESC,
         v.version DESC,
         v.chunk_id ASC
       LIMIT $11`,
      [
        params.scope_id,
        params.snapshot_id,
        params.rubric_version,
        params.task_type,
        params.criterion,
        tags,
        keywordQuery,
        params.exclude_student_id ?? null,
        params.exclude_attempt_id ?? null,
        params.locale ?? 'en',
        limit,
      ],
    )
  ).rows;

  return rows.map((r) => ({
    source_id: r.source_id,
    source_key: r.source_key,
    version: r.version,
    kind: r.kind,
    chunk_id: r.chunk_id,
    ordinal: r.ordinal,
    scope_id: r.scope_id,
    rubric_version: r.rubric_version,
    task_type: r.task_type,
    criterion: r.criterion,
    locale: r.locale,
    requirement_tags: r.requirement_tags,
    band: r.band,
    body: r.body,
    offsets: r.offsets,
    status: r.status,
    allow_external: r.allow_external,
    expires_at: r.expires_at ? r.expires_at.toISOString() : null,
    revoked_at: r.revoked_at ? r.revoked_at.toISOString() : null,
    approved_at: r.approved_at ? r.approved_at.toISOString() : null,
    priority: r.priority,
    prompt_injection_flagged: r.prompt_injection_flagged,
    ...(r.conflict_group ? { conflict_group: r.conflict_group } : {}),
    is_holdout: false,
  }));
}
