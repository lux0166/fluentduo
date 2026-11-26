import { Route, Routes, useLocation } from 'react-router';
import { Empty, Heading, TextLink } from './ui';
import { AdmissionsAdmin } from './admissions-admin';
import { Courses } from './courses';
import { EnrollmentSetup } from './enrollment-setup';
import { LearningProgress } from './learning-progress';
import { LearningHistory } from './learning-history';
import { AccountsEntry } from './accounts-entry';
import { AdminDashboard } from './admin-dashboard';
import { AdminAudit } from './admin-audit';
import { AdminAcademicSubnav, AdminAcademics, AdminAssignmentDetail } from './admin-academics';
import { AdminAiJobDetail, AdminAiJobs } from './admin-ai-jobs';
import { AdminAiSettingsPage } from './admin/admin-ai-settings';
import { AdminRubricDirectory } from './admin/admin-rubric-directory';
import { AdminEnrollmentSection } from './admin/admin-enrollment-toolbar';
import {
  AdminAvailability,
  AdminLesson,
  AdminSchedule,
  AdminScheduleBooking,
} from './admin-schedule';
import type { AccountsProps } from './accounts-data';
import { AdminBillingQueue } from './billing-records';
import { AdminPaymentsPage } from './admin/admin-payments';
import { AdminReconciliationCard } from './admin/payments/admin-payments-reconciliation';
import { AdminEnrollmentsPage } from './admin/admin-enrollments';

function AdminIndex() {
  const { search } = useLocation();
  return new URLSearchParams(search).has('ho-so') ? <AdminEnrollmentsPage /> : <AdminDashboard />;
}

export function AdminArea(props: AccountsProps) {
  return (
    <Routes>
      <Route path="tai-khoan" element={<AccountsEntry {...props} />} />
      <Route path="kiem-toan" element={<AdminAudit />} />
      <Route
        path="danh-gia"
        element={<AdminAcademics key="assessments" view="assessments" actor={props.actor} />}
      />
      <Route
        path="lo-trinh"
        element={<AdminAcademics key="plans" view="plans" actor={props.actor} />}
      />
      <Route
        path="bai-tap"
        element={<AdminAcademics key="assignments" view="assignments" actor={props.actor} />}
      />
      <Route path="bai-tap/:id" element={<AdminAssignmentDetail />} />
      <Route path="thang-danh-gia" element={<AdminRubricDirectory />} />
      <Route path="tac-vu-ai" element={<AdminAiJobs />} />
      <Route path="tac-vu-ai/cau-hinh" element={<AdminAiSettingsPage />} />
      <Route path="tac-vu-ai/:id" element={<AdminAiJobDetail />} />
      <Route path="lich-hoc" element={<AdminSchedule />} />
      <Route path="lich-hoc/dat" element={<AdminScheduleBooking />} />
      <Route path="gio-ranh" element={<AdminAvailability />} />
      <Route path="buoi-hoc/:id" element={<AdminLesson actor={props.actor} />} />
      <Route
        path="lich-su"
        element={
          <AdminEnrollmentSection
            scope="admin:history"
            heading={{
              title: 'Nhật ký thay đổi',
              description: 'Lịch sử lộ trình, đánh giá và bài tập.',
            }}
          >
            {(enrollment) => (
              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-1">
                  <h1 className="text-2xl font-semibold tracking-tight">Nhật ký thay đổi</h1>
                  <p className="text-sm text-muted-foreground">
                    Lịch sử lộ trình, đánh giá và bài tập.
                  </p>
                </div>
                <AdminAcademicSubnav enrollmentId={enrollment.id} />
                <LearningHistory enrollment={enrollment} role="admin" />
              </div>
            )}
          </AdminEnrollmentSection>
        }
      />
      <Route
        path="tien-bo"
        element={
          <AdminEnrollmentSection
            scope="admin:progress"
            heading={{
              title: 'Tiến bộ học tập',
              description: 'Kết quả đánh giá và thay đổi theo giai đoạn.',
            }}
          >
            {(enrollment) => (
              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-1">
                  <h1 className="text-2xl font-semibold tracking-tight">Tiến bộ học tập</h1>
                  <p className="text-sm text-muted-foreground">
                    Kết quả đánh giá và thay đổi theo giai đoạn.
                  </p>
                </div>
                <AdminAcademicSubnav enrollmentId={enrollment.id} />
                <LearningProgress enrollment={enrollment} role="admin" />
              </div>
            )}
          </AdminEnrollmentSection>
        }
      />
      <Route path="dang-ky" element={<AdmissionsAdmin />} />
      <Route path="khoa-hoc" element={<Courses />} />
      <Route path="ho-so-moi" element={<EnrollmentSetup />} />
      <Route path="ho-so" element={<AdminEnrollmentsPage />} />
      <Route index element={<AdminIndex />} />
      <Route
        path="thanh-toan/doi-soat"
        element={
          <div className="flex flex-col gap-5">
            <Heading
              title="Đối soát chuyển khoản"
              description="Kiểm tra giao dịch chuyển khoản cần rà soát."
              aside={<TextLink to="/admin">Về tổng quan</TextLink>}
            />
            <AdminReconciliationCard />
          </div>
        }
      />
      <Route path="thanh-toan/cho-xu-ly" element={<AdminBillingQueue />} />
      <Route path="thanh-toan" element={<AdminPaymentsPage />} />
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
