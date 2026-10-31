import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { valueId, valueVersion } from './test-app';
import type { testApp } from './test-app';

type Context = Awaited<ReturnType<typeof testApp>>;
export async function priorityUiFixture(ctx: Context) {
  const admin = await ctx.actor('admin'),
    a = await ctx.client(admin);
  const now = new Date();
  async function group(studentName: string, teacherName: string) {
    const student = await ctx.actor('student'),
      mentor = await ctx.actor('teacher');
    await ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      student.id,
      studentName,
    ]);
    await ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [
      mentor.id,
      teacherName,
    ]);
    const s = await ctx.client(student),
      m = await ctx.client(mentor);
    const profile = await s.request('GET', `/api/v1/students/${student.id}`);
    assert.equal(
      (
        await s.request('PATCH', `/api/v1/students/${student.id}`, {
          contact: '0912345678',
          target_description: 'Trình bày kết quả công việc bằng tiếng Anh',
          version: valueVersion(profile.body),
        })
      ).status,
      200,
    );
    const course = await a.request('POST', '/api/v1/courses', {
      code: randomUUID(),
      title: 'Tiếng Anh công việc 1–1',
      package_units: 12,
      price_vnd: 1200000,
    });
    assert.equal(course.status, 201);
    const enrollment = await a.request('POST', '/api/v1/enrollments', {
      student_id: student.id,
      mentor_id: mentor.id,
      course_id: valueId(course.body),
    });
    assert.equal(enrollment.status, 201);
    const enrollmentId = valueId(enrollment.body);
    const plan = await m.request('POST', `/api/v1/enrollments/${enrollmentId}/learning-plans`, {
      goal: 'Trình bày dự án đã hoàn thành',
      items: [
        { skill: 'writing', objective: 'Viết phần giới thiệu dự án' },
        { skill: 'speaking', objective: 'Trình bày kết quả dự án' },
      ],
      base_plan_id: null,
      base_version: 0,
    });
    assert.equal(plan.status, 201);
    const planId = valueId(plan.body),
      code = `work_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const criteria = await m.request('PUT', `/api/v1/learning-plans/${planId}/criteria`, {
      version: valueVersion(plan.body),
      criteria: [
        { competency_code: code, skill: 'writing', label: 'Viết phần giới thiệu mạch lạc' },
      ],
    });
    assert.equal(criteria.status, 200);
    assert.equal(
      (
        await m.request(
          'POST',
          `/api/v1/learning-plans/${planId}/publications`,
          { version: valueVersion(criteria.body) },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      200,
    );
    for (const [days, scores] of [
      [2, [40, 30, 20, 0]],
      [1, [60, 65, 70, 75]],
    ] as const) {
      ctx.clock.instant = new Date(now.getTime() - days * 86400000);
      const assessment = await m.request('POST', '/api/v1/assessments', {
        enrollment_id: enrollmentId,
        rubric_version: 'internal-v1',
        scores: ['listening', 'speaking', 'reading', 'writing'].map((skill, index) => ({
          skill,
          score: scores[index],
          rationale: 'Dữ liệu kiểm thử kỹ thuật',
        })),
        comment: 'Đánh giá trong DB test riêng',
      });
      assert.equal(assessment.status, 201);
      assert.equal(
        (
          await m.request(
            'POST',
            `/api/v1/assessments/${valueId(assessment.body)}/publications`,
            { version: valueVersion(assessment.body) },
            { 'Idempotency-Key': randomUUID() },
          )
        ).status,
        200,
      );
    }
    ctx.clock.instant = now;
    return { student, mentor, enrollmentId, planId, code };
  }
  const plan = await group('Minh Anh – Lộ trình', 'Lan Nguyễn'),
    actions = await group('Thu Hà – Đánh giá', 'Bảo Trần');
  ctx.clock.instant = now;
  return {
    admin,
    plan,
    actions,
    actors: [admin, plan.student, plan.mentor, actions.student, actions.mentor],
  };
}
