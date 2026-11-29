import { useEffect, useMemo, useState } from 'react';
import { IconCheck, IconPencil } from '@tabler/icons-react';
import { useAction } from './api';
import type { Output } from './api';
import { errorMessage } from './copy';
import { Empty, Field, Notice } from './ui';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

type PracticeSession = Output<'/api/v1/ai-practice/sessions/{id}'>;
type PracticeAttempt = PracticeSession['attempts'][number];
type AttemptSubmitResponse = Output<'/api/v1/ai-practice/sessions/{id}/attempts', 'post', 201>;
type WritingFeedback = Extract<
  NonNullable<PracticeAttempt['ai_feedback_payload']>,
  { kind: 'writing_feedback' }
>;
type ErrorCategory = WritingFeedback['errors'][number]['category'];

const DIFFICULTY_LABELS: Record<PracticeSession['difficulty_band'], string> = {
  foundation: 'Nền tảng',
  core: 'Trọng tâm',
  stretch: 'Mở rộng',
};

const TASK_TYPE_LABELS: Record<
  'general_writing' | 'ielts_writing_task1' | 'ielts_writing_task2',
  string
> = {
  general_writing: 'Viết giao tiếp tổng quát',
  ielts_writing_task1: 'IELTS Writing Task 1',
  ielts_writing_task2: 'IELTS Writing Task 2',
};

const ERROR_CATEGORY_LABELS: Record<ErrorCategory, string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  comprehension: 'Hiểu nội dung',
  coherence: 'Mạch lạc & liên kết',
};

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function getLatestWritingEssay(attempts: readonly PracticeAttempt[]): string {
  for (let i = attempts.length - 1; i >= 0; i -= 1) {
    const sub = attempts[i]?.submission_payload;
    if (sub && 'essay_text' in sub) {
      return sub.essay_text;
    }
  }
  return '';
}

function formatDeltaBadge(
  delta: number | null,
  unitLabel: string,
): { text: string; tone: 'positive' | 'neutral' | 'negative' } | null {
  if (delta === null) return null;
  if (delta > 0) {
    return { text: `+${delta} ${unitLabel} so với lượt trước`, tone: 'positive' };
  }
  if (delta < 0) {
    return { text: `${delta} ${unitLabel} so với lượt trước`, tone: 'negative' };
  }
  return { text: `Giữ nguyên (${delta} ${unitLabel}) so với lượt trước`, tone: 'neutral' };
}

function renderHighlightedWriting(
  text: string,
  errors: WritingFeedback['errors'],
  appliedFixes: ReadonlyArray<{ quote: string; correction: string }>,
) {
  if (!text) {
    return <span className="text-muted-foreground">Chưa có nội dung bài viết.</span>;
  }
  const needles: Array<{ kind: 'err' | 'ok'; text: string; tip: string }> = [
    ...errors
      .filter((err) => Boolean(err.quote))
      .map((err) => ({ kind: 'err' as const, text: err.quote, tip: `Gợi ý: ${err.correction}` })),
    ...appliedFixes
      .filter((fix) => Boolean(fix.correction))
      .map((fix) => ({
        kind: 'ok' as const,
        text: fix.correction,
        tip: `Đã sửa từ "${fix.quote}"`,
      })),
  ];
  if (needles.length === 0) {
    return <span>{text}</span>;
  }
  const segments: Array<{ kind: 'text' | 'err' | 'ok'; text: string; tip?: string }> = [];
  let cursor = 0;
  while (cursor < text.length) {
    let bestIdx = -1;
    let bestItem: { kind: 'err' | 'ok'; text: string; tip: string } | undefined;
    for (const item of needles) {
      const idx = text.indexOf(item.text, cursor);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
        bestItem = item;
      }
    }
    if (bestIdx === -1 || !bestItem) {
      segments.push({ kind: 'text', text: text.slice(cursor) });
      break;
    }
    if (bestIdx > cursor) {
      segments.push({ kind: 'text', text: text.slice(cursor, bestIdx) });
    }
    segments.push({
      kind: bestItem.kind,
      text: bestItem.text,
      tip: bestItem.tip,
    });
    cursor = bestIdx + bestItem.text.length;
  }
  return (
    <>
      {segments.map((seg, idx) =>
        seg.kind === 'err' ? (
          <span key={idx} className="learner-err-span" title={seg.tip}>
            {seg.text}
          </span>
        ) : seg.kind === 'ok' ? (
          <span key={idx} className="learner-ok-span" title={seg.tip}>
            {seg.text}
          </span>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}

export function PracticeWritingWorkspace({
  session,
  onSessionUpdated,
}: {
  session: PracticeSession;
  onSessionUpdated: (next: PracticeSession) => void;
}) {
  const prompt = session.prompt_payload?.skill === 'writing' ? session.prompt_payload : null;
  const attempts = useMemo(
    () => [...session.attempts].sort((a, b) => a.attempt_number - b.attempt_number),
    [session.attempts],
  );
  const latestAttempt = attempts[attempts.length - 1];
  const [viewedAttemptNum, setViewedAttemptNum] = useState<number | null>(
    latestAttempt?.attempt_number ?? null,
  );
  const [essayText, setEssayText] = useState<string>(() => getLatestWritingEssay(attempts));
  const [editorView, setEditorView] = useState<'write' | 'inspect'>('write');
  const [appliedFixes, setAppliedFixes] = useState<Array<{ quote: string; correction: string }>>(
    [],
  );
  const [fixToast, setFixToast] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState('');
  const [pendingSubmittedAttempt, setPendingSubmittedAttempt] = useState<{
    id: string;
    attemptNumber: number;
  } | null>(null);

  const submitAction = useAction();
  const completeAction = useAction();

  useEffect(() => {
    setEssayText(getLatestWritingEssay(attempts));
    setEditorView('write');
    setAppliedFixes([]);
    setFixToast(null);
    setLocalNotice('');
    setPendingSubmittedAttempt(null);
    setViewedAttemptNum(latestAttempt?.attempt_number ?? null);
  }, [session.id]);

  useEffect(() => {
    if (latestAttempt) {
      setViewedAttemptNum(latestAttempt.attempt_number);
    }
  }, [latestAttempt?.id]);

  useEffect(() => {
    if (!pendingSubmittedAttempt) return;
    const tracked = attempts.find((att) => att.id === pendingSubmittedAttempt.id);
    if (!tracked) return;
    if (tracked.status === 'succeeded') {
      setLocalNotice(`Đã nhận phản hồi cho lượt ${pendingSubmittedAttempt.attemptNumber}/3.`);
      setPendingSubmittedAttempt(null);
    } else if (tracked.status === 'failed') {
      setViewedAttemptNum(pendingSubmittedAttempt.attemptNumber);
      setLocalNotice('');
      setPendingSubmittedAttempt(null);
    }
  }, [pendingSubmittedAttempt, attempts]);

  if (!prompt) {
    return (
      <Empty>
        {session.status === 'queued'
          ? 'Hệ thống đang chuẩn bị đề bài luyện viết…'
          : session.status === 'expired'
            ? 'Phiên luyện Viết này đã hết hạn (quá 7 ngày). Hãy tạo phiên mới để tiếp tục luyện tập.'
            : 'Không tìm thấy đề bài luyện viết cho phiên này.'}
      </Empty>
    );
  }

  const hasPendingAttempt = attempts.some(
    (att) => att.status === 'queued' || att.status === 'running',
  );
  const hasSucceededAttempt = attempts.some((att) => att.status === 'succeeded');
  const canSubmitAttempt =
    (session.status === 'ready' || session.status === 'in_progress') &&
    attempts.length < 3 &&
    !hasPendingAttempt;
  const canComplete = session.status === 'in_progress' && hasSucceededAttempt && !hasPendingAttempt;

  const viewedAttempt =
    attempts.find((a) => a.attempt_number === viewedAttemptNum) ?? latestAttempt;
  const viewedFeedback =
    viewedAttempt?.ai_feedback_payload?.kind === 'writing_feedback'
      ? viewedAttempt.ai_feedback_payload
      : null;

  const words = countWords(essayText);
  const inWordRange =
    words >= prompt.target_word_range.min && words <= prompt.target_word_range.max;

  const deltaBadge = viewedFeedback
    ? formatDeltaBadge(viewedFeedback.delta_from_previous, viewedFeedback.unit_label)
    : null;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = essayText.trim();
    if (!trimmed || !canSubmitAttempt || submitAction.busy) return;
    setLocalNotice('');
    setPendingSubmittedAttempt(null);
    void submitAction.run(
      async () => {
        const res = await submitAction.send<AttemptSubmitResponse>(
          `/ai-practice/sessions/${encodeURIComponent(session.id)}/attempts`,
          {
            method: 'POST',
            body: { essay_text: trimmed },
          },
          true,
        );
        onSessionUpdated(res.session);
        setViewedAttemptNum(res.attempt.attempt_number);
        if (res.attempt.status === 'queued' || res.attempt.status === 'running') {
          setPendingSubmittedAttempt({
            id: res.attempt.id,
            attemptNumber: res.attempt.attempt_number,
          });
        } else if (res.attempt.status === 'succeeded') {
          setPendingSubmittedAttempt(null);
          setLocalNotice(`Đã nhận phản hồi cho lượt ${res.attempt.attempt_number}/3.`);
        } else {
          setPendingSubmittedAttempt(null);
          setLocalNotice('');
        }
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleComplete() {
    if (!canComplete || completeAction.busy) return;
    setLocalNotice('');
    setPendingSubmittedAttempt(null);
    void completeAction.run(
      async () => {
        const updated = await completeAction.send<PracticeSession>(
          `/ai-practice/sessions/${encodeURIComponent(session.id)}/complete`,
          {
            method: 'POST',
            body: {},
          },
          true,
        );
        onSessionUpdated(updated);
        setLocalNotice('Đã hoàn thành phiên luyện Viết.');
      },
      (caught) => errorMessage(caught),
    );
  }

  return (
    <div className="practice-writing-layout" data-testid="practice-writing-workspace">
      <div className="practice-workspace-header">
        <div>
          <h3>{prompt.prompt_title}</h3>
          <p className="muted">
            Luyện Viết · {TASK_TYPE_LABELS[prompt.writing_task_type]} ·{' '}
            {DIFFICULTY_LABELS[prompt.difficulty_band]}
          </p>
        </div>
        <div className="practice-badge-row">
          <span className="pill">{session.resolved_rubric.title}</span>
          <span className="pill">Lượt {attempts.length}/3</span>
          {session.status === 'completed' && <span className="pill positive">Đã hoàn thành</span>}
        </div>
      </div>

      {fixToast && (
        <div className="fleet-mint-toast" role="status">
          <span>{fixToast}</span>
          <button type="button" className="fleet-pill-btn" onClick={() => setFixToast(null)}>
            Ẩn
          </button>
        </div>
      )}

      <div className="learner-fleet-canvas-grid">
        <div className="learner-canvas-span-7">
          {localNotice && <Notice>{localNotice}</Notice>}
          {submitAction.error && <Notice error>{submitAction.error}</Notice>}
          {completeAction.error && <Notice error>{completeAction.error}</Notice>}
          {hasPendingAttempt && (
            <Notice>
              AI đang chấm bài viết theo từng tiêu chí rubric. Kết quả sẽ hiển thị ngay khi hoàn
              tất.
            </Notice>
          )}
          {viewedAttempt?.status === 'failed' && (
            <Notice error>
              Lần chấm bài thứ {viewedAttempt.attempt_number} không thành công
              {viewedAttempt.error_code ? ` (${viewedAttempt.error_code})` : ''}.{' '}
              {canSubmitAttempt
                ? 'Bạn có thể thử nộp lại.'
                : hasPendingAttempt
                  ? 'Hệ thống đang xử lý lượt nộp khác.'
                  : attempts.length >= 3
                    ? 'Bạn đã dùng hết 3 lượt nộp trong phiên này. Hãy tạo phiên luyện mới để tiếp tục.'
                    : 'Phiên luyện Viết không còn nhận thêm lượt nộp. Hãy tạo phiên luyện mới nếu bạn muốn thử lại.'}
            </Notice>
          )}

          <div className="fleet-canvas-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm font-semibold text-foreground">
                {prompt.prompt_title} ({prompt.target_word_range.min} đến{' '}
                {prompt.target_word_range.max} từ)
              </strong>
              {viewedFeedback && (
                <div className="fleet-segmented" role="group" aria-label="Chế độ xem bài viết">
                  <button
                    type="button"
                    aria-pressed={editorView === 'write'}
                    className="fleet-segmented-btn"
                    onClick={() => setEditorView('write')}
                  >
                    Soạn thảo
                  </button>
                  <button
                    type="button"
                    aria-pressed={editorView === 'inspect'}
                    className="fleet-segmented-btn"
                    onClick={() => setEditorView('inspect')}
                  >
                    Soi lỗi ({viewedFeedback.errors.length})
                  </button>
                </div>
              )}
            </div>

            {prompt.checklist_hints.length > 0 && (
              <div className="flex flex-wrap gap-1.5" aria-label="Gợi ý kiểm tra nhanh">
                {prompt.checklist_hints.map((hint, idx) => (
                  <span key={idx} className="fleet-teal-pill font-medium">
                    {hint}
                  </span>
                ))}
              </div>
            )}

            <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
              {editorView === 'inspect' && viewedFeedback ? (
                <div
                  className="learner-folio rounded-2xl border border-border bg-[color:var(--learner-panel-bg)] p-4 whitespace-pre-wrap"
                  aria-label="Bản soi lỗi bài viết"
                >
                  {renderHighlightedWriting(essayText, viewedFeedback.errors, appliedFixes)}
                </div>
              ) : (
                <Field
                  id={`writing-essay-${session.id}`}
                  label="Bài viết của bạn"
                  help={`Mục tiêu độ dài: ${prompt.target_word_range.min}–${prompt.target_word_range.max} từ. Bạn có tối đa 3 lượt nộp để sửa bài và theo dõi tiến bộ.`}
                >
                  <Textarea
                    id={`writing-essay-${session.id}`}
                    className="practice-essay-textarea"
                    value={essayText}
                    onChange={(event) => setEssayText(event.target.value)}
                    disabled={!canSubmitAttempt || submitAction.busy}
                    rows={8}
                  />
                </Field>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="form-actions flex flex-wrap gap-2">
                  {canSubmitAttempt ? (
                    <Button
                      type="submit"
                      variant="ghost"
                      className="learner-btn-yellow rounded-full border border-[color:var(--learner-highlight)] bg-[color:var(--learner-highlight)] font-bold text-[color:var(--learner-highlight-foreground)] hover:bg-[color:var(--learner-highlight)]/90 hover:text-[color:var(--learner-highlight-foreground)]"
                      disabled={!essayText.trim() || submitAction.busy}
                    >
                      <IconPencil data-icon="inline-start" aria-hidden="true" />
                      <span>
                        {submitAction.busy
                          ? 'Đang gửi bài…'
                          : `Nộp bài Viết (lượt ${attempts.length + 1}/3)`}
                      </span>
                    </Button>
                  ) : !hasPendingAttempt ? (
                    <span className="muted">
                      {session.status === 'completed'
                        ? 'Phiên luyện Viết đã hoàn thành.'
                        : 'Bạn đã dùng hết 3 lượt nộp trong phiên này.'}
                    </span>
                  ) : null}

                  {latestAttempt &&
                    'essay_text' in latestAttempt.submission_payload &&
                    canSubmitAttempt && (
                      <Button
                        type="button"
                        variant="outline"
                        className="rounded-full"
                        onClick={() => {
                          const sub = latestAttempt.submission_payload;
                          if ('essay_text' in sub) {
                            setEssayText(sub.essay_text);
                          }
                        }}
                      >
                        Khôi phục bài lượt trước
                      </Button>
                    )}

                  {canComplete && (
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-full"
                      disabled={completeAction.busy}
                      onClick={handleComplete}
                    >
                      <IconCheck data-icon="inline-start" aria-hidden="true" />
                      <span>{completeAction.busy ? 'Đang hoàn tất…' : 'Hoàn thành phiên'}</span>
                    </Button>
                  )}
                </div>

                <span className={inWordRange ? 'fleet-teal-pill' : 'fleet-amber-pill'}>
                  Số từ hiện tại: {words} từ (gợi ý {prompt.target_word_range.min}–
                  {prompt.target_word_range.max} từ)
                </span>
              </div>
            </form>
          </div>
        </div>

        <div className="learner-canvas-span-5">
          {attempts.length > 0 && (
            <Tabs
              value={String(viewedAttempt?.attempt_number ?? '')}
              onValueChange={(value) => setViewedAttemptNum(Number(value))}
            >
              <TabsList className="practice-attempt-tabs" aria-label="Các lượt nộp bài Viết">
                {attempts.map((att) => (
                  <TabsTrigger
                    key={att.id}
                    value={String(att.attempt_number)}
                    className="practice-attempt-tab"
                  >
                    Lượt {att.attempt_number}
                    {att.status === 'queued' || att.status === 'running' ? ' (đang chấm…)' : ''}
                  </TabsTrigger>
                ))}
              </TabsList>
              {attempts.map((att) => (
                <TabsContent key={att.id} value={String(att.attempt_number)}>
                  {viewedFeedback && (
                    <section
                      className="fleet-canvas-card"
                      aria-label="Nhận xét bài viết theo rubric"
                    >
                      <div className="fleet-score-banner">
                        <span className="text-xs font-semibold">Điểm ước tính AI</span>
                        <strong className="text-xl font-bold tabular-nums">
                          {viewedFeedback.overall_score} / {viewedFeedback.scale_max}{' '}
                          {viewedFeedback.unit_label}
                        </strong>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                        <span>
                          ({viewedFeedback.score_percent}% · thang {viewedFeedback.scale_min}–
                          {viewedFeedback.scale_max})
                        </span>
                        {deltaBadge && (
                          <span className={`practice-delta-badge ${deltaBadge.tone}`}>
                            {deltaBadge.text}
                          </span>
                        )}
                      </div>
                      <p className="m-0 text-xs leading-relaxed text-foreground">
                        {viewedFeedback.overall_comment}
                      </p>

                      {viewedFeedback.errors.length > 0 && (
                        <div className="flex flex-col gap-2">
                          <h3 className="m-0 text-sm font-semibold text-foreground">
                            Lỗi cần chỉnh sửa ({viewedFeedback.errors.length})
                          </h3>
                          <ul className="practice-error-list">
                            {viewedFeedback.errors.map((err, idx) => {
                              const alreadyApplied = appliedFixes.some(
                                (f) => f.quote === err.quote && f.correction === err.correction,
                              );
                              const canQuickFix =
                                canSubmitAttempt &&
                                Boolean(err.quote) &&
                                essayText.includes(err.quote);
                              return (
                                <li
                                  key={idx}
                                  className="fleet-row-wrap flex flex-col gap-2 overflow-wrap-anywhere"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="fleet-err-chip">{err.quote}</span>
                                    {alreadyApplied ? (
                                      <span className="fleet-teal-pill">Đã sửa</span>
                                    ) : (
                                      canQuickFix && (
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          className="learner-btn-yellow rounded-full border border-[color:var(--learner-highlight)] bg-[color:var(--learner-highlight)] px-3.5 text-xs font-bold text-[color:var(--learner-highlight-foreground)] hover:bg-[color:var(--learner-highlight)]/90 hover:text-[color:var(--learner-highlight-foreground)]"
                                          onClick={() => {
                                            setEssayText((prev) =>
                                              prev.replace(err.quote, err.correction),
                                            );
                                            setAppliedFixes((prev) => [
                                              ...prev,
                                              { quote: err.quote, correction: err.correction },
                                            ]);
                                            setFixToast(
                                              `Đã áp dụng "${err.correction}" vào bài viết.`,
                                            );
                                            setEditorView('inspect');
                                          }}
                                        >
                                          Sửa ngay
                                        </Button>
                                      )
                                    )}
                                  </div>
                                  <div className="text-xs text-foreground">
                                    <strong>{err.correction}</strong>
                                    {' · '}
                                    <span className="text-muted-foreground">
                                      {ERROR_CATEGORY_LABELS[err.category]}: {err.explanation}
                                    </span>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      <ul className="ai-criteria-list" aria-label="Điểm theo từng tiêu chí rubric">
                        {viewedFeedback.criterion_scores.map((criterion) => {
                          const span = Math.max(
                            1,
                            viewedFeedback.scale_max - viewedFeedback.scale_min,
                          );
                          const pct = Math.max(
                            6,
                            Math.min(
                              100,
                              Math.round(
                                ((criterion.score - viewedFeedback.scale_min) / span) * 100,
                              ),
                            ),
                          );
                          return (
                            <li key={criterion.criterion_code} className="ai-criterion-card">
                              <div className="ai-criterion-top">
                                <strong>{criterion.title}</strong>
                                <span className="pill tabular-nums">
                                  {criterion.score} / {viewedFeedback.scale_max}{' '}
                                  {viewedFeedback.unit_label}
                                </span>
                              </div>
                              <div className="learner-bar-track" aria-hidden="true">
                                <div
                                  className="learner-bar-fill-teal"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <p style={{ margin: 0 }}>{criterion.rationale}</p>
                              <blockquote className="ai-quote">
                                <span className="ai-quote-label">Trích dẫn trong bài viết</span>“
                                {criterion.evidence_quote}”
                              </blockquote>
                            </li>
                          );
                        })}
                      </ul>

                      <div className="ai-points-grid">
                        <div className="ai-points-card">
                          <div className="practice-badge-row">
                            <IconCheck size={16} aria-hidden="true" />
                            <strong>Điểm làm tốt</strong>
                          </div>
                          <ul>
                            {viewedFeedback.strengths.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="ai-points-card">
                          <strong>Bước cải thiện tiếp theo</strong>
                          <ul>
                            {viewedFeedback.next_steps.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </section>
                  )}
                </TabsContent>
              ))}
            </Tabs>
          )}

          <section className="fleet-canvas-card" aria-label="Đề bài luyện viết">
            <strong className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Đề bài luyện viết
            </strong>
            <p className="m-0 text-xs leading-relaxed text-foreground">{prompt.prompt_text}</p>
            {prompt.chart_notes && (
              <div className="ai-privacy-note">
                <strong>Dữ liệu / Gợi ý biểu đồ</strong>
                <p style={{ margin: '4px 0 0' }}>{prompt.chart_notes}</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
