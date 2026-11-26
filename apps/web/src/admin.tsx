import { Route, Routes, useLocation } from 'react-router';
import { EnrollmentArea } from './enrollments';
import { Empty, Heading, TextLink } from './ui';
import { AdmissionsAdmin } from './admissions-admin';
import { Courses } from './courses';
import { EnrollmentSetup } from './enrollment-setup';
import { LearningProgress } from './learning-progress';
import { LearningHistory } from './learning-history';
import { AccountsEntry } from './accounts-entry';
import { AdminDashboard } from './admin-dashboard';
import { AdminAudit } from './admin-audit';
import { AdminAcademics, AdminAssignmentDetail } from './admin-academics';
import { AdminAiJobDetail, AdminAiJobs } from './admin-ai-jobs';
import { RubricDirectory } from './rubric-directory';
import {
  AdminAvailability,
  AdminLesson,
  AdminSchedule,
  AdminScheduleBooking,
} from './admin-schedule';
import type { AccountsProps } from './accounts-data';
import { WebhookInboxPanel } from './billing-inbox';
import { AdminBillingQueue } from './billing-records';
import { AdminPaymentsHub } from './admin/admin-payments';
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
      <Route path="thang-danh-gia" element={<RubricDirectory role="admin" />} />
      <Route path="tac-vu-ai" element={<AdminAiJobs />} />
      <Route path="tac-vu-ai/:id" element={<AdminAiJobDetail />} />
      <Route path="lich-hoc" element={<AdminSchedule />} />
      <Route path="lich-hoc/dat" element={<AdminScheduleBooking />} />
      <Route path="gio-ranh" element={<AdminAvailability />} />
      <Route path="buoi-hoc/:id" element={<AdminLesson actor={props.actor} />} />
      <Route
        path="lich-su"
        element={
          <EnrollmentArea
            scope="admin:history"
            heading={{
              title: 'Nhật ký thay đổi',
              description: 'Theo dõi lịch sử lộ trình, đánh giá và bài tập.',
            }}
          >
            {(enrollment) => <LearningHistory enrollment={enrollment} role="admin" />}
          </EnrollmentArea>
        }
      />
      <Route
        path="tien-bo"
        element={
          <EnrollmentArea
            scope="admin:progress"
            heading={{
              title: 'Tiến bộ học tập',
              description: 'Theo dõi kết quả đánh giá và thay đổi qua từng giai đoạn.',
            }}
          >
            {(enrollment) => <LearningProgress enrollment={enrollment} role="admin" />}
          </EnrollmentArea>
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
          <>
            <Heading
              title="Đối soát chuyển khoản"
              description="Kiểm tra giao dịch chuyển khoản cần rà soát."
              aside={<TextLink to="/admin">Về tổng quan</TextLink>}
            />
            <WebhookInboxPanel />
          </>
        }
      />
      <Route path="thanh-toan/cho-xu-ly" element={<AdminBillingQueue />} />
      <Route
        path="thanh-toan"
        element={
          <EnrollmentArea
            scope="admin:payments"
            heading={{
              title: 'Thanh toán',
              description: 'Ghi nhận giao dịch và theo dõi số buổi của học viên.',
            }}
          >
            {(enrollment) => <AdminPaymentsHub enrollment={enrollment} />}
          </EnrollmentArea>
        }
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
