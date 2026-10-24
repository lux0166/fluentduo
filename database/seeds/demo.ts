import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { demoDatabase, demoPassword } from '../local-guards';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const SKILLS = ['listening', 'speaking', 'reading', 'writing'] as const;

export async function seedDemo(env: NodeJS.ProcessEnv, now = new Date()) {
  const url = demoDatabase(env);
  const password = demoPassword.parse(env.DEMO_PASSWORD);
  const adminEmail = env.BOOTSTRAP_ADMIN_EMAIL;
  if (!adminEmail?.endsWith('@example.invalid'))
    throw new Error('Explicit synthetic bootstrap admin email required');
  const hash = await new PasswordHasher().hash(password);
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 3000 });
  const manifestPath = resolve('.data/demo', `${url.pathname.slice(1)}.json`);
  let ownedManifest = false;
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [741902312]);
    // Only the freshly bootstrapped admin may exist. Never reset or merge existing demo data.
    const admin = (
      await client.query<{ id: string }>(
        `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.email=$1 AND r.role='admin' AND u.status='active'`,
        [adminEmail],
      )
    ).rows[0];
    const occupied = await client.query<{ occupied: boolean }>(
      `SELECT ((SELECT count(*) FROM users) <> 1 OR EXISTS(SELECT 1 FROM courses) OR EXISTS(SELECT 1 FROM enrollments) OR EXISTS(SELECT 1 FROM teacher_profiles) OR EXISTS(SELECT 1 FROM student_profiles)) AS occupied`,
    );
    if (!admin || occupied.rows[0]?.occupied !== false)
      throw new Error('Seed requires a migrated database containing only its bootstrap admin');

    const accounts = {
      teacher: { id: randomUUID(), email: 'lan@example.invalid', name: 'Lan (demo)' },
      other_teacher: { id: randomUUID(), email: 'nam@example.invalid', name: 'Nam (demo)' },
      student: { id: randomUUID(), email: 'minh@example.invalid', name: 'Minh (demo)' },
      other_student: { id: randomUUID(), email: 'hoa@example.invalid', name: 'Hoa (demo)' },
    };
    for (const [key, user] of Object.entries(accounts)) {
      const role = key.includes('teacher') ? 'teacher' : 'student';
      await client.query(
        `INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)`,
        [user.id, user.email, hash, user.name],
      );
      await client.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [user.id, role]);
      if (role === 'teacher')
        await client.query('INSERT INTO teacher_profiles(user_id,bio) VALUES($1,$2)', [
          user.id,
          'Synthetic demo teacher; no real personal data',
        ]);
      else
        await client.query(
          'INSERT INTO student_profiles(user_id,target_description) VALUES($1,$2)',
          [user.id, 'Practice clear communication (demo)'],
        );
    }

    const pastStart = new Date(Math.floor((now.getTime() - DAY_MS) / HOUR_MS) * HOUR_MS);
    const futureStart = new Date(Math.ceil((now.getTime() + DAY_MS) / HOUR_MS) * HOUR_MS);
    const futureEnd = new Date(futureStart.getTime() + 8 * HOUR_MS);
    const enrollments = [];
    for (const [student, teacher, units] of [
      [accounts.student, accounts.teacher, 12],
      [accounts.other_student, accounts.other_teacher, 3],
    ] as const) {
      const courseId = randomUUID(),
        enrollmentId = randomUUID(),
        paymentId = randomUUID();
      const pastAvailability = randomUUID(),
        futureAvailability = randomUUID(),
        lessonId = randomUUID();
      const title = `Demo package ${units} lessons`;
      await client.query(
        'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,$4,$5)',
        [courseId, `DEMO-${units}`, title, units, units * 100000],
      );
      await client.query(
        `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [enrollmentId, student.id, teacher.id, courseId, title, units, units * 100000],
      );
      await client.query(
        `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at) VALUES($1,$2,$3,$4,'cash',$5,'confirmed',$6,$7)`,
        [paymentId, enrollmentId, units * 100000, units, `DEMO-${paymentId}`, admin.id, now],
      );
      await client.query(
        `INSERT INTO credit_entries(id,enrollment_id,payment_id,kind,available_delta,reserved_delta,consumed_delta,actor_id) VALUES($1,$2,$3,'grant',$4,0,0,$5)`,
        [randomUUID(), enrollmentId, paymentId, units, admin.id],
      );
      for (const [id, start, end] of [
        [pastAvailability, pastStart, new Date(pastStart.getTime() + HOUR_MS)],
        [futureAvailability, futureStart, futureEnd],
      ] as const)
        await client.query(
          'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
          [id, teacher.id, start, end],
        );
      // This explicitly labelled historical fixture lets the ordinary completion endpoint be
      // demonstrated immediately. No runtime clock override or auth bypass is installed.
      await client.query(
        `INSERT INTO lessons(id,enrollment_id,student_id,teacher_id,availability_id,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [
          lessonId,
          enrollmentId,
          student.id,
          teacher.id,
          pastAvailability,
          pastStart,
          new Date(pastStart.getTime() + HOUR_MS),
        ],
      );
      await client.query(
        `INSERT INTO credit_entries(id,enrollment_id,lesson_id,kind,available_delta,reserved_delta,consumed_delta,actor_id) VALUES($1,$2,$3,'reserve',-1,1,0,$4)`,
        [randomUUID(), enrollmentId, lessonId, student.id],
      );
      enrollments.push({
        id: enrollmentId,
        student_id: student.id,
        teacher_id: teacher.id,
        past_lesson_id: lessonId,
        future_availability_id: futureAvailability,
      });
    }
    const main = enrollments[0];
    if (!main) throw new Error('Missing main demo enrollment');
    const planId = randomUUID(),
      draftPlanId = randomUUID();
    for (const [id, revision, status] of [
      [planId, 1, 'published'],
      [draftPlanId, 2, 'draft'],
    ] as const) {
      await client.query(
        `INSERT INTO learning_plans(id,enrollment_id,author_id,revision,goal,status,published_at) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [
          id,
          main.id,
          accounts.teacher.id,
          revision,
          'Communicate confidently (synthetic demo)',
          status,
          status === 'published' ? now : null,
        ],
      );
      for (const [index, skill] of SKILLS.entries())
        await client.query(
          `INSERT INTO learning_plan_items(id,plan_id,sequence_no,skill,objective,target_score,target_date) VALUES($1,$2,$3,$4,$5,80,$6)`,
          [
            randomUUID(),
            id,
            index + 1,
            skill,
            `Practice ${skill} with examples`,
            new Date(now.getTime() + 28 * DAY_MS).toISOString().slice(0, 10),
          ],
        );
    }
    const baselineId = randomUUID(),
      correctionId = randomUUID();
    for (const [id, daysAgo, score, status, rubric, supersedes] of [
      [baselineId, 21, 40, 'published', 'internal-v1', null],
      [randomUUID(), 14, 55, 'published', 'internal-v1', null],
      [randomUUID(), 7, 65, 'published', 'internal-v1', null],
      [correctionId, 21, 45, 'published', 'internal-v1', baselineId],
      [randomUUID(), 1, 95, 'draft', 'internal-v1', null],
      [randomUUID(), 1, 99, 'published', 'historical-demo-v0', null],
    ] as const) {
      await client.query(
        `INSERT INTO assessments(id,enrollment_id,assessor_id,rubric_version,status,assessed_at,published_at,supersedes_id,correction_reason,comment) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          main.id,
          accounts.teacher.id,
          rubric,
          status,
          new Date(now.getTime() - daysAgo * DAY_MS),
          status === 'published' ? now : null,
          supersedes,
          supersedes ? 'Corrected synthetic baseline' : null,
          'Synthetic demo assessment; no external certification claim',
        ],
      );
      for (const skill of SKILLS)
        await client.query(
          'INSERT INTO assessment_scores(assessment_id,skill,score,rationale) VALUES($1,$2,$3,$4)',
          [id, skill, score, 'Synthetic demo evidence'],
        );
    }
    await client.query(
      `INSERT INTO audit_events(id,actor_id,action,entity_type,trace_id,safe_metadata) VALUES($1,$2,'demo.seeded','demo',$3,$4)`,
      [
        randomUUID(),
        admin.id,
        randomUUID(),
        JSON.stringify({ reason: 'Explicit local demo fixture, atomic seed' }),
      ],
    );
    const manifest = {
      database: url.pathname.slice(1),
      seeded_at: now.toISOString(),
      accounts,
      enrollments,
      published_plan_id: planId,
      draft_plan_id: draftPlanId,
      baseline_correction_id: correctionId,
      future_from: futureStart.toISOString(),
      future_to: futureEnd.toISOString(),
    };
    await mkdir(resolve('.data/demo'), { recursive: true });
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
    ownedManifest = true;
    await client.query('COMMIT');
    return { manifest, manifestPath };
  } catch (error) {
    await client.query('ROLLBACK');
    if (ownedManifest) await rm(manifestPath);
    throw error;
  } finally {
    await client.end();
  }
}
