import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

const uid = (part: number) => '00000000-0000-4000-8000-' + String(part).padStart(12, '0');
const NOW = '2026-11-24T09:00:00Z';
const TODAY_VN = '2026-11-24';

const studentUser = {
  id: uid(1),
  display_name: 'Minh Học Viên',
  email: 'minh@example.invalid',
  status: 'active',
  version: 1,
  must_change_password: false,
  roles: ['student'],
};

const enrollment = {
  id: uid(2),
  student_id: studentUser.id,
  mentor_id: uid(3),
  student_display_name: 'Minh Học Viên',
  course_title_snapshot: 'IELTS Giao tiếp & Học thuật',
  status: 'active',
  version: 1,
  package_units_snapshot: 12,
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'ready',
};

const planId = uid(10);
const goalOneId = uid(11);
const goalTwoId = uid(12);

const publishedPlan = {
  id: planId,
  enrollment_id: enrollment.id,
  revision: 2,
  status: 'published',
  goal: 'Đạt IELTS 6.5 giao tiếp và đọc hiểu',
  published_at: '2026-11-01T08:00:00Z',
  version: 1,
  items: [
    {
      id: goalOneId,
      sequence_no: 1,
      skill: 'vocabulary',
      objective: 'Làm chủ 40 collocation học thuật chủ đề môi trường',
      target_score: null,
      target_date: '2026-12-01',
      goal_requirement: null,
    },
    {
      id: goalTwoId,
      sequence_no: 2,
      skill: 'reading',
      objective: 'Tăng tốc đọc hiểu Skimming & Scanning đạt band 6.5',
      target_score: 6.5,
      target_date: '2026-12-15',
      goal_requirement: null,
    },
  ],
};

const rubric = {
  version: 'ielts-academic-v1',
  title: 'IELTS Học thuật',
  scale_label: 'Band 0.0 – 9.0',
  unit_label: 'band',
  scale_min: 0,
  scale_max: 9,
  step: 0.5,
};

interface MockCard {
  id: string;
  enrollment_id: string;
  student_id: string;
  source_type: 'lesson_error' | 'lesson_takeaway' | 'ai_practice_error' | 'learner_saved';
  source_id: string | null;
  skill: 'listening' | 'speaking' | 'reading' | 'writing';
  category: 'pronunciation' | 'grammar' | 'vocabulary' | 'fluency' | 'comprehension' | 'coherence';
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
  learning_plan_item_id: string | null;
  leitner_box: number;
  due_at: string;
  last_reviewed_at: string | null;
  repetitions: number;
  lapses: number;
  status: 'active' | 'mastered' | 'archived';
  is_due: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

function createInitialCards(): MockCard[] {
  return [
    {
      id: uid(101),
      enrollment_id: enrollment.id,
      student_id: studentUser.id,
      source_type: 'learner_saved',
      source_id: null,
      skill: 'reading',
      category: 'vocabulary',
      prompt_front: 'mitigate environmental impact',
      answer_back: 'giảm thiểu tác động môi trường',
      example_sentence: 'Cities must mitigate environmental impact rapidly.',
      learning_plan_item_id: goalTwoId,
      leitner_box: 2,
      due_at: NOW,
      last_reviewed_at: null,
      repetitions: 1,
      lapses: 0,
      status: 'active',
      is_due: true,
      version: 1,
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: uid(102),
      enrollment_id: enrollment.id,
      student_id: studentUser.id,
      source_type: 'lesson_error',
      source_id: uid(103),
      skill: 'speaking',
      category: 'grammar',
      prompt_front: 'discuss about the issue',
      answer_back: 'discuss the issue (không dùng giới từ about)',
      example_sentence: 'We need to discuss the issue before Friday.',
      learning_plan_item_id: goalOneId,
      leitner_box: 1,
      due_at: NOW,
      last_reviewed_at: null,
      repetitions: 0,
      lapses: 0,
      status: 'active',
      is_due: true,
      version: 1,
      created_at: NOW,
      updated_at: NOW,
    },
  ];
}

function createStudySummary(dueCount: number) {
  return {
    enrollment_id: enrollment.id,
    as_of_date: TODAY_VN,
    timezone: 'Asia/Ho_Chi_Minh',
    streak: {
      current_streak_days: 3,
      longest_streak_days: 5,
      studied_today: true,
      last_activity_date: TODAY_VN,
    },
    weekly_goal: {
      week_start_date: '2026-11-23',
      week_end_date: '2026-11-29',
      target_days: 4,
      active_days: 2,
      remaining_days: 2,
      goal_met: false,
      days: [
        { date: '2026-11-23', is_today: false, is_future: false, active: true, activity_count: 1 },
        { date: TODAY_VN, is_today: true, is_future: false, active: true, activity_count: 2 },
        { date: '2026-11-25', is_today: false, is_future: true, active: false, activity_count: 0 },
        { date: '2026-11-26', is_today: false, is_future: true, active: false, activity_count: 0 },
        { date: '2026-11-27', is_today: false, is_future: true, active: false, activity_count: 0 },
        { date: '2026-11-28', is_today: false, is_future: true, active: false, activity_count: 0 },
        { date: '2026-11-29', is_today: false, is_future: true, active: false, activity_count: 0 },
      ],
    },
    roadmap: {
      phase: 'active_plan',
      plan_id: planId,
      plan_revision: 2,
      plan_goal: publishedPlan.goal,
      completion_percent: 25,
      completed_goals: 0,
      total_goals: 2,
      overdue_goals: 0,
      focus_goal: {
        id: goalTwoId,
        sequence_no: 2,
        skill: 'reading',
        objective: 'Tăng tốc đọc hiểu Skimming & Scanning đạt band 6.5',
        status: 'in_progress',
        overdue: false,
        target_date: '2026-12-15',
      },
      reassessment_due: false,
    },
    daily_plan: {
      estimated_total_minutes: 15,
      completed_steps: 0,
      total_steps: 2,
      steps: [
        {
          step_id: 'review-due-cards',
          kind: 'review_cards',
          title: `Ôn ${dueCount} thẻ từ vựng đến hạn`,
          detail: 'Củng cố cụm từ học thuật theo lịch Leitner',
          estimated_minutes: 5,
          status: 'pending',
          action_href: `/student/tu-luyen?ho-so=${enrollment.id}&muc=so-tu&den-han=1`,
          blocked_reason: null,
        },
        {
          step_id: 'practice-focus-goal',
          kind: 'ai_practice',
          title: 'Luyện Đọc cho Mục tiêu 2',
          detail: 'Tăng tốc đọc hiểu Skimming & Scanning đạt band 6.5',
          estimated_minutes: 10,
          status: 'pending',
          action_href: `/student/tu-luyen?ho-so=${enrollment.id}&ky-nang=reading&muc=luyen-bai&muc-tieu=${goalTwoId}`,
          blocked_reason: null,
        },
      ],
    },
    vocab_deck: {
      due_count: dueCount,
      active_count: dueCount,
      mastered_count: 0,
      learner_saved_count: 1,
      reviewed_today_count: 1,
    },
    skill_progress: [
      {
        skill: 'listening',
        baseline_score: 5.5,
        baseline_normalized: 61,
        latest_practice_score: 6.5,
        previous_practice_score: 6.0,
        delta: 0.5,
        scale_max: 9,
        unit_label: 'band',
        completed_attempts_count: 3,
        points: [
          {
            date: '2026-11-18',
            score: 5.5,
            normalized_score: 61,
            rubric_version: rubric.version,
            unit_label: 'band',
          },
          {
            date: '2026-11-21',
            score: 6.0,
            normalized_score: 67,
            rubric_version: rubric.version,
            unit_label: 'band',
          },
          {
            date: TODAY_VN,
            score: 6.5,
            normalized_score: 72,
            rubric_version: rubric.version,
            unit_label: 'band',
          },
        ],
      },
      {
        skill: 'speaking',
        baseline_score: 5.5,
        baseline_normalized: 61,
        latest_practice_score: 6.0,
        previous_practice_score: 5.5,
        delta: 0.5,
        scale_max: 9,
        unit_label: 'band',
        completed_attempts_count: 2,
        points: [
          {
            date: '2026-11-19',
            score: 5.5,
            normalized_score: 61,
            rubric_version: rubric.version,
            unit_label: 'band',
          },
          {
            date: TODAY_VN,
            score: 6.0,
            normalized_score: 67,
            rubric_version: rubric.version,
            unit_label: 'band',
          },
        ],
      },
      {
        skill: 'reading',
        baseline_score: 6.0,
        baseline_normalized: 67,
        latest_practice_score: 7.0,
        previous_practice_score: 6.5,
        delta: 0.5,
        scale_max: 9,
        unit_label: 'band',
        completed_attempts_count: 2,
        points: [
          {
            date: '2026-11-20',
            score: 6.5,
            normalized_score: 72,
            rubric_version: rubric.version,
            unit_label: 'band',
          },
          {
            date: TODAY_VN,
            score: 7.0,
            normalized_score: 78,
            rubric_version: rubric.version,
            unit_label: 'band',
          },
        ],
      },
      {
        skill: 'writing',
        baseline_score: 5.5,
        baseline_normalized: 61,
        latest_practice_score: null,
        previous_practice_score: null,
        delta: null,
        scale_max: 9,
        unit_label: 'band',
        completed_attempts_count: 0,
        points: [],
      },
    ],
  };
}

const readingSessionId = uid(200);
const readingSession = {
  id: readingSessionId,
  enrollment_id: enrollment.id,
  student_id: studentUser.id,
  skill: 'reading',
  mode: 'goal_rehearsal',
  difficulty_band: 'core',
  status: 'completed',
  topic_title: 'Urban Green Infrastructure',
  focus_goal_id: goalTwoId,
  source_lesson_error_id: null,
  source_takeaway_id: null,
  writing_task_type: null,
  speaking_part_kind: null,
  resolved_rubric: rubric,
  prompt_payload: {
    skill: 'reading',
    difficulty_band: 'core',
    passage_title: 'Urban Wetlands and Flood Resilience',
    instructions: 'Đọc đoạn văn và chọn đáp án đúng cho mỗi câu hỏi.',
    passage_text:
      'Expanding urban wetlands helps cities absorb heavy rainfall while restoring biodiversity along riverbanks.',
    questions: [
      {
        question_id: 'q1',
        prompt: 'What key benefit do urban wetlands provide during heavy rainfall?',
        options: [
          { key: 'A', text: 'They absorb excess stormwater.' },
          { key: 'B', text: 'They increase highway capacity.' },
          { key: 'C', text: 'They eliminate river transport.' },
          { key: 'D', text: 'They reduce solar reflection.' },
        ],
        correct_option: 'A',
        explanation: 'Urban wetlands absorb heavy rainfall and lower flood risk.',
      },
    ],
  },
  attempts: [
    {
      id: uid(201),
      session_id: readingSessionId,
      attempt_number: 1,
      status: 'succeeded',
      submitted_at: NOW,
      ai_feedback_payload: {
        kind: 'reading_feedback',
        correct_count: 1,
        total_questions: 1,
        score_percent: 100,
        rubric_score: 7.0,
        unit_label: 'band',
        delta_from_previous: null,
        summary: 'Bạn nắm tốt ý chính của đoạn văn.',
        question_results: [
          {
            question_id: 'q1',
            selected_option: 'A',
            correct_option: 'A',
            is_correct: true,
            explanation: 'Urban wetlands absorb heavy rainfall and lower flood risk.',
          },
        ],
      },
    },
  ],
  error_code: null,
  version: 2,
  created_at: NOW,
  updated_at: NOW,
};

const lessonId = uid(300);

async function setupStudyLoopRoutes(
  page: Page,
  options?: {
    onStudentPatch?: (body: Record<string, unknown>) => void;
    onReviewCardsQuery?: (url: URL) => void;
    onCardCreate?: (body: Record<string, unknown>) => void;
    onCardPatch?: (id: string, body: Record<string, unknown>) => void;
    onCardReview?: (id: string, body: Record<string, unknown>) => void;
  },
) {
  let studentProfile = {
    user_id: studentUser.id,
    display_name: studentUser.display_name,
    contact: '0901234567',
    target_description: 'Đạt IELTS 6.5 trong 4 tháng',
    weekly_study_goal_days: 4,
    version: 1,
    updated_at: NOW,
  };
  let cards = createInitialCards();
  let duplicateTriggered = false;

  await page.route('**/api/v1/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = req.method();

    if (path === '/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-fixture' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/teachers') {
      return route.fulfill({
        json: {
          items: [{ user_id: uid(3), display_name: 'Cô Hoa', specialty: 'IELTS' }],
          next_cursor: null,
        },
      });
    }
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollment.id) return route.fulfill({ json: enrollment });
    if (path === `/enrollments/${enrollment.id}/credit-ledger`) {
      return route.fulfill({
        json: {
          totals: { available: 6, reserved: 1, consumed: 3 },
          items: [],
          next_cursor: null,
        },
      });
    }
    if (path === `/enrollments/${enrollment.id}/ai-consent`) {
      return route.fulfill({ json: { allowed: true, can_update: true, version: 1 } });
    }
    if (path === `/enrollments/${enrollment.id}/learning-plans`) {
      const status = url.searchParams.get('status');
      return route.fulfill({
        json: {
          items: status === 'retired' ? [] : [publishedPlan],
          next_cursor: null,
        },
      });
    }
    if (path === `/learning-plans/${planId}/stage-progress`) {
      return route.fulfill({
        json: {
          plan_id: planId,
          as_of_date: TODAY_VN,
          prior_completed_count: 0,
          suggested_mode: null,
          summary: { total: 2, completed: 0, in_progress: 1, not_started: 1, overdue: 0 },
          items: [
            {
              item_id: goalOneId,
              sequence_no: 1,
              skill: 'vocabulary',
              status: 'not_started',
              overdue: false,
              qualifying_evidence_count: 0,
              goal_requirement: null,
            },
            {
              item_id: goalTwoId,
              sequence_no: 2,
              skill: 'reading',
              status: 'in_progress',
              overdue: false,
              qualifying_evidence_count: 0,
              goal_requirement: null,
            },
          ],
        },
      });
    }
    if (path === '/assessments' || path === '/reassessments') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/assignments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: uid(400),
              enrollment_id: enrollment.id,
              teacher_id: uid(3),
              title: 'Bài tập viết đoạn mô tả biểu đồ',
              instructions: 'Viết 150 từ.',
              submission_state: 'not_submitted',
              status: 'assigned',
              version: 1,
              due_at: '2026-11-30T12:00:00Z',
              action_due_at: '2026-11-30T12:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/lessons') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/lessons/' + lessonId) {
      return route.fulfill({
        json: {
          id: lessonId,
          teacher_id: uid(3),
          student_id: studentUser.id,
          enrollment_id: enrollment.id,
          status: 'completed',
          version: 1,
          starts_at: '2026-11-23T13:00:00Z',
          ends_at: '2026-11-23T14:00:00Z',
          has_notes: true,
          meeting_url: null,
          rescheduled_from_id: null,
          actions: {
            can_reschedule: false,
            reschedule_block: null,
            reschedule_notice_hours: 12,
            cancellation: null,
          },
        },
      });
    }
    if (path === `/lessons/${lessonId}/agenda` || path === `/lessons/${lessonId}/feedback`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/lessons/${lessonId}/goals`) {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === `/lessons/${lessonId}/notes`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          summary: 'Thực hành trình bày giải pháp giảm thiểu ô nhiễm đô thị.',
          strengths: 'Diễn đạt tự tin và rõ ràng.',
          improvements: 'Ghi nhớ collocation chuẩn.',
          visibility: 'shared_with_student',
          version: 1,
          updated_at: NOW,
          error_items: [
            {
              id: uid(310),
              category: 'grammar',
              learner_expression: 'discuss about wetland policy',
              corrected_expression: 'discuss wetland policy',
              explanation: 'Động từ discuss đi thẳng với tân ngữ.',
            },
          ],
          takeaways: [
            {
              id: uid(320),
              phrase: 'curb carbon emissions',
              usage_note: 'hạn chế lượng khí thải carbon',
            },
          ],
        },
      });
    }

    if (path === '/students/' + studentUser.id) {
      if (method === 'PATCH') {
        const body = req.postDataJSON() as Record<string, unknown>;
        options?.onStudentPatch?.(body);
        studentProfile = {
          ...studentProfile,
          ...(typeof body.contact === 'string' && { contact: body.contact }),
          ...(typeof body.target_description === 'string' && {
            target_description: body.target_description,
          }),
          ...(typeof body.weekly_study_goal_days === 'number' && {
            weekly_study_goal_days: body.weekly_study_goal_days,
          }),
          version: studentProfile.version + 1,
        };
        return route.fulfill({ json: studentProfile });
      }
      return route.fulfill({ json: studentProfile });
    }

    if (path === '/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          practice_access: 'full',
          ai_enabled: true,
          ai_consent_allowed: true,
          ai_consent_version: 1,
          execution_mode: 'fixture',
          audio_mode: 'browser_only',
          supported_audio_mimes: [],
          resolved_rubric: rubric,
          daily_limit: 10,
          daily_used: 2,
          due_review_count: cards.filter((c) => c.status === 'active' && c.is_due).length,
          recommendations: [],
          weakest_skills: [],
        },
      });
    }

    if (path === '/ai-practice/study-summary') {
      const dueCount = cards.filter((c) => c.status === 'active' && c.is_due).length;
      return route.fulfill({ json: createStudySummary(dueCount) });
    }

    if (path === '/ai-practice/sessions') {
      return route.fulfill({ json: { items: [readingSession], next_cursor: null } });
    }
    if (path === '/ai-practice/sessions/' + readingSessionId) {
      return route.fulfill({ json: readingSession });
    }

    if (path === '/ai-practice/review-cards' && method === 'GET') {
      options?.onReviewCardsQuery?.(url);
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
      const sourceType = url.searchParams.get('source_type') ?? '';
      const goalFilter = url.searchParams.get('learning_plan_item_id') ?? '';
      const skillFilter = url.searchParams.get('skill') ?? '';
      const statusFilter = url.searchParams.get('status') ?? '';
      const dueOnly = url.searchParams.get('due_only') === 'true';

      const filtered = cards.filter((card) => {
        if (dueOnly && (!card.is_due || card.status !== 'active')) return false;
        if (sourceType && card.source_type !== sourceType) return false;
        if (goalFilter && card.learning_plan_item_id !== goalFilter) return false;
        if (skillFilter && card.skill !== skillFilter) return false;
        if (statusFilter && card.status !== statusFilter) return false;
        if (
          q &&
          !`${card.prompt_front} ${card.answer_back} ${card.example_sentence ?? ''}`
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      });

      const activeCards = cards.filter((c) => c.status === 'active');
      const masteredCount = cards.filter((c) => c.status === 'mastered').length;
      return route.fulfill({
        json: {
          items: filtered,
          next_cursor: null,
          summary: {
            due_count: activeCards.filter((c) => c.is_due).length,
            active_count: activeCards.length,
            mastered_count: masteredCount,
            box_counts: {
              box_1: activeCards.filter((c) => c.leitner_box === 1).length,
              box_2: activeCards.filter((c) => c.leitner_box === 2).length,
              box_3: activeCards.filter((c) => c.leitner_box === 3).length,
              box_4: activeCards.filter((c) => c.leitner_box === 4).length,
              box_5: cards.filter((c) => c.leitner_box === 5).length,
            },
          },
        },
      });
    }

    if (path === '/ai-practice/review-cards' && method === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      options?.onCardCreate?.(body);
      const front = String(body.prompt_front ?? '').trim();
      if (front === 'DUPLICATE_FRONT' && !duplicateTriggered) {
        duplicateTriggered = true;
        return route.fulfill({
          status: 409,
          json: { code: 'REVIEW_CARD_EXISTS', detail: 'Duplicate card front' },
        });
      }
      const created: MockCard = {
        id: uid(500 + cards.length),
        enrollment_id: enrollment.id,
        student_id: studentUser.id,
        source_type: 'learner_saved',
        source_id: null,
        skill: (body.skill as MockCard['skill']) ?? 'reading',
        category: (body.category as MockCard['category']) ?? 'vocabulary',
        prompt_front: front,
        answer_back: String(body.answer_back ?? '').trim(),
        example_sentence:
          typeof body.example_sentence === 'string' && body.example_sentence.trim()
            ? body.example_sentence.trim()
            : null,
        learning_plan_item_id:
          typeof body.learning_plan_item_id === 'string' ? body.learning_plan_item_id : null,
        leitner_box: 1,
        due_at: NOW,
        last_reviewed_at: null,
        repetitions: 0,
        lapses: 0,
        status: 'active',
        is_due: true,
        version: 1,
        created_at: NOW,
        updated_at: NOW,
      };
      cards = [created, ...cards];
      return route.fulfill({ status: 201, json: { card: created } });
    }

    const patchMatch = path.match(/^\/ai-practice\/review-cards\/([^/]+)$/);
    if (patchMatch && method === 'PATCH') {
      const cardId = patchMatch[1] ?? '';
      const body = req.postDataJSON() as Record<string, unknown>;
      options?.onCardPatch?.(cardId, body);
      const target = cards.find((c) => c.id === cardId);
      if (!target) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
      const updated: MockCard = {
        ...target,
        ...(typeof body.prompt_front === 'string' && { prompt_front: body.prompt_front }),
        ...(typeof body.answer_back === 'string' && { answer_back: body.answer_back }),
        ...(body.example_sentence !== undefined && {
          example_sentence: (body.example_sentence as string | null) ?? null,
        }),
        ...(body.status === 'active' || body.status === 'archived' ? { status: body.status } : {}),
        ...(target.status === 'archived' && body.status === 'active'
          ? { due_at: NOW, is_due: true }
          : {}),
        version: target.version + 1,
        updated_at: NOW,
      };
      cards = cards.map((c) => (c.id === cardId ? updated : c));
      return route.fulfill({ json: { card: updated } });
    }

    const reviewMatch = path.match(/^\/ai-practice\/review-cards\/([^/]+)\/reviews$/);
    if (reviewMatch && method === 'POST') {
      const cardId = reviewMatch[1] ?? '';
      const body = req.postDataJSON() as Record<string, unknown>;
      options?.onCardReview?.(cardId, body);
      const target = cards.find((c) => c.id === cardId);
      if (!target) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
      const nextBox = Math.min(5, target.leitner_box + 1);
      const updated: MockCard = {
        ...target,
        leitner_box: nextBox,
        repetitions: target.repetitions + 1,
        last_reviewed_at: NOW,
        is_due: false,
        version: target.version + 1,
        updated_at: NOW,
      };
      cards = cards.map((c) => (c.id === cardId ? updated : c));
      return route.fulfill({
        json: {
          card: updated,
          previous_box: target.leitner_box,
          next_box: nextBox,
          interval_days: nextBox * 2,
        },
      });
    }

    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
}

test('student Today shows streak, weekly dots, guided steps isolated from .task-link, and 7-item dock', async ({
  page,
}) => {
  await setupStudyLoopRoutes(page);
  await page.goto('/student?ho-so=' + enrollment.id);

  await expect(page.locator('nav.nav-dock a')).toHaveCount(7);
  const dailyPlan = page.getByTestId('student-daily-plan');
  await expect(dailyPlan).toBeVisible();
  await expect(dailyPlan.getByText(/3 ngày liên tiếp/)).toBeVisible();
  await expect(dailyPlan.getByText(/Mục tiêu tuần: 2\/4 ngày/)).toBeVisible();
  await expect(dailyPlan.getByLabel('Tiến độ học từ Thứ Hai đến Chủ Nhật')).toBeVisible();
  await expect(
    dailyPlan
      .locator('.study-roadmap-focus')
      .getByText(/Tăng tốc đọc hiểu Skimming & Scanning đạt band 6\.5/),
  ).toBeVisible();

  await expect(dailyPlan.locator('.daily-step-row')).toHaveCount(2);
  await expect(page.locator('.task-link')).toHaveCount(1);

  // Desktop floating sidebar capsule expands smoothly on hover without shifting icons or <main>
  await page.setViewportSize({ width: 1440, height: 900 });
  const navCapsule = page.locator('.learner-fleet-rail nav.nav-dock.learner-rail-capsule');
  const firstIcon = navCapsule.locator('.learner-rail-icon').first();
  const firstLabel = navCapsule.locator('.learner-rail-label').first();
  const mainEl = page.locator('main#main');
  await expect(navCapsule).toBeVisible();

  const collapsedCapsuleBox = await navCapsule.boundingBox();
  const collapsedIconBox = await firstIcon.boundingBox();
  const collapsedMainBox = await mainEl.boundingBox();
  expect(collapsedCapsuleBox && collapsedCapsuleBox.width <= 62).toBe(true);
  await expect(firstLabel).toHaveCSS('opacity', '0');

  await navCapsule.hover();
  await expect
    .poll(async () => (await navCapsule.boundingBox())?.width ?? 0)
    .toBeGreaterThanOrEqual(200);
  await expect(firstLabel).toHaveCSS('opacity', '1');

  const expandedIconBox = await firstIcon.boundingBox();
  const expandedMainBox = await mainEl.boundingBox();
  expect(
    collapsedIconBox && expandedIconBox && Math.abs(expandedIconBox.x - collapsedIconBox.x) <= 1,
  ).toBe(true);
  expect(
    collapsedMainBox && expandedMainBox && Math.abs(expandedMainBox.x - collapsedMainBox.x) <= 1,
  ).toBe(true);

  await page.mouse.move(720, 450);
  await expect
    .poll(async () => (await navCapsule.boundingBox())?.width ?? 999)
    .toBeLessThanOrEqual(62);
});

test('student profile displays and updates weekly_study_goal_days and exposes voluntary password change link', async ({
  page,
}) => {
  let patchedBody: Record<string, unknown> | undefined;
  await setupStudyLoopRoutes(page, {
    onStudentPatch: (body) => {
      patchedBody = body;
    },
  });

  await page.goto('/student/ho-so');
  const profileSection = page.locator('section.student-profile');
  await expect(profileSection.getByText('4 ngày/tuần')).toBeVisible();

  const changePwdInPanel = profileSection.getByRole('link', { name: 'Đổi mật khẩu', exact: true });
  await expect(changePwdInPanel).toHaveAttribute('href', '/doi-mat-khau');

  await page.getByRole('button', { name: 'Sửa thông tin học viên' }).click();
  await expect(page.getByText('Nói (Speaking)')).toHaveCount(0);
  await expect(page.getByText('Viết (Writing)')).toHaveCount(0);
  await page.getByLabel('Mục tiêu mỗi tuần').selectOption('6');
  await page.getByRole('button', { name: 'Lưu thông tin học viên' }).click();

  await expect(profileSection.getByText('6 ngày/tuần')).toBeVisible();
  expect(patchedBody).toEqual({
    version: 1,
    weekly_study_goal_days: 6,
  });

  await page.locator('button.account-trigger').click();
  await expect(
    page
      .locator('[data-slot="popover-content"]')
      .getByRole('link', { name: 'Đổi mật khẩu', exact: true }),
  ).toHaveAttribute('href', '/doi-mat-khau');
});

test('roadmap goal links directly to goal-filtered vocab notebook on Tự luyện AI', async ({
  page,
}) => {
  const deckQueries: string[] = [];
  await setupStudyLoopRoutes(page, {
    onReviewCardsQuery: (url) => {
      deckQueries.push(url.searchParams.get('learning_plan_item_id') ?? '');
    },
  });

  await page.goto('/student/lo-trinh?ho-so=' + enrollment.id);
  const vocabGoalLink = page.getByRole('link', {
    name: /Sổ từ mục tiêu · Tăng tốc đọc hiểu Skimming & Scanning/,
  });
  await expect(vocabGoalLink).toHaveAttribute(
    'href',
    `/student/tu-luyen?ho-so=${enrollment.id}&muc=so-tu&muc-tieu=${goalTwoId}`,
  );

  await vocabGoalLink.click();
  await expect(page).toHaveURL(
    new RegExp(`/student/on-tap\\?ho-so=${enrollment.id}&muc-tieu=${goalTwoId}`),
  );
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(page.getByTestId('learner-focus-return')).toBeVisible();
  await expect(page.getByTestId('practice-review-deck')).toBeVisible();
  await expect(page.getByText('mitigate environmental impact', { exact: true })).toBeVisible();
  await expect(page.getByText('discuss about the issue')).toHaveCount(0);
  expect(deckQueries).toContain(goalTwoId);
});

test('vocab notebook supports create with 409 error feedback, filters, cloze/typed active recall, edit, archive and restore', async ({
  page,
}) => {
  const recordedQueries: URLSearchParams[] = [];
  const recordedReviews: Array<{ id: string; body: Record<string, unknown> }> = [];
  const recordedPatches: Array<{ id: string; body: Record<string, unknown> }> = [];

  await setupStudyLoopRoutes(page, {
    onReviewCardsQuery: (url) => {
      recordedQueries.push(url.searchParams);
    },
    onCardReview: (id, body) => {
      recordedReviews.push({ id, body });
    },
    onCardPatch: (id, body) => {
      recordedPatches.push({ id, body });
    },
  });

  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&muc=so-tu`);
  const deck = page.getByTestId('practice-review-deck');
  await expect(deck).toBeVisible();

  // Create modal: first trigger 409 duplicate inline error without losing form, then create valid card
  await deck.getByRole('button', { name: 'Thêm thẻ từ vựng' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Mặt trước (Từ / cụm từ / lỗi cần nhớ)').fill('DUPLICATE_FRONT');
  await dialog.getByLabel('Mặt sau (Nghĩa / diễn đạt chuẩn & giải thích)').fill('bị trùng');
  await dialog.getByRole('button', { name: 'Lưu vào sổ từ' }).click();

  await expect(dialog.getByRole('alert')).toContainText(
    'Từ hoặc câu này đã có trong sổ từ của hồ sơ học hiện tại.',
  );
  await dialog.getByLabel('Mặt trước (Từ / cụm từ / lỗi cần nhớ)').fill('sustainable urbanism');
  await dialog
    .getByLabel('Mặt sau (Nghĩa / diễn đạt chuẩn & giải thích)')
    .fill('đô thị hóa bền vững');
  await dialog
    .getByLabel('Câu ví dụ chuẩn (tùy chọn)')
    .fill('Cities embrace sustainable urbanism for resilience.');
  await dialog.getByRole('button', { name: 'Lưu vào sổ từ' }).click();

  await expect(dialog).toHaveCount(0);
  await expect(deck.getByText('sustainable urbanism', { exact: true })).toBeVisible();

  // Search + source filter queries
  await deck.getByLabel('Nguồn thẻ').selectOption('learner_saved');
  await deck.getByLabel('Tìm trong sổ từ').fill('sustainable');
  await deck.getByRole('button', { name: 'Tìm kiếm thẻ' }).click();
  await expect(deck.getByText('discuss about the issue')).toHaveCount(0);
  await expect
    .poll(() =>
      recordedQueries.some(
        (q) => q.get('source_type') === 'learner_saved' && q.get('q') === 'sustainable',
      ),
    )
    .toBe(true);

  // Active recall modes: cloze + typed
  const card = deck.locator('article').filter({ hasText: 'sustainable urbanism' });
  await card.getByRole('button', { name: 'Điền từ', exact: true }).click();
  await expect(card.getByText(/Hoàn thành câu:/)).toBeVisible();
  await card.getByLabel('Nhập từ còn thiếu').fill('resilience');
  await card.getByRole('button', { name: 'Kiểm tra đáp án' }).click();
  await expect(card.getByRole('status')).toBeVisible();
  await card.getByRole('button', { name: /Đã nhớ \(Tăng hộp\)/ }).click();
  await expect.poll(() => recordedReviews.at(-1)?.body.recall_mode).toBe('cloze');

  // Switch back to clear search, edit & typed recall on card 1 (mitigate environmental impact)
  await deck.getByLabel('Tìm trong sổ từ').fill('');
  await deck.getByRole('button', { name: 'Tìm kiếm thẻ' }).click();
  const firstCard = deck.locator('article').filter({ hasText: 'mitigate environmental impact' });
  await firstCard.getByRole('button', { name: 'Gõ đáp án', exact: true }).click();
  await firstCard
    .getByLabel('Gõ đáp án tiếng Anh')
    .fill('Cities must mitigate environmental impact rapidly.');
  await firstCard.getByRole('button', { name: 'Kiểm tra đáp án' }).click();
  await expect(firstCard.getByRole('status')).toContainText('Chính xác');
  await firstCard.getByRole('button', { name: /Rất nhớ \(\+2 hộp\)/ }).click();
  expect(recordedReviews.at(-1)?.body).toMatchObject({ rating: 'easy', recall_mode: 'typed' });

  // Edit learner_saved card + archive + restore returns card to due queue
  await firstCard.getByRole('button', { name: 'Sửa thẻ' }).click();
  const editDialog = page.getByRole('dialog');
  await editDialog
    .getByLabel('Mặt sau (Nghĩa / diễn đạt chuẩn & giải thích)')
    .fill('giảm nhẹ tác động lên môi trường');
  await editDialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(deck.getByText('Đã cập nhật thẻ từ vựng.')).toBeVisible();

  await firstCard.getByRole('button', { name: 'Lưu trữ' }).click();
  await expect(deck.getByText('Đã lưu trữ thẻ khỏi hàng đợi ôn tập.')).toBeVisible();
  await deck.getByLabel('Trạng thái thẻ').selectOption('archived');
  const archivedCard = deck.locator('article').filter({ hasText: 'mitigate environmental impact' });
  await archivedCard.getByRole('button', { name: 'Khôi phục' }).click();
  await expect(deck.getByText('Đã khôi phục thẻ về hàng đợi ôn tập hôm nay.')).toBeVisible();
  await deck.getByLabel('Trạng thái thẻ').selectOption('');
  await deck.getByRole('button', { name: 'Chỉ thẻ đến hạn' }).click();
  await expect(deck.getByText('mitigate environmental impact', { exact: true })).toBeVisible();
  expect(recordedPatches.some((p) => p.body.status === 'archived')).toBe(true);
  expect(recordedPatches.some((p) => p.body.status === 'active')).toBe(true);
});

test('1-click Lưu vào sổ từ works from lesson notes and completed Reading practice, and Tiến bộ renders 4-skill SVG chart & opens session cleanly', async ({
  page,
}) => {
  const createdPayloads: Record<string, unknown>[] = [];
  await setupStudyLoopRoutes(page, {
    onCardCreate: (body) => {
      createdPayloads.push(body);
    },
  });

  // 1. From /student/lich-hoc/:id structured lesson notes takeaway
  await page.goto(`/student/lich-hoc/${lessonId}?ho-so=${enrollment.id}`);
  const takeawayRow = page.locator('li').filter({ hasText: 'curb carbon emissions' });
  await takeawayRow.getByRole('button', { name: 'Lưu vào sổ từ' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByLabel('Mặt trước (Từ / cụm từ / lỗi cần nhớ)')).toHaveValue(
    'curb carbon emissions',
  );
  await modal.getByRole('button', { name: 'Lưu vào sổ từ' }).click();
  await expect(page.getByText('Đã lưu thẻ vào sổ từ ôn tập.')).toBeVisible();
  expect(createdPayloads[0]).toMatchObject({
    enrollment_id: enrollment.id,
    skill: 'speaking',
    prompt_front: 'curb carbon emissions',
  });

  // 2. From completed Reading practice session on /student/tu-luyen (and fallback goal option shown in modal)
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&phien=${readingSessionId}`);
  const questionCard = page.locator('.practice-question-card');
  await questionCard.getByRole('button', { name: 'Lưu vào sổ từ' }).click();
  const readingModal = page.getByRole('dialog');
  await expect(readingModal.getByLabel('Mặt trước (Từ / cụm từ / lỗi cần nhớ)')).toHaveValue(
    /What key benefit do urban wetlands provide/,
  );
  await expect(readingModal.getByLabel('Gắn với mục tiêu lộ trình (tùy chọn)')).toHaveValue(
    goalTwoId,
  );
  await readingModal.getByRole('button', { name: 'Lưu vào sổ từ' }).click();
  await expect(readingModal).toHaveCount(0);
  expect(createdPayloads[1]).toMatchObject({
    enrollment_id: enrollment.id,
    skill: 'reading',
    category: 'comprehension',
    learning_plan_item_id: goalTwoId,
  });

  // Standalone Reading Focus Page has Return button back to Chọn ôn tập hub
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await page.getByTestId('learner-focus-return').click();
  await expect(page).toHaveURL(new RegExp(`/student/tu-luyen\\?ho-so=${enrollment.id}`));

  // 3. Tiến bộ tab on Chọn ôn tập renders 4-skill SVG chart, and Phiên gần đây opens session in standalone Focus Mode
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&muc=tien-bo`);
  const chart = page.getByTestId('practice-progress-chart');
  await expect(chart).toBeVisible();
  await expect(chart.locator('.skill-progress-card')).toHaveCount(4);
  await expect(chart.locator('svg polyline')).toHaveCount(3);
  await expect(chart.locator('svg circle.sparkline-dot')).toHaveCount(7);
  await expect(chart.locator('svg line.sparkline-baseline')).toHaveCount(3);
  await page.getByRole('tab', { name: 'Phiên gần đây', exact: true }).click();
  const historyPanel = page.locator('#practice-history');
  await expect(historyPanel).toBeVisible();
  await historyPanel.getByRole('link', { name: 'Mở phiên', exact: true }).first().click();
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(page.getByTestId('practice-reading-workspace')).toBeVisible();
});

for (const viewport of [
  { name: 'mobile-320', width: 320, height: 568 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'tablet-768', width: 768, height: 1024 },
]) {
  test(`study loop pages have zero horizontal overflow on ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await setupStudyLoopRoutes(page);

    const routes: Array<{ url: string; waitFor: () => Promise<void> }> = [
      {
        url: `/student?ho-so=${enrollment.id}`,
        waitFor: () => expect(page.getByTestId('student-daily-plan')).toBeVisible(),
      },
      {
        url: `/student/tu-luyen?ho-so=${enrollment.id}&muc=so-tu`,
        waitFor: () => expect(page.getByTestId('practice-review-deck')).toBeVisible(),
      },
      {
        url: `/student/tu-luyen?ho-so=${enrollment.id}&muc=tien-bo`,
        waitFor: () => expect(page.getByTestId('practice-progress-chart')).toBeVisible(),
      },
      {
        url: '/student/ho-so',
        waitFor: () => expect(page.locator('section.student-profile')).toBeVisible(),
      },
    ];

    for (const entry of routes) {
      await page.goto(entry.url);
      await entry.waitFor();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }
  });
}
