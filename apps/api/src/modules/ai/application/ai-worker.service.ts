import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Database } from '../../../shared/database/database';
import { sanitizedAiContextSchema } from '../ai.dto';
import { hasMissingTaskContext } from '../domain/context-sanitizer';
import { validateAiStructuredOutput } from '../domain/output-validator';
import { AiProviderException, AiProviderRegistry } from '../infrastructure/ai-provider';
import { AiRepository } from '../infrastructure/ai.repository';
import { verifySourceFreshness } from './source-freshness';

function safeProviderErrorMessage(code: string): string {
  switch (code) {
    case 'AI_DISABLED':
      return 'Trợ lý AI hiện đang tạm tắt.';
    case 'AI_PROVIDER_TIMEOUT':
      return 'Nhà cung cấp AI phản hồi quá thời gian cho phép.';
    case 'INSUFFICIENT_TASK_CONTEXT':
      return 'Thiếu ngữ cảnh biểu đồ hoặc bảng số liệu (chart_context) để đánh giá Task 1.';
    case 'AI_INVALID_OUTPUT':
      return 'Phản hồi từ AI không đạt kiểm tra cấu trúc hoặc trích dẫn nguyên văn.';
    default:
      return 'Không thể hoàn tất yêu cầu từ nhà cung cấp AI.';
  }
}

const MAX_CONCURRENT_JOBS = 4;
const LEASE_REAP_INTERVAL_MS = 30_000;

@Injectable()
export class AiWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiWorkerService.name);
  private readonly inFlight = new Set<Promise<void>>();
  private readonly activeJobIds = new Set<string>();
  private readonly pendingQueue: string[] = [];
  private readonly retryTimers = new Set<ReturnType<typeof setTimeout>>();
  private recoveryTimer: ReturnType<typeof setTimeout> | undefined;
  private reaperInterval: ReturnType<typeof setInterval> | undefined;
  private recovering = false;
  private shuttingDown = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AiRepository) private readonly repo: AiRepository,
    @Inject(AiProviderRegistry) private readonly providers: AiProviderRegistry,
  ) {}

  onModuleInit(): void {
    this.recoveryTimer = setTimeout(() => {
      this.recoveryTimer = undefined;
      if (!this.shuttingDown) {
        void this.recoverPendingJobs().catch(() => {
          if (!this.shuttingDown) {
            this.logger.warn('AI job recovery skipped or failed during startup');
          }
        });
      }
    }, 50);
    this.recoveryTimer.unref();

    this.reaperInterval = setInterval(() => {
      if (!this.shuttingDown) {
        void this.recoverPendingJobs().catch(() => {
          if (!this.shuttingDown) {
            this.logger.warn('Periodic AI job lease recovery failed');
          }
        });
      }
    }, LEASE_REAP_INTERVAL_MS);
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

  enqueue(jobId: string): void {
    if (this.shuttingDown || this.activeJobIds.has(jobId)) return;
    this.activeJobIds.add(jobId);
    this.pendingQueue.push(jobId);
    this.drainQueue();
  }

  private drainQueue(): void {
    while (!this.shuttingDown && this.inFlight.size < MAX_CONCURRENT_JOBS) {
      const nextJobId = this.pendingQueue.shift();
      if (!nextJobId) break;
      const task = this.processJob(nextJobId)
        .catch((error) => {
          if (!this.shuttingDown) {
            this.logger.error(
              `AI worker execution error: ${error instanceof Error ? error.message : 'unknown'}`,
            );
          }
        })
        .finally(() => {
          this.activeJobIds.delete(nextJobId);
          this.inFlight.delete(task);
          this.drainQueue();
        });
      this.inFlight.add(task);
    }
  }

  async recoverPendingJobs(): Promise<number> {
    if (this.shuttingDown || this.recovering) return 0;
    this.recovering = true;
    try {
      const ids = await this.repo.recoverInterruptedJobs(this.db);
      for (const id of ids) {
        if (this.shuttingDown) break;
        this.enqueue(id);
      }
      return ids.length;
    } finally {
      this.recovering = false;
    }
  }

  private scheduleRetry(jobId: string): void {
    if (this.shuttingDown) return;
    const timer = setTimeout(() => {
      this.retryTimers.delete(timer);
      if (!this.shuttingDown) {
        this.enqueue(jobId);
      }
    }, 25);
    timer.unref();
    this.retryTimers.add(timer);
  }

  async processJob(jobId: string): Promise<void> {
    if (this.shuttingDown) return;
    await this.providers.refreshConfig?.();
    const claimed = await this.repo.claimQueuedJob(
      this.db,
      jobId,
      this.providers.workerLeaseSeconds(),
    );
    if (!claimed || this.shuttingDown) return;
    const { job, leaseToken } = claimed;

    const adapter = this.providers.resolveAdapter();
    if (!adapter) {
      await this.repo.markFailed(
        this.db,
        jobId,
        'AI_DISABLED',
        safeProviderErrorMessage('AI_DISABLED'),
        ['running'],
        leaseToken,
      );
      return;
    }

    const parsedContext = sanitizedAiContextSchema.safeParse(job.input_payload);
    if (!parsedContext.success) {
      await this.repo.markFailed(
        this.db,
        jobId,
        'AI_INVALID_OUTPUT',
        safeProviderErrorMessage('AI_INVALID_OUTPUT'),
        ['running'],
        leaseToken,
      );
      return;
    }
    const context = parsedContext.data;

    if (hasMissingTaskContext(context)) {
      await this.repo.markFailed(
        this.db,
        jobId,
        'INSUFFICIENT_TASK_CONTEXT',
        safeProviderErrorMessage('INSUFFICIENT_TASK_CONTEXT'),
        ['running'],
        leaseToken,
      );
      return;
    }

    const preFreshness = await this.db.transaction((tx) =>
      verifySourceFreshness(tx, this.repo, context, 'share', this.providers.consentDefault()),
    );
    if (!preFreshness.fresh) {
      await this.repo.markStale(
        this.db,
        jobId,
        ['running'],
        preFreshness.reason,
        leaseToken,
        preFreshness.code ?? 'STALE_AI_SOURCE',
      );
      return;
    }

    let generated: unknown;
    try {
      generated = await adapter.generate(context);
    } catch (error) {
      if (this.shuttingDown) return;
      const code = error instanceof AiProviderException ? error.code : 'AI_PROVIDER_ERROR';
      const isTransient = error instanceof AiProviderException && error.retryable;
      if (isTransient && job.attempt_count < 2) {
        const requeued = await this.repo.requeueJobForRetry(
          this.db,
          jobId,
          leaseToken,
          code,
          safeProviderErrorMessage(code),
        );
        if (requeued) {
          this.scheduleRetry(jobId);
          return;
        }
      }
      await this.repo.markFailed(
        this.db,
        jobId,
        code,
        safeProviderErrorMessage(code),
        ['running'],
        leaseToken,
      );
      return;
    }

    if (this.shuttingDown) return;
    const validated = validateAiStructuredOutput(job.task_kind, context, generated);
    if (!validated.ok) {
      await this.repo.markFailed(
        this.db,
        jobId,
        validated.errorCode,
        safeProviderErrorMessage(validated.errorCode),
        ['running'],
        leaseToken,
      );
      return;
    }

    await this.db.transaction(async (tx) => {
      if (this.shuttingDown) return;
      // Lock enrollments -> ai_consents -> ai_jobs in canonical parent-to-child order
      // so concurrent consent revocation cannot AB-BA deadlock with worker completion.
      const freshness = await verifySourceFreshness(
        tx,
        this.repo,
        context,
        'share',
        this.providers.consentDefault(),
      );
      const locked = await this.repo.findJob(tx, jobId, true);
      if (!locked || locked.status !== 'running') return;

      if (!freshness.fresh) {
        await this.repo.markStale(
          tx,
          jobId,
          ['running'],
          freshness.reason,
          leaseToken,
          freshness.code ?? 'STALE_AI_SOURCE',
        );
        return;
      }

      await this.repo.markSucceeded(
        tx,
        jobId,
        adapter.provider,
        adapter.model,
        validated.data,
        leaseToken,
      );
    });
  }
}
