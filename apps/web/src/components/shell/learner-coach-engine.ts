import { request, type Output } from '../../api';
import { type Skill } from '../../assessment-data';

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
  dailyLimit: number | null;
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

export type CoachAskResponse = Output<'/api/v1/ai-practice/coach-ask', 'post', 200>;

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
          label: 'Ưu tiên làm kỹ năng nào trước?',
          query: 'Hôm nay tôi nên xử lý kỹ năng hoặc bài tập nào trước?',
        },
        {
          label: 'Cải thiện tiêu chí dễ mất điểm',
          query: 'Điểm yếu nào cần lưu ý để tăng điểm kỹ năng hiện tại?',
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

export function mapCoachAskResponse(res: CoachAskResponse): CoachReply {
  const card = res.action_card;
  return {
    id: res.id,
    question: res.question,
    thoughtSummary: res.thought_summary,
    answer: res.answer,
    ...(card
      ? {
          actionCard: {
            title: card.title,
            badge: card.badge,
            detail: card.detail,
            primaryLabel: card.primary_label,
            primaryTo: card.primary_to,
            ...(card.secondary_label && card.secondary_to
              ? {
                  secondaryLabel: card.secondary_label,
                  secondaryTo: card.secondary_to,
                }
              : {}),
          },
        }
      : {}),
  };
}

export async function askLearnerCoach(input: {
  enrollmentId: string;
  question: string;
  pathname: string;
}): Promise<CoachReply> {
  const res = await request<CoachAskResponse>('/ai-practice/coach-ask', {
    method: 'POST',
    timeoutMs: 65_000,
    body: {
      enrollment_id: input.enrollmentId,
      question: input.question.trim(),
      route_context: detectCoachRouteContext(input.pathname),
    },
  });
  return mapCoachAskResponse(res);
}
