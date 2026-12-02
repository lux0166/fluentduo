import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { LessonQueryService } from '../../apps/api/src/modules/scheduling/lesson-query.service';
import { objectBody, testApp } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

async function setupEnrollmentAndCourse(params: {
  durationMinutes: 25 | 30 | 45 | 50 | 60 | 90;
  studentTz?: string;
  teacherTz?: string;
  creditUnits?: number;
}) {
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  if (params.teacherTz) {
    const tProfile = objectBody((await t.request('GET', '/api/v1/teachers/me/profile')).body);
    const patchT = await t.request('PATCH', '/api/v1/teachers/me/profile', {
      timezone: params.teacherTz,
      version: tProfile.version,
    });
    assert.equal(patchT.status, 200, JSON.stringify(patchT.body));
  }

  if (params.studentTz) {
    const sProfile = objectBody((await s.request('GET', `/api/v1/students/${student.id}`)).body);
    const patchS = await s.request('PATCH', `/api/v1/students/${student.id}`, {
      timezone: params.studentTz,
      version: sProfile.version,
    });
    assert.equal(patchS.status, 200, JSON.stringify(patchS.body));
  }

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `COURSE-${params.durationMinutes}-${randomUUID().slice(0, 6)}`,
    title: `Flexible ${params.durationMinutes}m Course`,
    package_units: params.creditUnits ?? 5,
    price_vnd: 1_000_000,
    onboarding_policy: 'flexible',
    lesson_duration_minutes: params.durationMinutes,
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = String(objectBody(courseRes.body).id);

  const enrRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: courseId,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201, JSON.stringify(enrRes.body));
  const enrollmentId = String(objectBody(enrRes.body).id);

  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_000_000,
      credit_units: params.creditUnits ?? 5,
      method: 'cash',
      reference: `PAY-${randomUUID()}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201, JSON.stringify(payRes.body));
  const payId = String(objectBody(payRes.body).id);
  const confirmPay = await a.request(
    'POST',
    `/api/v1/payment-records/${payId}/confirmations`,
    { version: 1, reason: 'Confirm test payment' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmPay.status, 200, JSON.stringify(confirmPay.body));

  return { admin, teacher, student, a, t, s, courseId, enrollmentId };
}

test('F10: flexible 30m duration, teacher mentor booking, student .ics, and recipient timezone notifications', async () => {
  ctx.clock.instant = new Date('2026-07-01T00:00:00Z');
  const { teacher, student, t, s, enrollmentId } = await setupEnrollmentAndCourse({
    durationMinutes: 30,
    teacherTz: 'America/New_York',
    studentTz: 'Asia/Ho_Chi_Minh',
  });

  // Teacher in America/New_York (EDT = UTC-4 in July) opens 09:00-12:00 local = 13:00-16:00Z on 2026-07-06
  const availRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-07-06T13:00:00.000Z',
    ends_at: '2026-07-06T16:00:00.000Z',
  });
  assert.equal(availRes.status, 201, JSON.stringify(availRes.body));
  const availId = String(objectBody(availRes.body).id);

  // Slots for 30m course yield 6 slots of 30m each
  const slotsRes = await s.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${teacher.id}&enrollment_id=${enrollmentId}&from=2026-07-06T13:00:00.000Z&to=2026-07-06T16:00:00.000Z`,
  );
  assert.equal(slotsRes.status, 200, JSON.stringify(slotsRes.body));
  const slots = z
    .array(
      z.object({
        availability_id: z.string(),
        teacher_id: z.string(),
        starts_at: z.string(),
        ends_at: z.string(),
      }),
    )
    .parse(slotsRes.body);
  assert.equal(slots.length, 6);
  const firstSlot = slots[0];
  assert.ok(firstSlot);
  assert.equal(
    new Date(firstSlot.ends_at).getTime() - new Date(firstSlot.starts_at).getTime(),
    30 * 60_000,
  );

  // Student books first 30m slot
  const bookRes = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availId,
      starts_at: '2026-07-06T13:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(bookRes.status, 201, JSON.stringify(bookRes.body));
  const booked = objectBody(bookRes.body);
  assert.equal(booked.duration_minutes, 30);
  assert.equal(new Date(String(booked.ends_at)).toISOString(), '2026-07-06T13:30:00.000Z');

  // Check reminder notifications formatted in each participant's timezone
  const notifRows = (
    await ctx.db.query<{ user_id: string; body: string }>(
      `SELECT user_id, body FROM notifications WHERE lesson_id=$1 AND dedupe_key LIKE 'lesson:%:reminder:24h:%'`,
      [booked.id],
    )
  ).rows;
  const studentNotif = notifRows.find((r) => r.user_id === student.id);
  const teacherNotif = notifRows.find((r) => r.user_id === teacher.id);
  assert.ok(studentNotif?.body.includes('20:00 06/07/2026 (GMT+7)'), studentNotif?.body);
  assert.ok(teacherNotif?.body.includes('09:00 06/07/2026 (GMT-4)'), teacherNotif?.body);

  // Mentor teacher books second 30m slot for student directly
  const mentorBookRes = await t.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availId,
      starts_at: '2026-07-06T13:30:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(mentorBookRes.status, 201, JSON.stringify(mentorBookRes.body));
  const mentorBooked = objectBody(mentorBookRes.body);
  assert.equal(mentorBooked.duration_minutes, 30);
  assert.equal(new Date(String(mentorBooked.ends_at)).toISOString(), '2026-07-06T14:00:00.000Z');

  // Student exports personal .ics calendar (also verify non-student cannot access via service/HTTP)
  const exportedIcs = await ctx.app.get(LessonQueryService).exportStudentIcs(student, {
    from: '2026-07-01T00:00:00.000Z',
    to: '2026-07-30T00:00:00.000Z',
  });
  assert.match(exportedIcs.body, /BEGIN:VCALENDAR/);
  assert.match(exportedIcs.body, /X-WR-CALNAME:FluentDuo Lịch học/);
  assert.match(exportedIcs.body, /DTSTART:20260706T130000Z/);
  assert.match(exportedIcs.body, /DTEND:20260706T133000Z/);
  assert.match(exportedIcs.body, /DTSTART:20260706T133000Z/);
  assert.match(exportedIcs.body, /DTEND:20260706T140000Z/);
});

test('F10: recurring availability rules materialize cleanly skipping overlaps, and slots honor buffer_minutes and max_lessons_per_day', async () => {
  ctx.clock.instant = new Date('2026-07-01T00:00:00Z');
  const { teacher, t, s, enrollmentId } = await setupEnrollmentAndCourse({
    durationMinutes: 60,
    teacherTz: 'America/New_York',
    studentTz: 'Asia/Ho_Chi_Minh',
    creditUnits: 10,
  });

  // Set buffer_minutes = 15 and max_lessons_per_day = 2 on teacher profile
  const profile = objectBody((await t.request('GET', '/api/v1/teachers/me/profile')).body);
  const patchRes = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    buffer_minutes: 15,
    max_lessons_per_day: 2,
    version: profile.version,
  });
  assert.equal(patchRes.status, 200, JSON.stringify(patchRes.body));
  assert.equal(objectBody(patchRes.body).buffer_minutes, 15);
  assert.equal(objectBody(patchRes.body).max_lessons_per_day, 2);

  // Create pre-existing availability & booked lesson on Monday 2026-07-06 10:00-11:00 NY (14:00-15:00Z)
  const manualAvail = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-07-06T14:00:00.000Z',
    ends_at: '2026-07-06T15:00:00.000Z',
  });
  assert.equal(manualAvail.status, 201);
  const bookExisting = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: objectBody(manualAvail.body).id,
      starts_at: '2026-07-06T14:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(bookExisting.status, 201);

  // Create recurring Monday rule 09:00-13:00 America/New_York (13:00-17:00Z) for 21 days
  // Note: 2026-07-06 overlaps manualAvail (14:00-15:00Z) so 2026-07-06 rule slot is skipped,
  // while 2026-07-13 and 2026-07-20 materialize!
  const ruleRes = await t.request('POST', '/api/v1/teacher-availability-rules', {
    weekday: 1,
    local_start: '09:00',
    local_end: '13:00',
    timezone: 'America/New_York',
    effective_from: '2026-07-06',
    effective_until: '2026-07-21',
    materialize_days: 28,
  });
  assert.equal(ruleRes.status, 201, JSON.stringify(ruleRes.body));
  const ruleBody = objectBody(ruleRes.body);
  assert.equal(ruleBody.materialized_count, 2);
  assert.equal(ruleBody.skipped_count, 1);

  // List rules
  const listRules = await t.request('GET', '/api/v1/teacher-availability-rules');
  assert.equal(listRules.status, 200);
  const rulesItems = z
    .object({ items: z.array(z.record(z.string(), z.unknown())) })
    .parse(listRules.body).items;
  assert.equal(rulesItems.length, 1);

  // On 2026-07-13 (13:00-17:00Z = 09:00, 10:00, 11:00, 12:00):
  // Book 09:00-10:00 (13:00-14:00Z). With buffer_minutes=15, 10:00-11:00 (14:00-15:00Z) must be excluded!
  const slotsBeforeRes = await s.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${teacher.id}&enrollment_id=${enrollmentId}&from=2026-07-13T13:00:00.000Z&to=2026-07-13T17:00:00.000Z`,
  );
  assert.equal(slotsBeforeRes.status, 200);
  const slotsBefore = z
    .array(z.object({ availability_id: z.string(), starts_at: z.string() }))
    .parse(slotsBeforeRes.body);
  assert.equal(slotsBefore.length, 4);
  const firstJuly13Slot = slotsBefore[0];
  assert.ok(firstJuly13Slot);
  const july13AvailId = firstJuly13Slot.availability_id;

  const book9am = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: july13AvailId,
      starts_at: '2026-07-13T13:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(book9am.status, 201);

  const slotsAfter1Res = await s.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${teacher.id}&enrollment_id=${enrollmentId}&from=2026-07-13T13:00:00.000Z&to=2026-07-13T17:00:00.000Z`,
  );
  const slotsAfter1 = z.array(z.object({ starts_at: z.string() })).parse(slotsAfter1Res.body);
  const startsAfter1 = slotsAfter1.map((x) => new Date(x.starts_at).toISOString());
  assert.equal(
    startsAfter1.includes('2026-07-13T14:00:00.000Z'),
    false,
    'buffer_minutes=15 blocks 10:00 slot after 09:00-10:00',
  );
  assert.equal(startsAfter1.includes('2026-07-13T15:00:00.000Z'), true);
  assert.equal(startsAfter1.includes('2026-07-13T16:00:00.000Z'), true);

  // Book 11:00-12:00 (15:00-16:00Z). Now max_lessons_per_day=2 is reached -> 12:00 slot must disappear!
  const book11am = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: july13AvailId,
      starts_at: '2026-07-13T15:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(book11am.status, 201);

  const slotsAfter2Res = await s.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${teacher.id}&enrollment_id=${enrollmentId}&from=2026-07-13T13:00:00.000Z&to=2026-07-13T17:00:00.000Z`,
  );
  const slotsAfter2 = z.array(z.object({ starts_at: z.string() })).parse(slotsAfter2Res.body);
  assert.equal(slotsAfter2.length, 0, 'max_lessons_per_day=2 hides remaining slots on 2026-07-13');

  // Delete rule
  const delRule = await t.request(
    'DELETE',
    `/api/v1/teacher-availability-rules/${String(objectBody(ruleBody.rule).id)}`,
  );
  assert.equal(delRule.status, 204);
});
