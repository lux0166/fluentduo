import { Module } from '@nestjs/common';
import { AiService } from './application/ai.service';
import { AiWorkerService } from './application/ai-worker.service';
import { AiProviderRegistry } from './infrastructure/ai-provider';
import { AiRepository } from './infrastructure/ai.repository';
import { AiController } from './presentation/ai.controller';

export const AI_CONTROLLERS = [AiController];
export const AI_PROVIDERS = [AiRepository, AiProviderRegistry, AiWorkerService, AiService];

@Module({
  controllers: AI_CONTROLLERS,
  providers: AI_PROVIDERS,
  exports: [AiService, AiWorkerService, AiProviderRegistry],
})
export class AiModule {}
