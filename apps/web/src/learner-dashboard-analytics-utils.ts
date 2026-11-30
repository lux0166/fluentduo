import { skillNames, type Skill } from './assessment-data';

export interface SkillMixSlice {
  skill: Skill;
  label: string;
  count: number;
  percent: number;
}

export interface SankeyFlow {
  id: string;
  sourceKind: 'assignments' | 'fsrs' | 'gaps';
  sourceLabel: string;
  targetSkill: Skill;
  targetLabel: string;
  count: number;
  percent: number;
  href: string;
}

export interface DashboardInsightCard {
  id: string;
  severity: 'highlight' | 'warning' | 'info';
  title: string;
  metric: string;
  detail: string;
  actionLabel: string;
  to: string;
}

const SKILL_ORDER: readonly Skill[] = ['listening', 'speaking', 'reading', 'writing'];

function appendEnrollment(path: string, enrollmentId: string, extra?: string): string {
  const qs = [`ho-so=${encodeURIComponent(enrollmentId)}`];
  if (extra) qs.push(extra);
  return `${path}${path.includes('?') ? '&' : '?'}${qs.join('&')}`;
}

export function buildSkillMix(
  items: ReadonlyArray<{ skill: Skill | null | undefined }>,
): SkillMixSlice[] {
  const counts = new Map<Skill, number>();
  for (const item of items) {
    if (!item.skill || !SKILL_ORDER.includes(item.skill)) continue;
    counts.set(item.skill, (counts.get(item.skill) ?? 0) + 1);
  }
  const active = SKILL_ORDER.filter((skill) => (counts.get(skill) ?? 0) > 0);
  const total = active.reduce((sum, skill) => sum + (counts.get(skill) ?? 0), 0);
  if (total === 0) return [];

  const slices = active.map((skill) => {
    const count = counts.get(skill) ?? 0;
    return {
      skill,
      label: skillNames[skill],
      count,
      percent: Math.round((count / total) * 100),
    };
  });

  const sumPct = slices.reduce((sum, row) => sum + row.percent, 0);
  if (sumPct !== 100 && slices.length > 0) {
    const last = slices[slices.length - 1];
    if (last) {
      last.percent = Math.max(1, last.percent + (100 - sumPct));
    }
  }
  return slices;
}

export function buildInsightSankey(input: {
  enrollmentId: string;
  overdueTasks: number;
  dueReviewCount: number;
  skills: ReadonlyArray<{ skill: Skill; gap: number; taskCount: number }>;
}): { totalIssues: number; flows: SankeyFlow[]; cards: DashboardInsightCard[] } {
  const rawFlows: Array<Omit<SankeyFlow, 'percent'>> = [];

  const orderedByGap = [...input.skills].sort((a, b) => b.gap - a.gap || b.taskCount - a.taskCount);
  const primarySkill: Skill = orderedByGap[0]?.skill ?? 'speaking';

  const taskSkills = input.skills.filter((row) => row.taskCount > 0);
  if (taskSkills.length > 0) {
    for (const row of taskSkills) {
      rawFlows.push({
        id: `flow-assignments-${row.skill}`,
        sourceKind: 'assignments',
        sourceLabel: 'Bài tập cần xử lý',
        targetSkill: row.skill,
        targetLabel: skillNames[row.skill],
        count: row.taskCount,
        href: appendEnrollment(
          '/student/bai-tap',
          input.enrollmentId,
          `ky-nang=${encodeURIComponent(row.skill)}`,
        ),
      });
    }
  } else if (input.overdueTasks > 0) {
    rawFlows.push({
      id: `flow-assignments-${primarySkill}`,
      sourceKind: 'assignments',
      sourceLabel: 'Bài tập cần xử lý',
      targetSkill: primarySkill,
      targetLabel: skillNames[primarySkill],
      count: input.overdueTasks,
      href: appendEnrollment('/student/bai-tap', input.enrollmentId),
    });
  }

  if (input.dueReviewCount > 0) {
    rawFlows.push({
      id: `flow-fsrs-${primarySkill}`,
      sourceKind: 'fsrs',
      sourceLabel: 'Thẻ FSRS đến hạn',
      targetSkill: primarySkill,
      targetLabel: skillNames[primarySkill],
      count: input.dueReviewCount,
      href: appendEnrollment('/student/on-tap', input.enrollmentId, 'den-han=1'),
    });
  }

  for (const row of input.skills) {
    if (row.gap <= 0) continue;
    rawFlows.push({
      id: `flow-gap-${row.skill}`,
      sourceKind: 'gaps',
      sourceLabel: 'Khoảng cách mục tiêu',
      targetSkill: row.skill,
      targetLabel: skillNames[row.skill],
      count: Math.max(1, Math.round(row.gap)),
      href: appendEnrollment(
        '/student/tu-luyen',
        input.enrollmentId,
        `ky-nang=${encodeURIComponent(row.skill)}`,
      ),
    });
  }

  const totalWeight = rawFlows.reduce((sum, flow) => sum + flow.count, 0);
  if (totalWeight === 0) {
    return { totalIssues: 0, flows: [], cards: [] };
  }

  const flows: SankeyFlow[] = rawFlows.map((flow) => ({
    ...flow,
    percent: Math.max(1, Math.round((flow.count / totalWeight) * 100)),
  }));

  const cards: DashboardInsightCard[] = [];

  if (input.overdueTasks > 0) {
    cards.push({
      id: 'insight-overdue',
      severity: 'warning',
      title: 'Bài tập quá hạn đang kéo chậm nhịp',
      metric: `${input.overdueTasks} bài`,
      detail: 'Hoàn thành các bài quá hạn trước để giáo viên chấm và mở khóa phản hồi tiếp theo.',
      actionLabel: 'Mở Bài tập',
      to: appendEnrollment('/student/bai-tap', input.enrollmentId),
    });
  }

  if (input.dueReviewCount > 0) {
    cards.push({
      id: 'insight-fsrs',
      severity: 'info',
      title: 'Thẻ ghi nhớ FSRS cần ôn trong hôm nay',
      metric: `${input.dueReviewCount} thẻ`,
      detail: 'Ôn đúng hạn theo lịch lặp lại ngắt quãng FSRS để củng cố từ vựng cho Nói/Viết.',
      actionLabel: 'Ôn tập ngay',
      to: appendEnrollment('/student/on-tap', input.enrollmentId, 'den-han=1'),
    });
  }

  const topGap = orderedByGap.find((row) => row.gap > 0);
  if (topGap) {
    cards.push({
      id: 'insight-gap',
      severity: 'highlight',
      title: `Ưu tiên kéo kỹ năng ${skillNames[topGap.skill]}`,
      metric: `Lệch ${topGap.gap.toFixed(1)}`,
      detail: `${skillNames[topGap.skill]} đang có khoảng cách lớn nhất so với mục tiêu lộ trình.`,
      actionLabel: `Luyện ${skillNames[topGap.skill]}`,
      to: appendEnrollment(
        '/student/tu-luyen',
        input.enrollmentId,
        `ky-nang=${encodeURIComponent(topGap.skill)}`,
      ),
    });
  }

  const totalPendingTasks = input.skills.reduce((sum, row) => sum + row.taskCount, 0);
  const gapSkillCount = input.skills.filter((row) => row.gap > 0).length;
  const totalIssues =
    Math.max(input.overdueTasks, totalPendingTasks) + input.dueReviewCount + gapSkillCount;

  return {
    totalIssues: Math.max(1, totalIssues),
    flows,
    cards: cards.slice(0, 3),
  };
}
