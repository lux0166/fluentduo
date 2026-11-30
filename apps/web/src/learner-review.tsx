import { useSearchParams } from 'react-router';
import { ApiError, collectPages, useLoad } from './api';
import type { Enrollment, Plan } from './api';
import type { Skill } from './assessment-data';
import type { PlanGoalOption } from './practice-card-editor';
import { PracticeReviewDeck } from './practice-review-deck';
import './ai-practice.css';

function parseSkillFilter(value: string | null): Skill | '' {
  if (value === 'listening' || value === 'speaking' || value === 'reading' || value === 'writing') {
    return value;
  }
  return '';
}

export function LearnerReviewWorkspace({ enrollment }: { enrollment: Enrollment }) {
  const [searchParams] = useSearchParams();
  const initialSkill = parseSkillFilter(searchParams.get('ky-nang'));
  const initialDueOnly = searchParams.get('den-han') === '1';
  const initialGoalId = searchParams.get('muc-tieu') ?? '';
  const initialViewMode = searchParams.get('xem') === 'danh-sach' ? 'list' : 'focus';

  const plansLoad = useLoad(`learner-review-plans:${enrollment.id}`, async (signal) => {
    try {
      return await collectPages<Plan>(
        `/enrollments/${encodeURIComponent(enrollment.id)}/learning-plans`,
        { status: 'published' },
        signal,
      );
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 403)) {
        return [];
      }
      throw caught;
    }
  });

  const planGoals: PlanGoalOption[] =
    plansLoad.result.state === 'ready'
      ? plansLoad.result.data.flatMap((plan) =>
          plan.items.map((item) => ({
            id: item.id,
            sequence_no: item.sequence_no,
            skill: item.skill,
            objective: item.objective,
          })),
        )
      : [];

  return (
    <div className="flex flex-col gap-5 practice-shell">
      <h1 className="sr-only">Ôn tập FSRS</h1>
      <PracticeReviewDeck
        enrollmentId={enrollment.id}
        initialSkill={initialSkill}
        initialDueOnly={initialDueOnly}
        initialGoalId={initialGoalId}
        initialViewMode={initialViewMode}
        planGoals={planGoals}
        canMutate={enrollment.status === 'active'}
      />
    </div>
  );
}
