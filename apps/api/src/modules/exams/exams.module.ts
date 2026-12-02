import { ExamContentStore } from './exam-content.store';
import { ExamsController } from './exams.controller';
import { ExamsRepository } from './exams.repository';
import { ExamsService } from './exams.service';

export const EXAMS_CONTROLLERS = [ExamsController, AdminPracticeBankController];
export const EXAMS_PROVIDERS = [
  ExamsRepository,
  ExamContentStore,
  ExamsService,
  AdminPracticeBankService,
];
import { AdminPracticeBankController } from './admin-practice-bank.controller';
import { AdminPracticeBankService } from './admin-practice-bank.service';
