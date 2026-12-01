import { createHmac, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Assignment, Lesson, Output, Submission } from '../src/api';
import { dateKey, fullDay, timeLabel, weekStart } from '../src/dates';
import { advanceQaClock, learningFixture, signIn as login } from './learning-fixture';

interface RubricDto {
  version: string;
  criteria: { id: string; skill: string; task_code: string; title: string }[];
}

async function signIn(page: Page, account: { id: string; email: string }) {
  await page.context().clearCookies();
  await login(page, account);
}

test('Phase 1 capstone: rubrics, VietQR webhook, lesson lifecycle, AI teacher review, evidence goal and FIFO refund', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240_000);
  if (!baseURL) throw new Error('Explicit baseURL required.');

  const now = Math.floor(Date.now() / 60_000) * 60_000;
  const hour = 3_600_000;
  const starts = Math.ceil(now / hour) * hour + 3 * hour;
  const ends = starts + hour;
  const f = await learningFixture(browser, baseURL);

  const [adminCtx, teacherCtx, studentCtx] = await Promise.all([
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
  ]);
  if (!adminCtx || !teacherCtx || !studentCtx) {
    throw new Error('Three browser contexts required.');
  }

  const admin = await adminCtx.newPage();
  const teacher = await teacherCtx.newPage();
  const student = await studentCtx.newPage();
  const pageErrors: string[] = [];
  for (const page of [admin, teacher, student]) {
    page.on('pageerror', (err) => pageErrors.push(err.message));
  }

  try {
    await signIn(admin, f.admin);
    await signIn(teacher, f.teacher);
    await signIn(student, f.student);

    // 1. Student navigates via Today -> Học phí & hoàn buổi -> creates VietQR order (4 units = 1,200,000 VND)
    await student.goto(`/student?ho-so=${f.enrollmentId}`);
    await expect(
      student.getByRole('link', { name: 'Học phí & hoàn buổi', exact: true }),
    ).toBeVisible();
    await student.getByRole('link', { name: 'Học phí & hoàn buổi', exact: true }).click();
    await expect(student).toHaveURL(new RegExp(`/student/hoc-phi\\?ho-so=${f.enrollmentId}`));
    await expect(
      student.getByRole('heading', { name: 'Học phí & VietQR', exact: true }),
    ).toBeVisible();

    await student.getByLabel('Số buổi muốn mua', { exact: true }).fill('4');
    await student.getByRole('button', { name: 'Tạo mã VietQR thanh toán', exact: true }).click();
    const qrCard = student.getByTestId('vietqr-card');
    await expect(qrCard).toBeVisible();
    await expect(qrCard.getByRole('img', { name: /Mã VietQR cho lệnh FD/ })).toBeVisible();
    const orderCode = (await qrCard.getByRole('heading', { level: 3 }).innerText()).trim();
    expect(orderCode).toMatch(/^FD[A-Z0-9]{12}$/);

    // Signed HMAC webhook settles order -> auto-grants 4 units
    const secret = process.env.BILLING_WEBHOOK_SECRET ?? 'fluentduo-sandbox-webhook-secret';
    const provider = process.env.BILLING_WEBHOOK_PROVIDER ?? 'vietqr_sandbox';
    const bankAccount = process.env.BILLING_BANK_ACCOUNT ?? '0000123456789';
    const webhookBody = JSON.stringify({
      provider_tx_id: `CAP-TX-${randomUUID()}`,
      account_number: bankAccount,
      transfer_direction: 'in',
      currency: 'VND',
      amount_vnd: 1_200_000,
      transfer_content: `Thanh toan ${orderCode}`,
      occurred_at: new Date().toISOString(),
    });
    const sig = `sha256=${createHmac('sha256', secret).update(webhookBody).digest('hex')}`;
    const webhookResp = await student.request.post(`/api/v1/billing/webhooks/${provider}`, {
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-signature': sig,
      },
      data: webhookBody,
    });
    expect(webhookResp.status()).toBe(200);
    const webhookJson = (await webhookResp.json()) as { status: string };
    expect(webhookJson.status).toBe('matched');

    await student.getByRole('button', { name: 'Làm mới', exact: true }).first().click();
    await expect(qrCard).toContainText('Đã thanh toán');
    await expect(
      student.getByRole('region', { name: 'Số buổi học', exact: true }).locator('.balance-main dd'),
    ).toHaveText('4');

    // 2. General Communication & IELTS Academic rubrics + student Band isolation
    const rubricsRes = await teacher.request.get('/api/v1/rubrics');
    expect(rubricsRes.status()).toBe(200);
    const rubrics = ((await rubricsRes.json()) as { items: RubricDto[] }).items;
    const general = rubrics.find((item) => item.version === 'general-comm-v1');
    const ielts = rubrics.find((item) => item.version === 'ielts-academic-v1');
    if (!general || !ielts) throw new Error('Missing seeded general/ielts rubrics');

    await teacher.goto(`/teacher/danh-gia?ho-so=${f.enrollmentId}`);
    await teacher.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
    await teacher
      .getByLabel('Bộ tiêu chí đánh giá', { exact: true })
      .selectOption('general-comm-v1');
    for (const crit of general.criteria) {
      const score =
        crit.skill === 'listening'
          ? '72'
          : crit.skill === 'speaking'
            ? '75'
            : crit.skill === 'reading'
              ? '78'
              : '74';
      await teacher.locator('#assessment-criterion-score-' + crit.id).fill(score);
    }
    await teacher
      .getByLabel('Nhận xét chung', { exact: true })
      .fill('Giao tiếp tổng quát tốt, phản xạ tự nhiên.');
    await teacher.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
    await expect(teacher.getByRole('status').filter({ hasText: 'Đã lưu bản nháp.' })).toBeVisible();
    await teacher.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
    const pubGenDialog = teacher.getByRole('dialog', { name: 'Công bố đánh giá', exact: true });
    await pubGenDialog.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
    await expect(pubGenDialog).not.toBeVisible();

    await advanceQaClock(1000);
    await teacher.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
    await teacher
      .getByLabel('Bộ tiêu chí đánh giá', { exact: true })
      .selectOption('ielts-academic-v1');
    await expect(
      teacher.getByText(
        'Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính thức.',
        { exact: true },
      ),
    ).toBeVisible();
    await teacher.getByLabel('Dạng bài Viết', { exact: true }).selectOption('ielts_writing_task2');
    for (const crit of ielts.criteria.filter((c) => c.task_code === 'ielts_listening_academic')) {
      await teacher.locator('#assessment-criterion-score-' + crit.id).fill('6');
    }
    for (const crit of ielts.criteria.filter((c) => c.task_code === 'ielts_speaking_full')) {
      await teacher.locator('#assessment-criterion-score-' + crit.id).fill('6,5');
    }
    for (const crit of ielts.criteria.filter((c) => c.task_code === 'ielts_reading_academic')) {
      await teacher.locator('#assessment-criterion-score-' + crit.id).fill('6');
    }
    for (const crit of ielts.criteria.filter((c) => c.task_code === 'ielts_writing_task2')) {
      await teacher.locator('#assessment-criterion-score-' + crit.id).fill('6,5');
    }
    await teacher
      .getByLabel('Nhận xét chung', { exact: true })
      .fill('Nền tảng IELTS Academic ổn định, Task 2 đạt Band 6.5.');
    await teacher.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
    await teacher.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
    const pubIeltsDialog = teacher.getByRole('dialog', { name: 'Công bố đánh giá', exact: true });
    await pubIeltsDialog.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
    await expect(pubIeltsDialog).not.toBeVisible();

    await student.goto(`/student/nang-luc?ho-so=${f.enrollmentId}`);
    await expect(student.getByText('IELTS Academic v1 · 0–9 band', { exact: true })).toBeVisible();
    await expect(student.locator('.assessment-point').nth(3)).toHaveText('Band 6,5/9');
    await expect(student.locator('.assessment-result')).not.toContainText('/100');

    // 3. Create & publish learning plan with evidence-gated goal (min_evidence_count = 1, independent)
    const writingObjective = 'Viết đoạn văn học thuật IELTS Task 2 có dẫn chứng';
    await teacher.goto(`/teacher/hoc-vien?ho-so=${f.enrollmentId}`);
    await teacher.getByRole('button', { name: 'Tạo lộ trình', exact: true }).click();
    await teacher
      .getByLabel('Mục tiêu lộ trình', { exact: true })
      .fill('Hoàn thiện kỹ năng viết IELTS Task 2 có lập luận chặt chẽ');
    const goalGroup = teacher.getByRole('group', { name: 'Nội dung 1', exact: true });
    await goalGroup.getByLabel('Kỹ năng', { exact: true }).selectOption('writing');
    await goalGroup.getByLabel('Mục tiêu nội dung', { exact: true }).fill(writingObjective);
    await goalGroup
      .getByLabel('Số bằng chứng tối thiểu (không bắt buộc)', { exact: true })
      .fill('1');
    await goalGroup.getByLabel('Mức đạt yêu cầu', { exact: true }).selectOption('independent');
    await teacher.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
    await expect(
      teacher.getByRole('status').filter({ hasText: 'Đã lưu bản nháp lộ trình.' }),
    ).toBeVisible();
    await teacher.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
    const pubPlanDialog = teacher.getByRole('dialog', { name: 'Công bố lộ trình', exact: true });
    await pubPlanDialog.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
    await expect(pubPlanDialog).not.toBeVisible();

    // 4. AI Assignment Suggestion -> Student submission + AI privacy check -> AI Writing Review (edit & approve)
    const assignRegion = teacher.getByRole('region', {
      name: 'Trợ lý AI gợi ý bài tập',
      exact: true,
    });
    await assignRegion.getByLabel('Kỹ năng trọng tâm', { exact: true }).selectOption('writing');
    await assignRegion.getByRole('button', { name: 'Gợi ý bài tập bằng AI', exact: true }).click();
    await expect(
      assignRegion.getByLabel('Tên bài tập (có thể sửa trước khi giao)', { exact: true }),
    ).toBeVisible();
    const assignmentTitle = 'Capstone IELTS Writing Task 2';
    await assignRegion
      .getByLabel('Tên bài tập (có thể sửa trước khi giao)', { exact: true })
      .fill(assignmentTitle);
    await assignRegion
      .getByLabel('Hạn nộp (giờ Việt Nam)', { exact: true })
      .fill(dateKey(new Date(now + 3 * 86_400_000)) + 'T18:00');
    await assignRegion.getByRole('checkbox').first().check();
    await assignRegion
      .getByRole('button', { name: 'Phê duyệt & Giao bài tập', exact: true })
      .click();
    await expect(teacher.locator('.task-link').filter({ hasText: assignmentTitle })).toBeVisible();

    const assignmentsResp = await student.request.get(
      `/api/v1/assignments?enrollment_id=${f.enrollmentId}`,
    );
    expect(assignmentsResp.status()).toBe(200);
    const assignmentList = (await assignmentsResp.json()) as { items: Assignment[] };
    const createdAssignment = assignmentList.items.find((item) => item.title === assignmentTitle);
    if (!createdAssignment) throw new Error('Expected AI-created assignment');

    // Student cannot read AI jobs and sees no AI panel
    expect(
      (await student.request.get(`/api/v1/ai-jobs?enrollment_id=${f.enrollmentId}`)).status(),
    ).toBe(403);
    await student.goto(`/student/bai-tap/${createdAssignment.id}`);
    await expect(
      student.getByRole('region', { name: 'Trợ lý AI gợi ý chấm bài viết', exact: true }),
    ).toHaveCount(0);

    const essay =
      'Academic writing improves when arguments use concrete evidence. ' +
      'Clear examples also strengthen paragraph coherence in IELTS Task 2.';
    await student.getByLabel('Nội dung bài làm', { exact: true }).fill(essay);
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã nộp bài.' })).toBeVisible();

    // Teacher reviews with AI writing review (IELTS Task 2), verifies verbatim quotes, edits & approves
    await teacher.goto(`/teacher/hoc-vien/bai-tap/${createdAssignment.id}?ho-so=${f.enrollmentId}`);
    const reviewRegion = teacher.getByRole('region', {
      name: 'Trợ lý AI gợi ý chấm bài viết',
      exact: true,
    });
    await reviewRegion
      .getByLabel('Thang chấm điểm', { exact: true })
      .selectOption('ielts-academic-v1');
    await reviewRegion
      .getByLabel('Dạng bài viết', { exact: true })
      .selectOption('ielts_writing_task2');
    await reviewRegion.getByRole('button', { name: 'Tạo gợi ý chấm bài AI', exact: true }).click();

    const criteriaList = reviewRegion.getByRole('list', {
      name: 'Chi tiết tiêu chí đánh giá AI',
      exact: true,
    });
    await expect(criteriaList).toBeVisible();
    await expect(criteriaList).toContainText('Trích dẫn nguyên văn từ bài làm');
    await expect(criteriaList).toContainText(
      'Academic writing improves when arguments use concrete evidence.',
    );

    const approvedFeedback = 'Bài viết mạch lạc, lập luận rõ và có dẫn chứng phù hợp.';
    await reviewRegion.getByLabel('Điểm cuối trước khi duyệt (0–100)', { exact: true }).fill('82');
    await reviewRegion
      .getByLabel('Nhận xét trước khi duyệt', { exact: true })
      .fill(approvedFeedback);
    await reviewRegion.getByRole('button', { name: 'Phê duyệt & Lưu điểm', exact: true }).click();
    await expect(reviewRegion).toContainText('Đã chỉnh sửa và phê duyệt');

    // Student sees ONLY final approved score/feedback, never raw AI draft metadata
    await student.reload();
    await expect(student.locator('.review-box')).toContainText('82/100');
    await expect(student.locator('.review-box')).toContainText(approvedFeedback);
    await expect(student.locator('body')).not.toContainText('Trích dẫn nguyên văn từ bài làm');
    const subCheck = (await (
      await student.request.get(`/api/v1/assignments/${createdAssignment.id}/submission`)
    ).json()) as Submission;
    expect(subCheck.score).toBe(82);

    // 5. Evidence-gated goal completion (blocked with 409 -> record independent evidence -> completed)
    await teacher.goto(`/teacher/hoc-vien?ho-so=${f.enrollmentId}`);
    const stageItem = teacher.getByRole('listitem', { name: 'Mục tiêu 1', exact: true });
    await expect(
      stageItem.getByText('Bằng chứng: 0/1 (Tự thực hiện)', { exact: true }),
    ).toBeVisible();
    await stageItem.getByRole('button', { name: 'Cập nhật trạng thái', exact: true }).click();
    const stageModal = teacher.getByRole('dialog', {
      name: 'Cập nhật trạng thái mục tiêu',
      exact: true,
    });
    await stageModal.getByLabel('Trạng thái', { exact: true }).selectOption('completed');
    await stageModal
      .getByLabel('Lý do cập nhật', { exact: true })
      .fill('Thử hoàn thành trước khi có bằng chứng.');
    await stageModal.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
    await expect(
      stageModal.getByText(
        'Chưa đủ bằng chứng đạt yêu cầu để hoàn thành mục tiêu này. Hãy ghi thêm bằng chứng đạt mức yêu cầu trước khi đánh dấu Đã hoàn thành.',
        { exact: true },
      ),
    ).toBeVisible();
    await stageModal.getByRole('button', { name: 'Hủy', exact: true }).click();

    // Record independent evidence on the reviewed assignment
    await teacher.goto(`/teacher/hoc-vien/bai-tap/${createdAssignment.id}?ho-so=${f.enrollmentId}`);
    await teacher
      .getByRole('button', { name: 'Ghi bằng chứng · ' + writingObjective, exact: true })
      .click();
    const evModal = teacher.getByRole('dialog', { name: 'Ghi bằng chứng học tập', exact: true });
    await evModal.getByLabel('Mức đạt quan sát được', { exact: true }).selectOption('independent');
    await evModal
      .getByLabel('Nhận xét dựa trên nguồn', { exact: true })
      .fill('Bài viết đạt mục tiêu lập luận độc lập.');
    await evModal.getByRole('button', { name: 'Ghi bằng chứng', exact: true }).click();
    await expect(evModal).not.toBeVisible();

    await teacher.goto(`/teacher/hoc-vien?ho-so=${f.enrollmentId}`);
    await expect(
      stageItem.getByText('Bằng chứng: 1/1 (Tự thực hiện)', { exact: true }),
    ).toBeVisible();
    await expect(stageItem.getByText('Đủ điều kiện hoàn thành', { exact: true })).toBeVisible();
    await stageItem.getByRole('button', { name: 'Cập nhật trạng thái', exact: true }).click();
    await stageModal.getByLabel('Trạng thái', { exact: true }).selectOption('completed');
    await stageModal
      .getByLabel('Lý do cập nhật', { exact: true })
      .fill('Đã đạt 1/1 bằng chứng tự thực hiện.');
    await stageModal.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
    await expect(stageModal).not.toBeVisible();
    await expect(stageItem.getByText('Đã hoàn thành', { exact: true })).toBeVisible();

    // 6. Lesson booking & completion (consumes 1 of 4 units -> 3 available, 1 consumed)
    const day = dateKey(new Date(starts));
    await teacher.goto('/teacher/gio-ranh');
    if (weekStart(day) !== weekStart(dateKey(new Date(now)))) {
      await teacher.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    }
    await teacher.getByRole('button', { name: 'Thêm giờ rảnh', exact: true }).click();
    const availDialog = teacher.getByRole('dialog');
    await availDialog
      .getByLabel('Bắt đầu', { exact: true })
      .fill(day + 'T' + timeLabel(new Date(starts).toISOString()));
    await availDialog
      .getByLabel('Kết thúc', { exact: true })
      .fill(dateKey(new Date(ends)) + 'T' + timeLabel(new Date(ends).toISOString()));
    await availDialog.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
    await expect(availDialog).not.toBeVisible();

    await student.goto(`/student/lich-hoc?dat=1&ho-so=${f.enrollmentId}`);
    await expect(
      student.getByRole('link', { name: 'Học phí & hoàn buổi', exact: true }),
    ).toBeVisible();
    await student.getByLabel('Giáo viên cho buổi học', { exact: true }).selectOption(f.teacher.id);
    if (weekStart(day) !== weekStart(dateKey(new Date(now)))) {
      await student.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    }
    await student.getByRole('button', { name: fullDay(day), exact: true }).click();
    await student
      .getByRole('button', { name: timeLabel(new Date(starts).toISOString()), exact: true })
      .click();
    const bookDialog = student.getByRole('dialog', { name: 'Xác nhận đặt buổi', exact: true });
    const lessonRespPromise = student.waitForResponse(
      (res) => res.url().endsWith('/api/v1/lessons') && res.request().method() === 'POST',
    );
    await bookDialog.getByRole('button', { name: 'Xác nhận đặt buổi', exact: true }).click();
    const lessonResp = await lessonRespPromise;
    expect(lessonResp.status()).toBe(201);
    const bookedLesson = (await lessonResp.json()) as Lesson;
    await expect(bookDialog).not.toBeVisible();

    // Advance QA clock & teacher browser clock past lesson end -> complete lesson
    await advanceQaClock(ends - now + 60_000);
    await teacher.clock.setFixedTime(new Date(ends + 60_000));
    await teacher.goto(`/teacher/buoi-hoc/${bookedLesson.id}`);
    await teacher.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
    const completeDialog = teacher.getByRole('dialog', {
      name: 'Xác nhận kết thúc buổi học',
      exact: true,
    });
    await completeDialog
      .getByLabel('Tổng kết buổi học', { exact: true })
      .fill('Học viên hoàn thành tốt phần luyện viết Task 2.');
    await completeDialog.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
    await expect(completeDialog).not.toBeVisible();

    // 7. FIFO partial refund hold (2 units) -> Admin payout settlement + balance reconciliation
    await student.goto(`/student/hoc-phi?ho-so=${f.enrollmentId}`);
    const studentRefunds = student.getByRole('region', {
      name: 'Hoàn tiền theo thứ tự FIFO',
      exact: true,
    });
    await expect(
      student.getByRole('region', { name: 'Số buổi học', exact: true }).locator('.balance-main dd'),
    ).toHaveText('3');
    await studentRefunds.getByLabel('Số buổi muốn hoàn', { exact: true }).fill('2');
    await expect(studentRefunds).toContainText('600.000');
    await studentRefunds
      .getByLabel('Tên ngân hàng nhận hoàn tiền', { exact: true })
      .fill('MB Bank');
    await studentRefunds.getByLabel('Số tài khoản ngân hàng', { exact: true }).fill('9876543210');
    await studentRefunds.getByLabel('Tên chủ tài khoản', { exact: true }).fill('NGUYEN VAN B');
    await studentRefunds
      .getByLabel('Lý do hoàn tiền', { exact: true })
      .fill('Hoàn 2 buổi chưa học do đổi kế hoạch.');
    await studentRefunds
      .getByRole('button', { name: 'Gửi yêu cầu hoàn tiền', exact: true })
      .click();
    await expect(studentRefunds).toContainText('Chờ duyệt');
    await expect(
      studentRefunds.locator('.balance-chip', { hasText: 'Buổi còn lại' }).locator('dd'),
    ).toHaveText('1');
    await expect(
      studentRefunds.locator('.balance-chip', { hasText: 'Đang giữ chờ hoàn' }).locator('dd'),
    ).toHaveText('2');

    // Admin views manual payment controls + webhook inbox + refunds -> approves & settles payout
    await admin.goto(`/admin/thanh-toan?ho-so=${f.enrollmentId}`);
    await expect(
      admin.getByRole('button', { name: 'Ghi nhận thanh toán', exact: true }),
    ).toBeVisible();
    await expect(
      admin.getByRole('region', { name: 'Hộp thư đối soát chuyển khoản', exact: true }),
    ).toBeVisible();
    const adminRefunds = admin.getByRole('region', {
      name: 'Hoàn tiền theo thứ tự FIFO',
      exact: true,
    });
    await adminRefunds
      .getByRole('button', { name: 'Duyệt hoàn tiền', exact: true })
      .first()
      .click();
    const approveDialog = admin.getByRole('dialog', {
      name: 'Duyệt yêu cầu hoàn tiền',
      exact: true,
    });
    await approveDialog
      .getByLabel('Lý do / Ghi chú', { exact: true })
      .fill('Xác nhận đủ 2 buổi khả dụng theo FIFO.');
    await approveDialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(approveDialog).not.toBeVisible();

    await adminRefunds
      .getByRole('button', { name: 'Xác nhận chi trả', exact: true })
      .first()
      .click();
    const settleDialog = admin.getByRole('dialog', {
      name: 'Xác nhận đã chi trả hoàn tiền',
      exact: true,
    });
    const payoutRef = `POUT-CAP-${randomUUID().slice(0, 8)}`;
    await settleDialog.getByLabel('Mã giao dịch chi trả', { exact: true }).fill(payoutRef);
    await settleDialog
      .getByLabel('Lý do / Ghi chú', { exact: true })
      .fill('Đã chuyển khoản hoàn 600.000 VND.');
    await settleDialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(settleDialog).not.toBeVisible();
    await expect(adminRefunds).toContainText('Đã hoàn tiền');
    await expect(adminRefunds).toContainText(payoutRef);

    // Final reconciled balance verification across Admin & Student
    await expect(
      admin.getByRole('region', { name: 'Số buổi học', exact: true }).locator('.balance-main dd'),
    ).toHaveText('1');
    await expect(
      adminRefunds.locator('.balance-chip', { hasText: 'Buổi còn lại' }).locator('dd'),
    ).toHaveText('1');
    await expect(
      adminRefunds.locator('.balance-chip', { hasText: 'Đang giữ chờ hoàn' }).locator('dd'),
    ).toHaveText('0');
    await expect(
      adminRefunds.locator('.balance-chip', { hasText: 'Buổi đã sử dụng' }).locator('dd'),
    ).toHaveText('1');
    await expect(
      adminRefunds.locator('.balance-chip', { hasText: 'Buổi đã hoàn tiền' }).locator('dd'),
    ).toHaveText('2');

    const ledgerRes = await student.request.get(
      `/api/v1/enrollments/${f.enrollmentId}/credit-ledger`,
    );
    expect(ledgerRes.status()).toBe(200);
    const ledgerJson = (await ledgerRes.json()) as Output<'/api/v1/enrollments/{id}/credit-ledger'>;
    expect(ledgerJson.totals).toEqual({ available: 1, reserved: 0, consumed: 1 });

    // Responsive check on desktop + 320px mobile
    for (const width of [1440, 320]) {
      await student.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
      const overflow = await student.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow at width ${width}`).toBe(false);
    }

    expect(pageErrors).toEqual([]);
  } finally {
    await adminCtx.close();
    await teacherCtx.close();
    await studentCtx.close();
  }
});
