import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, isAdminWithPermission } from '../../shared/authorization/actor';
import { Database } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import { sha256Hex } from '../../shared/storage/r2-sigv4';
import { appendAudit } from '../audit/audit.public';
import { hasVerifiedAudioForQuestion } from './content-validation.policy';
import type { SerializedPaperPayload } from './exam-content.store';
import { EXAM_STATUSES, examPaperSummaryOutputSchema } from './exams.dto';
import { ExamsRepository, type ExamPaperRow } from './exams.repository';
import { syncExamPaperToLearningContentIndex } from './learning-content-index-sync';
import {
  persistPracticeBank,
  PracticeManifestError,
  preparePracticeBank,
  uploadPracticeBank,
} from './practice-bank-import';

export const PRACTICE_BANK_FILE_LIMIT = 1024 * 1024;
const MAX_PAPERS = 20;
const PAGE_SIZE = 25;

export const bankListQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    status: z.enum(EXAM_STATUSES).optional(),
  })
  .strict();
const bankPaper = examPaperSummaryOutputSchema.pick({
  id: true,
  title: true,
  exam_track: true,
  cefr_level: true,
  duration_minutes: true,
  question_count: true,
  is_timed: true,
  status: true,
  stored_in_r2: true,
});
export const bankListOutput = z
  .object({ papers: z.array(bankPaper), has_more: z.boolean() })
  .strict();
export const bankPreviewOutput = z
  .object({
    papers: z.array(
      bankPaper.omit({ status: true, stored_in_r2: true }).extend({
        publisher: z.string(),
        source_url: z.string().nullable(),
      }),
    ),
    issues: z.array(
      z
        .object({
          path: z.string(),
          reason: z.string(),
          message: z.string(),
          axis: z.enum(['difficulty', 'accuracy', 'copyright', 'rubric']).optional(),
        })
        .strict(),
    ),
  })
  .strict();
export const bankImportOutput = z
  .object({ inserted: z.number().int().min(0), existing: z.number().int().min(0) })
  .strict();
export const bankPublishOutput = z.object({ status: z.literal('published') }).strict();

export function assertPracticeBankManager(actor: Actor): void {
  if (!isAdminWithPermission(actor, 'academics.manage')) throw new AppError(403, 'FORBIDDEN');
}

function prepareFile(file: Buffer) {
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(file));
  } catch {
    throw new PracticeManifestError([
      { path: 'file', reason: 'invalid_json', message: 'Use a valid UTF-8 JSON file' },
    ]);
  }
  const prepared = preparePracticeBank(input);
  if (prepared.length > MAX_PAPERS) {
    throw new PracticeManifestError([
      { path: 'papers', reason: 'too_big', message: 'Upload up to 20 papers per file' },
    ]);
  }
  return prepared;
}

function requireBankPaper(row: ExamPaperRow | null): ExamPaperRow {
  if (!row || row.source_type !== 'bank' || row.visibility !== 'library') {
    throw new AppError(404, 'NOT_FOUND');
  }
  return row;
}

@Injectable()
export class AdminPracticeBankService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(ExamsRepository) private readonly repo: ExamsRepository,
    @Inject(R2StorageService) private readonly storage: R2StorageService,
  ) {}

  async list(query: z.infer<typeof bankListQuery>): Promise<z.infer<typeof bankListOutput>> {
    const rows = await this.repo.listBankPapersForAdmin(
      this.db,
      (query.page - 1) * PAGE_SIZE,
      PAGE_SIZE + 1,
      query.status ?? null,
    );
    return {
      has_more: rows.length > PAGE_SIZE,
      papers: rows.slice(0, PAGE_SIZE).map((row) => ({
        id: row.id,
        title: row.title,
        exam_track: row.exam_track,
        cefr_level: row.cefr_level,
        duration_minutes: row.duration_minutes,
        question_count: row.question_count,
        is_timed: row.is_timed,
        status: row.status,
        stored_in_r2: Boolean(row.content_r2_key),
      })),
    };
  }

  preview(file: Buffer): z.infer<typeof bankPreviewOutput> {
    try {
      return {
        issues: [],
        papers: prepareFile(file).map(({ paper, questions }) => ({
          id: paper.id,
          title: paper.title,
          exam_track: paper.exam_track,
          cefr_level: paper.cefr_level,
          duration_minutes: paper.duration_minutes,
          question_count: questions.length,
          is_timed: paper.is_timed ?? false,
          publisher: paper.source.publisher,
          source_url: paper.source.url ?? null,
        })),
      };
    } catch (error) {
      if (!(error instanceof PracticeManifestError)) throw error;
      return {
        papers: [],
        issues: error.issues.slice(0, 100).map(({ path, reason, message, axis }) => ({
          path,
          reason,
          message,
          ...(axis ? { axis } : {}),
        })),
      };
    }
  }

  async importDrafts(actor: Actor, file: Buffer): Promise<z.infer<typeof bankImportOutput>> {
    let prepared;
    try {
      prepared = prepareFile(file);
    } catch (error) {
      if (!(error instanceof PracticeManifestError)) throw error;
      throw new AppError(422, 'PRACTICE_BANK_INVALID_FILE');
    }
    const uploaded = await uploadPracticeBank(this.storage, prepared);
    return this.db.transaction(async (tx) => {
      const inserted = await persistPracticeBank(tx, this.repo, uploaded, 'draft', actor.id);
      for (const id of inserted) {
        await appendAudit(tx, actor, 'exam.bank_imported', 'exam_paper', id, { status: 'draft' });
      }
      return { inserted: inserted.length, existing: uploaded.length - inserted.length };
    });
  }

  async publish(actor: Actor, id: string): Promise<z.infer<typeof bankPublishOutput>> {
    let draft = requireBankPaper(await this.repo.findPaper(this.db, id));
    if (draft.status === 'published') {
      const locked = await this.db.transaction(async (tx) => {
        const current = requireBankPaper(await this.repo.findPaper(tx, id, true));
        if (current.status === 'published') {
          await syncExamPaperToLearningContentIndex(tx, current.id);
        }
        return current;
      });
      if (locked.status === 'published') return { status: 'published' };
      draft = locked;
    }
    if (draft.status !== 'draft' || !draft.content_r2_key || !draft.content_sha256) {
      throw new AppError(409, 'PRACTICE_BANK_CONTENT_UNAVAILABLE');
    }
    const content = await this.storage.getObject(draft.content_r2_key).catch((error: unknown) => {
      if (error instanceof AppError && error.status === 404) {
        throw new AppError(409, 'PRACTICE_BANK_CONTENT_UNAVAILABLE');
      }
      throw error;
    });
    if (sha256Hex(content.body) !== draft.content_sha256) {
      throw new AppError(409, 'PRACTICE_BANK_CONTENT_UNAVAILABLE');
    }
    const attachments = await this.repo.listAttachmentsForPaper(this.db, draft.id);
    for (const att of attachments) {
      const attObj = await this.storage.getObject(att.r2_key).catch((error: unknown) => {
        if (error instanceof AppError && error.status === 404) {
          throw new AppError(409, 'PRACTICE_BANK_CONTENT_UNAVAILABLE');
        }
        throw error;
      });
      if (sha256Hex(attObj.body) !== att.sha256) {
        throw new AppError(409, 'PRACTICE_BANK_CONTENT_UNAVAILABLE');
      }
    }
    let parsedPayload: Partial<SerializedPaperPayload> | null = null;
    try {
      parsedPayload = JSON.parse(content.body.toString('utf8')) as Partial<SerializedPaperPayload>;
    } catch {
      throw new AppError(409, 'PRACTICE_BANK_CONTENT_UNAVAILABLE');
    }
    const payloadQuestions = Array.isArray(parsedPayload?.questions) ? parsedPayload.questions : [];
    const listeningMissingAudio = payloadQuestions.some(
      (q) =>
        q.skill === 'listening' &&
        !hasVerifiedAudioForQuestion(
          q,
          attachments.map((att) => ({
            id: att.id,
            question_id: att.question_id,
            mime_type: att.mime_type,
            file_name: att.file_name,
          })),
        ),
    );
    if (listeningMissingAudio) {
      throw new AppError(409, 'PRACTICE_BANK_CONTENT_UNAVAILABLE');
    }
    return this.db.transaction(async (tx) => {
      const current = requireBankPaper(await this.repo.findPaper(tx, id, true));
      if (current.status === 'published') {
        await syncExamPaperToLearningContentIndex(tx, id);
        return { status: 'published' };
      }
      if (
        current.status !== 'draft' ||
        current.version !== draft.version ||
        current.content_r2_key !== draft.content_r2_key ||
        current.content_sha256 !== draft.content_sha256
      ) {
        throw new AppError(409, 'VERSION_CONFLICT');
      }
      if (payloadQuestions.some((q) => q.skill === 'listening')) {
        const currentAttachments = await this.repo.listAttachmentsForPaper(tx, id);
        const stillHasAudio = payloadQuestions
          .filter((q) => q.skill === 'listening')
          .every((q) =>
            hasVerifiedAudioForQuestion(
              q,
              currentAttachments.map((att) => ({
                id: att.id,
                question_id: att.question_id,
                mime_type: att.mime_type,
                file_name: att.file_name,
              })),
            ),
          );
        if (!stillHasAudio) {
          throw new AppError(409, 'PRACTICE_BANK_CONTENT_UNAVAILABLE');
        }
      }
      await this.repo.updatePaper(tx, id, { status: 'published' });
      await syncExamPaperToLearningContentIndex(tx, id);
      await appendAudit(tx, actor, 'exam.bank_published', 'exam_paper', id, {});
      return { status: 'published' };
    });
  }
}
