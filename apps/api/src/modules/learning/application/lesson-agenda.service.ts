import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { AppError, checkVersion } from '../../../shared/errors/app-error';
import { RealtimeBusService } from '../../../shared/realtime/realtime-bus.service';
import { appendAudit } from '../../audit/audit.public';
import { deliverNotification } from '../../notifications/notifications.public';
import { lessonFor } from '../../scheduling/scheduling.public';
import type { Lesson } from '../../scheduling/scheduling.public';
import { AgendaRepository } from '../infrastructure/agenda.repository';
import type { AgendaInput } from '../presentation/learning-input';

@Injectable()
export class LessonAgendaService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AgendaRepository) private readonly agendas: AgendaRepository,
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
  ) {}

  private permissions(
    actor: Actor,
    lesson: Lesson,
    enrollment: { mentor_id: string; status: 'active' | 'paused' | 'closed' } | null,
    now: Date,
  ): { isTeaching: boolean; isStudent: boolean; canEditFocus: boolean; canEditQuestions: boolean } {
    const isTeaching =
      actor.roles.includes('teacher') &&
      lesson.student_id !== actor.id &&
      (lesson.teacher_id === actor.id || enrollment?.mentor_id === actor.id);
    const isStudent = actor.roles.includes('student') && lesson.student_id === actor.id;
    const open = enrollment?.status !== 'closed';
    const canEditFocus =
      open &&
      isTeaching &&
      lesson.status === 'scheduled' &&
      now.getTime() < new Date(lesson.ends_at).getTime();
    const canEditQuestions =
      open &&
      isStudent &&
      lesson.status === 'scheduled' &&
      now.getTime() < new Date(lesson.starts_at).getTime();
    return { isTeaching, isStudent, canEditFocus, canEditQuestions };
  }

  async get(actor: Actor, lessonId: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const enrollment = await this.agendas.enrollment(tx, lesson.enrollment_id);
      const saved = await this.agendas.find(tx, lessonId);
      const perms = this.permissions(actor, lesson, enrollment, this.clock.now());
      if (saved) {
        return {
          ...saved,
          can_edit_focus: perms.canEditFocus,
          can_edit_questions: perms.canEditQuestions,
        };
      }
      const suggested = await this.agendas.firstIncompleteObjective(tx, lesson.enrollment_id);
      return {
        lesson_id: lessonId,
        focus_prompt: suggested ?? '',
        warmup_tasks: '',
        student_questions: '',
        can_edit_focus: perms.canEditFocus,
        can_edit_questions: perms.canEditQuestions,
        version: 0,
        updated_at: null,
      };
    });
  }

  async put(actor: Actor, lessonId: string, input: AgendaInput) {
    requireRole(actor, 'teacher', 'student');
    const result = await this.db.transaction(async (tx) => {
      const ref = await lessonFor(tx, actor, lessonId, 'read');
      const enrollment = await this.agendas.enrollment(tx, ref.enrollment_id, true);
      const lesson = await lessonFor(tx, actor, lessonId, 'read', true);
      const now = this.clock.now();
      const perms = this.permissions(actor, lesson, enrollment, now);
      if (!perms.isTeaching && !perms.isStudent) throw new AppError(404, 'NOT_FOUND');
      const wantsTeachingFields =
        input.focus_prompt !== undefined || input.warmup_tasks !== undefined;
      const wantsStudentFields = input.student_questions !== undefined;
      if (!wantsTeachingFields && !wantsStudentFields) throw new AppError(422, 'VALIDATION_FAILED');
      if ((wantsTeachingFields && !perms.isTeaching) || (wantsStudentFields && !perms.isStudent))
        throw new AppError(403, 'FORBIDDEN');
      if (enrollment?.status === 'closed' || lesson.status !== 'scheduled')
        throw new AppError(409, 'INVALID_STATE');
      if (wantsTeachingFields && now.getTime() >= new Date(lesson.ends_at).getTime())
        throw new AppError(409, 'AGENDA_WINDOW_CLOSED');
      if (wantsStudentFields && now.getTime() >= new Date(lesson.starts_at).getTime())
        throw new AppError(409, 'AGENDA_WINDOW_CLOSED');
      const current = await this.agendas.find(tx, lessonId, true);
      checkVersion(current?.version ?? 0, input.version);
      const defaultFocus = current
        ? current.focus_prompt
        : ((await this.agendas.firstIncompleteObjective(tx, lesson.enrollment_id)) ?? '');
      const saved = await this.agendas.put(
        tx,
        lessonId,
        input.focus_prompt !== undefined ? input.focus_prompt : defaultFocus,
        input.warmup_tasks !== undefined ? input.warmup_tasks : (current?.warmup_tasks ?? ''),
        input.student_questions !== undefined
          ? input.student_questions
          : (current?.student_questions ?? ''),
        now,
      );
      await appendAudit(tx, actor, 'lesson_agenda.updated', 'lesson', lessonId, {
        previous_version: current?.version ?? 0,
        version: saved.version,
      });
      if (wantsTeachingFields && lesson.student_id !== actor.id) {
        await deliverNotification(tx, {
          userId: lesson.student_id,
          lessonId,
          dedupeKey: `lesson:${lessonId}:agenda:v${saved.version}:${lesson.student_id}`,
          title: 'Nội dung buổi học đã được cập nhật',
          body: `${actor.display_name} vừa cập nhật trọng tâm và bài khởi động cho buổi học sắp tới.`,
          now,
          actionUrl: `/student/lich-hoc/${lessonId}`,
          entityType: 'lesson',
          entityId: lessonId,
        });
      }
      if (wantsStudentFields && lesson.teacher_id !== actor.id) {
        await deliverNotification(tx, {
          userId: lesson.teacher_id,
          lessonId,
          dedupeKey: `lesson:${lessonId}:agenda_questions:v${saved.version}:${lesson.teacher_id}`,
          title: 'Học viên gửi câu hỏi trước buổi học',
          body: `${actor.display_name} vừa cập nhật câu hỏi chuẩn bị cho buổi học.`,
          now,
          actionUrl: `/teacher/buoi-hoc/${lessonId}`,
          entityType: 'lesson',
          entityId: lessonId,
        });
      }
      return {
        studentId: lesson.student_id,
        teacherId: lesson.teacher_id,
        output: {
          ...saved,
          can_edit_focus: perms.canEditFocus,
          can_edit_questions: perms.canEditQuestions,
        },
      };
    });
    if (this.realtime) {
      const updatedAtIso = new Date(result.output.updated_at).toISOString();
      const recipients = [...new Set([result.studentId, result.teacherId])];
      for (const userId of recipients) {
        await this.realtime.publishAfterCommit(userId, 'classroom.agenda', {
          lesson_id: lessonId,
          updated_at: updatedAtIso,
        });
      }
    }
    return result.output;
  }
}
