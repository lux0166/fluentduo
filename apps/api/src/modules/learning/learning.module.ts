import { LearningCyclesController } from './presentation/learning-cycles.controller';
import { SubmissionCyclesService } from './application/submission-cycles.service';
import { SubmissionCyclesRepository } from './infrastructure/submission-cycles.repository';
import { ReassessmentService } from './application/reassessment.service';
import { ReassessmentRepository } from './infrastructure/reassessment.repository';
import { GoalEvidenceController } from './presentation/goal-evidence.controller';
import { GoalEvidenceService } from './application/goal-evidence.service';
import { GoalEvidenceRepository } from './infrastructure/goal-evidence.repository';
import { Module } from '@nestjs/common';
import { LessonNotesService } from './application/lesson-notes.service';
import { LessonAgendaService } from './application/lesson-agenda.service';
import { AssessmentsService } from './application/assessments.service';
import { PlansService } from './application/plans.service';
import { AssignmentsService } from './application/assignments.service';
import { ProgressService } from './application/progress.service';
import { NotesRepository } from './infrastructure/notes.repository';
import { AgendaRepository } from './infrastructure/agenda.repository';
import { AssessmentsRepository } from './infrastructure/assessments.repository';
import { PlansRepository } from './infrastructure/plans.repository';
import { AssignmentsRepository } from './infrastructure/assignments.repository';
import { ProgressRepository } from './infrastructure/progress.repository';
import { NotesController } from './presentation/notes.controller';
import { AgendaController } from './presentation/agenda.controller';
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
import { TeachingContextController } from './presentation/teaching-context.controller';
import { TeachingContextService } from './application/teaching-context.service';
import { TeachingContextRepository } from './infrastructure/teaching-context.repository';
import { AdminRubricsController, RubricsController } from './presentation/rubrics.controller';
import { RubricsService } from './application/rubrics.service';
import { RubricsRepository } from './infrastructure/rubrics.repository';
import { KanbanController } from './presentation/kanban.controller';
import { KanbanService } from './application/kanban.service';
import { KanbanRepository } from './infrastructure/kanban.repository';
import { TeacherDashboardController } from './presentation/teacher-dashboard.controller';
import { TeacherDashboardService } from './application/teacher-dashboard.service';
import { TeacherSnippetsController } from './presentation/teacher-snippets.controller';
import { TeacherSnippetsService } from './application/teacher-snippets.service';
import {
  AdminPayrollController,
  TeacherWorkspaceController,
} from './presentation/teacher-workspace.controller';
import { AssignmentContentStore } from './application/assignment-content.store';
import { AttachmentsService } from './application/attachments.service';
import { AttachmentsRepository } from './infrastructure/attachments.repository';
import { AttachmentsController } from './presentation/attachments.controller';
import { ResourcesService } from './application/resources.service';
import { ResourcesRepository } from './infrastructure/resources.repository';
import { ResourcesController } from './presentation/resources.controller';
import { CertificatesService } from './application/certificates.service';
import { CertificatesController } from './presentation/certificates.controller';
import { PreLessonBriefService } from './application/pre-lesson-brief.service';
import { PreLessonBriefRepository } from './infrastructure/pre-lesson-brief.repository';
import { PreLessonBriefController } from './presentation/pre-lesson-brief.controller';

export const LEARNING_CONTROLLERS = [
  LearningCyclesController,
  GoalEvidenceController,
  AgendaController,
  NotesController,
  AssessmentsController,
  PlansController,
  AssignmentsController,
  AttachmentsController,
  ResourcesController,
  CertificatesController,
  ProgressController,
  StageProgressController,
  QualityController,
  TeachingContextController,
  RubricsController,
  AdminRubricsController,
  KanbanController,
  TeacherDashboardController,
  TeacherSnippetsController,
  TeacherWorkspaceController,
  AdminPayrollController,
  PreLessonBriefController,
];
export const LEARNING_PROVIDERS = [
  SubmissionCyclesService,
  SubmissionCyclesRepository,
  ReassessmentService,
  ReassessmentRepository,
  GoalEvidenceService,
  GoalEvidenceRepository,
  LessonAgendaService,
  AgendaRepository,
  LessonNotesService,
  AssessmentsService,
  PlansService,
  AssignmentsService,
  AssignmentContentStore,
  AttachmentsService,
  AttachmentsRepository,
  ResourcesService,
  ResourcesRepository,
  CertificatesService,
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
  TeachingContextService,
  TeachingContextRepository,
  RubricsService,
  RubricsRepository,
  KanbanService,
  KanbanRepository,
  TeacherDashboardService,
  TeacherSnippetsService,
  PreLessonBriefService,
  PreLessonBriefRepository,
];
@Module({
  controllers: LEARNING_CONTROLLERS,
  providers: LEARNING_PROVIDERS,
  exports: [LessonNotesService, RubricsService, KanbanService],
})
export class LearningModule {}
