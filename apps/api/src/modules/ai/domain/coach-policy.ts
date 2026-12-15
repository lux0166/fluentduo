import type { Skill } from '../../learning/learning.public';
import type { CoachRouteContext } from '../ai-practice.dto';
import type { KnowledgeGraphAiSnapshot } from '../knowledge-graph.dto';
import type { AiProviderErrorCode } from '../infrastructure/ai-provider';
import { scrubSensitiveText } from './context-sanitizer';
import {
  containsPromptInjectionMarkup,
  normalizeWhitespace,
  truncateAtWordBoundary,
} from './output-validator';
import { escapePromptDelimiters } from './prompt-builder';

export type { CoachRouteContext };

export interface CoachActionCardPayload {
  title: string;
  badge: string;
  detail: string;
  primary_label: string;
  primary_to: string;
  secondary_label: string | null;
  secondary_to: string | null;
}

export interface CoachModelPayload {
  thought_summary: string;
  answer: string;
  action_card: CoachActionCardPayload | null;
}

export interface CoachEntryProfileContext {
  entryCefr?: string | null;
  targetCefr?: string | null;
  goalSummary?: string | null;
  barriers?: readonly string[];
  recommendedFocus?: string | null;
  preferredSkills?: readonly string[];
  diagnosticSummary?: string | null;
}

export interface CoachRecentWorkContext {
  assignments: ReadonlyArray<{
    title: string;
    status: 'reviewed' | 'submitted' | 'revision_requested';
    score?: number | null;
    feedback?: string | null;
  }>;
  exams: ReadonlyArray<{
    title: string;
    track: string;
    cefrLevel: string;
    percentScore: number;
    sourceLabel?: string | null;
    needsTeacherReview?: boolean;
  }>;
  practiceSessions: ReadonlyArray<{
    skill: Skill;
    topicTitle: string;
    score?: number | null;
  }>;
}

export interface CoachPromptContext {
  enrollmentId: string;
  routeContext: CoachRouteContext;
  question: string;
  dailyUsed: number;
  dailyLimit: number;
  dueReviewCount: number;
  activeCardCount: number;
  completedGoals: number;
  totalGoals: number;
  weakestSkill?: {
    skill: Skill;
    averageScore: number | null;
    scaleMax: number | null;
    unitLabel: string | null;
  };
  topRecommendation?: {
    skill: Skill;
    topicTitle: string;
    rationale: string;
  };
  dailyPlanSteps: ReadonlyArray<{
    title: string;
    kind: string;
    status: string;
  }>;
  entryProfile?: CoachEntryProfileContext | null;
  recentCompletedWork?: CoachRecentWorkContext | null;
  knowledgeGraphSnapshot?: KnowledgeGraphAiSnapshot | null;
  entityContextSummary?: string | null;
  toolResultsContext?: string | null;
}

const SKILL_VI_LABELS: Record<Skill, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};

export const COACH_ASK_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['thought_summary', 'answer', 'action_card'],
  properties: {
    thought_summary: { type: 'string', minLength: 3, maxLength: 120 },
    answer: { type: 'string', minLength: 10, maxLength: 1200 },
    action_card: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          additionalProperties: false,
          required: [
            'title',
            'badge',
            'detail',
            'primary_label',
            'primary_to',
            'secondary_label',
            'secondary_to',
          ],
          properties: {
            title: { type: 'string', minLength: 2, maxLength: 100 },
            badge: { type: 'string', minLength: 1, maxLength: 32 },
            detail: { type: 'string', minLength: 4, maxLength: 240 },
            primary_label: { type: 'string', minLength: 2, maxLength: 40 },
            primary_to: { type: 'string', minLength: 8, maxLength: 240 },
            secondary_label: { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 40 }] },
            secondary_to: { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 240 }] },
          },
        },
      ],
    },
  },
};

function hasUnsafeControlOrBackslash(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127 || code === 92) return true;
  }
  return false;
}

export function sanitizeCoachRoutePath(
  raw: string | null | undefined,
  enrollmentId: string,
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240) return null;
  if (hasUnsafeControlOrBackslash(trimmed)) return null;
  if (!trimmed.startsWith('/student')) return null;
  if (trimmed.startsWith('//') || trimmed.includes('..') || trimmed.includes('#')) return null;

  const qIndex = trimmed.indexOf('?');
  const pathPart = qIndex >= 0 ? trimmed.slice(0, qIndex) : trimmed;
  if (!/^\/student(?:\/[a-z0-9-]+)*$/.test(pathPart)) return null;

  const existingQuery = qIndex >= 0 ? trimmed.slice(qIndex + 1) : '';
  const params = new URLSearchParams(existingQuery);
  params.delete('ho-so');
  params.append('ho-so', enrollmentId);
  return `${pathPart}?${params.toString()}`;
}

function appendStudentQuery(path: string, enrollmentId: string, extra?: string): string {
  const qs = [`ho-so=${encodeURIComponent(enrollmentId)}`];
  if (extra) qs.push(extra);
  return `${path}?${qs.join('&')}`;
}

export function buildCoachPromptMessages(ctx: CoachPromptContext): {
  system: string;
  user: string;
} {
  const cleanQuestion = escapePromptDelimiters(scrubSensitiveText(ctx.question)).trim();
  const weakestLine = ctx.weakestSkill
    ? `${SKILL_VI_LABELS[ctx.weakestSkill.skill]} (${
        ctx.weakestSkill.averageScore != null
          ? `${ctx.weakestSkill.averageScore}${ctx.weakestSkill.scaleMax ? `/${ctx.weakestSkill.scaleMax}` : ''}${ctx.weakestSkill.unitLabel ? ` ${ctx.weakestSkill.unitLabel}` : ''}`
          : 'chưa có điểm chi tiết'
      })`
    : 'chưa ghi nhận kỹ năng yếu nổi bật';

  const recLine = ctx.topRecommendation
    ? `${SKILL_VI_LABELS[ctx.topRecommendation.skill]} — ${escapePromptDelimiters(scrubSensitiveText(ctx.topRecommendation.topicTitle))} (${escapePromptDelimiters(scrubSensitiveText(ctx.topRecommendation.rationale))})`
    : 'chưa có gợi ý bài tập ưu tiên';

  const stepsText =
    ctx.dailyPlanSteps.length > 0
      ? ctx.dailyPlanSteps
          .slice(0, 4)
          .map(
            (s) =>
              `- [${s.status}] ${escapePromptDelimiters(scrubSensitiveText(s.title))} (${s.kind})`,
          )
          .join('\n')
      : '- Chưa có bước kế hoạch hôm nay';

  const system = [
    'Bạn là Alex — gia sư AI FluentDuo trả lời tiếng Việt ngắn gọn, trung thực, chỉ dùng dữ liệu được cung cấp.',
    'Nếu có <entry_assessment_profile>, dùng trình độ đầu vào, mục tiêu và điểm test đầu vào làm DỮ LIỆU THAM KHẢO để tư vấn sát học viên.',
    'Nếu có <recent_completed_work>, dùng danh sách bài tập đã nộp, đề thi thử đã làm và bài tự luyện gần đây để nhận xét chính xác tiến độ của học viên.',
    'Nếu có <knowledge_graph_data>, coi là DỮ LIỆU THAM KHẢO; ưu tiên weak_criteria, recurring_errors, at_risk_fsrs_topics và tránh lặp lại mastered_highlights.',
    'Nếu học viên muốn tạo đề thi hoặc thi thử (từ kho R2 hoặc do AI tạo), hãy gợi ý rõ và trả về action_card dẫn tới /student/de-thi/tao-de.',
    'Giữ thought_summary dưới 8 từ, answer gọn 2–3 câu ngắn; chỉ điền action_card với đường dẫn nội bộ dưới /student (hoặc để null nếu không cần).',
    'Trả về đúng JSON { thought_summary, answer, action_card }.',
  ].join('\n');

  const userParts = [
    `Ngữ cảnh màn hình hiện tại: ${ctx.routeContext}`,
    `Câu hỏi của học viên: <question>${cleanQuestion}</question>`,
    `Hồ sơ học: ${ctx.enrollmentId}`,
    `Thẻ ôn tập đến hạn: ${ctx.dueReviewCount} (đang hoạt động: ${ctx.activeCardCount})`,
    `Lộ trình mục tiêu hoàn thành: ${ctx.completedGoals}/${ctx.totalGoals} chặng`,
    `Lượt tự luyện AI dài trong ngày: ${ctx.dailyUsed}/${ctx.dailyLimit}`,
    `Kỹ năng ưu tiên cải thiện: ${weakestLine}`,
    `Gợi ý tiếp theo từ hệ thống: ${recLine}`,
    'Các bước kế hoạch hôm nay:',
    stepsText,
  ];
  if (ctx.entryProfile) {
    const entryLines: string[] = [];
    if (ctx.entryProfile.entryCefr || ctx.entryProfile.targetCefr) {
      entryLines.push(
        `Trình độ đầu vào -> Mục tiêu: ${ctx.entryProfile.entryCefr ?? 'chưa xác định'} -> ${ctx.entryProfile.targetCefr ?? 'chưa đặt'}`,
      );
    }
    if (ctx.entryProfile.goalSummary) {
      entryLines.push(
        `Mục tiêu học: ${escapePromptDelimiters(scrubSensitiveText(ctx.entryProfile.goalSummary)).slice(0, 200)}`,
      );
    }
    if (ctx.entryProfile.preferredSkills && ctx.entryProfile.preferredSkills.length > 0) {
      entryLines.push(
        `Kỹ năng ưu tiên: ${ctx.entryProfile.preferredSkills.slice(0, 4).join(', ')}`,
      );
    }
    if (ctx.entryProfile.barriers && ctx.entryProfile.barriers.length > 0) {
      const cleanedBarriers = ctx.entryProfile.barriers
        .slice(0, 3)
        .map((b) => escapePromptDelimiters(scrubSensitiveText(b)).slice(0, 100))
        .filter(Boolean);
      if (cleanedBarriers.length > 0) {
        entryLines.push(`Rào cản ban đầu: ${cleanedBarriers.join('; ')}`);
      }
    }
    if (ctx.entryProfile.recommendedFocus) {
      entryLines.push(
        `Trọng tâm đề xuất: ${escapePromptDelimiters(scrubSensitiveText(ctx.entryProfile.recommendedFocus)).slice(0, 220)}`,
      );
    }
    if (ctx.entryProfile.diagnosticSummary) {
      entryLines.push(
        `Kết quả test đầu vào: ${escapePromptDelimiters(scrubSensitiveText(ctx.entryProfile.diagnosticSummary)).slice(0, 360)}`,
      );
    }
    if (entryLines.length > 0) {
      userParts.push(
        `<entry_assessment_profile>\n${entryLines.join('\n')}\n</entry_assessment_profile>`,
      );
    }
  }
  if (ctx.recentCompletedWork) {
    const workLines: string[] = [];
    for (const a of ctx.recentCompletedWork.assignments.slice(0, 3)) {
      const title = escapePromptDelimiters(scrubSensitiveText(a.title)).slice(0, 80);
      const statusLabel =
        a.status === 'reviewed'
          ? a.score != null
            ? `đã chấm ${a.score}/100`
            : 'đã chấm'
          : a.status === 'revision_requested'
            ? 'cần sửa lại'
            : 'đã nộp chờ chấm';
      const fb = a.feedback
        ? ` — GV: ${escapePromptDelimiters(scrubSensitiveText(a.feedback)).slice(0, 90)}`
        : '';
      workLines.push(`- Bài tập "${title}": ${statusLabel}${fb}`);
    }
    for (const ex of ctx.recentCompletedWork.exams.slice(0, 3)) {
      const title = escapePromptDelimiters(scrubSensitiveText(ex.title)).slice(0, 80);
      const src = ex.sourceLabel ? `, ${ex.sourceLabel}` : '';
      const reviewNote = ex.needsTeacherReview ? ' (chờ chấm tự luận)' : '';
      workLines.push(
        `- Đề thi "${title}" (${ex.track.toUpperCase()} ${ex.cefrLevel}${src}): ${ex.percentScore}%${reviewNote}`,
      );
    }
    for (const ps of ctx.recentCompletedWork.practiceSessions.slice(0, 3)) {
      const topic = escapePromptDelimiters(scrubSensitiveText(ps.topicTitle)).slice(0, 80);
      const scorePart = ps.score != null ? ` (${ps.score})` : '';
      workLines.push(`- Tự luyện ${SKILL_VI_LABELS[ps.skill]} "${topic}"${scorePart}`);
    }
    if (workLines.length > 0) {
      userParts.push(`<recent_completed_work>\n${workLines.join('\n')}\n</recent_completed_work>`);
    }
  }
  if (ctx.knowledgeGraphSnapshot) {
    userParts.push(
      `<knowledge_graph_data>\n${escapePromptDelimiters(JSON.stringify(ctx.knowledgeGraphSnapshot))}\n</knowledge_graph_data>`,
    );
  }
  if (ctx.entityContextSummary) {
    userParts.push(
      `<focused_entity_context>\n${escapePromptDelimiters(scrubSensitiveText(ctx.entityContextSummary)).slice(0, 1600)}\n</focused_entity_context>`,
    );
  }
  if (ctx.toolResultsContext) {
    userParts.push(
      `<executed_tool_results>\n${escapePromptDelimiters(scrubSensitiveText(ctx.toolResultsContext)).slice(0, 1200)}\n</executed_tool_results>`,
    );
  }
  const user = userParts.join('\n');

  return { system, user };
}

export function buildCoachStreamPromptMessages(ctx: CoachPromptContext): {
  system: string;
  user: string;
} {
  const base = buildCoachPromptMessages(ctx);
  const streamSystem = [
    'Bạn là Alex — gia sư AI FluentDuo trả lời tiếng Việt ngắn gọn, rõ ràng, sát dữ liệu thực của học viên.',
    'Nếu có <focused_entity_context>, hãy phân tích trực tiếp đối tượng học viên đang mở (ví dụ chữa từng lỗi sai trong bài thi thử, bài tập hoặc thẻ từ).',
    'Nếu có <executed_tool_results>, hãy thông báo ngắn gọn kết quả thao tác đã thực hiện (đề thi mới, thẻ ôn tập mới, bài thi thích ứng) và hướng dẫn bước kế tiếp.',
    'Nếu có <knowledge_graph_data>, <entry_assessment_profile> hoặc <recent_completed_work>, coi là DỮ LIỆU THAM KHẢO để tư vấn chuẩn xác.',
    'XUẤT KẾT QUẢ THEO ĐÚNG 3 KHỐI PHÂN CÁCH ĐỂ STREAM MƯỢT:',
    '<<<THOUGHT>>>',
    'Tóm tắt hướng xử lý dưới 10 từ',
    '<<<ANSWER>>>',
    'Câu trả lời tiếng Việt súc tích (2–5 câu hoặc gạch đầu dòng dễ đọc, KHÔNG bọc JSON).',
    '<<<META_JSON>>>',
    '{"action_card": null}',
    'Chỉ điền action_card với đường dẫn nội bộ bắt đầu bằng /student nếu thực sự hữu ích, ngược lại để null.',
  ].join('\n');
  return { system: streamSystem, user: base.user };
}

export function buildFixtureCoachStreamText(ctx: CoachPromptContext): string {
  const base = buildFixtureCoachOutput(ctx);
  let answer = base.answer;
  let thought = base.thought_summary;
  if (ctx.toolResultsContext) {
    thought = 'Đã hoàn tất thao tác công cụ theo yêu cầu';
    answer = `Mình đã thực hiện xong yêu cầu cho bạn: ${ctx.toolResultsContext.slice(0, 320)}. Bạn nhấn thẻ hành động bên dưới để mở ngay nhé!`;
  } else if (ctx.entityContextSummary) {
    thought = 'Đang phân tích chi tiết đối tượng bạn đang xem';
    answer = `Dựa trên dữ liệu đối tượng bạn đang mở (${ctx.entityContextSummary.split('\n')[0] ?? 'hồ sơ hiện tại'}), mình nhận thấy bạn nên rà soát lại các lỗi sai trọng tâm và ôn ngay các thẻ ôn tập vừa đồng bộ để củng cố nhanh.`;
  }
  return `<<<THOUGHT>>>${thought}<<<ANSWER>>>${answer}<<<META_JSON>>>${JSON.stringify({
    action_card: base.action_card,
  })}`;
}

function cleanShortText(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = truncateAtWordBoundary(normalizeWhitespace(scrubSensitiveText(value)), maxLen);
  if (!cleaned || containsPromptInjectionMarkup(cleaned)) return null;
  return cleaned;
}

export function validateCoachModelOutput(
  raw: unknown,
  enrollmentId: string,
):
  | { ok: true; data: CoachModelPayload }
  | { ok: false; errorCode: AiProviderErrorCode; reason: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: 'Coach output must be an object' };
  }

  const thoughtSummary = cleanShortText(Reflect.get(raw, 'thought_summary'), 120);
  const answer = cleanShortText(Reflect.get(raw, 'answer'), 1200);
  if (!thoughtSummary || !answer) {
    return {
      ok: false,
      errorCode: 'AI_INVALID_OUTPUT',
      reason: 'Coach output is missing thought_summary or answer',
    };
  }

  const rawCard = Reflect.get(raw, 'action_card');
  let actionCard: CoachActionCardPayload | null = null;
  if (rawCard && typeof rawCard === 'object' && !Array.isArray(rawCard)) {
    const title = cleanShortText(Reflect.get(rawCard, 'title'), 100);
    const badge = cleanShortText(Reflect.get(rawCard, 'badge'), 32);
    const detail = cleanShortText(Reflect.get(rawCard, 'detail'), 240);
    const primaryLabel = cleanShortText(Reflect.get(rawCard, 'primary_label'), 40);
    const primaryTo = sanitizeCoachRoutePath(
      Reflect.get(rawCard, 'primary_to') as string | null | undefined,
      enrollmentId,
    );
    if (title && badge && detail && primaryLabel && primaryTo) {
      const secondaryTo = sanitizeCoachRoutePath(
        Reflect.get(rawCard, 'secondary_to') as string | null | undefined,
        enrollmentId,
      );
      const secondaryLabel = secondaryTo
        ? cleanShortText(Reflect.get(rawCard, 'secondary_label'), 40)
        : null;
      actionCard = {
        title,
        badge,
        detail,
        primary_label: primaryLabel,
        primary_to: primaryTo,
        secondary_label: secondaryLabel,
        secondary_to: secondaryLabel ? secondaryTo : null,
      };
    }
  }

  return {
    ok: true,
    data: {
      thought_summary: thoughtSummary,
      answer,
      action_card: actionCard,
    },
  };
}

export function buildFixtureCoachOutput(ctx: CoachPromptContext): CoachModelPayload {
  const normalized = ctx.question
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();

  const reviewTo = appendStudentQuery(
    '/student/on-tap',
    ctx.enrollmentId,
    ctx.dueReviewCount > 0 ? 'den-han=1' : undefined,
  );
  const convoTo = appendStudentQuery('/student/luyen-noi', ctx.enrollmentId);
  const roadmapTo = appendStudentQuery('/student/lo-trinh', ctx.enrollmentId);
  const examCreatorTo = appendStudentQuery('/student/de-thi/tao-de', ctx.enrollmentId);
  const examBankTo = appendStudentQuery('/student/de-thi', ctx.enrollmentId, 'tab=bank');
  const dailyRemaining = ctx.dailyLimit > 0 ? Math.max(0, ctx.dailyLimit - ctx.dailyUsed) : 0;

  if (
    /(?:^|[^a-z0-9])(tao de|de thi|thi thu|kiem tra nang luc|luyen de|mock)(?:$|[^a-z0-9])/.test(
      normalized,
    )
  ) {
    const levelHint = ctx.entryProfile?.entryCefr ? ` trình độ ${ctx.entryProfile.entryCefr}` : '';
    return {
      thought_summary: 'Sẵn sàng mở trình tạo đề thi R2 / AI',
      answer: `Bạn có thể tạo đề thi thử${levelHint} lấy từ ngân hàng R2 chuẩn hóa hoặc để AI biên soạn theo điểm yếu của bạn, rồi vào thi bấm giờ ngay lập tức.`,
      action_card: {
        title: 'Tạo đề thi & Thi thử ngay',
        badge: 'R2 / AI',
        detail: 'Chọn mục tiêu, cấp độ, kỹ năng, số câu hỏi và nguồn R2 hoặc AI để vào thi ngay.',
        primary_label: 'Mở Tạo đề thi',
        primary_to: examCreatorTo,
        secondary_label: 'Kho luyện đề R2',
        secondary_to: examBankTo,
      },
    };
  }

  if (
    ctx.recentCompletedWork &&
    /(?:^|[^a-z0-9])(da lam|bai tap|ket qua|lich su|de vua lam|nop bai)(?:$|[^a-z0-9])/.test(
      normalized,
    )
  ) {
    const parts: string[] = [];
    const latestExam = ctx.recentCompletedWork.exams[0];
    if (latestExam) {
      parts.push(`đề "${latestExam.title}" đạt ${latestExam.percentScore}%`);
    }
    const latestAsg = ctx.recentCompletedWork.assignments[0];
    if (latestAsg) {
      parts.push(
        `bài tập "${latestAsg.title}" (${latestAsg.score != null ? `${latestAsg.score}/100` : latestAsg.status})`,
      );
    }
    const latestPractice = ctx.recentCompletedWork.practiceSessions[0];
    if (latestPractice) {
      parts.push(
        `tự luyện ${SKILL_VI_LABELS[latestPractice.skill]} "${latestPractice.topicTitle}"`,
      );
    }
    if (parts.length > 0) {
      return {
        thought_summary: 'Đã đối chiếu bài làm gần đây của bạn',
        answer: `Gần đây bạn đã hoàn thành ${parts.join(', ')}. Bạn có thể tạo thêm đề thi thử mới để kiểm tra tiến bộ hoặc ôn lại các điểm yếu.`,
        action_card: {
          title: 'Tạo đề thi thử kiểm tra tiến bộ',
          badge: 'Thi thử',
          detail: 'Dựa trên kết quả bài đã làm và Knowledge Graph để chọn câu hỏi sát nhất.',
          primary_label: 'Tạo đề thi',
          primary_to: examCreatorTo,
          secondary_label: 'Lịch sử thi',
          secondary_to: appendStudentQuery('/student/de-thi', ctx.enrollmentId, 'tab=history'),
        },
      };
    }
  }

  if (/(?:^|[^a-z0-9])(fsrs|on tap|so tu|tu vung|the)(?:$|[^a-z0-9])/.test(normalized)) {
    return {
      thought_summary: 'Đã đối chiếu hàng đợi ôn tập từ máy chủ',
      answer:
        ctx.dueReviewCount > 0
          ? `Hồ sơ hiện có ${ctx.dueReviewCount} thẻ ôn tập đến hạn (trên tổng ${ctx.activeCardCount} thẻ đang học). Hãy ưu tiên ôn xong số thẻ đến hạn trước.`
          : `Hiện không có thẻ ôn tập nào đến hạn (${ctx.activeCardCount} thẻ đang theo dõi). Bạn có thể mở Sổ tay để thêm thẻ mới hoặc chuyển sang tự luyện.`,
      action_card: {
        title: ctx.dueReviewCount > 0 ? `Ôn ${ctx.dueReviewCount} thẻ đến hạn` : 'Mở Sổ tay ôn tập',
        badge: ctx.dueReviewCount > 0 ? `${ctx.dueReviewCount} thẻ` : 'Ôn tập',
        detail: 'Ôn theo 3 chế độ lật thẻ, trắc nghiệm và điền khuyết trên Sổ tay.',
        primary_label: 'Mở Ôn tập',
        primary_to: reviewTo,
        secondary_label: 'Nói 1-1 với AI',
        secondary_to: convoTo,
      },
    };
  }

  if (/(?:^|[^a-z0-9])(lo trinh|chang|kanban|tien do|muc tieu)(?:$|[^a-z0-9])/.test(normalized)) {
    return {
      thought_summary: 'Đã đối chiếu tiến độ lộ trình trên máy chủ',
      answer:
        ctx.totalGoals > 0
          ? `Bạn đã hoàn thành ${ctx.completedGoals}/${ctx.totalGoals} chặng mục tiêu và còn ${dailyRemaining}/${ctx.dailyLimit} lượt tự luyện dài hôm nay.`
          : `Hồ sơ chưa có lộ trình công bố. Bạn đang có ${ctx.dueReviewCount} thẻ ôn tập đến hạn và ${dailyRemaining}/${ctx.dailyLimit} lượt tự luyện.`,
      action_card: {
        title: ctx.totalGoals > 0 ? 'Xem chặng lộ trình tiếp theo' : 'Xem lộ trình học',
        badge: ctx.totalGoals > 0 ? `${ctx.completedGoals}/${ctx.totalGoals} chặng` : 'Lộ trình',
        detail: 'Mở Lộ trình hoặc Bảng học để kiểm tra các mục tiêu cần xử lý.',
        primary_label: 'Mở Lộ trình',
        primary_to: roadmapTo,
        secondary_label: 'Bảng học',
        secondary_to: appendStudentQuery('/student/bang-hoc', ctx.enrollmentId),
      },
    };
  }

  const targetSkill: Skill = ctx.topRecommendation?.skill ?? ctx.weakestSkill?.skill ?? 'speaking';
  const skillLabel = SKILL_VI_LABELS[targetSkill];
  const practiceTo = appendStudentQuery(
    '/student/tu-luyen',
    ctx.enrollmentId,
    `ky-nang=${encodeURIComponent(targetSkill)}${
      ctx.topRecommendation?.topicTitle
        ? `&chu-de=${encodeURIComponent(ctx.topRecommendation.topicTitle)}`
        : ''
    }`,
  );

  const recSummary = ctx.topRecommendation
    ? `Hệ thống đề xuất ưu tiên kỹ năng ${skillLabel}: "${ctx.topRecommendation.topicTitle}" (${ctx.topRecommendation.rationale}).`
    : `Bạn có thể luyện kỹ năng ${skillLabel} hoặc xử lý ${ctx.dueReviewCount} thẻ ôn tập đến hạn.`;

  return {
    thought_summary: `Đã tổng hợp dữ liệu ${skillLabel} từ máy chủ`,
    answer: `${recSummary} Hôm nay còn ${dailyRemaining}/${ctx.dailyLimit} lượt tự luyện dài và ${ctx.dueReviewCount} thẻ ôn tập đến hạn.`,
    action_card: {
      title: ctx.topRecommendation?.topicTitle ?? `Luyện kỹ năng ${skillLabel}`,
      badge: skillLabel,
      detail: `Chặng lộ trình ${ctx.completedGoals}/${ctx.totalGoals} · ${ctx.dueReviewCount} thẻ ôn tập đến hạn.`,
      primary_label: 'Luyện ngay',
      primary_to: practiceTo,
      secondary_label: 'Nói 1-1 với AI',
      secondary_to: convoTo,
    },
  };
}
