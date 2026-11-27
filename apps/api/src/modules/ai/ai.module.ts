import { Module } from '@nestjs/common';
import { AiConversationService } from './application/ai-conversation.service';
import { AiPracticeService } from './application/ai-practice.service';
import { AiPracticeWorkerService } from './application/ai-practice-worker.service';
import { AiSettingsService } from './application/ai-settings.service';
import { AiService } from './application/ai.service';
import { AiWorkerService } from './application/ai-worker.service';
import { KnowledgeGraphService } from './application/knowledge-graph.service';
import { AiConversationRepository } from './infrastructure/ai-conversation.repository';
import { AiPracticeRepository } from './infrastructure/ai-practice.repository';
import { AiProviderRegistry } from './infrastructure/ai-provider';
import { AiSettingsRepository } from './infrastructure/ai-settings.repository';
import { AiRepository } from './infrastructure/ai.repository';
import { KnowledgeGraphRepository } from './infrastructure/knowledge-graph.repository';
import { AiConsentController } from './presentation/ai-consent.controller';
import { AiConversationController } from './presentation/ai-conversation.controller';
import { AiPracticeController } from './presentation/ai-practice.controller';
import { AiSettingsController } from './presentation/ai-settings.controller';
import { AiController } from './presentation/ai.controller';
import { KnowledgeGraphController } from './presentation/knowledge-graph.controller';
import { LessonVocabController } from './presentation/lesson-vocab.controller';

export const AI_CONTROLLERS = [
  AiController,
  AiConsentController,
  AiPracticeController,
  AiSettingsController,
  AiConversationController,
  KnowledgeGraphController,
  LessonVocabController,
];
export const AI_PROVIDERS = [
  AiRepository,
  AiPracticeRepository,
  AiSettingsRepository,
  AiSettingsService,
  AiConversationRepository,
  KnowledgeGraphRepository,
  AiProviderRegistry,
  AiWorkerService,
  AiPracticeWorkerService,
  KnowledgeGraphService,
  AiConversationService,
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
    AiConversationService,
    KnowledgeGraphService,
    AiProviderRegistry,
  ],
})
export class AiModule {}
