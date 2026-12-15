import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requireRole,
} from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import { deliverNotification } from '../../notifications/notifications.public';
import {
  PHRASE_MODULE_GROUPS,
  VIDEO_DRILL_MODES,
  type AssignPhraseModuleInput,
  type AssignVideoDrillInput,
  type ListPhraseModulesQuery,
  type ListVideoDrillsQuery,
  type PhraseModuleItemView,
  type PhraseModulesListView,
  type UpdatePhraseModuleProgressInput,
  type UpdateVideoDrillProgressInput,
  type VideoDrillItemView,
  type VideoDrillMode,
  type VideoDrillModeProgressView,
  type VideoDrillsListView,
} from '../ai-practice.dto';
import { scrubSensitiveText } from '../domain/context-sanitizer';
import {
  findCuratedPhraseModule,
  getPhraseGroupMetadata,
  listCuratedPhraseModules,
  type CuratedPhraseModule,
} from '../domain/phrase-studio-policy';
import {
  findCuratedVideoDrill,
  listCuratedVideoDrills,
  type CuratedVideoDrill,
} from '../domain/video-shadowing-policy';
import {
  AiLearningStudioRepository,
  type AssignedVideoRow,
  type PhraseProgressRow,
  type VideoProgressRow,
} from '../infrastructure/ai-learning-studio.repository';
import { AiPracticeRepository } from '../infrastructure/ai-practice.repository';

function mapPhraseModule(
  mod: CuratedPhraseModule,
  progress: PhraseProgressRow | undefined,
): PhraseModuleItemView {
  return {
    module_key: mod.module_key,
    group: mod.group,
    group_label_vi: mod.group_label_vi,
    title_vi: mod.title_vi,
    subtitle_vi: mod.subtitle_vi,
    cefr_level: mod.cefr_level,
    estimated_minutes: mod.estimated_minutes,
    contrast_pair: { ...mod.contrast_pair },
    rules_vi: [...mod.rules_vi],
    phrases: mod.phrases.map((p) => ({ ...p })),
    practice_questions: mod.practice_questions.map((q) => ({
      ...q,
      options: [...q.options],
    })),
    use_prompt: {
      prompt_vi: mod.use_prompt.prompt_vi,
      target_phrases: [...mod.use_prompt.target_phrases],
      model_sentences: [...mod.use_prompt.model_sentences],
    },
    completed_steps: Array.isArray(progress?.completed_steps)
      ? progress.completed_steps.map(Number).filter((n) => n >= 1 && n <= 4)
      : [],
    practice_score_pct: progress?.practice_score_pct ?? null,
    learner_sentences: Array.isArray(progress?.learner_sentences_json)
      ? progress.learner_sentences_json
      : [],
    assigned_by_teacher_id: progress?.assigned_by_teacher_id ?? null,
    assigned_at: progress?.assigned_at ?? null,
    assigned_note: progress?.assigned_note ?? null,
    completed_at: progress?.completed_at ?? null,
    updated_at: progress?.updated_at ?? null,
  };
}

function emptyModeProgress(
  mode: VideoDrillMode,
  totalSegments: number,
): VideoDrillModeProgressView {
  return {
    mode,
    completed_segments: 0,
    total_segments: Math.max(1, totalSegments),
    best_score_pct: null,
    last_segment_index: 0,
    attempts_count: 0,
    completed_at: null,
    updated_at: null,
  };
}

function mapModeProgress(
  row: VideoProgressRow | undefined,
  mode: VideoDrillMode,
  defaultTotal: number,
): VideoDrillModeProgressView {
  if (!row) return emptyModeProgress(mode, defaultTotal);
  return {
    mode,
    completed_segments: row.completed_segments,
    total_segments: Math.max(1, row.total_segments || defaultTotal),
    best_score_pct: row.best_score_pct,
    last_segment_index: row.last_segment_index,
    attempts_count: row.attempts_count,
    completed_at: row.completed_at,
    updated_at: row.updated_at,
  };
}

function buildProgressByMode(
  videoKey: string,
  segmentsCount: number,
  questionsCount: number,
  progressRows: readonly VideoProgressRow[],
): VideoDrillItemView['progress_by_mode'] {
  const byMode = new Map<VideoDrillMode, VideoProgressRow>();
  for (const row of progressRows) {
    if (row.video_key === videoKey) {
      byMode.set(row.mode, row);
    }
  }
  const segTotal = Math.max(1, segmentsCount);
  const quizTotal = Math.max(1, questionsCount);
  return {
    dictation: mapModeProgress(byMode.get('dictation'), 'dictation', segTotal),
    shadowing: mapModeProgress(byMode.get('shadowing'), 'shadowing', segTotal),
    sentence_builder: mapModeProgress(byMode.get('sentence_builder'), 'sentence_builder', segTotal),
    comprehension: mapModeProgress(byMode.get('comprehension'), 'comprehension', quizTotal),
  };
}

function mapCuratedVideo(
  clip: CuratedVideoDrill,
  progressRows: readonly VideoProgressRow[],
): VideoDrillItemView {
  return {
    video_key: clip.video_key,
    title: clip.title,
    title_vi: clip.title_vi,
    cefr_level: clip.cefr_level,
    topic: clip.topic,
    duration_seconds: clip.duration_seconds,
    speaker_accent: clip.speaker_accent,
    source_url: clip.source_url,
    is_teacher_assigned: false,
    assigned_by_teacher_id: null,
    lesson_id: null,
    teacher_note: null,
    segments: clip.segments.map((s) => ({ ...s, focus_words: [...s.focus_words] })),
    questions: clip.questions.map((q) => ({ ...q, options: [...q.options] })),
    progress_by_mode: buildProgressByMode(
      clip.video_key,
      clip.segments.length,
      clip.questions.length,
      progressRows,
    ),
  };
}

function mapAssignedVideo(
  row: AssignedVideoRow,
  progressRows: readonly VideoProgressRow[],
): VideoDrillItemView {
  const segments = Array.isArray(row.segments_json) ? row.segments_json : [];
  const questions = Array.isArray(row.questions_json) ? row.questions_json : [];
  return {
    video_key: row.video_key,
    title: row.title,
    title_vi: row.teacher_note || row.title,
    cefr_level: row.cefr_level,
    topic: row.topic || 'Bài giáo viên giao',
    duration_seconds: row.duration_seconds,
    speaker_accent: 'US',
    source_url: row.source_url,
    is_teacher_assigned: true,
    assigned_by_teacher_id: row.assigned_by_teacher_id,
    lesson_id: row.lesson_id,
    teacher_note: row.teacher_note,
    segments,
    questions,
    progress_by_mode: buildProgressByMode(
      row.video_key,
      segments.length,
      questions.length,
      progressRows,
    ),
  };
}

@Injectable()
export class AiLearningStudioService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AiPracticeRepository) private readonly practiceRepo: AiPracticeRepository,
    @Inject(AiLearningStudioRepository) private readonly studioRepo: AiLearningStudioRepository,
  ) {}

  private async verifyEnrollmentReadAccess(tx: SqlClient, actor: Actor, enrollmentId: string) {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    const isStudent = actor.roles.includes('student');
    if (!isAdmin && !isTeacher && !isStudent) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const enrollment = await this.practiceRepo.findEnrollment(tx, enrollmentId);
    if (!enrollment) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const isStudentOwner = isStudent && enrollment.student_id === actor.id;
    const isMentorOwner =
      isTeacher && enrollment.mentor_id === actor.id && enrollment.student_id !== actor.id;
    let isLessonTeacher = false;
    if (
      !isAdmin &&
      !isStudentOwner &&
      !isMentorOwner &&
      isTeacher &&
      enrollment.student_id !== actor.id
    ) {
      const lessonMatch = (
        await tx.query<{ has_lesson: boolean }>(
          `SELECT EXISTS(
             SELECT 1 FROM lesson_details l
             WHERE l.enrollment_id = $1 AND l.teacher_id = $2 AND l.status <> 'cancelled'
           ) AS has_lesson`,
          [enrollmentId, actor.id],
        )
      ).rows[0];
      isLessonTeacher = Boolean(lessonMatch?.has_lesson);
    }
    if (!isAdmin && !isStudentOwner && !isMentorOwner && !isLessonTeacher) {
      if (isTeacher && !isStudent) {
        throw new AppError(403, 'FORBIDDEN');
      }
      throw new AppError(404, 'NOT_FOUND');
    }
    return enrollment;
  }

  private async verifyTeacherOrAdminAssignAccess(
    tx: SqlClient,
    actor: Actor,
    enrollmentId: string,
  ) {
    const isAdmin = isAdminWithPermission(actor, 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!isAdmin && !isTeacher) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const enrollment = await this.practiceRepo.findEnrollment(tx, enrollmentId);
    if (!enrollment) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (!isAdmin) {
      const isMentorOwner = enrollment.mentor_id === actor.id && enrollment.student_id !== actor.id;
      let isLessonTeacher = false;
      if (!isMentorOwner && enrollment.student_id !== actor.id) {
        const lessonMatch = (
          await tx.query<{ has_lesson: boolean }>(
            `SELECT EXISTS(
               SELECT 1 FROM lesson_details l
               WHERE l.enrollment_id = $1 AND l.teacher_id = $2 AND l.status <> 'cancelled'
             ) AS has_lesson`,
            [enrollmentId, actor.id],
          )
        ).rows[0];
        isLessonTeacher = Boolean(lessonMatch?.has_lesson);
      }
      if (!isMentorOwner && !isLessonTeacher) {
        throw new AppError(403, 'FORBIDDEN');
      }
    }
    if (enrollment.status === 'closed') {
      throw new AppError(409, 'ENROLLMENT_CLOSED');
    }
    return enrollment;
  }

  // =========================================================================
  // Practical Phrase Modules 4-Step Studio
  // =========================================================================

  async listPhraseModules(
    actor: Actor,
    query: ListPhraseModulesQuery,
  ): Promise<PhraseModulesListView> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.verifyEnrollmentReadAccess(tx, actor, query.enrollment_id);
      const progressRows = await this.studioRepo.listPhraseProgress(tx, enrollment.id);
      const progressByKey = new Map(progressRows.map((row) => [row.module_key, row]));

      const allModules = listCuratedPhraseModules();
      const filtered = query.group ? allModules.filter((m) => m.group === query.group) : allModules;

      const items = filtered
        .map((mod) => mapPhraseModule(mod, progressByKey.get(mod.module_key)))
        .sort((a, b) => {
          const aAssigned = a.assigned_by_teacher_id ? 1 : 0;
          const bAssigned = b.assigned_by_teacher_id ? 1 : 0;
          return bAssigned - aAssigned;
        });

      const groups = PHRASE_MODULE_GROUPS.map((groupKey) => {
        const meta = getPhraseGroupMetadata(groupKey);
        const groupMods = allModules.filter((m) => m.group === groupKey);
        const completedCount = groupMods.filter((m) => {
          const prog = progressByKey.get(m.module_key);
          return Boolean(prog?.completed_at || (prog?.completed_steps?.length ?? 0) >= 4);
        }).length;
        return {
          key: meta.key,
          label_vi: meta.label_vi,
          description_vi: meta.description_vi,
          contrast_pair: { ...meta.contrast_pair },
          completed_count: completedCount,
          total_count: groupMods.length,
        };
      });

      return {
        enrollment_id: enrollment.id,
        groups,
        items,
      };
    });
  }

  async updatePhraseModuleProgress(
    actor: Actor,
    moduleKey: string,
    input: UpdatePhraseModuleProgressInput,
  ): Promise<PhraseModuleItemView> {
    requireRole(actor, 'student');
    const mod = findCuratedPhraseModule(moduleKey);
    if (!mod) {
      throw new AppError(404, 'NOT_FOUND');
    }

    return this.db.transaction(async (tx) => {
      const enrollment = await this.practiceRepo.findEnrollment(tx, input.enrollment_id, 'share');
      if (!enrollment || enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (enrollment.status === 'closed') {
        throw new AppError(409, 'ENROLLMENT_CLOSED');
      }
      if (enrollment.status !== 'active') {
        throw new AppError(409, 'INVALID_STATE');
      }

      const cleanSentences = (input.learner_sentences ?? [])
        .map((item) => ({
          phrase_en: scrubSensitiveText(item.phrase_en).trim().slice(0, 120),
          sentence_en: scrubSensitiveText(item.sentence_en).trim().slice(0, 400),
        }))
        .filter((item) => item.phrase_en.length > 0 && item.sentence_en.length >= 3);

      const now = this.clock.now();
      const saved = await this.studioRepo.upsertPhraseProgress(tx, {
        enrollment_id: enrollment.id,
        student_id: actor.id,
        module_key: mod.module_key,
        completed_steps: input.completed_steps ?? [],
        has_practice_score: input.practice_score_pct !== undefined,
        practice_score_pct: input.practice_score_pct ?? null,
        has_learner_sentences: input.learner_sentences !== undefined,
        learner_sentences: cleanSentences,
        mark_completed: Boolean(input.mark_completed),
        now,
      });

      await appendAudit(
        tx,
        actor,
        'ai_phrase_module.progress_updated',
        'enrollment',
        enrollment.id,
        {
          module_key: mod.module_key,
          completed_steps_count: saved.completed_steps.length,
        },
      );

      return mapPhraseModule(mod, saved);
    });
  }

  async assignPhraseModule(
    actor: Actor,
    moduleKey: string,
    input: AssignPhraseModuleInput,
  ): Promise<PhraseModuleItemView> {
    const mod = findCuratedPhraseModule(moduleKey);
    if (!mod) {
      throw new AppError(404, 'NOT_FOUND');
    }

    return this.db.transaction(async (tx) => {
      const enrollment = await this.verifyTeacherOrAdminAssignAccess(
        tx,
        actor,
        input.enrollment_id,
      );
      const cleanNote = input.note
        ? scrubSensitiveText(input.note).trim().slice(0, 500) || null
        : null;
      const now = this.clock.now();
      const saved = await this.studioRepo.assignPhraseModule(tx, {
        enrollment_id: enrollment.id,
        student_id: enrollment.student_id,
        module_key: mod.module_key,
        assigned_by_teacher_id: actor.id,
        note: cleanNote,
        now,
      });

      await deliverNotification(tx, {
        userId: enrollment.student_id,
        dedupeKey: `phrase_module:${enrollment.id}:${mod.module_key}:assigned:${now.toISOString().slice(0, 10)}`,
        title: 'Giáo viên vừa giao bài cụm từ thực dụng',
        body: `Bài luyện "${mod.title_vi}" đã được ghim trong xưởng Tự luyện của bạn.${cleanNote ? ` Ghi chú: ${cleanNote}` : ''}`,
        actionUrl: `/student/tu-luyen?ho-so=${enrollment.id}&che-do=cum-tu&module=${encodeURIComponent(mod.module_key)}`,
        entityType: 'enrollment',
        entityId: enrollment.id,
        now,
      });

      await appendAudit(tx, actor, 'ai_phrase_module.assigned', 'enrollment', enrollment.id, {
        module_key: mod.module_key,
      });

      return mapPhraseModule(mod, saved);
    });
  }

  // =========================================================================
  // Video 4-Mode Listening & Shadowing
  // =========================================================================

  async listVideoDrills(actor: Actor, query: ListVideoDrillsQuery): Promise<VideoDrillsListView> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.verifyEnrollmentReadAccess(tx, actor, query.enrollment_id);
      const [assignedRows, progressRows] = await Promise.all([
        this.studioRepo.listAssignedVideos(tx, enrollment.id),
        this.studioRepo.listVideoProgress(tx, enrollment.id),
      ]);

      const assignedItems = assignedRows
        .filter((row) => !query.cefr_level || row.cefr_level === query.cefr_level)
        .map((row) => mapAssignedVideo(row, progressRows));

      const assignedKeys = new Set(assignedItems.map((i) => i.video_key));
      const curatedItems = listCuratedVideoDrills(query.cefr_level)
        .filter((clip) => !assignedKeys.has(clip.video_key))
        .map((clip) => mapCuratedVideo(clip, progressRows));

      return {
        enrollment_id: enrollment.id,
        items: [...assignedItems, ...curatedItems],
      };
    });
  }

  async updateVideoDrillProgress(
    actor: Actor,
    videoKey: string,
    input: UpdateVideoDrillProgressInput,
  ): Promise<VideoDrillModeProgressView> {
    requireRole(actor, 'student');
    const cleanKey = videoKey.trim();
    if (!cleanKey) {
      throw new AppError(404, 'NOT_FOUND');
    }

    return this.db.transaction(async (tx) => {
      const enrollment = await this.practiceRepo.findEnrollment(tx, input.enrollment_id, 'share');
      if (!enrollment || enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (enrollment.status === 'closed') {
        throw new AppError(409, 'ENROLLMENT_CLOSED');
      }
      if (enrollment.status !== 'active') {
        throw new AppError(409, 'INVALID_STATE');
      }

      const curated = findCuratedVideoDrill(cleanKey);
      const assigned = curated
        ? null
        : await this.studioRepo.findAssignedVideo(tx, enrollment.id, cleanKey);
      if (!curated && !assigned) {
        throw new AppError(404, 'NOT_FOUND');
      }

      const segmentsCount = curated
        ? curated.segments.length
        : Array.isArray(assigned?.segments_json)
          ? assigned.segments_json.length
          : 1;
      const questionsCount = curated
        ? curated.questions.length
        : Array.isArray(assigned?.questions_json)
          ? assigned.questions_json.length
          : 1;

      const defaultTotal =
        input.mode === 'comprehension' ? Math.max(1, questionsCount) : Math.max(1, segmentsCount);
      const totalSegments = Math.max(1, input.total_segments ?? defaultTotal);

      const now = this.clock.now();
      const saved = await this.studioRepo.upsertVideoProgress(tx, {
        enrollment_id: enrollment.id,
        student_id: actor.id,
        video_key: cleanKey,
        mode: input.mode,
        completed_segments: input.completed_segments,
        total_segments: totalSegments,
        score_pct: input.score_pct ?? null,
        last_segment_index: input.last_segment_index ?? 0,
        now,
      });

      await appendAudit(tx, actor, 'ai_video_drill.progress_updated', 'enrollment', enrollment.id, {
        video_key: cleanKey,
        mode: input.mode,
        completed_segments: saved.completed_segments,
      });

      return mapModeProgress(saved, input.mode, totalSegments);
    });
  }

  async assignVideoDrill(actor: Actor, input: AssignVideoDrillInput): Promise<VideoDrillItemView> {
    return this.db.transaction(async (tx) => {
      const enrollment = await this.verifyTeacherOrAdminAssignAccess(
        tx,
        actor,
        input.enrollment_id,
      );

      if (input.lesson_id) {
        const lessonRow = (
          await tx.query<{ id: string }>(
            'SELECT id FROM lessons WHERE id = $1 AND enrollment_id = $2',
            [input.lesson_id, enrollment.id],
          )
        ).rows[0];
        if (!lessonRow) {
          throw new AppError(404, 'NOT_FOUND');
        }
      }

      const generatedKey =
        input.video_key ?? `teacher-${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const cleanTitle = scrubSensitiveText(input.title).trim().slice(0, 200);
      const cleanTopic = input.topic
        ? scrubSensitiveText(input.topic).trim().slice(0, 120)
        : 'Bài giáo viên giao';
      const cleanNote = input.teacher_note
        ? scrubSensitiveText(input.teacher_note).trim().slice(0, 500) || null
        : null;
      const lastSeg = input.segments[input.segments.length - 1];
      const computedDuration = Math.max(
        10,
        Math.min(1800, input.duration_seconds ?? Math.ceil(lastSeg?.end_sec ?? 60)),
      );

      const now = this.clock.now();
      const saved = await this.studioRepo.upsertAssignedVideo(tx, {
        enrollment_id: enrollment.id,
        lesson_id: input.lesson_id ?? null,
        assigned_by_teacher_id: actor.id,
        video_key: generatedKey,
        title: cleanTitle,
        cefr_level: input.cefr_level,
        topic: cleanTopic,
        duration_seconds: computedDuration,
        source_url: input.source_url ?? null,
        teacher_note: cleanNote,
        segments: input.segments,
        questions: input.questions ?? [],
        now,
      });

      const progressRows = await this.studioRepo.listVideoProgress(tx, enrollment.id);

      await deliverNotification(tx, {
        userId: enrollment.student_id,
        lessonId: input.lesson_id ?? undefined,
        dedupeKey: `video_drill:${enrollment.id}:${generatedKey}:assigned:${now.toISOString().slice(0, 10)}`,
        title: 'Giáo viên vừa giao bài luyện nghe & nói đuổi',
        body: `Video "${cleanTitle}" (${input.cefr_level}) đã sẵn sàng trong xưởng Nghe & Nói đuổi của bạn.`,
        actionUrl: `/student/tu-luyen?ho-so=${enrollment.id}&che-do=video&clip=${encodeURIComponent(generatedKey)}`,
        entityType: 'enrollment',
        entityId: enrollment.id,
        now,
      });

      await appendAudit(tx, actor, 'ai_video_drill.assigned', 'enrollment', enrollment.id, {
        video_key: generatedKey,
        cefr_level: input.cefr_level,
        modes_supported: VIDEO_DRILL_MODES.length,
      });

      return mapAssignedVideo(saved, progressRows);
    });
  }
}
