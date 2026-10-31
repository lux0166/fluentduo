import { InPageLink } from '@/components/live/in-page-link';
import { reviewSkillLabels } from './learning-review-model';
import type { AttentionCode, LearningReview } from './learning-review-model';

const labels: Record<AttentionCode, string> = {
  plan_not_published: 'Chưa có lộ trình được công bố',
  assessment_baseline_missing: 'Chưa có đánh giá đầu vào được công bố',
  assessment_comparison_missing: 'Chưa đủ hai lần đánh giá để so sánh',
  evidence_stale: 'Tiêu chí có bằng chứng cần được rà lại',
  overdue_assignments: 'Bài tập quá hạn chưa nộp',
  stages_overdue: 'Chặng chưa hoàn thành đã quá mốc',
  reviews_due: 'Bài ôn đã đến hạn',
  awaiting_review: 'Bài nộp đang chờ giáo viên chấm',
  criteria_ready: 'Tiêu chí sẵn sàng để mentor xem xét',
  skill_score_declined: 'Kỹ năng có điểm đánh giá nội bộ giảm',
};
function resourceLink(code: AttentionCode, id: string, mentor: boolean) {
  switch (code) {
    case 'overdue_assignments':
    case 'awaiting_review':
      return { href: `#assignment-${id}`, label: 'Xem bài tập' };
    case 'evidence_stale':
    case 'criteria_ready':
      return { href: `#criterion-${id}`, label: 'Xem tiêu chí' };
    case 'stages_overdue':
      return { href: `#stage-${id}`, label: 'Xem chặng học' };
    case 'reviews_due':
      return mentor
        ? { href: '#learning-errors', label: 'Xem sổ lỗi' }
        : { href: `#practice-${id}`, label: 'Đến bài luyện' };
    default:
      return null;
  }
}
export function LearningReviewAttention({
  review,
  mentor,
  linkPlanResources = true,
}: {
  review: LearningReview;
  mentor: boolean;
  linkPlanResources?: boolean;
}) {
  return (
    <section aria-label="Việc cần theo dõi" className="flex flex-col gap-3">
      <h3 className="font-semibold">Việc cần theo dõi</h3>
      {!review.attention.length ? (
        <p>Không có mục cần theo dõi theo dữ liệu hiện tại.</p>
      ) : (
        <ul className="divide-y divide-border">
          {review.attention.map((item) => (
            <li
              key={item.code}
              className="flex flex-col gap-2 py-3 first:pt-0"
              data-attention-code={item.code}
            >
              <p className="font-medium">
                {labels[item.code]}
                {item.code === 'plan_not_published' ||
                item.code === 'assessment_baseline_missing' ||
                item.code === 'assessment_comparison_missing'
                  ? ''
                  : `: ${item.count}`}
              </p>
              {item.code === 'criteria_ready' && (
                <p className="text-sm text-muted-foreground">
                  Mentor xem bằng chứng và quyết định xác nhận.
                </p>
              )}
              {item.code === 'awaiting_review' && (
                <p className="text-sm text-muted-foreground">
                  {mentor
                    ? 'Mở bài nộp để đánh giá.'
                    : 'Bạn đã nộp bài; đang chờ giáo viên đánh giá.'}
                </p>
              )}
              {item.code === 'overdue_assignments' && (
                <p className="text-sm text-muted-foreground">
                  {mentor
                    ? 'Xem bài quá hạn để trao đổi và thống nhất nhiệm vụ tiếp theo.'
                    : 'Bài đã hết hạn. Trao đổi với giáo viên về bước học tiếp theo.'}
                </p>
              )}
              {item.code === 'assessment_baseline_missing' && (
                <p className="text-sm text-muted-foreground">
                  Chưa có dữ liệu để kết luận mức tiến bộ.
                </p>
              )}
              {item.code === 'skill_score_declined' && (
                <ul className="space-y-1 text-sm">
                  {review.declinedSkills.map((skill) => (
                    <li key={skill.skill}>
                      {reviewSkillLabels[skill.skill]}: {skill.baseline} → {skill.latest} (
                      {skill.delta} điểm)
                    </li>
                  ))}
                </ul>
              )}
              {item.resourceIds.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {item.resourceIds.map((id, index) => {
                    const planResource = [
                      'evidence_stale',
                      'criteria_ready',
                      'stages_overdue',
                    ].includes(item.code);
                    const link =
                      planResource && !linkPlanResources
                        ? null
                        : resourceLink(item.code, id, mentor);
                    return link ? (
                      <InPageLink
                        className="text-sm text-primary underline underline-offset-4"
                        href={link.href}
                        key={id}
                      >
                        {link.label}
                        {item.resourceIds.length > 1 ? ` ${index + 1}` : ''}
                      </InPageLink>
                    ) : null;
                  })}
                </div>
              )}
              {!linkPlanResources &&
                ['evidence_stale', 'criteria_ready', 'stages_overdue'].includes(item.code) && (
                  <p className="text-sm text-muted-foreground">
                    Mục này thuộc lộ trình đã công bố. Bên dưới đang hiển thị phiên bản khác.
                  </p>
                )}
              {item.count > item.resourceIds.length && item.resourceIds.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Hiển thị {item.resourceIds.length}/{item.count} mục cần theo dõi.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
