import type { Role } from './api';

export const roles: Record<Role, string> = {
  student: 'Học viên',
  teacher: 'Giáo viên',
  admin: 'Quản trị',
};
export const copy = {
  book: 'Đặt buổi học',
  noAssignments: 'Bạn chưa có bài tập được giao.',
  noSlots: 'Chưa có khung giờ trống trong tuần này.',
  lateCancellation: 'Nếu hủy lúc này, buổi học sẽ được tính là đã sử dụng.',
  planPublished: 'Đã công bố lộ trình. Học viên có thể xem từ bây giờ.',
  paymentConfirmed: 'Đã xác nhận thanh toán. Số buổi còn lại của học viên đã được cập nhật.',
  available: 'Buổi còn lại',
  reserved: 'Buổi đã giữ chỗ',
  consumed: 'Buổi đã sử dụng',
} as const;

export const onboardingPolicies = {
  flexible: 'Linh hoạt (đặt buổi ngay)',
  diagnostic_required: 'Cần buổi đánh giá đầu vào',
} as const;

export const onboardingStatuses = {
  not_applicable: 'Không bắt buộc đầu vào',
  awaiting_diagnostic: 'Chờ đặt buổi đánh giá đầu vào',
  awaiting_plan: 'Chờ hoàn tất đánh giá và lộ trình',
  ready: 'Sẵn sàng học theo lộ trình',
} as const;

const errors: Record<string, string> = {
  DIAGNOSTIC_REQUIRES_MENTOR:
    'Khóa học này yêu cầu buổi đầu tiên (đánh giá đầu vào) phải đặt với giáo viên phụ trách lộ trình.',
  ONBOARDING_INCOMPLETE:
    'Hồ sơ cần hoàn thành đánh giá đầu vào và công bố lộ trình học trước khi đặt thêm buổi học mới.',
  RESCHEDULE_WINDOW_CLOSED: 'Chỉ có thể đổi giờ học trước giờ bắt đầu ít nhất 12 giờ.',
  RESCHEDULE_LIMIT_REACHED:
    'Buổi học đã đạt giới hạn đổi giờ tối đa (2 lần). Hãy liên hệ giáo viên hoặc quản trị nếu cần hỗ trợ.',
  INVALID_SERIES_CADENCE: 'Lịch lặp hàng tuần yêu cầu từ 2 đến 4 tuần liên tiếp cùng khung giờ.',
  REVISION_REQUIRES_REVIEW: 'Chấm bài trước khi gửi yêu cầu sửa bài.',
  REVISION_ALREADY_OPEN: 'Bài nộp đã có yêu cầu sửa. Tải lại để xem hướng dẫn và hạn sửa.',
  INVALID_REVISION_DEADLINE: 'Chọn hạn sửa sau thời điểm hiện tại.',
  REVISION_DEADLINE_PASSED: 'Đã quá hạn sửa bài. Hãy liên hệ giáo viên nếu bạn cần nộp lại.',
  REVISION_ALREADY_ENDED: 'Yêu cầu sửa đã kết thúc. Tải lại để xem bản nộp hiện tại.',
  INVALID_REASSESSMENT_BASELINE: 'Chọn một lần đánh giá đã công bố làm mốc so sánh.',
  INVALID_CHECKPOINT_DATE: 'Chọn ngày đánh giá lại từ hôm nay trở đi.',
  INVALID_REASSESSMENT_RESULT:
    'Chọn kết quả mới đã công bố, cùng thang đánh giá và được đánh giá sau khi đặt mốc.',
  CHECKPOINT_ALREADY_ENDED: 'Mốc này đã hoàn tất hoặc đã hủy. Tải lại để xem kết quả.',
  ASSESSMENT_ALREADY_LINKED:
    'Kết quả này đã được dùng cho một mốc tái đánh giá. Chọn kết quả khác.',
  INVALID_GOAL_SOURCE:
    'Mục tiêu nguồn cần cùng hồ sơ và kỹ năng, thuộc phiên bản đã công bố trước đó.',
  GOAL_NOT_CURRENT: 'Lộ trình đã được thay thế. Chọn lại mục tiêu trong lộ trình hiện tại.',
  GOAL_HAS_EVIDENCE: 'Mục tiêu này đã có bằng chứng. Giữ liên kết để bảo toàn kết quả học tập.',
  EVIDENCE_SOURCE_NOT_READY:
    'Nguồn chưa sẵn sàng. Buổi học cần hoàn thành, bài nộp cần được chấm hoặc đánh giá cần được công bố.',
  EVIDENCE_ALREADY_RECORDED:
    'Nguồn này đã có bằng chứng cho mục tiêu đã chọn. Tải lại để xem kết quả.',
  EMAIL_EXISTS: 'Email đã có tài khoản. Hãy kiểm tra tài khoản hiện có trước khi cấp mới.',
  ADMISSION_CLOSED: 'Hồ sơ đã được xử lý. Hãy tải lại danh sách để xem kết quả.',
  IDEMPOTENCY_KEY_REUSED: 'Nội dung gửi lại đã thay đổi. Hãy kiểm tra thông tin rồi gửi lại.',
  IDEMPOTENCY_MISMATCH: 'Nội dung gửi lại đã thay đổi. Hãy kiểm tra thông tin rồi gửi lại.',
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu chưa đúng. Hãy kiểm tra và thử lại.',
  PASSWORD_UNCHANGED: 'Hãy chọn mật khẩu khác với mật khẩu hiện tại.',
  UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục.',
  CSRF_FAILED: 'Chưa xác nhận được thao tác. Hãy thử gửi lại.',
  PASSWORD_CHANGE_REQUIRED: 'Hãy đổi mật khẩu để tiếp tục.',
  INVALID_BOOKING_TIME: 'Bạn có thể đặt buổi học trước ít nhất 2 giờ và tối đa 30 ngày.',
  SLOT_CONFLICT: 'Khung giờ này không còn trống. Hãy chọn giờ khác.',
  OUTSIDE_AVAILABILITY: 'Khung giờ này không còn trống. Hãy chọn giờ khác.',
  SELF_BOOKING_NOT_ALLOWED: 'Học viên và giáo viên của buổi học phải là hai tài khoản khác nhau.',
  SELF_FEEDBACK_NOT_ALLOWED: 'Bạn không thể đánh giá buổi học do chính mình giảng dạy.',
  TEACHER_UNAVAILABLE: 'Giáo viên này hiện không nhận đặt lịch.',
  INSUFFICIENT_CREDITS: 'Bạn đã hết số buổi có thể đặt. Hãy liên hệ quản trị để kiểm tra gói học.',
  POLICY_CONFIRMATION_REQUIRED: copy.lateCancellation,
  PAYMENT_REFERENCE_EXISTS:
    'Mã tham chiếu này đã được dùng. Hãy kiểm tra giao dịch trước khi nhập mã khác.',
  DEADLINE_PASSED: 'Bài tập đã quá hạn nộp.',
  INVALID_DEADLINE: 'Hãy chọn hạn nộp sau thời điểm hiện tại.',
  SUBMISSION_ALREADY_REVIEWED: 'Giáo viên đã chấm bài này. Bạn có thể xem điểm và nhận xét.',
  VERSION_CONFLICT: 'Thông tin vừa được cập nhật. Hãy kiểm tra phiên bản mới trước khi gửi lại.',
  INVALID_STATE: 'Trạng thái đã thay đổi. Hãy kiểm tra thông tin rồi thử lại.',
  REQUEST_IN_PROGRESS: 'Yêu cầu đang được xử lý. Hãy đợi một chút rồi thử lại.',
  INCOMPLETE_RUBRIC: 'Cần có điểm cho đủ bốn kỹ năng trước khi công bố.',
  DUPLICATE_SKILL: 'Mỗi kỹ năng chỉ có một điểm đánh giá. Hãy kiểm tra lại các kỹ năng.',
  IMMUTABLE_PUBLISHED: 'Kết quả đã được công bố. Hãy tạo bản điều chỉnh nếu cần sửa.',
  ALREADY_SUPERSEDED: 'Đã có bản điều chỉnh cho kết quả này. Hãy kiểm tra danh sách đánh giá.',
  INVALID_REPORT_WINDOW:
    'Chọn khoảng không quá 90 ngày, với ngày kết thúc cùng hoặc sau ngày bắt đầu.',
  REPORT_NOT_FINAL: 'Báo cáo tháng này chưa thể xem vì cần đợi hơn 30 ngày sau khi kết thúc tháng.',
  AGENDA_WINDOW_CLOSED: 'Đã quá thời hạn cập nhật chuẩn bị trước buổi học.',
  INVALID_SPLIT_TARGET: 'Hãy chọn mục tiêu chưa hoàn thành trong lộ trình hiện tại để chia nhỏ.',
  INVALID_SKILL_GAP_SPLIT: 'Hãy chọn mục tiêu chưa hoàn thành trong lộ trình hiện tại để chia nhỏ.',
  SPLIT_TARGET_COMPLETED: 'Mục tiêu này đã hoàn thành nên không thể chia nhỏ.',
  PLAN_TOO_LARGE: 'Tổng số mục tiêu sau khi chia nhỏ vượt quá giới hạn 100 mục tiêu.',
  TARGET_DATE_OUT_OF_RANGE: 'Ngày dự kiến sau khi điều chỉnh vượt quá phạm vi cho phép.',
};

export function errorCode(error: unknown) {
  return error instanceof Error && 'code' in error ? String(error.code) : '';
}

export function errorMessage(error: unknown) {
  const code = errorCode(error);
  if (errors[code]) return errors[code];
  if (error instanceof Error && 'status' in error) {
    if (error.status === 403) return 'Tài khoản này không có quyền thực hiện thao tác.';
    if (error.status === 404) return 'Không tìm thấy thông tin này. Hãy quay lại danh sách.';
    if (error.status === 429) return 'Thao tác đang bị giới hạn. Hãy chờ một lúc rồi thử lại.';
    if (error.status === 422) return 'Hãy kiểm tra thông tin đã nhập rồi thử lại.';
  }
  return 'Chưa thể hoàn tất yêu cầu. Hãy thử lại.';
}
