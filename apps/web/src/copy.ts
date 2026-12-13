import type { Role } from './api';
import {
  formatAllowedMeetingHosts,
  getLatestSchedulingPolicy,
  type SchedulingPolicySummary,
} from './platform-policy-store';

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
  RESCHEDULE_WINDOW_CLOSED: 'Đã quá thời hạn cho phép đổi giờ học trước giờ bắt đầu.',
  RESCHEDULE_LIMIT_REACHED:
    'Buổi học đã đạt giới hạn đổi giờ tối đa. Hãy liên hệ giáo viên hoặc quản trị nếu cần hỗ trợ.',
  SAME_SLOT: 'Khung giờ mới trùng với giờ học hiện tại. Hãy chọn một khung giờ khác.',
  DISPUTE_WINDOW_CLOSED: 'Đã quá thời hạn báo giáo viên vắng hoặc gửi khiếu nại cho buổi học này.',
  CLASSROOM_NOT_OPEN_YET:
    'Phòng học chỉ mở từ 15 phút trước giờ bắt đầu đến 30 phút sau giờ kết thúc buổi học.',
  DISPUTE_ALREADY_EXISTS: 'Buổi học này đã có khiếu nại trước đó.',
  DISPUTE_ALREADY_RESOLVED: 'Khiếu nại này đã được xử lý trước đó.',
  INVALID_SERIES_CADENCE: 'Lịch lặp hàng tuần yêu cầu từ 2 đến 12 tuần liên tiếp cùng khung giờ.',
  INVALID_AUDIT_WINDOW: 'Khoảng ngày kiểm toán không hợp lệ hoặc vượt giới hạn.',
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
  ADMISSION_ALREADY_PENDING:
    'Email này đã có hồ sơ đang chờ xử lý. Hãy chờ phản hồi hoặc liên hệ trung tâm.',
  ADMISSION_CLOSED: 'Hồ sơ đã được xử lý. Hãy tải lại danh sách để xem kết quả.',
  ADMISSION_EMAIL_VERIFICATION_REQUIRED: 'Hãy xác minh email trước khi duyệt hồ sơ.',
  ADMISSION_TEMP_PASSWORD_REQUIRED: 'Hãy nhập mật khẩu tạm cho hồ sơ này.',
  RESUBMIT_TOKEN_INVALID_OR_EXPIRED:
    'Liên kết bổ sung hồ sơ không hợp lệ, đã hết hạn hoặc đã được sử dụng. Hãy liên hệ trung tâm nếu cần hỗ trợ.',
  SIGNUP_EMAIL_VERIFICATION_PENDING: 'Học viên đang chờ xác minh email.',
  SIGNUP_EMAIL_UNAVAILABLE: 'Chưa gửi được email xác minh. Hãy thử lại sau ít phút.',
  SIGNUP_VERIFICATION_EXPIRED: 'Liên kết xác minh đã hết hạn. Hãy yêu cầu gửi lại email.',
  SIGNUP_VERIFICATION_INVALID:
    'Liên kết xác minh không hợp lệ hoặc đã dùng. Hãy đăng nhập hoặc yêu cầu gửi lại email.',
  SIGNUP_VERIFICATION_PASSWORD_INVALID: 'Mật khẩu chưa đúng. Hãy nhập mật khẩu đã đặt khi đăng ký.',
  IDEMPOTENCY_KEY_REUSED: 'Nội dung gửi lại đã thay đổi. Hãy kiểm tra thông tin rồi gửi lại.',
  IDEMPOTENCY_MISMATCH: 'Nội dung gửi lại đã thay đổi. Hãy kiểm tra thông tin rồi gửi lại.',
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu chưa đúng. Hãy kiểm tra và thử lại.',
  PASSWORD_UNCHANGED: 'Hãy chọn mật khẩu khác với mật khẩu hiện tại.',
  RESET_TOKEN_INVALID_OR_EXPIRED:
    'Liên kết đặt lại mật khẩu không hợp lệ, đã hết hạn hoặc đã được sử dụng. Hãy yêu cầu gửi lại liên kết mới.',
  CANNOT_REVOKE_CURRENT_SESSION:
    'Không thể thu hồi phiên hiện tại bằng thao tác này. Hãy dùng nút Đăng xuất.',
  UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục.',
  CSRF_FAILED: 'Chưa xác nhận được thao tác. Hãy thử gửi lại.',
  PASSWORD_CHANGE_REQUIRED: 'Hãy đổi mật khẩu để tiếp tục.',
  INVALID_BOOKING_TIME: 'Thời điểm đặt buổi học nằm ngoài khung thời gian đặt lịch cho phép.',
  SLOT_CONFLICT: 'Khung giờ này không còn trống. Hãy chọn giờ khác.',
  OUTSIDE_AVAILABILITY: 'Khung giờ này không còn trống. Hãy chọn giờ khác.',
  SELF_BOOKING_NOT_ALLOWED: 'Học viên và giáo viên của buổi học phải là hai tài khoản khác nhau.',
  SELF_FEEDBACK_NOT_ALLOWED: 'Bạn không thể đánh giá buổi học do chính mình giảng dạy.',
  TEACHER_UNAVAILABLE: 'Giáo viên này hiện không nhận đặt lịch.',
  NO_PENDING_PROFILE_REVIEW: 'Giáo viên hiện không có thay đổi hồ sơ nào đang chờ duyệt.',
  INSUFFICIENT_CREDITS: 'Bạn đã hết số buổi có thể đặt. Hãy liên hệ quản trị để kiểm tra gói học.',
  POLICY_CONFIRMATION_REQUIRED: copy.lateCancellation,
  PAYMENT_REFERENCE_EXISTS:
    'Mã tham chiếu này đã được dùng. Hãy kiểm tra giao dịch trước khi nhập mã khác.',
  DEADLINE_PASSED: 'Bài tập đã quá hạn nộp.',
  INVALID_DEADLINE: 'Hãy chọn hạn nộp sau thời điểm hiện tại.',
  SUBMISSION_ALREADY_REVIEWED: 'Giáo viên đã chấm bài này. Bạn có thể xem điểm và nhận xét.',
  ASSIGNMENT_ALREADY_GRADED: 'Bài tập đã được chấm điểm nên không thể chỉnh sửa.',
  ASSIGNMENT_HAS_SUBMISSION: 'Bài tập đã có bài nộp của học viên nên không thể thu hồi.',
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
  INVALID_RUBRIC: 'Thang đánh giá không hợp lệ hoặc đã ngừng sử dụng.',
  RUBRIC_IN_USE:
    'Thang đánh giá đã được sử dụng trong đánh giá đã công bố nên không thể chỉnh sửa tiêu chí.',
  RUBRIC_VERSION_EXISTS: 'Mã phiên bản thang đánh giá này đã tồn tại.',
  INVALID_RUBRIC_SCORE: 'Điểm không hợp lệ theo bước điểm của thang đánh giá đã chọn.',
  INVALID_TARGET_SCORE: 'Điểm mục tiêu không hợp lệ theo thang điểm cho phép.',
  INVALID_CRITERION: 'Tiêu chí đánh giá không thuộc thang điểm đã chọn.',
  DUPLICATE_CRITERION: 'Mỗi tiêu chí chỉ được nhập một điểm.',
  INCOMPLETE_CRITERIA: 'Cần nhập đầy đủ điểm cho mọi tiêu chí của kỹ năng trước khi công bố.',
  MIXED_RUBRIC_TASKS: 'Mỗi kỹ năng chỉ chọn một dạng bài thi trong cùng lần đánh giá.',
  SKILL_SCORE_MISMATCH: 'Điểm tổng kỹ năng chưa khớp kết quả tổng hợp từ các tiêu chí.',
  GOAL_EVIDENCE_REQUIRED:
    'Chưa đủ bằng chứng đạt yêu cầu để hoàn thành mục tiêu này. Hãy ghi thêm bằng chứng đạt mức yêu cầu trước khi đánh dấu Đã hoàn thành.',
  ENROLLMENT_CLOSED: 'Hồ sơ học đã kết thúc nên không thể thực hiện thao tác này.',
  ENROLLMENT_EXISTS: 'Học viên đã có hồ sơ học đang hoạt động hoặc tạm dừng.',
  ENROLLMENT_REQUEST_EXISTS:
    'Đã có yêu cầu ghi danh hoặc hồ sơ thử nghiệm cho học viên. Hãy kiểm tra hàng chờ ghi danh.',
  ENROLLMENT_COURSE_UNAVAILABLE: 'Gói học hiện chưa mở ghi danh.',
  TRIAL_ALREADY_USED:
    'Bạn đã sử dụng lượt học thử 1-1 rồi. Hãy chọn một gói học chính thức để tiếp tục.',
  CHANGE_REQUEST_ALREADY_PENDING:
    'Hồ sơ này đang có một yêu cầu cùng loại đang chờ quản trị viên duyệt.',
  INVALID_DATE: 'Ngày chọn không hợp lệ. Vui lòng chọn từ hôm nay trở đi.',
  ENROLLMENT_NO_TEACHER_SLOTS:
    'Giáo viên hiện chưa còn giờ trống. Hãy chọn giáo viên khác hoặc liên hệ FluentDuo để được hỗ trợ.',
  FIRST_LESSON_REQUIRES_MENTOR:
    'Trước khi hoàn thành buổi đầu, bạn cần đặt lịch với giáo viên phụ trách.',
  FIRST_LESSON_MEETING_REQUIRED:
    'Giáo viên chưa thiết lập phòng học cho buổi đầu. Hãy chọn giáo viên khác hoặc liên hệ FluentDuo để được hỗ trợ.',
  FIRST_LESSON_MEETING_IN_USE:
    'Một học viên đang thanh toán hoặc chuẩn bị học buổi đầu. Bạn có thể thay liên kết phòng học bằng một liên kết hợp lệ.',
  FIRST_LESSON_ALREADY_BOOKED:
    'Hãy xử lý buổi đã đặt với giáo viên hiện tại trước khi đổi giáo viên phụ trách.',
  FIRST_PURCHASE_PAYMENT_IN_PROGRESS:
    'Đang có mã VietQR còn hiệu lực hoặc chuyển khoản đang được đối soát. Hãy kiểm tra thanh toán trước khi tiếp tục.',
  FIRST_PURCHASE_PAYMENT_REQUIRED: 'Thanh toán gói học đầu tiên để bắt đầu tự luyện với AI.',
  MENTOR_CHANGE_CONSENT_REQUIRED:
    'Hãy xin sự đồng ý của học viên và xác nhận trước khi đổi giáo viên cho gói đã thanh toán.',
  INVALID_ORDER_AMOUNT: 'Học phí hồ sơ chưa hợp lệ để tạo mã chuyển khoản.',
  INVALID_BANK_BIN: 'Mã ngân hàng cấu hình không hợp lệ.',
  INVALID_BANK_ACCOUNT: 'Số tài khoản nhận cấu hình không hợp lệ.',
  PAYMENT_ORDER_CLOSED: 'Lệnh thanh toán đã đóng hoặc hồ sơ đã kết thúc.',
  PAYMENT_ORDER_NOT_FOUND: 'Không tìm thấy lệnh thanh toán.',
  PAYMENT_ORDER_EXPIRED: 'Lệnh thanh toán đã hết hạn. Hãy tạo mã VietQR mới.',
  ORDER_EXPIRED: 'Lệnh thanh toán đã hết hạn. Hãy tạo mã VietQR mới.',
  ORDER_ALREADY_PAID: 'Lệnh thanh toán này đã được ghi nhận thanh toán.',
  ORDER_NOT_PENDING: 'Lệnh thanh toán không còn ở trạng thái chờ.',
  AMOUNT_MISMATCH: 'Số tiền giao dịch không khớp với lệnh thanh toán đã chọn.',
  INVALID_WEBHOOK_SIGNATURE: 'Chữ ký webhook không hợp lệ.',
  LEGACY_LOT_RECONCILIATION_REQUIRED:
    'Hồ sơ có giao dịch cũ chưa đối soát nguồn thu. Cần quản trị xác minh trước khi hoàn tiền.',
  INSUFFICIENT_REFUNDABLE_CREDITS: 'Số buổi khả dụng không đủ để tạo yêu cầu hoàn tiền.',
  PAYOUT_REFERENCE_EXISTS: 'Mã chi trả này đã được sử dụng cho một giao dịch hoàn tiền khác.',
  AI_DISABLED: 'Trợ lý AI hiện đang tạm tắt. Giáo viên vẫn thao tác thủ công bình thường.',
  AI_CONSENT_REQUIRED:
    'Hồ sơ học này đang tắt quyền đồng thuận sử dụng AI. Học viên cần bật lại đồng thuận AI trong mục Tự luyện AI trước khi tiếp tục.',
  AI_QUOTA_EXCEEDED:
    'Bạn đã dùng hết lượt gợi ý AI trong ngày hôm nay. Vui lòng thử lại vào ngày mai hoặc thao tác thủ công.',
  AI_JOB_ALREADY_ACTIVE:
    'Đang có một yêu cầu AI giống hệt đang xử lý cho nội dung này. Vui lòng đợi hoàn tất.',
  AI_JOB_NOT_READY: 'Gợi ý AI chưa sẵn sàng để phê duyệt.',
  AI_DECISION_ALREADY_RECORDED: 'Gợi ý AI này đã được giáo viên quyết định trước đó.',
  STALE_AI_SOURCE:
    'Dữ liệu bài nộp, lộ trình hoặc giáo viên hướng dẫn đã thay đổi nên gợi ý AI này đã cũ. Hãy tạo gợi ý mới.',
  INSUFFICIENT_TASK_CONTEXT:
    'Vui lòng nhập mô tả biểu đồ / bảng số liệu (chart context) cho bài Task 1 để AI không tự bịa số liệu.',
  AI_PROVIDER_TIMEOUT:
    'Dịch vụ AI phản hồi quá thời gian cho phép. Bạn có thể thử lại hoặc thao tác thủ công.',
  AI_TIMEOUT:
    'AI phản hồi quá thời gian cho phép khi tạo hoặc chấm bài đánh giá riêng. Bài làm của bạn vẫn được giữ nguyên — hãy thử lại.',
  AI_ASSESSMENT_UNAVAILABLE:
    'Hệ thống AI tạo hoặc chấm đề đánh giá hiện đang tạm bận. Hãy thử lại sau ít giây hoặc chuyển sang bài Nghe – Đọc 7 phần.',
  AI_INVALID_OUTPUT:
    'Phản hồi AI không đạt kiểm tra cấu trúc hoặc trích dẫn nguyên văn nên đã bị chặn.',
  AI_PROVIDER_ERROR: 'Dịch vụ AI tạm thời gặp lỗi kết nối. Bạn vẫn có thể thao tác thủ công.',
  AI_STREAM_INTERRUPTED:
    'Trợ lý tạm thời mất kết nối trước khi hoàn tất câu trả lời. Bạn hãy thử gửi lại.',
  INVALID_AI_ENDPOINT: 'URL endpoint AI phải là đường dẫn HTTPS công khai hợp lệ.',
  INVALID_AI_CONFIGURATION: 'Chế độ Trực tiếp không thể sử dụng nhà cung cấp Mô phỏng kiểm thử.',
  AI_API_KEY_REQUIRED: 'Cần có khóa API khi bật chế độ thực thi Trực tiếp.',
  API_KEY_REQUIRED_FOR_URL_CHANGE: 'Vui lòng nhập khóa API mới khi kiểm tra một URL endpoint khác.',
  MISSING_API_KEY: 'Chưa có khóa API để kiểm tra kết nối trực tiếp.',
  AI_REDIRECT_REJECTED: 'Endpoint chuyển hướng HTTP không được phép khi kết nối AI.',
  UNKNOWN_RUBRIC: 'Không tìm thấy thang đánh giá yêu cầu.',
  INVALID_RUBRIC_TASK_COMBINATION: 'Dạng bài viết không phù hợp với thang đánh giá đã chọn.',
  ASSIGNMENT_ENROLLMENT_MISMATCH: 'Bài tập không thuộc hồ sơ học đã chọn.',
  LESSON_ENROLLMENT_MISMATCH: 'Buổi học không thuộc hồ sơ học đã chọn.',
  SUBMISSION_REQUIRED: 'Học viên chưa nộp bài nên chưa thể tạo gợi ý chấm bài.',
  SUBMISSION_ASSIGNMENT_MISMATCH: 'Bài nộp không thuộc bài tập đã chọn.',
  PLAN_NOT_CURRENT: 'Cần có lộ trình đang áp dụng để thực hiện thao tác này.',
  ONBOARDING_REQUIRED:
    'Hồ sơ cần hoàn tất buổi đánh giá đầu vào và công bố lộ trình trước khi mở đầy đủ chế độ tự luyện. Bạn có thể dùng chế độ Khởi động chẩn đoán.',
  MAX_ATTEMPTS_REACHED:
    'Phiên luyện tập này đã đạt tối đa 3 lần thử. Hãy tạo phiên luyện tập mới để tiếp tục.',
  RATE_LIMITED: 'Bạn thao tác quá nhanh. Hãy đợi một lát rồi thử lại.',
  AI_DAILY_LIMIT:
    'Bạn đã đạt giới hạn lượt tự luyện AI trong ngày hôm nay. Vui lòng quay lại vào ngày mai.',
  AUDIO_MODE_DISABLED:
    'Máy chủ hiện đang ở chế độ âm thanh trình duyệt (AI_AUDIO_MODE=browser_only).',
  INVALID_AUDIO_FORMAT:
    'Định dạng tệp âm thanh không hợp lệ, không được máy chủ AI hiện tại hỗ trợ, hoặc tệp bị lỗi. Vui lòng chọn tệp WAV/MP3 hoặc đúng định dạng hiển thị trên màn hình.',
  AUDIO_SILENT:
    'Bản thu âm không có tín hiệu âm thanh (im lặng). Vui lòng kiểm tra micro và thu lại.',
  AUDIO_DURATION_EXCEEDED: 'Thời lượng bản thu âm vượt quá giới hạn cho phép (tối đa 180 giây).',
  PAYLOAD_TOO_LARGE: 'Dung lượng tệp âm thanh vượt quá giới hạn tối đa cho phép (5MB).',
  UNSUPPORTED_MEDIA_TYPE: 'Yêu cầu tải lên tệp âm thanh cần định dạng multipart/form-data.',
  KANBAN_MOVE_RESTRICTED:
    'Chưa thể chuyển thẻ này sang cột đã chọn theo trạng thái lộ trình hoặc bài tập.',
  KANBAN_ORIGIN_IMMUTABLE: 'Chỉ có thể sửa nội dung hoặc xóa thẻ do bạn tự thêm.',
  KANBAN_LIMIT_REACHED: 'Bạn đã đạt giới hạn tối đa số thẻ hoặc việc nhỏ cho phép.',
  REVIEW_CARD_EXISTS: 'Từ hoặc câu này đã có trong sổ từ của hồ sơ học hiện tại.',
  REVIEW_CARD_LIMIT_REACHED:
    'Sổ từ tự tạo của hồ sơ này đã đạt giới hạn 500 thẻ. Bạn có thể chỉnh sửa trực tiếp các thẻ đã lưu.',
  LESSON_VOCAB_LIMIT_REACHED:
    'Buổi học này đã đạt giới hạn tối đa 20 thẻ từ vựng được đẩy vào Sổ Active Recall.',
  TEACHER_VOCAB_LIMIT_REACHED:
    'Sổ từ do giảng viên gửi của hồ sơ này đã đạt giới hạn 200 thẻ. Học viên có thể lưu trữ bớt thẻ cũ trước khi thêm mới.',
  CARD_TEXT_IMMUTABLE:
    'Thẻ đồng bộ từ buổi học hoặc bài tự luyện không thể sửa nội dung gốc; bạn chỉ có thể lưu trữ hoặc gắn mục tiêu.',
  PRIVILEGE_ESCALATION:
    'Bạn không thể cấp hoặc chỉnh sửa quyền vượt quá phạm vi quyền hiện tại của mình.',
  SELF_PERMISSION_DEMOTION:
    'Bạn không thể tự hạ quyền quản trị của chính tài khoản đang đăng nhập.',
  SYSTEM_ROLE_IMMUTABLE: 'Vai trò hệ thống này không thể chỉnh sửa quyền hoặc xóa.',
  ROLE_IN_USE:
    'Vai trò đang được gán cho nhân sự nên không thể xóa. Hãy gỡ vai trò khỏi các tài khoản trước.',
  ROLE_SLUG_EXISTS: 'Mã định danh vai trò này đã tồn tại. Vui lòng chọn mã khác.',
  LAST_ACTIVE_ADMIN:
    'Không thể gỡ quyền Quản trị tối cao của tài khoản quản trị đang hoạt động cuối cùng.',
  DEFAULT_MEETING_URL_NOT_SET:
    'Bạn chưa cài đặt liên kết phòng học mặc định. Hãy vào Thông tin cá nhân để thiết lập.',
  INVALID_MEETING_URL:
    'Liên kết phòng học chưa hợp lệ hoặc tên miền không nằm trong danh sách được phép.',
  OVERLAP: 'Khoảng thời gian này trùng với giờ rảnh đã có. Hãy chọn thời gian khác.',
  CONTAINS_LESSONS: 'Khung giờ này đã có buổi học nên không thể xóa hoặc thu hẹp.',
  BATCH_LIMIT_EXCEEDED: 'Số lượng khung giờ vượt quá giới hạn tối đa 60 khung mỗi lần tạo.',
  INVALID_TIME_RANGE: 'Khoảng thời gian không hợp lệ hoặc vượt quá giới hạn cho phép.',
  TOO_EARLY: 'Chưa đến thời điểm thực hiện thao tác này. Vui lòng thử lại sau.',
  INVALID_ATTACHMENT: 'Tệp đính kèm không hợp lệ hoặc vượt quá giới hạn cho phép.',
  TOO_MANY_SSE_CONNECTIONS:
    'Bạn đang mở quá nhiều tab kết nối trực tiếp. Hãy đóng bớt tab cũ rồi tải lại.',
  CLASSROOM_NOT_CONFIGURED:
    'Phòng học trực tuyến chưa được cấu hình. Hãy liên hệ giáo viên hoặc quản trị để được hỗ trợ.',
  SELF_MENTORING_NOT_ALLOWED: 'Học viên và giáo viên phụ trách phải là hai tài khoản khác nhau.',
  ACTIVE_LESSONS: 'Cần xử lý các buổi học đang mở trước khi thực hiện thao tác này.',
  FEEDBACK_ALREADY_SUBMITTED: 'Bạn đã gửi đánh giá cho buổi học này rồi.',
  FEEDBACK_WINDOW_CLOSED: 'Đã quá thời hạn gửi đánh giá cho buổi học này.',
  LESSON_NOT_COMPLETED: 'Buổi học chưa hoàn thành nên chưa thể thực hiện thao tác này.',
  VOUCHER_CODE_EXISTS: 'Mã ưu đãi này đã tồn tại. Vui lòng chọn mã khác.',
  VOUCHER_NOT_FOUND: 'Mã ưu đãi không tồn tại hoặc đã hết hiệu lực.',
  REFERRAL_CODE_NOT_FOUND: 'Mã giới thiệu không tồn tại. Hãy kiểm tra lại.',
  REFERRAL_ALREADY_APPLIED: 'Tài khoản của bạn đã áp dụng mã giới thiệu trước đó.',
  REFERRAL_FIRST_PAYMENT_ALREADY_COMPLETED:
    'Mã giới thiệu chỉ áp dụng trước khi hoàn tất thanh toán gói học đầu tiên.',
  SELF_REFERRAL_NOT_ALLOWED: 'Bạn không thể tự sử dụng mã giới thiệu của chính mình.',
  CONVERSATION_TURN_LIMIT:
    'Phiên hội thoại đã đạt giới hạn số lượt. Hãy hoàn tất hoặc bắt đầu phiên mới.',
  ADAPTIVE_MIN_ANSWERS_REQUIRED:
    'Cần hoàn thành đủ số câu hỏi tối thiểu trước khi kết thúc bài đánh giá.',
  ADAPTIVE_ITEM_UNAVAILABLE: 'Không còn câu hỏi phù hợp trong ngân hàng đề ở mức hiện tại.',
  EMPTY_EXAM_PAPER: 'Đề thi chưa có câu hỏi nào nên chưa thể mở làm bài.',
  NO_WRONG_QUESTIONS: 'Bạn không có câu sai nào để tạo bài ôn tập lại.',
  AI_AUDIO_UNAVAILABLE: 'Tính năng âm thanh AI hiện đang tạm gián đoạn. Vui lòng thử lại sau.',
  CREDIT_TRANSFER_STUDENT_MISMATCH:
    'Chỉ có thể chuyển buổi học giữa hai hồ sơ thuộc cùng một học viên.',
  ASSESSMENT_REQUIRED: 'Cần hoàn thành đánh giá đầu vào trước khi thực hiện bước tiếp theo.',
  ALL_STAGES_COMPLETED: 'Hồ sơ này đã hoàn tất tất cả các chặng trong lộ trình.',
  GOOGLE_OAUTH_NOT_CONFIGURED: 'Hệ thống chưa cấu hình kết nối Google Calendar.',
  GOOGLE_OAUTH_EXCHANGE_FAILED:
    'Không thể xác thực kết nối Google. Vui lòng thử liên kết lại tài khoản.',
  GOOGLE_REFRESH_TOKEN_MISSING:
    'Phiên kết nối Google Calendar đã hết quyền làm mới. Hãy ngắt và kết nối lại.',
  SNIPPET_LIMIT_REACHED:
    'Bạn đã đạt giới hạn tối đa 50 mẫu nhận xét đã lưu. Hãy chỉnh sửa hoặc xóa bớt mẫu cũ.',
  R2_STORAGE_DISABLED: 'Kho lưu trữ tệp đính kèm hiện đang tắt trong cấu hình máy chủ.',
  ATTACHMENT_TOO_LARGE: 'Dung lượng tệp đính kèm vượt quá giới hạn cho phép của hệ thống.',
  UNSUPPORTED_FILE_TYPE:
    'Định dạng tệp chưa được hỗ trợ. Hỗ trợ PDF, TXT/MD, DOCX/PPTX/XLSX, PNG/JPG/WebP/GIF và MP3/WAV/M4A/OGG/WebM.',
  INVALID_FILE_SIGNATURE:
    'Nội dung tệp không khớp với phần mở rộng đã chọn hoặc tệp bị lỗi. Vui lòng kiểm tra lại.',
  ATTACHMENT_LIMIT_REACHED: 'Đã đạt giới hạn tối đa 10 tệp đính kèm cho mục này.',
  R2_UPLOAD_FAILED: 'Tải tệp lên hệ thống lưu trữ thất bại. Vui lòng thử lại.',
  R2_DOWNLOAD_FAILED: 'Không thể tải tệp từ hệ thống lưu trữ. Vui lòng thử lại.',
  R2_REQUEST_ERROR: 'Lỗi kết nối đến dịch vụ lưu trữ tệp.',
  PRACTICE_BANK_INVALID_FILE: 'Tệp có mục cần xem lại. Hãy kiểm tra lại nội dung trước khi lưu.',
  PRACTICE_BANK_IMPORT_CONFLICT:
    'Một đề đã có cùng ID nhưng nội dung khác. Hãy cập nhật ID trong tệp.',
  PRACTICE_BANK_CONTENT_UNAVAILABLE: 'Chưa thể xác minh nội dung đã lưu của đề.',
  INVALID_LESSON_DURATION: 'Thời lượng buổi học không khớp với cấu hình của khóa học.',
  INVALID_TIMEZONE: 'Múi giờ IANA không hợp lệ.',
  DAILY_LESSON_LIMIT_REACHED: 'Giáo viên đã đạt giới hạn số buổi học trong ngày.',
  SUBSTITUTE_REQUEST_EXISTS: 'Buổi học này đã có yêu cầu nhờ dạy thay đang xử lý.',
  SELF_SUBSTITUTE_NOT_ALLOWED: 'Bạn không thể tự nhận yêu cầu dạy thay của chính mình.',
  DISPLAY_NAME_CHANGE_LIMIT_REACHED:
    'Bạn đã dùng hết lượt đổi tên hiển thị trong 30 ngày qua (tối đa 2 lần/30 ngày).',
  CERTIFICATE_STAGES_INCOMPLETE:
    'Cần hoàn thành toàn bộ các chặng trong lộ trình học đã công bố trước khi nhận chứng chỉ.',
  CERTIFICATE_REASSESSMENT_REQUIRED:
    'Cần hoàn thành ít nhất một kỳ tái đánh giá năng lực trước khi nhận chứng chỉ.',
  CERTIFICATE_TARGET_NOT_MET:
    'Kết quả đánh giá hiện tại chưa đạt trình độ CEFR mục tiêu để cấp chứng chỉ.',
  CERTIFICATE_REVOKED: 'Chứng chỉ này đã bị thu hồi và không còn hiệu lực.',
  INVALID_OAUTH_STATE: 'Phiên kết nối Google Calendar không hợp lệ hoặc đã hết hạn. Hãy thử lại.',
  CALENDAR_NOT_CONNECTED: 'Chưa kết nối Google Calendar.',
  CALENDAR_SYNC_FAILED:
    'Đồng bộ Google Calendar thất bại. Hãy thử kết nối lại hoặc kiểm tra quyền.',
  GOOGLE_OAUTH_DENIED: 'Bạn đã hủy cấp quyền truy cập Google Calendar.',
  EXPORT_EXPIRED: 'Bản xuất dữ liệu đã hết hạn tải xuống (quá 7 ngày). Hãy tạo bản xuất mới.',
  ADMIN_DELETION_NOT_ALLOWED:
    'Tài khoản quản trị không thể tự xóa trực tiếp. Hãy nhờ quản trị viên khác xử lý.',
  MFA_REQUIRED: 'Tài khoản của bạn yêu cầu hoàn tất xác thực 2 bước (OTP) trước khi tiếp tục.',
  MFA_INVALID_CODE: 'Mã xác thực OTP hoặc mã khôi phục chưa đúng hoặc đã hết hạn.',
  MFA_NOT_ENABLED: 'Tài khoản này chưa bật xác thực 2 bước TOTP.',
  MFA_ALREADY_ENABLED: 'Xác thực 2 bước TOTP đã được bật trước đó.',
  MFA_NOT_CONFIGURED: 'Hãy khởi tạo mã thiết lập TOTP trước khi xác nhận bật 2FA.',
  OAUTH_STATE_INVALID: 'Phiên đăng nhập Google đã hết hạn hoặc không hợp lệ. Hãy thử lại.',
  OAUTH_EMAIL_NOT_VERIFIED: 'Email Google của bạn chưa được xác minh nên không thể đăng nhập.',
  OAUTH_ACCOUNT_NOT_FOUND:
    'Chưa tìm thấy tài khoản FluentDuo khớp với email Google này. Hãy liên hệ quản trị viên hoặc đăng ký học trước.',
  OAUTH_DISABLED: 'Đăng nhập qua Google hiện chưa được kích hoạt trên máy chủ.',
};

export function errorCode(error: unknown) {
  return error instanceof Error && 'code' in error ? String(error.code) : '';
}

export function formatDynamicPolicyError(
  code: string,
  policy: SchedulingPolicySummary | undefined = getLatestSchedulingPolicy(),
): string | undefined {
  if (!policy) return undefined;
  if (code === 'RESCHEDULE_WINDOW_CLOSED') {
    return `Chỉ có thể đổi giờ học trước giờ bắt đầu ít nhất ${policy.reschedule_notice_hours} giờ.`;
  }
  if (code === 'RESCHEDULE_LIMIT_REACHED') {
    return `Buổi học đã đạt giới hạn đổi giờ tối đa (${policy.max_student_reschedules} lần). Hãy liên hệ giáo viên hoặc quản trị nếu cần hỗ trợ.`;
  }
  if (code === 'INVALID_BOOKING_TIME') {
    return `Bạn có thể đặt buổi học trước ít nhất ${policy.min_advance_booking_hours} giờ và tối đa ${policy.max_booking_days} ngày.`;
  }
  if (code === 'INVALID_MEETING_URL') {
    const hostsLabel = formatAllowedMeetingHosts(policy.allowed_meeting_hosts);
    if (hostsLabel) {
      return `Liên kết phòng học chưa hợp lệ. Hãy dùng liên kết HTTPS từ ${hostsLabel}.`;
    }
  }
  return undefined;
}

export function errorMessage(error: unknown) {
  const code = errorCode(error);
  const dynamic = formatDynamicPolicyError(code);
  if (dynamic) return dynamic;
  if (errors[code]) return errors[code];
  if (error instanceof Error && 'status' in error) {
    if (error.status === 403) return 'Tài khoản này không có quyền thực hiện thao tác.';
    if (error.status === 404) return 'Không tìm thấy thông tin này. Hãy quay lại danh sách.';
    if (error.status === 429) return 'Thao tác đang bị giới hạn. Hãy chờ một lúc rồi thử lại.';
    if (error.status === 422) return 'Hãy kiểm tra thông tin đã nhập rồi thử lại.';
  }
  return 'Chưa thể hoàn tất yêu cầu. Hãy thử lại.';
}
