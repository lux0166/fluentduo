import { z } from 'zod';
import { httpsPublicUrl } from '../../bootstrap/input';
import { toR2QuestionIndex, type SerializedPaperPayload } from './exam-content.store';
import { createTeacherPaperInput, examQuestionInputSchema } from './exams.dto';
import { normalizeShortAnswer } from './exams.policy';
import type { ExamsRepository } from './exams.repository';
import { AppError } from '../../shared/errors/app-error';
import type { R2StorageService } from '../../shared/storage/r2-storage.service';
import { sha256Hex } from '../../shared/storage/r2-sigv4';

import type { SqlClient } from '../../shared/database/database';

const importQuestion = examQuestionInputSchema.extend({ id: z.uuid() }).superRefine((q, ctx) => {
  if (q.skill === 'listening') {
    ctx.addIssue({
      code: 'custom',
      path: ['skill'],
      message: 'Listening questions require a separately verified audio asset',
      params: { reason: 'missing_audio' },
    });
  }
  const answer = normalizeShortAnswer(q.correct_answer);
  const keys = q.options.map((option) => normalizeShortAnswer(option.key));
  const uniqueKeys = new Set(keys);
  const valid =
    (q.question_type === 'mcq' &&
      keys.length >= 2 &&
      uniqueKeys.size === keys.length &&
      keys.every(Boolean) &&
      uniqueKeys.has(answer)) ||
    (q.question_type === 'true_false' &&
      keys.length === 2 &&
      uniqueKeys.has('true') &&
      uniqueKeys.has('false') &&
      uniqueKeys.has(answer)) ||
    (q.question_type === 'short_answer' && keys.length === 0 && Boolean(answer)) ||
    (q.question_type === 'essay' && keys.length === 0 && q.correct_answer == null);
  if (!valid) {
    ctx.addIssue({
      code: 'custom',
      path: ['correct_answer'],
      message: 'Answer and choices must match the question type',
      params: {
        reason: q.question_type !== 'essay' && !answer ? 'missing_answer' : 'invalid_answer',
      },
    });
  }
});

const importSource = z
  .object({
    publisher: z.string().trim().min(1).max(160),
    title: z.string().trim().min(1).max(300),
    url: httpsPublicUrl.optional(),
    rights_url: httpsPublicUrl.optional(),
    usage: z.string().trim().min(1).max(600),
    verified_on: z.iso.date(),
  })
  .strict()
  .refine((source) => Boolean(source.url) === Boolean(source.rights_url), {
    path: ['rights_url'],
    message: 'External sources require both the source URL and its rights reference',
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
    source: importSource,
    questions: z.array(importQuestion).min(1).max(50),
  });

const importManifest = z
  .object({ schema_version: z.literal(1), papers: z.array(importPaper).min(1).max(100) })
  .strict();

interface ImportIssue {
  path: string;
  reason: string;
  message: string;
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

export function preparePracticeBank(input: unknown) {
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
  const ids = new Set<string>();
  return parsed.data.papers.map(({ questions, ...paper }, paperIndex) => {
    const payload: SerializedPaperPayload & { paper: typeof paper } = {
      version: 1,
      paper,
      questions: questions.map((question, index) => ({
        ...question,
        passage: question.passage ?? null,
        correct_answer: question.correct_answer ?? null,
        order_index: index + 1,
      })),
    };
    for (const [{ id }, path] of [
      [paper, `papers.${paperIndex}.id`] as const,
      ...questions.map(
        (question, i) => [question, `papers.${paperIndex}.questions.${i}.id`] as const,
      ),
    ]) {
      if (id !== id.toLowerCase() || ids.has(id)) {
        throw new PracticeManifestError([
          { path, reason: 'invalid_id', message: 'Expected a unique lowercase UUID' },
        ]);
      }
      ids.add(id);
    }
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const sha256 = sha256Hex(body);
    return {
      paper,
      questions: payload.questions,
      body,
      sha256,
      relativeKey: `exams/${paper.id}/practice-${sha256}.json`,
    };
  });
}

type PreparedPaper = ReturnType<typeof preparePracticeBank>[number];
export type UploadedPaper = PreparedPaper & { key: string; uploaded: boolean };
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';

export async function uploadPracticeBank(
  storage: R2StorageService,
  prepared: readonly PreparedPaper[],
): Promise<UploadedPaper[]> {
  for (const paper of prepared) {
    if (paper.body.length > storage.maxUploadBytes) {
      throw new AppError(413, 'ATTACHMENT_TOO_LARGE');
    }
  }
  const uploadedPapers: UploadedPaper[] = [];
  for (let index = 0; index < prepared.length; index += 4) {
    const batch = await Promise.all(
      prepared.slice(index, index + 4).map(async (paper) => {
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
        return { ...paper, key, uploaded: existing === null };
      }),
    );
    uploadedPapers.push(...batch);
  }
  return uploadedPapers;
}

export async function persistPracticeBank(
  tx: SqlClient,
  repo: ExamsRepository,
  uploadedPapers: readonly UploadedPaper[],
  status: 'draft' | 'published',
): Promise<string[]> {
  await tx.query('SELECT pg_advisory_xact_lock(741902313)');
  const changed: string[] = [];
  for (const { paper, questions, key, sha256 } of uploadedPapers) {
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
      if (existing.status === 'draft' && status === 'published') {
        await repo.updatePaper(tx, paper.id, { status });
        changed.push(paper.id);
      }
      continue;
    }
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
      content_r2_key: key,
      content_sha256: sha256,
      questions: questions.map(toR2QuestionIndex),
    });
    changed.push(paper.id);
  }
  return changed;
}
