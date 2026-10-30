import { ContentController } from './content.controller';
import { ContentService } from './content.service';
import { ContentRepository } from './content.repository';
import { PracticeController } from './practice.controller';
import { PracticeService } from './practice.service';
import { PracticeRepository } from './practice.repository';
export const PRACTICE_CONTROLLERS = [ContentController, PracticeController];
export const PRACTICE_PROVIDERS = [
  ContentService,
  ContentRepository,
  PracticeService,
  PracticeRepository,
];
