import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import { PaymentOrdersRepository } from './payment-orders.repository';
import { WebhookReconciliationRepository } from './webhook-reconciliation.repository';
import { WebhookReconciliationService } from './webhook-reconciliation.service';

@Injectable()
export class BillingWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BillingWorkerService.name);
  private destroyed = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private tickInFlight: Promise<{ expiredOrders: number; recoveredEvents: number }> | undefined;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(WebhookReconciliationRepository)
    private readonly repo: WebhookReconciliationRepository,
    @Inject(WebhookReconciliationService)
    private readonly reconciliation: WebhookReconciliationService,
    @Optional()
    @Inject(PaymentOrdersRepository)
    private readonly orders: PaymentOrdersRepository = new PaymentOrdersRepository(),
    @Optional()
    @Inject(Clock)
    private readonly clock: Clock = new Clock(),
    @Optional()
    @Inject(AppConfig)
    private readonly config?: AppConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.runTickSafely();
    const intervalMs = this.config?.env.BILLING_WORKER_INTERVAL_MS ?? 60_000;
    if (!this.destroyed && this.config?.env.NODE_ENV !== 'test' && intervalMs > 0) {
      this.timer = setInterval(() => {
        void this.runTickSafely();
      }, intervalMs);
      this.timer.unref();
    }
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private async runTickSafely(): Promise<void> {
    try {
      await this.runTick();
    } catch {
      this.logger.warn('Billing worker tick skipped or deferred');
    }
  }

  runTick(): Promise<{ expiredOrders: number; recoveredEvents: number }> {
    if (this.tickInFlight) return this.tickInFlight;
    const run = (async () => {
      if (this.destroyed) return { expiredOrders: 0, recoveredEvents: 0 };
      const expiredOrders = await this.orders.expireStaleOrders(this.db, this.clock.now());
      const recoveredEvents = await this.recoverPendingEvents();
      return { expiredOrders, recoveredEvents };
    })().finally(() => {
      if (this.tickInFlight === run) {
        this.tickInFlight = undefined;
      }
    });
    this.tickInFlight = run;
    return run;
  }

  async recoverPendingEvents(): Promise<number> {
    if (this.destroyed) return 0;
    let recovered = 0;
    for (;;) {
      if (this.destroyed) break;
      const pendingIds = await this.repo.findPendingReceivedIds(this.db, 50);
      if (pendingIds.length === 0) break;
      let progressed = false;
      for (const id of pendingIds) {
        if (this.destroyed) break;
        const result = await this.reconciliation.reconcileEvent(id);
        if (result.status !== 'received') {
          recovered += 1;
          progressed = true;
        }
      }
      if (!progressed || pendingIds.length < 50) break;
    }
    return recovered;
  }
}
