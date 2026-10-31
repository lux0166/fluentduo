import { list, nullableString, number, record, string } from '@/lib/http/response';

export const skillLabels = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};
export type Skill = keyof typeof skillLabels;
export const skills: Skill[] = ['listening', 'speaking', 'reading', 'writing'];
function parseSkill(value: unknown): Skill {
  for (const skill of skills) if (value === skill) return skill;
  throw new Error('Kỹ năng đánh giá không hợp lệ.');
}
export function parseAssessments(input: unknown) {
  return list(record(input)['items']).map((value) => {
    const row = record(value),
      status = string(row['status']);
    if (status !== 'draft' && status !== 'published')
      throw new Error('Trạng thái đánh giá không hợp lệ.');
    return {
      id: string(row['id']),
      version: number(row['version']),
      status,
      rubric: string(row['rubric_version']),
      date: string(row['assessed_at']),
      supersedesId: nullableString(row['supersedes_id']),
      correctionReason: nullableString(row['correction_reason']),
      comment: string(row['comment']),
      scores: list(row['scores']).map((entry) => {
        const score = record(entry);
        return {
          skill: parseSkill(score['skill']),
          score: number(score['score']),
          rationale: string(score['rationale']),
        };
      }),
    };
  });
}
export type Assessment = ReturnType<typeof parseAssessments>[number];
export function readScores(form: FormData) {
  return skills.flatMap((skill) => {
    const raw = form.get(`score_${skill}`);
    if (typeof raw !== 'string') throw new Error('Điểm kỹ năng không hợp lệ.');
    if (!raw.trim()) return [];
    const score = Number(raw);
    if (
      !Number.isFinite(score) ||
      score < 0 ||
      score > 100 ||
      Math.abs(score * 100 - Math.round(score * 100)) > 0.000001
    )
      throw new Error('Điểm cần từ 0 đến 100, tối đa hai chữ số thập phân.');
    const rationale = form.get(`rationale_${skill}`);
    if (typeof rationale !== 'string') throw new Error('Nhận xét kỹ năng không hợp lệ.');
    return [{ skill, score, rationale: rationale.trim() }];
  });
}
