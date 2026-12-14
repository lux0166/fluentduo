import { IconClock, IconRefresh, IconUserCheck } from '@tabler/icons-react';
import { useLoad } from './api';
import {
  getLessonAttendanceLog,
  type LessonAttendanceEvent,
  type LessonAttendanceLogResponse,
} from './classroom-booking-api';
import { calendarDate, getUserTimezone, timeLabel, timezoneDisplayLabel } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { LoadState } from './ui';

const EVENT_LABELS: Record<LessonAttendanceEvent['event_type'], string> = {
  joined: 'Vào phòng học',
  heartbeat: 'Đang kết nối',
  left: 'Rời phòng học',
};

const ROLE_LABELS: Record<LessonAttendanceEvent['role'], string> = {
  teacher: 'Giáo viên',
  student: 'Học viên',
};

export function formatAttendanceDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  if (safe === 0) return '0 giây';
  if (safe < 60) return `${safe} giây`;
  const mins = Math.floor(safe / 60);
  const remSec = safe % 60;
  return remSec > 0 ? `${mins} phút ${remSec} giây` : `${mins} phút`;
}

function ParticipantSummary({
  label,
  joinedAt,
  leftAt,
  durationSeconds,
}: {
  label: string;
  joinedAt: string | null;
  leftAt: string | null;
  durationSeconds: number;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/35 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">{label}</span>
        <Badge variant={joinedAt ? 'success' : 'secondary'} className="tabular-nums">
          {joinedAt ? formatAttendanceDuration(durationSeconds) : 'Chưa vào phòng'}
        </Badge>
      </div>
      {joinedAt ? (
        <p className="text-muted-foreground tabular-nums">
          Vào lúc {calendarDate(joinedAt)} · {timeLabel(joinedAt)}
          {leftAt ? ` — Rời lúc ${timeLabel(leftAt)}` : ''}
        </p>
      ) : (
        <p className="text-muted-foreground">Chưa có ghi nhận kết nối trong phòng học.</p>
      )}
    </div>
  );
}

export function LessonAttendanceLogCard({
  lessonId,
  compact = false,
  hideWhenUnavailable = false,
}: {
  lessonId: string;
  compact?: boolean;
  hideWhenUnavailable?: boolean;
}) {
  const logLoad = useLoad(
    `lesson-attendance-log:${lessonId}`,
    async (signal) => {
      try {
        const res: Partial<LessonAttendanceLogResponse> = await getLessonAttendanceLog(
          lessonId,
          signal,
        );
        if (
          !res ||
          !res.summary ||
          !res.summary.teacher ||
          !res.summary.student ||
          !Array.isArray(res.events)
        ) {
          return null;
        }
        return res as LessonAttendanceLogResponse;
      } catch (caught) {
        if (signal.aborted) throw caught;
        return null as LessonAttendanceLogResponse | null;
      }
    },
    { retainOnReload: true },
  );

  const data = logLoad.result.state === 'ready' ? logLoad.result.data : null;
  const teacherSummary = data?.summary.teacher ?? null;
  const studentSummary = data?.summary.student ?? null;
  const hasAnyRecord = Boolean(
    data &&
    (data.events.length > 0 ||
      teacherSummary?.first_joined_at ||
      studentSummary?.first_joined_at ||
      (teacherSummary?.total_present_seconds ?? 0) > 0 ||
      (studentSummary?.total_present_seconds ?? 0) > 0),
  );

  if (hideWhenUnavailable && logLoad.result.state === 'ready' && !data) {
    return null;
  }

  if (compact && logLoad.result.state === 'loading' && !data) {
    return null;
  }

  if (compact && logLoad.result.state === 'ready' && !hasAnyRecord) {
    return null;
  }

  const visibleEvents = data
    ? data.events.filter((ev) => ev.event_type !== 'heartbeat').slice(-12)
    : [];

  return (
    <Card className="my-3" data-testid="lesson-attendance-log">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <IconUserCheck size={17} stroke={1.75} className="text-primary" aria-hidden="true" />
            <CardTitle className="text-sm">Nhật ký điểm danh phòng học</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Thời gian ghi nhận thực tế trong phòng học trực tuyến (
            {timezoneDisplayLabel(getUserTimezone())}).
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => logLoad.reload()}
          disabled={logLoad.result.state === 'loading'}
        >
          <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
          <span>Làm mới</span>
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {logLoad.result.state === 'loading' && !data ? (
          <LoadState />
        ) : !data ? (
          <p className="text-xs text-muted-foreground">
            Chưa thể tải nhật ký điểm danh của buổi học này.
          </p>
        ) : (
          <>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <ParticipantSummary
                label="Giáo viên"
                joinedAt={data.summary.teacher.first_joined_at}
                leftAt={data.summary.teacher.last_left_at}
                durationSeconds={data.summary.teacher.total_present_seconds}
              />
              <ParticipantSummary
                label="Học viên"
                joinedAt={data.summary.student.first_joined_at}
                leftAt={data.summary.student.last_left_at}
                durationSeconds={data.summary.student.total_present_seconds}
              />
            </div>
            {visibleEvents.length > 0 ? (
              <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <IconClock size={13} stroke={1.75} aria-hidden="true" />
                  <span>Các mốc vào / rời phòng ({visibleEvents.length})</span>
                </span>
                <ul className="m-0 flex max-h-40 list-none flex-col gap-1 overflow-y-auto p-0 text-xs">
                  {visibleEvents.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/30 px-2.5 py-1.5"
                    >
                      <span className="text-foreground">
                        <strong>{ROLE_LABELS[ev.role]}</strong> · {EVENT_LABELS[ev.event_type]}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {calendarDate(ev.occurred_at)} · {timeLabel(ev.occurred_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Chưa có sự kiện vào/rời phòng nào được ghi nhận cho buổi học này.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
