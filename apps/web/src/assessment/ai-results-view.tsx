import { useMemo, useState } from 'react';
import {
  IconArrowRight,
  IconCheck,
  IconChevronDown,
  IconMicrophone,
  IconRefresh,
  IconX,
} from '@tabler/icons-react';
import type { QuickCheckUpdate, QuickCheckView } from '../first-conversation-data';
import type { PceRoadmapResponse } from '../pce/pce-data';
import { StudentRoadmapContent } from '../pce/student-roadmap-view';
import { QuickCheckRecording } from '../quick-check-recording';
import { formatAiExamShortCode } from './ai-assessment-state';
import type { AiExamData } from './ai-assessment-workspace';

type Session = NonNullable<QuickCheckView['session']>;
type AiEvaluation = NonNullable<Session['ai_evaluation']>;
type ConsentMode = Extract<QuickCheckUpdate, { action: 'set_consent' }>['mode'];

const OPTION_LETTERS = { a: 'A', b: 'B', c: 'C', d: 'D' } as const;

const CEFR_BAND_NAMES: Record<AiEvaluation['indicative_band'], string> = {
  A1: 'Nền tảng sơ cấp',
  A2: 'Giao tiếp cơ bản',
  B1: 'Trung cấp ứng dụng',
  B2: 'Trung cao cấp độc lập',
  C1: 'Thành thạo chuyên sâu',
};

const CEFR_ROW_LABELS: Record<'A1_A2' | 'B1' | 'B2' | 'C1', string> = {
  A1_A2: 'A1–A2 (Nền tảng)',
  B1: 'B1 (Trung cấp)',
  B2: 'B2 (Trung cao cấp)',
  C1: 'C1 (Nâng cao)',
};

const WRITING_CRITERIA_LABELS: ReadonlyArray<{
  key: 'task_achievement' | 'coherence' | 'lexical_resource' | 'grammar_accuracy';
  label: string;
}> = [
  { key: 'task_achievement', label: 'Hoàn thành yêu cầu đề bài' },
  { key: 'coherence', label: 'Mạch lạc và liên kết ý' },
  { key: 'lexical_resource', label: 'Vốn từ vựng' },
  { key: 'grammar_accuracy', label: 'Độ chính xác ngữ pháp' },
];

const SPEAKING_SKILL_LABELS = {
  task: 'Trả lời đúng trọng tâm',
  organization: 'Sắp xếp ý',
  intelligibility: 'Độ dễ hiểu',
};

const SIGNAL_LABELS = {
  observed: 'Đạt yêu cầu trong mẫu',
  needs_practice: 'Cần luyện thêm',
  insufficient: 'Chưa đủ dữ liệu',
};

const SPEAKING_SKILL_TIPS = {
  task: 'Mở đầu bằng ý chính của tình huống, nêu lý do rõ ràng và kết lại bằng hành động tiếp theo.',
  organization: 'Trình bày theo ba ý: ý chính, ví dụ, kết luận.',
  intelligibility: 'Nói theo cụm ngắn và ngắt nghỉ giữa các ý.',
};

export function AiResultsView({
  view,
  exam,
  session,
  evaluation,
  roadmap = null,
  roadmapLoading = false,
  onRegenerateRoadmap,
  regeneratingRoadmap = false,
  regenerateError = null,
  onRetryGrading,
  retryingGrading = false,
  isEnrolled = false,
  busy,
  activeTab,
  onTabChange,
  onConsent,
  onUpload,
  onOpenProposal,
}: {
  view: QuickCheckView;
  exam: AiExamData;
  session: Session;
  evaluation: AiEvaluation;
  roadmap?: PceRoadmapResponse | null | undefined;
  roadmapLoading?: boolean | undefined;
  onRegenerateRoadmap?: (() => void) | undefined;
  regeneratingRoadmap?: boolean | undefined;
  regenerateError?: string | null | undefined;
  onRetryGrading?: (() => void) | undefined;
  retryingGrading?: boolean | undefined;
  isEnrolled?: boolean | undefined;
  busy: boolean;
  activeTab: 'overview' | 'review';
  onTabChange: (tab: 'overview' | 'review') => void;
  onConsent: (mode: ConsentMode | null) => void;
  onUpload: (blob: Blob, fingerprint: string) => void;
  onOpenProposal: () => void;
}) {
  const [reviewFilter, setReviewFilter] = useState<
    'all' | 'wrong' | 'grammar_vocab' | 'reading' | 'pragmatics'
  >('all');
  const [showTranslation, setShowTranslation] = useState(false);
  const [showDraft, setShowDraft] = useState(false);

  const shortCode = formatAiExamShortCode(evaluation.generation_id);
  const isAiLive = evaluation.provenance === 'ai_live';
  const isFallbackGrading = evaluation.provenance === 'objective_only_fallback';
  const framework = roadmap?.framework ?? null;
  const isRoadmapFallback = framework?.provenance === 'deterministic_fallback';

  const pending = session.speaking_status === 'queued' || session.speaking_status === 'grading';
  const grade = session.speaking_result;
  const speakingMode = view.speaking_mode;
  const speakingBadgeState = grade ? 'done' : pending ? 'pending' : 'idle';
  const speakingBadgeText = grade
    ? grade.source === 'fixture'
      ? 'Minh họa'
      : 'Đã chấm'
    : pending
      ? 'Đang chấm…'
      : 'Buổi 1–1';

  const wrongCount = useMemo(
    () => exam.questions.filter((q) => q.review && !q.review.is_correct).length,
    [exam.questions],
  );

  const filteredQuestions = useMemo(() => {
    if (reviewFilter === 'all') return exam.questions;
    if (reviewFilter === 'wrong')
      return exam.questions.filter((q) => q.review && !q.review.is_correct);
    return exam.questions.filter((q) => q.section === reviewFilter);
  }, [exam.questions, reviewFilter]);

  return (
    <div className="flex flex-col gap-4" data-testid="ai-results-view">
      <div className="aw-trf-tabs" role="tablist" aria-label="Chế độ xem phiếu kết quả">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          data-state={activeTab === 'overview' ? 'active' : 'inactive'}
          className="aw-trf-tab"
          onClick={() => onTabChange('overview')}
        >
          Phiếu điểm tổng quan
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'review'}
          data-state={activeTab === 'review' ? 'active' : 'inactive'}
          className="aw-trf-tab"
          onClick={() => onTabChange('review')}
        >
          Đáp án và giải thích ({exam.questions.length} câu)
        </button>
      </div>

      {activeTab === 'overview' ? (
        <div className="flex flex-col gap-4">
          <section className="aw-trf-header" aria-labelledby="ai-score-heading">
            <div className="aw-trf-band-wrap">
              <div className="aw-trf-band-box" data-testid="ai-indicative-band">
                <span className="aw-trf-band-code">{evaluation.indicative_band}</span>
                <span className="aw-trf-band-scale">CEFR</span>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <h2
                  id="ai-score-heading"
                  className="m-0 text-lg font-semibold text-[color:var(--aw-text)]"
                >
                  {CEFR_BAND_NAMES[evaluation.indicative_band]}
                </h2>
                <p className="m-0 text-xs text-[color:var(--aw-muted)]">
                  Mã đề #{shortCode} ({evaluation.theme_label})
                </p>
                <span
                  className="aw-trf-provenance"
                  data-state={isAiLive ? 'live' : isFallbackGrading ? 'fallback' : 'fixture'}
                  data-testid="ai-grading-provenance"
                >
                  {isAiLive
                    ? `Chấm trực tiếp (${evaluation.model})`
                    : isFallbackGrading
                      ? 'Tạm chấm trắc nghiệm (chờ chấm lại bài Viết)'
                      : 'Chế độ kiểm thử'}
                </span>
              </div>
            </div>

            <div className="aw-trf-kpis" aria-label="Điểm theo kỹ năng">
              <div className="aw-trf-kpi">
                <span className="aw-trf-kpi-label">Trắc nghiệm</span>
                <span className="aw-trf-kpi-value">
                  {evaluation.total_correct}/{evaluation.total_questions}
                </span>
                <span className="aw-trf-kpi-sub">{evaluation.total_percent}% đúng</span>
              </div>
              <div className="aw-trf-kpi">
                <span className="aw-trf-kpi-label">Bài Viết</span>
                <span className="aw-trf-kpi-value">
                  {evaluation.writing.status === 'scored' && evaluation.writing.score !== null
                    ? `${evaluation.writing.score}/100`
                    : '—'}
                </span>
                <span className="aw-trf-kpi-sub">
                  {evaluation.writing.status === 'scored'
                    ? `${evaluation.writing.cefr ?? evaluation.indicative_band}, ${evaluation.writing.word_count} từ`
                    : evaluation.writing.status === 'pending_ai_retry'
                      ? 'Chờ chấm lại'
                      : 'Chưa chấm'}
                </span>
              </div>
              <div className="aw-trf-kpi">
                <span className="aw-trf-kpi-label">Đọc hiểu</span>
                <span className="aw-trf-kpi-value">{evaluation.skill_scores.reading}%</span>
                <span className="aw-trf-kpi-sub">
                  Ngữ pháp {evaluation.skill_scores.grammar_vocab}%
                </span>
              </div>
            </div>
          </section>

          {isFallbackGrading && onRetryGrading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color:var(--aw-amber-border)] bg-[color:var(--aw-amber-soft)] px-4 py-3">
              <span className="text-xs font-medium text-[color:var(--aw-amber)]">
                Bài làm và bài viết đã được lưu. Chọn chấm lại để nhận điểm chi tiết 4 tiêu chí.
              </span>
              <button
                type="button"
                className="journey-button button-outline"
                disabled={busy || retryingGrading}
                onClick={onRetryGrading}
              >
                <IconRefresh size={14} stroke={1.8} aria-hidden="true" />
                <span>{retryingGrading ? 'Đang chấm lại…' : 'Chấm lại bài viết bằng AI'}</span>
              </button>
            </div>
          )}

          <div className="aw-trf-grid">
            <div className="flex flex-col gap-4">
              <section
                className="aw-trf-panel"
                aria-label="Nhận xét tổng quan"
                data-testid="ai-placement-overall-feedback"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="aw-trf-section-title">Nhận xét tổng quan</h3>
                  {isRoadmapFallback && onRegenerateRoadmap && (
                    <button
                      type="button"
                      className="aw-cbt-flag-btn"
                      disabled={regeneratingRoadmap}
                      onClick={onRegenerateRoadmap}
                    >
                      <IconRefresh size={13} stroke={1.8} aria-hidden="true" />
                      <span>
                        {regeneratingRoadmap ? 'Đang tạo lại lộ trình…' : 'Tạo lại lộ trình AI'}
                      </span>
                    </button>
                  )}
                </div>

                <p className="m-0 text-sm leading-relaxed text-[color:var(--aw-text)]">
                  {evaluation.overall_feedback_vi}
                </p>

                <div className="grid gap-3 border-t border-[color:var(--aw-border)] pt-3 sm:grid-cols-2">
                  {evaluation.strengths_vi.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold text-[color:var(--aw-success)]">
                        Điểm mạnh
                      </span>
                      <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-[color:var(--aw-text)]">
                        {evaluation.strengths_vi.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {evaluation.priority_gaps_vi.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold text-[color:var(--aw-coral)]">
                        Cần cải thiện
                      </span>
                      <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-[color:var(--aw-text)]">
                        {evaluation.priority_gaps_vi.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {regenerateError && (
                  <p className="m-0 text-xs font-medium text-[color:var(--aw-coral)]" role="alert">
                    {regenerateError}
                  </p>
                )}
              </section>

              <section className="aw-trf-panel" aria-label="Phân tích theo khung CEFR và từng phần">
                <div className="flex flex-col gap-2.5">
                  <h3 className="aw-trf-section-title">Độ chính xác theo tầng CEFR</h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    {evaluation.cefr_breakdown.map((row) => (
                      <div
                        key={row.band}
                        className="flex flex-col gap-1.5 rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3 py-2"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-medium text-[color:var(--aw-muted)]">
                            {CEFR_ROW_LABELS[row.band]}
                          </span>
                          <span className="shrink-0 text-xs font-semibold whitespace-nowrap text-[color:var(--aw-text)] tabular-nums">
                            {row.correct}/{row.total} ({row.percent}%)
                          </span>
                        </div>
                        <div className="aw-trf-bar-track" aria-hidden="true">
                          <div
                            className="aw-trf-bar-fill"
                            data-tone={
                              row.percent >= 70 ? 'strength' : row.percent >= 45 ? 'neutral' : 'gap'
                            }
                            style={{ width: `${row.percent}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2 border-t border-[color:var(--aw-border)] pt-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="aw-trf-section-title">Kết quả theo 3 phần trắc nghiệm</h3>
                    <button
                      type="button"
                      className="link-button text-xs font-medium"
                      onClick={() => onTabChange('review')}
                    >
                      Xem chi tiết 10 câu →
                    </button>
                  </div>
                  {evaluation.section_breakdown.map((sec) => {
                    const tone =
                      sec.percent >= 75 ? 'strength' : sec.percent >= 50 ? 'neutral' : 'gap';
                    return (
                      <button
                        key={sec.section}
                        type="button"
                        className="aw-part-bar-row aw-part-bar-btn"
                        onClick={() => {
                          setReviewFilter(sec.section);
                          onTabChange('review');
                        }}
                      >
                        <span className="text-left text-xs font-medium text-[color:var(--aw-text)]">
                          {sec.label}
                        </span>
                        <div className="aw-trf-bar-track" aria-hidden="true">
                          <div
                            className="aw-trf-bar-fill"
                            data-tone={tone}
                            style={{ width: `${sec.percent}%` }}
                          />
                        </div>
                        <span className="text-xs font-semibold text-[color:var(--aw-text)] tabular-nums">
                          {sec.correct}/{sec.total} ({sec.percent}%)
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="aw-trf-panel" aria-labelledby="ai-speaking-result">
                <div className="aw-result-score-header">
                  <div className="flex items-center gap-3">
                    <IconMicrophone
                      size={18}
                      stroke={1.8}
                      className="text-[color:var(--aw-muted)]"
                      aria-hidden="true"
                    />
                    <div className="flex flex-col">
                      <h3 id="ai-speaking-result" className="aw-trf-section-title">
                        Phần Nói (Tùy chọn)
                      </h3>
                      <span className="text-xs text-[color:var(--aw-muted)]" role="status">
                        {grade
                          ? grade.source === 'fixture'
                            ? 'Kết quả Nói minh họa.'
                            : 'Đã chấm phần Nói.'
                          : pending
                            ? 'Đang xử lý bản ghi…'
                            : session.speaking_status === 'failed'
                              ? 'Chưa chấm được bản ghi.'
                              : session.speaking_status === 'insufficient'
                                ? 'Bản ghi chưa đủ dữ liệu.'
                                : 'Có thể làm ngay hoặc đánh giá trong buổi 1–1.'}
                      </span>
                    </div>
                  </div>
                  <span className="aw-status-badge" data-state={speakingBadgeState}>
                    {speakingBadgeText}
                  </span>
                </div>

                {grade ? (
                  <dl className="aw-rubric-list">
                    {(['task', 'organization', 'intelligibility'] as const).map((criterion) => (
                      <div key={criterion} className="aw-rubric-row">
                        <div className="aw-metric-top">
                          <dt className="aw-metric-label">{SPEAKING_SKILL_LABELS[criterion]}</dt>
                          <dd className="aw-rubric-pill" data-signal={grade.criteria[criterion]}>
                            {SIGNAL_LABELS[grade.criteria[criterion]]}
                          </dd>
                        </div>
                        {grade.criteria[criterion] === 'needs_practice' && (
                          <p className="aw-metric-desc">{SPEAKING_SKILL_TIPS[criterion]}</p>
                        )}
                      </div>
                    ))}
                  </dl>
                ) : !pending && speakingMode !== 'unavailable' ? (
                  !session.consent_matches_mode ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-[color:var(--aw-muted)]">
                        {speakingMode === 'fixture'
                          ? 'Chế độ kiểm thử hiển thị.'
                          : 'Cần xác nhận đồng ý gửi bản ghi âm để chấm Nói.'}
                      </span>
                      <button
                        type="button"
                        className="journey-button button-outline"
                        disabled={busy}
                        onClick={() => onConsent(speakingMode)}
                      >
                        {speakingMode === 'fixture'
                          ? 'Đồng ý gửi bản ghi mẫu'
                          : 'Đồng ý gửi bản ghi'}
                      </button>
                    </div>
                  ) : session.can_upload ? (
                    <div className="flex flex-col gap-3 pt-1">
                      <blockquote className="aw-cbt-dialogue text-sm" lang="en">
                        {view.speaking_prompt}
                      </blockquote>
                      <QuickCheckRecording busy={busy} onUpload={onUpload} />
                    </div>
                  ) : (
                    <p className="m-0 text-xs text-[color:var(--aw-muted)]">Đã hết lượt gửi lại.</p>
                  )
                ) : null}

                {session.consent && (
                  <button
                    type="button"
                    className="link-button quick-check-fit text-xs"
                    disabled={busy}
                    onClick={() => onConsent(null)}
                  >
                    Rút lại đồng ý dùng bản ghi
                  </button>
                )}
              </section>
            </div>

            <section
              className="aw-trf-panel"
              aria-label="Chi tiết đánh giá bài Viết"
              data-testid="ai-writing-evaluation-card"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[color:var(--aw-border)] pb-3">
                <div className="flex flex-col gap-0.5">
                  <h3 className="aw-trf-section-title">Đánh giá bài Viết</h3>
                  <span className="text-xs text-[color:var(--aw-muted)]">
                    {exam.writing_task.title_vi}
                  </span>
                </div>
                {evaluation.writing.status === 'scored' && evaluation.writing.score !== null && (
                  <span
                    className="text-sm font-semibold text-[color:var(--aw-text)] tabular-nums"
                    data-testid="ai-writing-score-badge"
                  >
                    {evaluation.writing.score}/100 ·{' '}
                    {evaluation.writing.cefr ?? evaluation.indicative_band}
                  </span>
                )}
              </div>

              {evaluation.writing.status === 'scored' && evaluation.writing.criteria ? (
                <>
                  <div className="flex flex-col">
                    {WRITING_CRITERIA_LABELS.map(({ key, label }) => {
                      const criteriaObj = evaluation.writing.criteria;
                      if (!criteriaObj) return null;
                      const crit = criteriaObj[key];
                      const tone =
                        crit.score >= 75 ? 'strength' : crit.score >= 55 ? 'neutral' : 'gap';
                      return (
                        <div key={key} className="aw-trf-criterion">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-semibold text-[color:var(--aw-text)]">
                              {label}
                            </span>
                            <span className="text-xs font-semibold text-[color:var(--aw-text)] tabular-nums">
                              {crit.score}/100
                            </span>
                          </div>
                          <div className="aw-trf-bar-track" aria-hidden="true">
                            <div
                              className="aw-trf-bar-fill"
                              data-tone={tone}
                              style={{ width: `${crit.score}%` }}
                            />
                          </div>
                          <p className="m-0 text-xs leading-relaxed text-[color:var(--aw-muted)]">
                            {crit.note_vi}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <p className="m-0 rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3 py-2.5 text-xs leading-relaxed text-[color:var(--aw-text)]">
                    {evaluation.writing.feedback_vi}
                  </p>

                  {evaluation.writing.corrections.length > 0 && (
                    <div className="flex flex-col gap-2" data-testid="ai-writing-corrections">
                      <h4 className="m-0 text-xs font-semibold text-[color:var(--aw-text)]">
                        Sửa lỗi trực tiếp trên bài viết
                      </h4>
                      <div className="flex flex-col gap-2">
                        {evaluation.writing.corrections.map((item, idx) => (
                          <div key={`${item.original}-${idx}`} className="aw-ai-correction-item">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="aw-ai-correction-orig" lang="en">
                                {item.original}
                              </span>
                              <IconArrowRight
                                size={13}
                                stroke={1.8}
                                className="text-[color:var(--aw-muted)]"
                                aria-hidden="true"
                              />
                              <span className="aw-ai-correction-fixed" lang="en">
                                {item.improved}
                              </span>
                            </div>
                            <p className="m-0 text-xs leading-relaxed text-[color:var(--aw-muted)]">
                              {item.reason_vi}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col gap-3 rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3.5 py-3">
                  <p className="m-0 text-xs leading-relaxed text-[color:var(--aw-text)]">
                    {evaluation.writing.feedback_vi}
                  </p>
                  {evaluation.writing.status === 'pending_ai_retry' && onRetryGrading && (
                    <button
                      type="button"
                      className="journey-button button-outline quick-check-fit"
                      disabled={busy || retryingGrading}
                      onClick={onRetryGrading}
                    >
                      <IconRefresh size={14} stroke={1.8} aria-hidden="true" />
                      <span>
                        {retryingGrading ? 'Đang chấm lại…' : 'Chấm lại bài viết bằng AI'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {session.writing_draft.trim().length > 0 && (
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    className="aw-cbt-flag-btn quick-check-fit"
                    aria-expanded={showDraft}
                    onClick={() => setShowDraft((open) => !open)}
                  >
                    <span>Bài viết đã nộp ({evaluation.writing.word_count} từ)</span>
                    <IconChevronDown
                      size={14}
                      stroke={1.8}
                      className="aw-replay-chevron"
                      data-open={showDraft ? 'true' : 'false'}
                      aria-hidden="true"
                    />
                  </button>
                  {showDraft && (
                    <p
                      className="m-0 rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] p-3 text-xs leading-relaxed whitespace-pre-wrap text-[color:var(--aw-text)]"
                      lang="en"
                    >
                      {session.writing_draft}
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2 border-t border-[color:var(--aw-border)] pt-4">
                <div className="aw-result-cta-bar">
                  <button
                    type="button"
                    className="journey-button button-primary"
                    disabled={busy}
                    aria-busy={busy || undefined}
                    onClick={onOpenProposal}
                  >
                    <span>
                      {view.onboarding_step === 'completed'
                        ? isEnrolled
                          ? 'Về không gian học'
                          : 'Về đề xuất lộ trình'
                        : 'Xem lộ trình và nhận học thử'}
                    </span>
                    <span aria-hidden="true">→</span>
                  </button>
                  <button
                    type="button"
                    className="journey-button button-outline"
                    onClick={() => onTabChange('review')}
                  >
                    Xem đáp án 10 câu
                  </button>
                </div>
                <span className="text-xs text-[color:var(--aw-muted)]">
                  Kết quả sơ bộ này sẽ được giáo viên xác nhận lại trong buổi học 1–1.
                </span>
              </div>
            </section>
          </div>

          {roadmapLoading && !framework && (
            <div className="aw-trf-panel text-xs text-[color:var(--aw-muted)]" role="status">
              Đang tải lộ trình học Stage 1 theo kết quả bài thi…
            </div>
          )}
          {roadmap?.framework && <StudentRoadmapContent roadmap={roadmap} variant="assessment" />}
        </div>
      ) : (
        <div className="flex flex-col gap-4" data-testid="ai-review-workspace">
          <article className="aw-trf-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-[color:var(--aw-muted)]">
                  Bài đọc hiểu ({exam.reading_passage.label})
                </span>
                <h2 className="m-0 text-base font-semibold text-[color:var(--aw-text)]" lang="en">
                  {exam.reading_passage.heading}
                </h2>
              </div>
              {exam.reading_passage.translation_vi && (
                <button
                  type="button"
                  className="aw-cbt-flag-btn"
                  aria-expanded={showTranslation}
                  onClick={() => setShowTranslation((open) => !open)}
                >
                  <span>
                    {showTranslation ? 'Ẩn bản dịch tiếng Việt' : 'Hiện bản dịch tiếng Việt'}
                  </span>
                  <IconChevronDown
                    size={14}
                    stroke={1.8}
                    className="aw-replay-chevron"
                    data-open={showTranslation ? 'true' : 'false'}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>
            <p className="aw-cbt-passage-body" data-wide="true" lang="en">
              {exam.reading_passage.body}
            </p>
            {showTranslation && exam.reading_passage.translation_vi && (
              <div className="rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3.5 py-2.5 text-xs leading-relaxed text-[color:var(--aw-muted)]">
                <strong className="mb-1 block font-semibold text-[color:var(--aw-text)]">
                  Bản dịch tiếng Việt:
                </strong>
                {exam.reading_passage.translation_vi}
              </div>
            )}
          </article>

          <div className="aw-review-filter-bar" role="group" aria-label="Lọc câu hỏi xem lại">
            {(
              [
                { id: 'all', label: `Tất cả (${exam.questions.length})` },
                { id: 'wrong', label: `Câu sai (${wrongCount})` },
                { id: 'grammar_vocab', label: 'Part 1: Ngữ pháp' },
                { id: 'reading', label: 'Part 2: Đọc hiểu' },
                { id: 'pragmatics', label: 'Part 3: Giao tiếp' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="aw-review-filter-btn"
                data-active={reviewFilter === tab.id ? 'true' : undefined}
                onClick={() => setReviewFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3">
            {filteredQuestions.length === 0 ? (
              <div className="aw-trf-panel text-sm text-[color:var(--aw-muted)]">
                Không có câu sai trong phần này.
              </div>
            ) : (
              filteredQuestions.map((q) => {
                const review = q.review;
                const isCorrect = Boolean(review?.is_correct);
                return (
                  <article
                    key={q.id}
                    className="aw-trf-panel"
                    data-testid={`ai-review-item-${q.id}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[color:var(--aw-text)] tabular-nums">
                          Câu {q.order_index}
                        </span>
                        <span className="rounded border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-1.5 py-0.5 font-medium text-[color:var(--aw-muted)]">
                          {q.cefr}
                        </span>
                        <span className="text-[color:var(--aw-muted)]">
                          {q.section === 'grammar_vocab'
                            ? 'Ngữ pháp & Từ vựng'
                            : q.section === 'reading'
                              ? 'Đọc hiểu'
                              : 'Giao tiếp'}
                        </span>
                      </div>
                      {review && (
                        <span
                          className="aw-status-badge"
                          data-state={isCorrect ? 'done' : 'pending'}
                        >
                          {isCorrect ? (
                            <IconCheck size={13} stroke={2.2} aria-hidden="true" />
                          ) : (
                            <IconX size={13} stroke={2.2} aria-hidden="true" />
                          )}
                          <span>
                            {isCorrect ? 'Đúng' : review.user_answer ? 'Chưa đúng' : 'Bỏ trống'}
                          </span>
                        </span>
                      )}
                    </div>

                    {q.context_line && (
                      <blockquote className="aw-cbt-dialogue text-xs" lang="en">
                        {q.context_line}
                      </blockquote>
                    )}

                    <p className="m-0 text-sm font-semibold text-[color:var(--aw-text)]" lang="en">
                      {q.prompt}
                    </p>

                    <div className="grid gap-2 sm:grid-cols-2">
                      {q.options.map((opt) => {
                        const isRightOpt = review?.correct_answer === opt.key;
                        const isPickedOpt = review?.user_answer === opt.key;
                        const reviewTone = isRightOpt
                          ? 'correct'
                          : isPickedOpt
                            ? 'wrong'
                            : undefined;
                        return (
                          <div
                            key={opt.key}
                            className="aw-review-opt"
                            data-review={reviewTone}
                            data-correct={isRightOpt ? 'true' : undefined}
                            data-selected={isPickedOpt ? 'true' : undefined}
                            data-wrong={isPickedOpt && !isRightOpt ? 'true' : undefined}
                          >
                            <span className="flex min-w-0 flex-1 items-center gap-2.5" lang="en">
                              <span className="aw-opt-key" aria-hidden="true">
                                {OPTION_LETTERS[opt.key]}
                              </span>
                              <span className="min-w-0 flex-1">{opt.text}</span>
                            </span>
                            {isRightOpt && (
                              <span className="aw-review-choice-tag shrink-0" data-tone="correct">
                                Đáp án đúng
                              </span>
                            )}
                            {isPickedOpt && !isRightOpt && (
                              <span className="aw-review-choice-tag shrink-0" data-tone="wrong">
                                Bạn chọn
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {review?.explanation_vi && (
                      <div className="rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3 py-2 text-xs leading-relaxed text-[color:var(--aw-muted)]">
                        <strong className="font-semibold text-[color:var(--aw-text)]">
                          Giải thích:{' '}
                        </strong>
                        {review.explanation_vi}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>

          <div className="aw-result-cta-bar pt-1">
            <button
              type="button"
              className="journey-button button-outline"
              onClick={() => onTabChange('overview')}
            >
              ← Về phiếu điểm tổng quan
            </button>
            <button
              type="button"
              className="journey-button button-primary"
              disabled={busy}
              onClick={onOpenProposal}
            >
              <span>
                {view.onboarding_step === 'completed'
                  ? isEnrolled
                    ? 'Về không gian học'
                    : 'Về đề xuất lộ trình'
                  : 'Xem lộ trình và nhận học thử'}
              </span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
