import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { requireFirstPurchasePayment } from '../../academics/first-purchase.policy';
import { ExamsService } from '../../exams/exams.service';
import type { AiProviderName } from '../ai.dto';
import type {
  CoachAskInput,
  CoachAskView,
  CoachMessageView,
  CoachThreadView,
  CreateCoachThreadInput,
} from '../ai-practice.dto';
import {
  buildCoachStreamPromptMessages,
  buildFixtureCoachStreamText,
  sanitizeCoachRoutePath,
  type CoachActionCardPayload,
  type CoachPromptContext,
} from '../domain/coach-policy';
import {
  coachToolCallSchema,
  createCoachSentinelStreamParser,
  detectLikelyToolIntent,
  formatCoachErrorMessage,
  type CoachEntityType,
  type CoachToolCall,
  type CoachToolResult,
} from '../domain/coach-tools.policy';
import { scrubSensitiveText } from '../domain/context-sanitizer';
import {
  AiCoachRepository,
  type CoachMessageRow,
  type CoachThreadRow,
} from '../infrastructure/ai-coach.repository';
import { AiPracticeRepository } from '../infrastructure/ai-practice.repository';
import {
  AiProviderException,
  AiProviderRegistry,
  type TextStreamMessage,
} from '../infrastructure/ai-provider';
import { AiPracticeService } from './ai-practice.service';
import { AiSettingsService } from './ai-settings.service';
import { KnowledgeGraphService } from './knowledge-graph.service';

const COACH_USER_LIMIT_PER_HOUR = 60;
const COACH_WINDOW_MS = 60 * 60 * 1000;

export type CoachStreamEvent =
  | { type: 'meta'; thread_id: string; entity_label: string | null }
  | { type: 'thought'; text: string }
  | {
      type: 'tool_status';
      tool_name: CoachToolCall['name'];
      status: 'running' | 'done';
      message: string;
    }
  | { type: 'delta'; text: string }
  | { type: 'tool_result'; result: CoachToolResult }
  | {
      type: 'done';
      id: string;
      thread_id: string;
      question: string;
      thought_summary: string;
      answer: string;
      provider_name: AiProviderName;
      model_name: string;
      action_card: CoachActionCardPayload | null;
      tool_results: CoachToolResult[];
    }
  | { type: 'error'; code: string; message: string };

function mapThreadRow(row: CoachThreadRow): CoachThreadView {
  return {
    id: row.id,
    enrollment_id: row.enrollment_id,
    title: row.title,
    route_context: row.route_context,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    message_count: row.message_count,
    last_message_at: row.last_message_at.toISOString(),
    created_at: row.created_at.toISOString(),
  };
}

function mapMessageRow(row: CoachMessageRow): CoachMessageView {
  return {
    id: row.id,
    thread_id: row.thread_id,
    role: row.role,
    content: row.content,
    thought_summary: row.thought_summary,
    action_card: row.action_card ?? null,
    tool_results: row.tool_results ?? null,
    provider_name: row.provider_name ?? null,
    model_name: row.model_name ?? null,
    created_at: row.created_at.toISOString(),
  };
}

function parseMetaActionCard(
  metaJson: Record<string, unknown> | null,
  enrollmentId: string,
): CoachActionCardPayload | null {
  if (!metaJson) return null;
  const rawCard = metaJson['action_card'];
  if (!rawCard || typeof rawCard !== 'object' || Array.isArray(rawCard)) return null;
  const rec = rawCard as Record<string, unknown>;
  const title =
    typeof rec['title'] === 'string' ? scrubSensitiveText(rec['title']).trim().slice(0, 100) : '';
  const badge =
    typeof rec['badge'] === 'string' ? scrubSensitiveText(rec['badge']).trim().slice(0, 32) : '';
  const detail =
    typeof rec['detail'] === 'string' ? scrubSensitiveText(rec['detail']).trim().slice(0, 240) : '';
  const primaryLabel =
    typeof rec['primary_label'] === 'string'
      ? scrubSensitiveText(rec['primary_label']).trim().slice(0, 40)
      : '';
  const primaryTo = sanitizeCoachRoutePath(
    typeof rec['primary_to'] === 'string' ? rec['primary_to'] : null,
    enrollmentId,
  );
  if (!title || !badge || !detail || !primaryLabel || !primaryTo) return null;
  const secondaryTo = sanitizeCoachRoutePath(
    typeof rec['secondary_to'] === 'string' ? rec['secondary_to'] : null,
    enrollmentId,
  );
  const secondaryLabel =
    secondaryTo && typeof rec['secondary_label'] === 'string'
      ? scrubSensitiveText(rec['secondary_label']).trim().slice(0, 40)
      : null;
  return {
    title,
    badge,
    detail,
    primary_label: primaryLabel,
    primary_to: primaryTo,
    secondary_label: secondaryLabel,
    secondary_to: secondaryLabel ? secondaryTo : null,
  };
}

export interface CoachExamsBridge {
  getAttemptContextForCoach?: ExamsService['getAttemptContextForCoach'];
  generateAiExam?: ExamsService['generateAiExam'];
  startAttempt?: ExamsService['startAttempt'];
  startAdaptiveAttempt?: (
    actor: Actor,
    input: {
      enrollment_id: string;
      exam_track: 'ielts' | 'toeic' | 'cefr' | 'general';
      focus_skills: Array<'listening' | 'reading'>;
    },
  ) => Promise<{ attempt: { id: string } }>;
}

@Injectable()
export class AiCoachService {
  private readonly coachThrottle: Throttle;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AiCoachRepository) private readonly coachRepo: AiCoachRepository,
    @Inject(AiPracticeRepository) private readonly practiceRepo: AiPracticeRepository,
    @Inject(AiPracticeService) private readonly practiceService: AiPracticeService,
    @Inject(AiProviderRegistry) private readonly providers: AiProviderRegistry,
    @Optional() @Inject(AiSettingsService) private readonly settings?: AiSettingsService,
    @Optional()
    @Inject(KnowledgeGraphService)
    private readonly knowledgeGraph?: KnowledgeGraphService,
    @Optional()
    @Inject(ThrottleStore)
    throttleStore: ThrottleStore = new MemoryThrottleStore(),
    @Optional() @Inject(ExamsService) private readonly examsBridge?: CoachExamsBridge,
  ) {
    this.coachThrottle = new Throttle(throttleStore, COACH_USER_LIMIT_PER_HOUR, COACH_WINDOW_MS);
  }

  private async assertStudentEnrollmentActive(
    sql: SqlClient,
    actor: Actor,
    enrollmentId: string,
    checkConsent: boolean,
  ): Promise<void> {
    const enrollment = await this.practiceRepo.findEnrollment(sql, enrollmentId, 'none');
    if (!enrollment || enrollment.student_id !== actor.id) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (enrollment.status === 'closed') {
      throw new AppError(409, 'ENROLLMENT_CLOSED');
    }
    if (enrollment.status !== 'active') {
      throw new AppError(409, 'INVALID_STATE');
    }
    await requireFirstPurchasePayment(sql, enrollment.id);
    if (checkConsent) {
      const consentRow = (
        await sql.query<{ allowed: boolean }>(
          'SELECT allowed FROM ai_consents WHERE enrollment_id = $1',
          [enrollment.id],
        )
      ).rows[0];
      const cfg = this.settings
        ? await this.settings.getEffective()
        : await this.providers.refreshConfig();
      const allowed = consentRow ? consentRow.allowed : cfg.consent_default === 'allowed';
      if (!allowed) {
        throw new AppError(409, 'AI_CONSENT_REQUIRED');
      }
    }
  }

  async listThreads(actor: Actor, enrollmentId: string): Promise<{ items: CoachThreadView[] }> {
    requireRole(actor, 'student');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await this.assertStudentEnrollmentActive(tx, actor, enrollmentId, false);
      const rows = await this.coachRepo.listThreads(tx, enrollmentId, actor.id, 20);
      return { items: rows.map(mapThreadRow) };
    });
  }

  async createThread(actor: Actor, input: CreateCoachThreadInput): Promise<CoachThreadView> {
    requireRole(actor, 'student');
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await this.assertStudentEnrollmentActive(tx, actor, input.enrollment_id, false);
    });
    const hasEntityPair = Boolean(input.entity_type && input.entity_id);
    if ((input.entity_type && !input.entity_id) || (!input.entity_type && input.entity_id)) {
      throw new AppError(422, 'VALIDATION_ERROR');
    }
    if (hasEntityPair && input.entity_type && input.entity_id) {
      await this.resolveEntityContext(
        actor,
        input.enrollment_id,
        input.entity_type,
        input.entity_id,
      );
    }
    return this.db.transaction(async (tx) => {
      await this.assertStudentEnrollmentActive(tx, actor, input.enrollment_id, false);
      const row = await this.coachRepo.createThread(tx, {
        enrollment_id: input.enrollment_id,
        student_id: actor.id,
        ...(input.title !== undefined ? { title: input.title } : {}),
        route_context: input.route_context,
        entity_type: hasEntityPair ? (input.entity_type ?? null) : null,
        entity_id: hasEntityPair ? (input.entity_id ?? null) : null,
        now,
      });
      return mapThreadRow(row);
    });
  }

  async deleteThread(actor: Actor, threadId: string): Promise<void> {
    requireRole(actor, 'student');
    await this.db.transaction(async (tx) => {
      const deleted = await this.coachRepo.deleteThreadOwned(tx, threadId, actor.id);
      if (!deleted) {
        throw new AppError(404, 'NOT_FOUND');
      }
    });
  }

  async listThreadMessages(
    actor: Actor,
    threadId: string,
  ): Promise<{ thread: CoachThreadView; items: CoachMessageView[] }> {
    requireRole(actor, 'student');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const thread = await this.coachRepo.findThreadOwned(tx, threadId, actor.id);
      if (!thread) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const messages = await this.coachRepo.listMessages(tx, thread.id, 50);
      return {
        thread: mapThreadRow(thread),
        items: messages.map(mapMessageRow),
      };
    });
  }

  private async resolveEntityContext(
    actor: Actor,
    enrollmentId: string,
    entityType: CoachEntityType,
    entityId: string,
  ): Promise<{ label: string; summary: string }> {
    if (entityType === 'exam_attempt') {
      if (this.examsBridge?.getAttemptContextForCoach) {
        const ctx = await this.examsBridge.getAttemptContextForCoach(actor, entityId);
        return {
          label: `Bài thi: ${ctx.paperTitle} (${ctx.percentScore}%)`,
          summary: ctx.summaryText,
        };
      }
      const row = await this.db.transaction(async (tx) => {
        await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        return (
          await tx.query<{
            id: string;
            paper_title: string;
            percent_score: number;
            status: string;
            post_submit_summary: Record<string, unknown> | null;
          }>(
            `SELECT a.id, p.title AS paper_title, a.percent_score::float8 AS percent_score,
                    a.status, a.post_submit_summary
             FROM exam_attempts a
             JOIN exam_papers p ON p.id = a.paper_id
             WHERE a.id = $1 AND a.enrollment_id = $2 AND a.student_id = $3
             LIMIT 1`,
            [entityId, enrollmentId, actor.id],
          )
        ).rows[0];
      });
      if (!row) throw new AppError(404, 'NOT_FOUND');
      return {
        label: `Bài thi: ${row.paper_title} (${row.percent_score}%)`,
        summary: `Đề thi "${row.paper_title}" — Điểm ${row.percent_score}% (${row.status}). ${row.post_submit_summary ? JSON.stringify(row.post_submit_summary).slice(0, 600) : ''}`,
      };
    }

    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');

      if (entityType === 'exam_paper') {
        const row = (
          await tx.query<{
            title: string;
            summary: string;
            exam_track: string;
            cefr_level: string;
          }>(
            `SELECT p.title, p.summary, p.exam_track, p.cefr_level
             FROM exam_papers p
             WHERE p.id = $1
               AND p.status = 'published'
               AND (
                 p.visibility = 'library'
                 OR (p.visibility = 'private' AND p.enrollment_id = $2)
                 OR EXISTS (SELECT 1 FROM exam_assignments ea WHERE ea.paper_id = p.id AND ea.enrollment_id = $2)
               )
             LIMIT 1`,
            [entityId, enrollmentId],
          )
        ).rows[0];
        if (!row) throw new AppError(404, 'NOT_FOUND');
        return {
          label: `Đề thi: ${row.title}`,
          summary: `Đề "${row.title}" (${row.exam_track.toUpperCase()} ${row.cefr_level}): ${row.summary}`,
        };
      }

      if (entityType === 'assignment') {
        const row = (
          await tx.query<{ title: string; instructions: string; focus_skill: string | null }>(
            `SELECT title, instructions, focus_skill
             FROM assignments
             WHERE id = $1 AND enrollment_id = $2 AND deleted_at IS NULL
             LIMIT 1`,
            [entityId, enrollmentId],
          )
        ).rows[0];
        if (!row) throw new AppError(404, 'NOT_FOUND');
        const skillSuffix = row.focus_skill ? ` (${row.focus_skill})` : '';
        return {
          label: `Bài tập: ${row.title}`,
          summary: `Bài tập${skillSuffix}: "${row.title}" — Yêu cầu: ${row.instructions.slice(0, 500)}`,
        };
      }

      if (entityType === 'lesson') {
        const row = (
          await tx.query<{ starts_at: Date; status: string; summary: string | null }>(
            `SELECT l.starts_at, l.status, ln.summary
             FROM lessons l
             LEFT JOIN lesson_notes ln ON ln.lesson_id = l.id
             WHERE l.id = $1 AND l.enrollment_id = $2
             LIMIT 1`,
            [entityId, enrollmentId],
          )
        ).rows[0];
        if (!row) throw new AppError(404, 'NOT_FOUND');
        return {
          label: `Buổi học 1-1 (${row.status})`,
          summary: `Buổi học ngày ${row.starts_at.toISOString().slice(0, 10)} (${row.status}). ${row.summary ? `Ghi chú: ${row.summary.slice(0, 400)}` : ''}`,
        };
      }

      if (entityType === 'review_card') {
        const row = (
          await tx.query<{
            prompt_front: string;
            answer_back: string;
            skill: string;
            category: string;
          }>(
            `SELECT prompt_front, answer_back, skill, category
             FROM ai_practice_review_cards
             WHERE id = $1 AND enrollment_id = $2 AND student_id = $3
             LIMIT 1`,
            [entityId, enrollmentId, actor.id],
          )
        ).rows[0];
        if (!row) throw new AppError(404, 'NOT_FOUND');
        return {
          label: `Thẻ ôn tập: ${row.prompt_front.slice(0, 40)}`,
          summary: `Thẻ ôn tập (${row.skill}/${row.category}) — Mặt trước: "${row.prompt_front}" | Đáp án: "${row.answer_back}"`,
        };
      }

      // roadmap_module
      const modRow = (
        await tx.query<{ title: string; target_cefr: string; status: string }>(
          `SELECT m.title, m.target_cefr, m.status
           FROM curriculum_modules m
           JOIN curriculum_frameworks f ON f.id = m.framework_id
           WHERE m.id = $1
             AND f.student_id = $2
             AND (f.enrollment_id IS NULL OR f.enrollment_id = $3)
           LIMIT 1`,
          [entityId, actor.id, enrollmentId],
        )
      ).rows[0];
      if (!modRow) throw new AppError(404, 'NOT_FOUND');
      return {
        label: `Chặng lộ trình: ${modRow.title}`,
        summary: `Module "${modRow.title}" (Mục tiêu ${modRow.target_cefr}, trạng thái ${modRow.status})`,
      };
    });
  }

  private async executeCoachTool(
    actor: Actor,
    enrollmentId: string,
    call: CoachToolCall,
  ): Promise<CoachToolResult> {
    const parsed = coachToolCallSchema.safeParse(call);
    if (!parsed.success) {
      return {
        tool_name: call.name,
        status: 'error',
        title: 'Tham số công cụ không hợp lệ',
        summary: 'Không thể thực thi yêu cầu do tham số vượt giới hạn cho phép.',
      };
    }

    const validated = parsed.data;
    if (validated.name === 'generate_exam') {
      if (!this.examsBridge?.generateAiExam) {
        return {
          tool_name: 'generate_exam',
          status: 'ok',
          title: 'Mở Studio Tạo Đề Thi',
          summary: `Chuẩn bị đề ${validated.args.exam_track.toUpperCase()} ${validated.args.cefr_level} cho bạn.`,
          action_label: 'Mở Studio Tạo Đề',
          action_to: `/student/de-thi/tao-de?ho-so=${encodeURIComponent(enrollmentId)}`,
        };
      }
      try {
        const paper = await this.examsBridge.generateAiExam(actor, {
          enrollment_id: enrollmentId,
          exam_track: validated.args.exam_track,
          cefr_level: validated.args.cefr_level,
          focus_skills: validated.args.focus_skills,
          duration_minutes: 15,
          ...(validated.args.question_count !== undefined
            ? { question_count: validated.args.question_count }
            : {}),
          ...(validated.args.topic_hint !== undefined
            ? { topic_hint: validated.args.topic_hint }
            : {}),
          generation_mode: validated.args.generation_mode ?? 'retrieval_first',
        });

        let targetUrl = `/student/de-thi?ho-so=${encodeURIComponent(enrollmentId)}`;
        if (this.examsBridge.startAttempt) {
          try {
            const started = await this.examsBridge.startAttempt(actor, paper.id, {
              enrollment_id: enrollmentId,
              attempt_mode: 'exam',
            });
            targetUrl = `/student/de-thi/lam-bai/${started.attempt.id}`;
          } catch {
            // Fall back to exam hub if auto-start attempt fails
          }
        }
        return {
          tool_name: 'generate_exam',
          status: 'ok',
          title: paper.title,
          summary: `Đã tạo đề thi mới gồm ${paper.question_count} câu (${validated.args.exam_track.toUpperCase()} ${validated.args.cefr_level}).`,
          action_label: 'Vào phòng thi ngay',
          action_to: targetUrl,
          metadata: { paper_id: paper.id, question_count: paper.question_count },
        };
      } catch (err) {
        const message =
          err instanceof AppError
            ? formatCoachErrorMessage(err.code, err.message, 'Không thể tạo đề thi lúc này.')
            : 'Không thể tạo đề thi lúc này.';
        return {
          tool_name: 'generate_exam',
          status: 'error',
          title: 'Chưa thể tạo đề thi',
          summary: message,
        };
      }
    }

    if (validated.name === 'create_fsrs_cards') {
      const now = this.clock.now();
      const createdIds: string[] = [];
      let skippedDuplicates = 0;
      for (const card of validated.args.cards.slice(0, 5)) {
        const cardId = randomUUID();
        const front = scrubSensitiveText(card.prompt_front).trim().slice(0, 500);
        const back = scrubSensitiveText(card.answer_back).trim().slice(0, 1000);
        if (!front || !back) continue;
        try {
          await this.db.transaction(async (tx) => {
            // Must use insertLearnerReviewCard (id = source_id, source_type = 'learner_saved')
            // to satisfy DB trigger guard_review_card_integrity().
            await this.practiceRepo.insertLearnerReviewCard(tx, {
              id: cardId,
              enrollment_id: enrollmentId,
              student_id: actor.id,
              skill: card.skill,
              category: card.category,
              prompt_front: front,
              answer_back: back,
              example_sentence: card.example_sentence
                ? scrubSensitiveText(card.example_sentence).trim().slice(0, 500) || null
                : null,
              learning_plan_item_id: null,
              now,
            });
          });
          createdIds.push(cardId);
        } catch (err) {
          const pgCode =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code)
              : '';
          if (pgCode === '23505') {
            skippedDuplicates += 1;
            continue;
          }
          return {
            tool_name: 'create_fsrs_cards',
            status: 'error',
            title: 'Chưa thể lưu thẻ vào Sổ tay ôn tập',
            summary:
              err instanceof AppError
                ? formatCoachErrorMessage(
                    err.code,
                    err.message,
                    'Không thể lưu thẻ ôn tập lúc này.',
                  )
                : 'Không thể lưu thẻ ôn tập lúc này.',
          };
        }
      }
      const cardPreview = validated.args.cards
        .map((c) => `"${c.prompt_front}"`)
        .slice(0, 3)
        .join(', ');
      return {
        tool_name: 'create_fsrs_cards',
        status: 'ok',
        title:
          createdIds.length > 0
            ? `Đã thêm ${createdIds.length} thẻ vào Sổ tay ôn tập`
            : 'Thẻ đã có sẵn trong Sổ tay ôn tập',
        summary:
          skippedDuplicates > 0 && createdIds.length > 0
            ? `${cardPreview} (bỏ qua ${skippedDuplicates} thẻ đã tồn tại).`
            : skippedDuplicates > 0
              ? `${cardPreview} đã có sẵn trong Sổ từ của bạn.`
              : cardPreview,
        action_label: 'Mở Sổ từ',
        action_to: `/student/on-tap?ho-so=${encodeURIComponent(enrollmentId)}`,
        metadata: {
          created_count: createdIds.length,
          skipped_duplicates: skippedDuplicates,
          card_ids: createdIds,
        },
      };
    }

    // start_adaptive_test
    if (this.examsBridge?.startAdaptiveAttempt) {
      try {
        const started = await this.examsBridge.startAdaptiveAttempt(actor, {
          enrollment_id: enrollmentId,
          exam_track: validated.args.exam_track,
          focus_skills: validated.args.focus_skills,
        });
        return {
          tool_name: 'start_adaptive_test',
          status: 'ok',
          title: `Bài kiểm tra thích ứng (${validated.args.exam_track.toUpperCase()})`,
          summary: 'Đã khởi tạo phiên kiểm tra thích ứng chọn câu theo trình độ thực tế.',
          action_label: 'Bắt đầu kiểm tra thích ứng',
          action_to: `/student/de-thi/lam-bai/${started.attempt.id}`,
          metadata: { attempt_id: started.attempt.id },
        };
      } catch (err) {
        const message =
          err instanceof AppError
            ? formatCoachErrorMessage(
                err.code,
                err.message,
                'Chưa thể khởi tạo bài kiểm tra thích ứng lúc này.',
              )
            : 'Chưa thể khởi tạo bài kiểm tra thích ứng lúc này.';
        return {
          tool_name: 'start_adaptive_test',
          status: 'error',
          title: 'Chưa thể mở bài kiểm tra thích ứng',
          summary: message,
        };
      }
    }

    return {
      tool_name: 'start_adaptive_test',
      status: 'ok',
      title: 'Kiểm tra thích ứng',
      summary: 'Mở trung tâm Thi & Luyện đề để bắt đầu phiên đo trình độ thích ứng.',
      action_label: 'Bắt đầu kiểm tra thích ứng',
      action_to: `/student/de-thi?ho-so=${encodeURIComponent(enrollmentId)}&cat=1`,
    };
  }

  async *streamCoachAsk(
    actor: Actor,
    input: CoachAskInput,
    signal?: AbortSignal,
  ): AsyncGenerator<CoachStreamEvent> {
    requireRole(actor, 'student');
    const cfg = this.settings
      ? await this.settings.getEffective()
      : await this.providers.refreshConfig();
    if (!cfg.ai_enabled || cfg.execution_mode === 'disabled') {
      throw new AppError(503, 'AI_DISABLED');
    }

    const cleanQuestion = scrubSensitiveText(input.question).trim();
    if (!cleanQuestion) {
      throw new AppError(422, 'VALIDATION_ERROR');
    }

    const now = this.clock.now();

    // 1. Validate enrollment, consent, existing thread ownership, and load learner context (READ ONLY)
    const hasInputEntityPair = Boolean(input.entity_type && input.entity_id);
    if ((input.entity_type && !input.entity_id) || (!input.entity_type && input.entity_id)) {
      throw new AppError(422, 'VALIDATION_ERROR');
    }

    const prep = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await this.assertStudentEnrollmentActive(tx, actor, input.enrollment_id, true);

      let existingThread: CoachThreadRow | null = null;
      if (input.thread_id) {
        const found = await this.coachRepo.findThreadOwned(tx, input.thread_id, actor.id);
        if (!found || found.enrollment_id !== input.enrollment_id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        existingThread = found;
      }

      const history = existingThread
        ? await this.coachRepo.listRecentHistory(tx, existingThread.id, 8)
        : [];
      const kg = this.knowledgeGraph
        ? await this.knowledgeGraph.loadAiSnapshot(tx, input.enrollment_id, now)
        : null;
      const entryProfile = await this.practiceRepo.findLearnerEntryProfileForCoach(
        tx,
        actor.id,
        input.enrollment_id,
      );
      const recentCompletedWork = await this.practiceRepo.findRecentCompletedWorkForCoach(
        tx,
        actor.id,
        input.enrollment_id,
      );

      return {
        existingThread,
        history,
        knowledgeGraphSnapshot: kg,
        entryProfile,
        recentCompletedWork,
      };
    });

    // 2. Anti-IDOR entity context resolution BEFORE creating any new thread or persisting user message
    const effectiveEntityType = hasInputEntityPair
      ? (input.entity_type ?? null)
      : (prep.existingThread?.entity_type ?? null);
    const effectiveEntityId = hasInputEntityPair
      ? (input.entity_id ?? null)
      : (prep.existingThread?.entity_id ?? null);
    let entityContext: { label: string; summary: string } | null = null;
    if (effectiveEntityType && effectiveEntityId) {
      entityContext = await this.resolveEntityContext(
        actor,
        input.enrollment_id,
        effectiveEntityType,
        effectiveEntityId,
      );
    }

    await this.coachThrottle.hit(`ai-coach:user:${actor.id}`, now.getTime());

    // Defer thread creation and user/assistant message persistence until clean completion
    // so stream errors, timeouts, or client aborts never leave orphaned rows.
    const pendingThreadId = prep.existingThread?.id ?? randomUUID();

    yield {
      type: 'meta',
      thread_id: pendingThreadId,
      entity_label: entityContext?.label ?? null,
    };

    // 3. Detect & execute allowlisted tools if explicitly requested
    const toolCalls: CoachToolCall[] = [];
    const toolResults: CoachToolResult[] = [];
    const detectedTool = detectLikelyToolIntent(cleanQuestion);
    if (detectedTool) {
      toolCalls.push(detectedTool);
      const statusMsg =
        detectedTool.name === 'generate_exam'
          ? 'Đang tổng hợp đề thi phù hợp từ kho đề chuẩn hóa & AI…'
          : detectedTool.name === 'create_fsrs_cards'
            ? 'Đang thêm thẻ ôn tập mới vào Sổ tay…'
            : 'Đang khởi tạo phiên kiểm tra thích ứng…';
      yield {
        type: 'tool_status',
        tool_name: detectedTool.name,
        status: 'running',
        message: statusMsg,
      };
      const result = await this.executeCoachTool(actor, input.enrollment_id, detectedTool);
      toolResults.push(result);
      yield {
        type: 'tool_status',
        tool_name: detectedTool.name,
        status: 'done',
        message: result.title,
      };
      yield { type: 'tool_result', result };
    }

    if (signal?.aborted) {
      const abortErr = new Error('Client aborted coach stream');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    // 4. Build multi-turn prompt messages
    const [recs, summary] = await Promise.all([
      this.practiceService.getRecommendations(actor, input.enrollment_id),
      this.practiceService.getStudySummary(actor, input.enrollment_id),
    ]);
    const weakest = recs.weakest_skills[0];
    const topRec = recs.recommendations[0];
    const promptCtx: CoachPromptContext = {
      enrollmentId: input.enrollment_id,
      routeContext: input.route_context,
      question: cleanQuestion,
      dailyUsed: recs.daily_used,
      dailyLimit: recs.daily_limit,
      dueReviewCount: summary.vocab_deck.due_count,
      activeCardCount: summary.vocab_deck.active_count,
      completedGoals: summary.roadmap.completed_goals,
      totalGoals: summary.roadmap.total_goals,
      ...(weakest
        ? {
            weakestSkill: {
              skill: weakest.skill,
              averageScore: weakest.latest_score,
              scaleMax: weakest.scale_max,
              unitLabel: weakest.unit_label,
            },
          }
        : {}),
      ...(topRec
        ? {
            topRecommendation: {
              skill: topRec.skill,
              topicTitle: topRec.topic_title,
              rationale: topRec.rationale,
            },
          }
        : {}),
      dailyPlanSteps: summary.daily_plan.steps.map((s) => ({
        title: s.title,
        kind: s.kind,
        status: s.status,
      })),
      entryProfile: prep.entryProfile,
      recentCompletedWork: prep.recentCompletedWork,
      knowledgeGraphSnapshot: prep.knowledgeGraphSnapshot,
      entityContextSummary: entityContext?.summary ?? null,
      toolResultsContext:
        toolResults.length > 0
          ? toolResults
              .map((r) => `[${r.tool_name}:${r.status}] ${r.title} — ${r.summary}`)
              .join('\n')
          : null,
    };

    const { system, user } = buildCoachStreamPromptMessages(promptCtx);
    const messages: TextStreamMessage[] = [
      { role: 'system', content: system },
      ...prep.history.map((m): TextStreamMessage => ({ role: m.role, content: m.content })),
      { role: 'user', content: user },
    ];

    const parser = createCoachSentinelStreamParser();
    let providerName: AiProviderName = 'deterministic_fixture';
    let modelName = cfg.model;

    try {
      const coachMaxTokens = entityContext || toolResults.length > 0 ? 520 : 420;
      for await (const ev of this.providers.streamText({
        modelTier: 'fast',
        routingHint: 'coach_chat',
        system,
        user,
        messages,
        temperature: 0.4,
        maxTokens: coachMaxTokens,
        signal,
        fixtureText: () => buildFixtureCoachStreamText(promptCtx),
      })) {
        if (signal?.aborted) {
          const abortErr = new Error('Client aborted coach stream');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        if (ev.type === 'delta') {
          for (const parsed of parser.push(ev.text)) {
            yield parsed;
          }
        } else if (ev.type === 'done') {
          providerName = ev.provider;
          modelName = ev.model;
        }
      }
    } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
        // Do NOT save truncated assistant output when client disconnects!
        throw error;
      }
      if (error instanceof AppError) throw error;
      if (error instanceof AiProviderException) {
        const status =
          error.code === 'AI_DISABLED' ? 503 : error.code === 'AI_PROVIDER_TIMEOUT' ? 504 : 502;
        throw new AppError(status, error.code, error.message);
      }
      throw new AppError(502, 'AI_PROVIDER_ERROR');
    }

    if (signal?.aborted) {
      const abortErr = new Error('Client aborted coach stream');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const flushed = parser.flush();
    for (const parsed of flushed.events) {
      yield parsed;
    }

    const finalAnswer = scrubSensitiveText(flushed.answer).trim();
    if (!finalAnswer) {
      throw new AppError(
        502,
        'AI_INVALID_OUTPUT',
        'Alex chưa thể tạo câu trả lời phù hợp lúc này. Bạn hãy thử hỏi lại.',
      );
    }
    const finalThought =
      scrubSensitiveText(flushed.thoughtSummary).trim().slice(0, 120) ||
      'Đã tổng hợp dữ liệu học tập cho bạn';
    const actionCard = parseMetaActionCard(flushed.metaJson, input.enrollment_id);
    const assistantMsgId = randomUUID();
    const assistantNow = new Date(Math.max(this.clock.now().getTime(), now.getTime() + 1));

    // Persist thread (if new), user question, and assistant reply atomically ONLY after clean completion
    const persistedThread = await this.db.transaction(async (tx) => {
      const resolvedThread =
        prep.existingThread ??
        (await this.coachRepo.createThread(tx, {
          id: pendingThreadId,
          enrollment_id: input.enrollment_id,
          student_id: actor.id,
          route_context: input.route_context,
          entity_type: effectiveEntityType,
          entity_id: effectiveEntityId,
          now,
        }));
      await this.coachRepo.insertMessage(tx, {
        thread_id: resolvedThread.id,
        role: 'user',
        content: cleanQuestion,
        now,
      });
      await this.coachRepo.insertMessage(tx, {
        id: assistantMsgId,
        thread_id: resolvedThread.id,
        role: 'assistant',
        content: finalAnswer,
        thought_summary: finalThought,
        action_card: actionCard,
        tool_calls: toolCalls.length > 0 ? toolCalls : null,
        tool_results: toolResults.length > 0 ? toolResults : null,
        provider_name: providerName,
        model_name: modelName,
        now: assistantNow,
      });
      return resolvedThread;
    });

    yield {
      type: 'done',
      id: assistantMsgId,
      thread_id: persistedThread.id,
      question: cleanQuestion,
      thought_summary: finalThought,
      answer: finalAnswer,
      provider_name: providerName,
      model_name: modelName,
      action_card: actionCard,
      tool_results: toolResults,
    };
  }

  async askCoach(actor: Actor, input: CoachAskInput): Promise<CoachAskView> {
    let doneEvent: Extract<CoachStreamEvent, { type: 'done' }> | null = null;
    for await (const ev of this.streamCoachAsk(actor, input)) {
      if (ev.type === 'done') {
        doneEvent = ev;
      }
    }
    if (!doneEvent) {
      throw new AppError(502, 'AI_INVALID_OUTPUT');
    }
    return {
      id: doneEvent.id,
      thread_id: doneEvent.thread_id,
      question: doneEvent.question,
      thought_summary: doneEvent.thought_summary,
      answer: doneEvent.answer,
      provider_name: doneEvent.provider_name,
      model_name: doneEvent.model_name,
      action_card: doneEvent.action_card,
      ...(doneEvent.tool_results.length > 0 ? { tool_results: doneEvent.tool_results } : {}),
    };
  }
}
