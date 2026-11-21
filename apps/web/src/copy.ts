import type { Input, Role } from './api';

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
  INVALID_RUBRIC: 'Thang đánh giá không hợp lệ hoặc đã ngừng sử dụng.',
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
  AI_INVALID_OUTPUT:
    'Phản hồi AI không đạt kiểm tra cấu trúc hoặc trích dẫn nguyên văn nên đã bị chặn.',
  AI_PROVIDER_ERROR: 'Dịch vụ AI tạm thời gặp lỗi kết nối. Bạn vẫn có thể thao tác thủ công.',
  UNKNOWN_RUBRIC: 'Không tìm thấy thang đánh giá yêu cầu.',
  INVALID_RUBRIC_TASK_COMBINATION: 'Dạng bài viết không phù hợp với thang đánh giá đã chọn.',
  ASSIGNMENT_ENROLLMENT_MISMATCH: 'Bài tập không thuộc hồ sơ học đã chọn.',
  LESSON_ENROLLMENT_MISMATCH: 'Buổi học không thuộc hồ sơ học đã chọn.',
  SUBMISSION_REQUIRED: 'Học viên chưa nộp bài nên chưa thể tạo gợi ý chấm bài.',
  SUBMISSION_ASSIGNMENT_MISMATCH: 'Bài nộp không thuộc bài tập đã chọn.',
  PLAN_NOT_CURRENT: 'Cần có lộ trình đang áp dụng để thực hiện thao tác này.',
  ONBOARDING_REQUIRED:
    'Hồ sơ cần hoàn tất buổi đánh giá đầu vào và công bố lộ trình trước khi mở chế độ tự luyện cá nhân hóa. Bạn có thể dùng chế độ Khởi động chẩn đoán.',
  MAX_ATTEMPTS_REACHED:
    'Phiên luyện tập này đã đạt tối đa 3 lần thử. Hãy tạo phiên luyện tập mới để tiếp tục.',
  RATE_LIMITED:
    'Bạn đã đạt giới hạn lượt tự luyện AI trong ngày hôm nay. Vui lòng quay lại vào ngày mai.',
  AUDIO_MODE_DISABLED:
    'Máy chủ hiện đang ở chế độ âm thanh trình duyệt (AI_AUDIO_MODE=browser_only).',
  INVALID_AUDIO_FORMAT:
    'Định dạng tệp âm thanh không hợp lệ hoặc tệp bị lỗi. Vui lòng chọn tệp WAV, WebM, OGG, MP3 hoặc MP4 hợp lệ.',
  AUDIO_SILENT:
    'Bản thu âm không có tín hiệu âm thanh (im lặng). Vui lòng kiểm tra micro và thu lại.',
  AUDIO_DURATION_EXCEEDED: 'Thời lượng bản thu âm vượt quá giới hạn cho phép (tối đa 180 giây).',
  PAYLOAD_TOO_LARGE: 'Dung lượng tệp âm thanh vượt quá giới hạn tối đa cho phép (5MB).',
  UNSUPPORTED_MEDIA_TYPE: 'Yêu cầu tải lên tệp âm thanh cần định dạng multipart/form-data.',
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

export function formatLinkedGoalSummary(objectives: readonly string[]): string {
  const cleaned = objectives.map((value) => value.trim().replace(/\.+$/, '')).filter(Boolean);
  return `Đã gắn ${objectives.length} mục tiêu lộ trình: ${cleaned.join(', ')}.`;
}

export function closedSubmissionNotice(
  pastDue: boolean,
  reviewed: boolean,
  hasSubmission: boolean,
): string | null {
  if (!pastDue || reviewed) return null;
  return hasSubmission ? 'Đã nộp bài · đang chờ giáo viên chấm.' : 'Bài tập đã quá hạn nộp.';
}

export function formatOmittedCriterionLabel(code: string): string {
  if (code === 'pronunciation' || code.startsWith('pronunciation_')) {
    return 'Phát âm (Pronunciation)';
  }
  const readable = code
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
  return readable || 'Tiêu chí khác';
}

export function legacyBlockedNotice(role: Role, hasLegacyLots: boolean): string {
  if (role !== 'admin') {
    return ' Vui lòng liên hệ quản trị viên để xác minh nguồn thu.';
  }
  if (hasLegacyLots) {
    return ' Hãy xác minh các lô dữ liệu cũ bên dưới trước khi tiếp tục.';
  }
  return ' Hiện chưa có lô dữ liệu cũ nào hiển thị bên dưới; hãy kiểm tra lịch sử giao dịch của hồ sơ trước khi tiếp tục.';
}

type PracticeCreateInput = Input<'/api/v1/ai-practice/sessions'>;

export function buildCustomPracticeBody(input: {
  enrollmentId: string;
  skill: PracticeCreateInput['skill'];
  effectiveMode: PracticeCreateInput['mode'];
  difficulty: NonNullable<PracticeCreateInput['difficulty_band']>;
  writingTaskType: NonNullable<PracticeCreateInput['writing_task_type']>;
  speakingPartKind: NonNullable<PracticeCreateInput['speaking_part_kind']>;
  attachedGoalId?: string | undefined;
  sourceErrorId?: string | undefined;
  sourceTakeawayId?: string | undefined;
  topicHint: string;
}): PracticeCreateInput {
  const trimmedHint = input.topicHint.trim();
  return {
    enrollment_id: input.enrollmentId,
    skill: input.skill,
    mode: input.effectiveMode,
    difficulty_band: input.difficulty,
    ...(input.skill === 'writing' ? { writing_task_type: input.writingTaskType } : {}),
    ...(input.skill === 'speaking' ? { speaking_part_kind: input.speakingPartKind } : {}),
    ...(input.effectiveMode === 'goal_rehearsal' && input.attachedGoalId
      ? { focus_goal_id: input.attachedGoalId }
      : {}),
    ...(input.effectiveMode === 'error_drill' && input.sourceErrorId
      ? { source_lesson_error_id: input.sourceErrorId }
      : {}),
    ...(input.effectiveMode === 'error_drill' && input.sourceTakeawayId
      ? { source_takeaway_id: input.sourceTakeawayId }
      : {}),
    ...(trimmedHint ? { topic_hint: trimmedHint } : {}),
  };
}
