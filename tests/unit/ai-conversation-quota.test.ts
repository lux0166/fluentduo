import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { AiConversationService } from '../../apps/api/src/modules/ai/application/ai-conversation.service';
import type { AiConversationRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-conversation.repository';
import type {
  AiPracticeRepository,
  EnrollmentPracticeRow,
} from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import type { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, Transaction } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const MENTOR_ID = '22222222-2222-4222-8222-222222222222';
const ENROLLMENT_ID = '33333333-3333-4333-8333-333333333333';

function makeStudentActor(): Actor {
  return {
    id: STUDENT_ID,
    roles: ['student'],
    permissions: [],
    display_name: 'Student One',
    email: 'student@example.invalid',
    must_change_password: false,
    session_id: '44444444-4444-4444-8444-444444444444',
    csrf_token_hash: '0'.repeat(64),
  };
}

function makeConfig(): AppConfig {
  return new AppConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/fluentduo_test',
    APP_ORIGIN: 'https://test.example.invalid',
    CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    AI_CONSENT_DEFAULT: 'allowed',
    AI_LEARNER_DAILY_LIMIT: '3',
  });
}

function makeEnrollment(): EnrollmentPracticeRow {
  return {
    id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    mentor_id: MENTOR_ID,
    course_id: '55555555-5555-4555-8555-555555555555',
    course_title_snapshot: 'IELTS Intensive',
    course_code: 'IELTS-1',
    status: 'active',
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    target_description: 'Band 7.0',
  };
}

function makeFakeTx(): Transaction {
  return {
    query: async () => ({ rows: [{ mentor_required: false, paid: true }], rowCount: 1 }),
  } as unknown as Transaction;
}

class FixedClock extends Clock {
  override now(): Date {
    return new Date('2026-11-30T08:00:00.000Z');
  }
}

function createServiceHarness(counts: Array<{ sessions: number; conversations: number }>) {
  let callIndex = 0;
  const fakeTx = makeFakeTx();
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
    countStudentConversationsSince: async () => {
      const entry = counts[Math.min(callIndex, counts.length - 1)] ?? {
        sessions: 0,
        conversations: 0,
      };
      callIndex += 1;
      return entry.conversations;
    },
  } as unknown as AiConversationRepository;

  const practiceRepo = {
    findEnrollment: async () => makeEnrollment(),
    findAiConsent: async () => ({ allowed: true }),
    lockStudentQuotaScope: async () => undefined,
    countStudentSessionsSince: async () => {
      const entry = counts[Math.min(callIndex, counts.length - 1)] ?? {
        sessions: 0,
        conversations: 0,
      };
      return entry.sessions;
    },
  } as unknown as AiPracticeRepository;

  const providers = {
    isEnabled: () => true,
    generateStructuredJson: async ({ fixtureOutput }: { fixtureOutput: () => unknown }) => ({
      provider: 'fixture',
      model: 'fixture-v1',
      data: fixtureOutput(),
    }),
  } as unknown as AiProviderRegistry;

  const config = makeConfig();
  return new AiConversationService(
    db,
    config,
    new FixedClock(),
    new Pagination(config),
    idem,
    repo,
    practiceRepo,
    providers,
  );
}

test('AiConversationService.createConversation throws AppError(429, AI_DAILY_LIMIT) in preflight when daily limit reached', async () => {
  const service = createServiceHarness([{ sessions: 2, conversations: 1 }]);
  await assert.rejects(
    service.createConversation(
      makeStudentActor(),
      {
        enrollment_id: ENROLLMENT_ID,
        scenario_kind: 'free_talk',
        difficulty_band: 'core',
      },
      randomUUID(),
    ),
    (error: unknown) =>
      error instanceof AppError && error.status === 429 && error.code === 'AI_DAILY_LIMIT',
  );
});

test('AiConversationService.createConversation throws AppError(429, AI_DAILY_LIMIT) under transactional lock when concurrent request fills daily limit', async () => {
  const service = createServiceHarness([
    { sessions: 1, conversations: 1 },
    { sessions: 2, conversations: 1 },
  ]);
  await assert.rejects(
    service.createConversation(
      makeStudentActor(),
      {
        enrollment_id: ENROLLMENT_ID,
        scenario_kind: 'free_talk',
        difficulty_band: 'core',
      },
      randomUUID(),
    ),
    (error: unknown) =>
      error instanceof AppError && error.status === 429 && error.code === 'AI_DAILY_LIMIT',
  );
});
