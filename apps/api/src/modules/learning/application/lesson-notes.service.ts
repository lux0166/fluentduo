import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { Transaction } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { syncLessonNoteReviewCards } from '../../ai/infrastructure/review-card-sync';
import { lessonFor } from '../../scheduling/scheduling.public';
import type { Lesson } from '../../scheduling/scheduling.public';
import { appendAudit } from '../../audit/audit.public';
import {
  cancelPendingSpacedReview,
  deliverNotification,
  scheduleSpacedReview,
} from '../../notifications/notifications.public';
import { NotesRepository } from '../infrastructure/notes.repository';
import type { NoteInput } from '../presentation/learning-input';

type PutNoteInput = Omit<NoteInput, 'error_items' | 'takeaways'> & {
  error_items?: NoteInput['error_items'] | undefined;
  takeaways?: NoteInput['takeaways'] | undefined;
};

export const PCE_STAGE4_TRIGGER = Symbol('PCE_STAGE4_TRIGGER');

export interface Stage4RemedialTrigger {
  triggerStage4Remedial(bookedLessonId: string): Promise<unknown>;
}

@Injectable()
export class LessonNotesService {
  private readonly logger = new Logger(LessonNotesService.name);

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(NotesRepository) private readonly notes: NotesRepository,
    @Optional()
    @Inject(PCE_STAGE4_TRIGGER)
    private readonly stage4Trigger?: Stage4RemedialTrigger,
  ) {}

  private async enqueueStage4Remedial(bookedLessonId: string): Promise<void> {
    if (!this.stage4Trigger) return;
    try {
      await this.stage4Trigger.triggerStage4Remedial(bookedLessonId);
    } catch (error) {
      this.logger.warn(
        `Non-blocking Stage 4 remedial trigger failed for lesson ${bookedLessonId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  async get(actor: Actor, lessonId: string) {
    await lessonFor(this.db, actor, lessonId, 'read');
    return required(await this.notes.find(this.db, lessonId));
  }
  async put(actor: Actor, lessonId: string, input: PutNoteInput) {
    let shouldTriggerStage4 = false;
    const savedNote = await this.db.transaction(async (tx) => {
      const prior = await lessonFor(tx, actor, lessonId, 'teach');
      const enrollment = required(
        (
          await tx.query<{ status: string }>(
            'SELECT status FROM enrollments WHERE id=$1 FOR UPDATE',
            [prior.enrollment_id],
          )
        ).rows[0],
      );
      const lesson = await lessonFor(tx, actor, lessonId, 'teach', true);
      if (enrollment.status === 'closed' || lesson.status === 'cancelled')
        throw new AppError(409, 'INVALID_STATE');
      const current = await this.notes.find(tx, lessonId, true);
      checkVersion(current?.version ?? 0, input.version);
      const now = this.clock.now();
      const note = await this.notes.put(
        tx,
        lessonId,
        input.summary,
        input.strengths,
        input.improvements,
        now,
        input.error_items ?? [],
        input.takeaways ?? [],
      );
      if (
        enrollment.status === 'active' &&
        (note.error_items.length > 0 || note.takeaways.length > 0)
      ) {
        await syncLessonNoteReviewCards(tx, lesson.enrollment_id, lesson.student_id, now);
      }
      if (enrollment.status === 'active') {
        shouldTriggerStage4 = true;
      }
      if (lesson.status === 'completed') {
        if (note.error_items.length > 0 || note.takeaways.length > 0)
          await scheduleSpacedReview(tx, lesson);
        else await cancelPendingSpacedReview(tx, lesson);
      }
      await appendAudit(tx, actor, 'lesson_note.updated', 'lesson', lessonId, {
        previous_version: current?.version ?? 0,
        version: note.version,
      });
      if (lesson.student_id !== actor.id) {
        await deliverNotification(tx, {
          userId: lesson.student_id,
          lessonId,
          dedupeKey: `lesson:${lessonId}:notes:v${note.version}:${lesson.student_id}`,
          title: 'Giáo viên đã cập nhật ghi chú buổi học',
          body: `${actor.display_name} vừa cập nhật nhận xét và ghi chú cho buổi học của bạn.`,
          now,
          actionUrl: `/student/lich-hoc/${lessonId}`,
          entityType: 'lesson',
          entityId: lessonId,
        });
      }
      return note;
    });
    if (shouldTriggerStage4) {
      await this.enqueueStage4Remedial(lessonId);
    }
    return savedNote;
  }
  async complete(
    tx: Transaction,
    actor: Actor,
    lessonId: string,
    summary: string,
    completedLesson?: Lesson,
  ): Promise<void> {
    const lesson = completedLesson ?? (await lessonFor(tx, actor, lessonId, 'teach'));
    const current = await this.notes.find(tx, lessonId, true);
    const note = await this.notes.put(
      tx,
      lessonId,
      summary,
      current?.strengths ?? '',
      current?.improvements ?? '',
      this.clock.now(),
    );
    if (lesson.status === 'completed' && (note.error_items.length > 0 || note.takeaways.length > 0))
      await scheduleSpacedReview(tx, lesson);
    await appendAudit(tx, actor, 'lesson_note.completed', 'lesson', lessonId, {
      previous_version: current?.version ?? 0,
      version: note.version,
    });
  }
}
