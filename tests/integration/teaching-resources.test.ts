import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { testApp, valueId, valueVersion } from '../helpers/test-app';

const resourceSchema = z.object({
  id: z.uuid(),
  owner_id: z.uuid(),
  visibility: z.enum(['private', 'shared_center']),
  kind: z.enum(['assignment_template', 'lesson_material', 'worksheet']),
  title: z.string(),
  skill: z.enum(['listening', 'speaking', 'reading', 'writing']).nullable(),
  cefr_level: z.string().nullable(),
  content_json: z.record(z.string(), z.unknown()),
  version: z.number(),
});

test('F09: teaching resources enforce private vs shared_center visibility and clone template keeps template_id', async () => {
  const ctx = await testApp();
  try {
    const admin = await ctx.actor('admin');
    const teacherA = await ctx.actor('teacher');
    const teacherB = await ctx.actor('teacher');
    const student = await ctx.actor('student');

    const a = await ctx.client(admin);
    const tA = await ctx.client(teacherA);
    const tB = await ctx.client(teacherB);
    const s = await ctx.client(student);

    // Student is forbidden from accessing teaching-resources
    assert.equal((await s.request('GET', '/api/v1/teaching-resources')).status, 403);
    assert.equal(
      (
        await s.request('POST', '/api/v1/teaching-resources', {
          visibility: 'private',
          kind: 'worksheet',
          title: 'Nope',
          content_json: {},
        })
      ).status,
      403,
    );

    // Teacher A creates a private template and a shared_center template
    const privRes = await tA.request('POST', '/api/v1/teaching-resources', {
      visibility: 'private',
      kind: 'assignment_template',
      title: 'Private Writing Template',
      skill: 'writing',
      cefr_level: 'B2',
      content_json: { instructions: 'Write a 250-word opinion essay on remote work.' },
    });
    assert.equal(privRes.status, 201, JSON.stringify(privRes.body));
    const privId = valueId(privRes.body);
    resourceSchema.parse(privRes.body);

    const sharedRes = await tA.request('POST', '/api/v1/teaching-resources', {
      visibility: 'shared_center',
      kind: 'assignment_template',
      title: 'Shared Speaking Cue Card',
      skill: 'speaking',
      cefr_level: 'B1',
      content_json: { instructions: 'Prepare a 2-minute talk about a memorable trip.' },
    });
    assert.equal(sharedRes.status, 201);
    const sharedId = valueId(sharedRes.body);

    // Teacher B lists resources -> sees sharedId, NOT privId
    const listB = await tB.request('GET', '/api/v1/teaching-resources');
    assert.equal(listB.status, 200);
    const bItems = z.object({ items: z.array(resourceSchema) }).parse(listB.body).items;
    assert.equal(
      bItems.some((item) => item.id === sharedId),
      true,
    );
    assert.equal(
      bItems.some((item) => item.id === privId),
      false,
    );

    // Teacher B cannot GET/PATCH/DELETE Teacher A's private resource
    assert.equal((await tB.request('GET', `/api/v1/teaching-resources/${privId}`)).status, 404);
    assert.equal(
      (
        await tB.request('PATCH', `/api/v1/teaching-resources/${privId}`, {
          title: 'Steal',
          version: 1,
        })
      ).status,
      404,
    );

    // Teacher B cannot PATCH/DELETE Teacher A's shared_center resource (only owner or academics.manage)
    assert.equal(
      (
        await tB.request('PATCH', `/api/v1/teaching-resources/${sharedId}`, {
          title: 'Edit other',
          version: 1,
        })
      ).status,
      404,
    );
    assert.equal(
      (await tB.request('DELETE', `/api/v1/teaching-resources/${sharedId}`)).status,
      404,
    );

    // Admin with academics.manage sees shared_center, does NOT see Teacher A's private resource
    const listAdmin = await a.request('GET', '/api/v1/teaching-resources');
    assert.equal(listAdmin.status, 200);
    const adminItems = z.object({ items: z.array(resourceSchema) }).parse(listAdmin.body).items;
    assert.equal(
      adminItems.some((item) => item.id === sharedId),
      true,
    );
    assert.equal(
      adminItems.some((item) => item.id === privId),
      false,
    );

    // Owner updates private resource with optimistic version check
    assert.equal(
      (
        await tA.request('PATCH', `/api/v1/teaching-resources/${privId}`, {
          title: 'Stale',
          version: 99,
        })
      ).status,
      409,
    );
    const patched = await tA.request('PATCH', `/api/v1/teaching-resources/${privId}`, {
      title: 'Private Writing Template v2',
      version: 1,
    });
    assert.equal(patched.status, 200);
    assert.equal(valueVersion(patched.body), 2);

    // Setup enrollment for Teacher B to test cloning shared template into an assignment
    const course = await a.request('POST', '/api/v1/courses', {
      code: randomUUID(),
      title: 'Library Clone Course',
      package_units: 8,
      price_vnd: 800000,
    });
    assert.equal(course.status, 201);
    const enr = await a.request(
      'POST',
      '/api/v1/enrollments',
      {
        student_id: student.id,
        mentor_id: teacherB.id,
        course_id: valueId(course.body),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(enr.status, 201);
    const enrollmentId = valueId(enr.body);

    // Teacher B cannot clone Teacher A's private template
    assert.equal(
      (
        await tB.request('POST', `/api/v1/assignments/from-template/${privId}`, {
          enrollment_id: enrollmentId,
          due_at: '2026-11-05T12:00:00Z',
        })
      ).status,
      404,
    );

    // Teacher B clones shared_center template into an assignment -> keeps template_id & notifies student
    const cloned = await tB.request('POST', `/api/v1/assignments/from-template/${sharedId}`, {
      enrollment_id: enrollmentId,
      due_at: '2026-11-05T12:00:00Z',
    });
    assert.equal(cloned.status, 201, JSON.stringify(cloned.body));
    const clonedAssignment = z
      .object({
        id: z.uuid(),
        template_id: z.uuid().nullable(),
        title: z.string(),
        instructions: z.string(),
        focus_skill: z.string().nullable(),
      })
      .parse(cloned.body);
    assert.equal(clonedAssignment.template_id, sharedId);
    assert.equal(clonedAssignment.title, 'Shared Speaking Cue Card');
    assert.equal(clonedAssignment.instructions, 'Prepare a 2-minute talk about a memorable trip.');
    assert.equal(clonedAssignment.focus_skill, 'speaking');

    const notifs = await ctx.fixtures.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id=$1 AND dedupe_key=$2`,
      [student.id, `assignment:${clonedAssignment.id}:created:${student.id}`],
    );
    assert.equal(notifs.rows[0]?.count, 1);

    // Soft-delete private template
    const del = await tA.request('DELETE', `/api/v1/teaching-resources/${privId}`);
    assert.equal(del.status, 204);
    assert.equal((await tA.request('GET', `/api/v1/teaching-resources/${privId}`)).status, 404);
  } finally {
    await ctx.close();
  }
});
