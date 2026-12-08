import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
} from '../../../shared/authorization/actor';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { AiSettingsService } from '../../ai/application/ai-settings.service';
import { KnowledgeGraphService } from '../../ai/application/knowledge-graph.service';
import { AiProviderRegistry } from '../../ai/infrastructure/ai-provider';
import { lessonFor } from '../../scheduling/scheduling.public';
import {
  buildDeterministicPreLessonBrief,
  buildPreLessonBriefPrompt,
  computePreBriefFingerprint,
  validatePreLessonBriefOutput,
  type PreLessonBriefContent,
} from '../domain/pre-lesson-brief.policy';
import { PreLessonBriefRepository } from '../infrastructure/pre-lesson-brief.repository';
import type {
  GeneratePreLessonBriefInput,
  PreLessonBriefOutput,
} from '../presentation/pre-lesson-brief.contract';

const PRE_BRIEF_LIMIT_PER_HOUR = 20;
const PRE_BRIEF_WINDOW_MS = 60 * 60 * 1000;
const PRE_BRIEF_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function startOfVnDayIso(now: Date): string {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  return new Date(
    Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - VN_OFFSET_MS,
  ).toISOString();
}

function vnDateKey(now: Date): string {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}-${String(vn.getUTCDate()).padStart(2, '0')}`;
}

@Injectable()
export class PreLessonBriefService {
  private readonly generateThrottle: Throttle;
  private readonly throttleStore: ThrottleStore;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PreLessonBriefRepository) private readonly repo: PreLessonBriefRepository,
    @Optional() @Inject(AiProviderRegistry) private readonly ai?: AiProviderRegistry,
    @Optional() @Inject(AiSettingsService) private readonly aiSettings?: AiSettingsService,
    @Optional() @Inject(KnowledgeGraphService) private readonly kg?: KnowledgeGraphService,
    @Optional()
    @Inject(ThrottleStore)
    throttleStore: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.throttleStore = throttleStore;
    this.generateThrottle = new Throttle(
      throttleStore,
      PRE_BRIEF_LIMIT_PER_HOUR,
      PRE_BRIEF_WINDOW_MS,
    );
  }

  private assertCanReadPreBrief(actor: Actor): void {
    const allowed =
      actor.roles.includes('teacher') ||
      isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    if (!allowed) {
      throw new AppError(403, 'FORBIDDEN');
    }
  }

  private assertCanGeneratePreBrief(actor: Actor): void {
    const allowed =
      actor.roles.includes('teacher') || isAdminWithPermission(actor, 'academics.manage');
    if (!allowed) {
      throw new AppError(403, 'FORBIDDEN');
    }
  }

  async getPreLessonBrief(actor: Actor, lessonId: string): Promise<PreLessonBriefOutput> {
    this.assertCanReadPreBrief(actor);
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      if (
        lesson.student_id === actor.id &&
        !isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage')
      ) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const signals = await this.repo.loadLessonSignals(tx, lesson.id, lesson.enrollment_id, now);
      if (this.kg && signals.kgWeakCriteria.length === 0) {
        const snapshot = await this.kg
          .loadAiSnapshot(tx, lesson.enrollment_id, now)
          .catch(() => null);
        if (snapshot) {
          signals.kgWeakCriteria = snapshot.weak_criteria
            .slice(0, 4)
            .map((c) => `${c.title} (${c.skill})`);
        }
      }
      const fingerprint = computePreBriefFingerprint(signals.metrics);
      const cached = await this.repo.findByLessonId(tx, lesson.id);
      const isStale = !cached || cached.source_fingerprint !== fingerprint;

      return {
        lesson_id: lesson.id,
        enrollment_id: lesson.enrollment_id,
        source_fingerprint: fingerprint,
        is_stale: isStale,
        metrics: signals.metrics,
        brief: cached ? cached.brief_json : null,
        provider_name: cached ? cached.provider_name : null,
        model_name: cached ? cached.model_name : null,
        generated_at: cached ? cached.generated_at.toISOString() : null,
      };
    });
  }

  async generatePreLessonBrief(
    actor: Actor,
    lessonId: string,
    input: GeneratePreLessonBriefInput,
  ): Promise<PreLessonBriefOutput> {
    this.assertCanGeneratePreBrief(actor);
    const now = this.clock.now();
    const dayStart = startOfVnDayIso(now);

    const loaded = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const isAdminManager = isAdminWithPermission(actor, 'academics.manage');
      if (!isAdminManager && (lesson.student_id === actor.id || lesson.teacher_id !== actor.id)) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const signals = await this.repo.loadLessonSignals(tx, lesson.id, lesson.enrollment_id, now);
      if (this.kg && signals.kgWeakCriteria.length === 0) {
        const snapshot = await this.kg
          .loadAiSnapshot(tx, lesson.enrollment_id, now)
          .catch(() => null);
        if (snapshot) {
          signals.kgWeakCriteria = snapshot.weak_criteria
            .slice(0, 4)
            .map((c) => `${c.title} (${c.skill})`);
        }
      }
      const fingerprint = computePreBriefFingerprint(signals.metrics);
      const cached = await this.repo.findByLessonId(tx, lesson.id);
      const consentRow = (
        await tx.query<{ allowed: boolean }>(
          'SELECT allowed FROM ai_consents WHERE enrollment_id = $1 LIMIT 1',
          [lesson.enrollment_id],
        )
      ).rows[0];
      const consentDefault = this.aiSettings
        ? await this.aiSettings.resolveConsentDefault(tx).catch(() => null)
        : null;
      const usageRow = (
        await tx.query<{ count: number }>(
          `SELECT COUNT(*)::int AS count
           FROM lesson_pre_briefs
           WHERE generated_by = $1
             AND generated_at >= $2::timestamptz
             AND provider_name <> 'deterministic_fallback'`,
          [actor.id, dayStart],
        )
      ).rows[0];
      return {
        lesson,
        signals,
        fingerprint,
        cached,
        consentAllowed: consentRow ? Boolean(consentRow.allowed) : null,
        consentDefault,
        usedToday: Number(usageRow?.count ?? 0),
      };
    });

    if (!input.force && loaded.cached && loaded.cached.source_fingerprint === loaded.fingerprint) {
      return {
        lesson_id: loaded.lesson.id,
        enrollment_id: loaded.lesson.enrollment_id,
        source_fingerprint: loaded.fingerprint,
        is_stale: false,
        metrics: loaded.signals.metrics,
        brief: loaded.cached.brief_json,
        provider_name: loaded.cached.provider_name,
        model_name: loaded.cached.model_name,
        generated_at: loaded.cached.generated_at.toISOString(),
      };
    }

    await this.generateThrottle.hit(`pre-lesson-brief:user:${actor.id}`, now.getTime());

    const fallbackBrief = buildDeterministicPreLessonBrief(loaded.signals);
    let finalBrief: PreLessonBriefContent = fallbackBrief;
    let providerName = 'deterministic_fallback';
    let modelName = 'fluentduo-rules-v1';

    if (this.ai) {
      const cfg = this.aiSettings
        ? await this.aiSettings.refreshConfig().catch(() => null)
        : await this.ai.refreshConfig().catch(() => null);
      if (cfg && cfg.ai_enabled && cfg.execution_mode !== 'disabled') {
        const effectiveConsentDefault = loaded.consentDefault ?? cfg.consent_default;
        const consentAllowed =
          loaded.consentAllowed !== null
            ? loaded.consentAllowed
            : effectiveConsentDefault === 'allowed';
        if (consentAllowed) {
          const dailyLimit = Math.max(1, Number(cfg.daily_user_limit ?? 50));
          if (loaded.usedToday >= dailyLimit) {
            throw new AppError(429, 'AI_DAILY_LIMIT');
          }
          const dailyThrottle = new Throttle(
            this.throttleStore,
            dailyLimit,
            PRE_BRIEF_DAILY_WINDOW_MS,
          );
          try {
            await dailyThrottle.hit(
              `pre-lesson-brief-daily:${actor.id}:${vnDateKey(now)}`,
              now.getTime(),
            );
          } catch (err) {
            if (err instanceof AppError && err.code === 'RATE_LIMITED') {
              throw new AppError(429, 'AI_DAILY_LIMIT');
            }
            throw err;
          }
          const prompt = buildPreLessonBriefPrompt(loaded.signals);
          try {
            const result = await this.ai.generateStructuredJson({
              modelTier: 'deep',
              routingHint: 'pre_lesson_brief',
              system: prompt.system,
              user: prompt.user,
              schemaName: 'fluentduo_pre_lesson_brief',
              jsonSchema: prompt.jsonSchema,
              temperature: 0.25,
              fixtureOutput: () => fallbackBrief,
              validate: (raw) => {
                const checked = validatePreLessonBriefOutput(raw);
                if (!checked.ok) {
                  return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: checked.reason };
                }
                return { ok: true, data: checked.data };
              },
            });
            finalBrief = result.data;
            providerName = result.provider;
            modelName = result.model;
          } catch {
            // Graceful deterministic fallback when AI provider errors or times out.
            finalBrief = fallbackBrief;
            providerName = 'deterministic_fallback';
            modelName = 'fluentduo-rules-v1';
          }
        }
      }
    }

    const saved = await this.db.transaction(async (tx) => {
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const isAdminManager = isAdminWithPermission(actor, 'academics.manage');
      if (!isAdminManager && (lesson.student_id === actor.id || lesson.teacher_id !== actor.id)) {
        throw new AppError(403, 'FORBIDDEN');
      }
      return this.repo.upsertBrief(tx, {
        lesson_id: loaded.lesson.id,
        enrollment_id: loaded.lesson.enrollment_id,
        source_fingerprint: loaded.fingerprint,
        metrics_json: loaded.signals.metrics,
        brief_json: finalBrief,
        provider_name: providerName,
        model_name: modelName,
        generated_by: actor.id,
        now,
      });
    });

    return {
      lesson_id: saved.lesson_id,
      enrollment_id: saved.enrollment_id,
      source_fingerprint: saved.source_fingerprint,
      is_stale: false,
      metrics: loaded.signals.metrics,
      brief: saved.brief_json,
      provider_name: saved.provider_name,
      model_name: saved.model_name,
      generated_at: saved.generated_at.toISOString(),
    };
  }
}
