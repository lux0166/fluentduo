import { Module } from '@nestjs/common';
import { AiCoachService } from './application/ai-coach.service';
import { AiConversationService } from './application/ai-conversation.service';
import { AiLearningStudioService } from './application/ai-learning-studio.service';
import { AiPracticeService } from './application/ai-practice.service';
import { AiPracticeWorkerService } from './application/ai-practice-worker.service';
import { AiSettingsService } from './application/ai-settings.service';
import { AiService } from './application/ai.service';
import { AiWorkerService } from './application/ai-worker.service';
import { KnowledgeGraphService } from './application/knowledge-graph.service';
import { AiCoachRepository } from './infrastructure/ai-coach.repository';
import { AiConversationRepository } from './infrastructure/ai-conversation.repository';
import { AiLearningStudioRepository } from './infrastructure/ai-learning-studio.repository';
import { AiPracticeRepository } from './infrastructure/ai-practice.repository';
import { AiProviderRegistry } from './infrastructure/ai-provider';
import { AiSettingsRepository } from './infrastructure/ai-settings.repository';
import { AiRepository } from './infrastructure/ai.repository';
import { KnowledgeGraphRepository } from './infrastructure/knowledge-graph.repository';
import { AiConsentController } from './presentation/ai-consent.controller';
import { AiConversationController } from './presentation/ai-conversation.controller';
import { AiLearningStudioController } from './presentation/ai-learning-studio.controller';
import { AiPracticeController } from './presentation/ai-practice.controller';
import { AiSettingsController } from './presentation/ai-settings.controller';
import { AiController } from './presentation/ai.controller';
import { KnowledgeGraphController } from './presentation/knowledge-graph.controller';
import { LessonVocabController } from './presentation/lesson-vocab.controller';

export const AI_CONTROLLERS = [
  AiController,
  AiConsentController,
  AiPracticeController,
  AiLearningStudioController,
  AiSettingsController,
  AiConversationController,
  KnowledgeGraphController,
  LessonVocabController,
];
export const AI_PROVIDERS = [
  AiRepository,
  AiPracticeRepository,
  AiLearningStudioRepository,
  AiSettingsRepository,
  AiSettingsService,
  AiCoachRepository,
  AiConversationRepository,
  KnowledgeGraphRepository,
  AiProviderRegistry,
  AiWorkerService,
  AiPracticeWorkerService,
  KnowledgeGraphService,
  AiConversationService,
  AiLearningStudioService,
  AiService,
  AiPracticeService,
  AiCoachService,
];

@Module({
  controllers: AI_CONTROLLERS,
  providers: AI_PROVIDERS,
  exports: [
    AiSettingsService,
    AiService,
    AiWorkerService,
    AiPracticeService,
    AiLearningStudioService,
    AiCoachService,
    AiPracticeWorkerService,
    AiConversationService,
    KnowledgeGraphService,
    AiProviderRegistry,
  ],
})
export class AiModule {}
