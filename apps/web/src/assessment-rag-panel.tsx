import { useState } from 'react';
import { request, useAction, useLoad, type Output } from './api';
import { errorMessage } from './copy';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Notice } from './ui';

export type AssessmentRagView = Output<'/api/v1/lessons/{id}/assessment-rag'>;
type CriterionKey = 'task_achievement' | 'coherence' | 'lexical_resource' | 'grammar_accuracy';
type TaskId = 'task1' | 'task2';

const CRITERION_LABELS: Record<CriterionKey, string> = {
  task_achievement: 'Đáp ứng yêu cầu',
  coherence: 'Mạch lạc',
  lexical_resource: 'Từ vựng',
  grammar_accuracy: 'Ngữ pháp',
};

const STATUS_LABELS: Record<AssessmentRagView['status'], string> = {
  none: 'Chưa có lượt thử nghiệm',
  queued: 'Đang chờ chấm thử',
  running: 'Đang chạy chấm thử',
  complete: 'Hoàn tất (QA)',
  partial: 'Thiếu một phần dữ liệu',
  stale: 'Đã cũ hoặc thu hồi căn cứ',
  cancelled: 'Đã hủy',
  failed: 'Không thể hoàn tất',
};

export function AssessmentRagContent({
  view,
  feedbackControls,
}: {
  view: AssessmentRagView;
  feedbackControls?: React.ReactNode;
}) {
  return (
    <section
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-muted/20 p-4"
      aria-label="Đối chiếu căn cứ chấm thử nghiệm QA"
      data-testid="assessment-rag-qa-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="m-0 text-sm font-semibold text-foreground">
            Đối chiếu căn cứ chấm (QA thử nghiệm)
          </h4>
          <Badge variant="outline">{STATUS_LABELS[view.status]}</Badge>
          {view.arm && <Badge variant="secondary">{view.arm}</Badge>}
        </div>
        {view.manifest_hash && (
          <span className="text-xs text-muted-foreground tabular-nums">
            Phiên bản nguồn: {view.manifest_hash.slice(0, 10)}
          </span>
        )}
      </div>

      {view.slots.length > 0 && (
        <div className="flex flex-col gap-3">
          {view.slots.map((slot) => (
            <div
              key={slot.slot}
              className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
            >
              <div className="text-xs font-semibold text-foreground">
                Mô hình {slot.slot}: {slot.actual_model}
              </div>
              <div className="flex flex-col divide-y divide-border/70">
                {slot.ratings.map((item) => (
                  <div
                    key={`${slot.slot}-${item.task_id}-${item.criterion}`}
                    className="flex flex-col gap-2 py-2.5 first:pt-1 last:pb-0 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {item.task_id === 'task1' ? 'Bài 1' : 'Bài 2'} ·{' '}
                        {CRITERION_LABELS[item.criterion]}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold tabular-nums">
                          {item.score !== null ? `${item.score}/100` : 'Chưa chấm'}
                        </span>
                        {item.needs_review && <Badge variant="warning">Cần xem lại</Badge>}
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <span className="font-medium text-muted-foreground">Câu trong bài</span>
                        {item.quotes.length > 0 ? (
                          item.quotes.map((q, idx) => (
                            <p key={idx} className="m-0 text-foreground" lang="en">
                              “{q}”
                            </p>
                          ))
                        ) : (
                          <p className="m-0 text-muted-foreground">
                            {item.evidence_kind === 'missing_requirement'
                              ? 'Đã rà toàn văn: chưa thấy nội dung yêu cầu.'
                              : 'Chưa có câu trích hợp lệ.'}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col gap-1">
                        <span className="font-medium text-muted-foreground">Hướng dẫn chấm</span>
                        {item.guidance.length > 0 ? (
                          item.guidance.map((g) => (
                            <div key={g.chunk_id} className="text-foreground">
                              <span className="font-medium">
                                [{g.source_key} v{g.version}]
                              </span>{' '}
                              <span>{g.body}</span>
                            </div>
                          ))
                        ) : (
                          <p className="m-0 text-muted-foreground">Không có căn cứ hiệu lực.</p>
                        )}
                      </div>
                    </div>

                    <div className="text-muted-foreground">
                      <strong className="text-foreground">Lý do: </strong>
                      {item.reason}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {feedbackControls}
    </section>
  );
}

export function AssessmentRagPanel({ lessonId }: { lessonId: string }) {
  const { result, reload } = useLoad(`assessment-rag:${lessonId}`, (signal) =>
    request<AssessmentRagView>(`/lessons/${encodeURIComponent(lessonId)}/assessment-rag`, {
      signal,
    }),
  );
  const saveFeedback = useAction();
  const [taskId, setTaskId] = useState<TaskId>('task1');
  const [criterion, setCriterion] = useState<CriterionKey>('task_achievement');
  const [teacherScore, setTeacherScore] = useState('65');
  const [errorTag, setErrorTag] = useState('missing_time');
  const [rationale, setRationale] = useState('');
  const [expectedRevision, setExpectedRevision] = useState(0);
  const [savedNotice, setSavedNotice] = useState('');

  if (result.state === 'loading') {
    return (
      <section
        className="flex flex-col gap-2 border-t border-border pt-4"
        aria-label="Đối chiếu căn cứ RAG thử nghiệm"
      >
        <p className="m-0 text-xs text-muted-foreground">Đang tải dữ liệu đối chiếu QA…</p>
      </section>
    );
  }

  if (result.state === 'error') {
    return null;
  }

  const view = result.data;

  function handleSaveFeedback(event: React.FormEvent) {
    event.preventDefault();
    if (!view.comparison_key) return;
    const score = Number.parseInt(teacherScore, 10);
    if (!Number.isInteger(score) || score < 0 || score > 100) return;
    setSavedNotice('');
    void saveFeedback.run(
      async () => {
        const res = await saveFeedback.send<{ feedback_id: string; revision: number }>(
          `/lessons/${encodeURIComponent(lessonId)}/assessment-feedback`,
          {
            method: 'POST',
            body: {
              evidence_version: view.evidence_version,
              comparison_key: view.comparison_key,
              task_id: taskId,
              criterion,
              teacher_score: score,
              error_tag: errorTag.trim(),
              rationale: rationale.trim(),
              expected_revision: expectedRevision,
            },
          },
          true,
        );
        setExpectedRevision(res.revision);
        setRationale('');
        setSavedNotice(
          `Đã lưu nhận xét thử nghiệm (bản ${res.revision}). Không ảnh hưởng điểm chính.`,
        );
        reload();
      },
      (caught) => errorMessage(caught),
    );
  }

  const feedbackForm =
    view.decision_confirmed && view.comparison_key ? (
      <form
        onSubmit={handleSaveFeedback}
        className="flex flex-col gap-3 border-t border-border pt-3"
        data-testid="assessment-rag-feedback-form"
      >
        <span className="text-xs font-semibold text-foreground">
          Lưu nhận xét thử nghiệm (tách riêng khỏi nút xác nhận lộ trình)
        </span>
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs">
            <span>Bài</span>
            <select
              className="min-h-11 rounded-md border border-input bg-background px-2.5"
              value={taskId}
              onChange={(e) => setTaskId(e.target.value as TaskId)}
            >
              <option value="task1">Bài 1</option>
              <option value="task2">Bài 2</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span>Tiêu chí</span>
            <select
              className="min-h-11 rounded-md border border-input bg-background px-2.5"
              value={criterion}
              onChange={(e) => setCriterion(e.target.value as CriterionKey)}
            >
              {Object.entries(CRITERION_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span>Điểm giáo viên (0–100)</span>
            <input
              type="number"
              min={0}
              max={100}
              className="min-h-11 rounded-md border border-input bg-background px-2.5"
              value={teacherScore}
              onChange={(e) => setTeacherScore(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span>Mã lỗi</span>
            <input
              type="text"
              className="min-h-11 rounded-md border border-input bg-background px-2.5"
              value={errorTag}
              onChange={(e) => setErrorTag(e.target.value)}
            />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-xs">
          <span>Lý do điều chỉnh</span>
          <textarea
            rows={2}
            className="rounded-md border border-input bg-background p-2.5 text-sm"
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            placeholder="Nêu ngắn gọn yêu cầu bị thiếu hoặc lý do chấm..."
          />
        </label>
        {savedNotice && <Notice>{savedNotice}</Notice>}
        {saveFeedback.error && <Notice error>{saveFeedback.error}</Notice>}
        <div className="flex justify-end">
          <Button
            type="submit"
            variant="outline"
            size="sm"
            className="min-h-11"
            disabled={saveFeedback.busy || rationale.trim().length < 3}
          >
            {saveFeedback.busy ? 'Đang lưu…' : 'Lưu nhận xét thử nghiệm'}
          </Button>
        </div>
      </form>
    ) : null;

  return <AssessmentRagContent view={view} feedbackControls={feedbackForm} />;
}
