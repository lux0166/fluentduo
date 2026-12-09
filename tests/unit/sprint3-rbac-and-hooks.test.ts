import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { AcademicsRepository } from '../../apps/api/src/modules/academics/academics.repository';
import { AiPracticeRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import { AiPracticeService } from '../../apps/api/src/modules/ai/application/ai-practice.service';
import { AiConversationService } from '../../apps/api/src/modules/ai/application/ai-conversation.service';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { ProgressService } from '../../apps/api/src/modules/learning/application/progress.service';
import { TeacherDashboardService } from '../../apps/api/src/modules/learning/application/teacher-dashboard.service';
import { PceApprovalService } from '../../apps/api/src/modules/pce/application/pce-approval.service';
import { PceRepository } from '../../apps/api/src/modules/pce/infrastructure/pce.repository';
import {
  applyContentFitCalibration,
  onLessonCompletedProgressSync,
  onSubmissionReviewedProgressSync,
} from '../../apps/api/src/modules/pce/pce.public';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const MENTOR_ID = '22222222-2222-4222-8222-222222222222';
const SUB_TEACHER_ID = '33333333-3333-4333-8333-333333333333';
const UNRELATED_TEACHER_ID = '44444444-4444-4444-8444-444444444444';
const ENROLLMENT_ID = '55555555-5555-4555-8555-555555555555';
const LESSON_ID = '66666666-6666-4666-8666-666666666666';
const ASSIGNMENT_ID = '77777777-7777-4777-8777-777777777777';
const SUBMISSION_ID = '88888888-8888-4888-8888-888888888888';

function makeActor(id: string, role: 'student' | 'teacher' | 'admin'): Actor {
  return {
    id,
    email: `${role}-${id.slice(0, 4)}@example.invalid`,
    roles: [role],
    permissions: role === 'admin' ? ['academics.view', 'academics.manage'] : [],
    display_name: `User ${role}`,
    session_id: '99999999-9999-4999-8999-999999999999',
    csrf_token_hash: 'test',
    must_change_password: false,
  };
}

test('M-P0-05: substitute teacher on GET /students/:id retains target_description, cefr_target, preferred_skills while stripping contact PII', async () => {
  const repo = new AcademicsRepository({} as never, {} as never);
  const subTeacher = makeActor(SUB_TEACHER_ID, 'teacher');

  const fakeSql = {
    async query(sql: string) {
      if (sql.includes('UNION ALL SELECT FALSE AS mentor')) {
        return { rows: [{ mentor: false, active_substitute: true }], rowCount: 1 };
      }
      if (sql.includes('FROM student_profiles')) {
        return {
          rows: [
            {
              user_id: STUDENT_ID,
              display_name: 'Nguyễn Văn A',
              contact: '0909999888',
              target_description: 'Luyện phỏng vấn Product Manager tiếng Anh',
              timezone: 'Asia/Ho_Chi_Minh',
              weekly_study_goal_days: 5,
              cefr_target: 'B2',
              target_deadline: '2027-06-01',
              preferred_skills: ['speaking', 'listening'],
              version: 2,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const profile = await repo.student(fakeSql as never, subTeacher, STUDENT_ID);
  assert.equal(profile.contact, null, 'Private contact PII must still be stripped for substitutes');
  assert.equal(
    profile.target_description,
    'Luyện phỏng vấn Product Manager tiếng Anh',
    'Substitute teacher must retain target_description',
  );
  assert.equal(profile.cefr_target, 'B2', 'Substitute teacher must retain cefr_target');
  assert.deepEqual(
    profile.preferred_skills,
    ['speaking', 'listening'],
    'Substitute teacher must retain preferred_skills',
  );

  // Completed historical-only teacher still has target_description cleared
  const historicalSql = {
    async query(sql: string) {
      if (sql.includes('UNION ALL SELECT FALSE AS mentor')) {
        return { rows: [{ mentor: false, active_substitute: false }], rowCount: 1 };
      }
      return fakeSql.query(sql);
    },
  };
  const histProfile = await repo.student(historicalSql as never, subTeacher, STUDENT_ID);
  assert.equal(histProfile.contact, null);
  assert.equal(histProfile.target_description, '');
  assert.equal(histProfile.cefr_target, null);
  assert.deepEqual(histProfile.preferred_skills, []);
});

test('M-P2-21: AiPracticeRepository streak & 36-week heatmap SQL includes exam_attempts, ai_practice_conversations, and pce_module_evaluations', async () => {
  const executedSqls: string[] = [];
  const fakeSql = {
    async query(sql: string) {
      executedSqls.push(sql);
      return { rows: [], rowCount: 0 };
    },
  };
  const repo = new AiPracticeRepository();

  await repo.listEnrollmentActiveDateKeys(fakeSql as never, ENROLLMENT_ID, STUDENT_ID);
  await repo.listEnrollmentDailyActivityCounts(
    fakeSql as never,
    ENROLLMENT_ID,
    STUDENT_ID,
    '2026-01-01T00:00:00.000Z',
    '2026-12-31T00:00:00.000Z',
  );

  assert.equal(executedSqls.length, 2);
  for (const sql of executedSqls) {
    assert.ok(sql.includes('exam_attempts'), 'Streak/Heatmap UNION must include exam_attempts');
    assert.ok(
      sql.includes('ai_practice_conversations'),
      'Streak/Heatmap UNION must include ai_practice_conversations',
    );
    assert.ok(
      sql.includes('pce_module_evaluations'),
      'Streak/Heatmap UNION must include pce_module_evaluations',
    );
  }
});

test('M-P0-05: PCE Roadmap allows assigned mentor & lesson teacher and strictly blocks unrelated teacher with 403', async () => {
  const mentor = makeActor(MENTOR_ID, 'teacher');
  const unrelated = makeActor(UNRELATED_TEACHER_ID, 'teacher');

  const fakeDb = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes('FROM enrollments') && params[0] === ENROLLMENT_ID) {
        return {
          rows: [
            {
              id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              mentor_id: MENTOR_ID,
              has_teacher_lesson: params[1] === SUB_TEACHER_ID,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const fakeRepo = {
    async findFrameworkByEnrollment() {
      return null;
    },
    async findLatestFrameworkForStudent() {
      return null;
    },
    async findSessionAiProfileSummary() {
      return null;
    },
  };

  const svc = new PceApprovalService(
    fakeDb as never,
    { now: () => new Date('2026-12-09T12:00:00.000Z') } as never,
    fakeRepo as never,
    {} as never,
  );

  const mentorResult = await svc.getStudentRoadmap(mentor, { enrollment_id: ENROLLMENT_ID });
  assert.equal(mentorResult.framework, null);

  const subTeacher = makeActor(SUB_TEACHER_ID, 'teacher');
  const subResult = await svc.getStudentRoadmap(subTeacher, { enrollment_id: ENROLLMENT_ID });
  assert.equal(subResult.framework, null);

  await assert.rejects(
    () => svc.getStudentRoadmap(unrelated, { enrollment_id: ENROLLMENT_ID }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  // Also verify PCE Stage 6 Competency Report RBAC
  const pceRepo = new PceRepository();
  const reportMentor = await pceRepo.getStudentCompetencyReportView(fakeDb as never, mentor, {
    enrollmentId: ENROLLMENT_ID,
  });
  assert.equal(reportMentor.can_see_drafts, true);
  await assert.rejects(
    () =>
      pceRepo.getStudentCompetencyReportView(fakeDb as never, unrelated, {
        enrollmentId: ENROLLMENT_ID,
      }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
});

test('M-P0-05: Placement assessment read allows assigned mentor and strictly rejects unrelated teacher with 403', async () => {
  const mentor = makeActor(MENTOR_ID, 'teacher');
  const unrelated = makeActor(UNRELATED_TEACHER_ID, 'teacher');

  const fakeDb = {
    async query(sql: string) {
      if (sql.includes('FROM enrollments')) {
        return {
          rows: [
            {
              id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              mentor_id: MENTOR_ID,
              has_teacher_lesson: false,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM first_conversation_sessions')) {
        return {
          rows: [
            {
              step: 'completed',
              version: 2,
              assessment_mode: 'quick',
              answers: { goal: 'work' },
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM first_conversation_assessments')) {
        return {
          rows: [
            {
              blueprint: 'quick-check-v1',
              version: 2,
              evidence_revision: 1,
              listening_answers: { purpose: 'a', category: 'b', time: 'a', preparation: 'c' },
              listening_result: { gist: 2, details: 1 },
              exam_snapshot: null,
              ai_exam_snapshot: null,
              ai_evaluation: null,
              writing_draft: null,
              writing_drafts: null,
              responses: {},
              flagged_questions: [],
              diagnostic_result: null,
              started_at: new Date('2026-12-01T00:00:00Z'),
              submitted_at: new Date('2026-12-01T00:10:00Z'),
              consent: false,
              consent_mode: null,
              speaking_status: 'not_started',
              speaking_result: null,
              uploads: 0,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const svc = new FirstConversationAssessmentService(
    fakeDb as never,
    {
      env: {
        FIRST_CONVERSATION_ENABLED: true,
        FIRST_CONVERSATION_ASSESSMENT_ENABLED: true,
        NODE_ENV: 'test',
      },
    } as never,
    {} as never,
    { workerLeaseSeconds: () => 60 } as never,
  );

  const mentorView = await svc.get(mentor, ENROLLMENT_ID);
  assert.equal(mentorView.mode, 'legacy_quick');
  assert.equal(mentorView.session?.evidence_revision, 1);

  await assert.rejects(
    () => svc.get(unrelated, ENROLLMENT_ID),
    (err: unknown) => err instanceof AppError && (err.status === 403 || err.status === 404),
  );
});

test('M-P0-05: Study Summary and AI Conversations allow assigned mentor and block unrelated teacher with 403', async () => {
  const mentor = makeActor(MENTOR_ID, 'teacher');
  const unrelated = makeActor(UNRELATED_TEACHER_ID, 'teacher');

  const fakeTx = {
    async query(sql: string) {
      if (sql.includes('FROM lesson_details')) {
        return { rows: [{ has_lesson: false }], rowCount: 1 };
      }
      if (sql.includes('SUM(EXTRACT(EPOCH')) {
        return {
          rows: [{ total_study_minutes: 180, total_lessons_completed: 3 }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const fakeDb = {
    async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      return fn(fakeTx);
    },
  };

  const fakePracticeRepo = {
    async findEnrollment() {
      return {
        id: ENROLLMENT_ID,
        student_id: STUDENT_ID,
        mentor_id: MENTOR_ID,
        status: 'active',
        onboarding_status: 'ready',
        course_title_snapshot: 'Business English',
        course_code: 'WORK-1V1',
        target_description: 'Speak fluently',
      };
    },
    async findStudentWeeklyGoalDays() {
      return 4;
    },
    async listEnrollmentActiveDateKeys() {
      return ['2026-12-08', '2026-12-09'];
    },
    async listEnrollmentActivityInstants() {
      return [];
    },
    async listEnrollmentDailyActivityCounts() {
      return [{ date_key: '2026-12-09', activity_count: 2 }];
    },
    async getAllTimeStudyTotals() {
      return { total_study_minutes: 240, total_lessons_completed: 4 };
    },
    async findPublishedPlanWithStages() {
      return null;
    },
    async findOpenReassessmentCheckpoint() {
      return null;
    },
    async findStudyPlanSchedulingContext() {
      return {
        hasAvailableCredits: true,
        hasScheduledDiagnosticLesson: false,
        urgentAssignment: null,
        upcomingLesson48h: null,
      };
    },
    async getReviewCardSummary() {
      return { active_count: 2, mastered_count: 1, due_count: 1 };
    },
    async countLearnerSavedCards() {
      return 0;
    },
    async listPracticeScoreHistory() {
      return [];
    },
    async findLatestAssessmentContext() {
      return { rubric_version: null, rubric: null, scores: [] };
    },
    async findPublishedPlanSummary() {
      return null;
    },
    async findLessonErrorSignals() {
      return { errorCountBySkill: {}, latestError: null, latestTakeaway: null };
    },
    async findRecentPracticeSkillScores() {
      return [];
    },
    async findRubricMetadata() {
      return {
        version: 'general-comm-v1',
        program: 'general_communication',
        title: 'General Communication v1',
        scale_min: 0,
        scale_max: 100,
        step: 1,
        unit_label: 'điểm',
        aggregation_rule: 'mean_integer',
        review_status: 'approved',
      };
    },
    async findAiConsent() {
      return { allowed: true, version: 1 };
    },
    async listOpenGoalSummary() {
      return [];
    },
    async listRecentErrors() {
      return [];
    },
    async listRecentTakeaways() {
      return [];
    },
    async countDueReviewCards() {
      return 1;
    },
  };

  const fakeConfig = {
    env: {
      AI_ENABLED: false,
      AI_EXECUTION_MODE: 'disabled',
      AI_PROVIDER: 'deterministic_fixture',
      AI_MODEL: 'fixture',
      AI_API_URL: null,
      AI_API_KEY: null,
      AI_FAST_PROVIDER: null,
      AI_FAST_MODEL: null,
      AI_FAST_API_URL: null,
      AI_FAST_API_KEY: null,
      AI_AUDIO_PROVIDER: null,
      AI_AUDIO_MODEL: null,
      AI_AUDIO_API_URL: null,
      AI_AUDIO_API_KEY: null,
      AI_AUDIO_MODE: 'browser_only',
      AI_CONSENT_DEFAULT: 'allowed',
      AI_LEARNER_DAILY_LIMIT: 10,
      AI_DAILY_USER_LIMIT: 10,
      AI_MAX_AUDIO_BYTES: 5_000_000,
      AI_TIMEOUT_MS: 8000,
    },
  };

  const practiceSvc = new AiPracticeService(
    fakeDb as never,
    fakeConfig as never,
    { now: () => new Date('2026-12-09T12:00:00.000Z') } as never,
    {} as never,
    {} as never,
    fakePracticeRepo as never,
    { isEnabled: () => false, supportedAudioUploadMimes: () => [] } as never,
    {} as never,
  );

  const summary = await practiceSvc.getStudySummary(mentor, ENROLLMENT_ID);
  assert.equal(summary.enrollment_id, ENROLLMENT_ID);
  assert.equal(summary.total_study_minutes, 240);
  assert.equal(summary.total_lessons_completed, 4);
  assert.equal(summary.all_time_active_days, 2);

  await assert.rejects(
    () => practiceSvc.getStudySummary(unrelated, ENROLLMENT_ID),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  const fakeConvRepo = {
    async listForStudent() {
      return [];
    },
    async listTurns() {
      return new Map();
    },
    async findById() {
      return {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        enrollment_id: ENROLLMENT_ID,
        student_id: STUDENT_ID,
        scenario_kind: 'workplace',
        topic_title: 'Standup meeting',
        persona_name: 'Alex',
        difficulty_band: 'core',
        target_phrases: [],
        status: 'completed',
        turn_count: 4,
        summary_payload: null,
        provider_name: 'deterministic_fixture',
        model_name: 'fixture',
        version: 2,
        created_at: '2026-12-09T10:00:00.000Z',
        completed_at: '2026-12-09T10:15:00.000Z',
      };
    },
  };

  const convSvc = new AiConversationService(
    fakeDb as never,
    fakeConfig as never,
    { now: () => new Date('2026-12-09T12:00:00.000Z') } as never,
    { read: () => null, page: (rows: unknown[]) => ({ items: rows, next_cursor: null }) } as never,
    {} as never,
    fakeConvRepo as never,
    fakePracticeRepo as never,
    { isEnabled: () => false } as never,
  );

  const convList = await convSvc.listConversations(mentor, {
    enrollment_id: ENROLLMENT_ID,
    limit: 20,
  });
  assert.deepEqual(convList.items, []);

  await assert.rejects(
    () => convSvc.listConversations(unrelated, { enrollment_id: ENROLLMENT_ID, limit: 20 }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  const convDetail = await convSvc.getConversation(mentor, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.equal(convDetail.enrollment_id, ENROLLMENT_ID);

  await assert.rejects(
    () => convSvc.getConversation(unrelated, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
});

test('M-P1-11, M-P1-12, M-P3-08: exported closed-loop telemetry hooks update curriculum_lessons, goal_evidence, homework signals, PCE EMA, FSRS cards, and content_fit calibration', async () => {
  const executed: Array<{ sql: string; params: unknown[] }> = [];
  const fakeClient = {
    async query(sql: string, params: unknown[] = []) {
      executed.push({ sql, params });
      if (sql.includes('UPDATE curriculum_lessons')) {
        return {
          rows: [
            {
              id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              module_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM lesson_learning_goals')) {
        return {
          rows: [
            {
              item_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
              note_version: 2,
              summary: 'Good speaking practice',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM teacher_profiles WHERE user_id')) {
        return { rows: [{ user_id: MENTOR_ID }], rowCount: 1 };
      }
      if (sql.includes('FROM assignments WHERE id')) {
        return {
          rows: [{ focus_skill: 'writing', teacher_id: MENTOR_ID, title: 'Essay #1' }],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM submissions WHERE id')) {
        return { rows: [{ version: 2 }], rowCount: 1 };
      }
      if (sql.includes('FROM assignment_learning_goals')) {
        return { rows: [{ item_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' }], rowCount: 1 };
      }
      if (sql.includes('FROM curriculum_frameworks')) {
        return {
          rows: [
            {
              id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
              learner_profile_json: { skill_scores: { writing: 60 }, weak_topics: [] },
              difficulty_calibration_json: {},
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT content_fit FROM pce_content_fit_signals')) {
        return { rows: [{ content_fit: 2 }, { content_fit: 1 }], rowCount: 2 };
      }
      return { rows: [], rowCount: 1 };
    },
  };

  let stage4TriggeredLessonId: string | null = null;
  const lessonSync = await onLessonCompletedProgressSync(fakeClient as never, {
    lessonId: LESSON_ID,
    enrollmentId: ENROLLMENT_ID,
    attendance: 'attended',
    summary: 'Practiced past simple and job interview answers',
    completedBy: MENTOR_ID,
    triggerStage4Async: async (lid) => {
      stage4TriggeredLessonId = lid;
    },
  });
  assert.equal(lessonSync.deliveredLessonsCount, 1);
  assert.equal(lessonSync.goalEvidenceRecorded, 1);
  assert.equal(stage4TriggeredLessonId, LESSON_ID);
  assert.ok(
    executed.some((q) => q.sql.includes("status = 'delivered'") && q.sql.includes('delivered_at')),
    'Must update curriculum_lessons.status = delivered and delivered_at',
  );

  const subSync = await onSubmissionReviewedProgressSync(fakeClient as never, {
    submissionId: SUBMISSION_ID,
    assignmentId: ASSIGNMENT_ID,
    enrollmentId: ENROLLMENT_ID,
    studentId: STUDENT_ID,
    score: 82,
    maxScore: 100,
    feedback: 'Clear structure, check article usage.',
    errorTags: ['article usage', 'verb tense consistency'],
    reviewedBy: MENTOR_ID,
  });
  assert.equal(subSync.signalRecorded, true);
  assert.equal(subSync.goalEvidenceRecorded, 1);
  assert.equal(subSync.pceProfileUpdated, true);
  assert.equal(subSync.fsrsCardsCreated, 2);

  const cal = await applyContentFitCalibration(fakeClient as never, {
    enrollmentId: ENROLLMENT_ID,
    lessonId: LESSON_ID,
    contentFit: 2,
  });
  assert.equal(cal.cefr_adjustment, -1);
  assert.equal(cal.scaffolding_bias, 'high');
  assert.equal(cal.pace_signal, 'ease_off');
  assert.equal(cal.frameworkUpdated, true);
});

test('M-P0-04: ProgressService.get auto-seeds placement baseline and getTimeline merges all sources with strict RBAC', async () => {
  const student = makeActor(STUDENT_ID, 'student');
  const mentor = makeActor(MENTOR_ID, 'teacher');
  const subTeacher = makeActor(SUB_TEACHER_ID, 'teacher');
  const unrelated = makeActor(UNRELATED_TEACHER_ID, 'teacher');
  const admin = makeActor('aaaaaaaa-1111-4111-8111-111111111111', 'admin');

  let seededBaselineCount = 0;
  const fakeTx = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes('FROM enrollments e') && sql.includes('has_teacher_lesson')) {
        return {
          rows: [
            {
              id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              mentor_id: MENTOR_ID,
              has_teacher_lesson: params[1] === SUB_TEACHER_ID,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM enrollments e WHERE e.id=$1')) {
        return {
          rows: [
            {
              id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              mentor_id: MENTOR_ID,
              course_id: '12121212-1212-4121-8121-121212121212',
              course_title_snapshot: 'Business English B2',
              package_units_snapshot: 12,
              agreed_price_vnd: 3600000,
              onboarding_policy_snapshot: 'flexible',
              onboarding_status: 'not_applicable',
              status: 'active',
              version: 1,
              created_at: new Date('2026-11-01T00:00:00.000Z'),
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO assessments')) {
        seededBaselineCount += 1;
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM teacher_profiles WHERE user_id')) {
        return { rows: [{ user_id: MENTOR_ID }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const fakeDb = {
    async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      return fn(fakeTx);
    },
  };

  const fakeAssessmentsRepo = {
    async effective() {
      return [];
    },
    async scoresFor() {
      return new Map();
    },
    async replaceScores() {
      return undefined;
    },
  };
  const fakeRubricsRepo = {
    async find() {
      return {
        version: 'internal-v1',
        program: 'legacy_internal' as const,
        title: 'Internal v1',
        scale_min: 0,
        scale_max: 100,
        step: 0.01,
        unit_label: 'điểm',
        aggregation_rule: 'direct_skill' as const,
        review_status: 'legacy' as const,
        source_reference: 'internal',
        active: true,
        criteria: [],
      };
    },
  };
  const fakeProgressRepo = {
    async totals() {
      return {
        lessons: { completed: 9, no_show: 0, cancelled: 0, rescheduled: 0, scheduled: 1 },
        assignments: { assigned: 2, submitted: 2, reviewed: 2 },
      };
    },
    async findPlacementEvidence() {
      return {
        placement: {
          student_id: STUDENT_ID,
          blueprint: 'ai-placement-v2',
          evidence_revision: 1,
          listening_result: null,
          speaking_result: null,
          diagnostic_result: null,
          ai_evaluation: {
            overall_cefr: 'B1',
            overall_score: 60,
            listening_score: 62,
            speaking_score: 56,
            reading_score: 64,
            writing_score: 58,
          },
          recorded_at: '2026-11-01T08:00:00.000Z',
        },
        pceLearnerProfile: null,
        pceEntryCefr: 'B1',
        pceTargetCefr: 'B2',
        studentTargetCefr: 'B2',
        courseCefrTo: 'B2',
      };
    },
    async loadTimelineData() {
      return {
        assessments: [
          {
            id: '11111111-aaaa-4aaa-8aaa-111111111111',
            rubric_version: 'internal-v1',
            source_kind: 'teacher_manual',
            assessed_at: '2026-11-20T09:00:00.000Z',
            scale_min: 0,
            scale_max: 100,
            scores: [
              { skill: 'listening', score: 70 },
              { skill: 'speaking', score: 66 },
              { skill: 'reading', score: 72 },
              { skill: 'writing', score: 68 },
            ],
          },
        ],
        pceEvaluations: [
          {
            id: '22222222-aaaa-4aaa-8aaa-222222222222',
            module_index: 1,
            module_title: 'Workplace Foundations',
            overall_score: 76,
            achieved_cefr: 'B2',
            skill_scores_json: { listening: 78, speaking: 74, reading: 76, writing: 75 },
            recorded_at: '2026-12-01T09:00:00.000Z',
          },
        ],
        exams: [
          {
            id: '33333333-aaaa-4aaa-8aaa-333333333333',
            paper_title: 'IELTS Mini Mock 1',
            percent_score: 74,
            post_submit_summary: { skill_percents: { reading: 78, listening: 70 } },
            recorded_at: '2026-11-25T10:00:00.000Z',
          },
        ],
        completedLessons: Array.from({ length: 9 }, (_, i) => ({
          id: `44444444-aaaa-4aaa-8aaa-00000000000${i + 1}`,
          starts_at: `2026-12-0${i + 1}T08:00:00.000Z`,
          ended_at: `2026-12-0${i + 1}T09:00:00.000Z`,
          duration_minutes: 60,
        })),
        openCheckpointDue: false,
      };
    },
  };

  const progressSvc = new ProgressService(
    fakeDb as never,
    fakeAssessmentsRepo as never,
    fakeProgressRepo as never,
    fakeRubricsRepo as never,
  );

  // Progress.get NEVER returns baseline: null after placement
  const progress = await progressSvc.get(student, ENROLLMENT_ID, 'internal-v1');
  assert.ok(progress.baseline !== null, 'Baseline must never be null after placement');
  assert.equal(seededBaselineCount, 1, 'Placement baseline must auto-seed into assessments table');
  assert.equal(progress.skills.find((s) => s.skill === 'listening')?.baseline, 62);

  // Timeline accessible by student, mentor, lesson teacher, and admin
  const timeline = await progressSvc.getTimeline(student, ENROLLMENT_ID);
  assert.equal(timeline.total_completed_lessons, 9);
  assert.equal(timeline.total_study_hours, 9);
  assert.equal(timeline.current_cefr, 'B2');
  assert.equal(timeline.target_cefr, 'B2');
  assert.equal(timeline.recommended_cadence_lessons, 8);
  assert.equal(timeline.lessons_since_last_assessment, 8);
  assert.equal(timeline.reassessment_due, true);
  assert.deepEqual(
    timeline.points.map((p) => p.source).filter((s) => s !== 'lesson_milestone'),
    ['placement', 'assessment', 'exam', 'pce_stage5'],
  );

  assert.equal((await progressSvc.getTimeline(mentor, ENROLLMENT_ID)).enrollment_id, ENROLLMENT_ID);
  assert.equal(
    (await progressSvc.getTimeline(subTeacher, ENROLLMENT_ID)).enrollment_id,
    ENROLLMENT_ID,
  );
  assert.equal((await progressSvc.getTimeline(admin, ENROLLMENT_ID)).enrollment_id, ENROLLMENT_ID);

  await assert.rejects(
    () => progressSvc.getTimeline(unrelated, ENROLLMENT_ID),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
});

test('M-P0-05: TeacherDashboardService.roster enriches items with cefr_level, placement_score, streak_days, total_study_hours, and last_activity_at', async () => {
  const mentor = makeActor(MENTOR_ID, 'teacher');
  const fakeTx = {
    async query(sql: string) {
      if (sql.includes('FROM users u JOIN user_roles r')) {
        return { rows: [{ id: MENTOR_ID }], rowCount: 1 };
      }
      if (sql.includes('WITH mentored AS MATERIALIZED')) {
        return {
          rows: [
            {
              enrollment_id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              student_name: 'Nguyễn Minh Đức',
              mentor_id: MENTOR_ID,
              course_id: '12121212-1212-4121-8121-121212121212',
              course_title: 'Business English B2',
              package_units: 12,
              onboarding_policy: 'flexible',
              onboarding_status: 'not_applicable',
              status: 'active',
              version: 1,
              available_lesson_units: 8,
              booked_lesson_units: 1,
              completed_lessons_count: 3,
              total_study_hours: 3.5,
              last_completed_lesson_at: '2026-12-08T10:00:00.000000Z',
              next_scheduled_lesson_at: '2026-12-11T10:00:00.000000Z',
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              cefr_level: 'B1',
              placement_score: 64.5,
              active_date_keys: ['2026-12-07', '2026-12-08', '2026-12-09'],
              last_activity_at: '2026-12-09T09:30:00.000000Z',
              created_at: '2026-11-01T00:00:00.000000Z',
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const fakeDb = {
    async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      return fn(fakeTx);
    },
  };

  const svc = new TeacherDashboardService(
    fakeDb as never,
    { now: () => new Date('2026-12-09T12:00:00.000Z') } as never,
  );
  const roster = await svc.roster(mentor);
  assert.equal(roster.items.length, 1);
  const item = roster.items[0];
  assert.ok(item, 'Expected roster item');
  assert.equal(item.cefr_level, 'B1');
  assert.equal(item.placement_score, 64.5);
  assert.equal(item.streak_days, 3);
  assert.equal(item.total_study_hours, 3.5);
  assert.equal(item.last_activity_at, '2026-12-09T09:30:00.000000Z');
});
