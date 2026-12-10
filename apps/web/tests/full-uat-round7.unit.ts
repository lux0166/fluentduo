import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  ADMIN_COMMAND_NAV_ITEMS,
  ADMIN_NAV_GROUPS,
  ADMIN_NAV_ITEMS,
  filterAdminNavGroups,
  filterAdminNavItems,
} from '../src/admin/admin-nav';
import { formatAuditAction, formatAuditEntity } from '../src/admin/audit-labels';
import { formatExamPaperDisplay } from '../src/exams/exams-utils';
import { resolveSelectedTicketId } from '../src/support-tickets';

const webSrcDir = path.resolve(import.meta.dirname, '..', 'src');

function readWebSrc(relPath: string): string {
  return readFileSync(path.join(webSrcDir, relPath), 'utf8');
}

test('FULL-ISS-01 & FULL-ISS-13: DialogContent is viewport-scrollable and disputes modal is compact with clean Vietnamese labels', () => {
  const dialogSrc = readWebSrc('admin/ui/dialog.tsx');
  assert.match(dialogSrc, /max-h-\[calc\(100dvh-2rem\)\]/);
  assert.match(dialogSrc, /overflow-y-auto/);

  const disputesSrc = readWebSrc('admin/admin-disputes.tsx');
  assert.match(
    disputesSrc,
    /<LessonAttendanceLogCard\s+lessonId=\{selected\.lesson_id\}\s+compact/,
  );
  assert.equal(disputesSrc.includes('(teacher_no_show)'), false);
  assert.equal(disputesSrc.includes('(cancelled)'), false);
});

test('FULL-ISS-02: Admin navigation restores RBAC-gated modules and full command palette without cluttering primary sidebar', () => {
  assert.equal(ADMIN_NAV_GROUPS.length, 4);
  assert.equal(ADMIN_NAV_ITEMS.length, 13);

  const sidebarPaths = ADMIN_NAV_ITEMS.map((item) => item.to);
  assert.equal(new Set(sidebarPaths).size, sidebarPaths.length);

  // Command palette includes every secondary route with unique paths
  const commandPaths = ADMIN_COMMAND_NAV_ITEMS.map((item) => item.to);
  assert.equal(new Set(commandPaths).size, commandPaths.length);
  for (const requiredRoute of [
    '/admin/kiem-toan',
    '/admin/tac-vu-ai',
    '/admin/tac-vu-ai/cau-hinh',
    '/admin/ho-tro',
    '/admin/chat-luong',
    '/admin/cai-dat',
    '/admin/email-outbox',
    '/admin/thong-bao/gui-hang-loat',
    '/admin/thanh-toan/cong-giang-vien',
    '/admin/thanh-toan/doi-soat',
    '/admin/thanh-toan/khuyen-mai',
    '/admin/thanh-toan/cho-xu-ly',
    '/admin/bao-cao-tai-chinh',
    '/admin/lich-hoc/khieu-nai',
    '/admin/lich-hoc/day-thay',
    '/admin/ngan-hang-cau-hoi',
    '/admin/thang-danh-gia',
    '/admin/tai-khoan/vai-tro',
  ]) {
    assert.ok(
      commandPaths.includes(requiredRoute),
      `Expected ${requiredRoute} in ADMIN_COMMAND_NAV_ITEMS`,
    );
  }

  // Auditor (9 read permissions) can click Audit Log + AI Jobs in sidebar and Email Outbox in Cmd+K
  const auditor = {
    permissions: [
      'dashboard.view',
      'academics.view',
      'admissions.view',
      'scheduling.view',
      'billing.view',
      'support.view',
      'quality.view',
      'ai.view',
      'audit.view',
    ],
  };
  const auditorSidebarIds = filterAdminNavGroups(auditor).flatMap((g) => g.items.map((i) => i.id));
  assert.ok(auditorSidebarIds.includes('audit'));
  assert.ok(auditorSidebarIds.includes('ai-jobs'));
  assert.ok(auditorSidebarIds.includes('support'));
  assert.ok(auditorSidebarIds.includes('quality'));
  assert.equal(auditorSidebarIds.includes('accounts'), false);
  assert.equal(auditorSidebarIds.includes('settings'), false);

  const auditorCmdPaths = filterAdminNavItems(ADMIN_COMMAND_NAV_ITEMS, auditor).map((i) => i.to);
  assert.ok(auditorCmdPaths.includes('/admin/email-outbox'));
  assert.equal(auditorCmdPaths.includes('/admin/cai-dat'), false);
  assert.equal(auditorCmdPaths.includes('/admin/thong-bao/gui-hang-loat'), false);

  // Finance admin (7 permissions) reaches payroll, BI, reconciliation, vouchers via Cmd+K and Finance Subnav
  const financeAdmin = {
    permissions: [
      'dashboard.view',
      'academics.view',
      'billing.view',
      'billing.manage',
      'billing.refunds.approve',
      'payroll.manage',
      'audit.view',
    ],
  };
  const financeCmdPaths = filterAdminNavItems(ADMIN_COMMAND_NAV_ITEMS, financeAdmin).map(
    (i) => i.to,
  );
  assert.ok(financeCmdPaths.includes('/admin/thanh-toan/cong-giang-vien'));
  assert.ok(financeCmdPaths.includes('/admin/bao-cao-tai-chinh'));
  assert.ok(financeCmdPaths.includes('/admin/thanh-toan/doi-soat'));
  assert.ok(financeCmdPaths.includes('/admin/thanh-toan/khuyen-mai'));
  assert.equal(financeCmdPaths.includes('/admin/tai-khoan'), false);
});

test('FULL-ISS-03: Student past scheduled lesson hides live room actions and defaults dispute reason cleanly', () => {
  const studentSrc = readWebSrc('student.tsx');
  assert.match(studentSrc, /const lessonEnded\s*=/);
  assert.match(studentSrc, /lesson\.status === 'scheduled' && !lessonEnded/);
  assert.match(
    studentSrc,
    /!\(lessonEnded && !policy\?\.cancellation\)\s*&&\s*policy\?\.reschedule_block === 'RESCHEDULE_WINDOW_CLOSED'/,
  );

  const disputeModalSrc = readWebSrc('lesson-dispute-modal.tsx');
  assert.match(disputeModalSrc, /lesson\.status === 'scheduled'\s*\?\s*'teacher_absent'/);
  assert.match(disputeModalSrc, /canReportNoShow\s*\?\s*'Khiếu nại buổi học'/);
});

test('FULL-ISS-04: resolveSelectedTicketId keeps newly created ticket selected while list reloads', () => {
  const existing = [{ id: 'ticket-1' }, { id: 'ticket-2' }];
  // Newly created ticket not yet in stale list -> keep it selected so detail request is not aborted!
  assert.equal(resolveSelectedTicketId(existing, 'ticket-new', 'ticket-new'), 'ticket-new');
  // Empty stale list while newly created ticket is pending -> keep pending ticket selected
  assert.equal(resolveSelectedTicketId([], 'ticket-new', 'ticket-new'), 'ticket-new');
  // Once list contains it -> remains selected
  assert.equal(
    resolveSelectedTicketId([{ id: 'ticket-new' }, ...existing], 'ticket-new', 'ticket-new'),
    'ticket-new',
  );
  // Stale selected ID without pending creation falls back to first ticket
  assert.equal(resolveSelectedTicketId(existing, 'ticket-deleted', null), 'ticket-1');
  // Empty list without pending creation clears selection
  assert.equal(resolveSelectedTicketId([], 'ticket-deleted', null), '');
});

test('FULL-ISS-05: AdminSubstitutesPage defaults statusFilter to all requests', () => {
  const subsSrc = readWebSrc('admin/admin-substitutes.tsx');
  assert.match(subsSrc, /useState<'' \| SubstituteStatus>\(''\)/);
});

test('FULL-ISS-06 & FULL-ISS-13: TeacherGradingQueue supports FSRS error_tags and prevents snippet button wrap', () => {
  const queueSrc = readWebSrc('teacher-grading-queue.tsx');
  assert.match(queueSrc, /ReviewErrorTagsField/);
  assert.match(queueSrc, /error_tags:\s*errorTags/);
  assert.match(queueSrc, /shrink-0\s+whitespace-nowrap/);
});

test('FULL-ISS-07 & FULL-ISS-14: AdminPaymentsHub exposes Refunds tab, includes refunds on All tab, and uses compact date', () => {
  const paymentsSrc = readWebSrc('admin/admin-payments.tsx');
  assert.match(paymentsSrc, /<TabsTrigger value="hoan-tien">/);
  assert.equal(paymentsSrc.includes("section !== 'hoan-tien' && section !== 'khuyen-mai'"), false);
  assert.match(paymentsSrc, /calendarDate\(payment\.created_at\)/);
});

test('FULL-ISS-08: AdminRolesPage computes permission total dynamically instead of hardcoded 18', () => {
  const rolesSrc = readWebSrc('admin/admin-roles.tsx');
  assert.equal(rolesSrc.includes('toàn bộ 18 quyền'), false);
  assert.equal(rolesSrc.includes('/18)'), false);
  assert.match(rolesSrc, /totalPermissionsCount/);
});

test('FULL-ISS-09 & FULL-ISS-18: ExamRunner aligns result CardHeader left, pauses timer on submit, and shows grading feedback', () => {
  const runnerSrc = readWebSrc('exams/exam-runner.tsx');
  assert.match(runnerSrc, /submittingAction/);
  assert.match(runnerSrc, /Đang nộp & chấm bài/);
  assert.match(runnerSrc, /<CardHeader className="flex-col items-stretch gap-2">/);
});

test('FULL-ISS-10: LearnerBilling clears voucherInput after creating VietQR order', () => {
  const billingSrc = readWebSrc('learner-billing.tsx');
  const createBlock = billingSrc.slice(
    billingSrc.indexOf('function handleCreateOrder'),
    billingSrc.indexOf('function handleCancelOrderSubmit'),
  );
  assert.match(createBlock, /setAppliedVoucher\(null\)/);
  assert.match(createBlock, /setVoucherInput\(''\)/);
});

test('FULL-ISS-11: formatExamPaperDisplay strips dataset slugs, preserves CEFR tags, and localizes English crawler summaries', () => {
  const writing = formatExamPaperDisplay(
    'IELTS Writing Task 2 — Academic Essays (chillies-ielts-writing-task2)',
    'IELTS Writing (B2) from chillies (CC-BY-4.0). 8 verified questions.',
  );
  assert.equal(writing.title, 'IELTS Writing Task 2 — Academic Essays');
  assert.equal(writing.summary, 'Đề luyện IELTS Viết (B2) · 8 câu hỏi đã kiểm duyệt.');
  assert.equal(writing.attribution, 'chillies (CC-BY-4.0)');

  const speaking = formatExamPaperDisplay(
    'IELTS Speaking Part 1–3 — Personal & Society (B1–B2)',
    'IELTS Speaking (B2) from tya123233 (CC-BY-4.0). 4 verified questions.',
  );
  assert.equal(speaking.title, 'IELTS Speaking Part 1–3 — Personal & Society (B1–B2)');
  assert.equal(speaking.summary, 'Đề luyện IELTS Nói (B2) · 4 câu hỏi đã kiểm duyệt.');
  assert.equal(speaking.attribution, 'tya123233 (CC-BY-4.0)');

  const vocab = formatExamPaperDisplay(
    'Academic Vocabulary Set (Word Atlas CC-BY-4.0)',
    'Đề luyện từ vựng học thuật theo chủ đề.',
  );
  assert.equal(vocab.title, 'Academic Vocabulary Set');
  assert.equal(vocab.summary, 'Đề luyện từ vựng học thuật theo chủ đề.');
  assert.equal(vocab.attribution, 'Word Atlas CC-BY-4.0');

  const listening = formatExamPaperDisplay('Listening Practice Set 1 (WAV + WebVTT)', null);
  assert.equal(listening.title, 'Listening Practice Set 1');
  assert.equal(listening.summary, null);
});

test('FULL-ISS-12: DashboardWorkQueue sums server tab counts for Tất cả tab', () => {
  const queueSrc = readWebSrc('admin/dashboard-work-queue.tsx');
  assert.equal(queueSrc.includes('all: rows.length'), false);
  assert.match(queueSrc, /all:\s*payments\s*\+\s*refunds\s*\+\s*lessons\s*\+\s*credits/);
});

test('FULL-ISS-13: Audit labels cover all production entity types/actions, pause_until is formatted DD/MM/YYYY, and TeacherPayslips checks bank account', () => {
  assert.equal(formatAuditEntity('support_ticket'), 'Yêu cầu hỗ trợ');
  assert.equal(formatAuditEntity('promo_voucher'), 'Mã giảm giá');
  assert.equal(formatAuditEntity('substitute_request'), 'Yêu cầu dạy thay');
  assert.equal(formatAuditEntity('lesson_dispute'), 'Khiếu nại buổi học');
  assert.equal(formatAuditEntity('email_outbox'), 'Hàng đợi Email');
  assert.equal(formatAuditEntity('enrollment_change_request'), 'Yêu cầu thay đổi hồ sơ');
  assert.equal(formatAuditEntity('exam_attempt'), 'Lượt làm đề');

  assert.equal(formatAuditAction('support_ticket.created'), 'Tạo yêu cầu hỗ trợ');
  assert.equal(formatAuditAction('voucher.created'), 'Tạo mã giảm giá');
  assert.equal(formatAuditAction('substitute_request.claimed'), 'Nhận dạy thay');
  assert.equal(formatAuditAction('lesson_dispute.resolved'), 'Xử lý khiếu nại buổi học');
  assert.equal(formatAuditAction('lesson.teacher_no_show_reported'), 'Báo giáo viên vắng mặt');
  assert.equal(
    formatAuditAction('enrollment_change_request.created'),
    'Gửi yêu cầu thay đổi hồ sơ',
  );

  const auditSrc = readWebSrc('admin-audit.tsx');
  assert.match(auditSrc, /actor_display_name/);

  const changeModalSrc = readWebSrc('enrollment-change-modal.tsx');
  assert.match(changeModalSrc, /calendarDate\(item\.pause_until\)/);
  assert.match(changeModalSrc, /!notice\s*&&/);

  const enrollReqSrc = readWebSrc('admin/enrollment-requests.tsx');
  assert.match(enrollReqSrc, /calendarDate\(row\.pause_until\)/);

  const payslipsSrc = readWebSrc('teacher-payslips.tsx');
  assert.match(payslipsSrc, /\/teachers\/me\/payout-account/);
});

test('FULL-ISS-15: Vouchers table renders full-width with compact date formatting', () => {
  const adminRoutesSrc = readWebSrc('admin.tsx');
  const vouchersBlock = adminRoutesSrc.slice(
    adminRoutesSrc.indexOf('path="thanh-toan/khuyen-mai"'),
  );
  assert.equal(vouchersBlock.includes('xl:col-span-7'), false);

  const vouchersCardSrc = readWebSrc('admin/payments/admin-vouchers.tsx');
  assert.match(vouchersCardSrc, /calendarDate\(voucher\.valid_until\)/);
});

test('FULL-ISS-17: DashboardCharts hides operations card when neither scheduling nor admissions is visible', () => {
  const chartsSrc = readWebSrc('admin/dashboard-charts.tsx');
  assert.match(chartsSrc, /showOperationsCard/);
  assert.match(chartsSrc, /!showOperationsCard\s*\?\s*'lg:col-span-3'\s*:\s*'lg:col-span-2'/);
});

test('FULL-ISS-19: AdmissionsAdmin uses server counts_by_status and Email Outbox dropdown/table stay clean and compact', () => {
  const admissionsSrc = readWebSrc('admissions-admin.tsx');
  assert.match(admissionsSrc, /counts_by_status/);

  const outboxSrc = readWebSrc('admin/admin-email-outbox.tsx');
  assert.equal(outboxSrc.includes('Thất bại (failed)'), false);
  assert.equal(outboxSrc.includes('Đang chờ (pending)'), false);
  assert.equal(outboxSrc.includes('Đang gửi (sending)'), false);
  assert.equal(outboxSrc.includes('Đã gửi (sent)'), false);
  assert.match(outboxSrc, /max-w-\[180px\]\s+truncate/);
});
