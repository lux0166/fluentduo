import { ApiError, request, requestEventStream, type Output, type SseFrame } from '../../api';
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

export type CoachEntityType =
  'exam_attempt' | 'exam_paper' | 'assignment' | 'lesson' | 'review_card' | 'roadmap_module';

export interface CoachEntityFocus {
  entityType: CoachEntityType;
  entityId: string;
  label: string;
}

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

export type CoachAskResponse = Output<'/api/v1/ai-practice/coach-ask', 'post', 200>;
export type CoachThreadListResponse = Output<'/api/v1/ai-practice/coach/threads'>;
export type CoachThreadSummary = CoachThreadListResponse['items'][number];
export type CoachMessageListResponse = Output<'/api/v1/ai-practice/coach/threads/{id}/messages'>;
export type CoachToolResult = NonNullable<CoachAskResponse['tool_results']>[number];

export interface CoachReply {
  id: string;
  threadId?: string | undefined;
  question: string;
  thoughtSummary: string;
  answer: string;
  providerName?: CoachAskResponse['provider_name'] | undefined;
  modelName?: string | undefined;
  actionCard?: CoachActionCard;
  toolResults?: CoachToolResult[] | undefined;
}

const LOCAL_MODEL_PATTERN = /(qwen|llama|mistral|gemma|phi[-_ ]?\d|deepseek-r1-distill|local)/i;

export function formatCoachEngineBadge(
  modelName: string | null | undefined,
  providerName?: CoachAskResponse['provider_name'] | null | undefined,
): { label: string; isLocalOrInternal: boolean } | null {
  if (providerName === 'deterministic_fixture') {
    return { label: 'Gợi ý nhanh', isLocalOrInternal: true };
  }
  const raw = (modelName ?? '').trim();
  if (!raw) return null;
  if (LOCAL_MODEL_PATTERN.test(raw)) {
    return { label: 'Trợ lý AI', isLocalOrInternal: true };
  }
  return { label: 'Trợ lý AI', isLocalOrInternal: false };
}

export type CoachStreamServerEvent =
  | { type: 'meta'; thread_id: string; entity_label: string | null }
  | { type: 'thought'; text: string }
  | {
      type: 'tool_status';
      tool_name: CoachToolResult['tool_name'];
      status: 'running' | 'done';
      message: string;
    }
  | { type: 'delta'; text: string }
  | { type: 'tool_result'; result: CoachToolResult }
  | {
      type: 'done';
      id: string;
      thread_id: string;
      question: string;
      thought_summary: string;
      answer: string;
      provider_name: CoachAskResponse['provider_name'];
      model_name: string;
      action_card: CoachAskResponse['action_card'];
      tool_results: CoachToolResult[];
    }
  | { type: 'error'; code: string; message: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function detectCoachEntityFromLocation(pathname: string): CoachEntityFocus | null {
  const clean = (pathname.split(/[?#]/)[0] ?? '').replace(/\/+$/, '');
  const examAttemptMatch = /^\/student\/de-thi\/lam-bai\/([^/]+)$/.exec(clean);
  if (examAttemptMatch?.[1] && UUID_PATTERN.test(examAttemptMatch[1])) {
    return {
      entityType: 'exam_attempt',
      entityId: examAttemptMatch[1],
      label: 'Bài thi hiện tại',
    };
  }
  const asgMatch = /^\/student\/bai-tap\/([^/]+)$/.exec(clean);
  if (asgMatch?.[1] && UUID_PATTERN.test(asgMatch[1])) {
    return {
      entityType: 'assignment',
      entityId: asgMatch[1],
      label: 'Bài tập hiện tại',
    };
  }
  const lessonMatch = /^\/student\/lich-hoc\/([^/]+)$/.exec(clean);
  if (lessonMatch?.[1] && UUID_PATTERN.test(lessonMatch[1])) {
    return {
      entityType: 'lesson',
      entityId: lessonMatch[1],
      label: 'Buổi học 1-1',
    };
  }
  return null;
}

export function createSseFrameParser(): {
  push: (chunk: string) => SseFrame[];
  flush: () => SseFrame[];
} {
  let buffer = '';
  let currentEvent = 'message';
  let dataLines: string[] = [];

  const flushFrame = (out: SseFrame[]) => {
    if (dataLines.length > 0) {
      out.push({ event: currentEvent || 'message', data: dataLines.join('\n') });
    }
    currentEvent = 'message';
    dataLines = [];
  };

  const processLine = (rawLine: string, out: SseFrame[]) => {
    const line = rawLine.replace(/\r$/, '');
    if (line === '') {
      flushFrame(out);
      return;
    }
    if (line.startsWith(':')) return;
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      const val = line.slice(5);
      dataLines.push(val.startsWith(' ') ? val.slice(1) : val);
    }
  };

  return {
    push(chunk: string): SseFrame[] {
      const out: SseFrame[] = [];
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line, out);
      }
      return out;
    },
    flush(): SseFrame[] {
      const out: SseFrame[] = [];
      if (buffer.length > 0) {
        for (const line of buffer.split('\n')) {
          processLine(line, out);
        }
        buffer = '';
      }
      flushFrame(out);
      return out;
    },
  };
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
  if (
    clean.startsWith('/student/tu-luyen') ||
    clean.startsWith('/student/luyen-cau') ||
    clean.startsWith('/student/cum-tu') ||
    clean.startsWith('/student/video') ||
    clean.startsWith('/student/luyen-noi') ||
    clean.startsWith('/student/de-thi')
  ) {
    return 'practice';
  }
  return 'other';
}

export function buildContextualPrompts(
  snapshot: CoachSnapshot,
): ReadonlyArray<{ label: string; query: string }> {
  const context = detectCoachRouteContext(snapshot.pathname);
  const dueText =
    snapshot.dueReviewCount > 0
      ? `Ôn nhanh ${snapshot.dueReviewCount} thẻ đến hạn thế nào?`
      : 'Ôn tập Sổ tay từ vựng hôm nay ra sao?';

  switch (context) {
    case 'review':
      return [
        { label: dueText, query: dueText },
        {
          label: 'Mẹo nhớ lâu với 4 mức đánh giá',
          query: 'Cách chọn mức Quên, Khó, Nhớ tốt, Rất dễ khi ôn thẻ từ vựng?',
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
          label: 'Nhận xét các bài tập gần đây tôi vừa làm',
          query: 'Nhận xét các bài tập gần đây tôi đã làm giúp tôi?',
        },
        {
          label: 'Gợi ý bài ôn nhanh 5 phút bám sát điểm yếu',
          query: 'Gợi ý cho tôi 1 bài tự luyện ngắn 5 phút bám sát điểm yếu hiện tại',
        },
        {
          label: 'Chọn chủ đề luyện 1-1 sát mục tiêu nhất',
          query: 'Nên luyện kỹ năng và chủ đề nào hôm nay?',
        },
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
        {
          label: 'Chuẩn bị gì cho buổi học 1-1 sắp tới?',
          query: 'Trước buổi học 1-1 sắp tới với giáo viên tôi nên ôn gì?',
        },
        {
          label: 'Lộ trình học hiện tại của tôi đang ở chặng nào?',
          query: 'Lộ trình học hiện tại của tôi đang ở chặng nào và cần chốt gì tuần này?',
        },
      ];
  }
}

export function mapCoachAskResponse(res: CoachAskResponse): CoachReply {
  const card = res.action_card;
  return {
    id: typeof res.id === 'string' && res.id ? res.id : 'coach-reply',
    ...(res.thread_id ? { threadId: res.thread_id } : {}),
    question: typeof res.question === 'string' ? res.question : '',
    thoughtSummary: typeof res.thought_summary === 'string' ? res.thought_summary : '',
    answer: typeof res.answer === 'string' ? res.answer : '',
    ...(res.provider_name ? { providerName: res.provider_name } : {}),
    ...(res.model_name ? { modelName: res.model_name } : {}),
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
    ...(res.tool_results && res.tool_results.length > 0 ? { toolResults: res.tool_results } : {}),
  };
}

export type CoachInlineToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'code'; text: string };

export type CoachMarkdownBlock =
  | { type: 'paragraph'; lines: CoachInlineToken[][] }
  | { type: 'list'; items: CoachInlineToken[][] };

const INLINE_MD_TOKEN_RE = /`([^`\n]+)`|\*\*([^*\n]+(?:\*(?!\*)[^*\n]*)*)\*\*|\*([^*\n]+)\*/g;

export function parseCoachInlineTokens(raw: string): CoachInlineToken[] {
  if (!raw) return [];
  const tokens: CoachInlineToken[] = [];
  let lastIndex = 0;
  INLINE_MD_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_MD_TOKEN_RE.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: raw.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      tokens.push({ type: 'code', text: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ type: 'bold', text: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'italic', text: match[3] });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < raw.length) {
    tokens.push({ type: 'text', text: raw.slice(lastIndex) });
  }
  return tokens;
}

export function parseCoachMarkdownBlocks(raw: string): CoachMarkdownBlock[] {
  if (typeof raw !== 'string' || !raw) return [];
  const normalized = raw.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: CoachMarkdownBlock[] = [];
  let paragraphLines: CoachInlineToken[][] = [];
  let listItems: CoachInlineToken[][] = [];

  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      blocks.push({ type: 'paragraph', lines: paragraphLines });
      paragraphLines = [];
    }
  };
  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: 'list', items: listItems });
      listItems = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }
    const bulletMatch = /^(?:[-*•])\s+(.+)$/.exec(trimmed);
    if (bulletMatch?.[1]) {
      flushParagraph();
      listItems.push(parseCoachInlineTokens(bulletMatch[1]));
    } else {
      flushList();
      paragraphLines.push(parseCoachInlineTokens(line));
    }
  }
  flushParagraph();
  flushList();
  return blocks;
}

export function mapCoachMessagesToReplies(res: CoachMessageListResponse): CoachReply[] {
  const replies: CoachReply[] = [];
  let pendingUserQuestion = '';
  const items = Array.isArray(res?.items) ? res.items : [];
  for (const msg of items) {
    if (msg.role === 'user') {
      pendingUserQuestion = msg.content;
    } else {
      const card = msg.action_card;
      replies.push({
        id: msg.id,
        threadId: msg.thread_id,
        question: pendingUserQuestion || 'Câu hỏi gần đây',
        thoughtSummary: msg.thought_summary ?? 'Đã phản hồi',
        answer: msg.content,
        ...(msg.provider_name ? { providerName: msg.provider_name } : {}),
        ...(msg.model_name ? { modelName: msg.model_name } : {}),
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
        ...(msg.tool_results && msg.tool_results.length > 0
          ? { toolResults: msg.tool_results }
          : {}),
      });
      pendingUserQuestion = '';
    }
  }
  return replies.reverse();
}

export async function listCoachThreads(
  enrollmentId: string,
  signal?: AbortSignal,
): Promise<CoachThreadSummary[]> {
  const res = await request<CoachThreadListResponse>(
    `/ai-practice/coach/threads?enrollment_id=${encodeURIComponent(enrollmentId)}`,
    signal ? { signal } : {},
  );
  return Array.isArray(res?.items) ? res.items : [];
}

export async function listCoachThreadMessages(
  threadId: string,
  signal?: AbortSignal,
): Promise<CoachMessageListResponse> {
  return request<CoachMessageListResponse>(
    `/ai-practice/coach/threads/${encodeURIComponent(threadId)}/messages`,
    signal ? { signal } : {},
  );
}

export async function deleteCoachThread(threadId: string): Promise<void> {
  await request<void>(`/ai-practice/coach/threads/${encodeURIComponent(threadId)}`, {
    method: 'DELETE',
  });
}

export async function askLearnerCoach(input: {
  enrollmentId: string;
  question: string;
  pathname: string;
  threadId?: string | undefined;
  entity?: CoachEntityFocus | null | undefined;
}): Promise<CoachReply> {
  const res = await request<CoachAskResponse>('/ai-practice/coach-ask', {
    method: 'POST',
    timeoutMs: 115_000,
    body: {
      enrollment_id: input.enrollmentId,
      question: input.question.trim(),
      route_context: detectCoachRouteContext(input.pathname),
      ...(input.threadId ? { thread_id: input.threadId } : {}),
      ...(input.entity
        ? { entity_type: input.entity.entityType, entity_id: input.entity.entityId }
        : {}),
    },
  });
  return mapCoachAskResponse(res);
}

export async function streamLearnerCoach(input: {
  enrollmentId: string;
  question: string;
  pathname: string;
  threadId?: string | undefined;
  entity?: CoachEntityFocus | null | undefined;
  signal?: AbortSignal | undefined;
  onEvent: (event: CoachStreamServerEvent) => void;
}): Promise<CoachReply | null> {
  let finalReply: CoachReply | null = null;
  let receivedErrorEvent = false;
  const minimalBody = {
    enrollment_id: input.enrollmentId,
    question: input.question.trim(),
    route_context: detectCoachRouteContext(input.pathname),
  };
  const hasExtraFields = Boolean(input.threadId || input.entity);
  const fullBody = {
    ...minimalBody,
    ...(input.threadId ? { thread_id: input.threadId } : {}),
    ...(input.entity
      ? { entity_type: input.entity.entityType, entity_id: input.entity.entityId }
      : {}),
  };

  try {
    await requestEventStream('/ai-practice/coach-ask/stream', {
      method: 'POST',
      timeoutMs: 115_000,
      ...(input.signal ? { signal: input.signal } : {}),
      body: fullBody,
      onEvent(frame) {
        let parsed: CoachStreamServerEvent | null = null;
        try {
          parsed = JSON.parse(frame.data) as CoachStreamServerEvent;
        } catch {
          return;
        }
        if (!parsed || typeof parsed !== 'object') return;
        if (parsed.type === 'error') {
          receivedErrorEvent = true;
        }
        input.onEvent(parsed);
        if (parsed.type === 'done') {
          finalReply = mapCoachAskResponse({
            id: parsed.id,
            thread_id: parsed.thread_id,
            question: parsed.question,
            thought_summary: parsed.thought_summary,
            answer: parsed.answer,
            provider_name: parsed.provider_name,
            model_name: parsed.model_name,
            action_card: parsed.action_card,
            tool_results: parsed.tool_results,
          });
        }
      },
    });
  } catch (caught) {
    const shouldFallback =
      caught instanceof ApiError &&
      (caught.status === 404 || caught.code === 'UNSUPPORTED_EVENT_STREAM');
    if (!shouldFallback) {
      throw caught;
    }
    let res: CoachAskResponse;
    try {
      res = await request<CoachAskResponse>('/ai-practice/coach-ask', {
        method: 'POST',
        timeoutMs: 115_000,
        ...(input.signal ? { signal: input.signal } : {}),
        body: fullBody,
      });
    } catch (fallbackErr) {
      if (
        hasExtraFields &&
        fallbackErr instanceof ApiError &&
        (fallbackErr.status === 422 || fallbackErr.status === 400)
      ) {
        res = await request<CoachAskResponse>('/ai-practice/coach-ask', {
          method: 'POST',
          timeoutMs: 115_000,
          ...(input.signal ? { signal: input.signal } : {}),
          body: minimalBody,
        });
      } else {
        throw fallbackErr;
      }
    }
    input.onEvent({ type: 'thought', text: res.thought_summary });
    input.onEvent({ type: 'delta', text: res.answer });
    finalReply = mapCoachAskResponse(res);
  }
  if (!finalReply && !receivedErrorEvent) {
    throw new ApiError('AI_STREAM_INTERRUPTED', 502);
  }
  return finalReply;
}
