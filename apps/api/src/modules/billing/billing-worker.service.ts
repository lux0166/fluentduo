import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Database } from '../../shared/database/database';
import { WebhookReconciliationRepository } from './webhook-reconciliation.repository';
import { WebhookReconciliationService } from './webhook-reconciliation.service';

@Injectable()
export class BillingWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BillingWorkerService.name);
  private destroyed = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(WebhookReconciliationRepository)
    private readonly repo: WebhookReconciliationRepository,
    @Inject(WebhookReconciliationService)
    private readonly reconciliation: WebhookReconciliationService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.recoverSafely();
  }

  onModuleDestroy(): void {
    this.destroyed = true;
  }

  private async recoverSafely(): Promise<void> {
    try {
      await this.recoverPendingEvents();
    } catch {
      this.logger.warn('Startup webhook recovery skipped or deferred');
    }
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
