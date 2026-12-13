import type { SqlClient } from '../../shared/database/database';
import type { CefrLevel } from '../learning/learning.public';
import type { ConversationAnswers } from './first-conversation.schemas';

export type StudentPreferredSkill = 'speaking' | 'listening' | 'reading' | 'writing' | 'vocabulary';

const ALLOWED_CEFR = new Set<string>(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
const ALLOWED_SKILLS = new Set<string>([
  'speaking',
  'listening',
  'reading',
  'writing',
  'vocabulary',
]);

const GOAL_LABEL_VI: Readonly<Record<string, string>> = {
  work: 'Tiếng Anh công việc',
  communication: 'Giao tiếp tiếng Anh',
  study: 'Tiếng Anh học thuật',
  ielts: 'Luyện thi IELTS',
  travel: 'Tiếng Anh du lịch',
  explore: 'Cải thiện tiếng Anh 1-1',
};

const SCENARIO_LABEL_VI: Readonly<Record<string, string>> = {
  work_interview: 'Phỏng vấn công việc',
  work_meeting: 'Họp nhóm công việc',
  work_presentation: 'Thuyết trình dự án',
  work_email: 'Viết email công việc',
  work_customer: 'Trao đổi với khách hàng',
  communication_introduction: 'Giới thiệu bản thân và trò chuyện',
  communication_small_talk: 'Giao tiếp xã giao hằng ngày',
  study_classroom: 'Nghe giảng và phát biểu trên lớp',
  study_materials: 'Đọc hiểu tài liệu học thuật',
  ielts_speaking: 'Trọng tâm IELTS Speaking',
  ielts_listening: 'Trọng tâm IELTS Listening',
  ielts_reading: 'Trọng tâm IELTS Reading',
  ielts_writing: 'Trọng tâm IELTS Writing',
  travel_directions: 'Hỏi đường và di chuyển khi du lịch',
  travel_check_in: 'Thủ tục sân bay và khách sạn',
};

export interface DeriveProfileSyncInput {
  answers?: ConversationAnswers | null | undefined;
  targetCefr?: CefrLevel | string | null | undefined;
  focusSkills?: ReadonlyArray<string> | null | undefined;
  sessionsPerWeek?: number | null | undefined;
}

export interface StudentProfileOnboardingSync {
  targetDescription: string | null;
  cefrTarget: CefrLevel | null;
  weeklyStudyGoalDays: number | null;
  preferredSkills: StudentPreferredSkill[];
}

function ieltsBandToCefr(band: number): CefrLevel {
  if (band >= 8.0) return 'C2';
  if (band >= 7.0) return 'C1';
  if (band >= 5.5) return 'B2';
  if (band >= 4.0) return 'B1';
  return 'A2';
}

function inferPreferredSkills(
  answers: ConversationAnswers | null | undefined,
): StudentPreferredSkill[] {
  const scenario = answers?.scenario_choice ?? null;
  switch (scenario) {
    case 'work_email':
    case 'ielts_writing':
      return ['writing'];
    case 'ielts_speaking':
      return ['speaking'];
    case 'ielts_listening':
      return ['listening'];
    case 'ielts_reading':
    case 'study_materials':
      return ['reading'];
    case 'work_interview':
    case 'work_meeting':
    case 'work_presentation':
    case 'work_customer':
    case 'communication_introduction':
    case 'communication_small_talk':
    case 'travel_directions':
    case 'travel_check_in':
    case 'study_classroom':
      return ['speaking', 'listening'];
    default:
      break;
  }
  switch (answers?.goal) {
    case 'work':
    case 'communication':
    case 'travel':
      return ['speaking', 'listening'];
    case 'study':
    case 'ielts':
      return ['speaking', 'listening', 'reading', 'writing'];
    default:
      return [];
  }
}

export function deriveStudentProfileSyncFromOnboarding(
  input: DeriveProfileSyncInput,
): StudentProfileOnboardingSync {
  const answers = input.answers ?? null;

  // 1. Target description
  let goalLabel = answers?.goal ? (GOAL_LABEL_VI[answers.goal] ?? null) : null;
  if (answers?.goal === 'ielts' && typeof answers.target_band === 'number') {
    goalLabel = `Luyện thi IELTS ${answers.target_band.toFixed(1)}`;
  }
  const customScenario = answers?.scenario?.trim() ?? '';
  const choiceScenario = answers?.scenario_choice
    ? (SCENARIO_LABEL_VI[answers.scenario_choice] ?? '')
    : '';
  const scenarioText = customScenario || choiceScenario;

  let targetDescription: string | null = null;
  if (goalLabel && scenarioText) {
    targetDescription = `${goalLabel}: ${scenarioText}`.slice(0, 2000);
  } else if (scenarioText) {
    targetDescription = scenarioText.slice(0, 2000);
  } else if (goalLabel) {
    targetDescription = goalLabel.slice(0, 2000);
  }

  // 2. CEFR target
  let cefrTarget: CefrLevel | null = null;
  if (typeof input.targetCefr === 'string' && ALLOWED_CEFR.has(input.targetCefr)) {
    cefrTarget = input.targetCefr as CefrLevel;
  } else if (answers?.goal === 'ielts' && typeof answers.target_band === 'number') {
    cefrTarget = ieltsBandToCefr(answers.target_band);
  }

  // 3. Weekly study goal days (1..7)
  let weeklyStudyGoalDays: number | null = null;
  if (
    answers?.capacity?.mode === 'known' &&
    typeof answers.capacity.days === 'number' &&
    Number.isInteger(answers.capacity.days) &&
    answers.capacity.days >= 1 &&
    answers.capacity.days <= 7
  ) {
    weeklyStudyGoalDays = answers.capacity.days;
  } else if (
    typeof input.sessionsPerWeek === 'number' &&
    Number.isInteger(input.sessionsPerWeek) &&
    input.sessionsPerWeek >= 1 &&
    input.sessionsPerWeek <= 7
  ) {
    weeklyStudyGoalDays = input.sessionsPerWeek;
  }

  // 4. Preferred skills
  const explicitSkills: StudentPreferredSkill[] = [];
  if (Array.isArray(input.focusSkills)) {
    for (const raw of input.focusSkills) {
      if (ALLOWED_SKILLS.has(raw) && !explicitSkills.includes(raw as StudentPreferredSkill)) {
        explicitSkills.push(raw as StudentPreferredSkill);
      }
    }
  }
  const preferredSkills =
    explicitSkills.length > 0 ? explicitSkills : inferPreferredSkills(answers);

  return {
    targetDescription,
    cefrTarget,
    weeklyStudyGoalDays,
    preferredSkills,
  };
}

export type StudentProfileSyncMode = 'pce_backfill' | 'onboarding_interview';

/**
 * Backfills student_profiles from onboarding or PCE.
 * - Default `'pce_backfill'` (automatic Stage 1 roadmap sync): only fills `cefr_target` and
 *   `weekly_study_goal_days` when `NULL`, never overwriting pre-existing values even on `version = 1`.
 * - `'onboarding_interview'` (explicit interactive Q1–Q3 answers): refines fields while `version = 1`
 *   (so Q3 study days can replace the Q1 default `4`), and never overwrites manual edits once `version > 1`.
 */
export async function syncStudentProfileFromOnboarding(
  sql: Pick<SqlClient, 'query'>,
  studentId: string,
  sync: StudentProfileOnboardingSync,
  options?: { mode?: StudentProfileSyncMode | undefined },
): Promise<void> {
  const hasAnyValue =
    sync.targetDescription !== null ||
    sync.cefrTarget !== null ||
    sync.weeklyStudyGoalDays !== null ||
    sync.preferredSkills.length > 0;
  if (!hasAnyValue || typeof sql?.query !== 'function') return;

  const allowVersion1Refine = options?.mode === 'onboarding_interview';

  await sql.query(
    `INSERT INTO student_profiles(user_id, weekly_study_goal_days)
     VALUES($1, COALESCE($2::int, 4))
     ON CONFLICT (user_id) DO NOTHING`,
    [studentId, sync.weeklyStudyGoalDays],
  );
  const cefrGuard = allowVersion1Refine
    ? '(version = 1 OR cefr_target IS NULL)'
    : 'cefr_target IS NULL';
  const daysGuard = allowVersion1Refine
    ? '(version = 1 OR weekly_study_goal_days IS NULL)'
    : 'weekly_study_goal_days IS NULL';
  await sql.query(
    `UPDATE student_profiles
     SET target_description = CASE
           WHEN (version = 1 OR BTRIM(target_description) = '') AND $2::text IS NOT NULL THEN $2
           ELSE target_description
         END,
         cefr_target = CASE
           WHEN ${cefrGuard} AND $3::text IS NOT NULL THEN $3
           ELSE cefr_target
         END,
         weekly_study_goal_days = CASE
           WHEN ${daysGuard} AND $4::int IS NOT NULL THEN $4
           ELSE weekly_study_goal_days
         END,
         preferred_skills = CASE
           WHEN (version = 1 OR CARDINALITY(preferred_skills) = 0) AND CARDINALITY($5::text[]) > 0 THEN $5::text[]
           ELSE preferred_skills
         END
     WHERE user_id = $1`,
    [
      studentId,
      sync.targetDescription,
      sync.cefrTarget,
      sync.weeklyStudyGoalDays,
      sync.preferredSkills,
    ],
  );
}
