import { Link, Route, Routes, useLocation } from 'react-router';
import { IconArrowRight } from '@tabler/icons-react';
import { collectPages, readStudentProfile, request, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { EnrollmentArea } from './enrollments';
import { EnrollmentManagement } from './enrollment-management';
import { StudentProfile } from './student-profile';
import { Balance, Empty, Heading, LoadState, Notice, TextLink } from './ui';
import { AdmissionsAdmin } from './admissions-admin';
import { Courses } from './courses';
import { EnrollmentSetup } from './enrollment-setup';
import { LearningProgress } from './learning-progress';
import { LearningLinks } from './learning-links';
import { LearningHistory } from './learning-history';
import { AccountsEntry } from './accounts-entry';
import { AdminDashboard } from './admin-dashboard';
import { AdminAudit } from './admin-audit';
import { AdminAcademics, AdminAssignmentDetail } from './admin-academics';
import { AdminAiJobDetail, AdminAiJobs } from './admin-ai-jobs';
import { AdminAiConsent } from './ai-consent';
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

const formatMoney = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const enrollmentStatus: Record<Enrollment['status'], string> = {
  active: 'Đang học',
  paused: 'Tạm dừng',
  closed: 'Đã kết thúc',
};

function AdminFile({
  enrollment,
  updated,
}: {
  enrollment: Enrollment;
  updated: (row: Enrollment) => void;
}) {
  const { result, reload } = useLoad(enrollment.id + ':' + enrollment.version, async (signal) => {
    const [student, teachers, credits] = await Promise.all([
      readStudentProfile(enrollment.student_id, signal),
      collectPages<Output<'/api/v1/users'>['items'][number]>('/users', { role: 'teacher' }, signal),
      request<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
        '/enrollments/' + enrollment.id + '/credit-ledger?limit=1',
        { signal },
      ),
    ]);
    return {
      student,
      teacher: teachers.find(({ id }) => id === enrollment.mentor_id),
      credits: credits.totals,
      detailedCredits: credits.detailed_totals,
    };
  });
  return (
    <>
      <LearningLinks role="admin" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <div className="hero-grid">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Hồ sơ học</p>
                <h2>{result.data.student.display_name}</h2>
              </div>
              <span className={'pill ' + (enrollment.status === 'active' ? 'positive' : '')}>
                {enrollmentStatus[enrollment.status]}
              </span>
            </div>
            <dl className="detail-list">
              <div>
                <dt>Khóa học</dt>
                <dd>{enrollment.course_title_snapshot}</dd>
              </div>
              <div>
                <dt>Giáo viên phụ trách</dt>
                <dd>{result.data.teacher?.display_name ?? 'Chưa có thông tin'}</dd>
              </div>
              {enrollment.agreed_price_vnd !== undefined && (
                <div>
                  <dt>Học phí thỏa thuận</dt>
                  <dd>{formatMoney.format(enrollment.agreed_price_vnd)}</dd>
                </div>
              )}
            </dl>
            <TextLink to={'/admin/thanh-toan?ho-so=' + enrollment.id}>Xem thanh toán</TextLink>
          </section>
          <Balance credits={result.data.credits} detailed={result.data.detailedCredits} />
        </div>
      )}
      <AdminAiConsent key={enrollment.id} enrollment={enrollment} />
      <EnrollmentManagement enrollment={enrollment} updated={updated} />
      <StudentProfile key={enrollment.student_id} studentId={enrollment.student_id} />
    </>
  );
}

function AdminFiles() {
  const { state, search } = useLocation();
  return (
    <>
      <Heading
        title="Hồ sơ học"
        description="Xem thông tin học viên, khóa học và số buổi."
        aside={
          <div className="form-actions">
            <Link className="button secondary" to="/admin/chat-luong">
              Chất lượng giảng dạy
            </Link>
            <Link className="button primary" to="/admin/ho-so-moi">
              Tạo hồ sơ học
              <IconArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        }
      />
      {state?.createdEnrollmentId &&
        state.createdEnrollmentId === new URLSearchParams(search).get('ho-so') && (
          <Notice>
            Đã tạo hồ sơ học. Hãy ghi nhận và xác nhận thanh toán để cấp số buổi cho học viên.
          </Notice>
        )}
      <EnrollmentArea scope="admin:files">
        {(enrollment, updated) => <AdminFile enrollment={enrollment} updated={updated} />}
      </EnrollmentArea>
    </>
  );
}

function AdminIndex() {
  const { search } = useLocation();
  return new URLSearchParams(search).has('ho-so') ? <AdminFiles /> : <AdminDashboard />;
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
      <Route path="ho-so" element={<AdminFiles />} />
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
