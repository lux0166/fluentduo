import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { studyActivitiesOutput } from '../../apps/api/src/modules/ai/ai-practice.dto';
import { learningHistoryOutput } from '../../apps/api/src/modules/audit/learning-history.contract';
import { testApp, valueId, valueVersion } from '../helpers/test-app';

test('A1/A2/A3 live PostgreSQL: lesson proof RBAC & locks, heatmap-to-drilldown parity across all 10 tables, and unified learning history pagination', async () => {
  const ctx = await testApp();
  ctx.clock.instant = new Date('2026-11-24T12:00:00.000Z'); // 2026-11-24 19:00+07
  try {
    const admin = await ctx.actor('admin');
    const mentor = await ctx.actor('teacher');
    const lessonTeacher = await ctx.actor('teacher');
    const unrelatedTeacher = await ctx.actor('teacher');
    const student = await ctx.actor('student');
    const outsiderStudent = await ctx.actor('student');

    const academics = ctx.app.get(AcademicsService);
    const course = await academics.createCourse(admin, {
      code: `SP-${randomUUID().slice(0, 8)}`,
      title: 'Study Proof Live PG Course',
      package_units: 12,
      price_vnd: 1_200_000,
    });
    const enrollment = await academics.createEnrollment(admin, {
      student_id: student.id,
      mentor_id: mentor.id,
      course_id: course.id,
    });

    const aClient = await ctx.client(admin);
    const mClient = await ctx.client(mentor);
    const tClient = await ctx.client(lessonTeacher);
    const utClient = await ctx.client(unrelatedTeacher);
    const sClient = await ctx.client(student);
    const osClient = await ctx.client(outsiderStudent);

    // 1. Lessons straddling Asia/Ho_Chi_Minh midnight boundary (17:00Z = 00:00+07)
    const availId = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
       VALUES ($1, $2, '2026-11-23T14:00:00Z', '2026-11-25T10:00:00Z')`,
      [availId, lessonTeacher.id],
    );

    const lessonId = randomUUID();
    const prevDayLessonId = randomUUID();
    const nextDayLessonId = randomUUID();
    const cancelledLessonId = randomUUID();
    const noShowLessonId = randomUUID();

    await ctx.fixtures.query(
      `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, duration_minutes, status, ended_at, cancellation_policy, cancellation_reason, cancelled_at, version)
       VALUES
         ($1, $2, $3, '2026-11-23T16:05:00Z', 60, 'completed', '2026-11-23T17:05:00Z', NULL, NULL, NULL, 2),
         ($4, $2, $3, '2026-11-23T15:00:00Z', 60, 'completed', '2026-11-23T16:59:00Z', NULL, NULL, NULL, 2),
         ($5, $2, $3, '2026-11-24T16:00:00Z', 60, 'completed', '2026-11-24T17:00:00Z', NULL, NULL, NULL, 2),
         ($6, $2, $3, '2026-11-24T04:00:00Z', 60, 'cancelled', NULL, 'refundable', 'Học viên xin hủy sớm', '2026-11-23T10:00:00Z', 2),
         ($7, $2, $3, '2026-11-24T06:00:00Z', 60, 'no_show', '2026-11-24T07:00:00Z', NULL, NULL, NULL, 2)`,
      [
        lessonId,
        enrollment.id,
        availId,
        prevDayLessonId,
        nextDayLessonId,
        cancelledLessonId,
        noShowLessonId,
      ],
    );

    await ctx.fixtures.query(
      `INSERT INTO lesson_notes(lesson_id, summary, strengths, improvements, version, updated_at)
       VALUES ($1, 'Buổi học rất tốt', 'Phát âm rõ', 'Chú ý chia động từ', 1, '2026-11-23T17:10:00Z')`,
      [lessonId],
    );
    await ctx.fixtures.query(
      `INSERT INTO lesson_classroom_sessions(lesson_id, provider, room_name, duration_seconds)
       VALUES ($1, 'webrtc_p2p', $2, 3000)`,
      [lessonId, `fd-lesson-${lessonId}`],
    );
    await ctx.fixtures.query(
      `INSERT INTO lesson_participant_events(lesson_id, user_id, role, event_type, occurred_at)
       VALUES
         ($1, $2, 'teacher', 'joined', '2026-11-23T16:05:00Z'),
         ($1, $3, 'student', 'joined', '2026-11-23T16:06:00Z'),
         ($1, $3, 'student', 'left', '2026-11-23T17:04:00Z'),
         ($1, $2, 'teacher', 'left', '2026-11-23T17:05:00Z')`,
      [lessonId, lessonTeacher.id, student.id],
    );
    await ctx.fixtures.query(
      `INSERT INTO lesson_classroom_scratchpads(lesson_id, shared_notes, vocab_items_json, version, updated_by, created_at, updated_at)
       VALUES ($1, 'Ghi chú sau buổi học', '[{"term":"follow up","meaning":"theo dõi tiếp"}]'::jsonb, 2, $2, '2026-11-23T16:20:00Z', '2026-11-23T17:02:00Z')`,
      [lessonId, lessonTeacher.id],
    );

    // === A1: Live HTTP RBAC + post-lesson edit locks ===
    for (const client of [sClient, tClient, mClient, aClient]) {
      const att = await client.request('GET', `/api/v1/lessons/${lessonId}/attendance-log`);
      assert.equal(att.status, 200, JSON.stringify(att.body));
      const pad = await client.request('GET', `/api/v1/lessons/${lessonId}/classroom/scratchpad`);
      assert.equal(pad.status, 200, JSON.stringify(pad.body));
      assert.equal((pad.body as { shared_notes: string }).shared_notes, 'Ghi chú sau buổi học');
    }
    for (const client of [osClient, utClient]) {
      assert.equal(
        (await client.request('GET', `/api/v1/lessons/${lessonId}/attendance-log`)).status,
        404,
      );
      assert.equal(
        (await client.request('GET', `/api/v1/lessons/${lessonId}/classroom/scratchpad`)).status,
        404,
      );
    }
    for (const closedId of [lessonId, cancelledLessonId, noShowLessonId]) {
      const putRes = await tClient.request(
        'PUT',
        `/api/v1/lessons/${closedId}/classroom/scratchpad`,
        {
          shared_notes: 'Attempt edit after close',
          vocab_items: [],
          version: closedId === lessonId ? 2 : 0,
        },
      );
      assert.equal(putRes.status, 409, JSON.stringify(putRes.body));
    }

    // 2. Assignment with revision cycle: Attempt 1 on 2026-11-23 (graded 65), Attempt 2 on 2026-11-24 (ungraded, then graded 92)
    const assignmentRes = await mClient.request('POST', '/api/v1/assignments', {
      enrollment_id: enrollment.id,
      title: 'Viết đoạn văn về năng lượng xanh',
      instructions: 'Viết 150 từ',
      due_at: '2026-11-30T12:00:00.000Z',
      focus_skill: 'writing',
    });
    assert.equal(assignmentRes.status, 201, JSON.stringify(assignmentRes.body));
    const assignmentId = valueId(assignmentRes.body);

    ctx.clock.instant = new Date('2026-11-23T10:00:00.000Z'); // 2026-11-23 17:00+07
    const sub1 = await sClient.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
      answer_text: 'Draft 1 answer',
      version: 0,
    });
    assert.equal(sub1.status, 201, JSON.stringify(sub1.body));
    const submissionId = valueId(sub1.body);

    ctx.clock.instant = new Date('2026-11-23T11:00:00.000Z');
    const rev1 = await mClient.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
      score: 65,
      feedback: 'Cần mở rộng ý',
      version: valueVersion(sub1.body),
    });
    assert.equal(rev1.status, 200, JSON.stringify(rev1.body));

    ctx.clock.instant = new Date('2026-11-23T12:00:00.000Z');
    const revReq = await mClient.request(
      'POST',
      `/api/v1/submissions/${submissionId}/revision-requests`,
      {
        instructions: 'Sửa lại câu kết',
        due_at: '2026-11-28T12:00:00.000Z',
        version: valueVersion(rev1.body),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(revReq.status, 201, JSON.stringify(revReq.body));

    ctx.clock.instant = new Date('2026-11-24T03:00:00.000Z'); // 2026-11-24 10:00+07
    const sub2 = await sClient.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
      answer_text: 'Draft 2 improved answer',
      version: valueVersion(rev1.body),
    });
    assert.equal(sub2.status, 200, JSON.stringify(sub2.body));

    // Verify Attempt 1 keeps its historical 65/100 score even while Attempt 2 is ungraded
    const act23BeforeGrade = studyActivitiesOutput.parse(
      (
        await sClient.request(
          'GET',
          `/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-23`,
        )
      ).body,
    );
    const attempt1Before = act23BeforeGrade.items.find((i) => i.kind === 'assignment');
    assert.equal(attempt1Before?.score, 65);
    assert.equal(attempt1Before?.result_label, 'Đã chấm · 65/100');

    // Now grade Attempt 2 as 92/100 and confirm Attempt 1 STILL reports 65/100 while Attempt 2 reports 92/100
    ctx.clock.instant = new Date('2026-11-24T03:30:00.000Z');
    const rev2 = await mClient.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
      score: 92,
      feedback: 'Cải thiện rất rõ',
      version: valueVersion(sub2.body),
    });
    assert.equal(rev2.status, 200, JSON.stringify(rev2.body));

    const act23AfterGrade = studyActivitiesOutput.parse(
      (
        await sClient.request(
          'GET',
          `/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-23`,
        )
      ).body,
    );
    assert.equal(act23AfterGrade.items.find((i) => i.kind === 'assignment')?.score, 65);

    // 3. AI practice session + succeeded attempt
    const practiceSessionId = randomUUID();
    const practiceAttemptId = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO ai_practice_sessions(id, enrollment_id, student_id, skill, mode, rubric_version, topic_title, difficulty_band, prompt_payload, status, provider_name, model_name, prompt_version, source_context_hash, created_at)
       VALUES ($1, $2, $3, 'reading', 'skill_practice', 'internal-v1', 'Năng lượng tái tạo', 'core', '{}'::jsonb, 'completed', 'deterministic_fixture', 'fixture-1', 'v1', 'hash-1', '2026-11-24T04:00:00Z')`,
      [practiceSessionId, enrollment.id, student.id],
    );
    await ctx.fixtures.query(
      `INSERT INTO ai_practice_attempts(id, session_id, attempt_number, submission_payload, overall_band_estimate, grading_mode, status, created_at, completed_at)
       VALUES ($1, $2, 1, '{}'::jsonb, 82.5, 'deterministic', 'succeeded', '2026-11-24T04:05:00Z', '2026-11-24T04:10:00Z')`,
      [practiceAttemptId, practiceSessionId],
    );

    // 4. Review card + review log
    const cardId = randomUUID();
    const logId = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO ai_practice_review_cards(id, enrollment_id, student_id, source_type, source_id, skill, category, prompt_front, answer_back, leitner_box, due_at, status, version)
       VALUES ($1, $2, $3, 'learner_saved', $1, 'reading', 'vocabulary', 'renewable energy', 'năng lượng tái tạo', 2, '2026-11-26T00:00:00Z', 'active', 1)`,
      [cardId, enrollment.id, student.id],
    );
    await ctx.fixtures.query(
      `INSERT INTO ai_practice_review_logs(id, card_id, enrollment_id, student_id, rating, recall_mode, previous_box, next_box, interval_days, reviewed_at)
       VALUES ($1, $2, $3, $4, 'good', 'flip', 1, 2, 2, '2026-11-24T05:00:00Z')`,
      [logId, cardId, enrollment.id, student.id],
    );

    // 5. Exam attempts: one graded (80%), one submitted pending teacher review (default 0% must NOT render as 0%)
    const paperRow = (
      await ctx.fixtures.query<{ id: string }>('SELECT id FROM exam_papers LIMIT 1')
    ).rows[0];
    assert.ok(paperRow);
    const examGradedId = randomUUID();
    const examPendingId = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO exam_attempts(id, paper_id, enrollment_id, student_id, attempt_mode, status, total_score, max_score, percent_score, needs_teacher_review, started_at, submitted_at)
       VALUES
         ($1, $2, $3, $4, 'exam', 'graded', 8, 10, 80, FALSE, '2026-11-24T05:30:00Z', '2026-11-24T06:00:00Z'),
         ($5, $2, $3, $4, 'exam', 'submitted', 0, 10, 0, TRUE, '2026-11-24T06:30:00Z', '2026-11-24T07:00:00Z')`,
      [examGradedId, paperRow.id, enrollment.id, student.id, examPendingId],
    );

    // 6. AI conversations: completed band, completed malformed JSONB payload, and active turn_count=2
    const conv1Id = randomUUID();
    const conv2Id = randomUUID();
    const conv3Id = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO ai_practice_conversations(id, enrollment_id, student_id, scenario_kind, topic_title, persona_name, difficulty_band, status, turn_count, summary_payload, provider_name, model_name, created_at, completed_at)
       VALUES
         ($1, $2, $3, 'workplace', 'Họp dự án sáng', 'Alex', 'core', 'completed', 6, '{"estimated_score":7,"unit_label":"band","cefr_level":"B2"}'::jsonb, 'deterministic_fixture', 'fixture-1', '2026-11-24T07:10:00Z', '2026-11-24T07:20:00Z'),
         ($4, $2, $3, 'daily_life', 'Đặt lịch hẹn', 'Sam', 'foundation', 'completed', 4, '{"estimated_score":"not-a-num","unit_label":"điểm","cefr_level":"B1+"}'::jsonb, 'deterministic_fixture', 'fixture-1', '2026-11-24T07:30:00Z', '2026-11-24T07:40:00Z'),
         ($5, $2, $3, 'free_talk', 'Trò chuyện tự do', 'Alex', 'core', 'active', 2, NULL, 'deterministic_fixture', 'fixture-1', '2026-11-24T07:50:00Z', NULL)`,
      [conv1Id, enrollment.id, student.id, conv2Id, conv3Id],
    );

    // 7. PCE Module Evaluation
    const fwId = randomUUID();
    const modId = randomUUID();
    const pceEvalId = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO curriculum_frameworks(id, enrollment_id, student_id, entry_cefr, target_cefr, status, learner_profile_json, roadmap_json, validation_report_json, provenance)
       VALUES ($1, $2, $3, 'A2', 'B2', 'active', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'ai_live')`,
      [fwId, enrollment.id, student.id],
    );
    await ctx.fixtures.query(
      `INSERT INTO curriculum_modules(id, framework_id, module_index, title, target_cefr, status)
       VALUES ($1, $2, 1, 'Giao tiếp nơi công sở', 'B1', 'approved')`,
      [modId, fwId],
    );
    await ctx.fixtures.query(
      `INSERT INTO pce_module_evaluations(id, framework_id, module_id, enrollment_id, student_id, status, overall_score, achieved_cefr, mastery_decision, submitted_at, graded_at)
       VALUES ($1, $2, $3, $4, $5, 'graded', 78, 'B1', 'advance', '2026-11-24T08:00:00Z', '2026-11-24T08:30:00Z')`,
      [pceEvalId, fwId, modId, enrollment.id, student.id],
    );

    // 8–10. Milestones: Published learning plan + goal_evidence + published assessment
    ctx.clock.instant = new Date('2026-11-24T09:00:00.000Z');
    const planRes = await mClient.request(
      'POST',
      `/api/v1/enrollments/${enrollment.id}/learning-plans`,
      {
        goal: 'Đạt B2 trong 3 tháng',
        items: [{ skill: 'speaking', objective: 'Thuyết trình 3 phút rõ ràng' }],
        base_plan_id: null,
        base_version: 0,
      },
    );
    assert.equal(planRes.status, 201, JSON.stringify(planRes.body));
    const planId = valueId(planRes.body);
    const planItemId = (planRes.body as { items: Array<{ id: string }> }).items[0]?.id;
    assert.ok(planItemId);
    const pubPlan = await mClient.request(
      'POST',
      `/api/v1/learning-plans/${planId}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pubPlan.status, 200, JSON.stringify(pubPlan.body));

    await ctx.fixtures.query(
      `INSERT INTO lesson_learning_goals(lesson_id, item_id) VALUES ($1, $2)`,
      [lessonId, planItemId],
    );
    await ctx.fixtures.query(
      `INSERT INTO learning_goal_evidence(id, item_id, lesson_id, source_version, source_excerpt, source_score, attainment, comment, recorded_by, created_at)
       VALUES ($1, $2, $3, 1, 'Học viên trình bày rõ ý', 88, 'independent', 'Đạt chuẩn', $4, '2026-11-24T09:30:00Z')`,
      [randomUUID(), planItemId, lessonId, lessonTeacher.id],
    );

    const assessId = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO assessments(id, enrollment_id, assessor_id, rubric_version, status, assessed_at, comment, version, created_at)
       VALUES ($1, $2, $3, 'internal-v1', 'draft', '2026-11-24T09:45:00Z', 'Đánh giá tiến độ', 1, '2026-11-24T09:40:00Z')`,
      [assessId, enrollment.id, mentor.id],
    );
    await ctx.fixtures.query(
      `INSERT INTO assessment_scores(assessment_id, skill, score)
       VALUES ($1, 'speaking', 76), ($1, 'reading', 84), ($1, 'listening', 80), ($1, 'writing', 72)`,
      [assessId],
    );
    await ctx.fixtures.query(
      `UPDATE assessments SET status = 'published', published_at = '2026-11-24T09:50:00Z', version = 2 WHERE id = $1`,
      [assessId],
    );

    // Pin an audit_event into 2026-11-24 so A3 pagination tests true interleaving of audit_events + 5 self-study tables
    const auditEventId = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO audit_events(id, actor_id, action, entity_type, entity_id, trace_id, safe_metadata, created_at)
       VALUES ($1, $2, 'lesson.completed', 'lesson', $3, $4, '{"attendance":"attended"}'::jsonb, '2026-11-24T06:15:00.123456Z')`,
      [auditEventId, lessonTeacher.id, lessonId, randomUUID()],
    );

    ctx.clock.instant = new Date('2026-11-24T12:00:00.000Z');

    // === A2: Heatmap count === Study-activities day count (with VN midnight boundary) ===
    const summaryRes = await sClient.request(
      'GET',
      `/api/v1/ai-practice/study-summary?enrollment_id=${enrollment.id}`,
    );
    assert.equal(summaryRes.status, 200, JSON.stringify(summaryRes.body));
    const summary = summaryRes.body as {
      activity_heatmap: Array<{ date: string; activity_count: number }>;
    };
    const heat24 = summary.activity_heatmap.find((d) => d.date === '2026-11-24');
    assert.equal(heat24?.activity_count, 10);

    const act24Res = await sClient.request(
      'GET',
      `/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-24`,
    );
    assert.equal(act24Res.status, 200, JSON.stringify(act24Res.body));
    const act24 = studyActivitiesOutput.parse(act24Res.body);
    assert.equal(act24.total_count, heat24?.activity_count);

    // Verify per-item accuracy: graded vs pending exam, Band conversation, attempt 2 score
    assert.equal(act24.items.find((i) => i.kind === 'assignment')?.score, 92);
    assert.equal(act24.items.find((i) => i.id === examGradedId)?.result_label, '80% (8/10)');
    const pendingExam = act24.items.find((i) => i.id === examPendingId);
    assert.equal(pendingExam?.score, null);
    assert.equal(pendingExam?.result_label, 'Đã nộp · Chờ chấm điểm');
    assert.equal(
      act24.items.find((i) => i.id === conv1Id)?.result_label,
      'Band 7 · B2 · 6 lượt thoại',
    );

    // Verify include_milestones=true surfaces all 3 milestone tables
    const act24Milestones = studyActivitiesOutput.parse(
      (
        await sClient.request(
          'GET',
          `/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-24&include_milestones=true`,
        )
      ).body,
    );
    assert.equal(act24Milestones.total_count, 13);
    assert.equal(act24Milestones.counts_by_kind.assessment, 1);
    assert.equal(act24Milestones.counts_by_kind.learning_plan, 1);
    assert.equal(act24Milestones.counts_by_kind.goal_evidence, 1);

    // Verify RBAC on study-activities
    assert.equal(
      (
        await mClient.request(
          'GET',
          `/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-24`,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await tClient.request(
          'GET',
          `/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-24`,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await aClient.request(
          'GET',
          `/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-24`,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await utClient.request(
          'GET',
          `/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-24`,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await osClient.request(
          'GET',
          `/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-24`,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(
          `${ctx.base}/api/v1/ai-practice/study-activities?enrollment_id=${enrollment.id}&date=2026-11-24`,
          { signal: AbortSignal.timeout(10_000) },
        )
      ).status,
      401,
    );

    // === A3: Unified teacher/admin learning history with interleaved audit_events + 5 self-study tables & cursor pagination ===
    const paginated: Array<ReturnType<typeof learningHistoryOutput.parse>['items'][number]> = [];
    let cursor: string | null = null;
    for (let pageNo = 0; pageNo < 20; pageNo += 1) {
      const q = `?from=2026-11-24T00:00:00Z&to=2026-11-25T00:00:00Z&limit=2${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`;
      const res = await mClient.request(
        'GET',
        `/api/v1/enrollments/${enrollment.id}/learning-history${q}`,
      );
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const parsed = learningHistoryOutput.parse(res.body);
      paginated.push(...parsed.items);
      cursor = parsed.next_cursor;
      if (!cursor) break;
    }
    assert.equal(cursor, null);
    assert.equal(paginated.length, 9); // 1 audit_event + 1 ai_practice + 1 review_log + 2 exam + 3 ai_conversation + 1 pce_evaluation
    assert.equal(new Set(paginated.map((e) => e.id)).size, paginated.length);
    assert.ok(paginated.some((e) => e.id === auditEventId && e.entity_type === 'lesson'));

    // Pending exam omits misleading 0% score metadata; graded exam preserves scores
    const histPendingExam = paginated.find((e) => e.id === examPendingId);
    assert.equal(histPendingExam?.safe_metadata.score_percent, undefined);
    assert.equal(histPendingExam?.safe_metadata.score_value, undefined);
    const histGradedExam = paginated.find((e) => e.id === examGradedId);
    assert.equal(histGradedExam?.safe_metadata.score_percent, 80);
    assert.equal(histGradedExam?.safe_metadata.score_value, 8);
    assert.equal(histGradedExam?.safe_metadata.score_max, 10);

    // Completed vs active conversation actions stay semantically accurate
    assert.equal(paginated.find((e) => e.id === conv1Id)?.action, 'ai_conversation.completed');
    assert.equal(paginated.find((e) => e.id === conv3Id)?.action, 'ai_conversation.practiced');

    // Malformed summary_payload degrades cleanly without crashing Zod/PostgreSQL
    const histMalformedConv = paginated.find((e) => e.id === conv2Id);
    assert.equal(histMalformedConv?.safe_metadata.score_value, undefined);
    assert.equal(histMalformedConv?.safe_metadata.achieved_cefr, undefined);

    // Filter each of the 5 self-study types individually
    for (const et of ['ai_practice', 'ai_conversation', 'review_log', 'exam', 'pce_evaluation']) {
      const res = await mClient.request(
        'GET',
        `/api/v1/enrollments/${enrollment.id}/learning-history?from=2026-11-24T00:00:00Z&to=2026-11-25T00:00:00Z&entity_type=${et}`,
      );
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const parsed = learningHistoryOutput.parse(res.body);
      assert.ok(parsed.items.length >= 1, `Expected >= 1 item for entity_type=${et}`);
      assert.ok(parsed.items.every((item) => item.entity_type === et));
    }

    // RBAC on learning-history
    assert.equal(
      (await sClient.request('GET', `/api/v1/enrollments/${enrollment.id}/learning-history`))
        .status,
      403,
    );
    assert.equal(
      (await aClient.request('GET', `/api/v1/enrollments/${enrollment.id}/learning-history`))
        .status,
      200,
    );
    assert.equal(
      (await utClient.request('GET', `/api/v1/enrollments/${enrollment.id}/learning-history`))
        .status,
      404,
    );
  } finally {
    await ctx.close();
  }
});
