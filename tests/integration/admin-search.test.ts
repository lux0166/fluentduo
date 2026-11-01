import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

const pageSchema = z.object({
  items: z.array(z.record(z.string(), z.unknown())),
  next_cursor: z.string().nullable(),
});
const key = () => ({ 'Idempotency-Key': randomUUID() });
type Context = Awaited<ReturnType<typeof testApp>>;
type Client = Awaited<ReturnType<Context['client']>>;
async function fixture() {
  const ctx = await testApp();
  try {
    const admin = await ctx.actor('admin'),
      student = await ctx.actor('student'),
      mentor = await ctx.actor('teacher'),
      stranger = await ctx.actor('student'),
      otherMentor = await ctx.actor('teacher');
    return {
      ctx,
      admin,
      student,
      mentor,
      stranger,
      otherMentor,
      a: await ctx.client(admin),
      s: await ctx.client(student),
      m: await ctx.client(mentor),
      outside: await ctx.client(stranger),
      other: await ctx.client(otherMentor),
    };
  } catch (error) {
    await ctx.close();
    throw error;
  }
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
function query(path: string, values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined) params.set(name, String(value));
  }
  return `/api/v1/${path}?${params}`;
}
async function page(client: Client, path: string) {
  const response = await client.request('GET', path);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return pageSchema.parse(response.body);
}
async function allPages(client: Client, path: string, values: Record<string, string | number>) {
  const items: Record<string, unknown>[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const result = await page(client, query(path, { ...values, cursor }));
    items.push(...result.items);
    cursor = result.next_cursor ?? undefined;
    if (cursor) {
      assert.ok(!cursors.has(cursor), 'A paged search must advance its cursor');
      cursors.add(cursor);
    }
    assert.ok(cursors.size < 10, 'Isolated search must terminate within its fixture pages');
  } while (cursor);
  return items;
}
async function course(f: Fixture, title: string, code: string = randomUUID()) {
  const response = await f.a.request('POST', '/api/v1/courses', {
    code,
    title,
    package_units: 5,
    price_vnd: 100000,
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return valueId(response.body);
}
async function enrollment(
  f: Fixture,
  courseId: string,
  studentId = f.student.id,
  mentorId = f.mentor.id,
) {
  const response = await f.a.request('POST', '/api/v1/enrollments', {
    student_id: studentId,
    mentor_id: mentorId,
    course_id: courseId,
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return valueId(response.body);
}
async function payment(f: Fixture, enrollmentId: string, reference: string) {
  const response = await f.a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 100000,
      credit_units: 1,
      method: 'bank_transfer',
      reference,
    },
    key(),
  );
  assert.equal(response.status, 201, JSON.stringify(response.body));
  // Labels are a list read model, not an accidental mutation contract change.
  assert.equal(Object.hasOwn(objectBody(response.body), 'student_display_name'), false);
  assert.equal(Object.hasOwn(objectBody(response.body), 'course_title_snapshot'), false);
  return { id: valueId(response.body), version: valueVersion(response.body) };
}
const ids = (items: Record<string, unknown>[]) => items.map((item) => z.uuid().parse(item['id']));

test('admin user search combines literal case-insensitive names and email with role/status while keeping credentials private', async () => {
  const f = await fixture();
  try {
    const marker = `Search-${randomUUID()}`,
      literal = `${marker} 50%_\\end`;
    await f.ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      f.student.id,
      literal,
    ]);
    await f.ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      f.mentor.id,
      literal,
    ]);
    await f.ctx.fixtures.query("UPDATE users SET display_name=$2,status='blocked' WHERE id=$1", [
      f.stranger.id,
      literal,
    ]);
    const active = await page(
      f.a,
      query('users', { q: `  ${literal.toUpperCase()}  `, role: 'student', status: 'active' }),
    );
    assert.deepEqual(ids(active.items), [f.student.id]);
    assert.equal(active.next_cursor, null);
    const blocked = await page(
      f.a,
      query('users', { q: literal, role: 'student', status: 'blocked' }),
    );
    assert.deepEqual(ids(blocked.items), [f.stranger.id]);
    const teachers = await page(f.a, query('users', { q: marker, role: 'teacher' }));
    assert.deepEqual(ids(teachers.items), [f.mentor.id]);
    const email = await page(f.a, query('users', { q: f.student.email.toUpperCase() }));
    assert.deepEqual(ids(email.items), [f.student.id]);
    assert.ok(!JSON.stringify(email).includes('password_hash'));
    assert.ok(!JSON.stringify(email).includes('token_hash'));
    const first = await page(f.a, query('users', { q: marker, limit: 1 }));
    assert.ok(first.next_cursor);
    for (const values of [{ q: `${marker} other` }, { q: marker, role: 'teacher' }]) {
      assert.equal(
        (
          await f.a.request(
            'GET',
            query('users', { ...values, limit: 1, cursor: first.next_cursor }),
          )
        ).status,
        422,
      );
    }
    assert.equal((await f.s.request('GET', query('users', { q: marker }))).status, 403);
    for (const values of [
      { q: '' },
      { q: '   ' },
      { q: 'x'.repeat(101) },
      { q: marker, limit: 0 },
      { q: marker, limit: 101 },
    ]) {
      assert.equal((await f.a.request('GET', query('users', values))).status, 422);
    }
  } finally {
    await f.ctx.close();
  }
});

test('course search preserves exact microsecond pagination and binds query/status to signed cursors', async () => {
  const f = await fixture();
  try {
    const marker = `Course-${randomUUID()}`;
    const created: string[] = [];
    for (const index of [1, 2, 3]) {
      const id = await course(f, `${marker} Grammar ${index}`);
      created.push(id);
      await f.ctx.fixtures.query('UPDATE courses SET created_at=$2 WHERE id=$1', [
        id,
        `2026-10-24T00:00:00.00000${index}Z`,
      ]);
    }
    const first = await page(
      f.a,
      query('courses', { q: marker.toUpperCase(), status: 'active', limit: 1 }),
    );
    assert.ok(first.next_cursor);
    assert.deepEqual(
      ids(await allPages(f.a, 'courses', { q: marker.toUpperCase(), status: 'active', limit: 1 })),
      [...created].reverse(),
    );
    for (const values of [
      { q: `${marker} different`, status: 'active' },
      { q: marker.toUpperCase(), status: 'inactive' },
    ]) {
      assert.equal(
        (
          await f.a.request(
            'GET',
            query('courses', { ...values, limit: 1, cursor: first.next_cursor }),
          )
        ).status,
        422,
      );
    }
    const code = `q${randomUUID().replaceAll('-', '')}`;
    const byCodeId = await course(f, 'A course searched by its code', code);
    assert.deepEqual(ids((await page(f.s, query('courses', { q: code.toUpperCase() }))).items), [
      byCodeId,
    ]);
    await f.ctx.fixtures.query('UPDATE courses SET active=FALSE WHERE id=$1', [byCodeId]);
    assert.deepEqual((await page(f.a, query('courses', { q: code, status: 'active' }))).items, []);
    assert.deepEqual(
      ids((await page(f.a, query('courses', { q: code, status: 'inactive' }))).items),
      [byCodeId],
    );
    assert.equal((await f.a.request('GET', query('courses', { q: 'x'.repeat(101) }))).status, 422);
  } finally {
    await f.ctx.close();
  }
});

test('enrollment search stays within actor ownership and educational privacy without a private-email oracle', async () => {
  const f = await fixture();
  try {
    const marker = `Enrollment-${randomUUID()}`,
      studentName = `Learner ${marker}`,
      teacherName = `Mentor ${marker}`;
    await f.ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      f.student.id,
      studentName,
    ]);
    await f.ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      f.mentor.id,
      teacherName,
    ]);
    const courseId = await course(f, `${marker} Shared course`);
    const own = [await enrollment(f, courseId), await enrollment(f, courseId)] as const;
    const foreign = await enrollment(f, courseId, f.stranger.id, f.otherMentor.id);
    for (const [client, expected] of [
      [f.a, [...own, foreign]],
      [f.m, own],
      [f.s, own],
      [f.outside, [foreign]],
      [f.other, [foreign]],
    ] as const) {
      const result = await page(client, query('enrollments', { q: marker, limit: 100 }));
      assert.deepEqual(new Set(ids(result.items)), new Set(expected));
    }
    const byStudent = await page(f.m, query('enrollments', { q: studentName }));
    assert.deepEqual(new Set(ids(byStudent.items)), new Set(own));
    const byTeacher = await page(f.s, query('enrollments', { q: teacherName.toUpperCase() }));
    assert.deepEqual(new Set(ids(byTeacher.items)), new Set(own));
    for (const row of byStudent.items) {
      assert.equal(row['student_display_name'], studentName);
      assert.equal(row['mentor_display_name'], teacherName);
      assert.equal(Object.hasOwn(row, 'agreed_price_vnd'), false);
      assert.equal(Object.hasOwn(row, 'contact'), false);
    }
    assert.equal(
      (await page(f.s, query('enrollments', { q: own[0] }))).items[0]?.['agreed_price_vnd'],
      100000,
    );
    assert.deepEqual((await page(f.outside, query('enrollments', { q: own[0] }))).items, []);
    assert.deepEqual((await page(f.other, query('enrollments', { q: own[0] }))).items, []);
    assert.deepEqual(
      (await page(f.m, query('enrollments', { q: f.student.email }))).items,
      [],
      'Private email must not be searchable indirectly by the mentor',
    );
    const first = await page(f.m, query('enrollments', { q: marker, limit: 1 }));
    assert.ok(first.next_cursor);
    assert.equal(
      (
        await f.m.request(
          'GET',
          query('enrollments', { q: `${marker} no-match`, limit: 1, cursor: first.next_cursor }),
        )
      ).status,
      422,
    );
  } finally {
    await f.ctx.close();
  }
});

test('payment list search returns scoped labels and server status pages while mutation contracts stay unchanged', async () => {
  const f = await fixture();
  try {
    const marker = `Payment-${randomUUID()}`,
      studentName = `Payer ${marker}`;
    await f.ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      f.student.id,
      studentName,
    ]);
    const title = `${marker} Course snapshot`,
      courseId = await course(f, title),
      ownEnrollment = await enrollment(f, courseId),
      foreignEnrollment = await enrollment(f, courseId, f.stranger.id, f.otherMentor.id);
    const pending = [
      await payment(f, ownEnrollment, `${marker}-pending-a`),
      await payment(f, ownEnrollment, `${marker}-pending-b`),
    ];
    const confirmed = await payment(f, ownEnrollment, `${marker}-confirmed`),
      voided = await payment(f, ownEnrollment, `${marker}-voided`),
      foreign = await payment(f, foreignEnrollment, `${marker}-foreign`);
    const confirmation = await f.a.request(
      'POST',
      `/api/v1/payment-records/${confirmed.id}/confirmations`,
      { version: confirmed.version, reason: 'Confirm isolated search fixture' },
      key(),
    );
    assert.equal(confirmation.status, 200, JSON.stringify(confirmation.body));
    assert.equal(Object.hasOwn(objectBody(confirmation.body), 'student_display_name'), false);
    const voidResponse = await f.a.request('POST', `/api/v1/payment-records/${voided.id}/voids`, {
      version: voided.version,
      reason: 'Void isolated search fixture',
    });
    assert.equal(voidResponse.status, 200, JSON.stringify(voidResponse.body));
    const ownPending = await allPages(f.s, 'payment-records', {
      q: marker,
      status: 'pending',
      limit: 1,
    });
    assert.deepEqual(new Set(ids(ownPending)), new Set(pending.map((p) => p.id)));
    for (const row of ownPending) {
      assert.equal(row['student_display_name'], studentName);
      assert.equal(row['course_title_snapshot'], title);
      assert.equal(row['status'], 'pending');
      assert.equal(Object.hasOwn(row, 'contact'), false);
    }
    assert.deepEqual(
      new Set(
        ids(await allPages(f.a, 'payment-records', { q: marker, status: 'pending', limit: 1 })),
      ),
      new Set([...pending.map((p) => p.id), foreign.id]),
    );
    assert.deepEqual(
      ids((await page(f.s, query('payment-records', { q: marker, status: 'confirmed' }))).items),
      [confirmed.id],
    );
    assert.deepEqual(
      ids((await page(f.s, query('payment-records', { q: marker, status: 'voided' }))).items),
      [voided.id],
    );
    assert.deepEqual(
      (await page(f.outside, query('payment-records', { q: confirmed.id }))).items,
      [],
    );
    assert.equal(
      (
        await f.outside.request(
          'GET',
          query('payment-records', { q: marker, enrollment_id: ownEnrollment }),
        )
      ).status,
      404,
    );
    assert.equal(
      (await f.m.request('GET', query('payment-records', { q: marker, status: 'pending' }))).status,
      403,
    );
    const first = await page(
      f.s,
      query('payment-records', { q: marker, status: 'pending', limit: 1 }),
    );
    assert.ok(first.next_cursor);
    for (const values of [
      { q: marker, status: 'confirmed' },
      { q: `${marker} no-match`, status: 'pending' },
    ]) {
      assert.equal(
        (
          await f.s.request(
            'GET',
            query('payment-records', { ...values, limit: 1, cursor: first.next_cursor }),
          )
        ).status,
        422,
      );
    }
    assert.equal(
      (await f.a.request('GET', query('payment-records', { q: marker, status: 'unknown' }))).status,
      422,
    );
  } finally {
    await f.ctx.close();
  }
});

test('literal wildcard and SQL-like search values remain bounded across multiple resource pages', async () => {
  const f = await fixture();
  try {
    const marker = `Literal-${randomUUID()}`,
      literal = `${marker} %_\\literal`,
      decoy = `${marker} XX/literal`;
    for (const actor of [f.student, f.mentor]) {
      await f.ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
        actor.id,
        literal,
      ]);
    }
    await f.ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      f.stranger.id,
      decoy,
    ]);
    const matchingCourses = [
      await course(f, `${literal} one`),
      await course(f, `${literal} two`),
    ] as const;
    const decoyCourse = await course(f, decoy);
    const matchingEnrollments = [
      await enrollment(f, matchingCourses[0]),
      await enrollment(f, matchingCourses[1]),
    ] as const;
    const decoyEnrollment = await enrollment(f, decoyCourse, f.stranger.id, f.otherMentor.id);
    const matchingPayments = [
      await payment(f, matchingEnrollments[0], `${literal}-one`),
      await payment(f, matchingEnrollments[1], `${literal}-two`),
    ];
    await payment(f, decoyEnrollment, decoy);
    for (const [resource, expected] of [
      ['users', [f.student.id, f.mentor.id]],
      ['courses', matchingCourses],
      ['enrollments', matchingEnrollments],
      ['payment-records', matchingPayments.map((p) => p.id)],
    ] as const) {
      const found = await allPages(f.a, resource, { q: literal.toUpperCase(), limit: 1 });
      assert.deepEqual(new Set(ids(found)), new Set(expected));
      const injection = await page(
        f.a,
        query(resource, { q: `${marker}%' OR 1=1 --`, limit: 100 }),
      );
      assert.deepEqual(injection.items, [], `${resource} must treat query text as a literal value`);
    }
  } finally {
    await f.ctx.close();
  }
});
