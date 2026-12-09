import { createHash, randomInt } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../shared/errors/app-error';
import { quickCheckBlueprintIds, speakingResult } from './assessment.schemas';
import type {
  AssessmentMode,
  LegacyListening,
  ListeningAnswers,
  ListeningResult,
  QuickCheckBlueprint,
  SpeakingResult,
} from './assessment.schemas';
import { applyAiPlacementEvidence } from './ai-assessment.policy';
import type { AiEvaluationResult } from './ai-assessment.types';
import { applyDeepEvidence } from './deep-assessment.policy';
import type { DeepDiagnosticResult } from './deep-assessment.types';
import type { ConversationProposal } from './first-conversation.schemas';

export type QuestionId = 'purpose' | 'category' | 'time' | 'preparation';
export type OptionKey = 'a' | 'b' | 'c';

export type QuickCheckForm = {
  id: QuickCheckBlueprint;
  listening: LegacyListening;
  answerKey: Record<QuestionId, OptionKey>;
  speakingPrompt: string;
  speakingTaskFocus: string;
};

export const quickCheckVersion: QuickCheckBlueprint = 'quick-check-v1';
export const quickCheckRubric = 'quick-speaking-v1';

export const quickCheckForms: Record<QuickCheckBlueprint, QuickCheckForm> = {
  'quick-check-v1': {
    id: 'quick-check-v1',
    listening: {
      audio_path: '/audio/quick-check-listening-v1.wav',
      questions: [
        {
          id: 'purpose',
          title: 'Hai người đang bàn chủ yếu về việc gì?',
          options: {
            a: 'Đổi lịch buổi trao đổi của nhóm',
            b: 'Tuyển thêm người cho nhóm',
            c: 'Chọn một dự án mới',
          },
        },
        {
          id: 'category',
          title: 'Vì sao hai người phải thay đổi kế hoạch?',
          options: {
            a: 'Một thành viên nghỉ ốm',
            b: 'Phòng họp đã được đặt cho việc khác',
            c: 'Nhóm chưa hoàn thành công việc',
          },
        },
        {
          id: 'time',
          title: 'Lịch mới là khi nào?',
          options: {
            a: 'Thứ Năm lúc 2 giờ chiều',
            b: 'Thứ Sáu lúc 10 giờ sáng',
            c: 'Thứ Sáu lúc 2 giờ chiều',
          },
        },
        {
          id: 'preparation',
          title: 'Mỗi người cần chuẩn bị gì?',
          options: {
            a: 'Một câu hỏi về dự án',
            b: 'Một bản cập nhật ngắn',
            c: 'Một bản báo cáo đầy đủ',
          },
        },
      ],
    },
    answerKey: { purpose: 'a', category: 'b', time: 'b', preparation: 'b' },
    speakingPrompt:
      'Tell a coworker about a time a plan changed. Explain what changed, why it changed, and what you did next. You may use a made-up example.',
    speakingTaskFocus: 'For task, look for what changed, a reason, and the next action.',
  },
  'quick-check-v2': {
    id: 'quick-check-v2',
    listening: {
      audio_path: '/audio/quick-check-listening-v2.wav',
      questions: [
        {
          id: 'purpose',
          title: 'Hai người đang trao đổi chủ yếu về việc gì?',
          options: {
            a: 'Tuyển thêm chuyên viên kỹ thuật mới',
            b: 'Sắp xếp lại lịch buổi demo sản phẩm cho khách hàng',
            c: 'Chọn phần mềm bảo mật thay thế cho văn phòng',
          },
        },
        {
          id: 'category',
          title: 'Vì sao buổi demo phải dời lịch?',
          options: {
            a: 'Đội IT của khách hàng đang cập nhật tường lửa bảo mật',
            b: 'Tài liệu thuyết trình chưa hoàn thiện',
            c: 'Khách hàng muốn đổi sang hình thức gặp trực tiếp',
          },
        },
        {
          id: 'time',
          title: 'Thời gian mới của buổi demo là khi nào?',
          options: {
            a: 'Thứ Ba lúc 10 giờ sáng',
            b: 'Thứ Năm lúc 3 giờ chiều',
            c: 'Thứ Tư lúc 3 giờ chiều',
          },
        },
        {
          id: 'preparation',
          title: 'Mỗi thành viên cần chuẩn bị gì trước buổi mới?',
          options: {
            a: 'Hợp đồng gia hạn dịch vụ',
            b: 'Báo cáo doanh số quý trước',
            c: 'Bản tóm tắt 2 slide về các câu hỏi còn mở',
          },
        },
      ],
    },
    answerKey: { purpose: 'b', category: 'a', time: 'c', preparation: 'c' },
    speakingPrompt:
      'Tell a teammate about a time you had to move a meeting or call with a client or partner. Explain why it changed, when you rescheduled it, and what you prepared next. You may use a made-up example.',
    speakingTaskFocus:
      'For task, look for why the client/partner call changed, the new schedule, and what was prepared.',
  },
  'quick-check-v3': {
    id: 'quick-check-v3',
    listening: {
      audio_path: '/audio/quick-check-listening-v3.wav',
      questions: [
        {
          id: 'purpose',
          title: 'Cuộc trao đổi này chủ yếu bàn về việc gì?',
          options: {
            a: 'Hủy buổi họp nhóm thiết kế trong tuần',
            b: 'Đặt mua thêm thiết bị âm thanh mới',
            c: 'Chuyển buổi workshop thiết kế hằng tháng sang phòng khác',
          },
        },
        {
          id: 'category',
          title: 'Vì sao ban tổ chức phải đổi phòng?',
          options: {
            a: 'Số người tham gia ít hơn dự kiến',
            b: 'Phòng cũ bị mất kết nối mạng',
            c: 'Máy chiếu ở tầng hai đang được sửa chữa',
          },
        },
        {
          id: 'time',
          title: 'Lịch mới của buổi workshop là khi nào?',
          options: {
            a: 'Thứ Năm lúc 9 giờ 30 sáng',
            b: 'Thứ Tư lúc 9 giờ 30 sáng',
            c: 'Thứ Năm lúc 2 giờ chiều',
          },
        },
        {
          id: 'preparation',
          title: 'Mọi người được nhờ mang theo gì?',
          options: {
            a: 'Ghi chú phản hồi mẫu từ người dùng',
            b: 'Bản thiết kế hoàn chỉnh của năm sau',
            c: 'Danh sách khách mời bên ngoài',
          },
        },
      ],
    },
    answerKey: { purpose: 'c', category: 'c', time: 'a', preparation: 'a' },
    speakingPrompt:
      'Describe a workshop, training, or group session you attended that had a sudden room or schedule change. Explain what happened, how people adapted, and what you found most useful. You may use a made-up example.',
    speakingTaskFocus:
      'For task, look for what changed at the session, how people adapted, and what takeaway was useful.',
  },
  'quick-check-v4': {
    id: 'quick-check-v4',
    listening: {
      audio_path: '/audio/quick-check-listening-v4.wav',
      questions: [
        {
          id: 'purpose',
          title: 'Hai người đang thảo luận chính về việc gì?',
          options: {
            a: 'Dời lịch cuộc họp rà soát ngân sách theo quý',
            b: 'Phê duyệt danh sách đi công tác nước ngoài',
            c: 'Thay đổi ngân hàng thanh toán của công ty',
          },
        },
        {
          id: 'category',
          title: 'Nguyên nhân khiến lịch họp thay đổi là gì?',
          options: {
            a: 'Kế toán trưởng xin nghỉ phép đột xuất',
            b: 'Hệ thống kế toán đang bảo trì cuối tuần',
            c: 'Chuyến bay của quản lý khu vực bị hoãn',
          },
        },
        {
          id: 'time',
          title: 'Cuộc họp sẽ diễn ra vào thời điểm mới nào?',
          options: {
            a: 'Thứ Sáu lúc 12 giờ trưa',
            b: 'Thứ Ba lúc 11 giờ trưa',
            c: 'Thứ Hai lúc 11 giờ trưa',
          },
        },
        {
          id: 'preparation',
          title: 'Mỗi người cần chuẩn bị tài liệu gì trước cuộc họp?',
          options: {
            a: 'Số liệu chi phí đi lại đã cập nhật',
            b: 'Hóa đơn mua sắm thiết bị năm ngoái',
            c: 'Kế hoạch tuyển dụng của phòng ban',
          },
        },
      ],
    },
    answerKey: { purpose: 'a', category: 'c', time: 'c', preparation: 'a' },
    speakingPrompt:
      'Tell a colleague about a time an urgent travel delay or schedule conflict affected your work plan. Explain the cause, what changed, and how you communicated the new timeline. You may use a made-up example.',
    speakingTaskFocus:
      'For task, look for the cause of the delay/conflict, what changed, and how the new timeline was communicated.',
  },
  'quick-check-v5': {
    id: 'quick-check-v5',
    listening: {
      audio_path: '/audio/quick-check-listening-v5.wav',
      questions: [
        {
          id: 'purpose',
          title: 'Hai người đang thống nhất điều gì cho buổi định hướng nhân sự mới?',
          options: {
            a: 'Chuyển toàn bộ chương trình sang tuần sau',
            b: 'Chia buổi định hướng thành hai nhóm nhỏ hơn',
            c: 'Gộp chung cùng buổi họp toàn công ty',
          },
        },
        {
          id: 'category',
          title: 'Vì sao không thể tổ chức chung tại phòng họp lớn?',
          options: {
            a: 'Phòng họp chính đang được sơn sửa',
            b: 'Điều hòa trong phòng họp bị hỏng',
            c: 'Ban giám đốc cần dùng phòng để tiếp khách',
          },
        },
        {
          id: 'time',
          title: 'Phiên buổi chiều sẽ bắt đầu lúc mấy giờ?',
          options: {
            a: 'Thứ Tư lúc 10 giờ 30 sáng',
            b: 'Thứ Tư lúc 1 giờ 30 chiều',
            c: 'Thứ Năm lúc 1 giờ 30 chiều',
          },
        },
        {
          id: 'preparation',
          title: 'Người hướng dẫn cần chuẩn bị gì trước khi bắt đầu?',
          options: {
            a: 'Thẻ ra vào tòa nhà cho khách',
            b: 'Bài kiểm tra chuyên môn cuối khóa',
            c: 'Danh sách kiểm tra các công cụ cho tuần đầu',
          },
        },
      ],
    },
    answerKey: { purpose: 'b', category: 'a', time: 'b', preparation: 'c' },
    speakingPrompt:
      'Describe how you helped welcome someone new at school or work, or how you would organize a first-week onboarding session. Explain the key steps and why they matter. You may use a made-up example.',
    speakingTaskFocus:
      'For task, look for concrete onboarding or welcoming steps and why those steps help a newcomer.',
  },
  'quick-check-v6': {
    id: 'quick-check-v6',
    listening: {
      audio_path: '/audio/quick-check-listening-v6.wav',
      questions: [
        {
          id: 'purpose',
          title: 'Hai người đang bàn chủ yếu về việc gì?',
          options: {
            a: 'Ngừng hỗ trợ ứng dụng trên điện thoại',
            b: 'Chuyển lịch đào tạo sử dụng phần mềm mới',
            c: 'Dời lịch họp kiểm tra phát hành phần mềm hằng tuần',
          },
        },
        {
          id: 'category',
          title: 'Vì sao đội kỹ thuật cần thêm thời gian trước khi họp?',
          options: {
            a: 'Máy chủ thử nghiệm bị quá tải dung lượng',
            b: 'Nhóm kiểm thử phát hiện lỗi đăng nhập trên điện thoại',
            c: 'Khách hàng yêu cầu thêm tính năng thanh toán mới',
          },
        },
        {
          id: 'time',
          title: 'Buổi họp mới được ấn định vào lúc nào?',
          options: {
            a: 'Thứ Sáu lúc 4 giờ chiều',
            b: 'Thứ Năm lúc 4 giờ chiều',
            c: 'Thứ Sáu lúc 2 giờ chiều',
          },
        },
        {
          id: 'preparation',
          title: 'Các kỹ sư cần mang gì tới buổi họp?',
          options: {
            a: 'Tài liệu hướng dẫn cho người dùng cuối',
            b: 'Danh sách các lỗi ưu tiên cần sửa',
            c: 'Lịch trực hỗ trợ cuối tuần tới',
          },
        },
      ],
    },
    answerKey: { purpose: 'c', category: 'b', time: 'a', preparation: 'b' },
    speakingPrompt:
      'Tell a teammate about a technical issue or unexpected problem you discovered right before a deadline. Explain what went wrong, why you needed extra time, and what steps resolved it. You may use a made-up example.',
    speakingTaskFocus:
      'For task, look for what went wrong, why extra time was needed, and the steps taken to resolve it.',
  },
};

export const listeningBlueprint: LegacyListening = quickCheckForms['quick-check-v1'].listening;
export const speakingPrompt = quickCheckForms['quick-check-v1'].speakingPrompt;

export function getQuickCheckForm(blueprint?: string | null): QuickCheckForm {
  if (blueprint && blueprint in quickCheckForms) {
    return quickCheckForms[blueprint as QuickCheckBlueprint];
  }
  return quickCheckForms['quick-check-v1'];
}

export function pickRandomQuickCheckBlueprint(
  usageCounts: ReadonlyMap<QuickCheckBlueprint, number>,
  nextInt: (maxExclusive: number) => number = (max) => randomInt(max),
): QuickCheckBlueprint {
  const counts = quickCheckBlueprintIds.map((id) => usageCounts.get(id) ?? 0);
  const minCount = Math.min(...counts);
  const candidates = quickCheckBlueprintIds.filter((id) => (usageCounts.get(id) ?? 0) === minCount);
  const index = nextInt(candidates.length);
  return candidates[index] ?? candidates[0] ?? 'quick-check-v1';
}

const OPTION_PERMUTATIONS: readonly (readonly [OptionKey, OptionKey, OptionKey])[] = [
  ['a', 'b', 'c'],
  ['a', 'c', 'b'],
  ['b', 'a', 'c'],
  ['b', 'c', 'a'],
  ['c', 'a', 'b'],
  ['c', 'b', 'a'],
];

function questionPermutation(
  studentId: string,
  blueprint: QuickCheckBlueprint,
  questionId: QuestionId,
): readonly [OptionKey, OptionKey, OptionKey] {
  const digest = createHash('sha256').update(`${studentId}:${blueprint}:${questionId}`).digest();
  const idx = (digest[0] ?? 0) % OPTION_PERMUTATIONS.length;
  return OPTION_PERMUTATIONS[idx] ?? ['a', 'b', 'c'];
}

export function presentQuickCheckListening(
  blueprint: QuickCheckBlueprint,
  studentId?: string,
): LegacyListening {
  const form = getQuickCheckForm(blueprint);
  if (!studentId) return form.listening;
  return {
    audio_path: form.listening.audio_path,
    questions: form.listening.questions.map((question) => {
      const [srcA, srcB, srcC] = questionPermutation(studentId, form.id, question.id);
      return {
        id: question.id,
        title: question.title,
        options: {
          a: question.options[srcA],
          b: question.options[srcB],
          c: question.options[srcC],
        },
      };
    }),
  };
}

export function correctAnswersFor(
  blueprint: string | null = 'quick-check-v1',
  studentId?: string,
): Record<QuestionId, OptionKey> {
  const form = getQuickCheckForm(blueprint);
  if (!studentId) return { ...form.answerKey };
  const mapped: Partial<Record<QuestionId, OptionKey>> = {};
  const displayedKeys: readonly OptionKey[] = ['a', 'b', 'c'];
  for (const qid of ['purpose', 'category', 'time', 'preparation'] as const) {
    const targetOriginal = form.answerKey[qid];
    const perm = questionPermutation(studentId, form.id, qid);
    const pos = perm.indexOf(targetOriginal);
    mapped[qid] = displayedKeys[pos >= 0 ? pos : 0] ?? 'a';
  }
  return mapped as Record<QuestionId, OptionKey>;
}

export function scoreQuickListening(
  answers: ListeningAnswers,
  blueprint: QuickCheckBlueprint = 'quick-check-v1',
  studentId?: string,
): ListeningResult {
  const expected = correctAnswersFor(blueprint, studentId);
  return {
    gist:
      Number(answers.purpose === expected.purpose) + Number(answers.category === expected.category),
    details:
      Number(answers.time === expected.time) + Number(answers.preparation === expected.preparation),
  };
}

const judgment = z.strictObject({
  status: z.enum(['observed', 'needs_practice', 'insufficient']),
  quote: z.string().max(180),
});
const providerSpeaking = z.strictObject({
  transcript: z.string().max(2500),
  criteria: z.strictObject({ task: judgment, organization: judgment, intelligibility: judgment }),
});
export const quickSpeakingJsonSchema = z.toJSONSchema(providerSpeaking);

export function validateQuickSpeaking(raw: unknown): SpeakingResult['criteria'] | null {
  // The provider registry appends usage metadata for its shared transport.
  const result = providerSpeaking.extend({ usage: z.unknown().optional() }).safeParse(raw);
  if (!result.success) throw new AppError(422, 'AI_INVALID_OUTPUT');
  const { transcript, criteria } = result.data;
  for (const judgment of Object.values(criteria)) {
    const quote = judgment.quote.trim();
    if (
      judgment.status === 'insufficient'
        ? quote !== ''
        : quote.length < 3 || !transcript.includes(quote)
    ) {
      throw new AppError(422, 'AI_INVALID_OUTPUT');
    }
  }
  if (Object.values(criteria).every(({ status }) => status === 'insufficient')) return null;
  return speakingResult.shape.criteria.parse({
    task: criteria.task.status,
    organization: criteria.organization.status,
    intelligibility: criteria.intelligibility.status,
  });
}

export type QuickEvidence = {
  revision: number;
  listening: ListeningResult | null;
  speaking: SpeakingResult | null;
  diagnostic?: DeepDiagnosticResult | null;
  aiEvaluation?: AiEvaluationResult | null;
  pending?: boolean;
};

export function applyQuickEvidence(
  proposal: ConversationProposal,
  contextVersion: number,
  evidence: QuickEvidence,
): ConversationProposal {
  const speaking = evidence.speaking?.source === 'ai' ? evidence.speaking : null;
  if (evidence.aiEvaluation) {
    return applyAiPlacementEvidence(
      proposal,
      contextVersion,
      evidence.aiEvaluation,
      evidence.revision,
      speaking?.criteria ?? null,
    );
  }
  if (evidence.diagnostic) {
    return applyDeepEvidence(
      proposal,
      contextVersion,
      evidence.diagnostic,
      evidence.revision,
      speaking?.criteria ?? null,
    );
  }
  const mode: AssessmentMode = speaking
    ? 'listening_speaking'
    : evidence.listening
      ? 'listening'
      : 'context';
  let tip = '';
  if (evidence.listening && (evidence.listening.gist < 2 || evidence.listening.details < 2)) {
    tip =
      evidence.listening.gist < 2
        ? 'Phần Nghe cho thấy bạn có thể luyện thêm ý chính. Trước bài đầu, nghe lại đoạn hội thoại và tóm tắt mục đích cuộc nói chuyện bằng một câu.'
        : 'Phần Nghe cho thấy bạn có thể luyện thêm chi tiết. Nghe lại đoạn hội thoại và ghi giờ, ngày hoặc việc cần chuẩn bị trước khi làm bài đầu.';
  } else if (speaking?.criteria.task === 'needs_practice') {
    tip =
      'Từ phần Nói, bài đầu ưu tiên trả lời đúng trọng tâm. Bắt đầu bằng một câu trả lời trực tiếp trước khi thêm chi tiết.';
  } else if (speaking?.criteria.organization === 'needs_practice') {
    tip = 'Từ phần Nói, bài đầu hỗ trợ sắp xếp ý. Dùng khung ý chính → ví dụ → kết luận.';
  } else if (speaking?.criteria.intelligibility === 'needs_practice') {
    tip =
      'Từ phần Nói, bài đầu hỗ trợ độ dễ hiểu. Hãy chia câu thành cụm ngắn và ngắt nghỉ giữa các ý.';
  }
  const first = proposal.activities[0];
  return {
    ...proposal,
    ...(tip &&
      first && {
        reason: tip + ' ' + proposal.reason,
        activities: [
          { ...first, instruction: tip + ' ' + first.instruction },
          ...proposal.activities.slice(1),
        ],
      }),
    basis: { mode, context_version: contextVersion, assessment_revision: evidence.revision },
  };
}
