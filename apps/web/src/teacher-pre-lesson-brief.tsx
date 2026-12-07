import { useEffect, useRef, useState } from 'react';
import { IconCheck, IconClipboardPlus, IconRefresh, IconSparkles } from '@tabler/icons-react';
import { AI_REQUEST_TIMEOUT_MS, request, useAction, useLoad } from './api';
import type { Output } from './api';
import { Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export type PreLessonBriefResponse = Output<'/api/v1/lessons/{id}/pre-lesson-brief'>;
export type PreLessonBriefContent = NonNullable<PreLessonBriefResponse['brief']>;
type LessonAgenda = Output<'/api/v1/lessons/{id}/agenda'>;

export function formatPreBriefAgendaFocus(brief: PreLessonBriefContent): {
  focus_prompt: string;
  warmup_tasks: string;
} {
  return {
    focus_prompt: (brief.suggested_agenda_focus ?? '').trim().slice(0, 1000),
    warmup_tasks: (brief.warmup_script_5min ?? '').trim().slice(0, 1000),
  };
}

export function TeacherPreLessonBriefCard({
  lessonId,
  canApplyAgenda = true,
  onAgendaApplied,
  compact = false,
}: {
  lessonId: string;
  canApplyAgenda?: boolean;
  onAgendaApplied?: () => void;
  compact?: boolean;
}) {
  const action = useAction();
  const [overrideData, setOverrideData] = useState<PreLessonBriefResponse | null>(null);
  const [agendaAppliedNotice, setAgendaAppliedNotice] = useState('');
  const latestLessonIdRef = useRef(lessonId);
  latestLessonIdRef.current = lessonId;

  useEffect(() => {
    setOverrideData(null);
    setAgendaAppliedNotice('');
  }, [lessonId]);

  const briefLoad = useLoad(`teacher-pre-brief:${lessonId}`, (signal) =>
    request<PreLessonBriefResponse>(`/lessons/${encodeURIComponent(lessonId)}/pre-lesson-brief`, {
      signal,
    }),
  );

  const agendaLoad = useLoad(
    canApplyAgenda ? `teacher-pre-brief-agenda:${lessonId}` : '',
    async (signal) => {
      if (!canApplyAgenda) return null;
      return request<LessonAgenda>(`/lessons/${encodeURIComponent(lessonId)}/agenda`, {
        signal,
      }).catch(() => null);
    },
  );

  const data = overrideData ?? (briefLoad.result.state === 'ready' ? briefLoad.result.data : null);
  const agenda: LessonAgenda | null =
    agendaLoad.result.state === 'ready' ? agendaLoad.result.data : null;

  function handleGenerate(force: boolean) {
    const targetLessonId = lessonId;
    setAgendaAppliedNotice('');
    void action.run(async () => {
      const next = await action.send<PreLessonBriefResponse>(
        `/lessons/${encodeURIComponent(targetLessonId)}/pre-lesson-brief/generate`,
        {
          method: 'POST',
          timeoutMs: AI_REQUEST_TIMEOUT_MS,
          body: force ? { force: true } : {},
        },
      );
      if (latestLessonIdRef.current === targetLessonId) {
        setOverrideData(next);
      }
    });
  }

  function handleApplyToAgenda() {
    if (!data?.brief || !agenda?.can_edit_focus) return;
    const targetLessonId = lessonId;
    setAgendaAppliedNotice('');
    const formatted = formatPreBriefAgendaFocus(data.brief);
    void action.run(async () => {
      await action.send(`/lessons/${encodeURIComponent(targetLessonId)}/agenda`, {
        method: 'PUT',
        body: {
          version: agenda.version,
          focus_prompt: formatted.focus_prompt,
          warmup_tasks: formatted.warmup_tasks,
        },
      });
      if (latestLessonIdRef.current !== targetLessonId) return;
      setAgendaAppliedNotice('Đã chèn trọng tâm và kịch bản khởi động vào Agenda buổi học.');
      agendaLoad.reload();
      onAgendaApplied?.();
    });
  }

  if (briefLoad.result.state === 'loading' && !data) {
    return (
      <Card className="section-gap border-border bg-card">
        <CardContent className="flex flex-col gap-3 p-5">
          <Skeleton className="h-5 w-52" />
          <div className="grid grid-cols-3 gap-2">
            <Skeleton className="h-14 rounded-lg" />
            <Skeleton className="h-14 rounded-lg" />
            <Skeleton className="h-14 rounded-lg" />
          </div>
          <Skeleton className="h-24 rounded-lg" />
        </CardContent>
      </Card>
    );
  }

  if (briefLoad.result.state === 'error' && !data) {
    return (
      <Card className="section-gap border-border bg-card">
        <CardContent className="flex flex-col gap-3 p-5">
          <Notice error>{briefLoad.result.message}</Notice>
          <Button type="button" variant="outline" size="sm" onClick={briefLoad.reload}>
            Thử tải lại tóm tắt buổi học
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!data || !data.metrics) return null;
  const m = data.metrics;
  const fsrsTopLapses = Array.isArray(m.fsrs_top_lapses) ? m.fsrs_top_lapses : [];
  const recentErrorCategories = Array.isArray(m.recent_error_categories)
    ? m.recent_error_categories
    : [];
  const progressHighlights = Array.isArray(data.brief?.progress_highlights)
    ? data.brief.progress_highlights
    : [];
  const topGaps = Array.isArray(data.brief?.top_gaps) ? data.brief.top_gaps : [];

  return (
    <Card className={compact ? 'border-border bg-card' : 'section-gap border-border bg-card'}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">Tóm tắt nhanh trước buổi học (1-1)</CardTitle>
              {data.brief && (
                <Badge variant={data.is_stale ? 'secondary' : 'outline'}>
                  {data.is_stale
                    ? 'Có dữ liệu mới'
                    : data.provider_name === 'deterministic_fallback'
                      ? 'Tổng hợp tự động'
                      : 'AI Pre-brief'}
                </Badge>
              )}
            </div>
            <CardDescription>
              Tổng hợp tự động tiến độ thi thử, thẻ FSRS và bài tập giữa 2 buổi học.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {data.brief ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={action.busy}
                onClick={() => handleGenerate(true)}
              >
                <IconRefresh data-icon="inline-start" aria-hidden="true" />
                {action.busy ? 'Đang tạo lại…' : 'Tạo lại'}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={action.busy}
                onClick={() => handleGenerate(false)}
              >
                <IconSparkles data-icon="inline-start" aria-hidden="true" />
                {action.busy ? 'Đang tổng hợp…' : 'Tạo tóm tắt AI'}
              </Button>
            )}
            {canApplyAgenda && data.brief && (
              <Button
                type="button"
                size="sm"
                disabled={action.busy || !agenda?.can_edit_focus}
                title={
                  agenda?.can_edit_focus
                    ? 'Chèn trọng tâm và kịch bản 5 phút vào Agenda buổi học'
                    : 'Chỉ áp dụng được khi buổi học còn quyền chỉnh sửa Agenda'
                }
                onClick={handleApplyToAgenda}
              >
                <IconClipboardPlus data-icon="inline-start" aria-hidden="true" />
                Đưa vào Agenda
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {action.error && <Notice error>{action.error}</Notice>}
        {agendaAppliedNotice && <Notice>{agendaAppliedNotice}</Notice>}

        {/* 3 KPI Strip */}
        <div className="grid gap-2.5 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-muted/35 p-3">
            <p className="m-0 text-xs text-muted-foreground">Đề thi gần nhất</p>
            <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
              {m.latest_exam
                ? `${m.latest_exam.percent_score}% (${m.latest_exam.cefr_level})`
                : 'Chưa có bài thi'}
            </p>
            {m.latest_exam && (
              <p className="m-0 mt-0.5 truncate text-xs text-muted-foreground">
                {m.latest_exam.paper_title}
              </p>
            )}
          </div>
          <div className="rounded-lg border border-border bg-muted/35 p-3">
            <p className="m-0 text-xs text-muted-foreground">Thẻ FSRS đến hạn / hay quên</p>
            <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
              {m.fsrs_due_count ?? 0} đến hạn · {m.fsrs_at_risk_count ?? 0} hay quên
            </p>
            {fsrsTopLapses.length > 0 && (
              <p className="m-0 mt-0.5 truncate text-xs text-muted-foreground">
                VD: {fsrsTopLapses[0]}
              </p>
            )}
          </div>
          <div className="rounded-lg border border-border bg-muted/35 p-3">
            <p className="m-0 text-xs text-muted-foreground">Bài tập giữa 2 buổi</p>
            <p className="mt-1 text-sm font-semibold text-foreground tabular-nums">
              {m.assignments_completed_count ?? 0} xong · {m.assignments_pending_count ?? 0} mở
              {(m.assignments_overdue_count ?? 0) > 0
                ? ` · ${m.assignments_overdue_count} trễ hạn`
                : ''}
            </p>
            {recentErrorCategories.length > 0 && (
              <p className="m-0 mt-0.5 truncate text-xs text-muted-foreground">
                Lỗi hay gặp: {recentErrorCategories.join(', ')}
              </p>
            )}
          </div>
        </div>

        {data.brief ? (
          <div className="flex flex-col gap-3">
            <div className="rounded-lg border border-border bg-card p-3">
              <p className="m-0 mb-1.5 text-xs font-semibold text-primary">Tiến bộ nổi bật</p>
              <ul className="m-0 flex flex-col gap-1 pl-4 text-xs text-foreground">
                {progressHighlights.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-3">
              <p className="m-0 mb-2 text-xs font-semibold text-foreground">
                Top {topGaps.length} lỗ hổng cần xử lý trong buổi
              </p>
              <div className="flex flex-col gap-2">
                {topGaps.map((gap, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col gap-0.5 rounded-md border border-border/70 bg-muted/25 p-2.5 text-xs"
                  >
                    <p className="m-0 font-semibold text-foreground">{gap.area}</p>
                    <p className="m-0 text-muted-foreground">Bằng chứng: {gap.evidence}</p>
                    <p className="m-0 text-primary">Gợi ý dạy: {gap.action}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs">
              <p className="m-0 mb-1 font-semibold text-foreground">Kịch bản 5 phút khởi động</p>
              <p className="m-0 leading-relaxed text-foreground">{data.brief.warmup_script_5min}</p>
              <p className="m-0 mt-2 inline-flex items-center gap-1 text-muted-foreground">
                <IconCheck size={14} className="shrink-0 text-primary" aria-hidden="true" />
                <span>Trọng tâm Agenda đề xuất: {data.brief.suggested_agenda_focus}</span>
              </p>
            </div>
          </div>
        ) : (
          <p className="m-0 text-xs text-muted-foreground">
            Nhấn <strong>Tạo tóm tắt AI</strong> để hệ thống tổng hợp Top 3 lỗ hổng và kịch bản 5
            phút đầu buổi (tự động dự phòng bằng quy tắc học thuật nếu AI đang tắt).
          </p>
        )}
      </CardContent>
    </Card>
  );
}
