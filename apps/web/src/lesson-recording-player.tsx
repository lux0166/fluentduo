import { useId } from 'react';
import { IconDownload, IconPlayerPlay, IconVideo } from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Lesson, Output } from './api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

type RecordingResponse = Output<'/api/v1/lessons/{id}/recording'>;

const VALID_RECORDING_STATUSES = new Set(['none', 'recording', 'processing', 'ready', 'failed']);

function normalizeRecordingResponse(raw: unknown): RecordingResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<RecordingResponse>;
  if (
    typeof candidate.lesson_id !== 'string' ||
    typeof candidate.recording_status !== 'string' ||
    !VALID_RECORDING_STATUSES.has(candidate.recording_status)
  ) {
    return null;
  }
  return {
    lesson_id: candidate.lesson_id,
    provider:
      candidate.provider === 'livekit' || candidate.provider === 'daily'
        ? candidate.provider
        : null,
    recording_status: candidate.recording_status,
    duration_seconds:
      typeof candidate.duration_seconds === 'number' ? candidate.duration_seconds : null,
    stream_url: typeof candidate.stream_url === 'string' ? candidate.stream_url : null,
  };
}

function formatDurationLabel(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins <= 0) return `${secs} giây`;
  return secs > 0 ? `${mins} phút ${secs} giây` : `${mins} phút`;
}

export function LessonRecordingPlayer({
  lessonId,
  status,
  compact = false,
}: {
  lessonId: string;
  status?: Lesson['status'];
  compact?: boolean;
}) {
  const titleId = useId();
  const { result } = useLoad(
    `lesson-recording:${lessonId}`,
    async (signal) => {
      try {
        const raw = await request<unknown>(`/lessons/${encodeURIComponent(lessonId)}/recording`, {
          signal,
        });
        return normalizeRecordingResponse(raw);
      } catch {
        return null;
      }
    },
    { retainOnReload: true },
  );

  const recording = result.state === 'ready' ? result.data : null;
  if (!recording || recording.recording_status === 'none') {
    return null;
  }

  if (recording.recording_status === 'recording' || recording.recording_status === 'processing') {
    return (
      <div
        data-testid="lesson-recording-player"
        className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
      >
        <IconVideo size={16} stroke={1.75} aria-hidden="true" />
        <span>
          {recording.recording_status === 'recording'
            ? 'Buổi học đang được ghi hình.'
            : 'Bản ghi buổi học đang được xử lý, vui lòng quay lại sau ít phút.'}
        </span>
      </div>
    );
  }

  if (recording.recording_status === 'failed') {
    if (compact || status === 'cancelled') return null;
    return (
      <div
        data-testid="lesson-recording-player"
        className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
      >
        Không thể tạo bản ghi cho buổi học này.
      </div>
    );
  }

  if (!recording.stream_url) return null;

  return (
    <Card className="section-gap" data-testid="lesson-recording-player" aria-labelledby={titleId}>
      <CardContent className="flex flex-col gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <IconPlayerPlay size={18} stroke={2} aria-hidden="true" className="text-primary" />
            <h2 id={titleId} className="text-base font-semibold tracking-tight text-foreground">
              Bản ghi buổi học
            </h2>
            {recording.duration_seconds !== null && (
              <Badge variant="secondary" className="pill">
                {formatDurationLabel(recording.duration_seconds)}
              </Badge>
            )}
          </div>
          <Button variant="outline" size="sm" asChild>
            <a href={recording.stream_url} download={`buoi-hoc-${lessonId}.webm`}>
              <IconDownload data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Tải video</span>
            </a>
          </Button>
        </div>
        <video
          controls
          preload="metadata"
          src={recording.stream_url}
          className="w-full max-h-[360px] rounded-xl border border-border bg-black"
        >
          Trình duyệt của bạn không hỗ trợ phát video trực tiếp.
        </video>
      </CardContent>
    </Card>
  );
}
