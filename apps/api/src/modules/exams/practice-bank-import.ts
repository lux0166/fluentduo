import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { z } from 'zod';
import { AppError } from '../../shared/errors/app-error';
import { sanitizeR2KeySegment, validateAttachmentUpload } from '../../shared/storage/file-policy';
import { sha256Hex } from '../../shared/storage/r2-sigv4';
import type { R2StorageService } from '../../shared/storage/r2-storage.service';
import type { SqlClient } from '../../shared/database/database';
import {
  examQuestionRubricSchema,
  examSourceMetadataSchema,
  summarizeContentValidation,
  validatePaperContent,
  type ContentValidationReport,
} from './content-validation.policy';
import { toR2QuestionIndex, type SerializedPaperPayload } from './exam-content.store';
import { CEFR_LEVELS, createTeacherPaperInput, examQuestionInputSchema } from './exams.dto';
import type { ExamsRepository } from './exams.repository';
import {
  syncExamPapersToLearningContentIndex,
  type LearningContentIndexSyncResult,
} from './learning-content-index-sync';

const DEFAULT_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const importAttachmentSchema = z
  .object({
    id: z.uuid(),
    question_id: z.uuid().nullable().optional(),
    file_name: z.string().trim().min(1).max(180),
    mime_type: z.string().trim().min(1).max(128),
    local_path: z.string().trim().min(1).max(500).optional(),
    base64_data: z.string().min(1).optional(),
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    alt_text: z.string().trim().max(300).optional(),
  })
  .strict()
  .refine((att) => Boolean(att.local_path) !== Boolean(att.base64_data), {
    path: ['local_path'],
    message: 'Attachment must provide exactly one of local_path or base64_data',
  });

const importQuestion = examQuestionInputSchema.extend({
  id: z.uuid(),
  accepted_answers: z.array(z.string().trim().min(1).max(200)).max(12).optional(),
  rubric: examQuestionRubricSchema.nullable().optional(),
  cefr_level: z.enum(CEFR_LEVELS).optional(),
  topics: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
  transcript: z.string().trim().max(6000).nullable().optional(),
  audio_attachment_id: z.uuid().nullable().optional(),
});

const importPaper = createTeacherPaperInput
  .pick({
    title: true,
    summary: true,
    exam_track: true,
    cefr_level: true,
    pass_percent: true,
    duration_minutes: true,
  })
  .extend({
    id: z.uuid(),
    is_timed: z.boolean().optional(),
    title: z.string().trim().min(2).max(160),
    topics: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
    source: examSourceMetadataSchema,
    attachments: z.array(importAttachmentSchema).max(20).optional(),
    questions: z.array(importQuestion).min(1).max(50),
  });

const importManifest = z
  .object({
    schema_version: z.union([z.literal(1), z.literal(2)]),
    papers: z.array(importPaper).min(1).max(200),
  })
  .strict();

export interface ImportIssue {
  path: string;
  reason: string;
  message: string;
  axis?: 'difficulty' | 'accuracy' | 'copyright' | 'rubric' | undefined;
}

export interface PreparedAttachment {
  id: string;
  question_id: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  body: Buffer;
  relativeKey: string;
  alt_text?: string | undefined;
}

export interface UploadedAttachment extends PreparedAttachment {
  key: string;
  uploaded: boolean;
}

export interface PreparePracticeBankOptions {
  /** Base directory for resolving attachment local_path entries (CLI-only; omitted for web uploads). */
  baseDir?: string | undefined;
  /** Maximum bytes allowed per attachment binary. */
  maxAttachmentBytes?: number | undefined;
}

export class PracticeManifestError extends Error {
  constructor(readonly issues: ImportIssue[]) {
    super(
      'Invalid practice manifest: ' +
        issues
          .slice(0, 10)
          .map((issue) => `${issue.path}: ${issue.message}`)
          .join(', '),
    );
  }
}

function resolveAttachmentBuffer(
  att: z.infer<typeof importAttachmentSchema>,
  pathPrefix: string,
  maxAttachmentBytes: number,
  options?: PreparePracticeBankOptions,
): Buffer {
  if (att.base64_data) {
    const clean = att.base64_data.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 === 1) {
      throw new PracticeManifestError([
        {
          path: `${pathPrefix}.base64_data`,
          reason: 'invalid_attachment',
          message: 'Attachment base64_data is not valid base64',
        },
      ]);
    }
    const estimatedBytes = Math.floor((clean.length * 3) / 4);
    if (estimatedBytes > maxAttachmentBytes + 4) {
      throw new PracticeManifestError([
        {
          path: `${pathPrefix}.base64_data`,
          reason: 'attachment_too_large',
          message: `Attachment exceeds maximum allowed size (${maxAttachmentBytes} bytes)`,
        },
      ]);
    }
    return Buffer.from(clean, 'base64');
  }
  const localPath = att.local_path ?? '';
  if (!options?.baseDir) {
    throw new PracticeManifestError([
      {
        path: `${pathPrefix}.local_path`,
        reason: 'invalid_attachment_source',
        message:
          'Local file paths are only permitted during CLI import; use base64_data for API uploads',
      },
    ]);
  }
  if (localPath.includes('\0') || isAbsolute(localPath)) {
    throw new PracticeManifestError([
      {
        path: `${pathPrefix}.local_path`,
        reason: 'invalid_attachment_path',
        message: 'Attachment local_path must be a safe relative path inside the manifest directory',
      },
    ]);
  }
  const rootDir = resolve(options.baseDir);
  const fullPath = resolve(rootDir, localPath);
  const rel = relative(rootDir, fullPath);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new PracticeManifestError([
      {
        path: `${pathPrefix}.local_path`,
        reason: 'invalid_attachment_path',
        message: 'Attachment local_path escapes the manifest base directory',
      },
    ]);
  }
  let realFullPath: string;
  try {
    const realRoot = realpathSync(rootDir);
    realFullPath = realpathSync(fullPath);
    const realRel = relative(realRoot, realFullPath);
    if (!realRel || realRel.startsWith('..') || isAbsolute(realRel)) {
      throw new PracticeManifestError([
        {
          path: `${pathPrefix}.local_path`,
          reason: 'invalid_attachment_path',
          message: 'Attachment local_path symlink escapes the manifest base directory',
        },
      ]);
    }
  } catch (err) {
    if (err instanceof PracticeManifestError) throw err;
    throw new PracticeManifestError([
      {
        path: `${pathPrefix}.local_path`,
        reason: 'missing_attachment_file',
        message: `Attachment file not found: ${localPath}`,
      },
    ]);
  }
  try {
    return readFileSync(realFullPath);
  } catch {
    throw new PracticeManifestError([
      {
        path: `${pathPrefix}.local_path`,
        reason: 'missing_attachment_file',
        message: `Attachment file not found: ${localPath}`,
      },
    ]);
  }
}

export function preparePracticeBank(input: unknown, options?: PreparePracticeBankOptions) {
  const parsed = importManifest.safeParse(input);
  if (!parsed.success) {
    throw new PracticeManifestError(
      parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        reason: String(issue.code === 'custom' ? (issue.params?.reason ?? issue.code) : issue.code),
        message: issue.message,
      })),
    );
  }

  const schemaVersion = parsed.data.schema_version;
  const maxAttachmentBytes = options?.maxAttachmentBytes ?? DEFAULT_MAX_ATTACHMENT_BYTES;
  const ids = new Set<string>();
  const allIssues: ImportIssue[] = [];

  const preparedPapers = parsed.data.papers.map(
    ({ questions, attachments: rawAttachments, ...paper }, paperIndex) => {
      const paperPrefix = `papers.${paperIndex}`;
      const questionIds = new Set<string>();

      for (const [candidate, path] of [
        [paper.id, `${paperPrefix}.id`] as const,
        ...questions.map((q, i) => [q.id, `${paperPrefix}.questions.${i}.id`] as const),
        ...(rawAttachments ?? []).map(
          (a, i) => [a.id, `${paperPrefix}.attachments.${i}.id`] as const,
        ),
      ]) {
        if (candidate !== candidate.toLowerCase() || ids.has(candidate)) {
          allIssues.push({
            path,
            reason: 'invalid_id',
            message: 'Expected a unique lowercase UUID',
          });
        } else {
          ids.add(candidate);
        }
      }
      for (const q of questions) questionIds.add(q.id);

      const preparedAttachments: PreparedAttachment[] = [];
      for (const [attIdx, att] of (rawAttachments ?? []).entries()) {
        const attPath = `${paperPrefix}.attachments.${attIdx}`;
        if (att.question_id && !questionIds.has(att.question_id)) {
          allIssues.push({
            path: `${attPath}.question_id`,
            reason: 'invalid_attachment_ref',
            message: `Attachment references unknown question_id ${att.question_id}`,
          });
          continue;
        }
        let buffer: Buffer;
        try {
          buffer = resolveAttachmentBuffer(att, attPath, maxAttachmentBytes, options);
        } catch (err) {
          if (err instanceof PracticeManifestError) {
            allIssues.push(...err.issues);
            continue;
          }
          throw err;
        }
        let validated;
        try {
          validated = validateAttachmentUpload(
            {
              originalName: att.file_name,
              reportedMimeType: att.mime_type,
              buffer,
            },
            maxAttachmentBytes,
          );
        } catch (err) {
          allIssues.push({
            path: attPath,
            reason: err instanceof AppError ? err.code.toLowerCase() : 'invalid_attachment',
            message: err instanceof Error ? err.message : 'Invalid attachment binary',
          });
          continue;
        }
        const computedSha = sha256Hex(buffer);
        if (att.sha256 && att.sha256 !== computedSha) {
          allIssues.push({
            path: `${attPath}.sha256`,
            reason: 'attachment_checksum_mismatch',
            message: `Attachment checksum mismatch for ${att.file_name}`,
          });
          continue;
        }
        const safeSegment = sanitizeR2KeySegment(validated.fileName);
        preparedAttachments.push({
          id: att.id,
          question_id: att.question_id ?? null,
          file_name: validated.fileName,
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
          sha256: computedSha,
          body: buffer,
          relativeKey: `exams/${paper.id}/attachments/${att.id}-${safeSegment}`,
          ...(att.alt_text ? { alt_text: att.alt_text } : {}),
        });
      }

      const normalizedQuestions = questions.map((question, index) => ({
        ...question,
        passage: question.passage ?? null,
        correct_answer: question.correct_answer ?? null,
        order_index: index + 1,
        provenance: 'bank' as const,
      }));

      const validation: ContentValidationReport = validatePaperContent({
        mode: 'bank',
        paperPathPrefix: paperPrefix,
        title: paper.title,
        summary: paper.summary,
        exam_track: paper.exam_track,
        cefr_level: paper.cefr_level,
        duration_minutes: paper.duration_minutes,
        pass_percent: paper.pass_percent,
        source: paper.source,
        questions: normalizedQuestions,
        attachments: preparedAttachments.map((a) => ({
          id: a.id,
          question_id: a.question_id,
          mime_type: a.mime_type,
          file_name: a.file_name,
        })),
        requireStructuredRubric: schemaVersion >= 2,
        requireLicense: schemaVersion >= 2,
        nowIso: `${paper.source.verified_on}T00:00:00.000Z`,
      });

      if (!validation.passed) {
        for (const issue of validation.issues) {
          allIssues.push({
            path: issue.path,
            reason: issue.reason,
            message: issue.message,
            axis: issue.axis,
          });
        }
      }

      const payload: SerializedPaperPayload & { paper: typeof paper } = {
        version: schemaVersion,
        paper,
        validation,
        questions: normalizedQuestions,
      };
      const body = Buffer.from(JSON.stringify(payload), 'utf8');
      const sha256 = sha256Hex(body);
      return {
        schema_version: schemaVersion,
        paper,
        questions: payload.questions,
        attachments: preparedAttachments,
        validation,
        body,
        sha256,
        relativeKey: `exams/${paper.id}/practice-${sha256}.json`,
      };
    },
  );

  if (allIssues.length > 0) {
    throw new PracticeManifestError(allIssues);
  }
  return preparedPapers;
}

export type PreparedPaper = ReturnType<typeof preparePracticeBank>[number];
export type UploadedPaper = Omit<PreparedPaper, 'attachments'> & {
  key: string;
  uploaded: boolean;
  attachments: UploadedAttachment[];
};
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';

export async function uploadPracticeBank(
  storage: R2StorageService,
  prepared: readonly PreparedPaper[],
): Promise<UploadedPaper[]> {
  for (const paper of prepared) {
    if (paper.body.length > storage.maxUploadBytes) {
      throw new AppError(413, 'ATTACHMENT_TOO_LARGE');
    }
    for (const att of paper.attachments) {
      if (att.body.length > storage.maxUploadBytes) {
        throw new AppError(
          413,
          'ATTACHMENT_TOO_LARGE',
          `Attachment ${att.file_name} exceeds R2 max upload size`,
        );
      }
    }
  }
  const uploadedPapers: UploadedPaper[] = [];
  for (let index = 0; index < prepared.length; index += 4) {
    const batch = await Promise.all(
      prepared.slice(index, index + 4).map(async (paper) => {
        const uploadedAttachments: UploadedAttachment[] = [];
        for (const att of paper.attachments) {
          const attKey = storage.buildKey(att.relativeKey);
          const existingAtt = await storage.getObject(attKey).catch((error: unknown) => {
            if (error instanceof AppError && error.status === 404) return null;
            throw error;
          });
          if (!existingAtt) {
            await storage.putObject({
              relativeKey: att.relativeKey,
              body: att.body,
              contentType: att.mime_type,
              cacheControl: 'private, max-age=86400',
            });
          }
          const remoteAtt = existingAtt ?? (await storage.getObject(attKey));
          if (
            !remoteAtt.body.equals(att.body) ||
            remoteAtt.contentType.split(';')[0]?.trim().toLowerCase() !==
              att.mime_type.toLowerCase()
          ) {
            throw new AppError(
              502,
              'R2_DOWNLOAD_FAILED',
              `R2 verification failed for attachment ${att.id} (${att.file_name})`,
            );
          }
          uploadedAttachments.push({
            ...att,
            key: attKey,
            uploaded: existingAtt === null,
          });
        }

        const key = storage.buildKey(paper.relativeKey);
        const existing = await storage.getObject(key).catch((error: unknown) => {
          if (error instanceof AppError && error.status === 404) return null;
          throw error;
        });
        if (!existing) {
          await storage.putObject({
            relativeKey: paper.relativeKey,
            body: paper.body,
            contentType: JSON_CONTENT_TYPE,
            cacheControl: 'private, no-store',
          });
        }
        const remote = existing ?? (await storage.getObject(key));
        if (
          !remote.body.equals(paper.body) ||
          remote.contentType.split(';')[0]?.trim() !== 'application/json'
        ) {
          throw new AppError(
            502,
            'R2_DOWNLOAD_FAILED',
            `R2 verification failed for paper ${paper.paper.id}`,
          );
        }
        return {
          ...paper,
          attachments: uploadedAttachments,
          key,
          uploaded: existing === null,
        };
      }),
    );
    uploadedPapers.push(...batch);
  }
  return uploadedPapers;
}

export interface PersistPracticeBankOptions {
  onContentIndexSync?: ((result: LearningContentIndexSyncResult) => void) | undefined;
}

export async function persistPracticeBank(
  tx: SqlClient,
  repo: ExamsRepository,
  uploadedPapers: readonly UploadedPaper[],
  status: 'draft' | 'published',
  uploadedBy: string | null = null,
  options?: PersistPracticeBankOptions,
): Promise<string[]> {
  await tx.query('SELECT pg_advisory_xact_lock(741902313)');
  const changed: string[] = [];
  const touchedPaperIds: string[] = [];
  for (const {
    schema_version,
    paper,
    questions,
    attachments,
    validation,
    key,
    sha256,
  } of uploadedPapers) {
    touchedPaperIds.push(paper.id);
    const existing = await repo.findPaper(tx, paper.id, true);
    if (existing) {
      if (
        existing.source_type !== 'bank' ||
        existing.content_r2_key !== key ||
        existing.content_sha256 !== sha256
      ) {
        throw new AppError(
          409,
          'PRACTICE_BANK_IMPORT_CONFLICT',
          `Paper ${paper.id} has different content`,
        );
      }
      for (const att of attachments) {
        await repo.upsertBankAttachment(tx, {
          id: att.id,
          paper_id: paper.id,
          question_id: att.question_id,
          uploaded_by: uploadedBy,
          file_name: att.file_name,
          mime_type: att.mime_type,
          size_bytes: att.size_bytes,
          sha256: att.sha256,
          r2_key: att.key,
        });
      }
      if (existing.status === 'draft' && status === 'published') {
        await repo.updatePaper(tx, paper.id, { status });
        changed.push(paper.id);
      }
      continue;
    }

    const rubricCount = questions.filter((q) => Boolean(q.rubric)).length;
    await repo.insertPaperWithQuestions(tx, {
      ...paper,
      source_type: 'bank',
      status,
      visibility: 'library',
      focus_skills: [...new Set(questions.map((question) => question.skill))],
      is_timed: paper.is_timed ?? false,
      author_id: null,
      enrollment_id: null,
      ai_metadata: null,
      source_metadata: {
        schema_version,
        source: paper.source,
        topics: paper.topics ?? [],
        rubric_count: rubricCount,
        attachment_count: attachments.length,
        validation: summarizeContentValidation(validation),
      },
      content_r2_key: key,
      content_sha256: sha256,
      questions: questions.map(toR2QuestionIndex),
    });

    for (const att of attachments) {
      await repo.upsertBankAttachment(tx, {
        id: att.id,
        paper_id: paper.id,
        question_id: att.question_id,
        uploaded_by: uploadedBy,
        file_name: att.file_name,
        mime_type: att.mime_type,
        size_bytes: att.size_bytes,
        sha256: att.sha256,
        r2_key: att.key,
      });
    }
    changed.push(paper.id);
  }
  const syncResult = await syncExamPapersToLearningContentIndex(tx, touchedPaperIds);
  options?.onContentIndexSync?.(syncResult);
  return changed;
}
