import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { objectBody, type testApp } from '../helpers/test-app';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { expectedAnswersForAiExam } from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';
import type { AiExamSnapshotV2 } from '../../apps/api/src/modules/first-conversation/ai-assessment.types';
import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import { PceApprovalService } from '../../apps/api/src/modules/pce/application/pce-approval.service';
export async function placementClass(
  ctx: Awaited<ReturnType<typeof testApp>>,
  online = true,
  writing = { task1: '', task2: '' },
) {
  const student = await ctx.actor('student'),
    teacher = await ctx.actor('teacher');
  if (online) ctx.config.env.PLACEMENT_STUDENT_IDS.push(student.id);
  const course = randomUUID(),
    enrollment = randomUUID(),
    availability = randomUUID(),
    lesson = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'English at work',8,1200000)",
    [course, 'WK-' + course.slice(0, 8)],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
 VALUES($1,$2,$3,$4,'English at work',8,1200000)`,
    [enrollment, student.id, teacher.id, course],
  );
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,'2026-10-20T09:00Z','2026-10-20T10:00Z')`,
    [availability, teacher.id],
  );
  await ctx.fixtures.query(
    "INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) VALUES($1,$2,$3,'2026-10-20T09:00Z')",
    [lesson, enrollment, availability],
  );
  let id: string | null = null,
    rev = 0;
  if (online) {
    await ctx.fixtures.query(
      `INSERT INTO first_conversation_sessions(student_id,step,assessment_mode,answers) VALUES($1,'portrait','ai_unique','{"goal":"work"}')`,
      [student.id],
    );
    const service = ctx.app.get(FirstConversationAssessmentService);
    await service.update(student, { action: 'start', mode: 'ai_unique' }, randomUUID());
    const initial = await service.get(student);
    assert.ok(initial.session && initial.attempt_id);
    const snapshot = (
      await ctx.fixtures.query<{ ai_exam_snapshot: AiExamSnapshotV2 }>(
        'SELECT ai_exam_snapshot FROM first_conversation_assessments WHERE student_id=$1',
        [student.id],
      )
    ).rows[0]?.ai_exam_snapshot;
    assert.ok(snapshot);
    await service.update(
      student,
      {
        action: 'submit_ai_assessment',
        version: initial.session.version,
        responses: expectedAnswersForAiExam(snapshot, student.id),
        writing_drafts: writing,
      },
      randomUUID(),
    );
    id = initial.attempt_id;
    rev = 1;
  }
  const tutor = await ctx.client(teacher);
  const route = '/api/v1/lessons/' + lesson + '/placement-';
  async function post(suffix: string, body: unknown) {
    const res = await tutor.request('POST', route + suffix, body, {
      'Idempotency-Key': randomUUID(),
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return objectBody(res.body);
  }
  async function observe(skill: 'reading' | 'speaking', pass: boolean, transfer = false) {
    const fields =
      skill === 'reading'
        ? transfer
          ? { day: 'Monday', time: '09:15' }
          : { day: 'Thursday', time: '14:30' }
        : transfer
          ? { day: 'Tuesday', time: '16:00' }
          : { day: 'Friday', time: '10:00' };
    const row = await post('observations', {
      attempt_id: id,
      expected_revision: rev,
      skill,
      phase: transfer ? 'transfer' : 'independent',
      task_version: skill + (transfer ? '-transfer' : '') + '-v1',
      fields: pass ? fields : { ...fields, time: 'private incorrect time' },
      support: [],
    });
    id = String(row.attempt_id);
    rev = Number(row.revision);
  }
  const confirm = () =>
    post('decision', {
      attempt_id: id,
      evidence_version: rev,
      action: 'confirm',
      rationale: 'private teacher note',
    });
  const planner = ctx.app.get(CurriculumPlannerService),
    approval = ctx.app.get(PceApprovalService);
  const draft = () => planner.triggerStage2Module1(enrollment, student.id);
  const moduleRow = async (mid: string) =>
    objectBody(
      (
        await ctx.db.query(
          'SELECT m.version,m.status,m.title,l.plan_json FROM curriculum_modules m JOIN curriculum_lessons l ON l.module_id=m.id WHERE m.id=$1 ORDER BY lesson_index LIMIT 1',
          [mid],
        )
      ).rows[0],
    );
  const approve = async (mid: string) =>
    approval.reviewModule(teacher, mid, {
      version: Number((await moduleRow(mid)).version),
      action: 'approve',
    });
  const view = async () => objectBody((await tutor.request('GET', route + 'verification')).body);
  return {
    student,
    teacher,
    lesson,
    enrollment,
    observe,
    confirm,
    planner,
    draft,
    moduleRow,
    approve,
    view,
    attempt: () => String(id),
  };
}
