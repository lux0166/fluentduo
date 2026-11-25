import type { MouseEvent } from 'react';
import type { Lesson } from './api';
import {
  assignTrackLanes,
  availabilityGeometry,
  blockGeometry,
  classifyLessonStatus,
  computeGapLabel,
  computeSlotPrefillFromRatio,
  formatBlockTime,
  shouldShowGapLabel,
  timelineStatusLabels,
} from './teacher-schedule-data';
import type { ClippedAvailability, TimelineStatus } from './teacher-schedule-data';

export function ScheduleTrackCanvas({
  day,
  lessons,
  availabilities,
  timelineWindow,
  trackMinWidth,
  showNowLine,
  nowLeftPct,
  nowMs,
  selectedLessonId,
  getLessonLabel,
  onSelectLesson,
  onAddSlot,
  onSelectAvailability,
}: {
  day: string;
  lessons: readonly Lesson[];
  availabilities: readonly ClippedAvailability[];
  timelineWindow: { startHour: number; endHour: number; hours: readonly number[] };
  trackMinWidth: number;
  showNowLine: boolean;
  nowLeftPct: number;
  nowMs: number;
  selectedLessonId: string | null;
  getLessonLabel: (lesson: Lesson) => string;
  onSelectLesson: (lesson: Lesson, button: HTMLButtonElement) => void;
  onAddSlot?: ((prefill: { starts_at: string; ends_at: string }) => void) | undefined;
  onSelectAvailability?: ((availabilityId: string) => void) | undefined;
}) {
  const placed = assignTrackLanes(lessons);
  const laneCount = Math.max(1, ...placed.map((entry) => entry.lane + 1));

  function handleCanvasClick(event: MouseEvent<HTMLDivElement>) {
    if (!onAddSlot) return;
    if (event.target instanceof Element && event.target.closest('button, a')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    onAddSlot(
      computeSlotPrefillFromRatio(day, ratio, timelineWindow.startHour, timelineWindow.endHour),
    );
  }

  const lastInLane = new Map<number, { lesson: Lesson; rightPct: number }>();

  return (
    <div
      className={'schedule-track-canvas' + (onAddSlot ? ' is-interactive' : '')}
      style={{ minHeight: `${Math.max(66, laneCount * 56 + 10)}px` }}
      title={onAddSlot ? 'Nhấn vào vùng trống để thêm giờ rảnh' : undefined}
      onClick={handleCanvasClick}
    >
      <div className="schedule-hour-guides" aria-hidden="true">
        {timelineWindow.hours.slice(0, -1).map((hour) => (
          <div key={hour} className="schedule-hour-guide" />
        ))}
      </div>

      {showNowLine && (
        <div className="schedule-now-line" style={{ left: `${nowLeftPct}%` }} aria-hidden="true" />
      )}

      {availabilities.map((band) => {
        const geom = availabilityGeometry(
          band.startsAt,
          band.endsAt,
          timelineWindow.startHour,
          timelineWindow.endHour,
        );
        if (!geom) return null;
        return onSelectAvailability ? (
          <button
            key={band.id}
            type="button"
            className="schedule-availability-band is-interactive"
            style={{
              left: `${geom.leftPct}%`,
              width: `${geom.widthPct}%`,
            }}
            aria-label={`Sửa khung giờ rảnh ${formatBlockTime(band.startsAt, band.endsAt)}`}
            title={`Giờ rảnh ${formatBlockTime(band.startsAt, band.endsAt)} · Nhấn để sửa hoặc xóa`}
            onClick={(event) => {
              event.stopPropagation();
              onSelectAvailability(band.availabilityId);
            }}
          />
        ) : (
          <div
            key={band.id}
            className="schedule-availability-band"
            style={{
              left: `${geom.leftPct}%`,
              width: `${geom.widthPct}%`,
            }}
            aria-hidden="true"
          />
        );
      })}

      {placed.map(({ lesson, lane }) => {
        const geom = blockGeometry(
          lesson.starts_at,
          lesson.ends_at,
          timelineWindow.startHour,
          timelineWindow.endHour,
        );
        const status: TimelineStatus = classifyLessonStatus(lesson, nowMs);
        const label = getLessonLabel(lesson);
        const timeText = formatBlockTime(lesson.starts_at, lesson.ends_at);
        const prev = lastInLane.get(lane);
        const gap = prev ? computeGapLabel(prev.lesson.ends_at, lesson.starts_at) : null;
        const gapPlacement =
          gap && prev ? shouldShowGapLabel(prev.rightPct, geom.leftPct, trackMinWidth, gap) : null;
        const minBlockWidthPct = (44 / Math.max(1, trackMinWidth)) * 100;
        const visualRightPct = Math.min(
          100,
          geom.leftPct + Math.max(geom.widthPct, minBlockWidthPct),
        );
        lastInLane.set(lane, { lesson, rightPct: visualRightPct });

        return (
          <div key={lesson.id}>
            {gap && gapPlacement?.visible && (
              <span
                className="schedule-gap-label"
                style={{
                  left: `${gapPlacement.centerPct}%`,
                  top: `${lane * 54 + 24}px`,
                }}
                aria-hidden="true"
              >
                {gap}
              </span>
            )}
            <button
              type="button"
              className={
                'schedule-block status-' +
                status +
                (selectedLessonId === lesson.id ? ' is-selected' : '')
              }
              style={{
                left: `${geom.leftPct}%`,
                width: `${geom.widthPct}%`,
                top: `${lane * 54 + 9}px`,
              }}
              title={`${label} · ${timeText} · ${timelineStatusLabels[status]}`}
              aria-label={`${label}, ${timeText}, ${timelineStatusLabels[status]}`}
              aria-expanded={selectedLessonId === lesson.id}
              onClick={(event) => onSelectLesson(lesson, event.currentTarget)}
            >
              <span className="schedule-block-copy">
                {label}
                <span className="schedule-block-time">{timeText}</span>
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
