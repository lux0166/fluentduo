import { Inject, Injectable } from '@nestjs/common';
import { isAdmin, requireRole } from '../../../shared/authorization/actor';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, required } from '../../../shared/errors/app-error';
import { lessonFor } from '../../scheduling/scheduling.public';
import { appendAudit } from '../../audit/audit.public';
import { QualityRepository } from '../infrastructure/quality.repository';
import type { FeedbackInput, QualityQuery } from '../presentation/quality.contract';
const DAY_MS = 24 * 60 * 60 * 1000;
const FEEDBACK_WINDOW_DAYS = 30;
const MAX_REPORT_WINDOW_DAYS = 90;
const MINIMUM_FEEDBACK_COUNT = 3;
@Injectable()
export class QualityService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(QualityRepository) private readonly repo: QualityRepository,
  ) {}
  async getFeedback(actor: Actor, lessonId: string) {
    requireRole(actor, 'admin', 'student');
    return this.db.transaction(async (tx) => {
      const lesson = await lessonFor(tx, actor, lessonId, 'read', true);
      if (!isAdmin(actor) && actor.id !== lesson.student_id) throw new AppError(404, 'NOT_FOUND');
      return required(await this.repo.feedback(tx, lessonId));
    });
  }
  async submit(actor: Actor, lessonId: string, input: FeedbackInput) {
    requireRole(actor, 'student');
    return this.db.transaction(async (tx) => {
      const lesson = await lessonFor(tx, actor, lessonId, 'read', true);
      if (actor.id !== lesson.student_id) throw new AppError(404, 'NOT_FOUND');
      const now = this.clock.now();
      if (lesson.status !== 'completed' || lesson.ended_at === null)
        throw new AppError(409, 'LESSON_NOT_COMPLETED');
      if (
        now.getTime() < lesson.ended_at.getTime() ||
        now.getTime() - lesson.ended_at.getTime() > FEEDBACK_WINDOW_DAYS * DAY_MS
      )
        throw new AppError(409, 'FEEDBACK_WINDOW_CLOSED');
      if (await this.repo.feedback(tx, lessonId))
        throw new AppError(409, 'FEEDBACK_ALREADY_SUBMITTED');
      const feedback = required(
        await this.repo.create(
          tx,
          lessonId,
          input.satisfaction,
          input.content_fit,
          input.comment,
          now,
        ),
      );
      await appendAudit(tx, actor, 'lesson.feedback_submitted', 'lesson', lessonId, {});
      return feedback;
    });
  }
  async report(actor: Actor, input: QualityQuery) {
    requireRole(actor, 'admin', 'teacher');
    if (!isAdmin(actor) && actor.id !== input.teacher_id) throw new AppError(404, 'NOT_FOUND');
    const from = new Date(input.from).getTime(),
      to = new Date(input.to).getTime();
    if (to <= from || to - from > MAX_REPORT_WINDOW_DAYS * DAY_MS)
      throw new AppError(422, 'INVALID_REPORT_WINDOW');
    if (!(await this.repo.teacherExists(this.db, input.teacher_id)))
      throw new AppError(404, 'NOT_FOUND');
    const now = this.clock.now();
    const totals = required(
      await this.repo.totals(this.db, input.teacher_id, input.from, input.to, now),
    );
    const { completed, no_show, cancelled, pending_overdue, feedback_count } = totals;
    const resolved = completed + no_show + cancelled;
    const insufficient = feedback_count < MINIMUM_FEEDBACK_COUNT;
    return {
      teacher_id: input.teacher_id,
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      as_of: now,
      minimum_feedback_count: MINIMUM_FEEDBACK_COUNT,
      lessons: { completed, no_show, cancelled, pending_overdue },
      completion_rate: resolved ? completed / resolved : null,
      feedback_count,
      feedback_rate: completed ? feedback_count / completed : null,
      average_satisfaction: insufficient ? null : totals.average_satisfaction,
      average_content_fit: insufficient ? null : totals.average_content_fit,
      insufficient_data: insufficient,
    };
  }
}
