import { randomUUID } from 'node:crypto';
import { testApp, valueId } from '../helpers/test-app';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
import { LessonStateService } from '../../apps/api/src/modules/scheduling/lesson-state.service';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import { AssessmentsService } from '../../apps/api/src/modules/learning/application/assessments.service';
import { AssignmentsService } from '../../apps/api/src/modules/learning/application/assignments.service';
import { SKILLS } from '../../apps/api/src/modules/learning/domain/learning-policy';
import { LOAD_USERS } from './config';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';

const HOUR = 3600000,
  DAY = 24 * HOUR;
export async function loadFixture() {
  const ctx = await testApp();
  try {
    const empty = (await ctx.fixtures.query<{ n: number }>('SELECT count(*)::int AS n FROM users'))
      .rows[0]?.n;
    if (empty !== 0)
      throw new Error('Load fixture requires a newly migrated empty database; never reset/reseed');
    const anchor = new Date();
    ctx.clock.instant = anchor;
    const academics = ctx.app.get(AcademicsService),
      availability = ctx.app.get(AvailabilityService),
      billing = ctx.app.get(BillingService);
    const booking = ctx.app.get(BookingService),
      state = ctx.app.get(LessonStateService);
    const plans = ctx.app.get(PlansService),
      assessments = ctx.app.get(AssessmentsService),
      assignments = ctx.app.get(AssignmentsService);
    const admin = await ctx.actor('admin');
    const course = await academics.createCourse(admin, {
      code: randomUUID(),
      title: 'Synthetic representative load fixture',
      package_units: 200,
      price_vnd: 20000000,
    });
    const future = Math.ceil((anchor.getTime() + DAY) / HOUR) * HOUR;
    const raceCourse = await academics.createCourse(admin, {
      code: randomUUID(),
      title: 'Synthetic contention-only enrollments',
      package_units: 1,
      price_vnd: 100000,
    });
    let sharedTeacher: Actor | undefined;
    let raceAvailabilityId = '';
    const users = [];
    const itemData = SKILLS.map((skill) => ({
      skill,
      objective: `Synthetic ${skill} objective`,
      target_score: 80,
      target_date: null,
    }));
    for (let i = 0; i < LOAD_USERS; i++) {
      ctx.clock.instant = anchor;
      const student = await ctx.actor('student'),
        teacher = await ctx.actor('teacher');
      sharedTeacher ??= teacher;
      const enrollment = await academics.createEnrollment(admin, {
        student_id: student.id,
        mentor_id: teacher.id,
        course_id: course.id,
      });
      const receipt = await billing.create(
        admin,
        {
          enrollment_id: enrollment.id,
          amount_vnd: 20000000,
          credit_units: 200,
          method: 'cash',
          reference: randomUUID(),
        },
        randomUUID(),
      );
      await billing.action(
        admin,
        valueId(receipt.body),
        { version: 1, reason: 'Synthetic load receipt' },
        'confirm',
        randomUUID(),
      );
      for (let n = 0; n < 6; n++) {
        const start = anchor.getTime() - (21 - n * 2) * DAY;
        ctx.clock.instant = new Date(start - 3 * HOUR);
        const window = await availability.create(teacher, {
          teacher_id: teacher.id,
          starts_at: new Date(start).toISOString(),
          ends_at: new Date(start + HOUR).toISOString(),
        });
        const lesson = await booking.book(
          student,
          {
            enrollment_id: enrollment.id,
            availability_id: window.id,
            starts_at: new Date(start).toISOString(),
          },
          randomUUID(),
        );
        ctx.clock.instant = new Date(start + HOUR);
        await state.complete(
          teacher,
          valueId(lesson.body),
          {
            version: 1,
            attendance: n === 5 ? 'no_show' : 'attended',
            summary: 'Synthetic historical lesson summary',
          },
          randomUUID(),
        );
      }
      ctx.clock.instant = anchor;
      const window = await availability.create(teacher, {
        teacher_id: teacher.id,
        starts_at: new Date(future).toISOString(),
        ends_at: new Date(future + 7 * DAY).toISOString(),
      });
      if (i === 0) raceAvailabilityId = window.id;
      const raceEnrollment = await academics.createEnrollment(admin, {
        student_id: student.id,
        mentor_id: sharedTeacher.id,
        course_id: raceCourse.id,
      });
      const raceReceipt = await billing.create(
        admin,
        {
          enrollment_id: raceEnrollment.id,
          amount_vnd: 100000,
          credit_units: 1,
          method: 'cash',
          reference: randomUUID(),
        },
        randomUUID(),
      );
      await billing.action(
        admin,
        valueId(raceReceipt.body),
        { version: 1, reason: 'Synthetic contention credit' },
        'confirm',
        randomUUID(),
      );
      let latestPlan: { id: string; version: number } | null = null;
      for (let n = 0; n < 3; n++) {
        latestPlan = await plans.create(teacher, enrollment.id, {
          goal: `Synthetic plan revision ${n + 1}`,
          items: itemData,
          base_plan_id: latestPlan?.id ?? null,
          base_version: latestPlan?.version ?? 0,
        });
        if (n < 2) {
          await plans.publish(
            teacher,
            latestPlan.id,
            { version: latestPlan.version },
            randomUUID(),
          );
          latestPlan = { id: latestPlan.id, version: latestPlan.version + 1 };
        }
      }
      let baseline = '';
      for (let n = 0; n < 3; n++) {
        ctx.clock.instant = new Date(anchor.getTime() - (21 - n * 7) * DAY);
        const assessment = await assessments.create(teacher, {
          enrollment_id: enrollment.id,
          rubric_version: 'internal-v1',
          scores: SKILLS.map((skill) => ({
            skill,
            score: 40 + n * 15,
            rationale: 'Synthetic published scoring evidence',
          })),
          comment: 'Synthetic published measurement',
        });
        if (n === 0) baseline = assessment.id;
        await assessments.publish(teacher, assessment.id, { version: 1 }, randomUUID());
      }
      ctx.clock.instant = anchor;
      const correction = await assessments.correct(teacher, baseline, {
        reason: 'Synthetic correction exercise',
        scores: SKILLS.map((skill) => ({
          skill,
          score: 45,
          rationale: 'Synthetic corrected evidence',
        })),
        comment: 'Corrected synthetic baseline',
      });
      await assessments.publish(teacher, correction.id, { version: 1 }, randomUUID());
      await assessments.create(teacher, {
        enrollment_id: enrollment.id,
        rubric_version: 'internal-v1',
        scores: SKILLS.map((skill) => ({ skill, score: 97, rationale: 'Synthetic private draft' })),
        comment: 'Must stay private',
      });
      for (let n = 0; n < 3; n++) {
        const assignment = await assignments.create(teacher, {
          enrollment_id: enrollment.id,
          title: `Synthetic assignment ${n}`,
          instructions: 'Give examples in your own words',
          due_at: new Date(anchor.getTime() + 7 * DAY).toISOString(),
        });
        if (n < 2) {
          const submitted = await assignments.submit(student, assignment.id, {
            answer_text: 'Synthetic learner answer',
            answer_url: null,
            version: 0,
          });
          if (n === 0)
            await assignments.review(teacher, submitted.body.id, {
              score: 75,
              feedback: 'Synthetic teacher feedback',
              version: 1,
            });
        }
        // Delivered history is explicit fixture data; no delivery bypass exists in the measured API.
        await ctx.fixtures.query(
          "INSERT INTO notifications(id,user_id,dedupe_key,title,body,due_at,status,delivered_at) VALUES($1,$2,$3,'Synthetic past reminder','Synthetic notification history',$4,'delivered',$5)",
          [randomUUID(), student.id, randomUUID(), new Date(anchor.getTime() - HOUR), anchor],
        );
      }
      users.push({
        student,
        enrollmentId: enrollment.id,
        availabilityId: window.id,
        nextSlot: 0,
        contentionEnrollmentId: raceEnrollment.id,
        raceAvailabilityId,
      });
    }
    ctx.clock.instant = anchor;
    await ctx.fixtures.query('ANALYZE');
    return { users, future, origin: ctx.config.env.APP_ORIGIN, client: ctx.client };
  } finally {
    await ctx.close();
  }
}
