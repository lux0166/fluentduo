import { z } from 'zod';
import type { ModuleCurriculumDraft, RoadmapDraft } from './pce.types';

export const officeGoal = 'Xác nhận lịch họp đã thay đổi';
const skill = z.enum(['reading', 'speaking']);
type Skill = z.infer<typeof skill>;
export interface ClassroomEvidence {
  id: string;
  skill: Skill;
  phase: 'independent' | 'assisted' | 'transfer';
  completed: boolean | null;
  correct: number | null;
  total: number;
}
export function buildSkillProfile(evidence: readonly ClassroomEvidence[]) {
  function summarize(name: Skill) {
    const rows = evidence.filter((row) => row.skill === name);
    const independent = rows.filter((row) => row.phase === 'independent').at(-1);
    const transfer = rows.filter((row) => row.phase === 'transfer').at(-1);
    const valid = independent?.completed != null;
    const status = !valid
      ? 'unmeasured'
      : independent.completed === true
        ? transfer?.completed === false
          ? 'recheck'
          : 'demonstrated'
        : transfer?.completed === false
          ? 'needs_practice'
          : 'recheck';
    return {
      status,
      source: valid ? 'classroom' : 'none',
      independent: independent?.completed ?? null,
      transfer: transfer?.completed ?? null,
      evidence_ids: rows.filter((r) => r.completed !== null).map((r) => r.id),
    };
  }
  // Recognition questions never stand in for speech. Keep assisted trials separate.
  return { reading: summarize('reading'), speaking: summarize('speaking') };
}
export type SkillProfile = ReturnType<typeof buildSkillProfile>;
export type DecisionRef = {
  id: string;
  status: string;
  evidence_version: number;
  reviewer_id: string | null;
};
export function canPublish(decision: DecisionRef | null, revision: number) {
  return (
    decision !== null &&
    decision.status === 'confirmed' &&
    !!decision.reviewer_id &&
    decision.evidence_version === revision
  );
}
export const catalog = [
  {
    task_id: 'warm-up',
    material: 'Một thư mời họp và phiếu ghi ngày, giờ của người nghe.',
    skill: 'reading',
    title: 'Khởi động với một lời mời họp',
    activity: 'Đọc một lời mời họp mẫu và chỉ ra ngày, giờ. Sau đó nhắn lại lịch cho đồng nghiệp.',
    hint: 'Ghi nhận lượt tự làm trước khi gợi ý.',
    reason: 'Cần quan sát trực tiếp cả Đọc và Nói.',
  },
  {
    task_id: 'read-changes',
    material: 'Cặp email đổi lịch và bảng hai cột ghi lịch cũ, lịch mới.',
    skill: 'reading',
    title: 'Phân biệt lịch cũ và lịch mới',
    activity:
      'Đọc thông báo “The Monday briefing at 10 has moved to Thursday at 2 PM.” Gạch lịch cũ và ghi lại ngày, giờ mới.',
    hint: 'Cho học viên khoanh cụm moved to rồi thử lại bằng một thông báo mới.',
    reason: 'Lượt đọc độc lập bỏ sót thời điểm mới. Cần phân biệt thông tin đã bị thay thế.',
  },
  {
    task_id: 'recheck-speaking',
    material: 'Thẻ lịch mới và phiếu trống để người nghe ghi lại lời nhắn.',
    skill: 'speaking',
    title: 'Kiểm tra lại lời nhắn đổi lịch',
    activity: 'Nói lại lịch từ thẻ mới. Người nghe ghi ngày và giờ, sau đó hai người đối chiếu.',
    hint: 'Đổi người nghe hoặc kiểm tra âm thanh trước khi kết luận.',
    reason: 'Một lần truyền đạt chưa đủ để xác định nguyên nhân.',
  },
  {
    task_id: 'confirm-aloud',
    material: 'Thẻ đóng vai người gọi và người nghe kèm mẫu câu xác nhận.',
    skill: 'speaking',
    title: 'Luyện nói xác nhận lịch họp',
    activity:
      'Nói với đồng nghiệp rằng cuộc họp chuyển sang thứ Tư lúc 15 giờ. Yêu cầu họ nhắc lại và sửa chi tiết nếu cần.',
    hint: 'Luyện theo cặp với mẫu “Could you confirm…?” rồi bỏ mẫu ở lượt mới.',
    reason: 'Người nghe chưa nhận đúng ngày hoặc giờ trong hai lần truyền đạt.',
  },
  {
    task_id: 'conditional-schedule',
    material: 'Hai thẻ tình huống, một lịch chính và một lịch dự phòng nếu khách bận.',
    skill: 'speaking',
    title: 'Thương lượng lịch họp có điều kiện',
    activity:
      'Nếu khách không thể họp sáng thứ Hai, đề xuất chiều thứ Ba và xác nhận lại lịch cuối cùng bằng tiếng Anh.',
    hint: 'Thay đổi một điều kiện giữa cuộc trao đổi để kiểm tra khả năng vận dụng.',
    reason: 'Học viên đã đọc và truyền đạt đúng hai mốc bắt buộc.',
  },
  {
    task_id: 'recheck-reading',
    material: 'Chuỗi thông báo có một lịch bị hủy và một lịch thay thế.',
    skill: 'reading',
    title: 'Đối chiếu hai thông báo đổi lịch',
    activity: 'Đọc hai thông báo liên tiếp rồi chỉ ra ngày và giờ có hiệu lực cuối cùng.',
    hint: 'Dùng một tình huống mới để đối chiếu kết quả.',
    reason: 'Hai lượt đọc cho kết quả khác nhau.',
  },
] as const;
export const recommendationSchema = z.strictObject({
  task_id: z.enum([
    'warm-up',
    'read-changes',
    'recheck-speaking',
    'confirm-aloud',
    'conditional-schedule',
    'recheck-reading',
  ]),
  skill,
  title: z.string().min(2),
  material: z.string().min(2).optional(),
  activity: z.string().min(2),
  hint: z.string().min(2),
  reason: z.string().min(2),
  goal: z.string().min(1).max(120),
  success_criterion: z.string(),
  teacher_reason: z.string(),
  source: z.literal('rules'),
  evidence_ids: z.array(z.uuid()),
  ai_state: z.enum(['pending', 'available', 'partial', 'disagreement']),
});
export type Recommendation = z.infer<typeof recommendationSchema>;
export async function proposeNextTask(
  profile: SkillProfile,
  goal: string,
  options: readonly (typeof catalog)[number][],
): Promise<Recommendation> {
  const { reading: r, speaking: s } = profile;
  let taskId: Recommendation['task_id'];
  if (r.independent === null || s.independent === null) taskId = 'warm-up';
  else if (r.transfer !== null && r.transfer !== r.independent) taskId = 'recheck-reading';
  else if (!r.independent) taskId = 'read-changes';
  else if (s.status === 'needs_practice') taskId = 'confirm-aloud';
  else if (s.status === 'recheck') taskId = 'recheck-speaking';
  else taskId = 'conditional-schedule';
  const item = options.find((t) => t.task_id === taskId);
  if (!item) throw new RangeError('Unknown placement task');
  return recommendationSchema.parse({
    ...item,
    goal,
    source: 'rules',
    ai_state: 'pending',
    evidence_ids: [...r.evidence_ids, ...s.evidence_ids],
    teacher_reason:
      taskId === 'warm-up'
        ? 'Cần giáo viên quan sát hai kỹ năng.'
        : taskId === 'conditional-schedule'
          ? 'Ưu tiên giáo viên hướng dẫn thương lượng lịch, đổi phương án và xác nhận lại bằng tiếng Anh.'
          : item.skill === 'reading'
            ? 'Ưu tiên giáo viên có chuyên môn Đọc hiểu thông báo công sở.'
            : 'Ưu tiên giáo viên có chuyên môn Nói và xử lý tình huống công sở.',
    success_criterion:
      taskId === 'conditional-schedule'
        ? 'Chọn lịch đúng theo điều kiện và tự xác nhận ngày, giờ với người nghe.'
        : 'Tự xác nhận đúng ngày và giờ với một lịch mới, không dùng gợi ý.',
  });
}

export function personalizeRoadmap(roadmap: RoadmapDraft, rec: Recommendation) {
  const first = roadmap.module_outlines[0];
  if (first) {
    first.title = rec.title;
    first.focus_skills = [rec.skill];
    first.learning_objectives = [rec.goal, rec.success_criterion];
    first.topics = [rec.task_id];
    const milestone = roadmap.milestones.find((m) => m.module_index === first.module_index);
    if (milestone) {
      milestone.title = rec.title;
      milestone.key_outcome = rec.success_criterion;
      milestone.focus_skills = [rec.skill];
    }
  }
}
export function personalizeModule(draft: ModuleCurriculumDraft, rec: Recommendation) {
  const lesson = draft.lessons[0];
  if (!lesson) throw new RangeError('Missing placement lesson');
  draft.title = rec.title;
  draft.summary = rec.goal + ' – ' + rec.reason;
  draft.focus_skills = [rec.skill];
  draft.topics = [rec.task_id, ...draft.topics.slice(0, 15)];
  draft.learning_objectives = [
    (rec.skill === 'reading' ? 'Đọc hiểu' : 'Nói') + ' – ' + rec.title,
    rec.success_criterion,
  ];
  lesson.title = rec.title;
  lesson.focus_skills = [rec.skill];
  lesson.learning_objectives = draft.learning_objectives;
  lesson.core_tasks = [
    rec.activity,
    ...(rec.material ? [rec.material] : []),
    ...lesson.core_tasks,
  ].slice(0, 8);
  lesson.wrap_up = rec.success_criterion;
}
