import { z } from 'zod';
import { AppError } from '../../shared/errors/app-error';
import { speakingResult } from './assessment.schemas';
import type {
  AssessmentMode,
  AssessmentOutput,
  ListeningAnswers,
  ListeningResult,
  SpeakingResult,
} from './assessment.schemas';
import type { ConversationProposal } from './first-conversation.schemas';

export const quickCheckVersion = 'quick-check-v1';
export const quickCheckRubric = 'quick-speaking-v1';
export const speakingPrompt =
  'Tell a coworker about a time a plan changed. Explain what changed, why it changed, and what you did next. You may use a made-up example.';
export const listeningBlueprint: AssessmentOutput['listening'] = {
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
};

export function scoreQuickListening(answers: ListeningAnswers): ListeningResult {
  return {
    gist: Number(answers.purpose === 'a') + Number(answers.category === 'b'),
    details: Number(answers.time === 'b') + Number(answers.preparation === 'b'),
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
  pending?: boolean;
};

export function applyQuickEvidence(
  proposal: ConversationProposal,
  contextVersion: number,
  evidence: QuickEvidence,
): ConversationProposal {
  const speaking = evidence.speaking?.source === 'ai' ? evidence.speaking : null;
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
