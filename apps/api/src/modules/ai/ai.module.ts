import { Module } from '@nestjs/common';
import { AiPracticeService } from './application/ai-practice.service';
import { AiPracticeWorkerService } from './application/ai-practice-worker.service';
import { AiSettingsService } from './application/ai-settings.service';
import { AiService } from './application/ai.service';
import { AiWorkerService } from './application/ai-worker.service';
import { AiPracticeRepository } from './infrastructure/ai-practice.repository';
import { AiProviderRegistry } from './infrastructure/ai-provider';
import { AiSettingsRepository } from './infrastructure/ai-settings.repository';
import { AiRepository } from './infrastructure/ai.repository';
import { AiConsentController } from './presentation/ai-consent.controller';
import { AiPracticeController } from './presentation/ai-practice.controller';
import { AiSettingsController } from './presentation/ai-settings.controller';
import { AiController } from './presentation/ai.controller';
import { LessonVocabController } from './presentation/lesson-vocab.controller';

export const AI_CONTROLLERS = [
  AiController,
  AiConsentController,
  AiPracticeController,
  AiSettingsController,
  LessonVocabController,
];
export const AI_PROVIDERS = [
  AiRepository,
  AiPracticeRepository,
  AiSettingsRepository,
  AiSettingsService,
  AiProviderRegistry,
  AiWorkerService,
  AiPracticeWorkerService,
  AiService,
  AiPracticeService,
];

@Module({
  controllers: AI_CONTROLLERS,
  providers: AI_PROVIDERS,
  exports: [
    AiSettingsService,
    AiService,
    AiWorkerService,
    AiPracticeService,
    AiPracticeWorkerService,
    AiProviderRegistry,
  ],
})
export class AiModule {}
