import { Module } from '@nestjs/common';
import { LessonNotesService } from './application/lesson-notes.service';
import { AssessmentsService } from './application/assessments.service';
import { PlansService } from './application/plans.service';
import { AssignmentsService } from './application/assignments.service';
import { ProgressService } from './application/progress.service';
import { NotesRepository } from './infrastructure/notes.repository';
import { AssessmentsRepository } from './infrastructure/assessments.repository';
import { PlansRepository } from './infrastructure/plans.repository';
import { AssignmentsRepository } from './infrastructure/assignments.repository';
import { ProgressRepository } from './infrastructure/progress.repository';
import { NotesController } from './presentation/notes.controller';
import { AssessmentsController } from './presentation/assessments.controller';
import { PlansController } from './presentation/plans.controller';
import { AssignmentsController } from './presentation/assignments.controller';
import { ProgressController } from './presentation/progress.controller';
import { StageProgressController } from './presentation/stage-progress.controller';
import { StageProgressService } from './application/stage-progress.service';
import { StageProgressRepository } from './infrastructure/stage-progress.repository';
import { QualityController } from './presentation/quality.controller';
import { QualityService } from './application/quality.service';
import { QualityRepository } from './infrastructure/quality.repository';
import { LearningPathController } from './path/path.controller';
import { LearningPathService } from './path/path.service';
import { PathRecommendationsService } from './path/path-recommendations.service';
import { PathRepository } from './path/path.repository';
import { PRACTICE_CONTROLLERS, PRACTICE_PROVIDERS } from './path/practice.module';
import { LearningReviewController } from './presentation/learning-review.controller';
import { LearningReviewService } from './application/learning-review.service';
import { LearningReviewRepository } from './infrastructure/learning-review.repository';
import { ImprovementController } from './improvement/improvement.controller';
import { ImprovementService } from './improvement/improvement.service';
import { ImprovementRepository } from './improvement/improvement.repository';
import { JournalController } from './journal/journal.controller';
import { JournalService } from './journal/journal.service';
import { JournalRepository } from './journal/journal.repository';
import { JournalSourcesRepository } from './journal/journal-sources.repository';

export const LEARNING_CONTROLLERS = [
  NotesController,
  AssessmentsController,
  PlansController,
  AssignmentsController,
  ProgressController,
  StageProgressController,
  QualityController,
  LearningPathController,
  LearningReviewController,
  ImprovementController,
  JournalController,
  ...PRACTICE_CONTROLLERS,
];
export const LEARNING_PROVIDERS = [
  LessonNotesService,
  AssessmentsService,
  PlansService,
  AssignmentsService,
  ProgressService,
  NotesRepository,
  AssessmentsRepository,
  PlansRepository,
  AssignmentsRepository,
  ProgressRepository,
  StageProgressService,
  StageProgressRepository,
  QualityService,
  QualityRepository,
  LearningPathService,
  PathRecommendationsService,
  PathRepository,
  LearningReviewService,
  LearningReviewRepository,
  ImprovementService,
  ImprovementRepository,
  JournalService,
  JournalRepository,
  JournalSourcesRepository,
  ...PRACTICE_PROVIDERS,
];
@Module({
  controllers: LEARNING_CONTROLLERS,
  providers: LEARNING_PROVIDERS,
  exports: [LessonNotesService],
})
export class LearningModule {}
