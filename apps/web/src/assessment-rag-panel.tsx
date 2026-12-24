import { useState, type FormEvent, type ReactNode } from 'react';
import {
  IconAlertTriangle,
  IconArrowUpRight,
  IconBook2,
  IconCheck,
  IconFileText,
  IconScale,
} from '@tabler/icons-react';
import { ApiError, request, useAction, useLoad, type Output } from './api';
import { errorMessage } from './copy';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Notice } from './ui';

export type AssessmentRagView = Output<'/api/v1/lessons/{id}/assessment-rag'>;
type CriterionKey = 'task_achievement' | 'coherence' | 'lexical_resource' | 'grammar_accuracy';
type TaskId = 'task1' | 'task2';
type CriterionRating = AssessmentRagView['slots'][number]['ratings'][number];
type GuidanceCitation = CriterionRating['guidance'][number];
type AssessmentRagFeedbackEntry = AssessmentRagView['feedback'][number];

export interface SavedFeedbackSnapshot {
  feedback_id: string;
  task_id: TaskId;
  criterion: CriterionKey;
  teacher_score: number;
  error_tag: string;
  rationale: string;
  revision: number;
  state: AssessmentRagFeedbackEntry['state'];
}

export interface FeedbackDraft {
  teacherScore: string;
  errorTag: string;
  rationale: string;
}

const CRITERIA_ORDER: readonly CriterionKey[] = [
  'task_achievement',
  'coherence',
  'lexical_resource',
  'grammar_accuracy',
];

const CRITERION_META: Record<CriterionKey, { label: string; code: string }> = {
  task_achievement: { label: 'Đáp ứng yêu cầu', code: 'TA' },
  coherence: { label: 'Mạch lạc', code: 'CC' },
  lexical_resource: { label: 'Từ vựng', code: 'LR' },
  grammar_accuracy: { label: 'Ngữ pháp', code: 'GRA' },
};

const TASK_META: Record<TaskId, { short: string }> = {
  task1: { short: 'Bài 1' },
  task2: { short: 'Bài 2' },
};

const ERROR_TAG_OPTIONS: readonly { value: string; label: string }[] = [
  { value: 'missing_time', label: 'Thiếu giờ họp' },
  { value: 'missing_day', label: 'Thiếu ngày họp' },
  { value: 'missing_reason', label: 'Thiếu lý do' },
  { value: 'missing_next_step', label: 'Thiếu bước tiếp theo' },
  { value: 'paraphrase_missed', label: 'Bỏ sót diễn đạt tương đương' },
  { value: 'over_penalized_grammar', label: 'Trừ nhầm Ngữ pháp' },
  { value: 'other', label: 'Khác' },
];

const STATUS_META: Record<
  AssessmentRagView['status'],
  { label: string; variant: 'success' | 'warning' | 'info' | 'outline' | 'destructive' }
> = {
  none: { label: 'Chưa chấm', variant: 'outline' },
  queued: { label: 'Chờ xử lý', variant: 'info' },
  running: { label: 'Đang chấm', variant: 'info' },
  complete: { label: 'Hoàn tất', variant: 'success' },
  partial: { label: 'Thiếu dữ liệu', variant: 'warning' },
  stale: { label: 'Đã cũ hoặc thu hồi căn cứ', variant: 'warning' },
  cancelled: { label: 'Đã hủy', variant: 'outline' },
  failed: { label: 'Lỗi xử lý', variant: 'destructive' },
};

const ARM_LABELS: Record<NonNullable<AssessmentRagView['arm']>, string> = {
  M3: 'Chuẩn gốc',
  M4a: 'Quy tắc',
  M4b: 'Quy tắc + Ví dụ',
};

function formatRaterLabel(model: string, slot: 'A' | 'B'): string {
  switch (model) {
    case 'nvidia/nemotron-3.5-lightning-30b-a3b':
      return 'Nemotron';
    case 'qwen/qwen4-35b-a3b':
      return 'Qwen';
    case 'poolside/laguna-xs-2.1':
      return 'Laguna XS 2.1';
    default:
      return slot === 'A' ? 'Bộ chấm A' : 'Bộ chấm B';
  }
}

function pairKey(taskId: TaskId, criterion: CriterionKey): string {
  return `${taskId}:${criterion}`;
}

export function feedbackScopeKey(
  lessonId: string,
  evidenceVersion: number,
  taskId: TaskId,
  criterion: CriterionKey,
): string {
  return `${lessonId}:ev${evidenceVersion}:${pairKey(taskId, criterion)}`;
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, score));
}

export function parseTeacherScore(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 100 ? parsed : null;
}

export function buildFeedbackMap(
  view: AssessmentRagView,
  localSaved?: Readonly<Record<string, SavedFeedbackSnapshot>>,
): Map<string, SavedFeedbackSnapshot> {
  const merged = new Map<string, SavedFeedbackSnapshot>();
  for (const entry of view.feedback ?? []) {
    const key = pairKey(entry.task_id, entry.criterion);
    const existing = merged.get(key);
    if (!existing || entry.revision > existing.revision) {
      merged.set(key, {
        feedback_id: entry.feedback_id,
        task_id: entry.task_id,
        criterion: entry.criterion,
        teacher_score: entry.teacher_score,
        error_tag: entry.error_tag,
        rationale: entry.rationale,
        revision: entry.revision,
        state: entry.state,
      });
    }
  }
  if (localSaved) {
    for (const [key, entry] of Object.entries(localSaved)) {
      const existing = merged.get(key);
      if (!existing || entry.revision > existing.revision) {
        merged.set(key, entry);
      }
    }
  }
  return merged;
}

export function defaultFeedbackDraft(cell: PairedCriterionSummary | null): FeedbackDraft {
  const scores = [cell?.slotA?.rating.score ?? null, cell?.slotB?.rating.score ?? null].filter(
    (value): value is number => value !== null,
  );
  const teacherScore =
    scores.length > 0
      ? String(Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length))
      : '';
  return {
    teacherScore,
    errorTag: 'other',
    rationale: '',
  };
}

export function resolveFeedbackFormValues(
  cell: PairedCriterionSummary | null,
  saved: SavedFeedbackSnapshot | null,
  draft: FeedbackDraft | undefined,
): FeedbackDraft {
  if (draft) return draft;
  if (saved) {
    return {
      teacherScore: String(saved.teacher_score),
      errorTag: saved.error_tag,
      rationale: saved.rationale,
    };
  }
  return defaultFeedbackDraft(cell);
}

export interface PairedCriterionSummary {
  taskId: TaskId;
  criterion: CriterionKey;
  slotA: { model: string; label: string; rating: CriterionRating } | null;
  slotB: { model: string; label: string; rating: CriterionRating } | null;
  gap: number | null;
  needsReview: boolean;
  revokedOrAbstained: boolean;
  quotes: string[];
  evidenceKind: CriterionRating['evidence_kind'];
  guidance: GuidanceCitation[];
}

export function resolveActiveMatrixCell(
  matrix: readonly PairedCriterionSummary[],
  selection: { taskId: TaskId; criterion: CriterionKey } | null,
): PairedCriterionSummary | null {
  const defaultFocused =
    matrix.find((m) => m.needsReview) ??
    matrix.find((m) => m.taskId === 'task1' && m.criterion === 'task_achievement') ??
    matrix[0] ??
    null;
  if (!selection) return defaultFocused;
  return (
    matrix.find((m) => m.taskId === selection.taskId && m.criterion === selection.criterion) ??
    defaultFocused
  );
}

export function buildPairedMatrix(view: AssessmentRagView): PairedCriterionSummary[] {
  const slotA = view.slots.find((s) => s.slot === 'A') ?? view.slots[0] ?? null;
  const slotB = view.slots.find((s) => s.slot === 'B') ?? null;
  const items: PairedCriterionSummary[] = [];

  for (const taskId of ['task1', 'task2'] as const) {
    for (const criterion of CRITERIA_ORDER) {
      const rA = slotA?.ratings.find((r) => r.task_id === taskId && r.criterion === criterion);
      const rB = slotB?.ratings.find((r) => r.task_id === taskId && r.criterion === criterion);
      if (!rA && !rB) continue;

      const scoreA = rA?.score ?? null;
      const scoreB = rB?.score ?? null;
      const gap = scoreA !== null && scoreB !== null ? Math.abs(scoreA - scoreB) : null;
      const needsReview = Boolean(
        rA?.needs_review || rB?.needs_review || (gap !== null && gap >= 10),
      );
      const revokedOrAbstained = Boolean((rA && rA.score === null) || (rB && rB.score === null));

      const quoteSet = new Set<string>();
      for (const q of [...(rA?.quotes ?? []), ...(rB?.quotes ?? [])]) {
        if (q.trim()) quoteSet.add(q);
      }

      const guidanceMap = new Map<string, GuidanceCitation>();
      for (const g of [...(rA?.guidance ?? []), ...(rB?.guidance ?? [])]) {
        if (!guidanceMap.has(g.chunk_id)) guidanceMap.set(g.chunk_id, g);
      }
      const guidance = [...guidanceMap.values()].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'rule' ? -1 : 1;
        return a.source_key.localeCompare(b.source_key);
      });

      const primaryEvidence =
        rA?.evidence_kind === 'abstain' || rB?.evidence_kind === 'abstain'
          ? 'abstain'
          : rA?.evidence_kind === 'missing_requirement' ||
              rB?.evidence_kind === 'missing_requirement'
            ? 'missing_requirement'
            : 'cited';

      items.push({
        taskId,
        criterion,
        slotA:
          slotA && rA
            ? {
                model: slotA.actual_model,
                label: formatRaterLabel(slotA.actual_model, 'A'),
                rating: rA,
              }
            : null,
        slotB:
          slotB && rB
            ? {
                model: slotB.actual_model,
                label: formatRaterLabel(slotB.actual_model, 'B'),
                rating: rB,
              }
            : null,
        gap,
        needsReview,
        revokedOrAbstained,
        quotes: [...quoteSet],
        evidenceKind: primaryEvidence,
        guidance,
      });
    }
  }

  return items;
}

function CalibrationScaleBar({
  scoreA,
  scoreB,
  needsReview,
}: {
  scoreA: number | null;
  scoreB: number | null;
  needsReview: boolean;
}) {
  if (scoreA === null && scoreB === null) {
    return (
      <div className="h-1.5 w-full rounded-full bg-status-warning-border/45" aria-hidden="true" />
    );
  }
  const values = [scoreA, scoreB].filter((v): v is number => v !== null).map(clampScore);
  const low = Math.min(...values);
  const high = Math.max(...values);
  return (
    <div className="relative h-1.5 w-full rounded-full bg-muted" aria-hidden="true">
      <div
        className={`absolute inset-y-0 left-0 rounded-full ${
          needsReview ? 'bg-status-warning-fg/40' : 'bg-primary/25'
        }`}
        style={{ width: `${high}%` }}
      />
      {values.length === 2 && high > low && (
        <div
          className={`absolute inset-y-0 rounded-full ${
            needsReview ? 'bg-status-warning-fg' : 'bg-primary'
          }`}
          style={{ left: `${low}%`, width: `${Math.max(2, high - low)}%` }}
        />
      )}
      {scoreA !== null && (
        <span
          className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background bg-primary"
          style={{ left: `${clampScore(scoreA)}%` }}
        />
      )}
      {scoreB !== null && (
        <span
          className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background bg-chart-3"
          style={{ left: `${clampScore(scoreB)}%` }}
        />
      )}
    </div>
  );
}

function GuidanceList({ guidance }: { guidance: readonly GuidanceCitation[] }) {
  if (guidance.length === 0) {
    return (
      <div className="rounded-lg border border-status-warning-border bg-status-warning-bg px-3 py-2 text-xs text-status-warning-fg">
        Không có căn cứ hiệu lực.
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {guidance.map((g) => (
        <div
          key={g.chunk_id}
          className="flex flex-col gap-1 rounded-lg border border-border bg-background px-3 py-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <Badge variant={g.kind === 'rule' ? 'info' : 'secondary'}>
              {g.kind === 'rule' ? 'Quy tắc' : 'Ví dụ'}
            </Badge>
            <code className="rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
              [{g.source_key} v{g.version}]
            </code>
          </div>
          <p className="m-0 leading-relaxed text-foreground">{g.body}</p>
        </div>
      ))}
    </div>
  );
}

function QuoteBlock({
  quotes,
  evidenceKind,
}: {
  quotes: readonly string[];
  evidenceKind: CriterionRating['evidence_kind'];
}) {
  if (quotes.length > 0) {
    return (
      <div className="flex flex-col gap-1.5">
        {quotes.map((q, idx) => (
          <blockquote
            key={idx}
            lang="en"
            className="m-0 rounded-r-lg border-l-2 border-primary/70 bg-muted/35 px-3 py-2 text-xs italic leading-relaxed text-foreground"
          >
            “{q}”
          </blockquote>
        ))}
      </div>
    );
  }
  return (
    <p className="m-0 rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
      {evidenceKind === 'missing_requirement'
        ? 'Không thấy câu đáp ứng yêu cầu trong toàn bài.'
        : 'Chưa có câu trích hợp lệ.'}
    </p>
  );
}

export function AssessmentRagContent({
  view,
  selectedKey,
  savedFeedbackByPair,
  onSelectPair,
  onOpenInspector,
  feedbackControls,
}: {
  view: AssessmentRagView;
  selectedKey?: string;
  savedFeedbackByPair?: ReadonlyMap<string, SavedFeedbackSnapshot>;
  onSelectPair?: (taskId: TaskId, criterion: CriterionKey) => void;
  onOpenInspector?: (taskId: TaskId, criterion: CriterionKey) => void;
  feedbackControls?: ReactNode;
}) {
  const matrix = buildPairedMatrix(view);
  const byKey = new Map(matrix.map((item) => [pairKey(item.taskId, item.criterion), item]));
  const feedbackMap = savedFeedbackByPair ?? buildFeedbackMap(view);

  const defaultFocused =
    matrix.find((m) => m.needsReview) ??
    matrix.find((m) => m.taskId === 'task1' && m.criterion === 'task_achievement') ??
    matrix[0] ??
    null;
  const focused = (selectedKey ? byKey.get(selectedKey) : undefined) ?? defaultFocused;

  const totalCells = matrix.length;
  const groundedCells = matrix.filter((m) => !m.revokedOrAbstained && m.guidance.length > 0).length;
  const groundingPct = totalCells > 0 ? Math.round((groundedCells / totalCells) * 100) : 0;
  const reviewCount = matrix.filter((m) => m.needsReview).length;
  const gaps = matrix.map((m) => m.gap).filter((g): g is number => g !== null);
  const maxGap = gaps.length > 0 ? Math.max(...gaps) : null;
  const meanGap =
    gaps.length > 0 ? (gaps.reduce((sum, v) => sum + v, 0) / gaps.length).toFixed(1) : null;
  const statusInfo = STATUS_META[view.status];

  const hasTask1 = matrix.some((m) => m.taskId === 'task1');
  const hasTask2 = matrix.some((m) => m.taskId === 'task2');
  const visibleTasks: TaskId[] = [
    ...(hasTask1 ? (['task1'] as const) : []),
    ...(hasTask2 ? (['task2'] as const) : []),
  ];

  const slotALabel = view.slots.find((s) => s.slot === 'A')
    ? formatRaterLabel(view.slots.find((s) => s.slot === 'A')?.actual_model ?? '', 'A')
    : 'A';
  const slotBLabel = view.slots.find((s) => s.slot === 'B')
    ? formatRaterLabel(view.slots.find((s) => s.slot === 'B')?.actual_model ?? '', 'B')
    : null;

  return (
    <section
      className="flex min-w-0 scroll-mt-20 flex-col overflow-hidden rounded-xl border border-border border-t-2 border-t-primary/80 bg-card shadow-sm"
      aria-label="Đối chiếu căn cứ chấm QA"
      data-testid="assessment-rag-qa-panel"
    >
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/20 px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <IconScale size={16} className="shrink-0 text-primary" aria-hidden="true" />
            <h4 className="m-0 text-sm font-semibold tracking-tight text-foreground">
              Đối chiếu căn cứ
            </h4>
            <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
          </div>
          <p className="m-0 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <span>{view.arm ? ARM_LABELS[view.arm] : 'QA'}</span>
            {view.manifest_hash ? (
              <span
                className="font-mono text-[11px] tabular-nums"
                title={`Snapshot: ${view.manifest_hash}`}
              >
                · #{view.manifest_hash.slice(0, 8)}
              </span>
            ) : null}
          </p>
        </div>
        {focused && onOpenInspector && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 shrink-0"
            data-testid="assessment-rag-open-inspector"
            onClick={() => onOpenInspector(focused.taskId, focused.criterion)}
          >
            Chi tiết
            <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
          </Button>
        )}
      </div>

      {/* Quantitative Summary Strip */}
      {totalCells > 0 && (
        <div className="grid grid-cols-2 divide-y divide-border border-b border-border bg-background/70 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="flex flex-col gap-1 px-3.5 py-2">
            <span className="text-[11px] font-medium text-muted-foreground">Căn cứ</span>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-foreground tabular-nums">
                {groundedCells}/{totalCells}
              </span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {groundingPct}%
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                className={`h-full rounded-full ${
                  groundingPct === 100 ? 'bg-status-success-fg' : 'bg-status-warning-fg'
                }`}
                style={{ width: `${groundingPct}%` }}
              />
            </div>
          </div>

          <div className="flex flex-col gap-0.5 px-3.5 py-2">
            <span className="text-[11px] font-medium text-muted-foreground">Lệch |Δ|</span>
            <span className="text-sm font-semibold text-foreground tabular-nums">
              {maxGap !== null ? `Tối đa ${maxGap}` : '—'}
            </span>
            {meanGap !== null && (
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                TB {meanGap}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-0.5 px-3.5 py-2">
            <span className="text-[11px] font-medium text-muted-foreground">Cần xem lại</span>
            <span
              className={
                reviewCount > 0
                  ? 'text-sm font-semibold text-status-warning-fg tabular-nums'
                  : 'text-sm font-semibold text-status-success-fg tabular-nums'
              }
            >
              {reviewCount} tiêu chí
            </span>
          </div>

          <div className="flex flex-col gap-0.5 px-3.5 py-2">
            <span className="text-[11px] font-medium text-muted-foreground">Mô hình</span>
            <span className="truncate text-sm font-semibold text-foreground">
              {slotBLabel ? `${slotALabel} · ${slotBLabel}` : slotALabel}
            </span>
          </div>
        </div>
      )}

      {/* Compact 4x2 Calibration Matrix */}
      {totalCells > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left text-xs tabular-nums">
            <caption className="sr-only">Ma trận điểm đối chiếu theo tiêu chí và bài viết</caption>
            <thead>
              <tr className="border-b border-border bg-muted/15 text-[11px] text-muted-foreground">
                <th
                  scope="col"
                  className="w-[168px] whitespace-nowrap px-3 py-2 font-semibold text-foreground sm:px-4"
                >
                  Tiêu chí
                </th>
                {visibleTasks.map((tId) => (
                  <th
                    key={tId}
                    scope="col"
                    className="min-w-[192px] whitespace-nowrap px-3 py-2 font-semibold text-foreground"
                  >
                    <span>{TASK_META[tId].short}</span>
                    <span className="ml-1.5 font-normal text-muted-foreground">
                      ({slotBLabel ? `${slotALabel} / ${slotBLabel}` : slotALabel})
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/75">
              {CRITERIA_ORDER.map((criterion) => {
                const hasRow = visibleTasks.some((tId) => byKey.has(pairKey(tId, criterion)));
                if (!hasRow) return null;
                const meta = CRITERION_META[criterion];
                return (
                  <tr key={criterion} className="transition-colors hover:bg-muted/15">
                    <th
                      scope="row"
                      className="whitespace-nowrap px-3 py-2 align-middle font-medium text-foreground sm:px-4"
                    >
                      <div className="flex items-center gap-2">
                        <span className="inline-flex min-w-9 shrink-0 justify-center rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                          {meta.code}
                        </span>
                        <span className="whitespace-nowrap text-xs font-medium text-foreground">
                          {meta.label}
                        </span>
                      </div>
                    </th>
                    {visibleTasks.map((tId) => {
                      const cellKey = pairKey(tId, criterion);
                      const cell = byKey.get(cellKey);
                      if (!cell) {
                        return (
                          <td key={tId} className="px-3 py-2 text-muted-foreground">
                            —
                          </td>
                        );
                      }
                      const isActive = focused?.taskId === tId && focused?.criterion === criterion;
                      const scoreA = cell.slotA?.rating.score ?? null;
                      const scoreB = cell.slotB?.rating.score ?? null;
                      const scoreText = cell.revokedOrAbstained
                        ? 'Chưa chấm'
                        : cell.slotB
                          ? `${scoreA ?? '—'} / ${scoreB ?? '—'}`
                          : `${scoreA ?? '—'}/100`;
                      const citeCodes = cell.guidance.map((g) => `[${g.source_key} v${g.version}]`);
                      const saved = feedbackMap.get(cellKey);

                      return (
                        <td key={tId} className="px-2 py-1.5 align-middle">
                          <button
                            type="button"
                            data-testid={`rag-matrix-cell-${tId}-${criterion}`}
                            onClick={() => {
                              onSelectPair?.(tId, criterion);
                              onOpenInspector?.(tId, criterion);
                            }}
                            className={`flex min-h-11 w-full cursor-pointer flex-col items-stretch justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              isActive
                                ? 'border-primary/70 bg-primary/5 shadow-xs'
                                : cell.needsReview
                                  ? 'border-status-warning-border bg-status-warning-bg/45 hover:bg-status-warning-bg/75'
                                  : 'border-transparent hover:border-border hover:bg-muted/35'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between gap-1.5">
                              <span className="whitespace-nowrap text-xs font-semibold text-foreground">
                                {scoreText}
                              </span>
                              {cell.needsReview ? (
                                <Badge variant="warning" className="shrink-0">
                                  Cần xem lại
                                </Badge>
                              ) : cell.gap !== null && cell.gap > 0 ? (
                                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                                  Δ{cell.gap}
                                </span>
                              ) : (
                                <IconCheck
                                  size={13}
                                  className="shrink-0 text-status-success-fg"
                                  aria-hidden="true"
                                />
                              )}
                            </div>

                            <CalibrationScaleBar
                              scoreA={scoreA}
                              scoreB={scoreB}
                              needsReview={cell.needsReview}
                            />

                            <div className="flex flex-wrap items-center gap-1">
                              {citeCodes.length === 0 ? (
                                <span className="whitespace-nowrap text-[11px] text-status-warning-fg">
                                  Không có căn cứ hiệu lực
                                </span>
                              ) : (
                                citeCodes.slice(0, 2).map((code) => (
                                  <code
                                    key={code}
                                    className="whitespace-nowrap rounded bg-muted/70 px-1 py-0.5 font-mono text-[10px] text-muted-foreground"
                                  >
                                    {code}
                                  </code>
                                ))
                              )}
                              {citeCodes.length > 2 && (
                                <span className="font-mono text-[10px] text-muted-foreground">
                                  +{citeCodes.length - 2}
                                </span>
                              )}
                              {saved && (
                                <span
                                  className="ml-auto whitespace-nowrap rounded border border-status-success-border bg-status-success-bg px-1.5 py-0.5 font-mono text-[10px] font-medium text-status-success-fg"
                                  data-testid={`rag-matrix-saved-${tId}-${criterion}`}
                                >
                                  Đã lưu v{saved.revision}
                                </span>
                              )}
                            </div>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Focused Single-Criterion Preview */}
      {focused && (
        <div
          className="flex flex-col gap-2.5 border-t border-border bg-muted/15 px-4 py-3"
          data-testid="assessment-rag-spotlight"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                {CRITERION_META[focused.criterion].code}
              </span>
              <span className="text-xs font-semibold text-foreground">
                {TASK_META[focused.taskId].short} · {CRITERION_META[focused.criterion].label}
              </span>
              {focused.needsReview && <Badge variant="warning">Cần xem lại</Badge>}
            </div>
            {focused.slotA && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {focused.slotA.label}:{' '}
                <strong className="text-foreground">
                  {focused.slotA.rating.score !== null
                    ? `${focused.slotA.rating.score}/100`
                    : 'Chưa chấm'}
                </strong>
                {focused.slotB ? (
                  <>
                    {' · '}
                    {focused.slotB.label}:{' '}
                    <strong className="text-foreground">
                      {focused.slotB.rating.score !== null
                        ? `${focused.slotB.rating.score}/100`
                        : 'Chưa chấm'}
                    </strong>
                  </>
                ) : null}
              </span>
            )}
          </div>

          <div className="grid gap-2.5 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <IconFileText size={14} className="text-muted-foreground" aria-hidden="true" />
                Câu trong bài
              </span>
              <QuoteBlock quotes={focused.quotes} evidenceKind={focused.evidenceKind} />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <IconBook2 size={14} className="text-muted-foreground" aria-hidden="true" />
                Hướng dẫn chấm
              </span>
              <GuidanceList guidance={focused.guidance} />
            </div>
          </div>

          <div className="flex flex-col gap-1.5 rounded-lg border border-border/80 bg-card px-3 py-2 text-xs">
            <span className="text-xs font-semibold text-foreground">Lý do</span>
            <div className="grid gap-2 sm:grid-cols-2 sm:divide-x sm:divide-border/70">
              {focused.slotA && (
                <p className="m-0 leading-relaxed text-muted-foreground">
                  <strong className="text-foreground">{focused.slotA.label}: </strong>
                  {focused.slotA.rating.reason}
                </p>
              )}
              {focused.slotB && (
                <p className="m-0 leading-relaxed text-muted-foreground sm:pl-3">
                  <strong className="text-foreground">{focused.slotB.label}: </strong>
                  {focused.slotB.rating.reason}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {feedbackControls}
    </section>
  );
}

export function AssessmentRagPanel({ lessonId }: { lessonId: string }) {
  const { result, reload } = useLoad(
    `assessment-rag:${lessonId}`,
    (signal) =>
      request<AssessmentRagView>(`/lessons/${encodeURIComponent(lessonId)}/assessment-rag`, {
        signal,
      }),
    { retainOnReload: true },
  );
  const saveFeedback = useAction();
  const [selection, setSelection] = useState<{
    lessonId: string;
    taskId: TaskId;
    criterion: CriterionKey;
  } | null>(null);
  const [openSheetLessonId, setOpenSheetLessonId] = useState<string | null>(null);

  const [draftsByScopedKey, setDraftsByScopedKey] = useState<Record<string, FeedbackDraft>>({});
  const [localSavedByScopedKey, setLocalSavedByScopedKey] = useState<
    Record<string, SavedFeedbackSnapshot>
  >({});
  const [savedNotice, setSavedNotice] = useState<{ scopedKey: string; text: string } | null>(null);
  const [errorScopedKey, setErrorScopedKey] = useState<string | null>(null);
  const [conflictScopedKey, setConflictScopedKey] = useState<string | null>(null);

  if (result.state === 'loading') {
    return (
      <section
        className="flex flex-col gap-2 border-t border-border pt-4"
        aria-label="Đối chiếu căn cứ chấm QA"
      >
        <p className="m-0 text-xs text-muted-foreground">Đang tải đối chiếu căn cứ…</p>
      </section>
    );
  }

  if (result.state === 'error') {
    return null;
  }

  const view = result.data;
  const matrix = buildPairedMatrix(view);
  const lessonSelection =
    selection && selection.lessonId === lessonId
      ? { taskId: selection.taskId, criterion: selection.criterion }
      : null;
  const activeCell = resolveActiveMatrixCell(matrix, lessonSelection);
  const activeTask: TaskId = activeCell?.taskId ?? 'task1';
  const activeCriterion: CriterionKey = activeCell?.criterion ?? 'task_achievement';
  const activeKey = pairKey(activeTask, activeCriterion);
  const activeScopedKey = feedbackScopeKey(
    lessonId,
    view.evidence_version,
    activeTask,
    activeCriterion,
  );
  const sheetOpen = openSheetLessonId === lessonId && activeCell !== null;

  const lessonLocalSaved: Record<string, SavedFeedbackSnapshot> = {};
  const scopePrefix = `${lessonId}:ev${view.evidence_version}:`;
  for (const [k, entry] of Object.entries(localSavedByScopedKey)) {
    if (k.startsWith(scopePrefix)) {
      lessonLocalSaved[k.slice(scopePrefix.length)] = entry;
    }
  }
  const savedFeedbackByPair = buildFeedbackMap(view, lessonLocalSaved);
  const activeSavedFeedback = savedFeedbackByPair.get(activeKey) ?? null;
  const hasLocalDraft = activeScopedKey in draftsByScopedKey;
  const formValues = resolveFeedbackFormValues(
    activeCell,
    activeSavedFeedback,
    draftsByScopedKey[activeScopedKey],
  );
  const parsedScore = parseTeacherScore(formValues.teacherScore);
  const scoreInvalid = formValues.teacherScore.trim().length > 0 && parsedScore === null;
  const trimmedRationaleLength = formValues.rationale.trim().length;
  const hasKnownErrorTag = ERROR_TAG_OPTIONS.some((opt) => opt.value === formValues.errorTag);
  const visibleSavedNotice = savedNotice?.scopedKey === activeScopedKey ? savedNotice.text : '';
  const visibleError = errorScopedKey === activeScopedKey ? saveFeedback.error : '';
  const showResetDraft =
    hasLocalDraft && (activeSavedFeedback !== null || conflictScopedKey === activeScopedKey);

  function updateDraft(patch: Partial<FeedbackDraft>) {
    setSavedNotice(null);
    setErrorScopedKey(null);
    saveFeedback.clearError();
    setDraftsByScopedKey((prev) => ({
      ...prev,
      [activeScopedKey]: {
        ...(prev[activeScopedKey] ?? formValues),
        ...patch,
      },
    }));
  }

  function discardDraft() {
    setDraftsByScopedKey((prev) => {
      if (!(activeScopedKey in prev)) return prev;
      const next = { ...prev };
      delete next[activeScopedKey];
      return next;
    });
    setConflictScopedKey(null);
    setErrorScopedKey(null);
    setSavedNotice(null);
    saveFeedback.clearError();
  }

  function selectPair(taskId: TaskId, criterion: CriterionKey, openSheet: boolean) {
    const exact = matrix.find((m) => m.taskId === taskId && m.criterion === criterion);
    const fallbackInTask = matrix.find((m) => m.taskId === taskId);
    const target = exact ?? fallbackInTask;
    if (!target) return;
    setSelection({ lessonId, taskId: target.taskId, criterion: target.criterion });
    setSavedNotice(null);
    setErrorScopedKey(null);
    setConflictScopedKey(null);
    saveFeedback.clearError();
    if (openSheet) setOpenSheetLessonId(lessonId);
  }

  function handleSaveFeedback(event: FormEvent) {
    event.preventDefault();
    if (!view.can_submit_feedback || !view.comparison_key || !activeCell) return;
    if (parsedScore === null) return;
    const trimmedTag = formValues.errorTag.trim();
    const trimmedRationale = formValues.rationale.trim();
    if (!trimmedTag || trimmedRationale.length < 3 || trimmedRationale.length > 1000) return;

    setSavedNotice(null);
    setErrorScopedKey(null);
    const currentTask = activeTask;
    const currentCriterion = activeCriterion;
    const currentScopedKey = feedbackScopeKey(
      lessonId,
      view.evidence_version,
      currentTask,
      currentCriterion,
    );
    const expectedRevision = activeSavedFeedback?.revision ?? 0;

    void saveFeedback.run(
      async () => {
        const res = await saveFeedback.send<{
          feedback_id: string;
          revision: number;
          state: AssessmentRagFeedbackEntry['state'];
        }>(
          `/lessons/${encodeURIComponent(lessonId)}/assessment-feedback`,
          {
            method: 'POST',
            body: {
              evidence_version: view.evidence_version,
              comparison_key: view.comparison_key,
              task_id: currentTask,
              criterion: currentCriterion,
              teacher_score: parsedScore,
              error_tag: trimmedTag,
              rationale: trimmedRationale,
              expected_revision: expectedRevision,
            },
          },
          true,
        );
        setLocalSavedByScopedKey((prev) => ({
          ...prev,
          [currentScopedKey]: {
            feedback_id: res.feedback_id,
            task_id: currentTask,
            criterion: currentCriterion,
            teacher_score: parsedScore,
            error_tag: trimmedTag,
            rationale: trimmedRationale,
            revision: res.revision,
            state: res.state,
          },
        }));
        setDraftsByScopedKey((prev) => {
          const next = { ...prev };
          delete next[currentScopedKey];
          return next;
        });
        setConflictScopedKey(null);
        setSavedNotice({
          scopedKey: currentScopedKey,
          text: `Đã lưu nhận xét thử nghiệm (bản ${res.revision}) · không đổi điểm chính.`,
        });
        reload();
      },
      (caught) => {
        setErrorScopedKey(currentScopedKey);
        if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') {
          setLocalSavedByScopedKey((prev) => {
            if (!(currentScopedKey in prev)) return prev;
            const next = { ...prev };
            delete next[currentScopedKey];
            return next;
          });
          setConflictScopedKey(currentScopedKey);
          reload();
        }
        return errorMessage(caught);
      },
    );
  }

  return (
    <>
      <AssessmentRagContent
        view={view}
        selectedKey={activeKey}
        savedFeedbackByPair={savedFeedbackByPair}
        onSelectPair={(t, c) => selectPair(t, c, false)}
        onOpenInspector={(t, c) => selectPair(t, c, true)}
      />

      <Sheet open={sheetOpen} onOpenChange={(open) => setOpenSheetLessonId(open ? lessonId : null)}>
        <SheetContent
          side="right"
          closeLabel="Đóng đối chiếu căn cứ"
          workspaceShell="teacher"
          className="w-[min(94vw,560px)]"
          data-testid="assessment-rag-inspector-sheet"
        >
          <SheetHeader>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                {CRITERION_META[activeCriterion].code}
              </span>
              <SheetTitle>
                {TASK_META[activeTask].short} · {CRITERION_META[activeCriterion].label}
              </SheetTitle>
              {activeCell?.needsReview && <Badge variant="warning">Cần xem lại</Badge>}
            </div>
            <SheetDescription>QA nội bộ · không đổi điểm chính.</SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
            {/* Compact Criterion Switcher */}
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-2">
              <div className="flex items-center gap-1.5">
                {(['task1', 'task2'] as const).map((tId) => {
                  const hasTaskData = matrix.some((m) => m.taskId === tId);
                  return (
                    <button
                      key={tId}
                      type="button"
                      disabled={!hasTaskData}
                      aria-pressed={activeTask === tId}
                      onClick={() => selectPair(tId, activeCriterion, true)}
                      className={`min-h-11 flex-1 cursor-pointer rounded-md border px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 ${
                        activeTask === tId
                          ? 'border-primary/70 bg-primary/10 font-semibold text-foreground shadow-xs'
                          : 'border-border/80 bg-background font-medium text-muted-foreground hover:border-border hover:text-foreground'
                      }`}
                    >
                      {TASK_META[tId].short}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {CRITERIA_ORDER.map((crit) => {
                  const cell = matrix.find((m) => m.taskId === activeTask && m.criterion === crit);
                  const active = activeCriterion === crit;
                  return (
                    <button
                      key={crit}
                      type="button"
                      disabled={!cell}
                      aria-pressed={active}
                      onClick={() => selectPair(activeTask, crit, true)}
                      className={`flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-md border px-2 font-mono text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 ${
                        active
                          ? 'border-primary/70 bg-primary/10 text-foreground shadow-xs'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span>{CRITERION_META[crit].code}</span>
                      {cell?.needsReview && (
                        <IconAlertTriangle
                          size={12}
                          className="text-status-warning-fg"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {activeCell && (
              <>
                {/* 2-Column Model Scores */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                    <span>Điểm 2 mô hình</span>
                    {activeCell.gap !== null && (
                      <span className="font-mono text-muted-foreground">
                        |Δ| = {activeCell.gap}
                      </span>
                    )}
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {[activeCell.slotA, activeCell.slotB].map((entry, idx) =>
                      entry ? (
                        <div
                          key={idx}
                          className="flex flex-col gap-1.5 rounded-lg border border-border bg-background p-3"
                          title={entry.model}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              {entry.label}
                            </span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {entry.rating.evidence_kind === 'missing_requirement'
                                ? 'Thiếu yêu cầu'
                                : entry.rating.evidence_kind === 'abstain'
                                  ? 'Tạm dừng'
                                  : 'Có trích dẫn'}
                            </span>
                          </div>
                          <span className="text-xl font-semibold text-foreground tabular-nums">
                            {entry.rating.score !== null
                              ? `${entry.rating.score}/100`
                              : 'Chưa chấm'}
                          </span>
                          <div
                            className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                            aria-hidden="true"
                          >
                            <div
                              className={`h-full rounded-full ${
                                idx === 0 ? 'bg-primary' : 'bg-chart-3'
                              }`}
                              style={{
                                width: `${entry.rating.score !== null ? clampScore(entry.rating.score) : 0}%`,
                              }}
                            />
                          </div>
                        </div>
                      ) : null,
                    )}
                  </div>
                </div>

                {/* Verbatim Evidence */}
                <div className="flex flex-col gap-1.5">
                  <h5 className="m-0 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <IconFileText size={14} className="text-muted-foreground" aria-hidden="true" />
                    Câu trong bài
                  </h5>
                  <QuoteBlock quotes={activeCell.quotes} evidenceKind={activeCell.evidenceKind} />
                </div>

                {/* Rubric & Approved Examples */}
                <div className="flex flex-col gap-1.5">
                  <h5 className="m-0 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <IconBook2 size={14} className="text-muted-foreground" aria-hidden="true" />
                    Hướng dẫn chấm
                  </h5>
                  <GuidanceList guidance={activeCell.guidance} />
                </div>

                {/* Model Rationales */}
                <div className="flex flex-col gap-1.5">
                  <h5 className="m-0 text-xs font-semibold text-foreground">Lý do</h5>
                  <div className="flex flex-col gap-1.5">
                    {[activeCell.slotA, activeCell.slotB].map((entry, idx) =>
                      entry ? (
                        <div
                          key={idx}
                          className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs leading-relaxed"
                        >
                          <strong className="text-foreground">{entry.label}: </strong>
                          <span className="text-muted-foreground">{entry.rating.reason}</span>
                        </div>
                      ) : null,
                    )}
                  </div>
                </div>
              </>
            )}

            {/* Separate Calibration Feedback Form */}
            {view.can_submit_feedback && view.comparison_key && activeCell ? (
              <form
                onSubmit={handleSaveFeedback}
                className="flex flex-col gap-3 border-t border-border pt-4"
                data-testid="assessment-rag-feedback-form"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Nhận xét QA · {TASK_META[activeTask].short} ·{' '}
                    {CRITERION_META[activeCriterion].code}
                  </span>
                  {activeSavedFeedback && (
                    <Badge variant="success" data-testid="assessment-rag-saved-revision">
                      Đã lưu bản {activeSavedFeedback.revision}
                    </Badge>
                  )}
                </div>

                {(view.status === 'stale' || activeCell.revokedOrAbstained) && (
                  <p
                    className="m-0 rounded-lg border border-status-warning-border bg-status-warning-bg px-3 py-2 text-xs text-status-warning-fg"
                    data-testid="assessment-rag-stale-feedback-hint"
                  >
                    {view.status === 'stale'
                      ? 'Lưu ý: căn cứ lượt chấm này đã cũ hoặc bị thu hồi.'
                      : 'Lưu ý: tiêu chí này chưa có điểm từ mô hình.'}
                  </p>
                )}

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
                    <span>Điểm (0–100)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      inputMode="numeric"
                      aria-invalid={scoreInvalid || undefined}
                      placeholder="0–100"
                      className={`min-h-11 rounded-md border bg-background px-2.5 text-sm tabular-nums ${
                        scoreInvalid ? 'border-destructive' : 'border-input'
                      }`}
                      value={formValues.teacherScore}
                      onChange={(e) => updateDraft({ teacherScore: e.target.value })}
                    />
                    {scoreInvalid && (
                      <span className="text-[11px] text-destructive">Nhập số nguyên 0–100.</span>
                    )}
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
                    <span>Nhóm lỗi</span>
                    <select
                      className="min-h-11 rounded-md border border-input bg-background px-2.5 text-xs"
                      value={formValues.errorTag}
                      onChange={(e) => updateDraft({ errorTag: e.target.value })}
                    >
                      {!hasKnownErrorTag && formValues.errorTag && (
                        <option value={formValues.errorTag}>{formValues.errorTag}</option>
                      )}
                      {ERROR_TAG_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
                  <span>Ghi chú</span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    className="rounded-md border border-input bg-background p-2.5 text-sm leading-relaxed"
                    value={formValues.rationale}
                    onChange={(e) => updateDraft({ rationale: e.target.value })}
                    placeholder="Ghi ngắn gọn căn cứ hoặc yêu cầu thiếu..."
                  />
                </label>

                {visibleSavedNotice && <Notice>{visibleSavedNotice}</Notice>}
                {visibleError && <Notice error>{visibleError}</Notice>}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {showResetDraft && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-11"
                      data-testid="assessment-rag-reset-draft"
                      onClick={discardDraft}
                    >
                      Tải bản đã lưu
                    </Button>
                  )}
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    disabled={
                      saveFeedback.busy ||
                      parsedScore === null ||
                      formValues.errorTag.trim().length === 0 ||
                      trimmedRationaleLength < 3 ||
                      trimmedRationaleLength > 1000
                    }
                  >
                    {saveFeedback.busy ? 'Đang lưu…' : 'Lưu nhận xét thử nghiệm'}
                  </Button>
                </div>
              </form>
            ) : (
              view.decision_confirmed &&
              activeCell && (
                <div
                  className="flex flex-col gap-2 border-t border-border pt-4"
                  data-testid="assessment-rag-feedback-readonly"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      Nhận xét QA · {TASK_META[activeTask].short} ·{' '}
                      {CRITERION_META[activeCriterion].code}
                    </span>
                    {activeSavedFeedback && (
                      <Badge variant="success" data-testid="assessment-rag-saved-revision">
                        Đã lưu bản {activeSavedFeedback.revision}
                      </Badge>
                    )}
                  </div>
                  <p
                    className={`m-0 rounded-lg border px-3 py-2 text-xs ${
                      view.status === 'stale' || activeCell.revokedOrAbstained
                        ? 'border-status-warning-border bg-status-warning-bg text-status-warning-fg'
                        : 'border-border bg-muted/25 text-muted-foreground'
                    }`}
                    data-testid={
                      view.status === 'stale' || activeCell.revokedOrAbstained
                        ? 'assessment-rag-stale-feedback-hint'
                        : undefined
                    }
                  >
                    {view.status === 'stale'
                      ? 'Căn cứ lượt chấm này đã cũ hoặc bị thu hồi; hiện chỉ xem.'
                      : 'Chỉ giáo viên đã xác nhận lộ trình mới gửi nhận xét QA.'}
                  </p>
                </div>
              )
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
