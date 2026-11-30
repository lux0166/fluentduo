import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import type { AcademicsRepository } from '../../apps/api/src/modules/academics/academics.repository';
import { DashboardService } from '../../apps/api/src/modules/admin/dashboard.service';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { UserService } from '../../apps/api/src/modules/identity/application/user.service';
import type { RbacRepository } from '../../apps/api/src/modules/identity/infrastructure/rbac.repository';
import type { SessionRepository } from '../../apps/api/src/modules/identity/infrastructure/session.repository';
import type { UserRepository } from '../../apps/api/src/modules/identity/infrastructure/user.repository';
import { AiConversationService } from '../../apps/api/src/modules/ai/application/ai-conversation.service';
import {
  appConfigToResolved,
  type AiSettingsService,
  type ResolvedAiConfig,
} from '../../apps/api/src/modules/ai/application/ai-settings.service';
import type { AiConversationRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-conversation.repository';
import type {
  AiPracticeRepository,
  EnrollmentPracticeRow,
} from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import type { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { KanbanService } from '../../apps/api/src/modules/learning/application/kanban.service';
import type { KanbanRepository } from '../../apps/api/src/modules/learning/infrastructure/kanban.repository';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import {
  ADMIN_PERMISSIONS,
  type AdminPermission,
} from '../../apps/api/src/shared/authorization/permissions';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, Transaction } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';

class FixedClock extends Clock {
  constructor(private readonly instant: Date) {
    super();
  }
  override now(): Date {
    return new Date(this.instant);
  }
}

function makeAdminActor(permissions: readonly AdminPermission[]): Actor {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    roles: ['admin'],
    permissions: [...permissions],
    display_name: 'Scoped Admin',
    email: 'scoped-admin@example.invalid',
    must_change_password: false,
    session_id: '22222222-2222-4222-8222-222222222222',
    csrf_token_hash: '0'.repeat(64),
  };
}

function makeRawDashboardRow() {
  const id1 = '33333333-3333-4333-8333-333333333331';
  const id2 = '33333333-3333-4333-8333-333333333332';
  const id3 = '33333333-3333-4333-8333-333333333333';
  const id4 = '33333333-3333-4333-8333-333333333334';
  return {
    counts: {
      active_students: 12,
      active_teachers: 4,
      active_enrollments: 15,
      active_courses: 3,
    },
    receipts: { amount_vnd: 9_600_000, count: 4 },
    refunds: { amount_vnd: 1_200_000, count: 1 },
    previous_period: {
      from: '2026-10-23',
      to: '2026-10-23',
      receipts: { amount_vnd: 4_800_000, count: 2 },
      refunds: { amount_vnd: 600_000, count: 1 },
    },
    lessons_summary: { completed: 5, scheduled: 3, no_show: 1, cancelled: 2 },
    series: [
      {
        date: '2026-10-24',
        receipts_vnd: 9_600_000,
        refunds_vnd: 1_200_000,
        lessons_completed: 5,
        lessons_scheduled: 3,
        lessons_no_show: 1,
      },
    ],
    bank_exceptions: 2,
    pending_refunds: {
      count: 1,
      items: [
        {
          id: id1,
          enrollment_id: id2,
          student_name: 'Student Refund',
          amount_vnd: 600_000,
          status: 'pending' as const,
          created_at: '2026-10-24T01:00:00.000Z',
        },
      ],
    },
    lessons_today: {
      count: 1,
      items: [
        {
          id: id3,
          enrollment_id: id2,
          student_name: 'Student Lesson',
          teacher_name: 'Teacher One',
          starts_at: '2026-10-24T02:00:00.000Z',
          ends_at: '2026-10-24T03:00:00.000Z',
          status: 'scheduled' as const,
        },
      ],
    },
    pending_payments: {
      count: 1,
      items: [
        {
          id: id4,
          enrollment_id: id2,
          student_name: 'Student Payment',
          amount_vnd: 2_400_000,
          created_at: '2026-10-24T01:30:00.000Z',
        },
      ],
    },
    admissions: { pending: 3, needs_information: 2 },
    overdue_lessons: {
      count: 1,
      items: [
        {
          id: id3,
          enrollment_id: id2,
          student_name: 'Student Lesson',
          teacher_name: 'Teacher One',
          starts_at: '2026-10-24T02:00:00.000Z',
          ends_at: '2026-10-24T03:00:00.000Z',
          status: 'scheduled' as const,
        },
      ],
    },
    low_credits: {
      count: 1,
      items: [
        {
          enrollment_id: id2,
          student_name: 'Student Low',
          course_title: 'IELTS Core',
          available: 1,
          reserved: 1,
        },
      ],
    },
  };
}

function makeDashboardService(dbPermissions: readonly AdminPermission[]) {
  const raw = makeRawDashboardRow();
  const tx = {
    query: async (sql: string) => {
      if (sql.includes('FOR SHARE OF u, r')) {
        if (!dbPermissions.includes('dashboard.view')) {
          return { rows: [], rowCount: 0 };
        }
        return {
          rows: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              can_view_billing: dbPermissions.includes('billing.view'),
              can_view_scheduling: dbPermissions.includes('scheduling.view'),
              can_view_admissions: dbPermissions.includes('admissions.view'),
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [{ data: structuredClone(raw) }], rowCount: 1 };
    },
  } as unknown as Transaction;
  const db = {
    transaction: async <T>(work: (client: Transaction) => Promise<T>) => work(tx),
  } as unknown as Database;
  return new DashboardService(db, new FixedClock(new Date('2026-10-24T05:00:00.000Z')));
}

test('F1.1: DashboardService redacts billing metrics when actor lacks billing.view', async () => {
  const perms: AdminPermission[] = ['dashboard.view', 'scheduling.view', 'admissions.view'];
  const svc = makeDashboardService(perms);
  const res = await svc.overview(makeAdminActor(perms), {
    from: '2026-10-24',
    to: '2026-10-24',
  });

  assert.deepEqual(res.receipts, { amount_vnd: 0, count: 0 });
  assert.deepEqual(res.refunds, { amount_vnd: 0, count: 0 });
  assert.deepEqual(res.previous_period, {
    from: '2026-10-23',
    to: '2026-10-23',
    receipts: { amount_vnd: 0, count: 0 },
    refunds: { amount_vnd: 0, count: 0 },
  });
  assert.equal(res.bank_exceptions, 0);
  assert.deepEqual(res.pending_refunds, { count: 0, items: [] });
  assert.deepEqual(res.pending_payments, { count: 0, items: [] });
  assert.deepEqual(res.low_credits, { count: 0, items: [] });
  assert.equal(res.series[0]?.receipts_vnd, 0);
  assert.equal(res.series[0]?.refunds_vnd, 0);

  // Non-billing sections remain visible
  assert.equal(res.lessons_today.count, 1);
  assert.equal(res.overdue_lessons.count, 1);
  assert.equal(res.lessons_summary.completed, 5);
  assert.equal(res.series[0]?.lessons_completed, 5);
  assert.deepEqual(res.admissions, { pending: 3, needs_information: 2 });
  assert.deepEqual(res.visible_sections, {
    billing: false,
    scheduling: true,
    admissions: true,
  });
});

test('F1.1: DashboardService redacts scheduling and admissions metrics when actor lacks those permissions', async () => {
  const perms: AdminPermission[] = ['dashboard.view', 'billing.view'];
  const svc = makeDashboardService(perms);
  const res = await svc.overview(makeAdminActor(perms), {
    from: '2026-10-24',
    to: '2026-10-24',
  });

  // Billing remains visible
  assert.deepEqual(res.receipts, { amount_vnd: 9_600_000, count: 4 });
  assert.deepEqual(res.refunds, { amount_vnd: 1_200_000, count: 1 });
  assert.equal(res.bank_exceptions, 2);
  assert.equal(res.pending_payments.count, 1);
  assert.equal(res.pending_refunds.count, 1);
  assert.equal(res.low_credits.count, 1);
  assert.equal(res.series[0]?.receipts_vnd, 9_600_000);
  assert.equal(res.series[0]?.refunds_vnd, 1_200_000);

  // Scheduling & admissions redacted
  assert.deepEqual(res.lessons_today, { count: 0, items: [] });
  assert.deepEqual(res.overdue_lessons, { count: 0, items: [] });
  assert.deepEqual(res.lessons_summary, { completed: 0, scheduled: 0, no_show: 0, cancelled: 0 });
  assert.equal(res.series[0]?.lessons_completed, 0);
  assert.equal(res.series[0]?.lessons_scheduled, 0);
  assert.equal(res.series[0]?.lessons_no_show, 0);
  assert.deepEqual(res.admissions, { pending: 0, needs_information: 0 });
  assert.deepEqual(res.visible_sections, {
    billing: true,
    scheduling: false,
    admissions: false,
  });
});

test('F1.1: DashboardService preserves all metrics for super_admin', async () => {
  const svc = makeDashboardService(ADMIN_PERMISSIONS);
  const res = await svc.overview(makeAdminActor(ADMIN_PERMISSIONS), {
    from: '2026-10-24',
    to: '2026-10-24',
  });

  assert.equal(res.receipts.amount_vnd, 9_600_000);
  assert.equal(res.lessons_today.count, 1);
  assert.deepEqual(res.admissions, { pending: 3, needs_information: 2 });
  assert.deepEqual(res.visible_sections, {
    billing: true,
    scheduling: true,
    admissions: true,
  });
});

// =============================================================================
// F1.2 — Production AI Fixture Guard + AiSettingsService Enforcement
// =============================================================================

const PROD_ENV_BASE: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://app:secret@db.internal:5432/fluentduo',
  APP_ORIGIN: 'https://fluentduo.example.com',
  CSRF_SECRET: 'prod-csrf-secret-value-at-least-32-chars-long',
  TRUST_PROXY_HOPS: '1',
  BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
  BILLING_WEBHOOK_SECRET: 'a-strong-production-webhook-secret-32-chars-plus',
};

test('F1.2: AppConfig rejects explicit AI_EXECUTION_MODE=fixture in production and defaults unset to disabled', () => {
  assert.throws(
    () =>
      new AppConfig({
        ...PROD_ENV_BASE,
        AI_EXECUTION_MODE: 'fixture',
      }),
    /AI_EXECUTION_MODE/,
  );

  const prodUnset = new AppConfig({ ...PROD_ENV_BASE });
  assert.equal(prodUnset.env.AI_EXECUTION_MODE, 'disabled');

  const prodLive = new AppConfig({
    ...PROD_ENV_BASE,
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_KEY: 'test-provider-api-key-fixture',
  });
  assert.equal(prodLive.env.AI_EXECUTION_MODE, 'live');

  const devDefault = new AppConfig({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
    APP_ORIGIN: 'https://localhost:8443',
    CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
  });
  assert.equal(devDefault.env.AI_EXECUTION_MODE, 'fixture');
});

test('F1.2: .env.example documents full OpenAI chat completions URL for AI_API_URL', () => {
  const envExample = readFileSync('.env.example', 'utf8');
  assert.match(envExample, /AI_API_URL=https:\/\/api\.openai\.com\/v1\/chat\/completions/);
});

function makeFakeAiSettings(
  baseConfig: AppConfig,
  overrides: Partial<ResolvedAiConfig>,
): AiSettingsService {
  const resolved: ResolvedAiConfig = { ...appConfigToResolved(baseConfig), ...overrides };
  return {
    getEffective: async () => resolved,
    getEffectiveSync: () => resolved,
    resolveConsentDefault: async () => resolved.consent_default,
  } as unknown as AiSettingsService;
}

function makeStudentActor(): Actor {
  return {
    id: '44444444-4444-4444-8444-444444444441',
    roles: ['student'],
    permissions: [],
    display_name: 'Student One',
    email: 'student@example.invalid',
    must_change_password: false,
    session_id: '44444444-4444-4444-8444-444444444442',
    csrf_token_hash: '0'.repeat(64),
  };
}

function makeTestAiConfig(): AppConfig {
  return new AppConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/fluentduo_test',
    APP_ORIGIN: 'https://test.example.invalid',
    CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    AI_CONSENT_DEFAULT: 'allowed',
    AI_AUDIO_MODE: 'browser_only',
    AI_LEARNER_DAILY_LIMIT: '25',
    AI_MAX_AUDIO_BYTES: '5242880',
  });
}

function makeConversationHarness(
  settingsOverrides: Partial<ResolvedAiConfig>,
  opts: { consentRow?: { allowed: boolean } | null; sessionsToday?: number } = {},
) {
  const config = makeTestAiConfig();
  const settings = makeFakeAiSettings(config, settingsOverrides);
  const enrollmentId = '55555555-5555-4555-8555-555555555551';
  const student = makeStudentActor();

  const fakeTx = {
    query: async () => ({ rows: [{ mentor_required: false, paid: true }], rowCount: 1 }),
  } as unknown as Transaction;

  const db = {
    transaction: async <T>(work: (tx: Transaction) => Promise<T>) => work(fakeTx),
  } as unknown as Database;

  const idem = {
    lookupReplay: async () => null,
    execute: async (
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _body: unknown,
      work: (tx: Transaction) => Promise<{ status: number; body: unknown }>,
    ) => work(fakeTx),
  } as unknown as Idempotency;

  const repo = {
    countStudentConversationsSince: async () => 0,
  } as unknown as AiConversationRepository;

  const enrollment: EnrollmentPracticeRow = {
    id: enrollmentId,
    student_id: student.id,
    mentor_id: '55555555-5555-4555-8555-555555555552',
    course_id: '55555555-5555-4555-8555-555555555553',
    course_title_snapshot: 'IELTS Core',
    course_code: 'IELTS-1',
    status: 'active',
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    target_description: 'Band 7.0',
  };

  const practiceRepo = {
    findEnrollment: async () => enrollment,
    findAiConsent: async () => opts.consentRow ?? null,
    lockStudentQuotaScope: async () => undefined,
    countStudentSessionsSince: async () => opts.sessionsToday ?? 0,
  } as unknown as AiPracticeRepository;

  // Providers intentionally returns true to prove AiConversationService reads AiSettingsService directly!
  const providers = {
    isEnabled: () => true,
    generateStructuredJson: async ({ fixtureOutput }: { fixtureOutput: () => unknown }) => ({
      provider: 'fixture',
      model: 'fixture-v1',
      data: fixtureOutput(),
    }),
  } as unknown as AiProviderRegistry;

  const service = new (
    AiConversationService as unknown as new (...args: unknown[]) => AiConversationService
  )(
    db,
    config,
    new FixedClock(new Date('2026-11-30T08:00:00.000Z')),
    new Pagination(config),
    idem,
    repo,
    practiceRepo,
    providers,
    undefined,
    undefined,
    settings,
  );

  return { service, student, enrollmentId };
}

test('F1.2: AiConversationService enforces DB AiSettingsService for ai_enabled, consent_default, learner_daily_limit, audio_mode, and max_audio_bytes', async () => {
  // 1. ai_enabled=false override blocks createConversation with 503 AI_DISABLED
  {
    const { service, student, enrollmentId } = makeConversationHarness({ ai_enabled: false });
    await assert.rejects(
      service.createConversation(
        student,
        { enrollment_id: enrollmentId, scenario_kind: 'free_talk', difficulty_band: 'core' },
        randomUUID(),
      ),
      (err: unknown) => err instanceof AppError && err.status === 503 && err.code === 'AI_DISABLED',
    );
  }

  // 2. consent_default='required' override blocks createConversation with 409 AI_CONSENT_REQUIRED
  {
    const { service, student, enrollmentId } = makeConversationHarness(
      { consent_default: 'required' },
      { consentRow: null },
    );
    await assert.rejects(
      service.createConversation(
        student,
        { enrollment_id: enrollmentId, scenario_kind: 'free_talk', difficulty_band: 'core' },
        randomUUID(),
      ),
      (err: unknown) =>
        err instanceof AppError && err.status === 409 && err.code === 'AI_CONSENT_REQUIRED',
    );
  }

  // 3. learner_daily_limit=1 override blocks createConversation with 429 AI_DAILY_LIMIT (env is 25)
  {
    const { service, student, enrollmentId } = makeConversationHarness(
      { learner_daily_limit: 1 },
      { consentRow: { allowed: true }, sessionsToday: 1 },
    );
    await assert.rejects(
      service.createConversation(
        student,
        { enrollment_id: enrollmentId, scenario_kind: 'free_talk', difficulty_band: 'core' },
        randomUUID(),
      ),
      (err: unknown) =>
        err instanceof AppError && err.status === 429 && err.code === 'AI_DAILY_LIMIT',
    );
  }

  // 4. audio_mode='provider_audio' + max_audio_bytes=102400 override (env is browser_only + 5MB)
  //    Should NOT throw AUDIO_UPLOAD_DISABLED; should throw 413 PAYLOAD_TOO_LARGE on a 150KB buffer!
  {
    const { service, student } = makeConversationHarness({
      audio_mode: 'provider_audio',
      max_audio_bytes: 102400,
    });
    await assert.rejects(
      service.sendAudioTurn(
        student,
        '66666666-6666-4666-8666-666666666661',
        {
          buffer: Buffer.alloc(150_000, 1),
          mimeType: 'audio/wav',
          transcriptText: 'Hello world',
        },
        randomUUID(),
      ),
      (err: unknown) =>
        err instanceof AppError && err.status === 413 && err.code === 'PAYLOAD_TOO_LARGE',
    );
  }
});

function makeKanbanHarness(settingsOverrides: Partial<ResolvedAiConfig>) {
  const config = makeTestAiConfig();
  const settings = makeFakeAiSettings(config, settingsOverrides);
  const student = makeStudentActor();
  const enrollmentId = '77777777-7777-4777-8777-777777777771';

  const enrollmentRow = {
    id: enrollmentId,
    student_id: student.id,
    mentor_id: '77777777-7777-4777-8777-777777777772',
    course_id: '77777777-7777-4777-8777-777777777773',
    course_title_snapshot: 'IELTS Core',
    course_code: 'IELTS-1',
    package_units_snapshot: 8,
    agreed_price_vnd: 2400000,
    status: 'active' as const,
    onboarding_policy_snapshot: 'flexible' as const,
    onboarding_status: 'ready' as const,
    target_description: 'Band 7.0',
    version: 1,
    created_at: '2026-10-01T00:00:00.000Z',
  };

  const fakeTx = {
    query: async (sql: string) => {
      if (sql.includes('FROM enrollments')) {
        return { rows: [enrollmentRow], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Transaction;

  const db = {
    transaction: async <T>(work: (tx: Transaction) => Promise<T>) => work(fakeTx),
  } as unknown as Database;

  const repo = {
    findEnrollmentContext: async () => enrollmentRow,
    findPublishedPlanContext: async () => null,
    listRoadmapSourceIdsForEnrollment: async () => [],
    findMissingAssignmentIdsForBackfill: async () => [],
    listCardsForEnrollment: async () => [],
    countArchivedCards: async () => 0,
    findAiConsentAllowed: async (_sql: unknown, _id: string, defaultAllowed: boolean) =>
      defaultAllowed,
  } as unknown as KanbanRepository;

  // Providers intentionally returns true to prove KanbanService reads AiSettingsService directly!
  const providers = {
    isEnabled: () => true,
  } as unknown as AiProviderRegistry;

  const service = new (KanbanService as unknown as new (...args: unknown[]) => KanbanService)(
    db,
    new FixedClock(new Date('2026-11-30T08:00:00.000Z')),
    {} as Idempotency,
    repo,
    config,
    providers,
    undefined,
    settings,
  );

  return { service, student, enrollmentId };
}

test('F1.2: KanbanService enforces DB AiSettingsService for ai_enabled and consent_default', async () => {
  // 1. ai_enabled=false -> getBoard reports ai_disabled & syncAi throws 503 AI_DISABLED
  {
    const { service, student, enrollmentId } = makeKanbanHarness({ ai_enabled: false });
    const board = await service.getBoard(student, enrollmentId);
    assert.equal(board.ai_ready, false);
    assert.equal(board.ai_block_reason, 'ai_disabled');
    await assert.rejects(
      service.syncAi(student, enrollmentId),
      (err: unknown) => err instanceof AppError && err.status === 503 && err.code === 'AI_DISABLED',
    );
  }

  // 2. consent_default='required' -> getBoard reports consent_required & syncAi throws 409 AI_CONSENT_REQUIRED
  {
    const { service, student, enrollmentId } = makeKanbanHarness({ consent_default: 'required' });
    const board = await service.getBoard(student, enrollmentId);
    assert.equal(board.ai_ready, false);
    assert.equal(board.ai_block_reason, 'consent_required');
    await assert.rejects(
      service.syncAi(student, enrollmentId),
      (err: unknown) =>
        err instanceof AppError && err.status === 409 && err.code === 'AI_CONSENT_REQUIRED',
    );
  }
});

// =============================================================================
// F1.3 — Course Visibility Scope & Role-Removal Cleanup
// =============================================================================

test('F1.3: AcademicsService.courses rejects status=inactive/all for non-academics actors and defaults omitted status to active', async () => {
  const capturedInputs: Array<{ status?: string | undefined; limit: number }> = [];
  const repo = {
    courses: async (input: { status?: string | undefined; limit: number }) => {
      capturedInputs.push(input);
      return { items: [], next_cursor: null };
    },
  } as unknown as AcademicsRepository;

  const service = new AcademicsService({} as Database, repo);
  const callCourses = (actor: Actor, input: { limit: number; status?: string }) =>
    (
      service.courses as unknown as (
        actor: Actor,
        input: { limit: number; status?: string },
      ) => Promise<unknown>
    )(actor, input);

  const student = makeStudentActor();
  const teacher: Actor = {
    ...student,
    id: '88888888-8888-4888-8888-888888888881',
    roles: ['teacher'],
  };
  const billingAdmin = makeAdminActor(['dashboard.view', 'billing.view']);
  const academicsAdmin = makeAdminActor(['academics.view']);

  for (const restricted of [student, teacher, billingAdmin]) {
    await assert.rejects(
      async () => callCourses(restricted, { limit: 20, status: 'inactive' }),
      (err: unknown) => err instanceof AppError && err.status === 403 && err.code === 'FORBIDDEN',
    );
    await assert.rejects(
      async () => callCourses(restricted, { limit: 20, status: 'all' }),
      (err: unknown) => err instanceof AppError && err.status === 403 && err.code === 'FORBIDDEN',
    );
  }

  capturedInputs.length = 0;
  await callCourses(student, { limit: 20 });
  assert.equal(capturedInputs[0]?.status, 'active');

  capturedInputs.length = 0;
  await callCourses(academicsAdmin, { limit: 20, status: 'inactive' });
  await callCourses(academicsAdmin, { limit: 20 });
  assert.equal(capturedInputs[0]?.status, 'inactive');
  assert.equal(capturedInputs[1]?.status, undefined);
});

test('F1.3: UserService.updateRoles cancels future scheduled lessons and deletes unbooked future availabilities when teacher/student role is removed', async () => {
  const targetUserId = '99999999-9999-4999-8999-999999999991';
  const lessonId = '99999999-9999-4999-8999-999999999992';
  const enrollmentId = '99999999-9999-4999-8999-999999999993';
  const bookedAvailabilityId = '99999999-9999-4999-8999-999999999994';
  const unbookedAvailabilityId = '99999999-9999-4999-8999-999999999995';

  async function runRoleRemoval(nextRoles: Array<'teacher' | 'student'>) {
    const queries: Array<{ sql: string; params: readonly unknown[] }> = [];
    const fakeTx = {
      query: async (sql: string, params: readonly unknown[] = []) => {
        queries.push({ sql, params });
        if (sql.includes('FROM lesson_details') && sql.includes('SELECT enrollment_id')) {
          return {
            rows: [{ enrollment_id: enrollmentId, availability_id: bookedAvailabilityId }],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM lessons l JOIN lesson_details d')) {
          return {
            rows: [{ id: lessonId, enrollment_id: enrollmentId, version: 1 }],
            rowCount: 1,
          };
        }
        if (sql.includes('SELECT id FROM teacher_availabilities') && sql.includes('NOT EXISTS')) {
          return { rows: [{ id: unbookedAvailabilityId }], rowCount: 1 };
        }
        if (sql.includes('DELETE FROM teacher_availabilities')) {
          return { rows: [{ id: unbookedAvailabilityId }], rowCount: 1 };
        }
        if (sql.includes('FROM credit_entries')) {
          return { rows: [{ available: 1, reserved: 1 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
    } as unknown as Transaction;

    const db = {
      transaction: async <T>(work: (tx: Transaction) => Promise<T>) => work(fakeTx),
    } as unknown as Database;

    const lockedUser = {
      id: targetUserId,
      email: 'dual@example.invalid',
      display_name: 'Dual Role',
      roles: ['teacher', 'student'] as Array<'teacher' | 'student'>,
      admin_roles: [],
      permissions: [] as AdminPermission[],
      status: 'active' as const,
      must_change_password: false,
      version: 1,
      created_at: new Date('2026-10-01T00:00:00.000Z'),
    };

    const usersRepo = {
      lock: async () => lockedUser,
      replaceRoles: async () => undefined,
      find: async () => ({ ...lockedUser, roles: nextRoles, version: 2 }),
      hasOtherActiveSuperAdmin: async () => true,
    } as unknown as UserRepository;

    const service = new UserService(
      db,
      usersRepo,
      {} as SessionRepository,
      new PasswordHasher(),
      new FixedClock(new Date('2026-10-24T05:00:00.000Z')),
      new Pagination(makeTestAiConfig()),
      {} as RbacRepository,
    );

    const admin = makeAdminActor(ADMIN_PERMISSIONS);
    await service.updateRoles(admin, targetUserId, {
      version: 1,
      roles: nextRoles,
      reason: 'Role transition cleanup test',
    });
    return queries;
  }

  // Case 1: Removing 'teacher' (keeping 'student') cancels teacher lessons & deletes future unbooked availabilities
  const teacherRemovedQueries = await runRoleRemoval(['student']);
  assert.ok(
    teacherRemovedQueries.some(
      (q) => q.sql.includes("UPDATE lessons SET status='cancelled'") && q.params.includes(lessonId),
    ),
    'Expected future scheduled teacher lesson to be cancelled',
  );
  assert.ok(
    teacherRemovedQueries.some(
      (q) =>
        q.sql.includes('FROM lesson_details') &&
        q.sql.includes('teacher_id=$1') &&
        !q.sql.includes('student_id=$1'),
    ),
    'Expected lesson lookup to target only teacher_id when only teacher role is removed',
  );
  assert.ok(
    teacherRemovedQueries.some((q) => q.sql.includes('DELETE FROM teacher_availabilities')),
    'Expected future unbooked teacher_availabilities to be deleted when teacher role is removed',
  );

  // Case 2: Removing 'student' (keeping 'teacher') cancels student lessons & does NOT delete availabilities
  const studentRemovedQueries = await runRoleRemoval(['teacher']);
  assert.ok(
    studentRemovedQueries.some(
      (q) => q.sql.includes("UPDATE lessons SET status='cancelled'") && q.params.includes(lessonId),
    ),
    'Expected future scheduled student lesson to be cancelled',
  );
  assert.ok(
    studentRemovedQueries.some(
      (q) =>
        q.sql.includes('FROM lesson_details') &&
        q.sql.includes('student_id=$1') &&
        !q.sql.includes('teacher_id=$1'),
    ),
    'Expected lesson lookup to target only student_id when only student role is removed',
  );
  assert.equal(
    studentRemovedQueries.some((q) => q.sql.includes('DELETE FROM teacher_availabilities')),
    false,
    'Should not delete teacher_availabilities when teacher role is retained',
  );
});
