import { SKILLS } from './learning-policy';
import type { Skill, SkillScore } from './learning-policy';

export interface StarterPlanInput {
  rubricVersion: string;
  scaleMin: number;
  scaleMax: number;
  step: number;
  scores: readonly SkillScore[];
  comment: string;
  now: Date;
}

export interface StarterPlanItemDraft {
  skill: Skill;
  objective: string;
  target_score: number;
  target_date: string;
}

export interface StarterPlanDraft {
  goal: string;
  items: StarterPlanItemDraft[];
}

const SKILL_VIETNAMESE: Record<Skill, string> = {
  listening: 'Nghe hiểu',
  speaking: 'Nói phản xạ',
  reading: 'Đọc hiểu',
  writing: 'Viết mạch lạc',
};

const SKILL_PRACTICE_FOCUS: Record<Skill, string> = {
  listening: 'Nghe hiểu ý chính và ghi chú chi tiết theo ngữ cảnh thực tế.',
  speaking: 'Mở rộng câu trả lời có cấu trúc, cải thiện phát âm và độ trôi chảy.',
  reading: 'Đọc lướt tìm ý chính, suy luận từ vựng học thuật và ý ngầm.',
  writing: 'Lập dàn ý rõ ràng, kiểm soát ngữ pháp và liên kết đoạn văn.',
};

function alignToStep(value: number, min: number, max: number, step: number): number {
  const safeStep = step > 0 ? step : 1;
  const clamped = Math.min(max, Math.max(min, value));
  const steps = Math.round((clamped - min) / safeStep);
  const aligned = min + steps * safeStep;
  return Number(Math.min(max, Math.max(min, aligned)).toFixed(2));
}

function addDaysIso(base: Date, days: number): string {
  const next = new Date(base.getTime() + days * 86_400_000);
  return next.toISOString().slice(0, 10);
}

/** Builds an editable starter learning plan draft from a published assessment's skill scores. */
export function buildStarterPlanDraft(input: StarterPlanInput): StarterPlanDraft {
  const span = Math.max(1, input.scaleMax - input.scaleMin);
  const increment = Math.max(input.step, Number((span * 0.12).toFixed(2)));
  const sourceScores: SkillScore[] =
    input.scores.length > 0
      ? [...input.scores]
      : SKILLS.map((skill) => ({ skill, score: input.scaleMin, rationale: '' }));

  // Prioritize lower-scoring skills first so mentors review the biggest gaps at the top.
  sourceScores.sort(
    (a, b) => a.score - b.score || SKILLS.indexOf(a.skill) - SKILLS.indexOf(b.skill),
  );

  const items: StarterPlanItemDraft[] = sourceScores.map((entry, idx) => {
    const rawTarget = entry.score + increment;
    const targetScore = alignToStep(rawTarget, input.scaleMin, input.scaleMax, input.step);
    const focusNote = entry.rationale.trim() || SKILL_PRACTICE_FOCUS[entry.skill];
    const unitHint = input.rubricVersion.startsWith('ielts') ? 'band' : 'điểm';
    return {
      skill: entry.skill,
      objective:
        `${SKILL_VIETNAMESE[entry.skill]} (mục tiêu ${targetScore} ${unitHint}): ${focusNote}`.slice(
          0,
          2000,
        ),
      target_score: targetScore,
      target_date: addDaysIso(input.now, (idx + 1) * 14),
    };
  });

  const topSkills = items.map((item) => SKILL_VIETNAMESE[item.skill]).join(', ');
  const commentSuffix = input.comment.trim() ? ` Nhận xét đầu vào: ${input.comment.trim()}` : '';
  const goal =
    `Lộ trình khởi đầu theo thang ${input.rubricVersion}, ưu tiên: ${topSkills}.${commentSuffix}`.slice(
      0,
      2000,
    );

  return { goal, items };
}
