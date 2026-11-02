import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { learningPathFixture } from './learning-path-fixture';
import { valueId, valueVersion } from './test-app';

type LearningFixture = Awaited<ReturnType<typeof learningPathFixture>>;
const HOUR_MS = 60 * 60 * 1000;
const key = () => ({ 'Idempotency-Key': randomUUID() });

export function moveJournalClock(f: Pick<LearningFixture, 'ctx'>, instant: Date): void {
  f.ctx.clock.instant = new Date(instant);
}

export async function bookJournalLesson(
  f: LearningFixture,
  teacherId: string,
  teacherClient: LearningFixture['m'],
  startsAt: Date,
) {
  const endsAt = new Date(startsAt.getTime() + HOUR_MS);
  const availability = await teacherClient.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherId,
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
  });
  assert.equal(availability.status, 201, JSON.stringify(availability.body));
  const booked = await f.s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: f.enrollmentId,
      availability_id: valueId(availability.body),
      starts_at: startsAt.toISOString(),
    },
    key(),
  );
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  return { id: valueId(booked.body), startsAt, endsAt, version: valueVersion(booked.body) };
}

export async function lessonJournalFixture() {
  const f = await learningPathFixture();
  try {
    const base = f.ctx.clock.now();
    const atHour = (hours: number) => new Date(base.getTime() + hours * HOUR_MS);
    const payment = await f.a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: f.enrollmentId,
        amount_vnd: 1200000,
        credit_units: 12,
        method: 'bank_transfer',
        reference: randomUUID(),
      },
      key(),
    );
    assert.equal(payment.status, 201, JSON.stringify(payment.body));
    const confirmed = await f.a.request(
      'POST',
      `/api/v1/payment-records/${valueId(payment.body)}/confirmations`,
      {
        version: valueVersion(payment.body),
        reason: 'Dedicated lesson journal fixture receipt',
      },
      key(),
    );
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    // Book a historical class using the injected clock; all writes still use the real APIs.
    moveJournalClock(f, atHour(-48));
    const completedLesson = await bookJournalLesson(f, f.mentor.id, f.m, atHour(-45));
    moveJournalClock(f, base);
    const futureLesson = await bookJournalLesson(f, f.mentor.id, f.m, atHour(24));
    const substituteLesson = await bookJournalLesson(f, f.other.id, f.o, atHour(26));
    // Finish the historical class at real now, then refresh through normal login.
    const m = await f.ctx.client(f.mentor);
    const completed = await m.request(
      'POST',
      `/api/v1/lessons/${completedLesson.id}/completions`,
      {
        version: completedLesson.version,
        attendance: 'attended',
        summary: 'Practised explaining a past project; the learner needs help with the past form.',
      },
      key(),
    );
    assert.equal(completed.status, 200, JSON.stringify(completed.body));
    const s = await f.ctx.client(f.student);
    const a = await f.ctx.client(f.admin);
    const o = await f.ctx.client(f.other);
    const b = await f.ctx.client(f.studentB);
    const outsiderTeacher = await f.ctx.actor('teacher');
    const outsider = await f.ctx.client(outsiderTeacher);
    const note = await s.request('GET', `/api/v1/lessons/${completedLesson.id}/notes`);
    assert.equal(note.status, 200, JSON.stringify(note.body));
    const noteVersion = valueVersion(note.body);
    const error = await m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/learning-errors`,
      {
        source_kind: 'lesson',
        source_id: completedLesson.id,
        source_version: noteVersion,
        competency_code: f.code,
        excerpt: 'I builded a project',
        correction: 'I built a project',
        content_id: f.guided,
      },
      key(),
    );
    assert.equal(error.status, 201, JSON.stringify(error.body));
    const errorId = valueId(error.body);
    const errors = await m.request(
      'GET',
      `/api/v1/enrollments/${f.enrollmentId}/learning-errors?limit=20`,
    );
    assert.equal(errors.status, 200);
    const errorVersion = z
      .object({ items: z.array(z.object({ id: z.uuid(), version: z.number() })) })
      .parse(errors.body)
      .items.find((row) => row.id === errorId)?.version;
    assert.ok(errorVersion);
    const assignment = await m.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      lesson_id: futureLesson.id,
      title: 'Prepare an explanation of the past project',
      instructions: 'Write a short explanation before class.',
      due_at: new Date(f.ctx.clock.now().getTime() + 24 * HOUR_MS).toISOString(),
    });
    assert.equal(assignment.status, 201, JSON.stringify(assignment.body));
    const substituteAssignment = await o.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      lesson_id: substituteLesson.id,
      title: 'Question for the substitute teacher lesson',
      instructions: 'Describe the difficulty to discuss in this lesson.',
      due_at: new Date(f.ctx.clock.now().getTime() + 24 * HOUR_MS).toISOString(),
    });
    assert.equal(substituteAssignment.status, 201, JSON.stringify(substituteAssignment.body));
    const plans = await m.request(
      'GET',
      `/api/v1/enrollments/${f.enrollmentId}/learning-plans?status=published`,
    );
    assert.equal(plans.status, 200);
    const planVersion = z
      .array(z.object({ id: z.uuid(), version: z.number() }))
      .parse(plans.body)
      .find((row) => row.id === f.p.id)?.version;
    assert.ok(planVersion);
    return {
      ...f,
      m,
      s,
      a,
      o,
      b,
      outsiderTeacher,
      outsider,
      futureLessonId: futureLesson.id,
      completedLessonId: completedLesson.id,
      substituteLessonId: substituteLesson.id,
      futureLesson,
      completedLesson,
      substituteLesson,
      errorId,
      errorVersion,
      noteVersion,
      planVersion,
      assignmentId: valueId(assignment.body),
      assignmentVersion: valueVersion(assignment.body),
      substituteAssignmentId: valueId(substituteAssignment.body),
      substituteAssignmentVersion: valueVersion(substituteAssignment.body),
    };
  } catch (error) {
    await f.ctx.close();
    throw error;
  }
}
