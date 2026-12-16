import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { speakingPromptStoredSchema, writingPromptStoredSchema } from '../ai-practice.dto';
import type {
  ListeningPromptStored,
  ReadingPromptStored,
  SpeakingFeedbackPayload,
  SpeakingInputModality,
  SpeakingPromptStored,
  WritingFeedbackPayload,
  WritingPromptStored,
} from '../ai-practice.dto';
import { inspectWavRms } from '../domain/audio-inspector';
import {
  buildFixturePracticePrompt,
  buildFixtureSpeakingAttemptFeedback,
  buildFixtureWritingAttemptFeedback,
  buildPracticePromptGenerationMessages,
  buildPracticeSpeakingGradingMessages,
  buildPracticeWritingGradingMessages,
  splitSpeakingCriteriaForMode,
  validatePracticePromptOutput,
  validatePracticeSpeakingFeedbackOutput,
  validatePracticeWritingFeedbackOutput,
} from '../domain/practice-policy';
import type { PracticeGenerationContext, SpeakingAudioProfile } from '../domain/practice-policy';
import { AiProviderException, AiProviderRegistry } from '../infrastructure/ai-provider';
import type { AiAudioInput, StructuredJsonResult } from '../infrastructure/ai-provider';
import { AiPracticeRepository } from '../infrastructure/ai-practice.repository';

function extractGenerationContext(rawPayload: unknown): PracticeGenerationContext | null {
  if (typeof rawPayload !== 'object' || rawPayload === null || Array.isArray(rawPayload)) {
    return null;
  }
  const candidate = Reflect.get(rawPayload, '_context');
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return null;
  }
  return candidate as PracticeGenerationContext;
}

const MAX_CONCURRENT_PRACTICE_TASKS = 4;
const PRACTICE_LEASE_REAP_INTERVAL_MS = 30_000;

type PracticeWorkItem = { kind: 'session'; id: string } | { kind: 'attempt'; id: string };

@Injectable()
export class AiPracticeWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiPracticeWorkerService.name);
  private readonly inFlight = new Set<Promise<void>>();
  private readonly activeSessionIds = new Set<string>();
  private readonly activeAttemptIds = new Set<string>();
  private readonly runningSessions = new Map<string, Promise<void>>();
  private readonly runningAttempts = new Map<string, Promise<void>>();
  private readonly pendingQueue: PracticeWorkItem[] = [];
  private readonly retryTimers = new Set<ReturnType<typeof setTimeout>>();
  private recoveryTimer: ReturnType<typeof setTimeout> | undefined;
  private reaperInterval: ReturnType<typeof setInterval> | undefined;
  private recovering = false;
  private shuttingDown = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AiPracticeRepository) private readonly repo: AiPracticeRepository,
    @Inject(AiProviderRegistry) private readonly providers: AiProviderRegistry,
  ) {}

  onModuleInit(): void {
    this.recoveryTimer = setTimeout(() => {
      this.recoveryTimer = undefined;
      if (!this.shuttingDown) {
        void this.recoverPendingWork().catch(() => {
          if (!this.shuttingDown) {
            this.logger.warn('AI self-practice recovery skipped or failed during startup');
          }
        });
      }
    }, 50);
    this.recoveryTimer.unref();

    this.reaperInterval = setInterval(() => {
      if (!this.shuttingDown) {
        void this.recoverPendingWork().catch(() => {
          if (!this.shuttingDown) {
            this.logger.warn('Periodic AI self-practice lease recovery failed');
          }
        });
      }
    }, PRACTICE_LEASE_REAP_INTERVAL_MS);
    this.reaperInterval.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    this.pendingQueue.length = 0;
    if (this.recoveryTimer) {
      clearTimeout(this.recoveryTimer);
      this.recoveryTimer = undefined;
    }
    if (this.reaperInterval) {
      clearInterval(this.reaperInterval);
      this.reaperInterval = undefined;
    }
    for (const timer of this.retryTimers) {
      clearTimeout(timer);
    }
    this.retryTimers.clear();
    if (this.inFlight.size > 0) {
      await Promise.allSettled([...this.inFlight]);
    }
  }

  private scheduleAttemptRetry(attemptId: string): void {
    if (this.shuttingDown) return;
    const timer = setTimeout(() => {
      this.retryTimers.delete(timer);
      if (!this.shuttingDown) {
        this.enqueueAttempt(attemptId);
      }
    }, 25);
    timer.unref();
    this.retryTimers.add(timer);
  }

  private async isConsentAllowed(enrollmentId: string): Promise<boolean> {
    const consent = await this.repo.findAiConsent(this.db, enrollmentId);
    return consent ? consent.allowed : this.providers.consentDefault() === 'allowed';
  }

  private async failAttemptWithAudioCleanup(
    attemptId: string,
    errorCode: string,
    leaseToken: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const failed = await this.repo.markAttemptFailed(
        tx,
        attemptId,
        errorCode,
        this.clock.now(),
        leaseToken,
      );
      if (failed) {
        await this.repo.deleteAttemptAudio(tx, attemptId);
      }
    });
  }

  enqueueSession(sessionId: string): void {
    if (this.shuttingDown || this.activeSessionIds.has(sessionId)) return;
    this.activeSessionIds.add(sessionId);
    this.pendingQueue.push({ kind: 'session', id: sessionId });
    this.drainQueue();
  }

  enqueueAttempt(attemptId: string): void {
    if (this.shuttingDown || this.activeAttemptIds.has(attemptId)) return;
    this.activeAttemptIds.add(attemptId);
    this.pendingQueue.push({ kind: 'attempt', id: attemptId });
    this.drainQueue();
  }

  private drainQueue(): void {
    while (!this.shuttingDown && this.inFlight.size < MAX_CONCURRENT_PRACTICE_TASKS) {
      const next = this.pendingQueue.shift();
      if (!next) break;
      const task = (
        next.kind === 'session' ? this.processSession(next.id) : this.processAttempt(next.id)
      )
        .catch((error) => {
          if (!this.shuttingDown) {
            this.logger.error(
              `AI practice ${next.kind} worker error: ${error instanceof Error ? error.message : 'unknown'}`,
            );
          }
        })
        .finally(() => {
          if (next.kind === 'session') {
            this.activeSessionIds.delete(next.id);
          } else {
            this.activeAttemptIds.delete(next.id);
          }
          this.inFlight.delete(task);
          this.drainQueue();
        });
      this.inFlight.add(task);
    }
  }

  async recoverPendingWork(): Promise<number> {
    if (this.shuttingDown || this.recovering) return 0;
    this.recovering = true;
    try {
      try {
        await this.repo.expireStaleSessions(this.db, this.clock.now());
      } catch {
        if (!this.shuttingDown) {
          this.logger.warn(
            'AI practice session expiration sweep failed; continuing lease recovery',
          );
        }
      }
      const { sessionIds, attemptIds } = await this.repo.recoverInterruptedWork(this.db);
      for (const id of sessionIds) {
        if (this.shuttingDown) break;
        this.enqueueSession(id);
      }
      for (const id of attemptIds) {
        if (this.shuttingDown) break;
        this.enqueueAttempt(id);
      }
      return sessionIds.length + attemptIds.length;
    } finally {
      this.recovering = false;
    }
  }

  private runSingleFlight(
    inFlightMap: Map<string, Promise<void>>,
    id: string,
    work: () => Promise<void>,
  ): Promise<void> {
    if (this.shuttingDown) return Promise.resolve();
    const existing = inFlightMap.get(id);
    if (existing) return existing;
    const run = work().finally(() => {
      if (inFlightMap.get(id) === run) {
        inFlightMap.delete(id);
      }
    });
    inFlightMap.set(id, run);
    return run;
  }

  processSession(sessionId: string): Promise<void> {
    return this.runSingleFlight(this.runningSessions, sessionId, () =>
      this.executeProcessSession(sessionId),
    );
  }

  private async executeProcessSession(sessionId: string): Promise<void> {
    if (this.shuttingDown) return;
    await this.providers.refreshConfig?.();
    const claimed = await this.repo.claimQueuedSession(
      this.db,
      sessionId,
      this.providers.workerLeaseSeconds(),
    );
    if (!claimed || this.shuttingDown) return;
    const { session, leaseToken } = claimed;

    const context = extractGenerationContext(session.prompt_payload);
    if (!context) {
      await this.repo.markSessionFailed(this.db, sessionId, 'AI_INVALID_OUTPUT', leaseToken);
      return;
    }

    if (!(await this.isConsentAllowed(session.enrollment_id))) {
      await this.repo.markSessionFailed(this.db, sessionId, 'AI_CONSENT_REQUIRED', leaseToken);
      return;
    }

    const promptMessages = buildPracticePromptGenerationMessages(context);
    let generated:
      | StructuredJsonResult<
          ReadingPromptStored | WritingPromptStored | ListeningPromptStored | SpeakingPromptStored
        >
      | undefined;
    let lastError: unknown = null;
    for (let attemptIdx = 0; attemptIdx < 2; attemptIdx += 1) {
      try {
        generated = await this.providers.generateStructuredJson({
          ...promptMessages,
          modelTier: 'fast',
          temperature: attemptIdx === 0 ? 0.3 : 0.2,
          maxRetries: 0,
          fixtureOutput: () => buildFixturePracticePrompt(context),
          validate: (raw) =>
            validatePracticePromptOutput(
              context.skill,
              context.difficulty_band,
              context.writing_task_type,
              raw,
              context.speaking_part_kind ?? null,
            ),
        });
        break;
      } catch (error) {
        if (this.shuttingDown) return;
        lastError = error;
        const code = error instanceof AiProviderException ? error.code : 'AI_PROVIDER_ERROR';
        const reason = error instanceof Error ? error.message : 'unknown';
        const shouldRetry =
          attemptIdx === 0 &&
          (code === 'AI_INVALID_OUTPUT' ||
            (error instanceof AiProviderException && error.retryable));
        this.logger.warn(
          `AI practice session ${sessionId} (${context.skill}) generation failed (${code}: ${reason})${shouldRetry ? '; retrying once' : ''}`,
        );
        if (!shouldRetry) break;
      }
    }
    if (!generated) {
      const code = lastError instanceof AiProviderException ? lastError.code : 'AI_PROVIDER_ERROR';
      await this.repo.markSessionFailed(this.db, sessionId, code, leaseToken);
      return;
    }

    if (this.shuttingDown) return;

    await this.db.transaction(async (tx) => {
      if (this.shuttingDown) return;
      // Lock enrollments -> ai_consents -> ai_practice_sessions in canonical parent-to-child order
      // and re-verify consent before exposing generated content.
      await this.repo.findEnrollment(tx, session.enrollment_id, 'share');
      const consent = await this.repo.findAiConsent(tx, session.enrollment_id, 'share');
      const consentAllowed = consent
        ? consent.allowed
        : this.providers.consentDefault() === 'allowed';
      const locked = await this.repo.findSessionById(tx, sessionId, 'update');
      if (!locked || locked.status !== 'queued') return;
      if (!consentAllowed) {
        await this.repo.markSessionFailed(tx, sessionId, 'AI_CONSENT_REQUIRED', leaseToken);
        return;
      }
      await this.repo.markSessionReady(tx, sessionId, {
        topic_title: generated.data.topic_title,
        prompt_payload: generated.data,
        provider_name: generated.provider,
        model_name: generated.model,
        lease_token: leaseToken,
      });
    });
  }

  processAttempt(attemptId: string): Promise<void> {
    return this.runSingleFlight(this.runningAttempts, attemptId, () =>
      this.executeProcessAttempt(attemptId),
    );
  }

  private async executeProcessAttempt(attemptId: string): Promise<void> {
    if (this.shuttingDown) return;
    await this.providers.refreshConfig?.();
    const claimedResult = await this.repo.claimQueuedAttempt(
      this.db,
      attemptId,
      this.providers.workerLeaseSeconds(),
    );
    if (!claimedResult || this.shuttingDown) return;
    const { attempt: claimed, leaseToken } = claimedResult;

    const session = await this.repo.findSessionById(this.db, claimed.session_id);
    if (!session || (session.skill !== 'writing' && session.skill !== 'speaking')) {
      await this.failAttemptWithAudioCleanup(attemptId, 'AI_INVALID_OUTPUT', leaseToken);
      return;
    }

    if (!(await this.isConsentAllowed(session.enrollment_id))) {
      await this.failAttemptWithAudioCleanup(attemptId, 'AI_CONSENT_REQUIRED', leaseToken);
      return;
    }

    const rubric = await this.repo.findRubricMetadata(this.db, session.rubric_version);
    if (!rubric) {
      await this.failAttemptWithAudioCleanup(attemptId, 'UNKNOWN_RUBRIC', leaseToken);
      return;
    }

    const previousScore = await this.repo.findPreviousSucceededScore(
      this.db,
      session.id,
      claimed.attempt_number,
    );

    if (session.skill === 'speaking') {
      const parsedPrompt = speakingPromptStoredSchema.safeParse(session.prompt_payload);
      if (!parsedPrompt.success) {
        await this.failAttemptWithAudioCleanup(attemptId, 'AI_INVALID_OUTPUT', leaseToken);
        return;
      }
      const promptPayload = parsedPrompt.data;
      const submission = claimed.submission_payload;
      const inputModality: SpeakingInputModality =
        'input_modality' in submission &&
        (submission.input_modality === 'speech_recognition' ||
          submission.input_modality === 'typed_fallback' ||
          submission.input_modality === 'audio_upload')
          ? submission.input_modality
          : 'typed_fallback';
      const evaluatePronunciation =
        claimed.grading_mode === 'ai_rubric' || inputModality === 'audio_upload';

      const rawTranscript =
        'transcript_text' in submission && typeof submission.transcript_text === 'string'
          ? submission.transcript_text
          : null;

      if (!evaluatePronunciation && (!rawTranscript || rawTranscript.trim().length === 0)) {
        await this.failAttemptWithAudioCleanup(attemptId, 'AI_INVALID_OUTPUT', leaseToken);
        return;
      }

      let audioInput: AiAudioInput | undefined;
      let audioProfile: SpeakingAudioProfile | undefined;

      if (evaluatePronunciation) {
        const audioRow = await this.repo.findAttemptAudio(this.db, attemptId);
        if (!audioRow || audioRow.audio_bytes.byteLength === 0) {
          await this.failAttemptWithAudioCleanup(attemptId, 'AI_INVALID_OUTPUT', leaseToken);
          return;
        }
        audioInput = {
          mimeType: audioRow.mime_type,
          dataBase64: audioRow.audio_bytes.toString('base64'),
          durationSeconds: audioRow.duration_seconds,
        };
        audioProfile = {
          byteLength: audioRow.audio_bytes.byteLength,
          durationSeconds: audioRow.duration_seconds,
          rmsAmplitude:
            audioRow.mime_type === 'audio/wav' ? inspectWavRms(audioRow.audio_bytes) : null,
          audioSha256: audioRow.audio_sha256,
        };
      }

      const allCriteria = await this.repo.listRubricCriteria(
        this.db,
        session.rubric_version,
        'speaking',
        null,
      );
      if (allCriteria.length === 0) {
        await this.failAttemptWithAudioCleanup(attemptId, 'UNKNOWN_RUBRIC', leaseToken);
        return;
      }

      const { evaluatedCriteria } = splitSpeakingCriteriaForMode(
        allCriteria,
        evaluatePronunciation,
      );
      const promptMessages = buildPracticeSpeakingGradingMessages({
        promptPayload,
        transcriptText: rawTranscript,
        evaluatePronunciation,
        rubric,
        evaluatedCriteria,
      });
      const effectivePromptMessages =
        claimed.retry_count > 0
          ? {
              ...promptMessages,
              system: `${promptMessages.system}\n\nSTRICT SCHEMA RETRY: Return ONLY a single valid JSON object matching every required field, type, and constraint in the JSON Schema.`,
            }
          : promptMessages;

      let graded: StructuredJsonResult<SpeakingFeedbackPayload>;
      try {
        graded = await this.providers.generateStructuredJson({
          ...effectivePromptMessages,
          ...(audioInput && { audioInput }),
          temperature: 0.2,
          maxRetries: 0,
          fixtureOutput: () =>
            buildFixtureSpeakingAttemptFeedback({
              transcriptText: rawTranscript,
              partKind: promptPayload.part_kind,
              inputModality,
              evaluatePronunciation,
              ...(audioProfile && { audioProfile }),
              rubric,
              allSpeakingCriteria: allCriteria,
              previousScore,
              usage: {
                input_tokens: Math.max(
                  20,
                  Math.ceil(
                    ((rawTranscript?.length ?? 0) + (audioProfile?.byteLength ?? 0) / 32) / 4,
                  ),
                ),
                output_tokens: 220,
                latency_ms: 1,
              },
            }),
          validate: (raw) =>
            validatePracticeSpeakingFeedbackOutput({
              transcriptText: rawTranscript,
              partKind: promptPayload.part_kind,
              inputModality,
              evaluatePronunciation,
              rubric,
              allSpeakingCriteria: allCriteria,
              previousScore,
              raw,
            }),
        });
      } catch (error) {
        if (this.shuttingDown) return;
        const code = error instanceof AiProviderException ? error.code : 'AI_PROVIDER_ERROR';
        const reason = error instanceof Error ? error.message : 'unknown';
        const isRetryable =
          (error instanceof AiProviderException && error.retryable) || code === 'AI_INVALID_OUTPUT';
        this.logger.warn(
          `AI speaking attempt ${attemptId} failed (${code}: ${reason}, retry_count=${claimed.retry_count})`,
        );
        if (isRetryable && claimed.retry_count < 2) {
          const requeued = await this.repo.requeueAttemptForRetry(
            this.db,
            attemptId,
            leaseToken,
            code,
          );
          if (requeued) {
            this.scheduleAttemptRetry(attemptId);
            return;
          }
        }
        await this.failAttemptWithAudioCleanup(attemptId, code, leaseToken);
        return;
      }

      if (this.shuttingDown) return;

      await this.db.transaction(async (tx) => {
        if (this.shuttingDown) return;
        const now = this.clock.now();
        await this.repo.findEnrollment(tx, session.enrollment_id, 'share');
        const consent = await this.repo.findAiConsent(tx, session.enrollment_id, 'share');
        const consentAllowed = consent
          ? consent.allowed
          : this.providers.consentDefault() === 'allowed';
        const lockedSession = await this.repo.findSessionById(tx, session.id, 'update');
        if (!lockedSession) return;

        if (!consentAllowed) {
          const failed = await this.repo.markAttemptFailed(
            tx,
            attemptId,
            'AI_CONSENT_REQUIRED',
            now,
            leaseToken,
          );
          if (failed && evaluatePronunciation) {
            await this.repo.deleteAttemptAudio(tx, attemptId);
          }
          return;
        }
        const updated = await this.repo.markAttemptSucceeded(tx, attemptId, {
          ai_feedback_payload: graded.data,
          criteria_evaluated: graded.data.criteria_evaluated,
          criteria_omitted: graded.data.criteria_omitted,
          overall_band_estimate: graded.data.overall_score,
          grading_mode: graded.data.grading_mode,
          provider_name: graded.provider,
          model_name: graded.model,
          completed_at: now,
          transcript_text: graded.data.transcribed_text ?? rawTranscript,
          lease_token: leaseToken,
        });
        if (!updated) return;

        if (evaluatePronunciation) {
          await this.repo.deleteAttemptAudio(tx, attemptId);
        }

        await this.repo.upsertAttemptErrorReviewCards(tx, {
          enrollment_id: session.enrollment_id,
          student_id: session.student_id,
          skill: 'speaking',
          attempt_id: attemptId,
          learning_plan_item_id: session.focus_goal_id,
          errors: graded.data.errors,
          now,
        });

        if (claimed.attempt_number >= 3) {
          await this.repo.updateSessionStatus(
            tx,
            session.id,
            ['ready', 'in_progress', 'expired'],
            'completed',
          );
        } else if (lockedSession.status === 'ready') {
          await this.repo.updateSessionStatus(tx, session.id, ['ready'], 'in_progress');
        }
      });
      return;
    }

    const parsedPrompt = writingPromptStoredSchema.safeParse(session.prompt_payload);
    if (!parsedPrompt.success) {
      await this.repo.markAttemptFailed(
        this.db,
        attemptId,
        'AI_INVALID_OUTPUT',
        this.clock.now(),
        leaseToken,
      );
      return;
    }
    const promptPayload = parsedPrompt.data;

    const submission = claimed.submission_payload;
    if (!('essay_text' in submission) || typeof submission.essay_text !== 'string') {
      await this.repo.markAttemptFailed(
        this.db,
        attemptId,
        'AI_INVALID_OUTPUT',
        this.clock.now(),
        leaseToken,
      );
      return;
    }
    const essayText = submission.essay_text;

    const criteria = await this.repo.listRubricCriteria(
      this.db,
      session.rubric_version,
      'writing',
      promptPayload.writing_task_type,
    );
    if (criteria.length === 0) {
      await this.repo.markAttemptFailed(
        this.db,
        attemptId,
        'UNKNOWN_RUBRIC',
        this.clock.now(),
        leaseToken,
      );
      return;
    }

    const promptMessages = buildPracticeWritingGradingMessages({
      promptPayload,
      essayText,
      rubric,
      criteria,
    });

    let graded: StructuredJsonResult<WritingFeedbackPayload>;
    try {
      graded = await this.providers.generateStructuredJson({
        ...promptMessages,
        temperature: 0.2,
        maxRetries: 0,
        fixtureOutput: () =>
          buildFixtureWritingAttemptFeedback({
            essayText,
            writingTaskType: promptPayload.writing_task_type,
            rubric,
            criteria,
            previousScore,
            usage: {
              input_tokens: Math.max(20, Math.ceil(essayText.length / 4)),
              output_tokens: 240,
              latency_ms: 1,
            },
          }),
        validate: (raw) =>
          validatePracticeWritingFeedbackOutput({
            essayText,
            writingTaskType: promptPayload.writing_task_type,
            rubric,
            criteria,
            previousScore,
            raw,
          }),
      });
    } catch (error) {
      if (this.shuttingDown) return;
      const code = error instanceof AiProviderException ? error.code : 'AI_PROVIDER_ERROR';
      const reason = error instanceof Error ? error.message : 'unknown';
      const isRetryable =
        (error instanceof AiProviderException && error.retryable) || code === 'AI_INVALID_OUTPUT';
      this.logger.warn(
        `AI writing attempt ${attemptId} failed (${code}: ${reason}, retry_count=${claimed.retry_count})`,
      );
      if (isRetryable && claimed.retry_count < 2) {
        const requeued = await this.repo.requeueAttemptForRetry(
          this.db,
          attemptId,
          leaseToken,
          code,
        );
        if (requeued) {
          this.scheduleAttemptRetry(attemptId);
          return;
        }
      }
      await this.repo.markAttemptFailed(this.db, attemptId, code, this.clock.now(), leaseToken);
      return;
    }

    if (this.shuttingDown) return;

    await this.db.transaction(async (tx) => {
      if (this.shuttingDown) return;
      const now = this.clock.now();
      await this.repo.findEnrollment(tx, session.enrollment_id, 'share');
      const consent = await this.repo.findAiConsent(tx, session.enrollment_id, 'share');
      const consentAllowed = consent
        ? consent.allowed
        : this.providers.consentDefault() === 'allowed';
      const lockedSession = await this.repo.findSessionById(tx, session.id, 'update');
      if (!lockedSession) return;

      if (!consentAllowed) {
        await this.repo.markAttemptFailed(tx, attemptId, 'AI_CONSENT_REQUIRED', now, leaseToken);
        return;
      }
      const updated = await this.repo.markAttemptSucceeded(tx, attemptId, {
        ai_feedback_payload: graded.data,
        criteria_evaluated: criteria.map((c) => c.criterion_code),
        criteria_omitted: [],
        overall_band_estimate: graded.data.overall_score,
        grading_mode: 'ai_rubric',
        provider_name: graded.provider,
        model_name: graded.model,
        completed_at: now,
        lease_token: leaseToken,
      });
      if (!updated) return;

      await this.repo.upsertAttemptErrorReviewCards(tx, {
        enrollment_id: session.enrollment_id,
        student_id: session.student_id,
        skill: 'writing',
        attempt_id: attemptId,
        learning_plan_item_id: session.focus_goal_id,
        errors: graded.data.errors,
        now,
      });

      if (claimed.attempt_number >= 3) {
        await this.repo.updateSessionStatus(
          tx,
          session.id,
          ['ready', 'in_progress', 'expired'],
          'completed',
        );
      } else if (lockedSession.status === 'ready') {
        await this.repo.updateSessionStatus(tx, session.id, ['ready'], 'in_progress');
      }
    });
  }
}
