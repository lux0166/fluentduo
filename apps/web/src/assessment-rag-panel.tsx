import { useState, type FormEvent, type ReactNode } from 'react';
import {
  IconAlertTriangle,
  IconArrowUpRight,
  IconBook2,
  IconCheck,
  IconFileText,
  IconScale,
} from '@tabler/icons-react';
import { request, useAction, useLoad, type Output } from './api';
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

const CRITERIA_ORDER: readonly CriterionKey[] = [
  'task_achievement',
  'coherence',
  'lexical_resource',
  'grammar_accuracy',
];

const CRITERION_META: Record<CriterionKey, { label: string; code: string; domain: string }> = {
  task_achievement: { label: 'Đáp ứng yêu cầu', code: 'TA', domain: 'Nội dung & nhiệm vụ' },
  coherence: { label: 'Mạch lạc & liên kết', code: 'CC', domain: 'Cấu trúc lập luận' },
  lexical_resource: { label: 'Từ vựng', code: 'LR', domain: 'Chính xác ngữ nghĩa' },
  grammar_accuracy: { label: 'Ngữ pháp', code: 'GRA', domain: 'Cấu trúc & chính xác' },
};

const TASK_META: Record<TaskId, { short: string; label: string }> = {
  task1: { short: 'Bài 1', label: 'Bài 1 · Phản hồi email' },
  task2: { short: 'Bài 2', label: 'Bài 2 · Đề xuất lịch' },
};

const ERROR_TAG_OPTIONS: readonly { value: string; label: string }[] = [
  { value: 'missing_time', label: 'Thiếu giờ họp (missing_time)' },
  { value: 'missing_day', label: 'Thiếu ngày họp (missing_day)' },
  { value: 'missing_reason', label: 'Thiếu lý do đề xuất (missing_reason)' },
  { value: 'missing_next_step', label: 'Thiếu bước tiếp theo (missing_next_step)' },
  { value: 'paraphrase_missed', label: 'Bỏ sót cách diễn đạt tương đương' },
  { value: 'over_penalized_grammar', label: 'Trừ nhầm sang tiêu chí Ngữ pháp' },
  { value: 'other', label: 'Ghi chú hiệu chỉnh khác' },
];

const STATUS_META: Record<
  AssessmentRagView['status'],
  { label: string; variant: 'success' | 'warning' | 'info' | 'outline' | 'destructive' }
> = {
  none: { label: 'Chưa có lượt chấm thử', variant: 'outline' },
  queued: { label: 'Đang chờ xử lý', variant: 'info' },
  running: { label: 'Đang phân tích', variant: 'info' },
  complete: { label: 'Hoàn tất đối chiếu', variant: 'success' },
  partial: { label: 'Thiếu một phần dữ liệu', variant: 'warning' },
  stale: { label: 'Đã cũ hoặc thu hồi căn cứ', variant: 'warning' },
  cancelled: { label: 'Đã hủy', variant: 'outline' },
  failed: { label: 'Không thể hoàn tất', variant: 'destructive' },
};

const ARM_LABELS: Record<NonNullable<AssessmentRagView['arm']>, string> = {
  M3: 'Chuẩn gốc (không truy xuất)',
  M4a: 'Quy tắc chuẩn hóa',
  M4b: 'Quy tắc + Ví dụ đã duyệt',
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

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, score));
}

interface PairedCriterionSummary {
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

function buildPairedMatrix(view: AssessmentRagView): PairedCriterionSummary[] {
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
          className="flex flex-col gap-1.5 rounded-lg border border-border bg-background px-3 py-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <Badge variant={g.kind === 'rule' ? 'info' : 'secondary'}>
              {g.kind === 'rule' ? 'Quy tắc chấm' : 'Ví dụ chuẩn hóa'}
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
            className="m-0 rounded-r-lg border-l-2 border-primary/70 bg-muted/35 px-3 py-2.5 text-xs italic leading-relaxed text-foreground"
          >
            “{q}”
          </blockquote>
        ))}
      </div>
    );
  }
  return (
    <p className="m-0 rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
      {evidenceKind === 'missing_requirement'
        ? 'Đã rà toàn văn: chưa phát hiện câu nào đáp ứng đầy đủ yêu cầu đề bài.'
        : 'Chưa có câu trích hợp lệ.'}
    </p>
  );
}

export function AssessmentRagContent({
  view,
  selectedKey,
  onSelectPair,
  onOpenInspector,
  feedbackControls,
}: {
  view: AssessmentRagView;
  selectedKey?: string;
  onSelectPair?: (taskId: TaskId, criterion: CriterionKey) => void;
  onOpenInspector?: (taskId: TaskId, criterion: CriterionKey) => void;
  feedbackControls?: ReactNode;
}) {
  const matrix = buildPairedMatrix(view);
  const byKey = new Map(matrix.map((item) => [pairKey(item.taskId, item.criterion), item]));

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
      aria-label="Hồ sơ đối chiếu căn cứ chấm thử nghiệm QA"
      data-testid="assessment-rag-qa-panel"
    >
      {/* Academic Dossier Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-muted/20 px-4 py-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Phân tích đối chiếu · Đánh giá căn cứ học thuật
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <IconScale size={16} className="shrink-0 text-primary" aria-hidden="true" />
            <h4 className="m-0 text-sm font-semibold tracking-tight text-foreground">
              Hồ sơ đối chiếu căn cứ chấm
            </h4>
            <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
          </div>
          <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <span>
              Giao thức nguồn:{' '}
              <strong className="font-medium text-foreground">
                {view.arm ? ARM_LABELS[view.arm] : 'Thử nghiệm nội bộ'}
              </strong>
            </span>
            {view.manifest_hash ? (
              <span
                className="font-mono text-[11px] text-muted-foreground tabular-nums"
                title={`Mã bản chụp nguồn: ${view.manifest_hash}`}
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
            Mở phân tích chi tiết
            <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
          </Button>
        )}
      </div>

      {/* Quantitative Psychometric Calibration Strip */}
      {totalCells > 0 && (
        <div className="grid grid-cols-2 divide-y divide-border border-b border-border bg-background/70 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="flex flex-col gap-1 px-3.5 py-2.5">
            <span className="text-[11px] font-medium text-muted-foreground">Độ phủ căn cứ</span>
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

          <div className="flex flex-col gap-0.5 px-3.5 py-2.5">
            <span className="text-[11px] font-medium text-muted-foreground">Độ đồng thuận |Δ|</span>
            <span className="text-sm font-semibold text-foreground tabular-nums">
              {maxGap !== null ? `Tối đa ${maxGap} đ` : '—'}
            </span>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {meanGap !== null ? `Trung bình Δ ${meanGap} đ` : 'Đơn mô hình'}
            </span>
          </div>

          <div className="flex flex-col gap-0.5 px-3.5 py-2.5">
            <span className="text-[11px] font-medium text-muted-foreground">Cần thẩm định</span>
            <span
              className={
                reviewCount > 0
                  ? 'text-sm font-semibold text-status-warning-fg tabular-nums'
                  : 'text-sm font-semibold text-status-success-fg tabular-nums'
              }
            >
              {reviewCount} tiêu chí
            </span>
            <span className="text-[11px] text-muted-foreground">
              {reviewCount > 0 ? 'Ưu tiên rà soát căn cứ' : 'Đạt ngưỡng nhất quán'}
            </span>
          </div>

          <div className="flex flex-col gap-0.5 px-3.5 py-2.5">
            <span className="text-[11px] font-medium text-muted-foreground">Cặp mô hình</span>
            <span className="truncate text-sm font-semibold text-foreground">
              {slotBLabel ? `${slotALabel} · ${slotBLabel}` : slotALabel}
            </span>
            <span className="text-[11px] text-muted-foreground">2 mô hình độc lập</span>
          </div>
        </div>
      )}

      {/* Booktabs-inspired 4x2 Calibration Matrix */}
      {totalCells > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs tabular-nums">
            <caption className="sr-only">
              Ma trận điểm đối chiếu theo tiêu chí và bài viết giữa hai bộ đánh giá
            </caption>
            <thead>
              <tr className="border-b border-border bg-muted/15 text-[11px] text-muted-foreground">
                <th scope="col" className="px-4 py-2.5 font-semibold text-foreground">
                  Tiêu chí Rubric
                </th>
                {visibleTasks.map((tId) => (
                  <th key={tId} scope="col" className="px-3 py-2.5 font-semibold text-foreground">
                    <div className="flex flex-col gap-0.5">
                      <span>{TASK_META[tId].label}</span>
                      <span className="text-[10px] font-normal text-muted-foreground">
                        {slotBLabel ? `${slotALabel} / ${slotBLabel}` : slotALabel}
                      </span>
                    </div>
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
                      className="px-4 py-2.5 align-middle font-medium text-foreground"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex min-w-9 justify-center rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                          {meta.code}
                        </span>
                        <div className="flex flex-col">
                          <span className="text-xs font-medium text-foreground">{meta.label}</span>
                          <span className="text-[11px] font-normal text-muted-foreground">
                            {meta.domain}
                          </span>
                        </div>
                      </div>
                    </th>
                    {visibleTasks.map((tId) => {
                      const cell = byKey.get(pairKey(tId, criterion));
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

                      return (
                        <td key={tId} className="px-2 py-1.5 align-middle">
                          <button
                            type="button"
                            data-testid={`rag-matrix-cell-${tId}-${criterion}`}
                            onClick={() => {
                              onSelectPair?.(tId, criterion);
                              onOpenInspector?.(tId, criterion);
                            }}
                            className={`flex min-h-11 w-full cursor-pointer flex-col items-stretch justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              isActive
                                ? 'border-primary/70 bg-primary/5 shadow-xs'
                                : cell.needsReview
                                  ? 'border-status-warning-border bg-status-warning-bg/45 hover:bg-status-warning-bg/75'
                                  : 'border-transparent hover:border-border hover:bg-muted/35'
                            }`}
                          >
                            <div className="flex w-full flex-wrap items-center justify-between gap-1.5">
                              <span className="text-xs font-semibold text-foreground">
                                {scoreText}
                              </span>
                              {cell.needsReview ? (
                                <Badge variant="warning">Cần xem lại</Badge>
                              ) : cell.gap !== null && cell.gap > 0 ? (
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  Δ{cell.gap}
                                </span>
                              ) : (
                                <IconCheck
                                  size={13}
                                  className="text-status-success-fg"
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
                                <span className="text-[11px] text-status-warning-fg">
                                  Không có căn cứ hiệu lực
                                </span>
                              ) : (
                                citeCodes.slice(0, 2).map((code) => (
                                  <code
                                    key={code}
                                    className="rounded bg-muted/70 px-1 py-0.5 font-mono text-[10px] text-muted-foreground"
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

      {/* Focused Single-Criterion Academic Digest */}
      {focused && (
        <div
          className="flex flex-col gap-3 border-t border-border bg-muted/15 px-4 py-3.5"
          data-testid="assessment-rag-spotlight"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                {CRITERION_META[focused.criterion].code}
              </span>
              <span className="text-xs font-semibold text-foreground">
                Tiêu điểm đối chiếu: {TASK_META[focused.taskId].short} ·{' '}
                {CRITERION_META[focused.criterion].label}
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

          <div className="grid gap-3 md:grid-cols-2">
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

          <div className="flex flex-col gap-1.5 rounded-lg border border-border/80 bg-card px-3 py-2.5 text-xs">
            <span className="text-xs font-semibold text-foreground">Lý do</span>
            <div className="grid gap-2.5 sm:grid-cols-2 sm:divide-x sm:divide-border/70">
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

          <p className="m-0 text-[11px] text-muted-foreground">
            Chọn bất kỳ ô tiêu chí nào trên ma trận để mở bảng phân tích chuyên sâu và ghi nhận xét
            hiệu chỉnh QA.
          </p>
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
  const [selectedTask, setSelectedTask] = useState<TaskId>('task1');
  const [selectedCriterion, setSelectedCriterion] = useState<CriterionKey>('task_achievement');
  const [hasExplicitSelection, setHasExplicitSelection] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const [teacherScore, setTeacherScore] = useState('65');
  const [errorTag, setErrorTag] = useState('missing_time');
  const [rationale, setRationale] = useState('');
  const [revisionByPair, setRevisionByPair] = useState<Record<string, number>>({});
  const [savedNotice, setSavedNotice] = useState('');

  if (result.state === 'loading') {
    return (
      <section
        className="flex flex-col gap-2 border-t border-border pt-4"
        aria-label="Hồ sơ đối chiếu căn cứ chấm"
      >
        <p className="m-0 text-xs text-muted-foreground">Đang tải hồ sơ đối chiếu căn cứ…</p>
      </section>
    );
  }

  if (result.state === 'error') {
    return null;
  }

  const view = result.data;
  const matrix = buildPairedMatrix(view);
  const defaultFocused =
    matrix.find((m) => m.needsReview) ??
    matrix.find((m) => m.taskId === 'task1' && m.criterion === 'task_achievement') ??
    matrix[0] ??
    null;

  const activeTask: TaskId = hasExplicitSelection
    ? selectedTask
    : (defaultFocused?.taskId ?? 'task1');
  const activeCriterion: CriterionKey = hasExplicitSelection
    ? selectedCriterion
    : (defaultFocused?.criterion ?? 'task_achievement');
  const activeKey = pairKey(activeTask, activeCriterion);
  const activeCell =
    matrix.find((m) => m.taskId === activeTask && m.criterion === activeCriterion) ??
    defaultFocused;

  function selectPair(taskId: TaskId, criterion: CriterionKey, openSheet: boolean) {
    setSelectedTask(taskId);
    setSelectedCriterion(criterion);
    setHasExplicitSelection(true);
    setSavedNotice('');
    saveFeedback.clearError();
    if (openSheet) setSheetOpen(true);
  }

  function handleSaveFeedback(event: FormEvent) {
    event.preventDefault();
    if (!view.comparison_key) return;
    const score = Number.parseInt(teacherScore, 10);
    if (!Number.isInteger(score) || score < 0 || score > 100) return;
    setSavedNotice('');
    const currentPairKey = pairKey(activeTask, activeCriterion);
    const expectedRevision = revisionByPair[currentPairKey] ?? 0;

    void saveFeedback.run(
      async () => {
        const res = await saveFeedback.send<{ feedback_id: string; revision: number }>(
          `/lessons/${encodeURIComponent(lessonId)}/assessment-feedback`,
          {
            method: 'POST',
            body: {
              evidence_version: view.evidence_version,
              comparison_key: view.comparison_key,
              task_id: activeTask,
              criterion: activeCriterion,
              teacher_score: score,
              error_tag: errorTag.trim(),
              rationale: rationale.trim(),
              expected_revision: expectedRevision,
            },
          },
          true,
        );
        setRevisionByPair((prev) => ({ ...prev, [currentPairKey]: res.revision }));
        setRationale('');
        setSavedNotice(
          `Đã lưu nhận xét thử nghiệm (bản ${res.revision}). Không ảnh hưởng điểm chính.`,
        );
        reload();
      },
      (caught) => errorMessage(caught),
    );
  }

  return (
    <>
      <AssessmentRagContent
        view={view}
        selectedKey={activeKey}
        onSelectPair={(t, c) => selectPair(t, c, false)}
        onOpenInspector={(t, c) => selectPair(t, c, true)}
      />

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side="right"
          closeLabel="Đóng hồ sơ đối chiếu căn cứ"
          workspaceShell="teacher"
          className="w-[min(94vw,600px)]"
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
            <SheetDescription>
              Đối chiếu độc lập câu trích nguyên văn, hướng dẫn chấm và lý do giữa hai mô hình (nhật
              ký QA nội bộ).
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
            {/* Academic Criterion Switcher inside Inspector */}
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-2.5">
              <div className="flex items-center gap-1.5">
                {(['task1', 'task2'] as const).map((tId) => (
                  <button
                    key={tId}
                    type="button"
                    onClick={() => selectPair(tId, activeCriterion, true)}
                    className={`min-h-9 flex-1 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors ${
                      activeTask === tId
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {TASK_META[tId].label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {CRITERIA_ORDER.map((crit) => {
                  const cell = matrix.find((m) => m.taskId === activeTask && m.criterion === crit);
                  const active = activeCriterion === crit;
                  return (
                    <button
                      key={crit}
                      type="button"
                      onClick={() => selectPair(activeTask, crit, true)}
                      className={`flex min-h-9 cursor-pointer items-center justify-center gap-1 rounded-md border px-2 font-mono text-xs font-semibold transition-colors ${
                        active
                          ? 'border-primary bg-primary/10 text-foreground'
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
                {/* 2-Column Independent Rater Scorecards */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                    <span>Điểm hiệu chuẩn độc lập</span>
                    {activeCell.gap !== null && (
                      <span className="font-mono text-foreground">
                        Chênh lệch |Δ| = {activeCell.gap} điểm
                      </span>
                    )}
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {[activeCell.slotA, activeCell.slotB].map((entry, idx) =>
                      entry ? (
                        <div
                          key={idx}
                          className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3"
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
                                  ? 'Tạm dừng chấm'
                                  : 'Có câu trích'}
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
                <div className="flex flex-col gap-2">
                  <h5 className="m-0 text-xs font-semibold text-foreground">Lý do</h5>
                  <div className="flex flex-col gap-2">
                    {[activeCell.slotA, activeCell.slotB].map((entry, idx) =>
                      entry ? (
                        <div
                          key={idx}
                          className="rounded-lg border border-border bg-muted/20 px-3 py-2.5 text-xs leading-relaxed"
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
            {view.decision_confirmed && view.comparison_key && (
              <form
                onSubmit={handleSaveFeedback}
                className="flex flex-col gap-3 border-t border-border pt-4"
                data-testid="assessment-rag-feedback-form"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-semibold text-foreground">
                    Ghi nhận xét hiệu chỉnh cho {TASK_META[activeTask].short} ·{' '}
                    {CRITERION_META[activeCriterion].label}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Lưu vào nhật ký đối chiếu QA — tách biệt hoàn toàn với nút xác nhận lộ trình và
                    điểm chính của học viên.
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
                    <span>Điểm giáo viên (0–100)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      className="min-h-11 rounded-md border border-input bg-background px-2.5 text-sm tabular-nums"
                      value={teacherScore}
                      onChange={(e) => setTeacherScore(e.target.value)}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
                    <span>Nhóm lỗi nhận diện</span>
                    <select
                      className="min-h-11 rounded-md border border-input bg-background px-2.5 text-xs"
                      value={errorTag}
                      onChange={(e) => setErrorTag(e.target.value)}
                    >
                      {ERROR_TAG_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
                  <span>Lý do điều chỉnh</span>
                  <textarea
                    rows={3}
                    className="rounded-md border border-input bg-background p-2.5 text-sm leading-relaxed"
                    value={rationale}
                    onChange={(e) => setRationale(e.target.value)}
                    placeholder="Nêu ngắn gọn bằng chứng trong bài hoặc yêu cầu còn thiếu..."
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
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
