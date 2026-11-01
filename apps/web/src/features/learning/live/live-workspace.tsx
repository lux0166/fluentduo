import { InPageLink } from '@/components/live/in-page-link';
import { useEffect, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CriteriaPanel } from './criteria-panel';
import { RecommendationsPanel } from './recommendations-panel';
import { PracticePanel } from './practice-panel';
import { AssignmentPanel } from './assignment-panel';
import { ContentForm, LearnerErrorForm, ObservationForm } from './mentor-forms';
import { PlanEditor, StageProgressPanel } from './plan-editor';
import { ProgressPanel, LearningHistoryPanel } from './evidence-views/public';
import { ManualAssignmentForm, AssessmentManager } from './teacher-actions/public';
import { LearningReviewPanel } from './learning-review-panel';
import { ImprovementPanel } from './improvement/public';
import { ActionForm } from '@/components/live/action-form';
import {
  localTime,
  parseContent,
  parseErrors,
  parseToday,
  parseWorkspace,
  reasonLabels,
  stateLabels,
} from './live-model';
import { useLiveData } from '@/lib/http/use-api-data';
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';
const parseHistory = (input: unknown) => {
  if (!Array.isArray(input)) throw new Error('Lịch sử không hợp lệ.');
  return input.map((value) => {
    if (typeof value !== 'object' || value === null) throw new Error('Lịch sử không hợp lệ.');
    const row = value as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || typeof row['goal'] !== 'string')
      throw new Error('Lịch sử không hợp lệ.');
    return { id: row['id'], goal: row['goal'] };
  });
};

export function LiveWorkspace({
  enrollmentId,
  mentor,
  student,
  staffRead = mentor,
}: {
  enrollmentId: string;
  mentor: boolean;
  student: boolean;
  staffRead?: boolean;
}) {
  const [revision, setRevision] = useState(0),
    [contentRevision, setContentRevision] = useState(0),
    [improvementRevision, setImprovementRevision] = useState(0),
    [budget, setBudget] = useState(15),
    [historyId, setHistoryId] = useState('');
  const reload = () => {
    setRevision((value) => value + 1);
  };
  const reloadContent = () => {
    setContentRevision((value) => value + 1);
    reload();
  };
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusedEnrollment = useRef<string | null>(null);
  const draftScope = useRef<HTMLDivElement>(null),
    confirmDiscard = useConfirmDiscard();
  const workspace = useLiveData(
    `/enrollments/${enrollmentId}/learning-workspace`,
    parseWorkspace,
    revision,
  );
  const today = useLiveData(
    student ? `/enrollments/${enrollmentId}/today-study-plan?budget_minutes=${budget}` : null,
    parseToday,
    revision,
  );
  const errors = useLiveData(
    `/enrollments/${enrollmentId}/learning-errors?limit=100`,
    parseErrors,
    revision,
    true,
  );
  const content = useLiveData(
    mentor ? '/learning-content?limit=100' : null,
    parseContent,
    contentRevision,
    true,
  );
  const history = useLiveData(
    `/enrollments/${enrollmentId}/learning-plans?status=retired`,
    parseHistory,
    revision,
  );
  const evidence = useLiveData(
    historyId
      ? `/enrollments/${enrollmentId}/goal-evidence?plan_id=${encodeURIComponent(historyId)}`
      : null,
    parseWorkspace,
    revision,
  );
  useEffect(() => {
    if (workspace.data && focusedEnrollment.current !== enrollmentId) {
      focusedEnrollment.current = enrollmentId;
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [workspace.data, enrollmentId]);
  if (workspace.loading && !workspace.data)
    return (
      <p role="status" className="py-8">
        Đang tải hồ sơ học tập…
      </p>
    );
  if (workspace.error && !workspace.data)
    return (
      <div className="flex flex-col items-start gap-3 py-8">
        <p role="alert" className="text-destructive">
          {workspace.error}
        </p>
        <Button onClick={reload}>Tải lại dữ liệu</Button>
      </div>
    );
  const data = workspace.data;
  if (!data) return null;
  return (
    <div ref={draftScope} className="flex flex-col gap-6">
      {workspace.error && (
        <p role="alert" className="text-destructive">
          {workspace.error}
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-semibold">
            {mentor
              ? 'Theo dõi mục tiêu học tập'
              : staffRead
                ? 'Hồ sơ học tập'
                : 'Việc học của tôi'}
          </h1>
          <p className="mt-2 max-w-3xl whitespace-pre-wrap">
            {data.plan?.goal ?? 'Chưa có lộ trình được công bố.'}
          </p>
          {data.plan && (
            <p className="mt-1 text-sm text-muted-foreground">
              {stateLabels[data.plan.status] ?? data.plan.status}
            </p>
          )}
        </div>
        <Button
          variant="outline"
          onClick={() => confirmDiscard(reloadContent, draftScope.current, { retainDrafts: true })}
        >
          Tải lại
        </Button>
      </div>
      <nav aria-label="Mục trong hồ sơ" className="flex flex-wrap gap-4 border-b pb-4 text-sm">
        <InPageLink className="underline underline-offset-4" href="#learning-stages">
          Lộ trình
        </InPageLink>
        <InPageLink className="underline underline-offset-4" href="#learning-assignments">
          Bài tập
        </InPageLink>
        <InPageLink className="underline underline-offset-4" href="#learning-errors">
          Sổ lỗi
        </InPageLink>
        <InPageLink className="underline underline-offset-4" href="#skill-progress">
          Tiến bộ
        </InPageLink>
        <InPageLink className="underline underline-offset-4" href="#learning-improvements">
          Cải thiện
        </InPageLink>
        {staffRead && (
          <InPageLink className="underline underline-offset-4" href="#learning-timeline">
            Lịch sử
          </InPageLink>
        )}
      </nav>
      <LearningReviewPanel
        enrollmentId={enrollmentId}
        mentor={mentor}
        revision={revision + improvementRevision}
        displayedPlanId={data.plan?.id ?? null}
      />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Tiêu chí và bằng chứng</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.criteria.some((c) => c.observations.length >= data.historyLimit) && (
            <p className="mb-3 text-sm text-muted-foreground">
              Mỗi tiêu chí hiển thị tối đa {data.historyLimit} quan sát gần nhất.
            </p>
          )}
          <CriteriaPanel criteria={data.criteria} mentor={mentor} reload={reload} />
        </CardContent>
      </Card>
      <ImprovementPanel
        workspace={data}
        mentor={mentor}
        revision={revision}
        content={content}
        reload={reload}
        onChange={(kind) => {
          if (kind === 'evidence') reload();
          else setImprovementRevision((value) => value + 1);
        }}
      />
      {student && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Hôm nay học gì?</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <label className="flex max-w-xs flex-col gap-1.5 text-sm font-medium">
              Thời lượng học
              <select
                className="min-h-11 rounded-lg border bg-background px-3"
                value={budget}
                onChange={(event) => setBudget(Number(event.target.value))}
              >
                {[5, 10, 15, 30, 45, 60].map((minutes) => (
                  <option value={minutes} key={minutes}>
                    {minutes} phút
                  </option>
                ))}
              </select>
            </label>
            {today.loading && <p role="status">Đang tải bài ôn…</p>}
            {today.error && <p role="alert">{today.error}</p>}
            {today.data && (
              <>
                <p className="text-sm text-muted-foreground">
                  Ước tính {today.data.used} phút
                  {today.data.deferred ? ` · ${today.data.deferred} bài chưa xếp được` : ''}
                </p>
                {!today.data.items.length && !today.data.assignments.length && (
                  <p>
                    {today.data.reason
                      ? (reasonLabels[today.data.reason] ?? today.data.reason)
                      : 'Chưa có bài ôn đến hạn.'}
                  </p>
                )}
                {today.data.items.map((item) => (
                  <article className="flex flex-col gap-3 rounded-xl border p-4" key={item.itemId}>
                    <h3 className="font-semibold">{item.title}</h3>
                    <p className="text-sm text-muted-foreground">
                      Ôn lỗi đến hạn · {item.minutes} phút ước tính
                    </p>
                    <InPageLink
                      className="self-start text-primary underline underline-offset-4"
                      href={`#practice-${item.itemId}`}
                    >
                      Đến bài luyện
                    </InPageLink>
                  </article>
                ))}
                {today.data.assignments.map((assignment) => (
                  <article
                    className="flex flex-col gap-3 rounded-xl border p-4"
                    key={assignment.assignmentId}
                  >
                    <h3 className="font-semibold">{assignment.title}</h3>
                    <p className="text-sm text-muted-foreground">
                      Bài tập theo mục tiêu · {assignment.minutes} phút ước tính · Hạn nộp:{' '}
                      {localTime(assignment.due)}
                    </p>
                    <InPageLink
                      className="self-start rounded-lg border px-3 py-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
                      href={`#assignment-${assignment.assignmentId}`}
                    >
                      Đi tới bài tập
                    </InPageLink>
                  </article>
                ))}
              </>
            )}
          </CardContent>
        </Card>
      )}
      <Card id="learning-assignments">
        <CardHeader>
          <CardTitle>
            <h2>Bài tập được giao</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {mentor && <ManualAssignmentForm enrollmentId={enrollmentId} reload={reload} />}
          <AssignmentPanel
            enrollmentId={enrollmentId}
            criteria={data.plan?.status === 'published' ? data.criteria : []}
            mentor={mentor}
            canSubmit={student}
            revision={revision + improvementRevision}
            onDone={reload}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Đề xuất học tập</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <RecommendationsPanel
            draftScope={draftScope}
            workspace={data}
            mentor={mentor}
            content={content}
            reload={reload}
          />
        </CardContent>
      </Card>
      <Card id="learning-errors">
        <CardHeader>
          <CardTitle>
            <h2>Sổ lỗi cá nhân</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {errors.loading && <p role="status">Đang tải sổ lỗi…</p>}
          {errors.error && <p role="alert">{errors.error}</p>}
          {errors.data?.length === 0 && <p>Chưa có lỗi được mentor ghi nhận.</p>}
          {errors.data?.map((item) => (
            <article key={item.id} className="flex flex-col gap-3 rounded-xl border p-4">
              <p className="whitespace-pre-wrap font-medium">{item.excerpt}</p>
              <p className="whitespace-pre-wrap">{item.correction}</p>
              <p className="text-sm text-muted-foreground">
                {item.sourceValid ? 'Nguồn còn hiệu lực' : 'Nguồn đã thay đổi, cần mentor rà lại'} ·{' '}
                {item.status === 'active' ? 'Đang luyện' : 'Đã lưu trữ'}
              </p>
              {item.status === 'active' && item.sourceValid && !mentor && (
                <PracticePanel itemId={item.itemId} canAnswer={student} onDone={reload} />
              )}
              {mentor && item.status === 'active' && (
                <ActionForm
                  label="Lưu trữ lỗi này"
                  onSuccess={reload}
                  action={(_, send) =>
                    send(
                      'PATCH',
                      `/learning-errors/${item.id}`,
                      { version: item.version, status: 'archived' },
                      true,
                    )
                  }
                >
                  <p className="text-sm text-muted-foreground">
                    Ngừng xếp ôn lỗi này; giữ kết quả trước đó.
                  </p>
                </ActionForm>
              )}
            </article>
          ))}
        </CardContent>
      </Card>
      {mentor && (
        <div className="flex flex-col gap-6">
          <PlanEditor workspace={data} reload={reload} draftScope={draftScope} />
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Đánh giá bốn kỹ năng</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <AssessmentManager enrollmentId={enrollmentId} revision={revision} reload={reload} />
            </CardContent>
          </Card>
          <ObservationForm workspace={data} reload={reload} revision={revision} />
          <ContentForm workspace={data} reload={reloadContent} content={content} />
          <LearnerErrorForm
            workspace={data}
            reload={reload}
            revision={revision}
            content={content}
          />
        </div>
      )}
      {data.plan && (
        <section id="learning-stages">
          <StageProgressPanel
            planId={data.plan.id}
            editable={mentor && data.plan.status === 'published'}
            revision={revision}
            onChanged={reload}
          />
        </section>
      )}
      <section id="skill-progress">
        <ProgressPanel enrollmentId={enrollmentId} revision={revision} />
      </section>
      {staffRead && (
        <section id="learning-timeline">
          <LearningHistoryPanel
            enrollmentId={enrollmentId}
            revision={revision + improvementRevision}
          />
        </section>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Lộ trình đã lưu</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {history.error && <p role="alert">{history.error}</p>}
          {history.data?.length === 0 && <p>Chưa có phiên bản lộ trình cũ.</p>}
          {history.data && history.data.length > 0 && (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Xem bằng chứng của phiên bản cũ
              <select
                className="min-h-11 rounded-lg border bg-background px-3"
                value={historyId}
                onChange={(event) => setHistoryId(event.target.value)}
              >
                <option value="">Chọn lộ trình</option>
                {history.data.map((plan) => (
                  <option value={plan.id} key={plan.id}>
                    {plan.goal}
                  </option>
                ))}
              </select>
            </label>
          )}
          {evidence.loading && <p role="status">Đang tải bằng chứng…</p>}
          {evidence.error && <p role="alert">{evidence.error}</p>}
          {evidence.data && (
            <CriteriaPanel criteria={evidence.data.criteria} mentor={false} reload={reload} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
