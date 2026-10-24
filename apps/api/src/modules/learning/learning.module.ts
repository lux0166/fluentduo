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

export const LEARNING_CONTROLLERS = [
  NotesController,
  AssessmentsController,
  PlansController,
  AssignmentsController,
  ProgressController,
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
];
@Module({
  controllers: LEARNING_CONTROLLERS,
  providers: LEARNING_PROVIDERS,
  exports: [LessonNotesService],
})
export class LearningModule {}
