import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import {
  IconCheck,
  IconChevronRight,
  IconExternalLink,
  IconLink,
  IconMessage,
  IconX,
} from '@tabler/icons-react';
import { Link } from 'react-router';
import { request, safeHttpsUrl, useLoad } from './api';
import type { Lesson } from './api';
import { fullDay } from './dates';
import { meetingLinkLabel } from './learner-schedule-utils';
import {
  avatarTone,
  classifyLessonStatus,
  computePopoverPosition,
  formatPopoverTime,
  isTriggerVisibleInViewport,
  studentInitials,
  timelineStatusLabels,
} from './teacher-schedule-data';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function LessonDetailPopover({
  lesson,
  studentName,
  courseTitle,
  hasProfile,
  canEditMeeting,
  nowMs,
  triggerRef,
  scrollContainerRef,
  onClose,
  onEditMeeting,
  onCompleteLesson,
  onRescheduleLesson,
  onCancelLesson,
}: {
  lesson: Lesson;
  studentName: string;
  courseTitle: string;
  hasProfile: boolean;
  canEditMeeting: boolean;
  nowMs: number;
  triggerRef: RefObject<HTMLButtonElement | null>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  onClose: (restoreFocus?: boolean, fromOutsidePointer?: boolean) => void;
  onEditMeeting: (lesson: Lesson) => void;
  onCompleteLesson?: ((lesson: Lesson) => void) | undefined;
  onRescheduleLesson?: ((lesson: Lesson) => void) | undefined;
  onCancelLesson?: ((lesson: Lesson) => void) | undefined;
}) {
  const newTabHintId = useId();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);

  const shouldFetchActions = lesson.status === 'scheduled' && canEditMeeting;
  const detailLoad = useLoad(
    shouldFetchActions ? 'popover-lesson:' + lesson.id + ':' + lesson.version : '',
    async (signal) => {
      if (!shouldFetchActions) return null;
      try {
        return await request<Lesson>('/lessons/' + encodeURIComponent(lesson.id), { signal });
      } catch {
        return null;
      }
    },
  );
  const fetchedLesson =
    detailLoad.result.state === 'ready' &&
    detailLoad.result.data &&
    detailLoad.result.data.id === lesson.id &&
    typeof detailLoad.result.data.starts_at === 'string' &&
    typeof detailLoad.result.data.ends_at === 'string'
      ? detailLoad.result.data
      : null;
  const resolvedLesson = fetchedLesson ?? lesson;
  const actions = resolvedLesson.actions;
  const isScheduled = resolvedLesson.status === 'scheduled';
  const canEditMeetingResolved =
    canEditMeeting && isScheduled && (actions?.can_edit_meeting ?? true);
  const isOverdue = isScheduled && canEditMeeting && nowMs >= Date.parse(resolvedLesson.ends_at);
  const resolvedHasNotes = resolvedLesson.has_notes ?? lesson.has_notes;

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (window.innerWidth <= 720) {
      setStyle(undefined);
      return;
    }
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover || !trigger.isConnected) {
      onClose(false);
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const scrollContainer = scrollContainerRef.current;
    const scrollRect = scrollContainer?.getBoundingClientRect() ?? null;
    const stickyRect =
      scrollContainer?.querySelector('.schedule-sticky-col')?.getBoundingClientRect() ?? null;
    const visibleContainerRect = scrollRect
      ? {
          left: stickyRect ? Math.max(scrollRect.left, stickyRect.right) : scrollRect.left,
          right: scrollRect.right,
        }
      : null;
    const headerRect =
      document.querySelector('.shell-header.teacher-topbar')?.getBoundingClientRect() ?? null;
    const topInset =
      headerRect && headerRect.top <= 4 && headerRect.bottom > 0 ? headerRect.bottom : 0;
    const viewport = { width: window.innerWidth, height: window.innerHeight };

    if (!isTriggerVisibleInViewport(triggerRect, visibleContainerRect, viewport, topInset)) {
      onClose(false);
      return;
    }

    const popRect = popover.getBoundingClientRect();
    const pos = computePopoverPosition(
      triggerRect,
      {
        width: popRect.width || 344,
        height: popRect.height || 320,
      },
      viewport,
    );
    setStyle({
      top: `${pos.top}px`,
      left: `${pos.left}px`,
      maxHeight: `${pos.maxHeight}px`,
    });
  }, [onClose, scrollContainerRef, triggerRef]);

  useLayoutEffect(() => {
    updatePosition();
  }, [
    updatePosition,
    lesson.id,
    lesson.meeting_url,
    lesson.status,
    actions?.can_reschedule,
    actions?.cancellation,
  ]);

  useEffect(() => {
    closeBtnRef.current?.focus({ preventScroll: true });
  }, [lesson.id]);

  useEffect(() => {
    const popover = popoverRef.current;

    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        onClose(false);
        return;
      }
      if (document.querySelector('dialog[open]')) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose(true);
        return;
      }
      if (event.key === 'Tab' && popoverRef.current) {
        const focusables = [
          ...popoverRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ].filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey) {
          if (
            document.activeElement === first ||
            !popoverRef.current.contains(document.activeElement)
          ) {
            event.preventDefault();
            last?.focus();
          }
        } else if (
          document.activeElement === last ||
          !popoverRef.current.contains(document.activeElement)
        ) {
          event.preventDefault();
          first?.focus();
        }
      }
    }

    function onPointerDown(event: PointerEvent) {
      if (document.querySelector('dialog[open]')) {
        return;
      }
      if (
        event.target instanceof Node &&
        !popoverRef.current?.contains(event.target) &&
        !triggerRef.current?.contains(event.target)
      ) {
        onClose(false, true);
      }
    }

    function onReposition(event?: Event) {
      if (event?.type === 'scroll' && event.target === popoverRef.current) return;
      updatePosition();
    }

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onReposition, { passive: true });
    window.addEventListener('scroll', onReposition, { capture: true, passive: true });

    let resizeObserver: ResizeObserver | undefined;
    if (popover && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => updatePosition());
      resizeObserver.observe(popover);
    }

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
      resizeObserver?.disconnect();
    };
  }, [onClose, triggerRef, updatePosition]);

  const status = classifyLessonStatus(resolvedLesson, nowMs);
  const meetingLink = safeHttpsUrl(resolvedLesson.meeting_url);

  return (
    <>
      <div className="lesson-popover-backdrop" aria-hidden="true" onClick={() => onClose(false)} />
      <div
        ref={popoverRef}
        className="lesson-popover"
        role="dialog"
        aria-modal="true"
        aria-label="Chi tiết nhanh buổi học"
        style={style}
      >
        <div className="lesson-popover-head">
          <span
            className={'lesson-popover-initials tone-' + avatarTone(resolvedLesson.student_id)}
            aria-hidden="true"
          >
            {studentInitials(studentName)}
          </span>
          <div className="lesson-popover-title">
            <strong>{studentName}</strong>
            <span>{courseTitle}</span>
          </div>
          <span className={'lesson-popover-status status-' + status}>
            <span className="status-dot" aria-hidden="true" />
            {timelineStatusLabels[status]}
          </span>
          <button
            ref={closeBtnRef}
            type="button"
            className="lesson-popover-close"
            aria-label="Đóng chi tiết nhanh"
            onClick={() => onClose(true)}
          >
            <IconX size={17} aria-hidden="true" />
          </button>
        </div>

        <dl className="lesson-popover-meta">
          <div>
            <dt>Thời gian</dt>
            <dd>
              {formatPopoverTime(resolvedLesson.starts_at, resolvedLesson.ends_at)} ·{' '}
              {fullDay(resolvedLesson.starts_at)}
            </dd>
          </div>
          <div>
            <dt>Học viên</dt>
            <dd className="lesson-popover-student-cell">
              <span
                className={
                  'lesson-popover-mini-avatar tone-' + avatarTone(resolvedLesson.student_id)
                }
                aria-hidden="true"
              >
                {studentInitials(studentName)}
              </span>
              <span>{studentName}</span>
            </dd>
          </div>
          <div>
            <dt>Phòng học</dt>
            <dd className="lesson-popover-meeting-cell">
              {meetingLink ? (
                <>
                  <a
                    className="lesson-popover-ext"
                    href={meetingLink.href}
                    title={meetingLink.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-describedby={newTabHintId}
                  >
                    <IconCheck size={14} className="meta-ok-icon" aria-hidden="true" />
                    <span>{meetingLinkLabel(meetingLink.host)}</span>
                    <IconExternalLink size={13} aria-hidden="true" />
                  </a>
                  <span id={newTabHintId} className="sr-only">
                    Mở trong tab mới
                  </span>
                </>
              ) : (
                <span className="meta-warn">
                  <span className="meta-warn-dot" aria-hidden="true" />
                  Chưa có liên kết
                </span>
              )}
              {canEditMeetingResolved && (
                <button
                  type="button"
                  className="lesson-popover-inline-btn"
                  onClick={() => onEditMeeting(resolvedLesson)}
                >
                  <IconLink size={14} aria-hidden="true" />
                  <span>{meetingLink ? 'Sửa link' : 'Thêm link'}</span>
                </button>
              )}
            </dd>
          </div>
          <div>
            <dt>Nhận xét</dt>
            <dd>
              {resolvedHasNotes ? (
                <span className="meta-ok">
                  <IconCheck size={14} className="meta-ok-icon" aria-hidden="true" />
                  Đã lưu nhận xét
                </span>
              ) : (
                <span className="meta-warn">
                  <span className="meta-warn-dot" aria-hidden="true" />
                  Chưa ghi nhận xét
                </span>
              )}
            </dd>
          </div>
        </dl>

        {(isOverdue ||
          (isScheduled && actions?.can_reschedule) ||
          (isScheduled && actions?.cancellation)) && (
          <div className="lesson-popover-secondary-actions">
            {isOverdue && onCompleteLesson && (
              <button
                type="button"
                className="button secondary lesson-popover-action-btn"
                onClick={() => onCompleteLesson(resolvedLesson)}
              >
                Xác nhận kết thúc
              </button>
            )}
            {isScheduled && actions?.can_reschedule && onRescheduleLesson && (
              <button
                type="button"
                className="button secondary lesson-popover-action-btn"
                onClick={() => onRescheduleLesson(resolvedLesson)}
              >
                Đổi giờ học
              </button>
            )}
            {isScheduled && actions?.cancellation && onCancelLesson && (
              <button
                type="button"
                className="button secondary lesson-popover-action-btn"
                onClick={() => onCancelLesson(resolvedLesson)}
              >
                Hủy buổi học
              </button>
            )}
          </div>
        )}

        <div className="lesson-popover-actions">
          <Link
            className="button primary lesson-popover-primary"
            to={'/teacher/buoi-hoc/' + resolvedLesson.id}
          >
            <span>Mở buổi học</span>
            <IconChevronRight size={16} aria-hidden="true" />
          </Link>
          {hasProfile && (
            <Link
              className="button secondary lesson-popover-secondary"
              to={'/teacher/hoc-vien?ho-so=' + resolvedLesson.enrollment_id}
            >
              <IconMessage size={16} aria-hidden="true" />
              <span>Hồ sơ học viên</span>
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
