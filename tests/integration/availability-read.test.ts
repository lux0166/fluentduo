import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody } from '../helpers/test-app';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});
const rowSchema = z
  .object({
    id: z.uuid(),
    teacher_id: z.uuid(),
    starts_at: z.string(),
    ends_at: z.string(),
    version: z.number(),
  })
  .strict();
const pageSchema = z
  .object({ items: z.array(rowSchema), next_cursor: z.string().nullable() })
  .strict();
const query = '?from=2026-10-25T00:00:00Z&to=2026-10-26T00:00:00Z';

test('availability read returns the original booked interval and enforces teacher/admin ownership', async () => {
  const teacher = await ctx.actor('teacher'),
    other = await ctx.actor('teacher'),
    student = await ctx.actor('student'),
    admin = await ctx.actor('admin');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );
  const row = await ctx.app.get(AvailabilityService).create(teacher, {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T09:00:00Z',
  });
  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Availability read fixture',
    package_units: 1,
    price_vnd: 100000,
  });
  const enrollment = await academics.createEnrollment(admin, {
    student_id: student.id,
    course_id: course.id,
    mentor_id: other.id,
  });
  const billing = ctx.app.get(BillingService);
  const payment = await billing.create(
    admin,
    {
      enrollment_id: enrollment.id,
      amount_vnd: 100000,
      credit_units: 1,
      method: 'cash',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    String(objectBody(payment.body).id),
    { version: 1, reason: 'Received payment' },
    'confirm',
    randomUUID(),
  );
  await ctx.app
    .get(BookingService)
    .book(
      student,
      { enrollment_id: enrollment.id, availability_id: row.id, starts_at: '2026-10-25T08:00:00Z' },
      randomUUID(),
    );
  const own = await ctx.client(teacher),
    outsider = await ctx.client(other),
    learner = await ctx.client(student),
    administrator = await ctx.client(admin);
  const response = await own.request('GET', '/api/v1/teacher-availabilities' + query);
  assert.equal(response.status, 200);
  const page = pageSchema.parse(response.body);
  const detail = await own.request('GET', '/api/v1/teacher-availabilities/' + row.id);
  assert.equal(detail.status, 200);
  assert.deepEqual(rowSchema.parse(detail.body), page.items[0]);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0]?.id, row.id);
  assert.equal(page.items[0]?.version, 1);
  assert.equal(page.items[0]?.starts_at, '2026-10-25T08:00:00.000000Z');
  assert.equal(page.items[0]?.ends_at, '2026-10-25T09:00:00.000000Z');
  const slots = await learner.request(
    'GET',
    '/api/v1/lesson-slots' + query + '&teacher_id=' + teacher.id,
  );
  assert.deepEqual(slots.body, []);
  assert.equal(
    (
      await outsider.request(
        'GET',
        '/api/v1/teacher-availabilities' + query + '&teacher_id=' + teacher.id,
      )
    ).status,
    404,
  );
  assert.equal(
    (await learner.request('GET', '/api/v1/teacher-availabilities' + query)).status,
    403,
  );
  assert.equal(
    (await outsider.request('GET', '/api/v1/teacher-availabilities/' + row.id)).status,
    404,
  );
  assert.equal(
    (await learner.request('GET', '/api/v1/teacher-availabilities/' + row.id)).status,
    403,
  );
  assert.equal(
    (await administrator.request('GET', '/api/v1/teacher-availabilities/' + row.id)).status,
    200,
  );
  const all = pageSchema.parse(
    (
      await administrator.request(
        'GET',
        '/api/v1/teacher-availabilities' + query + '&teacher_id=' + teacher.id,
      )
    ).body,
  );
  assert.equal(all.items[0]?.id, row.id);
  const overlap = pageSchema.parse(
    (
      await own.request(
        'GET',
        '/api/v1/teacher-availabilities?from=2026-10-25T08:30:00Z&to=2026-10-25T08:45:00Z',
      )
    ).body,
  );
  assert.equal(overlap.items[0]?.starts_at, page.items[0]?.starts_at);
});

test('availability paging preserves microseconds and scopes cursors to actor, teacher and range', async () => {
  const teacher = await ctx.actor('teacher'),
    admin = await ctx.actor('admin');
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  for (const [index, id] of ids.entries())
    await ctx.fixtures.query(
      'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
      [
        id,
        teacher.id,
        `2026-10-25T08:00:00.00000${index * 2 + 1}Z`,
        `2026-10-25T08:00:00.00000${index * 2 + 2}Z`,
      ],
    );
  const owner = await ctx.client(teacher),
    administrator = await ctx.client(admin);
  const first = pageSchema.parse(
    (await owner.request('GET', '/api/v1/teacher-availabilities' + query + '&limit=1')).body,
  );
  assert.ok(first.next_cursor);
  assert.equal(first.items[0]?.id, ids[2]);
  assert.equal(first.items[0]?.starts_at, '2026-10-25T08:00:00.000005Z');
  assert.equal(first.items[0]?.ends_at, '2026-10-25T08:00:00.000006Z');
  const next = pageSchema.parse(
    (
      await owner.request(
        'GET',
        '/api/v1/teacher-availabilities' +
          query +
          '&limit=1&cursor=' +
          encodeURIComponent(first.next_cursor),
      )
    ).body,
  );
  assert.equal(next.items[0]?.id, ids[1]);
  assert.ok(next.next_cursor);
  const last = pageSchema.parse(
    (
      await owner.request(
        'GET',
        '/api/v1/teacher-availabilities' +
          query +
          '&limit=1&cursor=' +
          encodeURIComponent(next.next_cursor),
      )
    ).body,
  );
  assert.equal(last.items[0]?.id, ids[0]);
  assert.equal(last.next_cursor, null);
  assert.equal(
    (
      await administrator.request(
        'GET',
        '/api/v1/teacher-availabilities' +
          query +
          '&teacher_id=' +
          teacher.id +
          '&cursor=' +
          encodeURIComponent(first.next_cursor),
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await owner.request(
        'GET',
        '/api/v1/teacher-availabilities?from=2026-10-25T01:00:00Z&to=2026-10-26T00:00:00Z&cursor=' +
          encodeURIComponent(first.next_cursor),
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await owner.request(
        'GET',
        '/api/v1/teacher-availabilities?from=2026-10-26T00:00:00Z&to=2026-10-25T00:00:00Z',
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await owner.request(
        'GET',
        '/api/v1/teacher-availabilities?from=2026-10-01T00:00:00Z&to=2026-11-01T00:00:00Z',
      )
    ).status,
    422,
  );
  assert.equal(
    (await owner.request('GET', '/api/v1/teacher-availabilities?from=bad&to=bad')).status,
    422,
  );
});
