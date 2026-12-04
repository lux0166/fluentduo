import { AdminPracticeBankController } from './admin-practice-bank.controller';
import { AdminPracticeBankService } from './admin-practice-bank.service';
import { ExamContentStore } from './exam-content.store';
import { ExamsController } from './exams.controller';
import { ExamsRepository } from './exams.repository';
import { ExamsService } from './exams.service';
import { PlacementTestController } from './placement-test.controller';
import { PlacementTestService } from './placement-test.service';

export const EXAMS_CONTROLLERS = [
  ExamsController,
  AdminPracticeBankController,
  PlacementTestController,
];
export const EXAMS_PROVIDERS = [
  ExamsRepository,
  ExamContentStore,
  ExamsService,
  AdminPracticeBankService,
  PlacementTestService,
];
