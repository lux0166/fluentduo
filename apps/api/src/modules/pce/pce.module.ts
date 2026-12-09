import { Module, type Provider } from '@nestjs/common';
import { PCE_STAGE2_TRIGGER } from '../academics/enrollment-requests.service';
import { PCE_PAYMENT_SETTLED_TRIGGER } from '../billing/billing.public';
import { PCE_STAGE1_TRIGGER } from '../first-conversation/first-conversation.schemas';
import { PCE_STAGE4_TRIGGER } from '../learning/application/lesson-notes.service';
import { PCE_STAGE3_TRIGGER } from '../scheduling/booking.service';
import { CurriculumPlannerService } from './application/curriculum-planner.service';
import { LearningMaterialRetrieverService } from './application/learning-material-retriever.service';
import { PceApprovalService } from './application/pce-approval.service';
import { PceAsyncTriggerService } from './application/pce-async-trigger.service';
import { PceContentGeneratorService } from './application/pce-content-generator.service';
import { PceRepository } from './infrastructure/pce.repository';
import { PceController } from './presentation/pce.controller';

export const PCE_CONTROLLERS = [PceController];

export const PCE_PROVIDERS: Provider[] = [
  PceRepository,
  LearningMaterialRetrieverService,
  PceContentGeneratorService,
  CurriculumPlannerService,
  PceAsyncTriggerService,
  PceApprovalService,
  { provide: PCE_STAGE1_TRIGGER, useExisting: CurriculumPlannerService },
  { provide: PCE_STAGE2_TRIGGER, useExisting: PceAsyncTriggerService },
  { provide: PCE_PAYMENT_SETTLED_TRIGGER, useExisting: PceAsyncTriggerService },
  { provide: PCE_STAGE3_TRIGGER, useExisting: PceAsyncTriggerService },
  { provide: PCE_STAGE4_TRIGGER, useExisting: PceAsyncTriggerService },
];

@Module({
  controllers: PCE_CONTROLLERS,
  providers: PCE_PROVIDERS,
  exports: PCE_PROVIDERS,
})
export class PceModule {}
