import { expect, test } from '@playwright/test';
import type { Enrollment, Lesson, Output, User } from '../src/api';

type LessonVocabCard = Output<'/api/v1/lessons/{id}/vocab-cards'>['items'][number];
type ReviewCard = Output<'/api/v1/ai-practice/review-cards'>['items'][number];

const uid = (part: number) => '00000000-0000-4000-8000-' + String(part).padStart(12, '0');

test('phase 3 live lesson workbench: 2-column grid, live timer, vocab push loop, student Active Recall review, mentor read-only, responsive & dark mode', async ({
  page,
}) => {
  const teacherId = uid(601);
  const mentorId = uid(602);
  const studentId = uid(603);
  const enrollmentId = uid(611);
  const courseId = uid(612);
  const lessonId = uid(621);

  const fixedNowIso = '2026-11-26T09:20:00Z';
  const lessonStartsAt = '2026-11-26T09:00:00Z';
  const lessonEndsAt = '2026-11-26T10:00:00Z';

  const teachingTeacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher-p3@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const nonTeachingMentor: User = {
    id: mentorId,
    display_name: 'Nguyễn Minh',
    email: 'mentor-p3@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const studentUser: User = {
    id: studentId,
    display_name: 'Lê Thảo Vy',
    email: 'student-p3@example.invalid',
    status: 'active',
    roles: ['student'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const enrollment: Enrollment = {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: mentorId,
    course_id: courseId,
    course_title_snapshot: 'IELTS Speaking',
    student_display_name: 'Lê Thảo Vy',
    package_units_snapshot: 12,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    status: 'active',
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const lesson: Lesson = {
    id: lessonId,
    enrollment_id: enrollmentId,
    teacher_id: teacherId,
    student_id: studentId,
    availability_id: uid(630),
    starts_at: lessonStartsAt,
    ends_at: lessonEndsAt,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: 'https://meet.google.com/live-p3-room',
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    has_notes: false,
    course_title_snapshot: 'IELTS Speaking',
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
    actions: {
      can_reschedule: false,
      reschedule_block: null,
      reschedule_limit: 2,
      reschedule_notice_hours: 12,
      reschedule_teacher_id: null,
      can_edit_meeting: true,
      cancellation: null,
      reason_max_length: 500,
      earliest_slot: lessonStartsAt,
      latest_slot: lessonEndsAt,
    },
  };

  let activeActor: User = teachingTeacher;
  const pushedVocabCards: LessonVocabCard[] = [];
  const studentDeckCards: ReviewCard[] = [];
  const pushHeaders: Array<{ idempotencyKey: string | null }> = [];
  const reviewRequests: Array<{ cardId: string; idempotencyKey: string | null; rating: string }> =
    [];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: activeActor });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-p3' } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: fixedNowIso,
          counts: {
            total: 1,
            active: 1,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            due_reassessments: 0,
            awaiting_onboarding: 0,
            closed: 0,
          },
          items: [
            {
              enrollment_id: enrollmentId,
              student_id: studentId,
              student_name: 'Lê Thảo Vy',
              mentor_id: mentorId,
              course_id: courseId,
              course_title: 'IELTS Speaking',
              package_units: 12,
              onboarding_policy: 'flexible',
              onboarding_status: 'ready',
              status: 'active',
              version: 1,
              available_lesson_units: 8,
              booked_lesson_units: 1,
              completed_lessons_count: 3,
              last_completed_lesson_at: '2026-11-20T09:00:00Z',
              next_scheduled_lesson_at: lessonStartsAt,
              days_since_last_lesson: 6,
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              risk_flags: [],
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}` && req.method() === 'GET') {
      return route.fulfill({ json: lesson });
    }
    if (path === `/api/v1/students/${studentId}` && req.method() === 'GET') {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: 'Lê Thảo Vy',
          email: 'student-p3@example.invalid',
          phone: null,
          goal: 'IELTS 7.0',
          current_level: 'B1',
          notes: null,
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
    }
    if (path === '/api/v1/enrollments' && req.method() === 'GET') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}` && req.method() === 'GET') {
      return route.fulfill({ json: enrollment });
    }
    if (path === `/api/v1/lessons/${lessonId}/agenda`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          focus_prompt: 'Practice fluent Part 2 storytelling with clear signposting.',
          warmup_tasks: 'Review 3 linking phrases before class.',
          student_questions: 'How can I sound less repetitive?',
          version: 1,
          updated_at: '2026-11-26T08:00:00Z',
          can_edit_focus: activeActor.id === teacherId,
          can_edit_questions: false,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/learning-goals`) {
      return route.fulfill({
        json: { items: [], available_items: [], can_edit: false, version: 1 },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/teaching-context`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          target_description: 'IELTS 7.0 Speaking fluency',
          mentor_name: 'Nguyễn Minh',
          current_plan: null,
          latest_assessment: null,
          recent_lessons: [],
          recent_practice_summary: {
            total_sessions: 1,
            completed_sessions: 1,
            due_review_count: studentDeckCards.filter((c) => c.is_due).length,
            mastered_review_count: 0,
            skill_breakdown: [],
            recurring_error_categories: [],
            recent_sessions: [],
          },
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/notes`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === '/api/v1/assignments') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === `/api/v1/lessons/${lessonId}/vocab-cards` && req.method() === 'GET') {
      return route.fulfill({ json: { items: pushedVocabCards } });
    }
    if (path === `/api/v1/lessons/${lessonId}/vocab-cards` && req.method() === 'POST') {
      const idempotencyKey = req.headers()['idempotency-key'] ?? null;
      pushHeaders.push({ idempotencyKey });
      const body = req.postDataJSON() as {
        cards: Array<{
          prompt_front: string;
          answer_back: string;
          example_sentence?: string | null;
          skill: LessonVocabCard['skill'];
          category: LessonVocabCard['category'];
          learning_plan_item_id?: string | null;
        }>;
      };
      const created: LessonVocabCard[] = [];
      let skipped = 0;
      for (let i = 0; i < body.cards.length; i += 1) {
        const inputCard = body.cards[i];
        if (!inputCard) continue;
        const dup = pushedVocabCards.some(
          (existing) =>
            existing.prompt_front.trim().toLowerCase() ===
            inputCard.prompt_front.trim().toLowerCase(),
        );
        if (dup) {
          skipped += 1;
          continue;
        }
        const cardId = uid(700 + pushedVocabCards.length + 1);
        const createdCard: LessonVocabCard = {
          id: cardId,
          enrollment_id: enrollmentId,
          student_id: studentId,
          source_type: 'teacher_pushed',
          source_lesson_id: lessonId,
          created_by: teacherId,
          skill: inputCard.skill,
          category: inputCard.category,
          prompt_front: inputCard.prompt_front,
          answer_back: inputCard.answer_back,
          example_sentence: inputCard.example_sentence ?? null,
          learning_plan_item_id: inputCard.learning_plan_item_id ?? null,
          leitner_box: 1,
          due_at: fixedNowIso,
          status: 'active',
          version: 1,
          created_at: fixedNowIso,
        };
        pushedVocabCards.push(createdCard);
        created.push(createdCard);
        studentDeckCards.push({
          id: cardId,
          enrollment_id: enrollmentId,
          student_id: studentId,
          source_type: 'teacher_pushed',
          source_id: lessonId,
          skill: inputCard.skill,
          category: inputCard.category,
          prompt_front: inputCard.prompt_front,
          answer_back: inputCard.answer_back,
          example_sentence: inputCard.example_sentence ?? null,
          learning_plan_item_id: inputCard.learning_plan_item_id ?? null,
          leitner_box: 1,
          due_at: fixedNowIso,
          last_reviewed_at: null,
          repetitions: 0,
          lapses: 0,
          status: 'active',
          is_due: true,
          fsrs_state: 'new',
          fsrs_stability: 0,
          fsrs_difficulty: 0,
          fsrs_retrievability: 1,
          interval_previews: {
            again: {
              interval_days: 0,
              interval_minutes: 1,
              due_at: fixedNowIso,
              next_state: 'learning',
            },
            hard: {
              interval_days: 0,
              interval_minutes: 5,
              due_at: fixedNowIso,
              next_state: 'learning',
            },
            good: {
              interval_days: 0,
              interval_minutes: 10,
              due_at: fixedNowIso,
              next_state: 'learning',
            },
            easy: {
              interval_days: 4,
              interval_minutes: 5760,
              due_at: fixedNowIso,
              next_state: 'review',
            },
          },
          version: 1,
          created_at: fixedNowIso,
          updated_at: fixedNowIso,
        });
      }
      return route.fulfill({
        status: 201,
        json: {
          created_count: created.length,
          skipped_duplicate_count: skipped,
          items: created,
        },
      });
    }

    // Student Active Recall routes
    if (path === '/api/v1/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          practice_access: 'full',
          ai_enabled: true,
          ai_consent_allowed: true,
          ai_consent_version: 1,
          execution_mode: 'fixture',
          daily_limit: 5,
          daily_used: 0,
          due_review_count: studentDeckCards.filter((c) => c.is_due).length,
          audio_mode: 'browser_only',
          supported_audio_mimes: [],
          resolved_rubric: {
            version: 'ielts-academic-v1',
            title: 'IELTS Học thuật',
            scale_label: 'Band 0.0 – 9.0',
            unit_label: 'band',
            scale_min: 0,
            scale_max: 9,
            step: 0.5,
          },
          weakest_skills: [],
          recommendations: [],
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/ai-consent`) {
      return route.fulfill({
        json: { enrollment_id: enrollmentId, allowed: true, can_update: true, version: 1 },
      });
    }
    if (path === '/api/v1/ai-practice/study-summary') {
      const dueCount = studentDeckCards.filter((c) => c.is_due).length;
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          as_of_date: '2026-11-26',
          timezone: 'Asia/Ho_Chi_Minh',
          streak: {
            current_streak_days: 1,
            longest_streak_days: 1,
            studied_today: true,
            last_activity_date: '2026-11-26',
          },
          weekly_goal: {
            week_start_date: '2026-11-23',
            week_end_date: '2026-11-29',
            target_days: 4,
            active_days: 1,
            remaining_days: 3,
            goal_met: false,
            days: [
              {
                date: '2026-11-23',
                is_today: false,
                is_future: false,
                active: false,
                activity_count: 0,
              },
              {
                date: '2026-11-24',
                is_today: false,
                is_future: false,
                active: false,
                activity_count: 0,
              },
              {
                date: '2026-11-25',
                is_today: false,
                is_future: false,
                active: false,
                activity_count: 0,
              },
              {
                date: '2026-11-26',
                is_today: true,
                is_future: false,
                active: true,
                activity_count: 1,
              },
              {
                date: '2026-11-27',
                is_today: false,
                is_future: true,
                active: false,
                activity_count: 0,
              },
              {
                date: '2026-11-28',
                is_today: false,
                is_future: true,
                active: false,
                activity_count: 0,
              },
              {
                date: '2026-11-29',
                is_today: false,
                is_future: true,
                active: false,
                activity_count: 0,
              },
            ],
          },
          roadmap: {
            phase: 'active_plan',
            plan_id: null,
            plan_revision: null,
            plan_goal: null,
            completion_percent: 0,
            completed_goals: 0,
            total_goals: 0,
            overdue_goals: 0,
            focus_goal: null,
            reassessment_due: false,
          },
          daily_plan: {
            estimated_total_minutes: 5,
            completed_steps: 0,
            total_steps: 1,
            steps: [],
          },
          vocab_deck: {
            due_count: dueCount,
            active_count: studentDeckCards.length,
            mastered_count: 0,
            learner_saved_count: 0,
            reviewed_today_count: 0,
          },
          skill_progress: [],
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/learning-plans`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/ai-practice/sessions') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/ai-practice/review-cards' && req.method() === 'GET') {
      const dueCount = studentDeckCards.filter((c) => c.is_due).length;
      const boxCounts = { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 };
      for (const card of studentDeckCards) {
        if (card.leitner_box === 1) boxCounts.box_1 += 1;
        else if (card.leitner_box === 2) boxCounts.box_2 += 1;
        else if (card.leitner_box === 3) boxCounts.box_3 += 1;
        else if (card.leitner_box === 4) boxCounts.box_4 += 1;
        else boxCounts.box_5 += 1;
      }
      return route.fulfill({
        json: {
          items: studentDeckCards,
          next_cursor: null,
          summary: {
            due_count: dueCount,
            mastered_count: studentDeckCards.filter((c) => c.status === 'mastered').length,
            box_counts: boxCounts,
          },
        },
      });
    }
    const reviewMatch = /^\/api\/v1\/ai-practice\/review-cards\/([^/]+)\/reviews$/.exec(path);
    if (reviewMatch && req.method() === 'POST') {
      const cardId = reviewMatch[1] ?? '';
      const body = req.postDataJSON() as { rating: string; recall_mode: string };
      reviewRequests.push({
        cardId,
        idempotencyKey: req.headers()['idempotency-key'] ?? null,
        rating: body.rating,
      });
      const target = studentDeckCards.find((c) => c.id === cardId);
      if (!target) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
      const prevBox = target.leitner_box;
      target.leitner_box = Math.min(5, prevBox + 1);
      target.is_due = false;
      target.repetitions += 1;
      target.version += 1;
      return route.fulfill({
        json: {
          card: target,
          previous_box: prevBox,
          next_box: target.leitner_box,
          interval_days: 3,
          review_log_id: uid(900),
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Desktop 1280x800: 2-column layout, live timer badge, 1-click room link, Google Calendar link
  await page.clock.setFixedTime(new Date(fixedNowIso));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/teacher/buoi-hoc/${lessonId}`);

  await expect(page.getByRole('heading', { name: 'Chi tiết buổi học', exact: true })).toBeVisible();
  await expect(page.getByText('Đang diễn ra · Còn 40 phút', { exact: true })).toBeVisible();

  const roomLink = page.getByRole('link', { name: 'Mở liên kết buổi học', exact: true });
  await expect(roomLink).toBeVisible();
  await expect(roomLink).toHaveAttribute('rel', 'noopener noreferrer');

  const gcalLink = page.getByRole('link', { name: 'Thêm vào Google Calendar', exact: true });
  await expect(gcalLink).toBeVisible();
  await expect(gcalLink).toHaveAttribute('rel', 'noopener noreferrer');

  const grid = page.locator('.lesson-live-grid');
  await expect(grid).toBeVisible();
  const primaryCol = grid.locator('.lesson-live-primary');
  const contextCol = grid.locator('.lesson-live-context');
  const leftBox = await primaryCol.boundingBox();
  const rightBox = await contextCol.boundingBox();
  if (!leftBox || !rightBox) throw new Error('Missing 2-column bounding boxes');
  expect(leftBox.x).not.toBe(rightBox.x);

  // Verify #lesson-note-summary focus + viewport bounds between .shell-header and .nav-dock
  await page.getByRole('button', { name: 'Viết nhận xét', exact: true }).click();
  const summary = page.getByLabel('Tổng kết buổi học', { exact: true });
  await expect(summary).toBeFocused();
  const summaryBox = await summary.boundingBox();
  const headerBox = await page.locator('.shell-header').boundingBox();
  const dockBox = await page.locator('.nav-dock').boundingBox();
  if (!summaryBox || !headerBox || !dockBox) throw new Error('Missing note/navigation bounds');
  expect(summaryBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height);
  expect(summaryBox.y + summaryBox.height).toBeLessThanOrEqual(
    dockBox.y > 800 / 2 ? dockBox.y : 800,
  );
  await page.getByRole('button', { name: 'Hủy', exact: true }).click();

  // 2. Push 2 vocab cards in LessonVocabPushPanel
  const vocabSection = page.getByRole('region', {
    name: 'Sổ từ Active Recall buổi học',
    exact: true,
  });
  await expect(vocabSection).toBeVisible();

  await vocabSection.getByLabel('Từ / cụm từ (Mặt trước)').first().fill('articulate clearly');
  await vocabSection.getByLabel('Nghĩa / cách dùng (Mặt sau)').first().fill('diễn đạt rõ ràng');
  await vocabSection
    .getByLabel('Câu ví dụ (không bắt buộc)')
    .first()
    .fill('Try to articulate clearly during Part 2.');

  await vocabSection.getByRole('button', { name: '+ Thêm dòng từ', exact: true }).click();

  await vocabSection.getByLabel('Từ / cụm từ (Mặt trước)').nth(1).fill('mitigate risk');
  await vocabSection.getByLabel('Nghĩa / cách dùng (Mặt sau)').nth(1).fill('giảm thiểu rủi ro');
  await vocabSection
    .getByLabel('Câu ví dụ (không bắt buộc)')
    .nth(1)
    .fill('Diversification helps mitigate risk.');

  await vocabSection
    .getByRole('button', { name: 'Đẩy vào Sổ Active Recall của học viên', exact: true })
    .click();

  await expect(
    vocabSection.getByText('Đã đẩy 2 thẻ vào sổ Active Recall của học viên.', { exact: true }),
  ).toBeVisible();
  expect(pushHeaders).toHaveLength(1);
  expect(pushHeaders[0]?.idempotencyKey).toBeTruthy();
  await expect(vocabSection.getByText('2 thẻ', { exact: true })).toBeVisible();

  const pushedList = vocabSection.getByTestId('lesson-vocab-pushed-list');
  await expect(pushedList.getByText('articulate clearly', { exact: true })).toBeVisible();
  await expect(pushedList.getByText('mitigate risk', { exact: true })).toBeVisible();

  // Touch target >= 44px on vocab push panel controls
  for (const ctrl of await vocabSection.locator('button, input, select').all()) {
    const box = await ctrl.boundingBox();
    expect(box && box.height >= 44, 'Vocab control >= 44px height').toBe(true);
  }

  // 3. Responsive, Dark Mode, no >=700 weight, no IconSparkles, reduced motion across 5 widths
  const assertPageClean = async (label: string) => {
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(noOverflow, `No horizontal overflow (${label})`).toBe(true);
    const has700OrSparkles = await page.evaluate(() => {
      const root = document.querySelector('.teacher-workspace');
      if (!root) return false;
      if (root.querySelector('svg.tabler-icon-sparkles')) return true;
      for (const el of root.querySelectorAll('*')) {
        if (Number(getComputedStyle(el).fontWeight) >= 700) return true;
      }
      return false;
    });
    expect(has700OrSparkles, `No >=700 weight or IconSparkles (${label})`).toBe(false);
  };

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await assertPageClean(`light ${width}px`);
  }

  await page.locator('.teacher-theme-toggle').click();
  await expect(page.locator('.teacher-workspace')).toHaveAttribute('data-theme', 'dark');
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await assertPageClean(`dark ${width}px`);
  }
  await page.evaluate(() => localStorage.removeItem('fluentduo:teacher-theme'));

  // prefers-reduced-motion check
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Chi tiết buổi học', exact: true })).toBeVisible();
  expect(
    await vocabSection
      .getByRole('button', { name: 'Đẩy vào Sổ Active Recall của học viên', exact: true })
      .evaluate((node) => getComputedStyle(node).transitionDuration),
  ).toBe('0s');

  // 4. Non-teaching mentor sees read-only pushed cards and ZERO vocab push inputs/buttons
  activeActor = nonTeachingMentor;
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Chi tiết buổi học', exact: true })).toBeVisible();
  const mentorVocabSection = page.getByRole('region', {
    name: 'Sổ từ Active Recall buổi học',
    exact: true,
  });
  await expect(mentorVocabSection.getByText('articulate clearly', { exact: true })).toBeVisible();
  await expect(mentorVocabSection.getByText('mitigate risk', { exact: true })).toBeVisible();
  await expect(mentorVocabSection.locator('input, select, textarea, button')).toHaveCount(0);

  // 5. Student Active Recall deck shows teacher_pushed cards with "Giảng viên gửi" & allows flip + review
  activeActor = studentUser;
  await page.goto('/student/tu-luyen?muc=so-tu');
  const deck = page.getByTestId('practice-review-deck');
  await expect(deck).toBeVisible();
  await expect(deck.getByText('articulate clearly', { exact: true })).toBeVisible();
  await expect(deck.getByText('mitigate risk', { exact: true })).toBeVisible();
  await expect(
    deck.getByTestId('leitner-review-card').getByText('Giảng viên gửi', { exact: true }),
  ).toHaveCount(2);

  const firstCard = deck.getByTestId('leitner-review-card').first();
  await firstCard.getByRole('button', { name: 'Lật xem đáp án', exact: true }).click();
  await expect(firstCard.getByTestId('leitner-card-back')).toContainText('diễn đạt rõ ràng');
  await firstCard.getByRole('button', { name: 'Đã nhớ (Tăng hộp)', exact: true }).click();

  await expect.poll(() => reviewRequests.length).toBe(1);
  expect(reviewRequests[0]?.idempotencyKey).toBeTruthy();
  expect(reviewRequests[0]?.rating).toBe('good');
});
