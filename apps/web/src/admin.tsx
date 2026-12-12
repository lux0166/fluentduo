import type { ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { Empty, Heading, TextLink } from './ui';
import type { User } from './api';
import { AdmissionsAdmin } from './admissions-admin';
import { Courses } from './courses';
import { EnrollmentSetup } from './enrollment-setup';
import { EnrollmentRequestsAdmin } from './admin/enrollment-requests';
import { LearningProgress } from './learning-progress';
import { LearningHistory } from './learning-history';
import { AccountsEntry } from './accounts-entry';
import { AdminDashboard } from './admin-dashboard';
import { AdminAudit } from './admin-audit';
import { AdminAcademicSubnav, AdminAcademics, AdminAssignmentDetail } from './admin-academics';
import { AdminAiJobDetail, AdminAiJobs } from './admin-ai-jobs';
import { AdminAiSettingsPage } from './admin/admin-ai-settings';
import { AdminBroadcastsPage } from './admin/admin-broadcasts';
import { AdminEmailOutboxPage } from './admin/admin-email-outbox';
import { AdminPlatformSettingsPage } from './admin/admin-platform-settings';
import { AdminDisputesPage } from './admin/admin-disputes';
import { AdminSubstitutesPage } from './admin/admin-substitutes';
import { AdminSupportPage } from './admin/admin-support';
import { AdminForbiddenPage } from './admin/admin-forbidden';
import { hasAnyAdminPermission, type AdminPermission } from './admin/admin-permissions';
import { AdminFinanceSubnav } from './admin/admin-subnav';
import { AdminRolesPage } from './admin/admin-roles';
import { AdminRubricDirectory } from './admin/admin-rubric-directory';
import { AdminPracticeBank } from './admin/admin-practice-bank';
import { AdminEnrollmentSection } from './admin/admin-enrollment-toolbar';
import {
  AdminAvailability,
  AdminLesson,
  AdminSchedule,
  AdminScheduleBooking,
} from './admin-schedule';
import type { AccountsProps } from './accounts-data';
import { AdminBillingQueue } from './billing-records';
import { AdminBiAnalytics } from './admin/admin-bi-analytics';
import { AdminPaymentsPage } from './admin/admin-payments';
import { AdminPayrollPage } from './admin/payments/admin-payroll-card';
import { AdminReconciliationCard } from './admin/payments/admin-payments-reconciliation';
import { AdminVouchersCard } from './admin/payments/admin-vouchers';
import { AdminCreditTransferCard } from './admin/payments/admin-credit-transfer';
import { AdminEnrollmentsPage } from './admin/admin-enrollments';

/** Guard an admin route by required permission(s), rendering a 403 page when unauthorized. */
export function RequireAdminPermission({
  user,
  anyOf,
  children,
}: {
  user: User;
  anyOf: readonly AdminPermission[];
  children: ReactNode;
}) {
  return hasAnyAdminPermission(user, anyOf) ? <>{children}</> : <AdminForbiddenPage user={user} />;
}

const ENROLLMENT_READ_PERMISSIONS: readonly AdminPermission[] = [
  'academics.view',
  'academics.manage',
  'billing.view',
  'billing.manage',
  'billing.refunds.approve',
  'scheduling.view',
  'scheduling.manage',
];

function AdminIndex({ actor }: { actor: User }) {
  const { search } = useLocation();
  if (new URLSearchParams(search).has('ho-so')) {
    return (
      <RequireAdminPermission user={actor} anyOf={ENROLLMENT_READ_PERMISSIONS}>
        <AdminEnrollmentsPage />
      </RequireAdminPermission>
    );
  }
  return (
    <RequireAdminPermission user={actor} anyOf={['dashboard.view']}>
      <AdminDashboard />
    </RequireAdminPermission>
  );
}

export function AdminArea(props: AccountsProps) {
  const guard = (anyOf: readonly AdminPermission[], element: ReactNode) => (
    <RequireAdminPermission user={props.actor} anyOf={anyOf}>
      {element}
    </RequireAdminPermission>
  );

  return (
    <Routes>
      <Route
        path="tai-khoan"
        element={guard(['users.view', 'users.manage', 'rbac.manage'], <AccountsEntry {...props} />)}
      />
      <Route
        path="tai-khoan/vai-tro"
        element={guard(['rbac.manage'], <AdminRolesPage user={props.actor} />)}
      />
      <Route path="kiem-toan" element={guard(['audit.view'], <AdminAudit />)} />
      <Route
        path="email-outbox"
        element={guard(['audit.view', 'users.manage'], <AdminEmailOutboxPage />)}
      />
      <Route
        path="thong-bao/gui-hang-loat"
        element={guard(['notifications.broadcast'], <AdminBroadcastsPage />)}
      />
      <Route path="cai-dat" element={guard(['settings.manage'], <AdminPlatformSettingsPage />)} />
      <Route
        path="ho-tro"
        element={guard(['support.view', 'support.manage'], <AdminSupportPage user={props.actor} />)}
      />
      <Route
        path="danh-gia"
        element={guard(
          ['academics.view', 'academics.manage'],
          <AdminAcademics key="assessments" view="assessments" actor={props.actor} />,
        )}
      />
      <Route
        path="lo-trinh"
        element={guard(
          ['academics.view', 'academics.manage'],
          <AdminAcademics key="plans" view="plans" actor={props.actor} />,
        )}
      />
      <Route
        path="bai-tap"
        element={guard(
          ['academics.view', 'academics.manage'],
          <AdminAcademics key="assignments" view="assignments" actor={props.actor} />,
        )}
      />
      <Route
        path="bai-tap/:id"
        element={guard(['academics.view', 'academics.manage'], <AdminAssignmentDetail />)}
      />
      <Route
        path="thang-danh-gia"
        element={guard(['academics.view', 'academics.manage'], <AdminRubricDirectory />)}
      />
      <Route
        path="ngan-hang-cau-hoi"
        element={guard(['academics.manage'], <AdminPracticeBank />)}
      />
      <Route
        path="tac-vu-ai"
        element={guard(['ai.view', 'ai.manage', 'ai.settings.manage'], <AdminAiJobs />)}
      />
      <Route
        path="tac-vu-ai/cau-hinh"
        element={guard(['ai.settings.manage'], <AdminAiSettingsPage />)}
      />
      <Route
        path="tac-vu-ai/:id"
        element={guard(['ai.view', 'ai.manage', 'ai.settings.manage'], <AdminAiJobDetail />)}
      />
      <Route
        path="lich-hoc"
        element={guard(['scheduling.view', 'scheduling.manage'], <AdminSchedule />)}
      />
      <Route path="lich-hoc/dat" element={guard(['scheduling.manage'], <AdminScheduleBooking />)} />
      <Route
        path="lich-hoc/khieu-nai"
        element={guard(
          ['scheduling.view', 'scheduling.manage'],
          <AdminDisputesPage user={props.actor} />,
        )}
      />
      <Route
        path="lich-hoc/day-thay"
        element={guard(
          ['scheduling.view', 'scheduling.manage'],
          <AdminSubstitutesPage user={props.actor} />,
        )}
      />
      <Route
        path="gio-ranh"
        element={guard(['scheduling.view', 'scheduling.manage'], <AdminAvailability />)}
      />
      <Route
        path="buoi-hoc/:id"
        element={guard(
          ['scheduling.view', 'scheduling.manage', 'quality.view'],
          <AdminLesson actor={props.actor} />,
        )}
      />
      <Route
        path="lich-su"
        element={guard(
          ['academics.view', 'academics.manage'],
          <AdminEnrollmentSection
            scope="admin:history"
            heading={{
              title: 'Nhật ký thay đổi',
              description: 'Lịch sử lộ trình, đánh giá và bài tập.',
            }}
          >
            {(enrollment) => (
              <div className="flex flex-col gap-5">
                <AdminAcademicSubnav enrollmentId={enrollment.id} />
                <LearningHistory enrollment={enrollment} role="admin" />
              </div>
            )}
          </AdminEnrollmentSection>,
        )}
      />
      <Route
        path="tien-bo"
        element={guard(
          ['academics.view', 'academics.manage'],
          <AdminEnrollmentSection
            scope="admin:progress"
            heading={{
              title: 'Tiến bộ học tập',
              description: 'Kết quả đánh giá và thay đổi theo giai đoạn.',
            }}
          >
            {(enrollment) => (
              <div className="flex flex-col gap-5">
                <AdminAcademicSubnav enrollmentId={enrollment.id} />
                <LearningProgress enrollment={enrollment} role="admin" />
              </div>
            )}
          </AdminEnrollmentSection>,
        )}
      />
      <Route
        path="dang-ky"
        element={guard(['admissions.view', 'admissions.manage'], <AdmissionsAdmin />)}
      />
      <Route path="khoa-hoc" element={guard(['academics.view', 'academics.manage'], <Courses />)} />
      <Route path="ho-so-moi" element={guard(['academics.manage'], <EnrollmentSetup />)} />
      <Route
        path="yeu-cau-ghi-danh"
        element={guard(['academics.manage'], <EnrollmentRequestsAdmin />)}
      />
      <Route path="ho-so" element={guard(ENROLLMENT_READ_PERMISSIONS, <AdminEnrollmentsPage />)} />
      <Route index element={<AdminIndex actor={props.actor} />} />
      <Route
        path="thanh-toan/doi-soat"
        element={guard(
          ['billing.view', 'billing.manage', 'billing.refunds.approve'],
          <div className="flex flex-col gap-5">
            <AdminFinanceSubnav active="reconciliation" />
            <Heading
              title="Đối soát chuyển khoản"
              description="Kiểm tra giao dịch chuyển khoản cần rà soát."
              aside={<TextLink to="/admin">Về tổng quan</TextLink>}
            />
            <AdminReconciliationCard />
          </div>,
        )}
      />
      <Route
        path="thanh-toan/cho-xu-ly"
        element={guard(
          ['billing.view', 'billing.manage', 'billing.refunds.approve'],
          <AdminBillingQueue />,
        )}
      />
      <Route
        path="thanh-toan/cong-giang-vien"
        element={guard(
          [
            'payroll.manage',
            'billing.view',
            'billing.manage',
            'academics.view',
            'academics.manage',
          ],
          <AdminPayrollPage />,
        )}
      />
      <Route
        path="thanh-toan/khuyen-mai"
        element={guard(
          ['billing.view', 'billing.manage'],
          <div className="flex flex-col gap-5">
            <AdminFinanceSubnav active="vouchers" />
            <Heading
              title="Voucher & Chuyển buổi"
              description="Quản lý mã khuyến mãi và lịch sử chuyển buổi giữa hồ sơ học viên."
              aside={<TextLink to="/admin/thanh-toan">Về thanh toán</TextLink>}
            />
            <div className="flex flex-col gap-5">
              <AdminVouchersCard />
              <AdminCreditTransferCard />
            </div>
          </div>,
        )}
      />
      <Route
        path="bao-cao-tai-chinh"
        element={guard(['billing.view', 'dashboard.view'], <AdminBiAnalytics />)}
      />
      <Route
        path="thanh-toan"
        element={guard(
          ['billing.view', 'billing.manage', 'billing.refunds.approve'],
          <AdminPaymentsPage />,
        )}
      />
      <Route
        path="*"
        element={
          <Empty action={<TextLink to="/admin">Về trang chính</TextLink>}>
            Không tìm thấy trang này.
          </Empty>
        }
      />
    </Routes>
  );
}
