import { ApiError, request } from './api';
import type { Enrollment, Output } from './api';
import { fullDay } from './dates';
import type { TeacherRosterItem } from './teacher-workspace-context';

export type ProgressTimelineOutput = Output<'/api/v1/enrollments/{id}/progress/timeline'>;
export type ProgressTimelinePoint = ProgressTimelineOutput['points'][number];
export type ProgressTimelineSource = ProgressTimelinePoint['source'];
export type PlacementAssessmentOutput = Output<'/api/v1/enrollments/{id}/placement-assessment'>;
export type StudySummaryOutput = Output<'/api/v1/ai-practice/study-summary'>;
export type ConversationListOutput = Output<'/api/v1/ai-practice/conversations'>;
export type ConversationItem = ConversationListOutput['items'][number];
export type ChatUnreadCountOutput = Output<'/api/v1/chat/unread-count'>;
export type FeedbackSnippetListOutput = Output<'/api/v1/teacher/feedback-snippets'>;
export type FeedbackSnippetItem = FeedbackSnippetListOutput['items'][number];
export type CertificateEligibilityOutput =
  Output<'/api/v1/enrollments/{id}/certificates'>['eligibility'];

export const TIMELINE_SOURCE_LABELS: Readonly<Record<ProgressTimelineSource, string>> = {
  placement: 'Đầu vào',
  assessment: 'Đánh giá GV',
  pce_stage5: 'Đánh giá chặng học',
  exam: 'Bài kiểm tra',
  lesson_milestone: 'Mốc buổi học',
};

export function formatTimelineSourceLabel(source: ProgressTimelineSource): string {
  return TIMELINE_SOURCE_LABELS[source] ?? source;
}

const numberVi = new Intl.NumberFormat('vi-VN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export function formatStudyHoursVi(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0 giờ';
  const rounded = Math.round(hours * 10) / 10;
  return `${numberVi.format(rounded)} giờ`;
}

export function isValidProgressTimeline(value: unknown): value is ProgressTimelineOutput {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ProgressTimelineOutput>;
  return (
    Array.isArray(candidate.points) &&
    typeof candidate.total_study_hours === 'number' &&
    typeof candidate.total_completed_lessons === 'number'
  );
}

export async function loadProgressTimeline(
  enrollmentId: string,
  signal?: AbortSignal,
): Promise<ProgressTimelineOutput> {
  return request<ProgressTimelineOutput>(
    '/enrollments/' + encodeURIComponent(enrollmentId) + '/progress/timeline',
    signal ? { signal } : {},
  );
}

export async function loadPlacementAssessment(
  enrollmentId: string,
  signal?: AbortSignal,
): Promise<PlacementAssessmentOutput | null> {
  try {
    return await request<PlacementAssessmentOutput>(
      '/enrollments/' + encodeURIComponent(enrollmentId) + '/placement-assessment',
      signal ? { signal } : {},
    );
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return null;
    }
    throw error;
  }
}

export async function loadEnrollmentStudySummary(
  enrollmentId: string,
  signal?: AbortSignal,
): Promise<StudySummaryOutput | null> {
  try {
    return await request<StudySummaryOutput>(
      '/ai-practice/study-summary?enrollment_id=' + encodeURIComponent(enrollmentId),
      signal ? { signal } : {},
    );
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return null;
    }
    throw error;
  }
}

export async function loadEnrollmentConversations(
  enrollmentId: string,
  signal?: AbortSignal,
  limit = 20,
): Promise<ConversationListOutput | null> {
  try {
    const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
    return await request<ConversationListOutput>(
      '/ai-practice/conversations?enrollment_id=' +
        encodeURIComponent(enrollmentId) +
        '&limit=' +
        String(safeLimit),
      signal ? { signal } : {},
    );
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return null;
    }
    throw error;
  }
}

export async function loadChatUnreadCount(signal?: AbortSignal): Promise<ChatUnreadCountOutput> {
  return request<ChatUnreadCountOutput>('/chat/unread-count', signal ? { signal } : {});
}

export async function loadFeedbackSnippets(
  signal?: AbortSignal,
): Promise<FeedbackSnippetListOutput> {
  return request<FeedbackSnippetListOutput>('/teacher/feedback-snippets', signal ? { signal } : {});
}

export interface TimelineSeriesSummary {
  points: readonly ProgressTimelinePoint[];
  hasEnoughPoints: boolean;
  overallDelta: number | null;
  totalStudyHoursLabel: string;
  reassessmentBanner: {
    show: boolean;
    label: string;
    lessonsSince: number;
    cadence: number;
  };
}

export function buildTimelineSeriesData(timeline: ProgressTimelineOutput): TimelineSeriesSummary {
  const rawPoints = Array.isArray(timeline?.points) ? timeline.points : [];
  const sorted = [...rawPoints].sort((a, b) => {
    const ta = Date.parse(a.recorded_at);
    const tb = Date.parse(b.recorded_at);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
      return ta - tb;
    }
    return a.id.localeCompare(b.id);
  });

  const overallPoints = sorted.filter(
    (pt) => typeof pt.overall_score === 'number' && Number.isFinite(pt.overall_score),
  );
  const firstOverall = overallPoints[0]?.overall_score ?? null;
  const lastOverall = overallPoints[overallPoints.length - 1]?.overall_score ?? null;
  const overallDelta =
    overallPoints.length >= 2 && firstOverall !== null && lastOverall !== null
      ? Math.round((lastOverall - firstOverall) * 10) / 10
      : null;

  return {
    points: sorted,
    hasEnoughPoints: sorted.length >= 2,
    overallDelta,
    totalStudyHoursLabel: formatStudyHoursVi(timeline?.total_study_hours ?? 0),
    reassessmentBanner: {
      show: Boolean(timeline?.reassessment_due),
      label: timeline?.next_milestone_label ?? '',
      lessonsSince: timeline?.lessons_since_last_assessment ?? 0,
      cadence: timeline?.recommended_cadence_lessons ?? 0,
    },
  };
}

export interface RosterProgressMeta {
  cefrLabel: string | null;
  placementLabel: string | null;
  streakLabel: string | null;
  studyHoursLabel: string | null;
  lastActivityLabel: string | null;
}

export function formatRosterProgressMeta(item: TeacherRosterItem): RosterProgressMeta {
  const cefrLabel = item.cefr_level ? `CEFR ${item.cefr_level}` : null;
  const placementLabel =
    typeof item.placement_score === 'number' && Number.isFinite(item.placement_score)
      ? `Đầu vào ${Math.round(item.placement_score)}/100`
      : null;
  const streakLabel =
    typeof item.streak_days === 'number' && item.streak_days > 0
      ? `Chuỗi ${item.streak_days} ngày`
      : null;
  const studyHoursLabel =
    typeof item.total_study_hours === 'number' && Number.isFinite(item.total_study_hours)
      ? `${formatStudyHoursVi(item.total_study_hours)} học`
      : null;
  const lastActivityLabel =
    item.last_activity_at && Number.isFinite(Date.parse(item.last_activity_at))
      ? fullDay(item.last_activity_at)
      : null;

  return {
    cefrLabel,
    placementLabel,
    streakLabel,
    studyHoursLabel,
    lastActivityLabel,
  };
}

export function appendFeedbackSnippet(current: string, snippetBody: string): string {
  const trimmedSnippet = snippetBody.trim();
  if (!trimmedSnippet) return current;
  const trimmedCurrent = current.trimEnd();
  if (!trimmedCurrent) return trimmedSnippet;
  return `${trimmedCurrent}\n\n${trimmedSnippet}`;
}

export const MAX_SPEAKING_RECORDING_BYTES = 10 * 1024 * 1024;

export function buildSpeakingRecordingFile(wavBlob: Blob, now = new Date()): File {
  if (wavBlob.size <= 0) {
    throw new Error('Bản ghi âm đang trống. Vui lòng thử ghi lại.');
  }
  if (wavBlob.size > MAX_SPEAKING_RECORDING_BYTES) {
    throw new Error('Bản ghi âm vượt quá giới hạn 10MB. Vui lòng ghi ngắn hơn.');
  }
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const stamp =
    String(now.getUTCFullYear()) +
    pad2(now.getUTCMonth() + 1) +
    pad2(now.getUTCDate()) +
    '-' +
    pad2(now.getUTCHours()) +
    pad2(now.getUTCMinutes());
  const fileName = `bai-noi-${stamp}.wav`;
  return new File([wavBlob], fileName, { type: 'audio/wav', lastModified: now.getTime() });
}

export type RoadmapTabId = 'pce' | 'course';

export function resolveRoadmapTabState(
  hasPceFramework: boolean | null,
  selectedTab: RoadmapTabId,
): { showTabs: boolean; showPce: boolean; showLegacy: boolean } {
  if (hasPceFramework === true) {
    return {
      showTabs: true,
      showPce: selectedTab === 'pce',
      showLegacy: selectedTab === 'course',
    };
  }
  if (hasPceFramework === false) {
    return {
      showTabs: false,
      showPce: false,
      showLegacy: true,
    };
  }
  return {
    showTabs: false,
    showPce: true,
    showLegacy: false,
  };
}

export interface CertificateEligibilitySummary {
  ready: boolean;
  stagesLabel: string;
  reassessmentLabel: string;
  cefrLabel: string | null;
  missingRequirements: readonly string[];
}

const CERTIFICATE_REASON_TEXT: Readonly<Record<string, string>> = {
  CERTIFICATE_STAGES_INCOMPLETE:
    'Hoàn thành toàn bộ chặng lộ trình khóa học hoặc các module PCE (Stage 5/6).',
  CERTIFICATE_REASSESSMENT_REQUIRED:
    'Hoàn thành ít nhất một kỳ tái đánh giá năng lực hoặc đánh giá PCE Stage 5/6.',
  CERTIFICATE_TARGET_NOT_MET: 'Đạt trình độ CEFR mục tiêu trong lần đánh giá gần nhất.',
};

export function resolveCertificateEligibilitySummary(
  eligibility: CertificateEligibilityOutput,
): CertificateEligibilitySummary {
  const stagesLabel =
    eligibility.stages_total > 0
      ? `${eligibility.stages_completed}/${eligibility.stages_total} chặng / module PCE`
      : 'Chưa thiết lập chặng';
  const reassessmentLabel = eligibility.has_completed_reassessment
    ? 'Tái đánh giá / PCE Stage 5/6: Đã đạt'
    : 'Tái đánh giá / PCE Stage 5/6: Chưa hoàn thành';
  const cefrLabel =
    eligibility.achieved_cefr || eligibility.target_cefr
      ? `CEFR hiện tại: ${eligibility.achieved_cefr ?? 'Chưa xác định'}${eligibility.target_cefr ? ` · Mục tiêu: ${eligibility.target_cefr}` : ''}`
      : null;

  const missingRequirements = eligibility.reasons.map(
    (code) => CERTIFICATE_REASON_TEXT[code] ?? code,
  );

  return {
    ready: eligibility.eligible,
    stagesLabel,
    reassessmentLabel,
    cefrLabel,
    missingRequirements,
  };
}

export const TEACHER_SECONDARY_NAV_PATHS = [
  '/teacher/hom-nay',
  '/teacher/de-thi',
  '/teacher/de-thi/tao-de',
  '/teacher/lich-su-buoi-hoc',
  '/teacher/chat-luong',
  '/teacher/thang-danh-gia',
  '/teacher/hoc-lieu',
  '/teacher/ho-tro',
  '/teacher/thu-nhap',
  '/teacher/thong-bao',
] as const;

export function isTeacherSecondaryNavPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '');
  return TEACHER_SECONDARY_NAV_PATHS.some(
    (prefix) => normalized === prefix || normalized.startsWith(prefix + '/'),
  );
}

export interface TeacherQuickEntry {
  label: string;
  sub: string;
  to: string;
}

export function buildTeacherQuickEntries(
  enrollments: readonly Enrollment[],
  studentNames: ReadonlyMap<string, string>,
  searchTerm: string,
  resolveName?: (
    studentId: string,
    names: ReadonlyMap<string, string>,
    fallback?: string | null,
  ) => string,
): TeacherQuickEntry[] {
  const q = searchTerm.trim().toLowerCase();
  const pages: TeacherQuickEntry[] = [
    { label: 'Lịch dạy', sub: 'Xem lịch theo tuần hoặc ngày', to: '/teacher' },
    { label: 'Hôm nay', sub: 'Việc cần xử lý trong ngày', to: '/teacher/hom-nay' },
    { label: 'Học viên', sub: 'Danh sách & hồ sơ học viên', to: '/teacher/hoc-vien' },
    { label: 'Bài tập', sub: 'Hộp thư bài tập cần chấm', to: '/teacher/bai-tap' },
    { label: 'Đề thi', sub: 'Kho đề kiểm tra & kết quả làm bài', to: '/teacher/de-thi' },
    { label: 'Tạo đề thi', sub: 'Soạn đề kiểm tra mới cho học viên', to: '/teacher/de-thi/tao-de' },
    { label: 'Đánh giá năng lực', sub: 'Chấm điểm 4 kỹ năng', to: '/teacher/danh-gia' },
    { label: 'Giờ rảnh', sub: 'Quản lý khung giờ nhận dạy', to: '/teacher/gio-ranh' },
    {
      label: 'Kiểm duyệt giáo trình',
      sub: 'Xem và phê duyệt giáo trình Module 1',
      to: '/teacher/kiem-duyet-noi-dung',
    },
    { label: 'Trợ lý AI', sub: 'Tác vụ & gợi ý AI đã tạo', to: '/teacher/tac-vu-ai' },
    {
      label: 'Lịch sử buổi dạy',
      sub: 'Tra cứu các buổi đã dạy & nhận xét',
      to: '/teacher/lich-su-buoi-hoc',
    },
    { label: 'Chất lượng giảng dạy', sub: 'Tổng kết tháng giảng dạy', to: '/teacher/chat-luong' },
    { label: 'Thang đánh giá', sub: 'Tra cứu tiêu chí chấm điểm', to: '/teacher/thang-danh-gia' },
    {
      label: 'Thư viện học liệu',
      sub: 'Mẫu bài tập & tài liệu giảng dạy',
      to: '/teacher/hoc-lieu',
    },
    { label: 'Tin nhắn', sub: 'Nhắn tin 1-1 với học viên', to: '/teacher/tin-nhan' },
    { label: 'Hỗ trợ', sub: 'Gửi & theo dõi ticket CSKH', to: '/teacher/ho-tro' },
    { label: 'Thu nhập', sub: 'Phiếu lương & bảng kê giảng dạy', to: '/teacher/thu-nhap' },
    { label: 'Thông báo', sub: 'Cảnh báo & cập nhật mới', to: '/teacher/thong-bao' },
    { label: 'Thông tin cá nhân', sub: 'Tài khoản & múi giờ', to: '/teacher/thong-tin' },
  ];
  const studentItems: TeacherQuickEntry[] = enrollments
    .filter((item) => item.status !== 'closed')
    .map((item) => ({
      label: resolveName
        ? resolveName(item.student_id, studentNames, item.student_display_name)
        : (studentNames.get(item.student_id) ?? item.student_display_name ?? item.student_id),
      sub: item.course_title_snapshot,
      to: '/teacher/hoc-vien?ho-so=' + item.id,
    }));
  const all = [...studentItems, ...pages];
  if (!q) return all.slice(0, 10);
  return all
    .filter((entry) => entry.label.toLowerCase().includes(q) || entry.sub.toLowerCase().includes(q))
    .slice(0, 12);
}
