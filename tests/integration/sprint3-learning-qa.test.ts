import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { objectBody, testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function seedEnrollmentAndLesson(baseIso: string, lessonStartIso: string) {
  ctx.clock.instant = new Date(baseIso);
  const admin = await ctx.actor('admin');
  const student = await ctx.actor('student');
  const mentor = await ctx.actor('teacher');
  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: `S3-${randomUUID().slice(0, 8)}`,
    title: 'Sprint 3 Learning QA Course',
    package_units: 10,
    price_vnd: 1_000_000,
    onboarding_policy: 'flexible',
  });
  const enrollment = await academics.createEnrollment(admin, {
    student_id: student.id,
    mentor_id: mentor.id,
    course_id: course.id,
  });
  const billing = ctx.app.get(BillingService);
  const payment = await billing.create(
    admin,
    {
      enrollment_id: enrollment.id,
      amount_vnd: 1_000_000,
      credit_units: 10,
      method: 'cash',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(payment.body),
    { version: 1, reason: 'Confirmed' },
    'confirm',
    randomUUID(),
  );
  const a = await ctx.client(admin);
  const s = await ctx.client(student);
  const m = await ctx.client(mentor);

  const lessonEndIso = new Date(Date.parse(lessonStartIso) + 3_600_000).toISOString();
  const avail = await ctx.app.get(AvailabilityService).create(mentor, {
    teacher_id: mentor.id,
    starts_at: lessonStartIso,
    ends_at: lessonEndIso,
  });
  const booked = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollment.id,
      availability_id: avail.id,
      starts_at: lessonStartIso,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  const lessonId = valueId(booked.body);
  return { admin, student, mentor, a, s, m, enrollment, lessonId };
}

test('F3.1: editing lesson notes preserves item UUIDs, avoids FSRS card duplication, and syncs cards on write-path', async () => {
  const f = await seedEnrollmentAndLesson('2026-10-25T00:00:00Z', '2026-10-26T08:00:00Z');

  // Initial note save with 2 error items and 2 takeaways
  const put1 = await f.m.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
    summary: 'Initial lesson summary',
    strengths: 'Good fluency',
    improvements: 'Past tense verbs',
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'I go yesterday',
        corrected_expression: 'I went yesterday',
        explanation: 'Use past simple',
      },
      {
        category: 'pronunciation',
        learner_expression: 'wery nice',
        corrected_expression: 'very nice',
        explanation: 'Practice /v/',
      },
    ],
    takeaways: [
      { phrase: 'circle back', usage_note: 'Revisit a topic later' },
      { phrase: 'touch base', usage_note: 'Check in briefly' },
    ],
    version: 0,
  });
  assert.equal(put1.status, 200, JSON.stringify(put1.body));
  const note1 = put1.body as {
    version: number;
    error_items: Array<{ id: string; sequence_no: number }>;
    takeaways: Array<{ id: string; sequence_no: number }>;
  };
  assert.equal(note1.error_items.length, 2);
  assert.equal(note1.takeaways.length, 2);
  const err1Id = note1.error_items[0]?.id;
  const err2Id = note1.error_items[1]?.id;
  const take1Id = note1.takeaways[0]?.id;
  const take2Id = note1.takeaways[1]?.id;
  assert.ok(err1Id && err2Id && take1Id && take2Id);

  // Write-path sync: ai_practice_review_cards rows must exist IMMEDIATELY without calling GET /ai-practice/review-cards!
  const cardsAfterPut1 = await ctx.fixtures.query<{
    id: string;
    source_type: string;
    source_id: string;
  }>(
    `SELECT id, source_type, source_id FROM ai_practice_review_cards WHERE enrollment_id=$1 ORDER BY source_type, source_id`,
    [f.enrollment.id],
  );
  assert.equal(
    cardsAfterPut1.rows.length,
    4,
    `Expected 4 synced review cards immediately after note put, got ${cardsAfterPut1.rows.length}`,
  );

  // Dashboard teaching-context due_review_count must also be fresh immediately (4)
  const tcRes = await f.m.request('GET', `/api/v1/enrollments/${f.enrollment.id}/teaching-context`);
  assert.equal(tcRes.status, 200);
  const tcBody = tcRes.body as { recent_practice_summary: { due_review_count: number } };
  assert.equal(tcBody.recent_practice_summary.due_review_count, 4);

  // Edit summary + fix typo in item 1 + trim item 2 (1 error item, 1 takeaway remaining)
  const put2 = await f.m.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
    summary: 'Edited summary fixing typo',
    strengths: 'Great fluency',
    improvements: 'Past tense verbs',
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'I go yesterday',
        corrected_expression: 'I went yesterday.',
        explanation: 'Use past simple tense',
      },
    ],
    takeaways: [{ phrase: 'circle back', usage_note: 'Revisit a topic later in meetings' }],
    version: note1.version,
  });
  assert.equal(put2.status, 200, JSON.stringify(put2.body));
  const note2 = put2.body as {
    version: number;
    error_items: Array<{ id: string; sequence_no: number }>;
    takeaways: Array<{ id: string; sequence_no: number }>;
  };
  assert.equal(note2.error_items.length, 1);
  assert.equal(note2.takeaways.length, 1);
  // Existing sequence_no=1 items MUST keep their exact original UUIDs!
  assert.equal(note2.error_items[0]?.id, err1Id, 'error_items[0].id must be preserved on edit');
  assert.equal(note2.takeaways[0]?.id, take1Id, 'takeaways[0].id must be preserved on edit');

  // Calling GET /ai-practice/review-cards must NOT duplicate cards for preserved items
  const listRes = await f.s.request(
    'GET',
    `/api/v1/ai-practice/review-cards?enrollment_id=${f.enrollment.id}`,
  );
  assert.equal(listRes.status, 200, JSON.stringify(listRes.body));
  const cardsAfterEdit = await ctx.fixtures.query<{
    id: string;
    source_type: string;
    source_id: string;
  }>(`SELECT id, source_type, source_id FROM ai_practice_review_cards WHERE enrollment_id=$1`, [
    f.enrollment.id,
  ]);
  // Still 4 total cards (no duplicate created for sequence_no=1 error or takeaway!)
  assert.equal(cardsAfterEdit.rows.length, 4);
  assert.equal(
    cardsAfterEdit.rows.filter((r) => r.source_id === err1Id).length,
    1,
    'Preserved error item must have exactly 1 FSRS card',
  );
  assert.equal(
    cardsAfterEdit.rows.filter((r) => r.source_id === take1Id).length,
    1,
    'Preserved takeaway must have exactly 1 FSRS card',
  );

  // Adding a new sequence_no=2 item gets a fresh UUID and syncs as a 5th card
  const put3 = await f.m.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
    summary: 'Added second error item',
    strengths: 'Great fluency',
    improvements: 'Past tense verbs',
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'I go yesterday',
        corrected_expression: 'I went yesterday.',
        explanation: 'Use past simple tense',
      },
      {
        category: 'vocabulary',
        learner_expression: 'do a mistake',
        corrected_expression: 'make a mistake',
        explanation: 'Collocation',
      },
    ],
    takeaways: [{ phrase: 'circle back', usage_note: 'Revisit a topic later in meetings' }],
    version: note2.version,
  });
  assert.equal(put3.status, 200);
  const note3 = objectBody(put3.body) as {
    error_items: Array<{ id: string }>;
  };
  assert.equal(note3.error_items[0]?.id, err1Id);
  assert.notEqual(note3.error_items[1]?.id, err2Id);
  const cardsAfterPut3 = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM ai_practice_review_cards WHERE enrollment_id=$1`,
    [f.enrollment.id],
  );
  assert.equal(cardsAfterPut3.rows.length, 5);
});
