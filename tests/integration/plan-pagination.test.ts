import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { testApp, objectBody } from '../helpers/test-app';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';

test('plan history is bounded, ordered by revision and uses scoped cursors without exposing drafts', async () => {
  const ctx = await testApp();
  try {
    const admin = await ctx.actor('admin'),
      mentor = await ctx.actor('teacher'),
      student = await ctx.actor('student');
    const academics = ctx.app.get(AcademicsService);
    const course = await academics.createCourse(admin, {
      code: randomUUID(),
      title: 'Plan paging',
      package_units: 3,
      price_vnd: 300000,
    });
    const enrollment = await academics.createEnrollment(admin, {
      course_id: course.id,
      mentor_id: mentor.id,
      student_id: student.id,
    });
    await ctx.fixtures.query(
      `INSERT INTO learning_plans(id,enrollment_id,author_id,revision,goal,status,published_at,created_at)
       SELECT gen_random_uuid(),$1,$2,n,'Revision '||n,
       CASE WHEN n>25 THEN 'draft' WHEN n=25 THEN 'published' ELSE 'retired' END,
       CASE WHEN n<=25 THEN '2026-10-23T00:00:00Z'::timestamptz END,
       '2026-10-23T00:00:00.123456Z'::timestamptz FROM generate_series(1,28) n`,
      [enrollment.id, mentor.id],
    );
    await ctx.fixtures.query(
      `INSERT INTO learning_plan_items(id,plan_id,sequence_no,skill,objective)
       SELECT gen_random_uuid(),id,1,'speaking','Objective '||revision FROM learning_plans WHERE enrollment_id=$1`,
      [enrollment.id],
    );
    const m = await ctx.client(mentor),
      s = await ctx.client(student),
      a = await ctx.client(admin);
    const path = `/api/v1/enrollments/${enrollment.id}/learning-plans`;
    const first = await m.request('GET', path);
    assert.equal(first.status, 200);
    const page = objectBody(first.body);
    const items = page.items as Array<{ revision: number; items: Array<{ objective: string }> }>;
    assert.equal(items.length, 20);
    assert.deepEqual(
      items.map((row) => row.revision),
      Array.from({ length: 20 }, (_, i) => 28 - i),
    );
    assert.equal(items[0]?.items[0]?.objective, 'Objective 28');
    assert.equal(typeof page.next_cursor, 'string');
    const nextPath = path + '?cursor=' + encodeURIComponent(String(page.next_cursor));
    const second = objectBody((await m.request('GET', nextPath)).body);
    assert.deepEqual(
      (second.items as Array<{ revision: number }>).map((row) => row.revision),
      [8, 7, 6, 5, 4, 3, 2, 1],
    );
    assert.equal(second.next_cursor, null);
    assert.equal((await a.request('GET', nextPath)).status, 422);
    assert.equal((await m.request('GET', nextPath + '&status=retired')).status, 422);
    assert.equal((await m.request('GET', path + '?limit=101')).status, 422);
    const publicPage = objectBody((await s.request('GET', path)).body);
    assert.deepEqual(
      (publicPage.items as Array<{ revision: number }>).map((row) => row.revision),
      [25],
    );
    assert.equal(publicPage.next_cursor, null);
    assert.equal((await s.request('GET', path + '?status=draft')).status, 422);
    const retired = objectBody((await s.request('GET', path + '?status=retired&limit=2')).body);
    assert.deepEqual(
      (retired.items as Array<{ revision: number }>).map((row) => row.revision),
      [24, 23],
    );
    assert.equal(typeof retired.next_cursor, 'string');
  } finally {
    await ctx.close();
  }
});
