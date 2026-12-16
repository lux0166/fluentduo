import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { isAdminWithAnyPermission, requireRole } from '../../../shared/authorization/actor';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { AppError, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { requireFirstPurchasePayment } from '../../academics/first-purchase.policy';
import { appendAudit } from '../../audit/audit.public';
import { deliverNotification } from '../../notifications/notifications.public';
import type {
  ConversationAudioView,
  ConversationListView,
  ConversationTurnView,
  ConversationView,
  CreateConversationInput,
  ListConversationsQuery,
  SendConversationTurnInput,
  ShareConversationWithTeacherView,
} from '../ai-conversation.dto';
import {
  buildConversationDebriefMessages,
  buildConversationOpeningMessages,
  buildConversationTurnMessages,
  buildFixtureConversationDebrief,
  buildFixtureConversationOpening,
  buildFixtureConversationTurn,
  buildVietnameseRescueTurn,
  deterministicConversationErrorSourceId,
  filterOutRescueErrors,
  filterOutRescueTurns,
  isVietnameseRescueRequest,
  MAX_STUDENT_TURNS_PER_CONVERSATION,
  resolvePersonaAndScenario,
  validateConversationDebriefOutput,
  validateConversationOpeningOutput,
  validateConversationTurnOutput,
} from '../domain/conversation-policy';
import { scrubSensitiveText } from '../domain/context-sanitizer';
import { normalizeWhitespace } from '../domain/output-validator';
import {
  resolveAnalyticRubricVersion,
  validateAudioAttemptPayload,
} from '../domain/practice-policy';
import { AiConversationRepository } from '../infrastructure/ai-conversation.repository';
import type {
  ConversationRow,
  ConversationTurnRow,
} from '../infrastructure/ai-conversation.repository';
import { AiPracticeRepository } from '../infrastructure/ai-practice.repository';
import { AiProviderException, AiProviderRegistry } from '../infrastructure/ai-provider';
import type { ParsedAudioAttemptPayload } from '../infrastructure/audio-upload';
import { AiSettingsService, appConfigToResolved } from './ai-settings.service';
import type { ResolvedAiConfig } from './ai-settings.service';
import { KnowledgeGraphService } from './knowledge-graph.service';

const VN_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function startOfVnDayIso(now: Date): string {
  const day = VN_DATE_FORMAT.format(now);
  return new Date(`${day}T00:00:00+07:00`).toISOString();
}

function mapTurnRow(row: ConversationTurnRow): ConversationTurnView {
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    turn_number: row.turn_number,
    speaker: row.speaker,
    content_text: row.content_text,
    input_modality: row.input_modality,
    micro_correction: row.micro_correction,
    vietnamese_hint: row.vietnamese_hint,
    suggested_replies: row.suggested_replies,
    created_at: row.created_at,
  };
}

function mapConversationRow(
  row: ConversationRow,
  turns: readonly ConversationTurnRow[],
): ConversationView {
  const mappedTurns = turns.map(mapTurnRow);
  const studentTurns = mappedTurns.filter((t) => t.speaker === 'student');
  const studentTurnCount = studentTurns.length;
  const turnErrorCount = studentTurns.filter((t) => t.micro_correction?.has_error).length;
  const errorCount = row.summary_payload ? row.summary_payload.errors.length : turnErrorCount;
  const startMs = Date.parse(row.created_at);
  const lastTurn = mappedTurns[mappedTurns.length - 1];
  const endMs = row.completed_at
    ? Date.parse(row.completed_at)
    : lastTurn
      ? Date.parse(lastTurn.created_at)
      : startMs;
  const durationSeconds =
    Number.isFinite(startMs) && Number.isFinite(endMs)
      ? Math.max(0, Math.round((endMs - startMs) / 1000))
      : 0;

  return {
    id: row.id,
    enrollment_id: row.enrollment_id,
    student_id: row.student_id,
    scenario_kind: row.scenario_kind,
    topic_title: row.topic_title,
    persona_name: row.persona_name,
    difficulty_band: row.difficulty_band,
    cefr_speed: row.cefr_speed ?? null,
    role_description: row.role_description ?? null,
    shared_with_teacher_at: row.shared_with_teacher_at ?? null,
    error_count: errorCount,
    duration_seconds: durationSeconds,
    target_phrases: row.target_phrases,
    status: row.status,
    turn_count: row.turn_count,
    student_turn_count: studentTurnCount,
    max_student_turns: MAX_STUDENT_TURNS_PER_CONVERSATION,
    summary_payload: row.summary_payload,
    provider_name: row.provider_name,
    model_name: row.model_name,
    version: row.version,
    created_at: row.created_at,
    completed_at: row.completed_at,
    turns: mappedTurns,
  };
}

const TTS_USER_LIMIT_PER_HOUR = 15;
const TTS_WINDOW_MS = 60 * 60 * 1000;
const MAX_CACHED_TURN_AUDIO_ENTRIES = 128;
const DEBRIEF_RETRY_MAX_TIMEOUT_ELAPSED_MS = 30_000;
const DEBRIEF_RETRY_BACKOFF_MS = 250;

@Injectable()
export class AiConversationService {
  private readonly logger = new Logger(AiConversationService.name);
  private readonly ttsThrottle: Throttle;
  private readonly turnAudioCache = new Map<string, ConversationAudioView>();
  private readonly inFlightTurnAudio = new Map<string, Promise<ConversationAudioView>>();

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(AiConversationRepository) private readonly repo: AiConversationRepository,
    @Inject(AiPracticeRepository) private readonly practiceRepo: AiPracticeRepository,
    @Inject(AiProviderRegistry) private readonly providers: AiProviderRegistry,
    @Optional()
    @Inject(ThrottleStore)
    throttleStore: ThrottleStore = new MemoryThrottleStore(),
    @Optional()
    @Inject(KnowledgeGraphService)
    private readonly knowledgeGraph?: KnowledgeGraphService,
    @Optional()
    @Inject(AiSettingsService)
    private readonly settings?: AiSettingsService,
  ) {
    this.ttsThrottle = new Throttle(throttleStore, TTS_USER_LIMIT_PER_HOUR, TTS_WINDOW_MS);
  }

  private async effectiveConfig(): Promise<ResolvedAiConfig> {
    return this.settings ? this.settings.getEffective() : appConfigToResolved(this.config);
  }

  private isAiEnabled(cfg: ResolvedAiConfig): boolean {
    return this.settings
      ? cfg.ai_enabled && cfg.execution_mode !== 'disabled'
      : this.providers.isEnabled();
  }

  private mapProviderError(error: unknown): never {
    if (error instanceof AppError) throw error;
    if (error instanceof AiProviderException) {
      throw new AppError(502, error.code, error.message);
    }
    throw new AppError(502, 'AI_PROVIDER_ERROR');
  }

  async createConversation(
    actor: Actor,
    input: CreateConversationInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: ConversationView }> {
    requireRole(actor, 'student');
    const replay = await this.idem.lookupReplay(
      actor,
      'POST /ai-practice/conversations',
      idempotencyKey,
      input,
      async (tx) => {
        requireRole(actor, 'student');
        const enrollment = await this.practiceRepo.findEnrollment(tx, input.enrollment_id);
        if (!enrollment || enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
    if (replay) {
      return { status: replay.status, body: replay.body as ConversationView };
    }
    const aiCfg = await this.effectiveConfig();
    if (!this.isAiEnabled(aiCfg)) {
      throw new AppError(503, 'AI_DISABLED');
    }

    // 1. Short read pre-check outside external AI call
    const preflight = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.practiceRepo.findEnrollment(tx, input.enrollment_id);
      if (!enrollment || enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (enrollment.status === 'closed') {
        throw new AppError(409, 'ENROLLMENT_CLOSED');
      }
      if (enrollment.status !== 'active') {
        throw new AppError(409, 'INVALID_STATE');
      }
      await requireFirstPurchasePayment(tx, enrollment.id);
      const consent = await this.practiceRepo.findAiConsent(tx, enrollment.id);
      const consentDefault = this.settings
        ? await this.settings.resolveConsentDefault(tx)
        : aiCfg.consent_default;
      const allowed = consent ? consent.allowed : consentDefault === 'allowed';
      if (!allowed) {
        throw new AppError(409, 'AI_CONSENT_REQUIRED');
      }

      const now = this.clock.now();
      const dayStart = startOfVnDayIso(now);
      const [sessionUsed, convUsed] = await Promise.all([
        this.practiceRepo.countStudentSessionsSince(tx, actor.id, dayStart),
        this.repo.countStudentConversationsSince(tx, actor.id, dayStart),
      ]);
      if (sessionUsed + convUsed >= aiCfg.learner_daily_limit) {
        throw new AppError(429, 'AI_DAILY_LIMIT');
      }

      const snapshot = (await this.knowledgeGraph?.loadAiSnapshot(tx, enrollment.id, now)) ?? null;
      return { enrollment, snapshot };
    });

    const resolved = resolvePersonaAndScenario({
      scenarioKind: input.scenario_kind,
      difficulty: input.difficulty_band,
      topicHint: input.topic_hint ?? null,
      snapshot: preflight.snapshot,
    });

    // 2. Call AI provider OUTSIDE DB transaction
    const cleanRoleDescription = input.role_description
      ? scrubSensitiveText(input.role_description).trim().slice(0, 240) || null
      : null;

    let openingResult;
    try {
      const prompt = buildConversationOpeningMessages({
        personaName: resolved.personaName,
        scenarioKind: input.scenario_kind,
        difficulty: input.difficulty_band,
        topicTitle: resolved.topicTitle,
        targetPhrases: resolved.targetPhrases,
        cefrSpeed: input.cefr_speed ?? null,
        roleDescription: cleanRoleDescription,
        snapshot: preflight.snapshot,
      });
      openingResult = await this.providers.generateStructuredJson({
        ...prompt,
        modelTier: 'fast',
        temperature: 0.7,
        fixtureOutput: () =>
          buildFixtureConversationOpening({
            scenarioKind: input.scenario_kind,
            topicTitle: resolved.topicTitle,
            targetPhrases: resolved.targetPhrases,
          }),
        validate: (raw) => validateConversationOpeningOutput(raw),
      });
    } catch (error) {
      this.mapProviderError(error);
    }

    // 3. Persist conversation + Turn #1 idempotently
    const result = await this.idem.execute(
      actor,
      'POST /ai-practice/conversations',
      idempotencyKey,
      input,
      async (tx) => {
        const enrollment = await this.practiceRepo.findEnrollment(tx, input.enrollment_id, 'share');
        if (!enrollment || enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (enrollment.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }
        await requireFirstPurchasePayment(tx, enrollment.id);
        const consent = await this.practiceRepo.findAiConsent(tx, enrollment.id, 'share');
        const consentDefault = this.settings
          ? await this.settings.resolveConsentDefault(tx)
          : aiCfg.consent_default;
        const allowed = consent ? consent.allowed : consentDefault === 'allowed';
        if (!allowed) {
          throw new AppError(409, 'AI_CONSENT_REQUIRED');
        }

        await this.practiceRepo.lockStudentQuotaScope(tx, actor.id);
        const now = this.clock.now();
        const dayStart = startOfVnDayIso(now);
        const [sessionUsed, convUsed] = await Promise.all([
          this.practiceRepo.countStudentSessionsSince(tx, actor.id, dayStart),
          this.repo.countStudentConversationsSince(tx, actor.id, dayStart),
        ]);
        if (sessionUsed + convUsed >= aiCfg.learner_daily_limit) {
          throw new AppError(429, 'AI_DAILY_LIMIT');
        }

        const convId = randomUUID();
        await this.repo.insertConversation(tx, {
          id: convId,
          enrollment_id: enrollment.id,
          student_id: actor.id,
          scenario_kind: input.scenario_kind,
          topic_title: resolved.topicTitle,
          persona_name: resolved.personaName,
          difficulty_band: input.difficulty_band,
          cefr_speed: input.cefr_speed ?? null,
          role_description: cleanRoleDescription,
          target_phrases: resolved.targetPhrases,
          provider_name: openingResult.provider,
          model_name: openingResult.model,
          created_at: now,
        });

        const turn1 = await this.repo.insertTurn(tx, {
          id: randomUUID(),
          conversation_id: convId,
          turn_number: 1,
          speaker: 'assistant',
          content_text: openingResult.data.greeting_text,
          input_modality: null,
          micro_correction: null,
          vietnamese_hint: openingResult.data.vietnamese_hint,
          suggested_replies: openingResult.data.suggested_replies,
          created_at: now,
        });

        const updated = required(await this.repo.updateTurnCount(tx, convId, 1));
        await appendAudit(
          tx,
          actor,
          'ai_practice_conversation.created',
          'ai_practice_conversation',
          convId,
          {
            scenario_kind: input.scenario_kind,
            difficulty_band: input.difficulty_band,
          },
        );

        return { status: 201, body: mapConversationRow(updated, [turn1]) };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const enrollment = await this.practiceRepo.findEnrollment(tx, input.enrollment_id);
        if (!enrollment || enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    return { status: result.status, body: result.body as ConversationView };
  }

  async listConversations(
    actor: Actor,
    query: ListConversationsQuery,
  ): Promise<ConversationListView> {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    const isStudent = actor.roles.includes('student');
    if (!isAdmin && !isTeacher && !isStudent) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.practiceRepo.findEnrollment(tx, query.enrollment_id);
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
            [query.enrollment_id, actor.id],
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
      const cursor = this.pagination.read(query.cursor, `ai_conversations:${query.enrollment_id}`);
      const rows = await this.repo.listForStudent(tx, {
        studentId: enrollment.student_id,
        enrollmentId: query.enrollment_id,
        status: query.status,
        cursor,
        limit: query.limit,
      });
      const paged = this.pagination.page(
        rows,
        query.limit,
        `ai_conversations:${query.enrollment_id}`,
      );
      const turnsMap = await this.repo.listTurns(
        tx,
        paged.items.map((r) => r.id),
      );
      return {
        items: paged.items.map((r) => mapConversationRow(r, turnsMap.get(r.id) ?? [])),
        next_cursor: paged.next_cursor,
      };
    });
  }

  async getConversation(actor: Actor, conversationId: string): Promise<ConversationView> {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    const isStudent = actor.roles.includes('student');
    if (!isAdmin && !isTeacher && !isStudent) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const row = await this.repo.findById(tx, conversationId);
      if (!row) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const isStudentOwner = isStudent && row.student_id === actor.id;
      if (!isAdmin && !isStudentOwner) {
        const enrollment = await this.practiceRepo.findEnrollment(tx, row.enrollment_id);
        const isMentorOwner =
          enrollment !== null &&
          isTeacher &&
          enrollment.mentor_id === actor.id &&
          row.student_id !== actor.id;
        let isLessonTeacher = false;
        if (!isMentorOwner && isTeacher && row.student_id !== actor.id) {
          const lessonMatch = (
            await tx.query<{ has_lesson: boolean }>(
              `SELECT EXISTS(
                 SELECT 1 FROM lesson_details l
                 WHERE l.enrollment_id = $1 AND l.teacher_id = $2 AND l.status <> 'cancelled'
               ) AS has_lesson`,
              [row.enrollment_id, actor.id],
            )
          ).rows[0];
          isLessonTeacher = Boolean(lessonMatch?.has_lesson);
        }
        if (!isMentorOwner && !isLessonTeacher) {
          if (isTeacher && !isStudent) {
            throw new AppError(403, 'FORBIDDEN');
          }
          throw new AppError(404, 'NOT_FOUND');
        }
      }
      const turnsMap = await this.repo.listTurns(tx, [row.id]);
      return mapConversationRow(row, turnsMap.get(row.id) ?? []);
    });
  }

  private async verifyTurnAllowed(
    actor: Actor,
    conversationId: string,
    requireProviderAudio: boolean,
  ) {
    requireRole(actor, 'student');
    const aiCfg = await this.effectiveConfig();
    if (!this.isAiEnabled(aiCfg)) {
      throw new AppError(503, 'AI_DISABLED');
    }
    if (requireProviderAudio && aiCfg.audio_mode !== 'provider_audio') {
      throw new AppError(422, 'AUDIO_UPLOAD_DISABLED');
    }

    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const conv = await this.repo.findById(tx, conversationId);
      if (!conv || conv.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (conv.status !== 'active') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const consent = await this.practiceRepo.findAiConsent(tx, conv.enrollment_id);
      const consentDefault = this.settings
        ? await this.settings.resolveConsentDefault(tx)
        : aiCfg.consent_default;
      const allowed = consent ? consent.allowed : consentDefault === 'allowed';
      if (!allowed) {
        throw new AppError(409, 'AI_CONSENT_REQUIRED');
      }
      const turns = (await this.repo.listTurns(tx, [conv.id])).get(conv.id) ?? [];
      const studentTurns = turns.filter((t) => t.speaker === 'student').length;
      if (studentTurns >= MAX_STUDENT_TURNS_PER_CONVERSATION || conv.turn_count >= 23) {
        throw new AppError(409, 'CONVERSATION_TURN_LIMIT');
      }
      const snapshot =
        (await this.knowledgeGraph?.loadAiSnapshot(tx, conv.enrollment_id, this.clock.now())) ??
        null;
      return { conv, turns, studentTurns, snapshot };
    });
  }

  async assertCanUploadTurnAudio(
    actor: Actor,
    conversationId: string,
    idempotencyKey: unknown,
  ): Promise<void> {
    requireRole(actor, 'student');
    const existing = await this.idem.hasActiveRecord(
      actor,
      `POST /ai-practice/conversations/${conversationId}/turns/audio`,
      idempotencyKey,
    );
    if (existing) return;
    await this.verifyTurnAllowed(actor, conversationId, true);
  }

  async sendTurn(
    actor: Actor,
    conversationId: string,
    input: SendConversationTurnInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: ConversationView }> {
    const cleanText = scrubSensitiveText(input.content_text).trim();
    if (!cleanText) {
      throw new AppError(422, 'VALIDATION_FAILED');
    }
    return this.processTurn({
      actor,
      conversationId,
      idempotencyKey,
      idempotencyPath: `POST /ai-practice/conversations/${conversationId}/turns`,
      idempotencyPayload: input,
      inputModality: input.input_modality,
      learnerText: cleanText,
    });
  }

  async sendAudioTurn(
    actor: Actor,
    conversationId: string,
    audioPayload: ParsedAudioAttemptPayload,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: ConversationView }> {
    requireRole(actor, 'student');
    const aiCfg = await this.effectiveConfig();
    if (aiCfg.audio_mode !== 'provider_audio') {
      throw new AppError(422, 'AUDIO_UPLOAD_DISABLED');
    }
    const inspected = validateAudioAttemptPayload({
      buffer: audioPayload.buffer,
      mimeType: audioPayload.mimeType,
      maxAudioBytes: aiCfg.max_audio_bytes,
      maxDurationSeconds: 120,
    });
    const cleanTranscript = audioPayload.transcriptText
      ? scrubSensitiveText(audioPayload.transcriptText).trim()
      : undefined;

    const audioSha256 = createHash('sha256').update(audioPayload.buffer).digest('hex');

    return this.processTurn({
      actor,
      conversationId,
      idempotencyKey,
      idempotencyPath: `POST /ai-practice/conversations/${conversationId}/turns/audio`,
      idempotencyPayload: {
        audioSha256,
        byteLength: audioPayload.buffer.byteLength,
        mimeType: inspected.normalizedMimeType,
        transcriptText: cleanTranscript ?? '',
      },
      inputModality: 'voice_audio',
      learnerText: cleanTranscript,
      audioInput: {
        mimeType: inspected.normalizedMimeType,
        dataBase64: audioPayload.buffer.toString('base64'),
        durationSeconds: inspected.durationSeconds,
      },
    });
  }

  private async processTurn(params: {
    actor: Actor;
    conversationId: string;
    idempotencyKey: unknown;
    idempotencyPath: string;
    idempotencyPayload: unknown;
    inputModality: 'voice_audio' | 'speech_recognition' | 'typed';
    learnerText?: string | undefined;
    audioInput?: { mimeType: string; dataBase64: string; durationSeconds: number } | undefined;
  }): Promise<{ status: number; body: ConversationView }> {
    const replay = await this.idem.lookupReplay(
      params.actor,
      params.idempotencyPath,
      params.idempotencyKey,
      params.idempotencyPayload,
      async (tx) => {
        requireRole(params.actor, 'student');
        const conv = await this.repo.findById(tx, params.conversationId);
        if (!conv || conv.student_id !== params.actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
    if (replay) {
      return { status: replay.status, body: replay.body as ConversationView };
    }

    const preflight = await this.verifyTurnAllowed(
      params.actor,
      params.conversationId,
      params.inputModality === 'voice_audio',
    );

    let aiResult;
    const isRescue = !params.audioInput && isVietnameseRescueRequest(params.learnerText);
    if (isRescue && params.learnerText) {
      const lastAssistantTurn = [...preflight.turns]
        .reverse()
        .find((t) => t.speaker === 'assistant');
      aiResult = {
        data: buildVietnameseRescueTurn({
          learnerText: params.learnerText,
          lastAssistantText: lastAssistantTurn?.content_text ?? null,
          topicTitle: preflight.conv.topic_title,
          targetPhrases: preflight.conv.target_phrases,
          cefrSpeed: preflight.conv.cefr_speed ?? null,
          roleDescription: preflight.conv.role_description ?? null,
          scenarioKind: preflight.conv.scenario_kind,
        }),
      };
    } else {
      try {
        const prompt = buildConversationTurnMessages({
          personaName: preflight.conv.persona_name,
          scenarioKind: preflight.conv.scenario_kind,
          difficulty: preflight.conv.difficulty_band,
          topicTitle: preflight.conv.topic_title,
          targetPhrases: preflight.conv.target_phrases,
          cefrSpeed: preflight.conv.cefr_speed ?? null,
          roleDescription: preflight.conv.role_description ?? null,
          history: preflight.turns.map((t) => ({
            speaker: t.speaker,
            content_text: t.content_text,
          })),
          learnerInputText: params.learnerText,
          hasAudioInput: Boolean(params.audioInput),
          snapshot: preflight.snapshot,
        });

        aiResult = await this.providers.generateStructuredJson({
          ...prompt,
          modelTier: 'fast',
          ...(params.audioInput ? { audioInput: params.audioInput } : {}),
          temperature: params.audioInput ? 0.3 : 0.65,
          fixtureOutput: () =>
            buildFixtureConversationTurn({
              learnerText:
                params.learnerText && params.learnerText.length > 0
                  ? params.learnerText
                  : 'I think daily practice helps me speak more clearly.',
              studentTurnNumber: preflight.studentTurns + 1,
              targetPhrases: preflight.conv.target_phrases,
            }),
          validate: (raw) =>
            validateConversationTurnOutput(raw, params.audioInput ? undefined : params.learnerText),
        });
      } catch (error) {
        this.mapProviderError(error);
      }
    }

    const result = await this.idem.execute(
      params.actor,
      params.idempotencyPath,
      params.idempotencyKey,
      params.idempotencyPayload,
      async (tx) => {
        const conv = await this.repo.findById(tx, params.conversationId, 'update');
        if (!conv || conv.student_id !== params.actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (conv.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }
        const enrollment = await this.practiceRepo.findEnrollment(tx, conv.enrollment_id, 'share');
        if (!enrollment || enrollment.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }
        const consent = await this.practiceRepo.findAiConsent(tx, conv.enrollment_id, 'share');
        const consentDefault = this.settings
          ? await this.settings.resolveConsentDefault(tx)
          : this.config.env.AI_CONSENT_DEFAULT;
        const allowed = consent ? consent.allowed : consentDefault === 'allowed';
        if (!allowed) {
          throw new AppError(409, 'AI_CONSENT_REQUIRED');
        }
        const turns = (await this.repo.listTurns(tx, [conv.id])).get(conv.id) ?? [];
        const studentTurnsCount = turns.filter((t) => t.speaker === 'student').length;
        if (studentTurnsCount >= MAX_STUDENT_TURNS_PER_CONVERSATION || conv.turn_count >= 23) {
          throw new AppError(409, 'CONVERSATION_TURN_LIMIT');
        }

        const now = this.clock.now();
        const studentTurnNum = conv.turn_count + 1;
        const assistantTurnNum = conv.turn_count + 2;
        const persistedLearnerText =
          !params.audioInput && params.learnerText && params.learnerText.trim().length > 0
            ? normalizeWhitespace(params.learnerText)
            : aiResult.data.learner_transcript;

        await this.repo.insertTurn(tx, {
          id: randomUUID(),
          conversation_id: conv.id,
          turn_number: studentTurnNum,
          speaker: 'student',
          content_text: persistedLearnerText,
          input_modality: params.inputModality,
          micro_correction: aiResult.data.micro_correction,
          vietnamese_hint: null,
          suggested_replies: [],
          created_at: now,
        });

        await this.repo.insertTurn(tx, {
          id: randomUUID(),
          conversation_id: conv.id,
          turn_number: assistantTurnNum,
          speaker: 'assistant',
          content_text: aiResult.data.assistant_reply,
          input_modality: null,
          micro_correction: null,
          vietnamese_hint: aiResult.data.vietnamese_hint,
          suggested_replies: aiResult.data.suggested_replies,
          created_at: new Date(now.getTime() + 1),
        });

        const updatedConv = required(
          await this.repo.updateTurnCount(tx, conv.id, assistantTurnNum),
        );
        const allTurns = (await this.repo.listTurns(tx, [conv.id])).get(conv.id) ?? [];
        return { status: 201, body: mapConversationRow(updatedConv, allTurns) };
      },
      async (tx) => {
        requireRole(params.actor, 'student');
        const conv = await this.repo.findById(tx, params.conversationId);
        if (!conv || conv.student_id !== params.actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    return { status: result.status, body: result.body as ConversationView };
  }

  async getTurnAudio(
    actor: Actor,
    conversationId: string,
    turnId: string,
  ): Promise<ConversationAudioView> {
    requireRole(actor, 'student');
    const aiCfg = await this.effectiveConfig();
    if (!this.isAiEnabled(aiCfg)) {
      throw new AppError(503, 'AI_DISABLED');
    }
    if (aiCfg.audio_mode !== 'provider_audio') {
      throw new AppError(422, 'AUDIO_UPLOAD_DISABLED');
    }

    const turnData = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const conv = await this.repo.findById(tx, conversationId);
      if (!conv || conv.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const consent = await this.practiceRepo.findAiConsent(tx, conv.enrollment_id);
      const consentDefault = this.settings
        ? await this.settings.resolveConsentDefault(tx)
        : aiCfg.consent_default;
      const allowed = consent ? consent.allowed : consentDefault === 'allowed';
      if (!allowed) {
        throw new AppError(409, 'AI_CONSENT_REQUIRED');
      }
      const turn = await this.repo.findTurnById(tx, conversationId, turnId);
      if (!turn || turn.speaker !== 'assistant') {
        throw new AppError(404, 'NOT_FOUND');
      }
      return { conv, turn };
    });

    const cacheKey = `${conversationId}:${turnId}`;
    const cached = this.turnAudioCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const existingInFlight = this.inFlightTurnAudio.get(cacheKey);
    if (existingInFlight) {
      return existingInFlight;
    }

    const synthesisTask = (async (): Promise<ConversationAudioView> => {
      const stillCached = this.turnAudioCache.get(cacheKey);
      if (stillCached) return stillCached;

      await this.ttsThrottle.hit(`ai-tts:user:${actor.id}`, this.clock.now().getTime());

      let synth;
      try {
        synth = await this.providers.synthesizeListeningAudio({
          sessionId: turnData.turn.id,
          audioScript: turnData.turn.content_text,
          segments: [
            {
              speaker_label: turnData.conv.persona_name.split('·')[0]?.trim() || 'Alex',
              text: turnData.turn.content_text,
            },
          ],
        });
      } catch (error) {
        this.mapProviderError(error);
      }

      const view: ConversationAudioView = {
        conversation_id: conversationId,
        turn_id: turnId,
        mime_type: 'audio/wav',
        duration_seconds: synth.durationSeconds,
        audio_base64: synth.buffer.toString('base64'),
      };
      if (
        !this.turnAudioCache.has(cacheKey) &&
        this.turnAudioCache.size >= MAX_CACHED_TURN_AUDIO_ENTRIES
      ) {
        const oldest = this.turnAudioCache.keys().next().value;
        if (oldest !== undefined) {
          this.turnAudioCache.delete(oldest);
        }
      }
      this.turnAudioCache.set(cacheKey, view);
      return view;
    })();

    this.inFlightTurnAudio.set(cacheKey, synthesisTask);
    try {
      return await synthesisTask;
    } finally {
      if (this.inFlightTurnAudio.get(cacheKey) === synthesisTask) {
        this.inFlightTurnAudio.delete(cacheKey);
      }
    }
  }

  async finishConversation(
    actor: Actor,
    conversationId: string,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: ConversationView }> {
    requireRole(actor, 'student');
    const replay = await this.idem.lookupReplay(
      actor,
      `POST /ai-practice/conversations/${conversationId}/finish`,
      idempotencyKey,
      {},
      async (tx) => {
        requireRole(actor, 'student');
        const conv = await this.repo.findById(tx, conversationId);
        if (!conv || conv.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
    if (replay) {
      return { status: replay.status, body: replay.body as ConversationView };
    }
    const aiCfg = await this.effectiveConfig();
    if (!this.isAiEnabled(aiCfg)) {
      throw new AppError(503, 'AI_DISABLED');
    }

    const preflight = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const conv = await this.repo.findById(tx, conversationId);
      if (!conv || conv.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (conv.status !== 'active') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const turns = (await this.repo.listTurns(tx, [conv.id])).get(conv.id) ?? [];
      if (turns.some((t) => t.speaker === 'student')) {
        const consent = await this.practiceRepo.findAiConsent(tx, conv.enrollment_id);
        const consentDefault = this.settings
          ? await this.settings.resolveConsentDefault(tx)
          : aiCfg.consent_default;
        const allowed = consent ? consent.allowed : consentDefault === 'allowed';
        if (!allowed) {
          throw new AppError(409, 'AI_CONSENT_REQUIRED');
        }
      }
      const enrollment = required(await this.practiceRepo.findEnrollment(tx, conv.enrollment_id));
      const assessment = await this.practiceRepo.findLatestAssessmentContext(
        tx,
        conv.enrollment_id,
      );
      const plan = await this.practiceRepo.findPublishedPlanSummary(tx, conv.enrollment_id);
      const rubricVersion = resolveAnalyticRubricVersion({
        latestAssessmentRubric: assessment.rubric_version,
        courseTitle: enrollment.course_title_snapshot,
        courseCode: enrollment.course_code,
        targetDescription: enrollment.target_description,
        planGoal: plan?.goal ?? null,
      });
      const rubric = required(await this.practiceRepo.findRubricMetadata(tx, rubricVersion));
      const snapshot =
        (await this.knowledgeGraph?.loadAiSnapshot(tx, conv.enrollment_id, this.clock.now())) ??
        null;
      return { conv, turns, rubric, snapshot };
    });

    const scoredTurns = filterOutRescueTurns(preflight.turns);
    const hasStudentTurns = scoredTurns.some((t) => t.speaker === 'student');
    type DebriefData = ReturnType<typeof buildFixtureConversationDebrief>;
    let debriefData: DebriefData | null = null;
    if (hasStudentTurns) {
      const prompt = buildConversationDebriefMessages({
        topicTitle: preflight.conv.topic_title,
        rubricScaleMax: preflight.rubric.scale_max,
        rubricUnitLabel: preflight.rubric.unit_label,
        turns: scoredTurns,
        snapshot: preflight.snapshot,
      });
      let generatedData: DebriefData | null = null;
      let lastError: unknown = null;
      for (let attemptIdx = 0; attemptIdx < 2; attemptIdx += 1) {
        const attemptStartedAt = Date.now();
        try {
          const generated = await this.providers.generateStructuredJson({
            ...prompt,
            modelTier: 'fast',
            temperature: attemptIdx === 0 ? 0.4 : 0.2,
            maxRetries: 0,
            retryOnTimeout: false,
            fixtureOutput: () =>
              buildFixtureConversationDebrief({
                rubricScaleMax: preflight.rubric.scale_max,
                rubricUnitLabel: preflight.rubric.unit_label,
                targetPhrases: preflight.conv.target_phrases,
                turns: scoredTurns,
              }),
            validate: (raw) => validateConversationDebriefOutput(raw, preflight.rubric.scale_max),
          });
          generatedData = generated.data;
          break;
        } catch (error) {
          lastError = error;
          const elapsedMs = Math.max(0, Date.now() - attemptStartedAt);
          const code = error instanceof AiProviderException ? error.code : 'AI_PROVIDER_ERROR';
          const reason = error instanceof Error ? error.message : 'unknown';
          const isSlowTimeout =
            error instanceof AiProviderException &&
            error.code === 'AI_PROVIDER_TIMEOUT' &&
            elapsedMs >= DEBRIEF_RETRY_MAX_TIMEOUT_ELAPSED_MS;
          const shouldRetry =
            attemptIdx === 0 &&
            error instanceof AiProviderException &&
            !isSlowTimeout &&
            (error.code === 'AI_INVALID_OUTPUT' || error.retryable);
          this.logger.warn(
            `AI conversation ${conversationId} debrief attempt ${attemptIdx + 1}/2 failed (${code}: ${reason})${shouldRetry ? '; retrying once' : ''}`,
          );
          if (!shouldRetry) break;
          if (error.code !== 'AI_INVALID_OUTPUT' && DEBRIEF_RETRY_BACKOFF_MS > 0) {
            await new Promise((resolve) => setTimeout(resolve, DEBRIEF_RETRY_BACKOFF_MS));
          }
        }
      }
      if (!generatedData) {
        this.mapProviderError(lastError);
      }
      debriefData = {
        ...generatedData,
        errors: filterOutRescueErrors(generatedData.errors),
      };
    }

    const result = await this.idem.execute(
      actor,
      `POST /ai-practice/conversations/${conversationId}/finish`,
      idempotencyKey,
      {},
      async (tx) => {
        const conv = await this.repo.findById(tx, conversationId, 'update');
        if (!conv || conv.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (conv.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }
        const lockedTurns = (await this.repo.listTurns(tx, [conv.id])).get(conv.id) ?? [];
        if (lockedTurns.length !== preflight.turns.length) {
          throw new AppError(409, 'CONFLICT');
        }
        if (hasStudentTurns) {
          const consent = await this.practiceRepo.findAiConsent(tx, conv.enrollment_id, 'share');
          const consentDefault = this.settings
            ? await this.settings.resolveConsentDefault(tx)
            : aiCfg.consent_default;
          const allowed = consent ? consent.allowed : consentDefault === 'allowed';
          if (!allowed) {
            throw new AppError(409, 'AI_CONSENT_REQUIRED');
          }
        }
        const now = this.clock.now();
        const summaryPayload =
          debriefData !== null
            ? {
                ...debriefData,
                scale_max: preflight.rubric.scale_max,
                unit_label: preflight.rubric.unit_label,
                created_review_cards_count: debriefData.errors.length,
              }
            : null;

        if (debriefData && debriefData.errors.length > 0) {
          await this.practiceRepo.batchUpsertReviewCards(
            tx,
            debriefData.errors.map((err, idx) => ({
              enrollment_id: conv.enrollment_id,
              student_id: actor.id,
              source_type: 'ai_practice_error' as const,
              source_id: deterministicConversationErrorSourceId(conv.id, idx),
              skill: 'speaking' as const,
              category: err.category,
              prompt_front: `Chỉnh lại câu nói: "${err.learner_expression}"`.slice(0, 500),
              answer_back:
                `${err.corrected_expression}${err.explanation ? ` — ${err.explanation}` : ''}`.slice(
                  0,
                  1000,
                ),
              example_sentence: err.corrected_expression.slice(0, 500),
              deck_name: 'Lỗi nói AI',
              now,
            })),
          );
        }

        const updated = required(
          await this.repo.finishConversation(tx, {
            id: conv.id,
            status: hasStudentTurns ? 'completed' : 'abandoned',
            summary_payload: summaryPayload,
            completed_at: now,
          }),
        );

        await appendAudit(
          tx,
          actor,
          'ai_practice_conversation.finished',
          'ai_practice_conversation',
          conv.id,
          {
            status: updated.status,
            created_review_cards_count: summaryPayload?.created_review_cards_count ?? 0,
          },
        );

        const turns = (await this.repo.listTurns(tx, [conv.id])).get(conv.id) ?? [];
        return { status: 200, body: mapConversationRow(updated, turns) };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const conv = await this.repo.findById(tx, conversationId);
        if (!conv || conv.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    return { status: result.status, body: result.body as ConversationView };
  }

  async shareWithTeacher(
    actor: Actor,
    conversationId: string,
  ): Promise<ShareConversationWithTeacherView> {
    requireRole(actor, 'student');
    return this.db.transaction(async (tx) => {
      const conv = await this.repo.findById(tx, conversationId, 'update');
      if (!conv || conv.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const alreadyShared = Boolean(conv.shared_with_teacher_at);
      const now = this.clock.now();
      const updated = required(await this.repo.markSharedWithTeacher(tx, conv.id, now));
      const turns = (await this.repo.listTurns(tx, [conv.id])).get(conv.id) ?? [];

      const summaryErrors = filterOutRescueErrors(conv.summary_payload?.errors ?? []);
      const turnErrors = filterOutRescueTurns(turns)
        .filter((t) => t.speaker === 'student' && t.micro_correction?.has_error)
        .flatMap((t) => {
          const corr = t.micro_correction;
          if (!corr?.has_error || !corr.natural_version) return [];
          return [
            {
              category: corr.category ?? ('grammar' as const),
              learner_expression: t.content_text,
              corrected_expression: corr.natural_version,
              explanation: corr.short_tip_vi ?? 'Diễn đạt tự nhiên hơn trong giao tiếp 1-1.',
            },
          ];
        });

      const errorsToSync = (summaryErrors.length > 0 ? summaryErrors : turnErrors).slice(0, 10);
      if (errorsToSync.length > 0) {
        await this.practiceRepo.batchUpsertReviewCards(
          tx,
          errorsToSync.map((err, idx) => ({
            enrollment_id: conv.enrollment_id,
            student_id: actor.id,
            source_type: 'ai_practice_error' as const,
            source_id: deterministicConversationErrorSourceId(conv.id, idx),
            skill: 'speaking' as const,
            category: err.category,
            prompt_front: `Chỉnh lại câu nói: "${err.learner_expression}"`.slice(0, 500),
            answer_back:
              `${err.corrected_expression}${err.explanation ? ` — ${err.explanation}` : ''}`.slice(
                0,
                1000,
              ),
            example_sentence: err.corrected_expression.slice(0, 500),
            deck_name: 'Lỗi nói AI',
            now,
          })),
        );
      }

      if (!alreadyShared) {
        const enrollment = await this.practiceRepo.findEnrollment(tx, conv.enrollment_id);
        if (enrollment?.mentor_id && enrollment.mentor_id !== actor.id) {
          await deliverNotification(tx, {
            userId: enrollment.mentor_id,
            dedupeKey: `conversation:${conv.id}:shared_with_teacher`,
            title: 'Học viên vừa chia sẻ buổi luyện nói AI',
            body: `Có ${errorsToSync.length} điểm cần chỉnh từ buổi luyện nói "${conv.topic_title}" đã được đồng bộ vào bộ thẻ Lỗi nói AI.`,
            actionUrl: `/teacher/hoc-vien?ho-so=${conv.enrollment_id}`,
            entityType: 'enrollment',
            entityId: conv.enrollment_id,
            now,
          });
        }
        await appendAudit(
          tx,
          actor,
          'ai_practice_conversation.shared_with_teacher',
          'ai_practice_conversation',
          conv.id,
          {
            synced_review_cards_count: errorsToSync.length,
          },
        );
      }

      return {
        ...mapConversationRow(updated, turns),
        synced_review_cards_count: errorsToSync.length,
        already_shared: alreadyShared,
      };
    });
  }
}
