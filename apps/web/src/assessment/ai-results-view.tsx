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
import {
  AI_SECTION_LABELS_VI,
  countAiEnglishWords,
  formatAiExamShortCode,
  getReviewSectionFilterLabel,
  initWritingDrafts,
  splitClozePassageBody,
  type AiPassageItemLike,
  type AiQuestionSection,
} from './ai-assessment-state';
import { TransferPractice } from './transfer-practice';
import type { AiExamData } from './ai-assessment-workspace';

type Session = NonNullable<QuickCheckView['session']>;
type AiEvaluation = NonNullable<Session['ai_evaluation']>;
type ConsentMode = Extract<QuickCheckUpdate, { action: 'set_consent' }>['mode'];
type ReviewFilter = 'all' | 'wrong' | AiQuestionSection;
type WritingViewTab = 'overview' | 'task1' | 'task2';

const OPTION_LETTERS = { a: 'A', b: 'B', c: 'C', d: 'D' } as const;

const CANONICAL_SECTION_ORDER: readonly AiQuestionSection[] = [
  'grammar_vocab',
  'cloze',
  'reading_single',
  'reading_double',
  'reading',
  'pragmatics',
];

const CEFR_BAND_NAMES: Record<AiEvaluation['indicative_band'], string> = {
  A1: 'Sơ cấp',
  A2: 'Sơ trung cấp',
  B1: 'Trung cấp',
  B2: 'Trung cao cấp',
  C1: 'Cao cấp',
};

const CEFR_ROW_LABELS: Record<'A1_A2' | 'B1' | 'B2' | 'C1', string> = {
  A1_A2: 'A1–A2 (Sơ cấp)',
  B1: 'B1 (Trung cấp)',
  B2: 'B2 (Trung cao cấp)',
  C1: 'C1 (Cao cấp)',
};

const WRITING_CRITERIA_LABELS: ReadonlyArray<{
  key: 'task_achievement' | 'coherence' | 'lexical_resource' | 'grammar_accuracy';
  label: string;
}> = [
  { key: 'task_achievement', label: 'Hoàn thành đề bài' },
  { key: 'coherence', label: 'Mạch lạc và liên kết' },
  { key: 'lexical_resource', label: 'Từ vựng' },
  { key: 'grammar_accuracy', label: 'Ngữ pháp' },
];

const WRITING_PRACTICE = {
  task_achievement:
    'Đọc lại đề. Gạch chân từng yêu cầu rồi tìm câu trả lời tương ứng trong bài viết.',
  coherence: 'Viết lại hai câu liên tiếp. Dùng “because” để nêu lý do hoặc “so” để chỉ kết quả.',
  lexical_resource: 'Tìm một từ bạn dùng nhiều lần. Thử thay bằng từ diễn đạt chính xác hơn.',
  grammar_accuracy: 'Đọc lại từng câu. Kiểm tra thì của động từ và sự hòa hợp với chủ ngữ.',
};

function feedbackText(text: string) {
  return text
    .replace(/trắc nghiệm objective/gi, 'trắc nghiệm')
    .replace(/\bTask ([12])\b/g, 'Bài $1');
}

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

function shortPassageTabLabel(passage: AiPassageItemLike, indexInKind: number): string {
  switch (passage.kind) {
    case 'cloze':
      return `Điền đoạn ${indexInKind}`;
    case 'single':
      return `Đọc đơn ${indexInKind}`;
    case 'double_a':
      return 'Đọc kép 1';
    case 'double_b':
      return 'Đọc kép 2';
  }
}

function renderReviewPassageBody(passage: AiPassageItemLike) {
  if (passage.kind !== 'cloze') return passage.body;
  return splitClozePassageBody(passage.body).map((seg, idx) =>
    seg.type === 'text' ? (
      <span key={`rt-${idx}`}>{seg.text}</span>
    ) : (
      <span key={`rb-${seg.number}-${idx}`} className="aw-cbt-blank">
        [{seg.number}]
      </span>
    ),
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
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [writingViewTab, setWritingViewTab] = useState<WritingViewTab>('overview');
  const [passagesOpen, setPassagesOpen] = useState(true);
  const [selectedPassageId, setSelectedPassageId] = useState<string>('all');
  const [showTranslation, setShowTranslation] = useState(false);
  const [showDraft, setShowDraft] = useState(false);

  const shortCode = formatAiExamShortCode(evaluation.generation_id);
  const isFallbackGrading = evaluation.provenance === 'objective_only_fallback';
  const framework = roadmap?.framework ?? null;
  const isRoadmapFallback = framework?.provenance === 'deterministic_fallback';

  const writingTasksEval = useMemo(
    () => evaluation.writing.tasks ?? [],
    [evaluation.writing.tasks],
  );
  const hasDualWritingResults = writingTasksEval.length >= 2;
  const submittedDrafts = useMemo(() => initWritingDrafts(session), [session]);
  const hasAnyDraft =
    submittedDrafts.task1.trim().length > 0 || submittedDrafts.task2.trim().length > 0;

  const activeWritingTaskEval = useMemo(() => {
    if (!hasDualWritingResults || writingViewTab === 'overview') return null;
    return writingTasksEval.find((t) => t.task_id === writingViewTab) ?? null;
  }, [hasDualWritingResults, writingTasksEval, writingViewTab]);

  const displayedWritingCriteria = activeWritingTaskEval
    ? activeWritingTaskEval.criteria
    : evaluation.writing.criteria;
  const displayedWritingStatus = activeWritingTaskEval
    ? activeWritingTaskEval.status
    : evaluation.writing.status;
  const displayedWritingFeedback = activeWritingTaskEval
    ? activeWritingTaskEval.feedback_vi
    : evaluation.writing.feedback_vi;
  const displayedCorrections = useMemo(() => {
    if (!hasDualWritingResults || writingViewTab === 'overview') {
      return evaluation.writing.corrections;
    }
    return evaluation.writing.corrections.filter((item) => item.task_id === writingViewTab);
  }, [hasDualWritingResults, writingViewTab, evaluation.writing.corrections]);

  const allPassages = useMemo<AiPassageItemLike[]>(() => {
    if (Array.isArray(exam.passages) && exam.passages.length > 0) {
      return exam.passages;
    }
    return [
      {
        id: 'p_v1_reading',
        kind: 'single',
        label: exam.reading_passage.label,
        heading: exam.reading_passage.heading,
        body: exam.reading_passage.body,
        ...(exam.reading_passage.translation_vi !== undefined
          ? { translation_vi: exam.reading_passage.translation_vi }
          : {}),
      },
    ];
  }, [exam.passages, exam.reading_passage]);

  const passageById = useMemo(() => new Map(allPassages.map((p) => [p.id, p])), [allPassages]);

  const passageTabs = useMemo(() => {
    const kindCounters: Record<AiPassageItemLike['kind'], number> = {
      cloze: 0,
      single: 0,
      double_a: 0,
      double_b: 0,
    };
    return allPassages.map((p) => {
      kindCounters[p.kind] += 1;
      return {
        id: p.id,
        label: shortPassageTabLabel(p, kindCounters[p.kind]),
      };
    });
  }, [allPassages]);

  const hasAnyTranslation = useMemo(
    () => allPassages.some((p) => Boolean(p.translation_vi)),
    [allPassages],
  );

  const visibleReviewPassages = useMemo(() => {
    if (allPassages.length <= 1 || selectedPassageId === 'all') return allPassages;
    const found = allPassages.find((p) => p.id === selectedPassageId);
    return found ? [found] : allPassages;
  }, [allPassages, selectedPassageId]);

  const pending = session.speaking_status === 'queued' || session.speaking_status === 'grading';
  const grade = session.speaking_result?.source === 'ai' ? session.speaking_result : null;
  const speakingLiveEnabled = view.speaking_mode === 'live';
  const speakingBadgeState = grade ? 'done' : pending ? 'pending' : 'idle';
  const speakingBadgeText = grade ? 'Đã chấm' : pending ? 'Đang chấm…' : 'Buổi 1–1';

  const wrongCount = useMemo(
    () => exam.questions.filter((q) => q.review && !q.review.is_correct).length,
    [exam.questions],
  );

  const availableSectionFilters = useMemo(() => {
    const present = new Set(exam.questions.map((q) => q.section));
    return CANONICAL_SECTION_ORDER.filter((sec) => present.has(sec)).map((sec) => ({
      id: sec,
      label: getReviewSectionFilterLabel(exam.version, sec),
    }));
  }, [exam.questions, exam.version]);

  const filteredQuestions = useMemo(() => {
    if (reviewFilter === 'all') return exam.questions;
    if (reviewFilter === 'wrong')
      return exam.questions.filter((q) => q.review && !q.review.is_correct);
    return exam.questions.filter((q) => q.section === reviewFilter);
  }, [exam.questions, reviewFilter]);

  const focusSection = evaluation.section_breakdown
    .filter((sec) => sec.correct < sec.total)
    .sort((a, b) => a.percent - b.percent)[0];
  const criteria = evaluation.writing.status === 'scored' ? evaluation.writing.criteria : null;
  const focusWriting = criteria
    ? WRITING_CRITERIA_LABELS.map(({ key, label }) => ({
        key,
        label,
        score: criteria[key].score,
      })).sort((a, b) => a.score - b.score)[0]
    : null;

  function jumpToSectionReview(section: AiQuestionSection) {
    setReviewFilter(section);
    if (section === 'cloze') {
      const firstCloze = allPassages.find((p) => p.kind === 'cloze');
      if (firstCloze) setSelectedPassageId(firstCloze.id);
    } else if (section === 'reading_single' || section === 'reading') {
      const firstSingle = allPassages.find((p) => p.kind === 'single');
      if (firstSingle) setSelectedPassageId(firstSingle.id);
    } else if (section === 'reading_double') {
      const firstDouble = allPassages.find((p) => p.kind === 'double_a');
      if (firstDouble) setSelectedPassageId(firstDouble.id);
    }
    onTabChange('review');
  }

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
          Tổng quan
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
                  {CEFR_BAND_NAMES[evaluation.indicative_band]} · Dự kiến
                </h2>
                <p className="m-0 text-xs text-[color:var(--aw-muted)]">
                  Giáo viên xác nhận trình độ trong buổi học 1–1.
                </p>
                <span
                  className="aw-trf-provenance"
                  data-state={isFallbackGrading ? 'fallback' : 'live'}
                  data-testid="ai-grading-provenance"
                >
                  {isFallbackGrading ? 'Chờ chấm bài viết' : 'Đã chấm xong'}
                </span>
              </div>
            </div>

            <div className="aw-trf-kpis" aria-label="Điểm theo kỹ năng">
              <div className="aw-trf-kpi">
                <span className="aw-trf-kpi-label">Trắc nghiệm</span>
                <span className="aw-trf-kpi-value">
                  {evaluation.total_correct}/{evaluation.total_questions}
                </span>
              </div>
              <div className="aw-trf-kpi">
                <span className="aw-trf-kpi-label">Đọc hiểu</span>
                <span className="aw-trf-kpi-value">{evaluation.skill_scores.reading}%</span>
              </div>
              <div className="aw-trf-kpi">
                <span className="aw-trf-kpi-label">Ngữ pháp và từ vựng</span>
                <span className="aw-trf-kpi-value">{evaluation.skill_scores.grammar_vocab}%</span>
              </div>
              <div className="aw-trf-kpi">
                <span className="aw-trf-kpi-label">Bài viết</span>
                <span className="aw-trf-kpi-value">
                  {evaluation.writing.status === 'scored' && evaluation.writing.score !== null
                    ? `${evaluation.writing.score}/100`
                    : '—'}
                </span>
              </div>
            </div>
          </section>

          {isFallbackGrading && onRetryGrading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color:var(--aw-amber-border)] bg-[color:var(--aw-amber-soft)] px-4 py-3">
              <span className="text-xs font-medium text-[color:var(--aw-amber)]">
                Bài viết đã lưu. Thử chấm lại để xem điểm từng tiêu chí.
              </span>
              <button
                type="button"
                className="journey-button button-outline"
                disabled={busy || retryingGrading}
                onClick={onRetryGrading}
              >
                <IconRefresh size={14} stroke={1.8} aria-hidden="true" />
                <span>{retryingGrading ? 'Đang chấm lại…' : 'Chấm lại bài viết'}</span>
              </button>
            </div>
          )}

          <TransferPractice
            key={evaluation.generation_id}
            focus={focusSection ? 'reading' : 'writing'}
          />
          <div className="aw-trf-grid">
            <div className="flex flex-col gap-4">
              <section
                className="aw-trf-panel"
                aria-label="Nên luyện gì tiếp?"
                data-testid="ai-placement-overall-feedback"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="aw-trf-section-title">Nên luyện gì tiếp?</h3>
                  {framework && (
                    <button
                      type="button"
                      className="aw-link"
                      onClick={() => document.getElementById('aw-results-roadmap')?.focus()}
                    >
                      Xem lộ trình ↓
                    </button>
                  )}
                  {isRoadmapFallback && onRegenerateRoadmap && (
                    <button
                      type="button"
                      className="aw-cbt-flag-btn"
                      disabled={regeneratingRoadmap}
                      onClick={onRegenerateRoadmap}
                    >
                      <IconRefresh size={13} stroke={1.8} aria-hidden="true" />
                      <span>
                        {regeneratingRoadmap ? 'Đang tạo lại lộ trình…' : 'Tạo lại lộ trình'}
                      </span>
                    </button>
                  )}
                </div>
                {focusSection ? (
                  <div>
                    <p className="aw-focus-title">
                      {focusSection.label} · Đúng {focusSection.correct}/{focusSection.total} câu
                    </p>
                    <button
                      className="aw-link"
                      type="button"
                      onClick={() => jumpToSectionReview(focusSection.section)}
                    >
                      Xem lại phần này →
                    </button>
                  </div>
                ) : focusWriting ? (
                  <div>
                    <p className="aw-focus-title">
                      {focusWriting.label} · {focusWriting.score}/100
                    </p>
                    <p className="m-0 text-sm leading-relaxed">
                      {WRITING_PRACTICE[focusWriting.key]}
                    </p>
                  </div>
                ) : (
                  <p className="m-0 text-sm">
                    Chọn một câu trong bài đọc và giải thích vì sao bạn chọn đáp án đó.
                  </p>
                )}
                <details className="aw-feedback">
                  <summary>Nhận xét chi tiết</summary>
                  <p className="my-3 text-sm leading-relaxed">
                    {feedbackText(evaluation.overall_feedback_vi)}
                  </p>

                  <div className="grid gap-3 border-t border-[color:var(--aw-border)] pt-3 sm:grid-cols-2">
                    {evaluation.strengths_vi.length > 0 && (
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold text-[color:var(--aw-success)]">
                          Điểm mạnh
                        </span>
                        <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-[color:var(--aw-text)]">
                          {evaluation.strengths_vi.map((item) => (
                            <li key={item}>{feedbackText(item)}</li>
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
                            <li key={item}>{feedbackText(item)}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  <p className="mb-0 mt-3 text-xs text-[color:var(--aw-muted)]">
                    Mã đề #{shortCode} · {evaluation.theme_label.replace(/\s*\(#[a-f\d]+\)$/i, '')}
                  </p>
                </details>
                {regenerateError && (
                  <p className="m-0 text-xs font-medium text-[color:var(--aw-coral)]" role="alert">
                    {regenerateError}
                  </p>
                )}
              </section>

              <section className="aw-trf-panel" aria-label="Phân tích theo khung CEFR và từng phần">
                <div className="flex flex-col gap-2.5">
                  <h3 className="aw-trf-section-title">Kết quả theo bậc CEFR</h3>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                    <h3 className="aw-trf-section-title">Kết quả từng phần</h3>
                    <button
                      type="button"
                      className="link-button text-xs font-medium"
                      onClick={() => onTabChange('review')}
                    >
                      Xem chi tiết {exam.questions.length} câu →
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
                        onClick={() => jumpToSectionReview(sec.section)}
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
                        Phần nói (tùy chọn)
                      </h3>
                      <span className="text-xs text-[color:var(--aw-muted)]" role="status">
                        {grade
                          ? 'Đã chấm phần nói.'
                          : pending
                            ? 'Đang xử lý bản ghi…'
                            : session.speaking_status === 'failed'
                              ? 'Chưa chấm được bản ghi.'
                              : session.speaking_status === 'insufficient'
                                ? 'Bản ghi chưa đủ dữ liệu.'
                                : speakingLiveEnabled
                                  ? 'Bạn có thể ghi âm ngay hoặc nói trực tiếp trong buổi học 1–1.'
                                  : 'Giáo viên sẽ đánh giá kỹ năng nói trong buổi học 1–1.'}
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
                ) : !pending && speakingLiveEnabled ? (
                  !session.consent_matches_mode ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-[color:var(--aw-muted)]">
                        Để chấm phần nói, bạn cần đồng ý gửi bản ghi âm.
                      </span>
                      <button
                        type="button"
                        className="journey-button button-outline"
                        disabled={busy}
                        onClick={() => onConsent('live')}
                      >
                        Đồng ý gửi bản ghi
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
              aria-label="Điểm và nhận xét bài viết"
              data-testid="ai-writing-evaluation-card"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[color:var(--aw-border)] pb-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h3 className="aw-trf-section-title">Bài viết</h3>
                  <span className="text-xs text-[color:var(--aw-muted)]">
                    {activeWritingTaskEval
                      ? `${feedbackText(activeWritingTaskEval.title_vi)} (${Math.round(activeWritingTaskEval.weight * 100)}%) · ${activeWritingTaskEval.word_count} từ`
                      : hasDualWritingResults
                        ? String(evaluation.writing.word_count) + ' từ'
                        : exam.writing_task.title_vi}
                  </span>
                </div>
                {evaluation.writing.status === 'scored' && evaluation.writing.score !== null && (
                  <span
                    className="shrink-0 text-sm font-semibold text-[color:var(--aw-text)] tabular-nums"
                    data-testid="ai-writing-score-badge"
                  >
                    {activeWritingTaskEval
                      ? activeWritingTaskEval.status === 'scored' &&
                        activeWritingTaskEval.score !== null
                        ? `${activeWritingTaskEval.score}/100 · ${activeWritingTaskEval.cefr ?? evaluation.indicative_band}`
                        : 'Chưa đủ dữ liệu'
                      : `${evaluation.writing.score}/100 · ${evaluation.writing.cefr ?? evaluation.indicative_band}`}
                  </span>
                )}
              </div>

              {hasDualWritingResults && (
                <div
                  className="aw-trf-task-tabs"
                  role="tablist"
                  aria-label="Chọn bài viết"
                  data-testid="ai-writing-result-tabs"
                >
                  {(['overview', 'task1', 'task2'] as const).map((id) => {
                    const task = writingTasksEval.find((t) => t.task_id === id);
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={writingViewTab === id}
                        data-active={writingViewTab === id ? 'true' : undefined}
                        className="aw-trf-task-tab"
                        onClick={() => setWritingViewTab(id)}
                      >
                        {task ? (
                          <>
                            {id === 'task1' ? 'Bài 1' : 'Bài 2'} ({Math.round(task.weight * 100)}%)
                            <small>
                              {task.status === 'scored' && task.score !== null ? (
                                <>
                                  {task.score}/100 · {task.cefr ?? '—'}
                                </>
                              ) : (
                                'Chưa chấm'
                              )}
                            </small>
                          </>
                        ) : (
                          'Tổng hợp'
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {displayedWritingStatus === 'scored' && displayedWritingCriteria ? (
                <>
                  <div className="flex flex-col">
                    {WRITING_CRITERIA_LABELS.map(({ key, label }) => {
                      const crit = displayedWritingCriteria[key];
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
                            {feedbackText(crit.note_vi)}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <p className="m-0 rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] px-3 py-2.5 text-xs leading-relaxed text-[color:var(--aw-text)]">
                    {feedbackText(displayedWritingFeedback)}
                  </p>

                  {displayedCorrections.length > 0 && (
                    <div className="flex flex-col gap-2" data-testid="ai-writing-corrections">
                      <h4 className="m-0 text-xs font-semibold text-[color:var(--aw-text)]">
                        Gợi ý chỉnh sửa
                      </h4>
                      <div className="flex flex-col gap-2">
                        {displayedCorrections.map((item, idx) => (
                          <div key={`${item.original}-${idx}`} className="aw-ai-correction-item">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              {item.task_id && (
                                <span className="aw-trf-task-tag">
                                  {item.task_id === 'task1' ? 'Bài 1' : 'Bài 2'}
                                </span>
                              )}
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
                    {feedbackText(displayedWritingFeedback)}
                  </p>
                  {!isFallbackGrading &&
                    displayedWritingStatus === 'pending_ai_retry' &&
                    onRetryGrading && (
                      <button
                        type="button"
                        className="journey-button button-outline quick-check-fit"
                        disabled={busy || retryingGrading}
                        onClick={onRetryGrading}
                      >
                        <IconRefresh size={14} stroke={1.8} aria-hidden="true" />
                        <span>{retryingGrading ? 'Đang chấm lại…' : 'Chấm lại bài viết'}</span>
                      </button>
                    )}
                </div>
              )}

              {hasAnyDraft && (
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
                  {showDraft &&
                    (hasDualWritingResults || submittedDrafts.task2.trim().length > 0 ? (
                      <div className="flex flex-col gap-2.5" data-testid="ai-submitted-drafts">
                        {submittedDrafts.task1.trim().length > 0 && (
                          <div className="rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] p-3">
                            <div className="mb-1.5 text-xs font-semibold text-[color:var(--aw-text)] tabular-nums">
                              Bài 1 ({countAiEnglishWords(submittedDrafts.task1)} từ)
                            </div>
                            <p
                              className="m-0 text-xs leading-relaxed whitespace-pre-wrap text-[color:var(--aw-text)]"
                              lang="en"
                            >
                              {submittedDrafts.task1}
                            </p>
                          </div>
                        )}
                        {submittedDrafts.task2.trim().length > 0 && (
                          <div className="rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] p-3">
                            <div className="mb-1.5 text-xs font-semibold text-[color:var(--aw-text)] tabular-nums">
                              Bài 2 ({countAiEnglishWords(submittedDrafts.task2)} từ)
                            </div>
                            <p
                              className="m-0 text-xs leading-relaxed whitespace-pre-wrap text-[color:var(--aw-text)]"
                              lang="en"
                            >
                              {submittedDrafts.task2}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p
                        className="m-0 rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] p-3 text-xs leading-relaxed whitespace-pre-wrap text-[color:var(--aw-text)]"
                        lang="en"
                      >
                        {submittedDrafts.task1}
                      </p>
                    ))}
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
                    Xem đáp án {exam.questions.length} câu
                  </button>
                </div>
              </div>
            </section>
          </div>

          {roadmapLoading && !framework && (
            <div className="aw-trf-panel text-xs text-[color:var(--aw-muted)]" role="status">
              Đang tải lộ trình…
            </div>
          )}
          {roadmap?.framework && (
            <div id="aw-results-roadmap" tabIndex={-1}>
              <StudentRoadmapContent roadmap={roadmap} variant="assessment" />
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4" data-testid="ai-review-workspace">
          <section
            className="aw-trf-panel"
            aria-label="Văn bản tham chiếu trong bài thi"
            data-testid="ai-review-passages"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <h2 className="aw-trf-section-title">
                  {allPassages.length > 1
                    ? `Văn bản trong bài thi (${allPassages.length} văn bản)`
                    : `Bài đọc hiểu (${allPassages[0]?.label ?? ''})`}
                </h2>
                {allPassages.length === 1 && allPassages[0] && (
                  <span className="text-sm font-semibold text-[color:var(--aw-text)]" lang="en">
                    {allPassages[0].heading}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hasAnyTranslation && (
                  <button
                    type="button"
                    className="aw-cbt-flag-btn"
                    aria-expanded={showTranslation}
                    onClick={() => {
                      setPassagesOpen(true);
                      setShowTranslation((open) => !open);
                    }}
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

                {allPassages.length > 1 && (
                  <button
                    type="button"
                    className="aw-cbt-flag-btn"
                    aria-expanded={passagesOpen}
                    onClick={() => setPassagesOpen((open) => !open)}
                  >
                    <span>{passagesOpen ? 'Thu gọn văn bản' : 'Mở văn bản'}</span>
                    <IconChevronDown
                      size={14}
                      stroke={1.8}
                      className="aw-replay-chevron"
                      data-open={passagesOpen ? 'true' : 'false'}
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>
            </div>

            {passagesOpen && (
              <>
                {allPassages.length > 1 && (
                  <div
                    className="aw-review-passage-tabs"
                    role="group"
                    aria-label="Chọn văn bản xem lại"
                  >
                    <button
                      type="button"
                      className="aw-review-passage-tab"
                      data-active={selectedPassageId === 'all' ? 'true' : undefined}
                      onClick={() => setSelectedPassageId('all')}
                    >
                      Tất cả ({allPassages.length})
                    </button>
                    {passageTabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        className="aw-review-passage-tab"
                        data-active={selectedPassageId === tab.id ? 'true' : undefined}
                        onClick={() => setSelectedPassageId(tab.id)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-col gap-3">
                  {visibleReviewPassages.map((passage) => (
                    <article
                      key={passage.id}
                      className={
                        allPassages.length > 1
                          ? 'flex flex-col gap-2 rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-canvas)] p-3.5'
                          : 'flex flex-col gap-2'
                      }
                      data-testid={`ai-review-passage-${passage.id}`}
                    >
                      {allPassages.length > 1 && (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-xs text-[color:var(--aw-muted)]">
                            {passage.label}
                          </span>
                          <h3
                            className="m-0 text-sm font-semibold text-[color:var(--aw-text)]"
                            lang="en"
                          >
                            {passage.heading}
                          </h3>
                        </div>
                      )}
                      <p className="aw-cbt-passage-body" data-wide="true" lang="en">
                        {renderReviewPassageBody(passage)}
                      </p>
                      {showTranslation && passage.translation_vi && (
                        <div className="rounded-md border border-[color:var(--aw-border)] bg-[color:var(--aw-surface)] px-3.5 py-2.5 text-xs leading-relaxed text-[color:var(--aw-muted)]">
                          <strong className="mb-1 block font-semibold text-[color:var(--aw-text)]">
                            Bản dịch tiếng Việt:
                          </strong>
                          {passage.translation_vi}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </>
            )}
          </section>

          <div className="aw-review-filter-bar" role="group" aria-label="Lọc câu hỏi xem lại">
            <button
              type="button"
              className="aw-review-filter-btn"
              data-active={reviewFilter === 'all' ? 'true' : undefined}
              onClick={() => setReviewFilter('all')}
            >
              Tất cả ({exam.questions.length})
            </button>
            <button
              type="button"
              className="aw-review-filter-btn"
              data-active={reviewFilter === 'wrong' ? 'true' : undefined}
              onClick={() => setReviewFilter('wrong')}
            >
              Câu sai ({wrongCount})
            </button>
            {availableSectionFilters.map((tab) => (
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
                const linkedPassage = q.passage_id ? passageById.get(q.passage_id) : undefined;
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
                          {AI_SECTION_LABELS_VI[q.section]}
                        </span>
                        {linkedPassage && allPassages.length > 1 && (
                          <span className="text-[color:var(--aw-muted)]">
                            · {linkedPassage.heading}
                          </span>
                        )}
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
