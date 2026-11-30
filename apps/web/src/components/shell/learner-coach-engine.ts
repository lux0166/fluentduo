import { skillNames, type Skill } from '@/assessment-data';

export type CoachRouteContext =
  | 'dashboard'
  | 'schedule'
  | 'roadmap'
  | 'assignments'
  | 'competency'
  | 'review'
  | 'practice'
  | 'other';

export interface CoachSnapshot {
  pathname: string;
  enrollmentId?: string | undefined;
  dueReviewCount: number;
  dailyUsed: number;
  dailyLimit: number;
  completedStages: number;
  totalStages: number;
  topRec?: { skill: Skill; topicTitle: string; rationale: string } | undefined;
  weakestSkill?: { skill: Skill; latestScore: number | null; scaleMax: number | null } | undefined;
}

export interface CoachActionCard {
  title: string;
  badge: string;
  detail: string;
  primaryLabel: string;
  primaryTo: string;
  secondaryLabel?: string;
  secondaryTo?: string;
}

export interface CoachReply {
  id: string;
  question: string;
  thoughtSummary: string;
  answer: string;
  actionCard?: CoachActionCard;
}

function appendQuery(base: string, enrollmentId?: string, extra?: string): string {
  const params: string[] = [];
  if (enrollmentId) {
    params.push(`ho-so=${encodeURIComponent(enrollmentId)}`);
  }
  if (extra) {
    params.push(extra);
  }
  if (params.length === 0) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${params.join('&')}`;
}

export function detectCoachRouteContext(pathname: string): CoachRouteContext {
  const clean = (pathname.split(/[?#]/)[0] ?? '').replace(/\/+$/, '');
  if (clean === '/student') return 'dashboard';
  if (clean.startsWith('/student/lich-hoc')) return 'schedule';
  if (
    clean.startsWith('/student/lo-trinh') ||
    clean.startsWith('/student/bang-hoc') ||
    clean.startsWith('/student/tien-bo') ||
    clean.startsWith('/student/lich-su-hoc')
  ) {
    return 'roadmap';
  }
  if (clean.startsWith('/student/bai-tap')) return 'assignments';
  if (clean.startsWith('/student/nang-luc')) return 'competency';
  if (clean.startsWith('/student/on-tap')) return 'review';
  if (clean.startsWith('/student/tu-luyen')) return 'practice';
  return 'other';
}

export function buildContextualPrompts(
  snapshot: CoachSnapshot,
): ReadonlyArray<{ label: string; query: string }> {
  const context = detectCoachRouteContext(snapshot.pathname);
  const dueText =
    snapshot.dueReviewCount > 0
      ? `Ôn nhanh ${snapshot.dueReviewCount} thẻ FSRS đến hạn thế nào?`
      : 'Ôn tập Sổ từ FSRS hôm nay ra sao?';

  switch (context) {
    case 'review':
      return [
        { label: dueText, query: dueText },
        {
          label: 'Mẹo nhớ lâu với 4 mức đánh giá FSRS',
          query: 'Cách chọn mức Quên, Khó, Nhớ tốt, Rất dễ khi ôn thẻ FSRS?',
        },
        {
          label: 'Sau khi ôn thẻ nên luyện kỹ năng nào?',
          query: 'Sau khi ôn xong thẻ từ vựng nên luyện kỹ năng yếu nào tiếp theo?',
        },
      ];
    case 'assignments':
      return [
        {
          label: 'Ưu tiên nộp bài tập nào trước?',
          query: 'Hôm nay tôi nên xử lý bài tập hoặc kỹ năng nào trước?',
        },
        {
          label: 'Cải thiện tiêu chí dễ mất điểm khi làm bài',
          query: 'Điểm yếu nào cần lưu ý trước khi nộp bài tập?',
        },
        { label: dueText, query: dueText },
      ];
    case 'practice':
      return [
        {
          label: 'Chọn chủ đề luyện 1-1 sát mục tiêu nhất',
          query: 'Nên luyện kỹ năng và chủ đề nào với Gia sư AI hôm nay?',
        },
        {
          label: 'Kiểm tra quỹ lượt tự luyện AI còn lại',
          query: 'Tôi còn bao nhiêu lượt tự luyện AI và thẻ FSRS hôm nay?',
        },
        { label: dueText, query: dueText },
      ];
    case 'schedule':
      return [
        {
          label: 'Chuẩn bị gì trước buổi học 1-1 sắp tới?',
          query: 'Trước buổi học 1-1 với giáo viên tôi nên chuẩn bị gì?',
        },
        { label: dueText, query: dueText },
        {
          label: 'Kiểm tra chặng lộ trình cần chốt tuần này',
          query: 'Lộ trình học hiện tại của tôi đang ở chặng nào?',
        },
      ];
    case 'roadmap':
      return [
        {
          label: 'Chặng lộ trình nào nên hoàn thành tiếp theo?',
          query: 'Lộ trình học hiện tại còn bao nhiêu chặng mục tiêu?',
        },
        {
          label: 'Luyện bù để về đích đúng mục tiêu',
          query: 'Hôm nay nên luyện kỹ năng yếu nào để giữ nhịp lộ trình?',
        },
        { label: dueText, query: dueText },
      ];
    case 'competency':
      return [
        {
          label: 'Kỹ năng nào đang thấp hơn mục tiêu nhiều nhất?',
          query: 'Kỹ năng yếu nào của tôi cần ưu tiên cải thiện?',
        },
        { label: dueText, query: dueText },
        {
          label: 'Mở bài luyện bù 5 phút cho điểm yếu',
          query: 'Gợi ý bài tự luyện 5 phút phù hợp với năng lực hiện tại?',
        },
      ];
    default:
      return [
        {
          label: 'Hôm nay nên luyện kỹ năng nào trước?',
          query: 'Hôm nay nên luyện kỹ năng nào trước?',
        },
        { label: dueText, query: dueText },
        {
          label: 'Tóm tắt tiến độ lộ trình & lượt AI hôm nay',
          query: 'Lộ trình học và lượt AI hôm nay của tôi thế nào?',
        },
      ];
  }
}

export function generateCoachReply(query: string, snapshot: CoachSnapshot): CoachReply {
  const cleanQuery = query.trim() || 'Hôm nay nên bắt đầu luyện từ đâu?';
  const normalized = cleanQuery
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const convoTo = appendQuery('/student/tu-luyen', snapshot.enrollmentId, 'che-do=tro-chuyen');
  const reviewTo = appendQuery(
    '/student/on-tap',
    snapshot.enrollmentId,
    snapshot.dueReviewCount > 0 ? 'den-han=1' : undefined,
  );
  const roadmapTo = appendQuery('/student/lo-trinh', snapshot.enrollmentId);
  const dailyRemaining =
    snapshot.dailyLimit > 0 ? Math.max(0, snapshot.dailyLimit - snapshot.dailyUsed) : 0;

  if (/fsrs|on tap|so tu|tu vung|the/.test(normalized)) {
    const answer =
      snapshot.dueReviewCount > 0
        ? `Hiện có ${snapshot.dueReviewCount} thẻ FSRS đến hạn ôn hôm nay. Bạn nên vào Sổ từ giải quyết hết các thẻ đến hạn trước khi vào lớp để tránh trượt nhịp ghi nhớ.`
        : 'Hiện chưa có thẻ FSRS nào quá hạn. Bạn vẫn có thể mở Sổ từ để thêm thẻ mới hoặc ôn củng cố các cụm từ đã lưu.';
    return {
      id: `reply-fsrs-${Date.now()}`,
      question: cleanQuery,
      thoughtSummary: 'Đã đối chiếu hàng đợi FSRS',
      answer,
      actionCard: {
        title:
          snapshot.dueReviewCount > 0
            ? `Ôn ngay ${snapshot.dueReviewCount} thẻ đến hạn`
            : 'Mở Sổ từ FSRS',
        badge: snapshot.dueReviewCount > 0 ? `${snapshot.dueReviewCount} thẻ` : 'FSRS-6',
        detail: 'Chế độ lật thẻ, trắc nghiệm và điền khuyết giúp giữ trí nhớ bền theo lịch FSRS.',
        primaryLabel: 'Áp dụng',
        primaryTo: reviewTo,
        secondaryLabel: 'Nói 1-1 với AI',
        secondaryTo: convoTo,
      },
    };
  }

  if (/lo trinh|chang|kanban|tien do|muc tieu/.test(normalized)) {
    const progressText =
      snapshot.totalStages > 0
        ? `Bạn đã hoàn thành ${snapshot.completedStages}/${snapshot.totalStages} chặng trong lộ trình cá nhân hóa`
        : 'Hồ sơ hiện chưa ghi nhận chặng mục tiêu đã chốt';
    const quotaText =
      snapshot.dailyLimit > 0
        ? `Hôm nay bạn còn ${dailyRemaining}/${snapshot.dailyLimit} lượt Tự luyện AI và ${snapshot.dueReviewCount} thẻ FSRS đến hạn.`
        : `Hiện có ${snapshot.dueReviewCount} thẻ FSRS cần chú ý.`;
    return {
      id: `reply-roadmap-${Date.now()}`,
      question: cleanQuery,
      thoughtSummary: 'Đã kiểm tra tiến độ lộ trình',
      answer: `${progressText}. ${quotaText}`,
      actionCard: {
        title: snapshot.totalStages > 0 ? 'Tiếp tục chặng lộ trình' : 'Xem lộ trình & Kanban',
        badge:
          snapshot.totalStages > 0
            ? `${snapshot.completedStages}/${snapshot.totalStages} chặng`
            : 'Lộ trình',
        detail: 'Mở bản đồ lộ trình hoặc bảng Kanban để xử lý từng mục tiêu học.',
        primaryLabel: 'Áp dụng',
        primaryTo: roadmapTo,
        secondaryLabel: 'Bảng Kanban',
        secondaryTo: appendQuery('/student/bang-hoc', snapshot.enrollmentId),
      },
    };
  }

  if (/lich hoc|buoi hoc|giao vien|chuan bi/.test(normalized)) {
    return {
      id: `reply-schedule-${Date.now()}`,
      question: cleanQuery,
      thoughtSummary: 'Đã rà soát lịch học & bài tập',
      answer:
        snapshot.dueReviewCount > 0
          ? `Trước buổi học 1-1, bạn nên ôn nhanh ${snapshot.dueReviewCount} thẻ FSRS đến hạn và chạy một lượt Nói 1-1 ngắn 2 phút để khởi động phản xạ.`
          : 'Trước buổi học 1-1, hãy xem trước mục tiêu buổi học trong Lịch học và khởi động nhanh 1 lượt Nói 1-1 với Gia sư AI.',
      actionCard: {
        title: 'Kiểm tra lịch & khởi động 2 phút',
        badge: 'Lịch 1-1',
        detail: 'Xem danh sách buổi học sắp tới hoặc vào phòng luyện Nói 1-1 ngay.',
        primaryLabel: 'Áp dụng',
        primaryTo: appendQuery('/student/lich-hoc', snapshot.enrollmentId),
        secondaryLabel: 'Nói 1-1 với AI',
        secondaryTo: convoTo,
      },
    };
  }

  const targetSkill: Skill = snapshot.weakestSkill?.skill ?? snapshot.topRec?.skill ?? 'speaking';
  const skillLabel = skillNames[targetSkill] ?? targetSkill;
  const practiceTarget = appendQuery(
    '/student/tu-luyen',
    snapshot.enrollmentId,
    `ky-nang=${encodeURIComponent(targetSkill)}${
      snapshot.topRec?.topicTitle ? `&chu-de=${encodeURIComponent(snapshot.topRec.topicTitle)}` : ''
    }`,
  );

  const weakestDetail =
    snapshot.weakestSkill &&
    snapshot.weakestSkill.latestScore != null &&
    snapshot.weakestSkill.scaleMax != null
      ? `Kỹ năng ${skillLabel} đang ở mức ${snapshot.weakestSkill.latestScore}/${snapshot.weakestSkill.scaleMax}, là điểm nên ưu tiên kéo lên trước.`
      : snapshot.topRec
        ? `Gợi ý ưu tiên là ${skillLabel}: "${snapshot.topRec.topicTitle}" (${snapshot.topRec.rationale}).`
        : `Bạn có thể bắt đầu bằng một phiên ngắn kỹ năng ${skillLabel} (nghe, nói, đọc hoặc viết) hoặc ôn thẻ FSRS để kích hoạt nhịp học.`;

  return {
    id: `reply-skill-${Date.now()}`,
    question: cleanQuery,
    thoughtSummary: `Đã phân tích ${skillLabel} & FSRS`,
    answer: `${weakestDetail}${
      snapshot.dueReviewCount > 0
        ? ` Ngoài ra đang có ${snapshot.dueReviewCount} thẻ FSRS đến hạn.`
        : ''
    }`,
    actionCard: {
      title: snapshot.topRec?.topicTitle ?? `Luyện kỹ năng ${skillLabel}`,
      badge: skillLabel,
      detail:
        snapshot.dailyLimit > 0
          ? `Đã dùng ${snapshot.dailyUsed}/${snapshot.dailyLimit} lượt AI hôm nay · ${snapshot.dueReviewCount} thẻ đến hạn.`
          : 'Mở bài luyện phù hợp ngay hoặc chuyển sang hội thoại Nói 1-1.',
      primaryLabel: 'Áp dụng',
      primaryTo: practiceTarget,
      secondaryLabel: 'Nói 1-1 với AI',
      secondaryTo: convoTo,
    },
  };
}
