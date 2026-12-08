import { useMemo, useState } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBook,
  IconChartBar,
  IconCheck,
  IconCircleCheckFilled,
  IconCircleDashed,
  IconFileCheck,
  IconHeadphones,
  IconMessageChatbot,
  IconMicrophone,
  IconRefresh,
} from '@tabler/icons-react';
import { AiTypewriterText } from '../components/ai-typewriter-text';
import {
  AI_TUTOR_LABEL,
  buildDeepResultAiSummary,
  buildLiveAiEvaluationText,
} from '../components/ai-typewriter-utils';
import type { QuickCheckUpdate, QuickCheckView } from '../first-conversation-data';
import {
  extractFrameworkRoadmap,
  extractRoadmapAiProfileSummary,
  stripModulePrefix,
  type PceRoadmapResponse,
} from '../pce/pce-data';
import { QuickCheckRecording } from '../quick-check-recording';
import {
  resolveAdjacentQuestion,
  type DeepDiagnostic,
  type DeepExamData,
  type DeepOptionKey,
  type DeepPartNumber,
} from './deep-assessment-state';
import { DeepTaskPanel } from './deep-task-panel';
import { PartQuestionNavigator } from './part-question-navigator';

type Session = NonNullable<QuickCheckView['session']>;
type ConsentMode = Extract<QuickCheckUpdate, { action: 'set_consent' }>['mode'];

const CEFR_BAND_LABELS: Record<DeepDiagnostic['indicative_band'], string> = {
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

const SKILL_LABELS = {
  task: 'Trả lời đúng trọng tâm',
  organization: 'Sắp xếp ý',
  intelligibility: 'Độ dễ hiểu',
};

const SIGNAL_LABELS = {
  observed: 'Thể hiện được trong mẫu',
  needs_practice: 'Nên luyện thêm',
  insufficient: 'Chưa đủ dữ liệu',
};

const SKILL_TIPS = {
  task: 'Mở đầu bằng ý chính của tình huống, nêu lý do rõ ràng và kết lại bằng hành động tiếp theo.',
  organization: 'Thử nói theo ba ý: ý chính, ví dụ, kết luận.',
  intelligibility: 'Nói theo cụm ngắn và ngắt nghỉ giữa các ý.',
};

function ScoreRing({ value, max }: { value: number; max: number }) {
  const radius = 23.5;
  const circumference = 2 * Math.PI * radius;
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const offset = circumference * (1 - ratio);
  return (
    <div className="aw-score-ring" aria-label={`Đúng ${value} trên ${max} câu`}>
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
      <span className="aw-score-ring-label">
        {value}/{max}
      </span>
    </div>
  );
}

export function DeepResultsView({
  view,
  exam,
  session,
  diagnostic,
  roadmap = null,
  roadmapLoading = false,
  onRegenerateRoadmap,
  regeneratingRoadmap = false,
  regenerateError = null,
  isEnrolled = false,
  busy,
  activeTab,
  onTabChange,
  onConsent,
  onUpload,
  onOpenProposal,
}: {
  view: QuickCheckView;
  exam: DeepExamData;
  session: Session;
  diagnostic: DeepDiagnostic;
  roadmap?: PceRoadmapResponse | null | undefined;
  roadmapLoading?: boolean | undefined;
  onRegenerateRoadmap?: (() => void) | undefined;
  regeneratingRoadmap?: boolean | undefined;
  regenerateError?: string | null | undefined;
  isEnrolled?: boolean | undefined;
  busy: boolean;
  activeTab: 'overview' | 'review';
  onTabChange: (tab: 'overview' | 'review') => void;
  onConsent: (mode: ConsentMode | null) => void;
  onUpload: (blob: Blob, fingerprint: string) => void;
  onOpenProposal: () => void;
}) {
  const [reviewQuestionId, setReviewQuestionId] = useState<string>(
    () =>
      exam.questions.find((q) => q.review && !q.review.is_correct)?.id ??
      exam.questions[0]?.id ??
      '',
  );
  const [showTranscript, setShowTranscript] = useState(false);
  const [mobileMatrixOpen, setMobileMatrixOpen] = useState(false);
  const [mobilePaneIntent, setMobilePaneIntent] = useState<
    { pane: 'passage' | 'questions'; seq: number } | undefined
  >(undefined);

  const answers = useMemo(() => {
    const out: Record<string, DeepOptionKey | undefined> = {};
    for (const [k, v] of Object.entries(session.responses)) {
      if (v === 'a' || v === 'b' || v === 'c' || v === 'd') out[k] = v;
    }
    return out;
  }, [session.responses]);

  const emptyFlags = useMemo(() => new Set<string>(), []);

  const activeQuestion = useMemo(
    () => exam.questions.find((q) => q.id === reviewQuestionId) ?? exam.questions[0],
    [exam.questions, reviewQuestionId],
  );
  const activeGroup = useMemo(
    () => exam.groups.find((g) => g.group_id === activeQuestion?.group_id) ?? exam.groups[0],
    [exam.groups, activeQuestion],
  );
  const activePartMeta = useMemo(
    () => exam.parts.find((p) => p.part === activeGroup?.part) ?? exam.parts[0],
    [exam.parts, activeGroup],
  );
  const groupQuestions = useMemo(
    () => exam.questions.filter((q) => q.group_id === activeGroup?.group_id),
    [exam.questions, activeGroup],
  );
  const activeGroupQuestionIds = useMemo(
    () => new Set(groupQuestions.map((q) => q.id)),
    [groupQuestions],
  );
  const wrongQuestionIds = useMemo(
    () => exam.questions.filter((q) => q.review && !q.review.is_correct).map((q) => q.id),
    [exam.questions],
  );
  const nextWrongQuestionId = useMemo(() => {
    if (wrongQuestionIds.length === 0) return null;
    const activeIdx = exam.questions.findIndex((q) => q.id === activeQuestion?.id);
    const after = exam.questions.find(
      (q, idx) => idx > activeIdx && q.review && !q.review.is_correct,
    );
    if (after) return after.id;
    const wrap = exam.questions.find(
      (q) => q.review && !q.review.is_correct && q.id !== activeQuestion?.id,
    );
    return wrap?.id ?? null;
  }, [exam.questions, activeQuestion, wrongQuestionIds.length]);

  const prevQuestion = useMemo(
    () =>
      activeQuestion ? resolveAdjacentQuestion(exam.questions, activeQuestion.id, 'prev') : null,
    [exam.questions, activeQuestion],
  );
  const nextQuestion = useMemo(
    () =>
      activeQuestion ? resolveAdjacentQuestion(exam.questions, activeQuestion.id, 'next') : null,
    [exam.questions, activeQuestion],
  );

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

  const strengthSet = new Set(diagnostic.strengths);
  const gapSet = new Set(diagnostic.priority_gaps);
  const partTitleMap = new Map(
    diagnostic.part_breakdown.map((p) => [p.part, p.label.replace(/^Part\s+\d+\s*·\s*/i, '')]),
  );
  const deepAiSummary = useMemo(
    () =>
      buildDeepResultAiSummary({
        indicativeBand: diagnostic.indicative_band,
        totalCorrect: diagnostic.total_correct,
        totalQuestions: diagnostic.total_questions,
        listeningCorrect: diagnostic.listening_correct,
        listeningTotal: diagnostic.listening_total,
        readingCorrect: diagnostic.reading_correct,
        readingTotal: diagnostic.reading_total,
        strengthLabels: diagnostic.strengths
          .map((part) => partTitleMap.get(part))
          .filter((label): label is string => Boolean(label)),
        gapLabels: diagnostic.priority_gaps
          .map((part) => partTitleMap.get(part))
          .filter((label): label is string => Boolean(label)),
        hasSpeakingScore: Boolean(grade),
      }),
    [diagnostic, grade],
  );
  const framework = roadmap?.framework ?? null;
  const plan = framework ? extractFrameworkRoadmap(framework) : null;
  const aiProfileSummary = extractRoadmapAiProfileSummary(roadmap);
  const liveAiText =
    framework?.provenance === 'ai_live' ? buildLiveAiEvaluationText(aiProfileSummary, plan) : null;
  const isAiLive = framework?.provenance === 'ai_live' && Boolean(liveAiText);
  const isFallback = framework?.provenance === 'deterministic_fallback';
  const summaryText = liveAiText ?? deepAiSummary;
  const summaryGoals = isAiLive ? (aiProfileSummary?.goals ?? []).slice(0, 2) : [];
  const summaryBarriers = isAiLive ? (aiProfileSummary?.barriers ?? []).slice(0, 2) : [];
  const previewOutlines = (plan?.module_outlines ?? []).slice(0, 4);
  const milestoneByIndex = new Map((plan?.milestones ?? []).map((m) => [m.module_index, m]));

  function jumpToReviewQuestion(questionId: string, preferQuestionsOnMobile = false) {
    setReviewQuestionId(questionId);
    if (preferQuestionsOnMobile) {
      setMobilePaneIntent((prev) => ({ pane: 'questions', seq: (prev?.seq ?? 0) + 1 }));
    }
    if (window.scrollY > 140) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function selectReviewPart(part: DeepPartNumber) {
    const first = exam.questions.find((q) => q.part === part);
    if (first) {
      setMobilePaneIntent((prev) => ({ pane: 'passage', seq: (prev?.seq ?? 0) + 1 }));
      jumpToReviewQuestion(first.id);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="deep-results-view">
      <div className="aw-deep-tabs-list" role="tablist" aria-label="Chế độ xem kết quả">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          data-state={activeTab === 'overview' ? 'active' : 'inactive'}
          className="aw-deep-tabs-trigger inline-flex items-center gap-1.5"
          onClick={() => onTabChange('overview')}
        >
          <IconChartBar size={16} stroke={1.9} aria-hidden="true" />
          <span>Tổng quan &amp; Lộ trình</span>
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
          <span>Xem lại đáp án &amp; Transcript</span>
        </button>
      </div>

      {activeTab === 'overview' ? (
        <div className="aw-overview-grid">
          <div className="aw-card aw-result-sheet">
            <section className="aw-overview-panel" aria-labelledby="deep-score-heading">
              <div className="flex flex-col gap-1.5 rounded-lg border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="aw-section-eyebrow">ƯỚC LƯỢNG NĂNG LỰC SƠ BỘ</span>
                  <span className="aw-band-badge">CEFR {diagnostic.indicative_band}</span>
                </div>
                <h2
                  id="deep-score-heading"
                  className="text-base font-extrabold text-[color:var(--aw-text)] sm:text-lg"
                >
                  {CEFR_BAND_LABELS[diagnostic.indicative_band]}
                </h2>
                <span className="text-[11px] font-semibold text-[color:var(--aw-muted)]">
                  Ước lượng sơ bộ từ {diagnostic.total_questions} câu Nghe–Đọc · Giáo viên sẽ xác
                  nhận lại trong buổi 1–1
                </span>
              </div>

              <div
                data-testid="deep-ai-summary"
                className="flex flex-col gap-2 rounded-lg border border-[color:var(--aw-border)] border-l-[3px] border-l-[color:var(--aw-coral)] bg-[color:var(--aw-surface)] px-3.5 py-3"
              >
                {roadmapLoading && !framework ? (
                  <div className="flex flex-col gap-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[color:var(--aw-text)]">
                      <IconMessageChatbot size={15} stroke={1.9} aria-hidden="true" />
                      <span>{AI_TUTOR_LABEL}</span>
                    </span>
                    <p
                      className="m-0 text-xs text-[color:var(--aw-muted)]"
                      role="status"
                      aria-live="polite"
                    >
                      Đang tải nhận xét AI…
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[color:var(--aw-text)]">
                          <IconMessageChatbot size={15} stroke={1.9} aria-hidden="true" />
                          <span>{AI_TUTOR_LABEL}</span>
                        </span>
                        {isAiLive && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--aw-border)] bg-[color:var(--aw-surface-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--aw-text)]">
                            <IconCheck size={12} stroke={2} aria-hidden="true" />
                            <span>Phân tích AI cá nhân hóa</span>
                          </span>
                        )}
                      </div>
                      {isFallback && onRegenerateRoadmap && (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--aw-border-strong)] bg-[color:var(--aw-surface)] px-2.5 py-1 text-xs font-semibold text-[color:var(--aw-text)] transition-colors hover:bg-[color:var(--aw-surface-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--aw-coral)] disabled:opacity-60"
                          disabled={regeneratingRoadmap}
                          onClick={onRegenerateRoadmap}
                        >
                          <IconRefresh size={13} stroke={1.9} aria-hidden="true" />
                          <span>
                            {regeneratingRoadmap ? 'Đang phân tích lại…' : 'Phân tích lại bằng AI'}
                          </span>
                        </button>
                      )}
                    </div>
                    <AiTypewriterText
                      text={summaryText}
                      storageKey={`deep-summary:${diagnostic.total_correct}:${diagnostic.elapsed_seconds}:${grade ? 'spk' : 'nospk'}:${framework?.id ?? 'local'}:${framework?.provenance ?? 'fallback'}`}
                      className="text-xs leading-relaxed text-[color:var(--aw-text)] sm:text-sm"
                    />
                    {(summaryGoals.length > 0 || summaryBarriers.length > 0) && (
                      <div className="flex flex-wrap gap-1.5">
                        {summaryGoals.map((goal) => (
                          <span
                            key={`dg:${goal}`}
                            className="rounded-full border border-[color:var(--aw-border)] bg-[color:var(--aw-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--aw-text)]"
                          >
                            Mục tiêu: {goal}
                          </span>
                        ))}
                        {summaryBarriers.map((barrier) => (
                          <span
                            key={`db:${barrier}`}
                            className="rounded-full border border-[color:var(--aw-border)] bg-[color:var(--aw-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--aw-text)]"
                          >
                            Rào cản: {barrier}
                          </span>
                        ))}
                      </div>
                    )}
                    {previewOutlines.length > 0 && (
                      <ol className="m-0 flex list-none flex-col gap-1 border-t border-[color:var(--aw-border)] pt-2 p-0">
                        {previewOutlines.map((outline) => {
                          const outcome = milestoneByIndex
                            .get(outline.module_index)
                            ?.key_outcome?.trim();
                          return (
                            <li
                              key={outline.module_index}
                              className="flex flex-col gap-0.5 text-xs text-[color:var(--aw-text)]"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <span className="font-semibold">
                                  Chặng {outline.module_index}: {stripModulePrefix(outline.title)}
                                </span>
                                <span className="text-[11px] font-semibold text-[color:var(--aw-muted)] tabular-nums">
                                  {outline.target_cefr}
                                </span>
                              </div>
                              {outcome && (
                                <span className="text-[11px] text-[color:var(--aw-muted)]">
                                  {outcome}
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    )}
                    {regenerateError && (
                      <p
                        className="m-0 text-xs font-semibold text-[color:var(--aw-coral)]"
                        role="alert"
                      >
                        {regenerateError}
                      </p>
                    )}
                  </>
                )}
              </div>

              <div className="aw-diagnostic-hero">
                <div className="aw-diagnostic-stat">
                  <ScoreRing value={diagnostic.total_correct} max={diagnostic.total_questions} />
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-[color:var(--aw-text)]">Tổng điểm</span>
                    <span className="text-[11px] font-semibold text-[color:var(--aw-muted)] tabular-nums">
                      {diagnostic.total_percent}% đúng
                    </span>
                  </div>
                </div>

                <div className="aw-diagnostic-stat">
                  <ScoreRing
                    value={diagnostic.listening_correct}
                    max={diagnostic.listening_total}
                  />
                  <div className="flex flex-col">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[color:var(--aw-text)]">
                      <IconHeadphones size={13} stroke={2} aria-hidden="true" />
                      <span>Nghe</span>
                    </span>
                    <span className="text-[11px] font-semibold text-[color:var(--aw-muted)] tabular-nums">
                      Part 1–4
                    </span>
                  </div>
                </div>

                <div className="aw-diagnostic-stat">
                  <ScoreRing value={diagnostic.reading_correct} max={diagnostic.reading_total} />
                  <div className="flex flex-col">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[color:var(--aw-text)]">
                      <IconBook size={13} stroke={2} aria-hidden="true" />
                      <span>Đọc</span>
                    </span>
                    <span className="text-[11px] font-semibold text-[color:var(--aw-muted)] tabular-nums">
                      Part 5–7
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 border-t border-[color:var(--aw-border)] pt-3">
                <h3 className="text-xs font-bold tracking-wide text-[color:var(--aw-muted)] uppercase">
                  Độ chính xác theo tầng CEFR
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {diagnostic.cefr_breakdown.map((row) => (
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
            </section>

            <hr className="aw-result-divider" />

            <section className="aw-overview-panel" aria-labelledby="deep-speaking-result">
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
                      id="deep-speaking-result"
                      className="text-sm font-bold text-[color:var(--aw-text)]"
                    >
                      Nói (Tùy chọn)
                    </h2>
                    {grade ? (
                      <span
                        className="text-xs font-semibold text-[color:var(--aw-muted)]"
                        role="status"
                      >
                        {grade.source === 'fixture'
                          ? 'Kết quả Nói minh họa.'
                          : 'Đã có kết quả phần Nói.'}
                      </span>
                    ) : pending ? (
                      <span
                        className="text-xs font-semibold text-[color:var(--aw-muted)]"
                        role="status"
                      >
                        Đang xử lý bản ghi…
                      </span>
                    ) : session.speaking_status === 'failed' ? (
                      <span
                        className="text-xs font-semibold text-[color:var(--aw-muted)]"
                        role="status"
                      >
                        Chưa chấm được bản ghi.
                      </span>
                    ) : session.speaking_status === 'insufficient' ? (
                      <span
                        className="text-xs font-semibold text-[color:var(--aw-muted)]"
                        role="status"
                      >
                        Bản ghi chưa đủ dữ liệu.
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-[color:var(--aw-muted)]">
                        Nói chưa đánh giá.
                      </span>
                    )}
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
                        <dt className="aw-metric-label">{SKILL_LABELS[criterion]}</dt>
                        <dd className="aw-rubric-pill" data-signal={grade.criteria[criterion]}>
                          {SIGNAL_LABELS[grade.criteria[criterion]]}
                        </dd>
                      </div>
                      {grade.criteria[criterion] === 'needs_practice' && (
                        <p className="aw-metric-desc">{SKILL_TIPS[criterion]}</p>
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

          <div className="aw-card flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-bold text-[color:var(--aw-text)]">
                  Chẩn đoán chi tiết 7 Part
                </h3>
                <button
                  type="button"
                  className="link-button text-xs font-semibold"
                  onClick={() => onTabChange('review')}
                >
                  Mở bảng xem lại {diagnostic.total_questions} câu →
                </button>
              </div>

              <div className="flex flex-col gap-1">
                {diagnostic.part_breakdown.map((p) => {
                  const isStrength = strengthSet.has(p.part);
                  const isGap = gapSet.has(p.part);
                  const tone = isStrength ? 'strength' : isGap ? 'gap' : 'neutral';
                  return (
                    <button
                      key={p.part}
                      type="button"
                      className="aw-part-bar-row aw-part-bar-btn"
                      aria-label={`Xem lại ${p.label}: đúng ${p.correct} trên ${p.total} câu`}
                      onClick={() => {
                        const partQs = exam.questions.filter((q) => q.part === p.part);
                        const target =
                          partQs.find((q) => q.review && !q.review.is_correct) ?? partQs[0];
                        if (target) setReviewQuestionId(target.id);
                        onTabChange('review');
                      }}
                    >
                      <span className="flex flex-wrap items-center gap-1.5 text-left text-xs font-bold text-[color:var(--aw-text)]">
                        <span>{p.label}</span>
                        {isStrength && (
                          <span className="aw-rubric-pill" data-signal="observed">
                            Điểm mạnh
                          </span>
                        )}
                        {isGap && (
                          <span className="aw-rubric-pill" data-signal="needs_practice">
                            Cần ưu tiên
                          </span>
                        )}
                      </span>
                      <div className="aw-part-bar-track" aria-hidden="true">
                        <div
                          className="aw-part-bar-fill"
                          data-tone={tone}
                          style={{ width: `${p.percent}%` }}
                        />
                      </div>
                      <span className="text-xs font-bold text-[color:var(--aw-text)] tabular-nums">
                        {p.correct}/{p.total} ({p.percent}%)
                      </span>
                    </button>
                  );
                })}
              </div>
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
                  Xem lại đáp án &amp; Transcript
                </button>
              </div>
              <span className="text-xs text-[color:var(--aw-muted)]">
                Bấm từng dòng Part để xem ngay câu sai · Kỹ năng chưa làm không tính 0 điểm.
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5" data-testid="deep-review-workspace">
          <div className="aw-part-bar" aria-label="Chọn Part xem lại đáp án">
            <div className="aw-part-tabs-scroll">
              {exam.parts.map((partMeta) => {
                const partDiag = diagnostic.part_breakdown.find((p) => p.part === partMeta.part);
                const active = activePartMeta?.part === partMeta.part;
                return (
                  <button
                    key={partMeta.part}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    data-active={active ? 'true' : undefined}
                    className="aw-part-tab"
                    onClick={() => selectReviewPart(partMeta.part)}
                  >
                    <span>Part {partMeta.part}</span>
                    {partDiag && (
                      <span className="aw-part-tab-count">
                        {partDiag.correct}/{partDiag.total}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="aw-mobile-matrix-bar">
            <span className="text-xs font-bold text-[color:var(--aw-text)] tabular-nums">
              Kết quả: {diagnostic.total_correct} / {diagnostic.total_questions} câu đúng
            </span>
            <button
              type="button"
              className="link-button text-xs font-bold"
              aria-expanded={mobileMatrixOpen}
              onClick={() => setMobileMatrixOpen((open) => !open)}
            >
              {mobileMatrixOpen ? 'Ẩn bảng đáp án' : 'Mở bảng đáp án'}
            </button>
          </div>

          {mobileMatrixOpen && (
            <div className="aw-mobile-matrix-drawer">
              <PartQuestionNavigator
                exam={exam}
                mode="review"
                activeQuestionId={activeQuestion?.id ?? ''}
                activeGroupQuestionIds={activeGroupQuestionIds}
                answers={answers}
                flagged={emptyFlags}
                onSelectQuestion={(qid) => {
                  jumpToReviewQuestion(qid, true);
                  setMobileMatrixOpen(false);
                }}
              />
            </div>
          )}

          <div className="aw-deep-grid">
            <div className="flex min-w-0 flex-col gap-4">
              {activeGroup && (
                <DeepTaskPanel
                  exam={exam}
                  activeGroup={activeGroup}
                  groupQuestions={groupQuestions}
                  activeQuestionId={activeQuestion?.id ?? ''}
                  mode="review"
                  answers={answers}
                  flagged={emptyFlags}
                  showTranscript={showTranscript}
                  mobilePaneIntent={mobilePaneIntent}
                  onToggleTranscript={() => setShowTranscript((prev) => !prev)}
                  onFocusQuestion={(qid) => setReviewQuestionId(qid)}
                  footer={
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        {prevQuestion && (
                          <button
                            type="button"
                            className="journey-button button-outline"
                            onClick={() => jumpToReviewQuestion(prevQuestion.id)}
                          >
                            <IconArrowLeft size={16} stroke={1.9} aria-hidden="true" />
                            <span>Câu trước</span>
                          </button>
                        )}
                        {nextWrongQuestionId && (
                          <button
                            type="button"
                            className="journey-button button-outline"
                            onClick={() => jumpToReviewQuestion(nextWrongQuestionId, true)}
                          >
                            Câu sai tiếp theo
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {nextQuestion && (
                          <button
                            type="button"
                            className="journey-button button-outline"
                            onClick={() => jumpToReviewQuestion(nextQuestion.id)}
                          >
                            <span>Câu tiếp theo</span>
                            <IconArrowRight size={16} stroke={1.9} aria-hidden="true" />
                          </button>
                        )}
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
                    </>
                  }
                />
              )}
            </div>

            <div className="aw-deep-aside-desktop">
              <PartQuestionNavigator
                exam={exam}
                mode="review"
                activeQuestionId={activeQuestion?.id ?? ''}
                activeGroupQuestionIds={activeGroupQuestionIds}
                answers={answers}
                flagged={emptyFlags}
                onSelectQuestion={jumpToReviewQuestion}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
