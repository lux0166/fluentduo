import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import { learningPathFixture } from '../helpers/learning-path-fixture';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

const key = () => ({ 'Idempotency-Key': randomUUID() });
const pageSchema = z.object({
  items: z.array(z.record(z.string(), z.unknown())),
  next_cursor: z.string().nullable(),
});

test('UI enrollment and lesson read models retain names, privacy, owner scope and exact cursor timestamps', async () => {
  const ctx = await testApp();
  try {
    const student = await ctx.actor('student'),
      mentor = await ctx.actor('teacher'),
      stranger = await ctx.actor('student'),
      otherTeacher = await ctx.actor('teacher'),
      admin = await ctx.actor('admin');
    const s = await ctx.client(student),
      m = await ctx.client(mentor),
      outside = await ctx.client(stranger),
      other = await ctx.client(otherTeacher),
      a = await ctx.client(admin);
    const studentName = 'Học viên tên thật từ hồ sơ',
      teacherName = 'Giáo viên tên thật từ hồ sơ';
    await ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      student.id,
      studentName,
    ]);
    await ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      mentor.id,
      teacherName,
    ]);
    const privateContact = 'READ-MODEL-PRIVATE-CONTACT';
    const profile = await s.request('PATCH', `/api/v1/students/${student.id}`, {
      contact: privateContact,
      target_description: 'Thuyết trình bằng tiếng Anh',
      version: 1,
    });
    assert.equal(profile.status, 200);
    const enrollmentIds: string[] = [];
    for (const index of [1, 2, 3]) {
      const course = await a.request('POST', '/api/v1/courses', {
        code: randomUUID(),
        title: `Khóa học đọc hồ sơ ${index}`,
        package_units: 3,
        price_vnd: 300000,
      });
      assert.equal(course.status, 201);
      const enrollment = await a.request('POST', '/api/v1/enrollments', {
        student_id: student.id,
        mentor_id: mentor.id,
        course_id: valueId(course.body),
      });
      assert.equal(enrollment.status, 201);
      enrollmentIds.push(valueId(enrollment.body));
      // All three values differ below JavaScript millisecond precision.
      await ctx.fixtures.query('UPDATE enrollments SET created_at=$2 WHERE id=$1', [
        valueId(enrollment.body),
        `2026-10-24T00:00:00.00000${index}Z`,
      ]);
    }
    const enrollmentPath = `/api/v1/enrollments?student_id=${student.id}&limit=100`;
    for (const client of [s, m, a]) {
      const response = await client.request('GET', enrollmentPath);
      assert.equal(response.status, 200);
      const page = pageSchema.parse(response.body);
      assert.deepEqual(
        page.items.map((item) => item['id']),
        [...enrollmentIds].reverse(),
      );
      for (const item of page.items) {
        assert.equal(item['student_display_name'], studentName);
        assert.equal(item['mentor_display_name'], teacherName);
        assert.equal(Object.hasOwn(item, 'contact'), false);
      }
    }
    const teacherEnrollments = (await m.request('GET', enrollmentPath)).body;
    for (const item of pageSchema.parse(teacherEnrollments).items)
      assert.equal(Object.hasOwn(item, 'agreed_price_vnd'), false);
    assert.equal(JSON.stringify(teacherEnrollments).includes(privateContact), false);
    for (const client of [s, a]) {
      const response = await client.request('GET', enrollmentPath);
      for (const item of pageSchema.parse(response.body).items)
        assert.equal(item['agreed_price_vnd'], 300000);
    }
    for (const client of [outside, other]) {
      const response = await client.request('GET', enrollmentPath);
      assert.equal(response.status, 200);
      assert.deepEqual(pageSchema.parse(response.body).items, []);
      assert.equal((await client.request('GET', `/api/v1/students/${student.id}`)).status, 404);
    }
    assert.equal(
      objectBody((await m.request('GET', `/api/v1/students/${student.id}`)).body)['contact'],
      null,
    );
    assert.equal(
      objectBody((await a.request('GET', `/api/v1/students/${student.id}`)).body)['contact'],
      privateContact,
    );
    const limitedEnrollments = `/api/v1/enrollments?student_id=${student.id}&limit=1`;
    const firstEnrollment = await s.request('GET', limitedEnrollments);
    const enrollmentCursor = pageSchema.parse(firstEnrollment.body).next_cursor;
    assert.ok(enrollmentCursor);
    const seenEnrollments: unknown[] = [];
    let cursor: string | null = null;
    do {
      const response = await s.request(
        'GET',
        limitedEnrollments + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''),
      );
      assert.equal(response.status, 200);
      const page = pageSchema.parse(response.body);
      seenEnrollments.push(...page.items.map((item) => item['id']));
      cursor = page.next_cursor;
    } while (cursor && seenEnrollments.length < 5);
    assert.deepEqual(seenEnrollments, [...enrollmentIds].reverse());
    assert.equal(
      (
        await m.request(
          'GET',
          `${limitedEnrollments}&cursor=${encodeURIComponent(enrollmentCursor)}`,
        )
      ).status,
      422,
    );
    assert.equal(
      (
        await s.request(
          'GET',
          `${limitedEnrollments}&status=paused&cursor=${encodeURIComponent(enrollmentCursor)}`,
        )
      ).status,
      422,
    );

    const enrollmentId = enrollmentIds[0];
    assert.ok(enrollmentId);
    const payment = await a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: enrollmentId,
        amount_vnd: 300000,
        credit_units: 3,
        method: 'cash',
        reference: randomUUID(),
      },
      key(),
    );
    assert.equal(payment.status, 201);
    const confirmed = await a.request(
      'POST',
      `/api/v1/payment-records/${valueId(payment.body)}/confirmations`,
      { version: valueVersion(payment.body), reason: 'Dedicated read model fixture' },
      key(),
    );
    assert.equal(confirmed.status, 200);
    const availability = await m.request('POST', '/api/v1/teacher-availabilities', {
      teacher_id: mentor.id,
      starts_at: '2026-10-25T10:00:00Z',
      ends_at: '2026-10-25T13:00:00Z',
    });
    assert.equal(availability.status, 201);
    const lessonIds: string[] = [];
    for (const [index, hour] of [
      [1, 10],
      [2, 11],
    ]) {
      const booked = await s.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: enrollmentId,
          availability_id: valueId(availability.body),
          starts_at: `2026-10-25T${hour}:00:00Z`,
        },
        key(),
      );
      assert.equal(booked.status, 201);
      lessonIds.push(valueId(booked.body));
      await ctx.fixtures.query('UPDATE lessons SET created_at=$2 WHERE id=$1', [
        valueId(booked.body),
        `2026-10-24T00:01:00.00000${index}Z`,
      ]);
    }
    const lessonPath =
      '/api/v1/lessons?from=2026-10-25T00:00:00Z&to=2026-10-26T00:00:00Z&limit=100';
    for (const client of [s, m, a]) {
      const response = await client.request('GET', lessonPath);
      assert.equal(response.status, 200);
      const ownRows = pageSchema
        .parse(response.body)
        .items.filter((item) => lessonIds.includes(z.uuid().parse(item['id'])));
      assert.equal(ownRows.length, 2);
      for (const lesson of ownRows) {
        assert.equal(lesson['student_display_name'], studentName);
        assert.equal(lesson['teacher_display_name'], teacherName);
        assert.equal(lesson['course_title'], 'Khóa học đọc hồ sơ 1');
        assert.equal(Object.hasOwn(lesson, 'agreed_price_vnd'), false);
        assert.equal(Object.hasOwn(lesson, 'contact'), false);
        const detail = await client.request(
          'GET',
          `/api/v1/lessons/${z.uuid().parse(lesson['id'])}`,
        );
        assert.equal(detail.status, 200);
        assert.equal(objectBody(detail.body)['student_display_name'], studentName);
        assert.equal(objectBody(detail.body)['teacher_display_name'], teacherName);
        assert.equal(objectBody(detail.body)['course_title'], 'Khóa học đọc hồ sơ 1');
        assert.equal(JSON.stringify(detail.body).includes(privateContact), false);
      }
    }
    for (const client of [outside, other]) {
      const response = await client.request('GET', lessonPath);
      assert.equal(response.status, 200);
      assert.deepEqual(pageSchema.parse(response.body).items, []);
      assert.equal((await client.request('GET', `/api/v1/lessons/${lessonIds[0]}`)).status, 404);
    }
    const limitedLessons = lessonPath.replace('limit=100', 'limit=1');
    const firstLesson = pageSchema.parse((await s.request('GET', limitedLessons)).body);
    assert.ok(firstLesson.next_cursor);
    assert.equal(firstLesson.items[0]?.['id'], lessonIds[1]);
    const nextLesson = await s.request(
      'GET',
      `${limitedLessons}&cursor=${encodeURIComponent(firstLesson.next_cursor)}`,
    );
    assert.equal(nextLesson.status, 200);
    const nextPage = pageSchema.parse(nextLesson.body);
    assert.equal(nextPage.items[0]?.['id'], lessonIds[0]);
    assert.equal(nextPage.next_cursor, null);
    assert.equal(
      (
        await m.request(
          'GET',
          `${limitedLessons}&cursor=${encodeURIComponent(firstLesson.next_cursor)}`,
        )
      ).status,
      422,
    );
  } finally {
    await ctx.close();
  }
});

test('criterion read models roundtrip the submitted skill without changing published student visibility', async () => {
  const f = await learningPathFixture();
  try {
    for (const client of [f.m, f.s, f.a]) {
      const response = await client.request('GET', `/api/v1/learning-plans/${f.p.id}/criteria`);
      assert.equal(response.status, 200);
      const criteria = z
        .object({
          criteria: z.array(
            z.object({
              id: z.uuid(),
              competency_code: z.string(),
              skill: z.enum(['listening', 'speaking', 'reading', 'writing']),
            }),
          ),
        })
        .parse(response.body).criteria;
      assert.equal(
        criteria.find((criterion) => criterion.id === f.p.criterionId)?.skill,
        'speaking',
      );
      const workspace = await client.request(
        'GET',
        `/api/v1/enrollments/${f.enrollmentId}/learning-workspace`,
      );
      assert.equal(workspace.status, 200);
      const projected = z
        .object({ criteria: z.array(z.object({ id: z.uuid(), skill: z.string() })) })
        .parse(workspace.body).criteria;
      assert.equal(
        projected.find((criterion) => criterion.id === f.p.criterionId)?.skill,
        'speaking',
      );
    }
    assert.equal(
      (await f.o.request('GET', `/api/v1/learning-plans/${f.p.id}/criteria`)).status,
      404,
    );
    const plans = await f.m.request('GET', `/api/v1/enrollments/${f.enrollmentId}/learning-plans`);
    const publishedPlan = z
      .array(z.object({ id: z.uuid(), version: z.number() }))
      .parse(plans.body)
      .find((plan) => plan.id === f.p.id);
    assert.ok(publishedPlan);
    const draft = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/learning-plans`,
      {
        goal: 'Listen and summarize',
        items: [{ skill: 'listening', objective: 'Summarize main ideas' }],
        base_plan_id: publishedPlan.id,
        base_version: publishedPlan.version,
      },
    );
    assert.equal(draft.status, 201);
    const competencyCode = `listening_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
    const set = await f.m.request('PUT', `/api/v1/learning-plans/${valueId(draft.body)}/criteria`, {
      version: valueVersion(draft.body),
      criteria: [
        { competency_code: competencyCode, skill: 'listening', label: 'Identify the main idea' },
      ],
    });
    assert.equal(set.status, 200);
    assert.equal(
      z.object({ criteria: z.array(z.object({ skill: z.string() })).length(1) }).parse(set.body)
        .criteria[0]?.skill,
      'listening',
    );
    const read = await f.m.request('GET', `/api/v1/learning-plans/${valueId(draft.body)}/criteria`);
    assert.equal(read.status, 200);
    assert.equal(
      z.object({ criteria: z.array(z.object({ skill: z.string() })).length(1) }).parse(read.body)
        .criteria[0]?.skill,
      'listening',
    );
    assert.equal(
      (await f.s.request('GET', `/api/v1/learning-plans/${valueId(draft.body)}/criteria`)).status,
      404,
    );
  } finally {
    await f.ctx.close();
  }
});
