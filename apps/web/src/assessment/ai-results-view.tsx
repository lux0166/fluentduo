import { useMemo, useState } from 'react';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconBook2,
  IconChartBar,
  IconCheck,
  IconChevronDown,
  IconCircleCheckFilled,
  IconCircleDashed,
  IconFileCheck,
  IconMessageChatbot,
  IconMicrophone,
  IconPencil,
  IconRefresh,
  IconSparkles,
  IconX,
} from '@tabler/icons-react';
import { AiTypewriterText } from '../components/ai-typewriter-text';
import { AI_TUTOR_LABEL } from '../components/ai-typewriter-utils';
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

const CEFR_BAND_LABELS: Record<AiEvaluation['indicative_band'], string> = {
  A1: 'A1 · Nền tảng sơ cấp',
  A2: 'A2 · Giao tiếp cơ bản',
  B1: 'B1 · Trung cấp ứng dụng',
  B2: 'B2 · Trung cao cấp độc lập',
  C1: 'C1 · Thành thạo chuyên sâu',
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
  { key: 'coherence', label: 'Mạch lạc & liên kết ý' },
  { key: 'lexical_resource', label: 'Vốn từ vựng & cách diễn đạt' },
  { key: 'grammar_accuracy', label: 'Độ chính xác ngữ pháp' },
];

const SPEAKING_SKILL_LABELS = {
  task: 'Trả lời đúng trọng tâm',
  organization: 'Sắp xếp ý',
  intelligibility: 'Độ dễ hiểu',
};

const SIGNAL_LABELS = {
  observed: 'Thể hiện được trong mẫu',
  needs_practice: 'Nên luyện thêm',
  insufficient: 'Chưa đủ dữ liệu',
};

const SPEAKING_SKILL_TIPS = {
  task: 'Mở đầu bằng ý chính của tình huống, nêu lý do rõ ràng và kết lại bằng hành động tiếp theo.',
  organization: 'Thử nói theo ba ý: ý chính, ví dụ, kết luận.',
  intelligibility: 'Nói theo cụm ngắn và ngắt nghỉ giữa các ý.',
};

function ScoreRing({ value, max, label }: { value: number; max: number; label?: string }) {
  const radius = 23.5;
  const circumference = 2 * Math.PI * radius;
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const offset = circumference * (1 - ratio);
  const display = label ?? `${value}/${max}`;
  return (
    <div className="aw-score-ring" aria-label={`Đạt ${display}`}>
      <svg viewBox="0 0 56 56" width="56" height="56" aria-hidden="true">
        <circle className="aw-score-ring-track" cx="28" cy="28" r={radius} />
        <circle
          className="aw-score-ring-fill"
          cx="28"
          cy="28"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="aw-score-ring-label">{display}</span>
    </div>
  );
}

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
    <div className="flex flex-col gap-3" data-testid="ai-results-view">
      <div className="aw-deep-tabs-list" role="tablist" aria-label="Chế độ xem kết quả đánh giá AI">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          data-state={activeTab === 'overview' ? 'active' : 'inactive'}
          className="aw-deep-tabs-trigger inline-flex items-center gap-1.5"
          onClick={() => onTabChange('overview')}
        >
          <IconChartBar size={16} stroke={1.9} aria-hidden="true" />
          <span>Tổng quan &amp; Nhận xét AI</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'review'}
          data-state={activeTab === 'review' ? 'active' : 'inactive'}
          className="aw-deep-tabs-trigger inline-flex items-center gap-1.5"
          onClick={() => onTabChange('review')}
        >
          <IconFileCheck size={16} stroke={1.9} aria-hidden="true" />
          <span>Xem lại 10 câu &amp; Đáp án</span>
        </button>
      </div>

      {activeTab === 'overview' ? (
        <div className="flex flex-col gap-4">
          <div className="aw-overview-grid">
            <div className="aw-card aw-result-sheet">
              <section className="aw-overview-panel" aria-labelledby="ai-score-heading">
                <div className="flex flex-col gap-2 rounded-lg border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="aw-section-eyebrow">ĐÁNH GIÁ ĐẦU VÀO AI ĐỘC NHẤT</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="aw-band-badge" data-testid="ai-indicative-band">
                        CEFR {evaluation.indicative_band}
                      </span>
                      <span
                        className="aw-status-badge"
                        data-state={isAiLive ? 'done' : isFallbackGrading ? 'pending' : 'idle'}
                        data-testid="ai-grading-provenance"
                      >
                        {isAiLive ? (
                          <IconSparkles size={13} stroke={2} aria-hidden="true" />
                        ) : isFallbackGrading ? (
                          <IconAlertTriangle size={13} stroke={2} aria-hidden="true" />
                        ) : (
                          <IconCheck size={13} stroke={2} aria-hidden="true" />
                        )}
                        <span>
                          {isAiLive
                            ? `AI chấm trực tiếp · ${evaluation.model}`
                            : isFallbackGrading
                              ? 'Tạm chấm trắc nghiệm · AI bận'
                              : 'Chế độ kiểm thử'}
                        </span>
                      </span>
                    </div>
                  </div>
                  <h2
                    id="ai-score-heading"
                    className="text-base font-extrabold text-[color:var(--aw-text)] sm:text-lg"
                  >
                    {CEFR_BAND_LABELS[evaluation.indicative_band]}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--aw-muted)]">
                    <span className="aw-ai-code-pill">Mã đề #{shortCode}</span>
                    <span className="font-semibold text-[color:var(--aw-text)]">
                      Chủ đề riêng: {evaluation.theme_label}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-[color:var(--aw-muted)]">
                    Ước lượng sơ bộ từ đề AI sinh riêng · Giáo viên sẽ xác nhận lại trong buổi 1–1
                  </span>
                </div>

                {isFallbackGrading && onRetryGrading && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color:var(--aw-amber-border)] bg-[color:var(--aw-amber-soft)] px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-[color:var(--aw-amber)]">
                      Bài làm và bài viết của bạn đã được lưu an toàn. Bấm thử lại để nhận điểm AI
                      chi tiết 4 tiêu chí.
                    </span>
                    <button
                      type="button"
                      className="journey-button button-outline"
                      disabled={busy || retryingGrading}
                      onClick={onRetryGrading}
                    >
                      <IconRefresh size={14} stroke={2} aria-hidden="true" />
                      <span>
                        {retryingGrading ? 'Đang chấm lại bằng AI…' : 'Chấm lại bài viết bằng AI'}
                      </span>
                    </button>
                  </div>
                )}

                <div
                  data-testid="ai-placement-overall-feedback"
                  className="flex flex-col gap-2.5 rounded-lg border border-[color:var(--aw-border)] border-l-[3px] border-l-[color:var(--aw-coral)] bg-[color:var(--aw-surface)] px-3.5 py-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[color:var(--aw-text)]">
                      <IconMessageChatbot size={15} stroke={1.9} aria-hidden="true" />
                      <span>{AI_TUTOR_LABEL} · Nhận xét bài đánh giá</span>
                    </span>
                    {isRoadmapFallback && onRegenerateRoadmap && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--aw-border-strong)] bg-[color:var(--aw-surface)] px-2.5 py-1 text-xs font-semibold text-[color:var(--aw-text)] transition-colors hover:bg-[color:var(--aw-surface-subtle)] disabled:opacity-60"
                        disabled={regeneratingRoadmap}
                        onClick={onRegenerateRoadmap}
                      >
                        <IconRefresh size={13} stroke={1.9} aria-hidden="true" />
                        <span>
                          {regeneratingRoadmap ? 'Đang tạo lại lộ trình…' : 'Tạo lại lộ trình AI'}
                        </span>
                      </button>
                    )}
                  </div>
                  <AiTypewriterText
                    text={evaluation.overall_feedback_vi}
                    storageKey={`ai-placement-eval:${evaluation.generation_id}:${evaluation.provenance}:${evaluation.graded_at}`}
                    className="text-xs leading-relaxed text-[color:var(--aw-text)] sm:text-sm"
                  />
                  <div className="grid gap-2 pt-1 sm:grid-cols-2">
                    {evaluation.strengths_vi.length > 0 && (
                      <div className="rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-success-soft)] px-2.5 py-2">
                        <span className="text-[11px] font-bold tracking-wide text-[color:var(--aw-success)] uppercase">
                          Điểm mạnh nổi bật
                        </span>
                        <ul className="m-0 mt-1 flex list-disc flex-col gap-1 pl-4 text-xs text-[color:var(--aw-text)]">
                          {evaluation.strengths_vi.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {evaluation.priority_gaps_vi.length > 0 && (
                      <div className="rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-coral-soft)] px-2.5 py-2">
                        <span className="text-[11px] font-bold tracking-wide text-[color:var(--aw-coral)] uppercase">
                          Ưu tiên cải thiện
                        </span>
                        <ul className="m-0 mt-1 flex list-disc flex-col gap-1 pl-4 text-xs text-[color:var(--aw-text)]">
                          {evaluation.priority_gaps_vi.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  {regenerateError && (
                    <p
                      className="m-0 text-xs font-semibold text-[color:var(--aw-coral)]"
                      role="alert"
                    >
                      {regenerateError}
                    </p>
                  )}
                </div>

                <div className="aw-diagnostic-hero">
                  <div className="aw-diagnostic-stat">
                    <ScoreRing value={evaluation.total_correct} max={evaluation.total_questions} />
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-[color:var(--aw-text)]">
                        Trắc nghiệm
                      </span>
                      <span className="text-[11px] font-semibold text-[color:var(--aw-muted)] tabular-nums">
                        {evaluation.total_percent}% chính xác
                      </span>
                    </div>
                  </div>

                  <div className="aw-diagnostic-stat">
                    <ScoreRing
                      value={evaluation.writing.score ?? 0}
                      max={100}
                      label={
                        evaluation.writing.status === 'scored' && evaluation.writing.score !== null
                          ? `${evaluation.writing.score}`
                          : '—'
                      }
                    />
                    <div className="flex flex-col">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[color:var(--aw-text)]">
                        <IconPencil size={13} stroke={2} aria-hidden="true" />
                        <span>Viết (AI)</span>
                      </span>
                      <span className="text-[11px] font-semibold text-[color:var(--aw-muted)] tabular-nums">
                        {evaluation.writing.status === 'scored'
                          ? `${evaluation.writing.cefr ?? evaluation.indicative_band} · ${evaluation.writing.word_count} từ`
                          : evaluation.writing.status === 'pending_ai_retry'
                            ? 'Chờ chấm lại'
                            : 'Chưa chấm'}
                      </span>
                    </div>
                  </div>

                  <div className="aw-diagnostic-stat">
                    <ScoreRing
                      value={evaluation.skill_scores.reading}
                      max={100}
                      label={`${evaluation.skill_scores.reading}%`}
                    />
                    <div className="flex flex-col">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[color:var(--aw-text)]">
                        <IconBook2 size={13} stroke={2} aria-hidden="true" />
                        <span>Đọc hiểu</span>
                      </span>
                      <span className="text-[11px] font-semibold text-[color:var(--aw-muted)] tabular-nums">
                        Văn bản gốc AI
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2 border-t border-[color:var(--aw-border)] pt-3">
                  <h3 className="text-xs font-bold tracking-wide text-[color:var(--aw-muted)] uppercase">
                    Độ chính xác theo tầng CEFR
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {evaluation.cefr_breakdown.map((row) => (
                      <div
                        key={row.band}
                        className="flex flex-col gap-1 rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-2.5 py-2"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[11px] font-bold text-[color:var(--aw-muted)]">
                            {CEFR_ROW_LABELS[row.band]}
                          </span>
                          <span className="shrink-0 text-xs font-extrabold whitespace-nowrap text-[color:var(--aw-text)] tabular-nums">
                            {row.correct}/{row.total} · {row.percent}%
                          </span>
                        </div>
                        <div className="aw-cefr-bar-track" aria-hidden="true">
                          <div
                            className="aw-cefr-bar-fill"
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

                <div className="flex flex-col gap-1.5 border-t border-[color:var(--aw-border)] pt-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-xs font-bold tracking-wide text-[color:var(--aw-muted)] uppercase">
                      Kết quả theo 3 phần trắc nghiệm
                    </h3>
                    <button
                      type="button"
                      className="link-button text-xs font-semibold"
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
                        <span className="text-left text-xs font-bold text-[color:var(--aw-text)]">
                          {sec.label}
                        </span>
                        <div className="aw-part-bar-track" aria-hidden="true">
                          <div
                            className="aw-part-bar-fill"
                            data-tone={tone}
                            style={{ width: `${sec.percent}%` }}
                          />
                        </div>
                        <span className="text-xs font-bold text-[color:var(--aw-text)] tabular-nums">
                          {sec.correct}/{sec.total} ({sec.percent}%)
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <hr className="aw-result-divider" />

              <section className="aw-overview-panel" aria-labelledby="ai-speaking-result">
                <div className="aw-result-score-header">
                  <div className="flex items-center gap-3">
                    <span
                      className="aw-speaking-avatar aw-speaking-avatar-sm"
                      data-state={speakingBadgeState}
                      aria-hidden="true"
                    >
                      <IconMicrophone size={17} stroke={1.85} />
                    </span>
                    <div className="flex flex-col">
                      <h2
                        id="ai-speaking-result"
                        className="text-sm font-bold text-[color:var(--aw-text)]"
                      >
                        Nói (Tùy chọn · Đề AI sinh riêng)
                      </h2>
                      <span
                        className="text-xs font-semibold text-[color:var(--aw-muted)]"
                        role="status"
                      >
                        {grade
                          ? grade.source === 'fixture'
                            ? 'Kết quả Nói minh họa.'
                            : 'Đã có kết quả phần Nói.'
                          : pending
                            ? 'Đang xử lý bản ghi…'
                            : session.speaking_status === 'failed'
                              ? 'Chưa chấm được bản ghi.'
                              : session.speaking_status === 'insufficient'
                                ? 'Bản ghi chưa đủ dữ liệu.'
                                : 'Có thể làm ngay hoặc xác nhận trong buổi 1–1.'}
                      </span>
                    </div>
                  </div>

                  <span className="aw-status-badge" data-state={speakingBadgeState}>
                    {grade ? (
                      <IconCircleCheckFilled size={14} aria-hidden="true" />
                    ) : (
                      <IconCircleDashed size={14} stroke={1.9} aria-hidden="true" />
                    )}
                    <span>{speakingBadgeText}</span>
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
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <span className="text-xs text-[color:var(--aw-muted)]">
                        {speakingMode === 'fixture'
                          ? 'Chế độ demo · chỉ minh họa hiển thị.'
                          : 'Cần đồng ý gửi bản ghi AI để chấm Nói.'}
                      </span>
                      <button
                        type="button"
                        className="journey-button button-outline"
                        disabled={busy}
                        onClick={() => onConsent(speakingMode)}
                      >
                        {speakingMode === 'fixture'
                          ? 'Đồng ý gửi bản ghi demo'
                          : 'Đồng ý gửi bản ghi cho AI'}
                      </button>
                    </div>
                  ) : session.can_upload ? (
                    <div className="flex flex-col gap-3 pt-1">
                      <blockquote className="quick-check-prompt rounded-lg text-sm" lang="en">
                        {view.speaking_prompt}
                      </blockquote>
                      <QuickCheckRecording busy={busy} onUpload={onUpload} />
                    </div>
                  ) : (
                    <p className="text-xs text-[color:var(--aw-muted)]">Đã hết lượt gửi lại.</p>
                  )
                ) : null}

                {session.consent && (
                  <button
                    type="button"
                    className="link-button quick-check-fit"
                    disabled={busy}
                    onClick={() => onConsent(null)}
                  >
                    Rút lại đồng ý dùng bản ghi
                  </button>
                )}
              </section>
            </div>

            <div
              className="aw-card flex flex-col justify-between gap-4"
              data-testid="ai-writing-evaluation-card"
            >
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="aw-section-eyebrow">CHẤM BÀI VIẾT TRỰC TIẾP BẰNG AI</span>
                    <h3 className="text-base font-extrabold text-[color:var(--aw-text)]">
                      {exam.writing_task.title_vi}
                    </h3>
                  </div>
                  {evaluation.writing.status === 'scored' && evaluation.writing.score !== null && (
                    <span className="aw-band-badge" data-testid="ai-writing-score-badge">
                      {evaluation.writing.score}/100 ·{' '}
                      {evaluation.writing.cefr ?? evaluation.indicative_band}
                    </span>
                  )}
                </div>

                {evaluation.writing.status === 'scored' && evaluation.writing.criteria ? (
                  <>
                    <div className="flex flex-col gap-2.5">
                      {WRITING_CRITERIA_LABELS.map(({ key, label }) => {
                        const criteriaObj = evaluation.writing.criteria;
                        if (!criteriaObj) return null;
                        const crit = criteriaObj[key];
                        const tone =
                          crit.score >= 75 ? 'strength' : crit.score >= 55 ? 'neutral' : 'gap';
                        return (
                          <div key={key} className="aw-ai-criterion-row">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-xs font-bold text-[color:var(--aw-text)]">
                                {label}
                              </span>
                              <span className="text-xs font-extrabold text-[color:var(--aw-text)] tabular-nums">
                                {crit.score}/100
                              </span>
                            </div>
                            <div className="aw-cefr-bar-track" aria-hidden="true">
                              <div
                                className="aw-cefr-bar-fill"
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

                    <div className="rounded-lg border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3 py-2.5 text-xs leading-relaxed text-[color:var(--aw-text)]">
                      {evaluation.writing.feedback_vi}
                    </div>

                    {evaluation.writing.corrections.length > 0 && (
                      <div className="flex flex-col gap-2" data-testid="ai-writing-corrections">
                        <h4 className="text-xs font-bold tracking-wide text-[color:var(--aw-muted)] uppercase">
                          Gợi ý sửa trực tiếp trên bài viết của bạn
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
                                  stroke={2}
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
                  <div className="flex flex-col gap-2.5 rounded-lg border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3.5 py-3">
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
                        <IconRefresh size={14} stroke={2} aria-hidden="true" />
                        <span>
                          {retryingGrading
                            ? 'Đang chấm lại bài viết…'
                            : 'Chấm lại bài viết bằng AI'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {session.writing_draft.trim().length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      className="aw-replay-chip quick-check-fit"
                      aria-expanded={showDraft}
                      onClick={() => setShowDraft((open) => !open)}
                    >
                      <span>Xem lại bài viết đã nộp ({evaluation.writing.word_count} từ)</span>
                      <IconChevronDown
                        size={14}
                        stroke={2}
                        className="aw-replay-chevron"
                        data-open={showDraft ? 'true' : 'false'}
                        aria-hidden="true"
                      />
                    </button>
                    {showDraft && (
                      <p
                        className="m-0 rounded-lg border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] p-3 text-xs leading-relaxed whitespace-pre-wrap text-[color:var(--aw-text)]"
                        lang="en"
                      >
                        {session.writing_draft}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2.5 border-t border-[color:var(--aw-border)] pt-3.5">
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
                          ? 'Cập nhật lộ trình & về không gian học'
                          : 'Cập nhật lộ trình & về đề xuất'
                        : 'Xem lộ trình & nhận học thử'}
                    </span>
                    <span aria-hidden="true">→</span>
                  </button>
                  <button
                    type="button"
                    className="journey-button button-outline"
                    onClick={() => onTabChange('review')}
                  >
                    Xem lại 10 câu &amp; Đáp án
                  </button>
                </div>
                <span className="text-xs text-[color:var(--aw-muted)]">
                  Đề đánh giá được AI tạo riêng cho bạn · Kỹ năng chưa làm không tính 0 điểm.
                </span>
              </div>
            </div>
          </div>

          {roadmapLoading && !framework && (
            <div
              className="aw-card text-xs font-semibold text-[color:var(--aw-muted)]"
              role="status"
            >
              Đang tải lộ trình học Stage 1 cá nhân hóa theo kết quả đánh giá AI…
            </div>
          )}
          {roadmap?.framework && <StudentRoadmapContent roadmap={roadmap} variant="assessment" />}
        </div>
      ) : (
        <div className="flex flex-col gap-3.5" data-testid="ai-review-workspace">
          <article className="aw-card flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="aw-section-eyebrow">
                  ĐOẠN ĐỌC HIỂU AI SINH RIÊNG · {exam.reading_passage.label}
                </span>
                <h2 className="text-base font-extrabold text-[color:var(--aw-text)]" lang="en">
                  {exam.reading_passage.heading}
                </h2>
              </div>
              {exam.reading_passage.translation_vi && (
                <button
                  type="button"
                  className="aw-replay-chip"
                  aria-expanded={showTranslation}
                  onClick={() => setShowTranslation((open) => !open)}
                >
                  <span>
                    {showTranslation ? 'Ẩn bản dịch tiếng Việt' : 'Hiện bản dịch tiếng Việt'}
                  </span>
                  <IconChevronDown
                    size={14}
                    stroke={2}
                    className="aw-replay-chevron"
                    data-open={showTranslation ? 'true' : 'false'}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>
            <p
              className="m-0 text-sm leading-relaxed whitespace-pre-line text-[color:var(--aw-text)]"
              lang="en"
            >
              {exam.reading_passage.body}
            </p>
            {showTranslation && exam.reading_passage.translation_vi && (
              <div className="rounded-lg border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3.5 py-2.5 text-xs leading-relaxed text-[color:var(--aw-muted)]">
                <strong className="mb-1 block text-[color:var(--aw-text)]">
                  Bản dịch tiếng Việt:
                </strong>
                {exam.reading_passage.translation_vi}
              </div>
            )}
          </article>

          <div className="aw-part-bar" role="group" aria-label="Lọc câu hỏi xem lại">
            <div className="aw-part-tabs-scroll">
              {(
                [
                  { id: 'all', label: `Tất cả (${exam.questions.length})` },
                  { id: 'wrong', label: `Câu sai (${wrongCount})` },
                  { id: 'grammar_vocab', label: 'Ngữ pháp & Từ vựng' },
                  { id: 'reading', label: 'Đọc hiểu' },
                  { id: 'pragmatics', label: 'Phản xạ giao tiếp' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className="aw-part-tab"
                  data-active={reviewFilter === tab.id ? 'true' : undefined}
                  onClick={() => setReviewFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {filteredQuestions.length === 0 ? (
              <div className="aw-card text-sm text-[color:var(--aw-muted)]">
                Tuyệt vời! Bạn không làm sai câu nào trong mục này.
              </div>
            ) : (
              filteredQuestions.map((q) => {
                const review = q.review;
                const isCorrect = Boolean(review?.is_correct);
                return (
                  <article
                    key={q.id}
                    className="aw-card flex flex-col gap-3"
                    data-testid={`ai-review-item-${q.id}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-extrabold text-[color:var(--aw-text)]">
                          Câu {String(q.order_index).padStart(2, '0')}
                        </span>
                        <span className="aw-ai-code-pill">CEFR {q.cefr}</span>
                        <span className="text-xs font-semibold text-[color:var(--aw-muted)]">
                          {q.section === 'grammar_vocab'
                            ? 'Ngữ pháp & Từ vựng'
                            : q.section === 'reading'
                              ? 'Đọc hiểu'
                              : 'Phản xạ giao tiếp'}
                        </span>
                      </div>
                      {review && (
                        <span
                          className="aw-status-badge"
                          data-state={isCorrect ? 'done' : 'pending'}
                        >
                          {isCorrect ? (
                            <IconCheck size={13} stroke={2.4} aria-hidden="true" />
                          ) : (
                            <IconX size={13} stroke={2.4} aria-hidden="true" />
                          )}
                          <span>
                            {isCorrect
                              ? 'Đúng'
                              : review.user_answer
                                ? 'Chưa chính xác'
                                : 'Chưa trả lời'}
                          </span>
                        </span>
                      )}
                    </div>

                    {q.context_line && (
                      <div className="aw-ai-dialogue-box" lang="en">
                        <p className="m-0 text-xs font-semibold text-[color:var(--aw-text)]">
                          {q.context_line}
                        </p>
                      </div>
                    )}

                    <p className="m-0 text-sm font-bold text-[color:var(--aw-text)]" lang="en">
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
                            className="aw-choice-item aw-review-choice items-center justify-between gap-3"
                            data-review={reviewTone}
                            data-correct={isRightOpt ? 'true' : undefined}
                            data-selected={isPickedOpt ? 'true' : undefined}
                            data-wrong={isPickedOpt && !isRightOpt ? 'true' : undefined}
                          >
                            <span lang="en" className="min-w-0 flex-1">
                              <strong className="mr-1.5">{OPTION_LETTERS[opt.key]}.</strong>
                              {opt.text}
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
                        <strong className="text-[color:var(--aw-text)]">Giải thích: </strong>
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
              ← Về tổng quan &amp; điểm Viết AI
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
                    ? 'Cập nhật lộ trình & về không gian học'
                    : 'Cập nhật lộ trình & về đề xuất'
                  : 'Xem lộ trình & nhận học thử'}
              </span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
