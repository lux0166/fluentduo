let csrfToken: string | null = null;
const pendingReads = new Map<string, Promise<unknown>>();

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly traceId: string | null,
  ) {
    super(code);
  }
}

export function clearSessionState(): void {
  csrfToken = null;
  pendingReads.clear();
}

function object(input: unknown): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    throw new Error('Phản hồi máy chủ không hợp lệ.');
  return input as Record<string, unknown>;
}

async function exchange(
  method: string,
  path: string,
  body?: unknown,
  key?: string,
): Promise<unknown> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  if (key) headers['Idempotency-Key'] = key;
  const response = await fetch(`/api/v1${path}`, {
    method,
    credentials: 'same-origin',
    headers,
    signal: AbortSignal.timeout(15000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      throw new Error('Không đọc được phản hồi máy chủ.');
    }
  }
  if (!response.ok) {
    const problem =
      typeof data === 'object' && data !== null && !Array.isArray(data) ? object(data) : {};
    if (response.status === 401) {
      clearSessionState();
      if (
        path !== '/auth/me' &&
        path !== '/auth/sessions' &&
        !(path === '/auth/password-changes' && problem['code'] === 'INVALID_CREDENTIALS')
      )
        window.dispatchEvent(new Event('fluentduo:session-expired'));
    }
    throw new ApiError(
      response.status,
      typeof problem['code'] === 'string' ? problem['code'] : 'REQUEST_FAILED',
      typeof problem['trace_id'] === 'string' ? problem['trace_id'] : null,
    );
  }
  return data;
}

export async function refreshCsrf(): Promise<void> {
  const data = object(await exchange('GET', '/auth/csrf'));
  const token = data['csrf_token'];
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
    throw new Error('Không lấy được mã xác nhận phiên.');
  csrfToken = token;
}

export function getApi(path: string): Promise<unknown> {
  const current = pendingReads.get(path);
  if (current) return current;
  const pending = exchange('GET', path);
  pendingReads.set(path, pending);
  const clear = () => {
    if (pendingReads.get(path) === pending) pendingReads.delete(path);
  };
  void pending.then(clear, clear);
  return pending;
}
export async function mutateApi(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  key?: string,
) {
  if (!csrfToken) await refreshCsrf();
  try {
    return await exchange(method, path, body, key);
  } finally {
    // A refresh after a write must not share a read started before that write.
    pendingReads.clear();
  }
}

export async function loginApi(email: string, password: string): Promise<unknown> {
  clearSessionState();
  await refreshCsrf();
  const result = object(await exchange('POST', '/auth/sessions', { email, password }));
  const token = result['csrf_token'];
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
    throw new Error('Phiên đăng nhập không hợp lệ.');
  csrfToken = token;
  return result['user'];
}

export function errorText(error: unknown): string {
  if (error instanceof TypeError || error instanceof DOMException)
    return 'Không kết nối được máy chủ. Hãy kiểm tra kết nối rồi thử lại.';
  if (!(error instanceof ApiError))
    return error instanceof Error ? error.message : 'Không thực hiện được yêu cầu.';
  const messages: Record<string, string> = {
    POLICY_CONFIRMATION_REQUIRED:
      'Hủy muộn sẽ trừ 1 buổi. Chọn đồng ý trừ buổi nếu bạn muốn tiếp tục.',
    FEEDBACK_WINDOW_CLOSED: 'Đã hết thời hạn gửi phản hồi cho buổi học này. Hãy tải lại buổi học.',
    FEEDBACK_ALREADY_SUBMITTED: 'Buổi học đã có phản hồi. Hãy tải lại để xem nội dung đã gửi.',
    CONTAINS_LESSONS: 'Khung giờ đã có buổi học. Hãy giữ các giờ học đó khi sửa; không thể xóa.',
    TOO_EARLY: 'Chưa đến giờ kết thúc. Hãy xác nhận hoàn thành sau buổi học.',
    INVALID_BOOKING_TIME:
      'Khung giờ không còn trong thời hạn cho phép đặt. Hãy cập nhật khung giờ.',
    INSUFFICIENT_CREDITS: 'Chưa đủ số buổi để đặt lịch. Hãy kiểm tra số buổi và khoản thu.',
    SLOT_UNAVAILABLE: 'Khung giờ đã được đặt hoặc thay đổi. Hãy cập nhật khung giờ.',
    INVALID_CREDENTIALS: 'Email hoặc mật khẩu không đúng.',
    VERSION_CONFLICT: 'Dữ liệu đã thay đổi. Hãy tải lại trước khi thao tác.',
    JOURNAL_CLOSED:
      'Buổi học đã bắt đầu hoặc đã đóng. Không thể sửa chuẩn bị và nội dung buổi học.',
    STALE_PREPARATION:
      'Học viên đã cập nhật chuẩn bị. Hãy tải lại phiếu và xem bản mới trước khi lưu.',
    STALE_LEARNING_SOURCE: 'Nguồn học tập đã thay đổi. Hãy tìm và chọn lại nguồn trước khi lưu.',
    FOLLOW_UP_LIMIT_REACHED: 'Buổi học đã có đủ 10 việc tiếp theo.',
    INVALID_DEADLINE: 'Hạn thực hiện cần ở tương lai.',
    RECOMMENDATION_STALE: 'Bằng chứng đã thay đổi. Hãy tạo lại đề xuất.',
    STALE_RECOMMENDATION: 'Bằng chứng đã thay đổi. Hãy tạo lại đề xuất.',
    SOURCE_INVALID: 'Nguồn bài học hoặc bài nộp đã thay đổi. Cần mentor kiểm tra lại.',
    IMPROVEMENT_ALREADY_CLOSED: 'Đợt cải thiện đã đóng. Hãy tải lại để xem kết quả.',
    IMPROVEMENT_ALREADY_OPEN: 'Tiêu chí này đã có một đợt cải thiện đang mở.',
    PLAN_NOT_CURRENT: 'Lộ trình không còn là bản đang học. Hãy tải lại hồ sơ.',
    STALE_IMPROVEMENT_EVIDENCE: 'Nguồn bằng chứng đã thay đổi. Cần rà lại đợt cải thiện.',
    INVALID_IMPROVEMENT_BASELINE: 'Cần chọn quan sát hợp lệ ở mức cần luyện thêm hoặc có hỗ trợ.',
    CONTENT_NOT_APPLICABLE: 'Bài được chọn không đúng năng lực hoặc mức hỗ trợ yêu cầu.',
    PRACTICE_REVIEW_REQUIRED: 'Cần chấm bài luyện trước khi giao bài tái đánh giá.',
    REASSESSMENT_ALREADY_RELEASED: 'Đợt này đã có bài tái đánh giá. Hãy tải lại.',
    REASSESSMENT_CONTENT_ALREADY_SEEN: 'Học viên đã gặp nhiệm vụ này. Hãy chọn nhiệm vụ mới.',
    REASSESSMENT_REVIEW_REQUIRED: 'Cần chấm bài tái đánh giá trước khi kết luận.',
    INVALID_REASSESSMENT_EVIDENCE:
      'Bằng chứng sau cần thuộc đúng bài tái đánh giá đã chấm và còn hiệu lực.',
    CONCLUSION_OUTCOME_MISMATCH: 'Kết luận cần khớp mức thực hiện trước và sau tái đánh giá.',
    FUTURE_DEADLINE_REQUIRED: 'Hạn nộp cần ở tương lai theo giờ Việt Nam.',
    FORBIDDEN: 'Tài khoản không có quyền thực hiện thao tác này.',
    RATE_LIMITED: 'Bạn đang thao tác quá nhanh. Hãy đợi một phút rồi tải lại dữ liệu.',
    NOT_FOUND: 'Không tìm thấy dữ liệu trong phạm vi tài khoản.',
  };
  const message =
    error.code === 'INVALID_CREDENTIALS'
      ? 'Email hoặc mật khẩu không đúng.'
      : error.status === 401
        ? 'Phiên đã hết hạn. Hãy đăng xuất rồi đăng nhập lại.'
        : (messages[error.code] ??
          (error.status === 422
            ? 'Thông tin chưa hợp lệ. Hãy kiểm tra lại các trường.'
            : error.status === 409
              ? 'Trạng thái đã thay đổi hoặc chưa đủ điều kiện. Hãy tải lại dữ liệu.'
              : 'Không thực hiện được yêu cầu.'));
  return error.traceId ? `${message} Mã tra cứu: ${error.traceId}` : message;
}
