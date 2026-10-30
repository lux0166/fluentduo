import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { testApp, valueId, valueVersion } from './test-app';
const key = () => ({ 'Idempotency-Key': randomUUID() });
export async function learningPathFixture() {
  const ctx = await testApp();
  ctx.clock.instant = new Date();
  try {
    const admin = await ctx.actor('admin'),
      mentor = await ctx.actor('teacher'),
      student = await ctx.actor('student'),
      other = await ctx.actor('teacher'),
      studentB = await ctx.actor('student');
    const a = await ctx.client(admin),
      m = await ctx.client(mentor),
      s = await ctx.client(student),
      o = await ctx.client(other),
      b = await ctx.client(studentB);
    const course = await a.request('POST', '/api/v1/courses', {
      code: randomUUID(),
      title: 'Interview learning path',
      package_units: 12,
      price_vnd: 1200000,
    });
    assert.equal(course.status, 201);
    const code = `interview_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
    async function enrollment(studentId: string) {
      const r = await a.request('POST', '/api/v1/enrollments', {
        student_id: studentId,
        mentor_id: mentor.id,
        course_id: valueId(course.body),
      });
      assert.equal(r.status, 201);
      return valueId(r.body);
    }
    const enrollmentId = await enrollment(student.id),
      enrollmentB = await enrollment(studentB.id);
    async function plan(eid: string) {
      const r = await m.request('POST', `/api/v1/enrollments/${eid}/learning-plans`, {
        goal: 'Present internship experience',
        items: [{ skill: 'speaking', objective: 'Describe past project' }],
        base_plan_id: null,
        base_version: 0,
      });
      assert.equal(r.status, 201);
      const id = valueId(r.body);
      const c = await m.request('PUT', `/api/v1/learning-plans/${id}/criteria`, {
        version: 1,
        criteria: [
          {
            competency_code: code,
            skill: 'speaking',
            label: 'Describe a past project independently',
          },
        ],
      });
      assert.equal(c.status, 200, JSON.stringify(c.body));
      const criterionId = z
        .object({ criteria: z.array(z.object({ id: z.string() })) })
        .parse(c.body).criteria[0]?.id;
      assert.ok(criterionId);
      assert.equal(
        (
          await m.request(
            'POST',
            `/api/v1/learning-plans/${id}/publications`,
            { version: valueVersion(c.body) },
            key(),
          )
        ).status,
        200,
      );
      return { id, criterionId };
    }
    const p = await plan(enrollmentId),
      pb = await plan(enrollmentB);
    async function content(level: 'diagnostic' | 'guided' | 'independent') {
      const r = await m.request('POST', '/api/v1/learning-content', {
        competency_code: code,
        title: `Interview ${level}`,
        prompt: 'Choose the correct past tense',
        options: ['I built it', 'I builded it'],
        correct_index: 0,
        explanation: 'Built is the past form',
        support_level: level,
        estimated_minutes: 5,
      });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      const published = await m.request(
        'POST',
        `/api/v1/learning-content/${valueId(r.body)}/publications`,
        { version: 1 },
        key(),
      );
      assert.equal(published.status, 200, JSON.stringify(published.body));
      return valueId(r.body);
    }
    const diagnostic = await content('diagnostic'),
      guided = await content('guided'),
      independent = await content('independent');
    async function assessment(
      outcome: 'needs_practice' | 'with_support' | 'independent',
      eid = enrollmentId,
      criterionId = p.criterionId,
    ) {
      const r = await m.request('POST', '/api/v1/assessments', {
        enrollment_id: eid,
        rubric_version: 'internal-v1',
        scores: ['speaking', 'listening', 'reading', 'writing'].map((skill) => ({
          skill,
          score: 50,
          rationale: 'Teacher rubric observation',
        })),
        comment: 'Diagnostic task',
      });
      assert.equal(r.status, 201);
      const id = valueId(r.body);
      const publish = await m.request(
        'POST',
        `/api/v1/assessments/${id}/publications`,
        { version: 1 },
        key(),
      );
      assert.equal(publish.status, 200);
      const observe = await m.request('POST', `/api/v1/enrollments/${eid}/criterion-observations`, {
        criterion_id: criterionId,
        source_kind: 'assessment',
        source_id: id,
        source_version: valueVersion(publish.body),
        outcome,
        reason: 'Evidence in diagnostic task',
      });
      assert.equal(observe.status, 201, JSON.stringify(observe.body));
      return { id, observationId: valueId(observe.body) };
    }
    return {
      ctx,
      admin,
      mentor,
      student,
      studentB,
      other,
      a,
      m,
      s,
      o,
      b,
      enrollmentId,
      enrollmentB,
      p,
      pb,
      code,
      diagnostic,
      guided,
      independent,
      assessment,
    };
  } catch (e) {
    await ctx.close();
    throw e;
  }
}
