import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { validateMeetingUrl } from '../../apps/api/src/shared/validation/meeting-url';
import { demoDatabase, demoPassword } from '../local-guards';

const HOUR = 3600000,
  DAY = 24 * HOUR;

// A fresh, explicitly opted-in local database only. Historical rows allow the ordinary
// completion/revision workflow to be tried immediately, without changing the runtime Clock.
export async function seedPersonalizedDemo(env: NodeJS.ProcessEnv, now = new Date()) {
  const url = demoDatabase(env),
    password = demoPassword.parse(env.DEMO_PASSWORD);
  const email = env.BOOTSTRAP_ADMIN_EMAIL;
  if (!email?.endsWith('@example.invalid'))
    throw new Error('Explicit synthetic bootstrap admin email required');
  if (!Number.isFinite(now.getTime())) throw new Error('Valid seed time required');
  const previewRoom = env.DEMO_FIRST_PURCHASE_MEETING_URL?.trim();
  const meetingUrl = previewRoom
    ? validateMeetingUrl(previewRoom, env.MEETING_HOSTS ?? 'meet.google.com,zoom.us')
    : null;
  const hash = await new PasswordHasher().hash(password);
  const db = new Client({ connectionString: url.href, connectionTimeoutMillis: 3000 });
  const manifestPath = resolve('.data/demo', url.pathname.slice(1) + '.json');
  let ownedManifest = false;
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock($1)', [741902312]);
    const admin = (
      await db.query<{ id: string }>(
        `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.email=$1 AND r.role='admin' AND u.status='active'`,
        [email],
      )
    ).rows[0];
    const occupied = (
      await db.query<{ occupied: boolean }>(
        `SELECT ((SELECT count(*) FROM users)<>1 OR EXISTS(SELECT 1 FROM courses) OR EXISTS(SELECT 1 FROM enrollments) OR EXISTS(SELECT 1 FROM teacher_profiles) OR EXISTS(SELECT 1 FROM student_profiles)) AS occupied`,
      )
    ).rows[0];
    if (!admin || occupied?.occupied !== false)
      throw new Error('Seed requires a migrated database containing only its bootstrap admin');
    await db.query('UPDATE users SET display_name=$1 WHERE id=$2', [
      'Quản trị FluentDuo',
      admin.id,
    ]);
    const accounts = {
      teacher: { id: randomUUID(), email: 'lan@example.invalid', name: 'Nguyễn Lan' },
      other_teacher: { id: randomUUID(), email: 'nam@example.invalid', name: 'Trần Nam' },
      student: { id: randomUUID(), email: 'minh@example.invalid', name: 'Lê Minh' },
    };
    for (const [key, account] of Object.entries(accounts)) {
      const role = key === 'student' ? 'student' : 'teacher';
      await db.query(
        'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
        [account.id, account.email, hash, account.name],
      );
      await db.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [account.id, role]);
      if (role === 'teacher')
        await db.query(
          'INSERT INTO teacher_profiles(user_id,bio,default_meeting_url) VALUES($1,$2,$3)',
          [
            account.id,
            'Hướng dẫn luyện nói và viết trong công việc.',
            key === 'teacher' ? meetingUrl : null,
          ],
        );
      else
        await db.query('INSERT INTO student_profiles(user_id,target_description) VALUES($1,$2)', [
          account.id,
          'Trình bày đề xuất và giải thích lý do trong công việc.',
        ]);
    }
    const course = randomUUID(),
      enrollment = randomUUID(),
      payment = randomUUID();
    const title = 'Tiếng Anh giao tiếp trong công việc';
    await db.query(
      'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,6,1800000)',
      [course, 'WORK-06', title],
    );
    await db.query(
      'INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,$5,6,1800000)',
      [enrollment, accounts.student.id, accounts.teacher.id, course, title],
    );
    await db.query(
      `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at) VALUES($1,$2,1800000,6,'bank_transfer',$3,'confirmed',$4,$5)`,
      [payment, enrollment, 'WORK-06-001', admin.id, now],
    );
    await db.query('INSERT INTO credit_movements(id,payment_id,actor_id) VALUES($1,$2,$3)', [
      randomUUID(),
      payment,
      admin.id,
    ]);
    const past = new Date(Math.floor((now.getTime() - 3 * HOUR) / HOUR) * HOUR);
    const future = new Date(Math.ceil((now.getTime() + DAY) / HOUR) * HOUR);
    const pastAvailability = randomUUID(),
      lesson = randomUUID();
    await db.query(
      'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
      [pastAvailability, accounts.teacher.id, past, new Date(past.getTime() + HOUR)],
    );
    await db.query(
      'INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) VALUES($1,$2,$3,$4)',
      [lesson, enrollment, pastAvailability, past],
    );
    await db.query('INSERT INTO credit_movements(id,lesson_id,actor_id) VALUES($1,$2,$3)', [
      randomUUID(),
      lesson,
      accounts.student.id,
    ]);
    for (const teacher of [accounts.teacher, accounts.other_teacher])
      await db.query(
        'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
        [randomUUID(), teacher.id, future, new Date(future.getTime() + 4 * HOUR)],
      );

    const plan = randomUUID(),
      speaking = randomUUID(),
      writing = randomUUID(),
      baseline = randomUUID();
    const weekAgo = new Date(now.getTime() - 7 * DAY);
    await db.query(
      `INSERT INTO learning_plans(id,enrollment_id,author_id,revision,goal,status,published_at) VALUES($1,$2,$3,1,$4,'published',$5)`,
      [
        plan,
        enrollment,
        accounts.teacher.id,
        'Trình bày đề xuất, giải thích lý do và trả lời câu hỏi trong cuộc họp.',
        weekAgo,
      ],
    );
    for (const [id, sequence, skill, objective] of [
      [speaking, 1, 'speaking', 'Trình bày đề xuất kèm lý do và ví dụ.'],
      [writing, 2, 'writing', 'Viết email nêu đề xuất và lý do.'],
    ])
      await db.query(
        'INSERT INTO learning_plan_items(id,plan_id,sequence_no,skill,objective,target_score,target_date) VALUES($1,$2,$3,$4,$5,75,$6)',
        [
          id,
          plan,
          sequence,
          skill,
          objective,
          new Date(now.getTime() + 7 * DAY).toISOString().slice(0, 10),
        ],
      );
    await db.query(
      `INSERT INTO assessments(id,enrollment_id,assessor_id,rubric_version,status,assessed_at,published_at,comment) VALUES($1,$2,$3,'internal-v1','draft',$4,NULL,$5)`,
      [
        baseline,
        enrollment,
        accounts.teacher.id,
        weekAgo,
        'Cần luyện cách nối ý và giải thích lý do bằng ví dụ cụ thể.',
      ],
    );
    for (const skill of ['listening', 'speaking', 'reading', 'writing'])
      await db.query(
        'INSERT INTO assessment_scores(assessment_id,skill,score,rationale) VALUES($1,$2,40,$3)',
        [baseline, skill, 'Cần câu hỏi gợi ý để giải thích lý do và đưa ví dụ.'],
      );
    await db.query(
      `UPDATE assessments SET status='published',published_at=$2,version=version+1 WHERE id=$1`,
      [baseline, weekAgo],
    );
    const assignment = randomUUID(),
      submission = randomUUID();
    const created = new Date(now.getTime() - 3 * DAY),
      submitted = new Date(now.getTime() - 2 * DAY),
      reviewed = new Date(now.getTime() - 36 * HOUR),
      due = new Date(now.getTime() - DAY);
    const answer = 'I suggest moving the meeting.',
      feedback = 'Cần bổ sung lý do và ví dụ cho đề xuất.';
    await db.query(
      'INSERT INTO assignments(id,enrollment_id,teacher_id,title,instructions,due_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        assignment,
        enrollment,
        accounts.teacher.id,
        'Email đề xuất đổi lịch họp',
        'Viết đề xuất đổi lịch họp, giải thích lý do và đưa một ví dụ từ công việc.',
        due,
        created,
      ],
    );
    await db.query('INSERT INTO assignment_learning_goals(assignment_id,item_id) VALUES($1,$2)', [
      assignment,
      writing,
    ]);
    await db.query('INSERT INTO lesson_learning_goals(lesson_id,item_id) VALUES($1,$2)', [
      lesson,
      speaking,
    ]);
    // Use the same projection transitions as runtime so snapshot triggers remain active.
    await db.query(
      'INSERT INTO submissions(id,assignment_id,answer_text,submitted_at) VALUES($1,$2,$3,$4)',
      [submission, assignment, answer, submitted],
    );
    await db.query(
      'UPDATE submissions SET reviewer_id=$1,reviewed_at=$2,score=40,feedback=$3,version=2 WHERE id=$4',
      [accounts.teacher.id, reviewed, feedback, submission],
    );
    await db.query(
      `INSERT INTO learning_goal_evidence(id,item_id,submission_id,source_version,source_excerpt,source_score,attainment,comment,recorded_by,created_at) VALUES($1,$2,$3,2,$4,40,'needs_practice',$5,$6,$7)`,
      [
        randomUUID(),
        writing,
        submission,
        answer + '\n' + feedback,
        'Chưa giải thích lý do đổi lịch.',
        accounts.teacher.id,
        reviewed,
      ],
    );
    await db.query(
      `INSERT INTO audit_events(id,actor_id,action,entity_type,trace_id,safe_metadata) VALUES($1,$2,'demo.seeded','demo',$3,$4)`,
      [
        randomUUID(),
        admin.id,
        randomUUID(),
        JSON.stringify({ reason: 'Explicit local personalized demo fixture, atomic seed' }),
      ],
    );
    const manifest = {
      database: url.pathname.slice(1),
      seeded_at: now.toISOString(),
      accounts,
      enrollment_id: enrollment,
      lesson_id: lesson,
      assignment_id: assignment,
      submission_id: submission,
      published_plan_id: plan,
      speaking_item_id: speaking,
      writing_item_id: writing,
      baseline_assessment_id: baseline,
      future_from: future.toISOString(),
      future_to: new Date(future.getTime() + 4 * HOUR).toISOString(),
    };
    await mkdir(resolve('.data/demo'), { recursive: true });
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
    ownedManifest = true;
    await db.query('COMMIT');
    return { manifest, manifestPath, courseId: course };
  } catch (error) {
    await db.query('ROLLBACK');
    if (ownedManifest) await rm(manifestPath);
    throw error;
  } finally {
    await db.end();
  }
}
