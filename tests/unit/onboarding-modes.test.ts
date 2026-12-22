import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { DEEP_BLUEPRINT_ID } from '../../apps/api/src/modules/first-conversation/deep-assessment.policy';
import { buildDeterministicAiProfileSummary } from '../../apps/api/src/modules/first-conversation/first-conversation.policy';
import {
  firstConversationInput,
  firstConversationOutput,
} from '../../apps/api/src/modules/first-conversation/first-conversation.schemas';
import {
  FirstConversationService,
  type Stage1FrameworkTrigger,
} from '../../apps/api/src/modules/first-conversation/first-conversation.service';

function makeStudentActor(id = randomUUID()): Actor {
  return {
    id,
    email: `student-${id}@example.invalid`,
    roles: ['student'],
    permissions: [],
    display_name: 'Test Student',
    session_id: randomUUID(),
    csrf_token_hash: 'unit-test',
    must_change_password: false,
  };
}

function makeConfig() {
  return new AppConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: 'https://fluentduo.test',
    DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/fluentduo_test',
    CSRF_SECRET: 'unit-test-csrf-secret-at-least-32-characters',
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
  });
}

function makePassThroughIdempotency(tx: Transaction): Idempotency {
  return {
    async execute<T>(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _input: unknown,
      fn: (sql: Transaction) => Promise<{ status: number; body: T }>,
    ) {
      return fn(tx);
    },
    async hasActiveRecord() {
      return false;
    },
  } as unknown as Idempotency;
}

test('select_assessment_mode schema accepts full and quick and rejects removed policy_skip mode', () => {
  assert.equal(
    firstConversationInput.safeParse({
      action: 'select_assessment_mode',
      version: 1,
      mode: 'full',
    }).success,
    true,
  );
  assert.equal(
    firstConversationInput.safeParse({
      action: 'select_assessment_mode',
      version: 2,
      mode: 'quick',
    }).success,
    true,
  );
  assert.equal(
    firstConversationInput.safeParse({
      action: 'select_assessment_mode',
      version: 3,
      mode: 'policy_skip',
      skip_reason: 'short',
    }).success,
    false,
  );
  assert.equal(
    firstConversationInput.safeParse({
      action: 'select_assessment_mode',
      version: 3,
      mode: 'policy_skip',
    }).success,
    false,
  );
  assert.equal(
    firstConversationInput.safeParse({
      action: 'select_assessment_mode',
      version: 3,
      mode: 'policy_skip',
      skip_reason: 'Đã có chứng chỉ IELTS 6.5 còn hiệu lực',
      declared_certificate: 'IELTS 6.5',
    }).success,
    false,
  );
});

test('FirstConversationService.get auto-bootstraps non-admission student without enrollment and skips enrolled students', async () => {
  const student = makeStudentActor();
  const enrolledStudent = makeStudentActor();
  const sessions = new Map<string, Record<string, unknown>>();
  const enrollments = new Set<string>([enrolledStudent.id]);

  const fakeDb: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      const studentId = String(values?.[0] ?? '');

      if (normalized.startsWith('SELECT s.step')) {
        assert.match(normalized, /LEFT JOIN admission_requests/i);
        const row = sessions.get(studentId);
        return { rows: (row ? [row] : []) as T[], rowCount: row ? 1 : 0 };
      }

      if (normalized.includes('INSERT INTO first_conversation_sessions')) {
        if (!enrollments.has(studentId) && !sessions.has(studentId)) {
          sessions.set(studentId, {
            step: 'goal',
            offer_pending: true,
            answers: {},
            proposal: null,
            version: 1,
            goal_hint: null,
            assessment_consent: false,
            assessment_mode: 'full',
            policy_skip_reason: null,
            ai_profile_summary: null,
            stage1_framework_id: null,
          });
          return { rows: [] as T[], rowCount: 1 };
        }
        return { rows: [] as T[], rowCount: 0 };
      }

      if (normalized.includes('FROM users u') && normalized.includes('NOT EXISTS')) {
        const eligible = !enrollments.has(studentId);
        return { rows: (eligible ? [{ id: studentId }] : []) as T[], rowCount: eligible ? 1 : 0 };
      }

      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const fakeAssessments = {
    enabled: () => true,
    evidence: async () => ({
      revision: 0,
      listening: null,
      speaking: null,
      diagnostic: null,
      pending: false,
    }),
  } as unknown as FirstConversationAssessmentService;

  const service = new FirstConversationService(
    fakeDb as unknown as Database,
    makeConfig(),
    makePassThroughIdempotency(fakeDb as Transaction),
    fakeAssessments,
  );

  const nonAdmissionView = await service.get(student);
  assert.equal(nonAdmissionView.available, true);
  assert.equal(nonAdmissionView.assessment_mode, 'full');
  assert.equal(nonAdmissionView.policy_skip_reason, null);
  assert.equal(nonAdmissionView.ai_profile_summary, null);
  assert.equal(nonAdmissionView.stage1_framework_id, null);
  assert.equal(nonAdmissionView.assessment_satisfied, false);
  assert.equal(firstConversationOutput.safeParse(nonAdmissionView).success, true);

  const enrolledView = await service.get(enrolledStudent);
  assert.deepEqual(enrolledView, { available: false });
});

test('completing onboarding directly from portrait after entry assessment transitions cleanly to completed and synthesizes Stage 1', async () => {
  const student = makeStudentActor();
  const stage1Id = randomUUID();
  const triggerCalls: Array<{ studentId: string; trigger?: string }> = [];

  const sessionState: Record<string, unknown> = {
    step: 'portrait',
    offer_pending: false,
    answers: {
      goal: 'ielts',
      target_band: 7.0,
      scenario: 'Ôn thi IELTS Academic trong 2 tháng',
      scenario_choice: 'ielts_reading',
      capacity: { mode: 'known', days: 4, minutes: 45 },
      barrier: 'organizing',
      deadline: 'month',
    },
    proposal: null,
    version: 4,
    goal_hint: null,
    assessment_consent: false,
    assessment_mode: 'full',
    policy_skip_reason: null,
    ai_profile_summary: null,
    stage1_framework_id: null,
  };

  const fakeDb: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT s.step')) {
        return { rows: [{ ...sessionState }] as T[], rowCount: 1 };
      }
      if (normalized.startsWith('UPDATE first_conversation_sessions')) {
        sessionState.step = values?.[1];
        sessionState.answers = JSON.parse(String(values?.[2]));
        sessionState.proposal = values?.[3] ? JSON.parse(String(values[3])) : null;
        sessionState.assessment_mode = values?.[5];
        sessionState.policy_skip_reason = values?.[6];
        sessionState.ai_profile_summary = values?.[7] ? JSON.parse(String(values[7])) : null;
        sessionState.version = Number(sessionState.version) + 1;
        return { rows: [] as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const fakeAssessments = {
    enabled: () => true,
    evidence: async () => ({
      revision: 1,
      listening: null,
      speaking: null,
      diagnostic: {
        blueprint: DEEP_BLUEPRINT_ID,
        total_correct: 28,
        total_questions: 40,
        total_percent: 70,
        listening_correct: 14,
        listening_total: 20,
        reading_correct: 14,
        reading_total: 20,
        indicative_band: 'B1',
        part_breakdown: [],
        cefr_breakdown: [],
        priority_gaps: [],
        strengths: [],
        evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
        elapsed_seconds: 900,
      },
      pending: false,
    }),
  } as unknown as FirstConversationAssessmentService;

  const planner: Stage1FrameworkTrigger = {
    async generateStage1Framework(studentId, options) {
      triggerCalls.push({ studentId, ...(options?.trigger ? { trigger: options.trigger } : {}) });
      sessionState.stage1_framework_id = stage1Id;
      return {
        framework_id: stage1Id,
        status: 'draft_preview',
        provenance: 'deterministic_fallback',
      };
    },
  };

  const service = new FirstConversationService(
    fakeDb as unknown as Database,
    makeConfig(),
    makePassThroughIdempotency(fakeDb as Transaction),
    fakeAssessments,
    planner,
  );

  await service.update(
    student,
    {
      action: 'complete',
      version: 4,
    },
    randomUUID(),
  );

  assert.equal(triggerCalls.length, 1);
  assert.equal(triggerCalls[0]?.studentId, student.id);

  const view = await service.get(student);
  assert.equal(view.available, true);
  assert.equal(view.step, 'completed');
  assert.equal(view.assessment_mode, 'full');
  assert.equal(view.assessment_satisfied, true);
  assert.equal(view.stage1_framework_id, stage1Id);
  assert.ok(view.proposal);
  assert.ok(view.ai_profile_summary);
  assert.equal(view.ai_profile_summary.provenance, 'deterministic_fallback');
});

test('FirstConversationAssessmentService honors session.assessment_mode (quick vs full) and triggers Stage 1 resiliently after submit', async () => {
  const quickStudent = makeStudentActor();
  const fullStudent = makeStudentActor();

  const sessionModes = new Map<string, 'full' | 'quick' | 'policy_skip'>([
    [quickStudent.id, 'quick'],
    [fullStudent.id, 'full'],
  ]);
  const insertedBlueprints = new Map<string, string>();
  const stage1Calls: string[] = [];

  const fakeDb: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      const studentId = String(values?.[0] ?? '');

      if (normalized.includes('FROM first_conversation_sessions')) {
        return {
          rows: [
            {
              step: 'portrait',
              version: 3,
              assessment_mode: sessionModes.get(studentId) ?? 'full',
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (
        normalized.includes('FROM first_conversation_assessments a ') &&
        normalized.includes('WHERE a.student_id=$1')
      ) {
        const bp = insertedBlueprints.get(studentId);
        if (!bp) return { rows: [] as T[], rowCount: 0 };
        return {
          rows: [
            {
              blueprint: bp,
              version: 1,
              evidence_revision: 0,
              listening_answers: {},
              listening_result: null,
              exam_snapshot: null,
              responses: {},
              flagged_questions: [],
              diagnostic_result: null,
              started_at: new Date().toISOString(),
              submitted_at: null,
              consent: false,
              consent_mode: null,
              speaking_status: 'not_started',
              speaking_result: null,
              uploads: 0,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (normalized.startsWith('INSERT INTO first_conversation_assessments')) {
        insertedBlueprints.set(studentId, String(values?.[1] ?? ''));
        return { rows: [] as T[], rowCount: 1 };
      }
      if (normalized.startsWith('UPDATE first_conversation_assessments SET listening_answers')) {
        return { rows: [] as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const fakeProviders = {
    refreshConfig: async () => ({
      ai_enabled: false,
      execution_mode: 'disabled',
      provider: 'deterministic_fixture',
      audio_mode: 'browser_only',
      max_audio_bytes: 5 * 1024 * 1024,
      api_key: null,
      api_url: null,
      audio_provider: 'disabled',
    }),
    workerLeaseSeconds: () => 90,
  } as unknown as AiProviderRegistry;

  const failingPlanner: Stage1FrameworkTrigger = {
    async generateStage1Framework(studentId) {
      stage1Calls.push(studentId);
      throw new Error('Upstream OpenRouter 429 simulated failure');
    },
  };

  const assessments = new FirstConversationAssessmentService(
    fakeDb as unknown as Database,
    makeConfig(),
    makePassThroughIdempotency(fakeDb as Transaction),
    fakeProviders,
    failingPlanner,
  );

  // Before start: GET honors quick vs full mode
  const preQuick = await assessments.get(quickStudent);
  assert.equal(preQuick.mode, 'legacy_quick');
  assert.notEqual(preQuick.blueprint, DEEP_BLUEPRINT_ID);
  assert.ok(preQuick.listening);
  assert.equal(preQuick.deep_exam, null);

  const preFull = await assessments.get(fullStudent);
  assert.equal(preFull.mode, 'deep');
  assert.equal(preFull.blueprint, DEEP_BLUEPRINT_ID);

  // Start without explicit mode picks quick blueprint for quick mode and deep blueprint for full mode
  await assessments.update(quickStudent, { action: 'start' }, randomUUID());
  await assessments.update(fullStudent, { action: 'start' }, randomUUID());

  assert.match(insertedBlueprints.get(quickStudent.id) ?? '', /^quick-check-v[1-6]$/);
  assert.equal(insertedBlueprints.get(fullStudent.id), DEEP_BLUEPRINT_ID);

  // submit_listening triggers Stage 1 and MUST NOT fail even when planner throws
  await assessments.update(
    quickStudent,
    {
      action: 'submit_listening',
      version: 1,
      answers: { purpose: 'a', category: 'b', time: 'b', preparation: 'b' },
    },
    randomUUID(),
  );
  assert.deepEqual(stage1Calls, [quickStudent.id]);
});

test('buildDeterministicAiProfileSummary produces structured Vietnamese profile summary', () => {
  const summary = buildDeterministicAiProfileSummary(
    {
      goal: 'work',
      scenario: 'Họp dự án với khách hàng nước ngoài mỗi tuần',
      scenario_choice: 'work_meeting',
      barrier: 'listening',
      deadline: 'month',
      capacity: { mode: 'known', days: 3, minutes: 45 },
    },
    { assessmentMode: 'full' },
  );
  assert.equal(summary.provenance, 'deterministic_fallback');
  assert.ok(summary.headline.length >= 10);
  assert.ok(summary.goals.length >= 1);
  assert.ok(summary.barriers.length >= 1);
  assert.ok(summary.recommended_focus.length >= 10);
});

test('FirstConversationService.complete from portrait retries Stage 1 with upgradeFallbackOnly=true when existing framework is deterministic_fallback', async () => {
  const student = makeStudentActor();
  const existingFrameworkId = randomUUID();
  const triggerCalls: Array<{
    studentId: string;
    trigger?: string | undefined;
    upgradeFallbackOnly?: boolean | undefined;
  }> = [];

  const sessionState: Record<string, unknown> = {
    step: 'portrait',
    offer_pending: false,
    answers: {
      goal: 'work',
      scenario: 'Thuyết trình báo cáo dự án',
      scenario_choice: 'work_presentation',
      capacity: { mode: 'known', days: 3, minutes: 30 },
      barrier: 'finding_words',
      deadline: 'week',
    },
    proposal: null,
    version: 4,
    goal_hint: null,
    assessment_consent: false,
    assessment_mode: 'quick',
    policy_skip_reason: null,
    ai_profile_summary: null,
    stage1_framework_id: existingFrameworkId,
    stage1_framework_provenance: 'deterministic_fallback',
  };

  const fakeDb: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT s.step')) {
        return { rows: [{ ...sessionState }] as T[], rowCount: 1 };
      }
      if (normalized.startsWith('UPDATE first_conversation_sessions')) {
        sessionState.step = values?.[1];
        sessionState.version = Number(sessionState.version) + 1;
        return { rows: [] as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const fakeAssessments = {
    enabled: () => true,
    evidence: async () => ({
      revision: 1,
      listening: { correct: 2, total: 4, main_idea: 1, details: 1 },
      speaking: null,
      diagnostic: null,
      pending: false,
    }),
  } as unknown as FirstConversationAssessmentService;

  const planner: Stage1FrameworkTrigger = {
    async generateStage1Framework(studentId, options) {
      triggerCalls.push({
        studentId,
        trigger: options?.trigger,
        upgradeFallbackOnly: options?.upgradeFallbackOnly,
      });
      return {
        framework_id: existingFrameworkId,
        status: 'draft_preview',
        provenance: 'ai_live',
      };
    },
  };

  const service = new FirstConversationService(
    fakeDb as unknown as Database,
    makeConfig(),
    makePassThroughIdempotency(fakeDb as Transaction),
    fakeAssessments,
    planner,
  );

  await service.update(student, { action: 'complete', version: 4 }, randomUUID());
  assert.equal(triggerCalls.length, 1);
  assert.equal(triggerCalls[0]?.studentId, student.id);
  assert.equal(triggerCalls[0]?.trigger, 'first_conversation:complete_retry');
  assert.equal(triggerCalls[0]?.upgradeFallbackOnly, true);
});
