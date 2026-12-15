import { useSearchParams } from 'react-router';
import { ApiError, collectPages, request, useLoad } from './api';
import type { Enrollment, Output, Plan } from './api';
import type { Skill } from './assessment-data';
import type { VocabDeckKpiSource } from './learner-dashboard-analytics-utils';
import type { PlanGoalOption } from './practice-card-editor';
import { PracticeReviewDeck } from './practice-review-deck';
import './ai-practice.css';

type StudySummaryPayload = Output<'/api/v1/ai-practice/study-summary'> & {
  vocab_deck?: VocabDeckKpiSource;
};

function parseSkillFilter(value: string | null): Skill | '' {
  if (value === 'listening' || value === 'speaking' || value === 'reading' || value === 'writing') {
    return value;
  }
  return '';
}

function parseSourceFilter(
  value: string | null,
):
  | 'lesson_error'
  | 'lesson_takeaway'
  | 'ai_practice_error'
  | 'learner_saved'
  | 'teacher_pushed'
  | 'exam_error'
  | 'homework_error'
  | '' {
  if (
    value === 'lesson_error' ||
    value === 'lesson_takeaway' ||
    value === 'ai_practice_error' ||
    value === 'learner_saved' ||
    value === 'teacher_pushed' ||
    value === 'exam_error' ||
    value === 'homework_error'
  ) {
    return value;
  }
  return '';
}

export function LearnerReviewWorkspace({ enrollment }: { enrollment: Enrollment }) {
  const [searchParams] = useSearchParams();
  const initialSkill = parseSkillFilter(searchParams.get('ky-nang'));
  const initialSourceType = parseSourceFilter(searchParams.get('nguon'));
  const initialDueOnly = searchParams.get('den-han') === '1';
  const initialGoalId = searchParams.get('muc-tieu') ?? '';
  const initialDeckName = (searchParams.get('bo-the') ?? '').trim().slice(0, 80);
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

  const studySummaryLoad = useLoad<StudySummaryPayload | null>(
    `learner-review-summary:${enrollment.id}`,
    async (signal) => {
      try {
        return await request<StudySummaryPayload>(
          `/ai-practice/study-summary?enrollment_id=${encodeURIComponent(enrollment.id)}`,
          { signal },
        );
      } catch (caught) {
        if (signal.aborted) throw caught;
        return null;
      }
    },
    { retainOnReload: true },
  );

  const vocabDeck =
    studySummaryLoad.result.state === 'ready' ? studySummaryLoad.result.data?.vocab_deck : null;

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
      <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
        Ôn tập &amp; Sổ tay
      </h1>
      <PracticeReviewDeck
        enrollmentId={enrollment.id}
        initialSkill={initialSkill}
        initialSourceType={initialSourceType}
        initialDueOnly={initialDueOnly}
        initialGoalId={initialGoalId}
        initialDeckName={initialDeckName}
        initialViewMode={initialViewMode}
        planGoals={planGoals}
        vocabDeck={vocabDeck}
        onReviewed={studySummaryLoad.reload}
        canMutate={enrollment.status === 'active'}
      />
    </div>
  );
}
