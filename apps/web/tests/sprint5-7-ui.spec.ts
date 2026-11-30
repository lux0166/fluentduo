import { expect, test } from '@playwright/test';
import type { Output, User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const adminId = '00000000-0000-4000-8000-000000000001';
const teacherId = '00000000-0000-4000-8000-000000000002';
const studentId = '00000000-0000-4000-8000-000000000003';
const enrollmentId = '00000000-0000-4000-8000-000000000010';
const lessonId = '00000000-0000-4000-8000-000000000020';

function makeUser(role: 'admin' | 'teacher' | 'student'): User {
  return {
    id: role === 'admin' ? adminId : role === 'teacher' ? teacherId : studentId,
    email: `${role}@example.invalid`,
    display_name: role === 'admin' ? 'Admin S57' : role === 'teacher' ? 'GV Minh S57' : 'HV An S57',
    roles: [role],
    permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
    admin_roles:
      role === 'admin'
        ? [{ id: '00000000-0000-4000-8000-000000000099', slug: 'super_admin', name: 'Super Admin' }]
        : [],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
}

test('admin records 0 VND complimentary payment and views monthly teacher payroll summary', async ({
  page,
}) => {
  const user = makeUser('admin');
  let recordedBody: Record<string, unknown> | null = null;

  const sampleEnrollment = {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
    course_id: '00000000-0000-4000-8000-000000000030',
    course_title_snapshot: 'Giao tiếp 1-1',
    package_units_snapshot: 6,
    agreed_price_vnd: 1800000,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: '2026-10-01T00:00:00Z',
    student_display_name: 'HV An S57',
    mentor_display_name: 'GV Minh S57',
    credits_available: 0,
    can_record_payment: true,
  };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') {
      return route.fulfill({ json: user });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({
        json: {
          items: [sampleEnrollment],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: sampleEnrollment });
    }
    if (path === '/api/v1/payment-records' && req.method() === 'GET') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/payment-records' && req.method() === 'POST') {
      recordedBody = req.postDataJSON() as Record<string, unknown>;
      return route.fulfill({
        status: 201,
        json: {
          id: '00000000-0000-4000-8000-000000000041',
          enrollment_id: enrollmentId,
          amount_vnd: 0,
          credit_units: 2,
          method: 'complimentary',
          reference: String(recordedBody.reference ?? 'GIFT-01'),
          status: 'pending',
          confirmed_by: null,
          confirmed_at: null,
          version: 1,
          created_at: '2026-12-01T00:00:00Z',
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          totals: { available: 0, reserved: 0, consumed: 0 },
          detailed_totals: {
            available: 0,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
          },
          items: [],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-lots`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 0, lesson_reserved: 0, refund_held: 0, consumed: 0, refunded: 0 },
          lots: [],
        },
      });
    }
    if (
      path === '/api/v1/refund-requests' ||
      path === '/api/v1/payment-orders' ||
      path === '/api/v1/billing/webhooks/events' ||
      path === `/api/v1/students/${studentId}`
    ) {
      if (path === `/api/v1/students/${studentId}`) {
        return route.fulfill({
          json: {
            user_id: studentId,
            display_name: 'HV An S57',
            contact: null,
            target_description: '',
            timezone: 'Asia/Ho_Chi_Minh',
            weekly_study_goal_days: 4,
            version: 1,
          },
        });
      }
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/payment-order-quote`) {
      return route.fulfill({
        json: {
          available: true,
          can_choose_credit_units: true,
          blocked_code: null,
          amount_vnd: 1200000,
          credit_units: 4,
          min_credit_units: 1,
          max_credit_units: 1000,
        },
      });
    }
    if (path === '/api/v1/admin/payroll/teaching-summary') {
      return route.fulfill({
        json: {
          month: url.searchParams.get('month') ?? '2026-12',
          timezone: 'Asia/Ho_Chi_Minh',
          items: [
            {
              teacher_id: teacherId,
              display_name: 'GV Minh S57',
              completed_lessons: 4,
              taught_hours: 4,
              hourly_rate_vnd: 250000,
              estimated_payout_vnd: 1000000,
            },
          ],
        },
      });
    }
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/admin/thanh-toan?ho-so=${enrollmentId}`);
  await page.getByRole('button', { name: 'Ghi nhận thanh toán' }).first().click();
  await page.locator('#payment-method').selectOption('complimentary');
  await expect(page.locator('#payment-amount')).toHaveValue('0');
  await page.locator('#payment-credits').fill('2');
  await page.locator('#payment-reference').fill('GIFT-S5-01');
  await page.locator('form').getByRole('button', { name: 'Ghi nhận thanh toán' }).click();

  await expect
    .poll(() => recordedBody)
    .toMatchObject({
      method: 'complimentary',
      amount_vnd: 0,
      credit_units: 2,
      reference: 'GIFT-S5-01',
    });

  await page.getByRole('link', { name: 'Thù lao giảng viên' }).click();
  await expect(page.getByText('GV Minh S57')).toBeVisible();
  await expect(page.getByText('250.000')).toBeVisible();
  await expect(page.getByText('1.000.000')).toBeVisible();
});

test('admin approves pending rubric and navigates QA team overview and feedback inbox', async ({
  page,
}) => {
  const user = makeUser('admin');
  let rubricStatus: 'pending_specialist_review' | 'approved' = 'pending_specialist_review';

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: user });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/rubrics') {
      return route.fulfill({
        json: {
          items: [
            {
              version: 'general-comm-v1',
              program: 'general_communication',
              title: 'Giao tiếp Tổng quát',
              scale_min: 0,
              scale_max: 100,
              step: 1,
              unit_label: 'điểm',
              aggregation_rule: 'mean_integer',
              review_status: rubricStatus,
              source_reference: 'CEFR',
              active: true,
              criteria: [],
            },
          ],
        },
      });
    }
    if (path === '/api/v1/rubrics/general-comm-v1/approve' && req.method() === 'POST') {
      rubricStatus = 'approved';
      return route.fulfill({
        json: {
          version: 'general-comm-v1',
          program: 'general_communication',
          title: 'Giao tiếp Tổng quát',
          scale_min: 0,
          scale_max: 100,
          step: 1,
          unit_label: 'điểm',
          aggregation_rule: 'mean_integer',
          review_status: 'approved',
          source_reference: 'CEFR',
          active: true,
          criteria: [],
        },
      });
    }
    if (path === '/api/v1/users') {
      return route.fulfill({
        json: {
          items: [
            {
              id: teacherId,
              email: 'gv@example.invalid',
              display_name: 'GV Minh S57',
              roles: ['teacher'],
              status: 'active',
              must_change_password: false,
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/reports/teaching-quality/overview') {
      return route.fulfill({
        json: {
          from: '2026-10-01T00:00:00Z',
          to: '2026-11-01T00:00:00Z',
          as_of: '2026-11-02T00:00:00Z',
          minimum_feedback_count: 3,
          items: [
            {
              teacher_id: teacherId,
              display_name: 'GV Minh S57',
              completed: 5,
              no_show: 0,
              cancelled: 2,
              student_cancelled: 2,
              pending_overdue: 0,
              completion_rate: 5 / 7,
              teacher_completion_rate: 1,
              feedback_count: 3,
              feedback_rate: 0.6,
              average_satisfaction: 4.7,
              average_content_fit: 4.8,
              insufficient_data: false,
            },
          ],
        } satisfies Output<'/api/v1/reports/teaching-quality/overview'>,
      });
    }
    if (path === '/api/v1/reports/teaching-quality/feedback') {
      return route.fulfill({
        json: {
          items: [
            {
              lesson_id: lessonId,
              teacher_id: teacherId,
              teacher_name: 'GV Minh S57',
              student_id: studentId,
              student_name: 'HV An S57',
              satisfaction: 2,
              content_fit: 4,
              comment: 'Cần chậm lại phần phát âm.',
              created_at: '2026-11-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        } satisfies Output<'/api/v1/reports/teaching-quality/feedback'>,
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/admin/thang-danh-gia');
  await page.getByRole('button', { name: 'Phê duyệt thang điểm' }).click();
  await expect(page.getByText('Đã duyệt')).toBeVisible();

  await page.goto('/admin/chat-luong?tab=overview');
  await expect(page.getByText('So sánh toàn đội ngũ')).toBeVisible();
  await expect(page.getByText('GV Minh S57')).toBeVisible();
  await page.getByRole('tab', { name: 'Hộp thư phản hồi' }).click();
  await expect(page.getByText('Cần chậm lại phần phát âm.')).toBeVisible();
});

test('student sees AI safety note and Transcript stays hidden before listening submission', async ({
  page,
}) => {
  const user = makeUser('student');
  const sessionId = '00000000-0000-4000-8000-000000000909';
  const rubric = {
    version: 'internal-v1',
    title: 'Thang nội bộ · 0–4',
    scale_type: 'numeric',
    scale_min: 0,
    scale_max: 4,
    step: 0.5,
    unit_label: 'điểm',
  };
  const listeningSession = {
    id: sessionId,
    enrollment_id: enrollmentId,
    skill: 'listening',
    mode: 'skill_practice',
    difficulty_band: 'core',
    writing_task_type: null,
    speaking_part_kind: null,
    topic_title: 'Hiệu chỉnh cảm biến',
    status: 'ready',
    resolved_rubric: rubric,
    prompt_payload: {
      skill: 'listening',
      topic_title: 'Hiệu chỉnh cảm biến',
      difficulty_band: 'core',
      instructions: 'Nghe đoạn trao đổi kỹ thuật và trả lời các câu hỏi bên phải.',
      scenario_title: 'Hiệu chỉnh cảm biến',
      context_preview: 'baseline check',
      segments: [{ speaker_label: 'Maya', text: 'Opening calibration notes.' }],
      segment_count: 1,
      questions: [
        {
          question_id: 'lq1',
          prompt: 'Mục tiêu chính là gì?',
          options: [
            { key: 'A', text: 'Kiểm tra baseline' },
            { key: 'B', text: 'Khởi động lại máy' },
          ],
          correct_option: null,
          explanation: null,
        },
      ],
    },
    version: 1,
    created_at: '2026-12-01T00:00:00Z',
    attempts: [],
  };

  await page.route('**/api/v1/**', async (route) => {
    const reqUrl = new URL(route.request().url());
    const path = reqUrl.pathname;
    if (path === '/api/v1/auth/me') {
      return route.fulfill({ json: user });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: '00000000-0000-4000-8000-000000000030',
              course_title_snapshot: 'Giao tiếp 1-1',
              package_units_snapshot: 6,
              agreed_price_vnd: 1800000,
              onboarding_policy_snapshot: 'flexible',
              onboarding_status: 'not_applicable',
              status: 'active',
              version: 1,
              created_at: '2026-10-01T00:00:00Z',
              student_display_name: 'HV An S57',
              mentor_display_name: 'GV Minh S57',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/ai-consent`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          allowed: true,
          can_update: true,
          version: 1,
          updated_at: '2026-12-01T00:00:00Z',
        },
      });
    }
    if (path === '/api/v1/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          practice_access: 'full',
          ai_enabled: true,
          execution_mode: 'live',
          daily_used: 0,
          daily_limit: 10,
          audio_mode: 'browser_only',
          supported_audio_mimes: ['audio/wav', 'audio/webm'],
          resolved_rubric: rubric,
          due_review_count: 1,
          mastered_review_count: 0,
          weakest_skills: [],
          active_goals: [],
          recent_errors: [],
          recent_takeaways: [],
          recommendations: [],
        },
      });
    }
    if (path === '/api/v1/ai-practice/sessions') {
      return route.fulfill({ json: { items: [listeningSession], next_cursor: null } });
    }
    if (path === `/api/v1/ai-practice/sessions/${sessionId}`) {
      return route.fulfill({ json: listeningSession });
    }
    if (path === '/api/v1/ai-practice/review-cards') {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          summary: {
            due_count: 0,
            mastered_count: 0,
            box_counts: { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/student/tu-luyen?ho-so=${enrollmentId}&ky-nang=listening&phien=${sessionId}`);
  await expect(page.getByTestId('ai-safety-note')).toBeVisible();
  const listeningWs = page.getByTestId('practice-listening-workspace');
  await expect(listeningWs).toBeVisible();
  await expect(listeningWs.getByRole('button', { name: 'Transcript', exact: true })).toBeHidden();
});
