import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowUpRight,
  IconDownload,
  IconEraser,
  IconHighlight,
  IconLetterT,
  IconLine,
  IconPencil,
  IconPointer,
  IconSquare,
  IconTrash,
} from '@tabler/icons-react';
import { useLoad } from './api';
import {
  getClassroomWhiteboard,
  putClassroomWhiteboard,
  type ClassroomWhiteboardResponse,
  type ClassroomWhiteboardStroke,
  type ClassroomWhiteboardText,
} from './classroom-booking-api';
import {
  applyRemoteWhiteboardMessage,
  clampNormPoint,
  computeArrowHead,
  createWhiteboardHistory,
  hitTestStrokeOrText,
  isTruncatedWhiteboardEvent,
  isWhiteboardEmpty,
  mergeWhiteboardSnapshots,
  parseWhiteboardResponse,
  pushUndoSnapshot,
  reconcileLocalDeletedIds,
  reconcileRetrySavedSnapshot,
  redoWhiteboard,
  resolveWhiteboardDisplayColor,
  sanitizeWhiteboardPayload,
  simplifyStrokePoints,
  undoWhiteboard,
  WHITEBOARD_COLORS,
  WHITEBOARD_DEFAULT_COLOR,
  WHITEBOARD_MAX_STROKES,
  WHITEBOARD_MAX_TEXTS,
  WHITEBOARD_MAX_TEXT_LENGTH,
  WHITEBOARD_WIDTHS,
  type WhiteboardHistoryState,
  type WhiteboardRealtimeMessage,
  type WhiteboardSnapshot,
  type WhiteboardStrokeTool,
  type WhiteboardTool,
} from './classroom-whiteboard-model';
import { errorCode, errorMessage } from './copy';
import { calendarDate, timeLabel } from './dates';
import { useRealtimeStream } from './realtime';
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Input } from './components/ui/input';
import { LoadState, Notice } from './ui';

export type { WhiteboardRealtimeMessage } from './classroom-whiteboard-model';

export interface ClassroomWhiteboardProps {
  lessonId: string;
  userId: string;
  readOnly?: boolean;
  variant?: 'live' | 'archive';
  hideWhenEmpty?: boolean;
  remoteMessage?: WhiteboardRealtimeMessage | null;
  onBroadcastMessage?: (msg: WhiteboardRealtimeMessage) => void;
  className?: string;
}

const ARCHIVE_VIEWBOX_WIDTH = 1000;
const ARCHIVE_VIEWBOX_HEIGHT = 600;
const EXPORT_WIDTH = 1600;
const EXPORT_HEIGHT = 960;
const AUTOSAVE_DEBOUNCE_MS = 750;
const LASER_THROTTLE_MS = 28;
const REMOTE_LASER_TTL_MS = 1600;

interface ToolButtonDef {
  id: WhiteboardTool;
  label: string;
  renderIcon: () => React.ReactNode;
}

const TOOL_BUTTONS: readonly ToolButtonDef[] = [
  {
    id: 'pen',
    label: 'Bút vẽ',
    renderIcon: () => <IconPencil stroke={1.75} aria-hidden="true" />,
  },
  {
    id: 'highlighter',
    label: 'Dạ quang',
    renderIcon: () => <IconHighlight stroke={1.75} aria-hidden="true" />,
  },
  {
    id: 'line',
    label: 'Đường thẳng',
    renderIcon: () => <IconLine stroke={1.75} aria-hidden="true" />,
  },
  {
    id: 'arrow',
    label: 'Mũi tên',
    renderIcon: () => <IconArrowUpRight stroke={1.75} aria-hidden="true" />,
  },
  {
    id: 'rect',
    label: 'Khung chữ nhật',
    renderIcon: () => <IconSquare stroke={1.75} aria-hidden="true" />,
  },
  {
    id: 'text',
    label: 'Gõ chữ',
    renderIcon: () => <IconLetterT stroke={1.75} aria-hidden="true" />,
  },
  {
    id: 'eraser',
    label: 'Tẩy',
    renderIcon: () => <IconEraser stroke={1.75} aria-hidden="true" />,
  },
  {
    id: 'laser',
    label: 'Con trỏ laser',
    renderIcon: () => <IconPointer stroke={1.75} aria-hidden="true" />,
  },
];

function isStrokeTool(tool: WhiteboardTool): tool is WhiteboardStrokeTool {
  return (
    tool === 'pen' ||
    tool === 'highlighter' ||
    tool === 'line' ||
    tool === 'arrow' ||
    tool === 'rect'
  );
}

function createElementId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`.slice(0, 64);
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`.slice(
    0,
    64,
  );
}

function detectDarkSurface(element: HTMLElement | null): boolean {
  if (typeof document === 'undefined') return false;
  let node: HTMLElement | null = element;
  while (node) {
    const theme =
      node.getAttribute('data-theme') ??
      node.getAttribute('data-learner-theme') ??
      node.getAttribute('data-admin-theme');
    if (theme === 'dark') return true;
    if (theme === 'light') return false;
    if (node.classList.contains('dark')) return true;
    node = node.parentElement;
  }
  const root = document.documentElement;
  const body = document.body;
  return (
    root.getAttribute('data-theme') === 'dark' ||
    root.getAttribute('data-learner-theme') === 'dark' ||
    root.getAttribute('data-admin-theme') === 'dark' ||
    root.classList.contains('dark') ||
    body?.getAttribute('data-theme') === 'dark' ||
    body?.getAttribute('data-learner-theme') === 'dark' ||
    body?.getAttribute('data-admin-theme') === 'dark' ||
    Boolean(body?.classList.contains('dark'))
  );
}

function useIsDarkSurface(containerEl: HTMLElement | null): boolean {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const check = () => setDark(detectDarkSurface(containerEl));
    check();
    const observer = new MutationObserver(check);
    const opts: MutationObserverInit = {
      attributes: true,
      attributeFilter: ['data-theme', 'data-learner-theme', 'data-admin-theme', 'class'],
    };
    const targets = new Set<Element>();
    targets.add(document.documentElement);
    if (document.body) targets.add(document.body);
    let node: HTMLElement | null = containerEl;
    while (node) {
      targets.add(node);
      node = node.parentElement;
    }
    for (const target of targets) {
      observer.observe(target, opts);
    }
    return () => observer.disconnect();
  }, [containerEl]);

  return dark;
}

function drawStrokeOnContext(
  ctx: CanvasRenderingContext2D,
  stroke: ClassroomWhiteboardStroke,
  width: number,
  height: number,
  scale: number,
  darkSurface: boolean,
) {
  if (stroke.points.length === 0) return;
  const p0 = stroke.points[0];
  const pLast = stroke.points[stroke.points.length - 1];
  if (!p0 || !pLast) return;

  const displayColor = resolveWhiteboardDisplayColor(stroke.color, darkSurface);
  const lineWidth = Math.max(1, stroke.width * scale);

  ctx.save();
  ctx.strokeStyle = displayColor;
  ctx.fillStyle = displayColor;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.32 : 1;

  if (stroke.tool === 'rect' && stroke.points.length >= 2) {
    const x0 = p0.x * width;
    const y0 = p0.y * height;
    const x1 = pLast.x * width;
    const y1 = pLast.y * height;
    ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.restore();
    return;
  }

  if ((stroke.tool === 'line' || stroke.tool === 'arrow') && stroke.points.length >= 2) {
    const fromPx = { x: p0.x * width, y: p0.y * height };
    const toPx = { x: pLast.x * width, y: pLast.y * height };
    ctx.beginPath();
    ctx.moveTo(fromPx.x, fromPx.y);
    ctx.lineTo(toPx.x, toPx.y);
    ctx.stroke();

    if (stroke.tool === 'arrow') {
      const head = computeArrowHead(fromPx, toPx, Math.max(12, lineWidth * 3.4));
      if (head) {
        ctx.beginPath();
        ctx.moveTo(head.left.x, head.left.y);
        ctx.lineTo(toPx.x, toPx.y);
        ctx.lineTo(head.right.x, head.right.y);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  if (stroke.points.length === 1) {
    ctx.beginPath();
    ctx.arc(p0.x * width, p0.y * height, lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(p0.x * width, p0.y * height);
  if (stroke.points.length === 2) {
    ctx.lineTo(pLast.x * width, pLast.y * height);
  } else {
    for (let i = 1; i < stroke.points.length - 1; i += 1) {
      const curr = stroke.points[i];
      const next = stroke.points[i + 1];
      if (!curr || !next) continue;
      const midX = ((curr.x + next.x) / 2) * width;
      const midY = ((curr.y + next.y) / 2) * height;
      ctx.quadraticCurveTo(curr.x * width, curr.y * height, midX, midY);
    }
    ctx.lineTo(pLast.x * width, pLast.y * height);
  }
  ctx.stroke();
  ctx.restore();
}

function drawTextOnContext(
  ctx: CanvasRenderingContext2D,
  item: ClassroomWhiteboardText,
  width: number,
  height: number,
  scale: number,
  darkSurface: boolean,
) {
  const fontSize = Math.max(11, Math.round(item.font_size * scale));
  const lineHeight = Math.round(fontSize * 1.3);
  const lines = item.text.split('\n');
  ctx.save();
  ctx.fillStyle = resolveWhiteboardDisplayColor(item.color, darkSurface);
  ctx.font = `500 ${fontSize}px 'Be Vietnam Pro', system-ui, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  const startX = item.x * width;
  const startY = item.y * height;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line !== undefined) {
      ctx.fillText(line, startX, startY + i * lineHeight);
    }
  }
  ctx.restore();
}

function drawDotGridOnContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  darkSurface: boolean,
) {
  const spacing = 20;
  ctx.save();
  ctx.fillStyle = darkSurface ? 'rgba(148, 163, 184, 0.2)' : 'rgba(148, 163, 184, 0.34)';
  for (let y = spacing / 2; y < height; y += spacing) {
    for (let x = spacing / 2; x < width; x += spacing) {
      ctx.fillRect(x, y, 1.25, 1.25);
    }
  }
  ctx.restore();
}

function drawWhiteboardToCanvas(
  ctx: CanvasRenderingContext2D,
  snapshot: WhiteboardSnapshot,
  width: number,
  height: number,
  options: {
    darkSurface: boolean;
    draftStroke?: ClassroomWhiteboardStroke | null;
    fillBackground?: string;
    showDotGrid?: boolean;
  },
) {
  if (options.fillBackground) {
    ctx.fillStyle = options.fillBackground;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.clearRect(0, 0, width, height);
  }
  if (options.showDotGrid) {
    drawDotGridOnContext(ctx, width, height, options.darkSurface);
  }
  const scale = Math.max(0.55, Math.min(2, width / 1000));
  for (const stroke of snapshot.strokes) {
    drawStrokeOnContext(ctx, stroke, width, height, scale, options.darkSurface);
  }
  if (options.draftStroke) {
    drawStrokeOnContext(ctx, options.draftStroke, width, height, scale, options.darkSurface);
  }
  for (const item of snapshot.texts) {
    drawTextOnContext(ctx, item, width, height, scale, options.darkSurface);
  }
}

function exportSnapshotAsPng(snapshot: WhiteboardSnapshot, lessonId: string) {
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = EXPORT_WIDTH;
  canvas.height = EXPORT_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  drawWhiteboardToCanvas(ctx, snapshot, EXPORT_WIDTH, EXPORT_HEIGHT, {
    darkSurface: false,
    fillBackground: '#ffffff',
  });
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  const shortId = lessonId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8) || 'buoi-hoc';
  link.href = dataUrl;
  link.download = `bang-trang-${shortId}.png`;
  link.style.display = 'none';
  document.body?.append(link);
  link.click();
  link.remove();
}

function buildSvgPath(
  points: readonly { x: number; y: number }[],
  width: number,
  height: number,
): string {
  const first = points[0];
  if (!first) return '';
  if (points.length === 1) {
    const x = (first.x * width).toFixed(1);
    const y = (first.y * height).toFixed(1);
    return `M ${x} ${y} L ${x} ${y}`;
  }
  const parts: string[] = [`M ${(first.x * width).toFixed(1)} ${(first.y * height).toFixed(1)}`];
  for (let i = 1; i < points.length; i += 1) {
    const pt = points[i];
    if (!pt) continue;
    parts.push(`L ${(pt.x * width).toFixed(1)} ${(pt.y * height).toFixed(1)}`);
  }
  return parts.join(' ');
}

function renderArchiveStroke(stroke: ClassroomWhiteboardStroke, darkSurface: boolean) {
  const p0 = stroke.points[0];
  const pLast = stroke.points[stroke.points.length - 1];
  if (!p0 || !pLast) return null;

  const color = resolveWhiteboardDisplayColor(stroke.color, darkSurface);
  const opacity = stroke.tool === 'highlighter' ? 0.32 : 1;

  if (stroke.tool === 'rect' && stroke.points.length >= 2) {
    const x = Math.min(p0.x, pLast.x) * ARCHIVE_VIEWBOX_WIDTH;
    const y = Math.min(p0.y, pLast.y) * ARCHIVE_VIEWBOX_HEIGHT;
    const w = Math.abs(pLast.x - p0.x) * ARCHIVE_VIEWBOX_WIDTH;
    const h = Math.abs(pLast.y - p0.y) * ARCHIVE_VIEWBOX_HEIGHT;
    return (
      <rect
        key={stroke.id}
        x={x}
        y={y}
        width={w}
        height={h}
        fill="none"
        stroke={color}
        strokeWidth={stroke.width}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={opacity}
      />
    );
  }

  if ((stroke.tool === 'line' || stroke.tool === 'arrow') && stroke.points.length >= 2) {
    const from = { x: p0.x * ARCHIVE_VIEWBOX_WIDTH, y: p0.y * ARCHIVE_VIEWBOX_HEIGHT };
    const to = { x: pLast.x * ARCHIVE_VIEWBOX_WIDTH, y: pLast.y * ARCHIVE_VIEWBOX_HEIGHT };
    const head =
      stroke.tool === 'arrow' ? computeArrowHead(from, to, Math.max(12, stroke.width * 3.4)) : null;
    return (
      <g key={stroke.id} opacity={opacity}>
        <line
          x1={from.x}
          y1={from.y}
          x2={to.x}
          y2={to.y}
          stroke={color}
          strokeWidth={stroke.width}
          strokeLinecap="round"
        />
        {head && (
          <path
            d={`M ${head.left.x.toFixed(1)} ${head.left.y.toFixed(1)} L ${to.x.toFixed(1)} ${to.y.toFixed(1)} L ${head.right.x.toFixed(1)} ${head.right.y.toFixed(1)}`}
            fill="none"
            stroke={color}
            strokeWidth={stroke.width}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </g>
    );
  }

  return (
    <path
      key={stroke.id}
      d={buildSvgPath(stroke.points, ARCHIVE_VIEWBOX_WIDTH, ARCHIVE_VIEWBOX_HEIGHT)}
      fill="none"
      stroke={color}
      strokeWidth={stroke.width}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={opacity}
    />
  );
}

export function ClassroomWhiteboard({
  lessonId,
  userId,
  readOnly = false,
  variant = 'live',
  hideWhenEmpty = false,
  remoteMessage = null,
  onBroadcastMessage,
  className,
}: ClassroomWhiteboardProps) {
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textInputId = useId();
  const isDarkSurface = useIsDarkSurface(containerEl);

  const load = useLoad(
    `classroom-whiteboard:${lessonId}`,
    async (signal) => {
      try {
        const res = await getClassroomWhiteboard(lessonId, signal);
        return parseWhiteboardResponse(res);
      } catch (caught) {
        if (signal.aborted) throw caught;
        if (variant === 'archive' && hideWhenEmpty) return null;
        throw caught;
      }
    },
    { retainOnReload: true },
  );

  const [history, setHistory] = useState<WhiteboardHistoryState>(() => createWhiteboardHistory());
  const [initializedLesson, setInitializedLesson] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<WhiteboardTool>('pen');
  const [activeColor, setActiveColor] = useState<string>(WHITEBOARD_DEFAULT_COLOR);
  const [activeWidth, setActiveWidth] = useState<number>(4);
  const [draftStroke, setDraftStroke] = useState<ClassroomWhiteboardStroke | null>(null);
  const [pendingText, setPendingText] = useState<{ x: number; y: number; value: string } | null>(
    null,
  );
  const [localLaser, setLocalLaser] = useState<{ x: number; y: number } | null>(null);
  const [remoteLaser, setRemoteLaser] = useState<{ x: number; y: number } | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 480,
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [lockedByLessonEnd, setLockedByLessonEnd] = useState(false);

  const historyRef = useRef(history);
  historyRef.current = history;
  const draftStrokeRef = useRef(draftStroke);
  draftStrokeRef.current = draftStroke;
  const versionRef = useRef(0);
  const localMutationSeqRef = useRef(0);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const pendingResaveRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const remoteLaserTimerRef = useRef<number | null>(null);
  const laserActiveRef = useRef(false);
  const lastLaserSentAtRef = useRef(0);
  const localDeletedIdsRef = useRef<Set<string>>(new Set());
  const localClearedRef = useRef(false);
  const eraseBatchRef = useRef<{
    active: boolean;
    before: WhiteboardSnapshot;
    ids: Set<string>;
  } | null>(null);
  const appliedLoadDataRef = useRef<ClassroomWhiteboardResponse | null>(null);
  const lastRemoteMsgRef = useRef<WhiteboardRealtimeMessage | null>(null);
  const onBroadcastRef = useRef(onBroadcastMessage);
  onBroadcastRef.current = onBroadcastMessage;
  const mountedRef = useRef(true);

  const effectiveReadOnly = readOnly || lockedByLessonEnd;

  const broadcast = useCallback((msg: WhiteboardRealtimeMessage) => {
    onBroadcastRef.current?.(msg);
  }, []);

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const flushSave = useCallback(async () => {
    if (readOnly || lockedByLessonEnd || !dirtyRef.current) return;
    if (savingRef.current) {
      pendingResaveRef.current = true;
      return;
    }
    savingRef.current = true;
    pendingResaveRef.current = false;
    if (mountedRef.current) {
      setSaving(true);
      setSaveError('');
    }
    const flushSeq = localMutationSeqRef.current;
    const flushedDeletedIds = new Set(localDeletedIdsRef.current);
    const payload = sanitizeWhiteboardPayload(historyRef.current.present);
    dirtyRef.current = false;

    const applySaved = (
      saved: ClassroomWhiteboardResponse,
      savedSeq: number,
      savedDeletedIds: ReadonlySet<string>,
    ) => {
      versionRef.current = saved.version;
      if (localMutationSeqRef.current === savedSeq) {
        localDeletedIdsRef.current.clear();
        localClearedRef.current = false;
      } else {
        const presentIds = new Set<string>();
        for (const stroke of historyRef.current.present.strokes) presentIds.add(stroke.id);
        for (const item of historyRef.current.present.texts) presentIds.add(item.id);
        for (const id of savedDeletedIds) {
          if (!presentIds.has(id)) {
            localDeletedIdsRef.current.delete(id);
          }
        }
      }
      if (mountedRef.current) {
        setUpdatedAt(saved.updated_at);
        setSaveError('');
      }
    };

    try {
      const saved = await putClassroomWhiteboard(lessonId, {
        strokes: payload.strokes,
        texts: payload.texts,
        version: versionRef.current,
      });
      applySaved(saved, flushSeq, flushedDeletedIds);
    } catch (caught) {
      const code = errorCode(caught);
      if (code === 'VERSION_CONFLICT') {
        try {
          const latest = parseWhiteboardResponse(await getClassroomWhiteboard(lessonId));
          if (latest) {
            const retrySeq = localMutationSeqRef.current;
            const retryDeletedIds = new Set(localDeletedIdsRef.current);
            const retryCleared = localClearedRef.current;
            const merged = mergeWhiteboardSnapshots(
              { strokes: latest.strokes, texts: latest.texts },
              historyRef.current.present,
              {
                deletedIds: retryDeletedIds,
                clearedLocally: retryCleared,
              },
            );
            dirtyRef.current = false;
            const retried = await putClassroomWhiteboard(lessonId, {
              strokes: merged.strokes,
              texts: merged.texts,
              version: latest.version,
            });
            const hasNewerLocalEdits = localMutationSeqRef.current !== retrySeq || dirtyRef.current;
            applySaved(retried, retrySeq, retryDeletedIds);
            if (mountedRef.current) {
              setHistory((prev) => {
                const nextPresent = reconcileRetrySavedSnapshot(
                  { strokes: retried.strokes, texts: retried.texts },
                  prev.present,
                  {
                    hasNewerLocalEdits,
                    deletedIds: localDeletedIdsRef.current,
                    clearedLocally: localClearedRef.current,
                  },
                );
                const updatedHistory = { ...prev, present: nextPresent };
                historyRef.current = updatedHistory;
                return updatedHistory;
              });
            }
          }
        } catch (retryErr) {
          dirtyRef.current = true;
          if (mountedRef.current) {
            setSaveError(errorMessage(retryErr));
          }
        }
      } else if (code === 'INVALID_STATE') {
        if (mountedRef.current) {
          setLockedByLessonEnd(true);
          setSaveError('Buổi học đã kết thúc nên không thể chỉnh sửa bảng trắng.');
        }
      } else {
        dirtyRef.current = true;
        if (mountedRef.current) {
          setSaveError(errorMessage(caught));
        }
      }
    } finally {
      savingRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
      }
      if (
        (pendingResaveRef.current || (dirtyRef.current && saveTimerRef.current === null)) &&
        dirtyRef.current &&
        mountedRef.current
      ) {
        pendingResaveRef.current = false;
        void flushSave();
      }
    }
  }, [lessonId, lockedByLessonEnd, readOnly]);

  const scheduleAutoSave = useCallback(() => {
    if (readOnly || lockedByLessonEnd) return;
    dirtyRef.current = true;
    clearSaveTimer();
    if (typeof window === 'undefined') return;
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void flushSave();
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [clearSaveTimer, flushSave, lockedByLessonEnd, readOnly]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearSaveTimer();
      if (remoteLaserTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(remoteLaserTimerRef.current);
        remoteLaserTimerRef.current = null;
      }
      if (dirtyRef.current && !readOnly && !lockedByLessonEnd && !savingRef.current) {
        const snapshot = sanitizeWhiteboardPayload(historyRef.current.present);
        void putClassroomWhiteboard(lessonId, {
          strokes: snapshot.strokes,
          texts: snapshot.texts,
          version: versionRef.current,
        }).catch(() => undefined);
      }
    };
  }, [clearSaveTimer, lessonId, lockedByLessonEnd, readOnly]);

  useEffect(() => {
    appliedLoadDataRef.current = null;
    versionRef.current = 0;
    localMutationSeqRef.current = 0;
    dirtyRef.current = false;
    localDeletedIdsRef.current.clear();
    localClearedRef.current = false;
    setLockedByLessonEnd(false);
    setSaveError('');
    setPendingText(null);
    setDraftStroke(null);
  }, [lessonId]);

  useEffect(() => {
    if (load.result.state !== 'ready') return;
    const data = load.result.data;
    const lessonChanged = initializedLesson !== lessonId;
    if (!data) {
      if (lessonChanged) {
        const empty = createWhiteboardHistory();
        historyRef.current = empty;
        setHistory(empty);
        versionRef.current = 0;
        setUpdatedAt(null);
        setInitializedLesson(lessonId);
      }
      return;
    }
    if (!lessonChanged && appliedLoadDataRef.current === data) return;
    appliedLoadDataRef.current = data;

    if (lessonChanged) {
      const initial = createWhiteboardHistory({ strokes: data.strokes, texts: data.texts });
      historyRef.current = initial;
      setHistory(initial);
      versionRef.current = data.version;
      setUpdatedAt(data.updated_at);
      setInitializedLesson(lessonId);
      return;
    }

    if (data.version > versionRef.current) {
      versionRef.current = data.version;
      setUpdatedAt(data.updated_at);
      const nextPresent = dirtyRef.current
        ? mergeWhiteboardSnapshots(
            { strokes: data.strokes, texts: data.texts },
            historyRef.current.present,
            {
              deletedIds: localDeletedIdsRef.current,
              clearedLocally: localClearedRef.current,
            },
          )
        : sanitizeWhiteboardPayload({ strokes: data.strokes, texts: data.texts });
      setHistory((prev) => ({ ...prev, present: nextPresent }));
    }
  }, [initializedLesson, lessonId, load.result]);

  useRealtimeStream(
    {
      'classroom.whiteboard': (payload) => {
        if (payload.lesson_id !== lessonId) return;
        const remoteVersion =
          typeof payload.version === 'number' && Number.isFinite(payload.version)
            ? Math.max(0, Math.floor(payload.version))
            : 0;
        if (remoteVersion <= versionRef.current) return;
        if (isTruncatedWhiteboardEvent(payload)) {
          load.reload();
          return;
        }
        const parsed = parseWhiteboardResponse(payload);
        if (!parsed) {
          load.reload();
          return;
        }
        versionRef.current = parsed.version;
        setUpdatedAt(parsed.updated_at);
        const nextPresent = dirtyRef.current
          ? mergeWhiteboardSnapshots(
              { strokes: parsed.strokes, texts: parsed.texts },
              historyRef.current.present,
              {
                deletedIds: localDeletedIdsRef.current,
                clearedLocally: localClearedRef.current,
              },
            )
          : sanitizeWhiteboardPayload({ strokes: parsed.strokes, texts: parsed.texts });
        setHistory((prev) => ({ ...prev, present: nextPresent }));
      },
    },
    { enabled: variant === 'live', userId },
  );

  useEffect(() => {
    if (!remoteMessage || remoteMessage === lastRemoteMsgRef.current) return;
    lastRemoteMsgRef.current = remoteMessage;

    if (remoteMessage.type === 'wb:laser') {
      if (remoteLaserTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(remoteLaserTimerRef.current);
        remoteLaserTimerRef.current = null;
      }
      if (remoteMessage.active === false) {
        setRemoteLaser(null);
        return;
      }
      setRemoteLaser({ x: remoteMessage.x, y: remoteMessage.y });
      if (typeof window !== 'undefined') {
        remoteLaserTimerRef.current = window.setTimeout(() => {
          remoteLaserTimerRef.current = null;
          setRemoteLaser(null);
        }, REMOTE_LASER_TTL_MS);
      }
      return;
    }

    if (remoteMessage.type === 'wb:stage') return;

    setHistory((prev) => {
      const nextPresent = applyRemoteWhiteboardMessage(prev.present, remoteMessage);
      if (nextPresent === prev.present) return prev;
      return { ...prev, present: nextPresent };
    });
  }, [remoteMessage]);

  useEffect(() => {
    if (variant !== 'live') return;
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const updateSize = () => {
      const rect = stageEl.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      setCanvasSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    updateSize();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(stageEl);
    return () => observer.disconnect();
  }, [variant]);

  useEffect(() => {
    if (variant !== 'live') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr =
      typeof window !== 'undefined' ? Math.max(1, Math.min(3, window.devicePixelRatio || 1)) : 1;
    const targetW = Math.round(canvasSize.width * dpr);
    const targetH = Math.round(canvasSize.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWhiteboardToCanvas(ctx, history.present, canvasSize.width, canvasSize.height, {
      darkSurface: isDarkSurface,
      draftStroke,
      showDotGrid: true,
    });
  }, [canvasSize, draftStroke, history.present, isDarkSurface, variant]);

  const handleUndo = useCallback(() => {
    if (effectiveReadOnly) return;
    const before = historyRef.current.present;
    const next = undoWhiteboard(historyRef.current);
    if (next === historyRef.current) return;
    historyRef.current = next;
    setHistory(next);
    localMutationSeqRef.current += 1;
    localDeletedIdsRef.current = reconcileLocalDeletedIds(
      localDeletedIdsRef.current,
      before,
      next.present,
    );
    localClearedRef.current = isWhiteboardEmpty(next.present);
    broadcast({
      type: 'wb:sync',
      strokes: next.present.strokes,
      texts: next.present.texts,
      version: versionRef.current,
    });
    scheduleAutoSave();
  }, [broadcast, effectiveReadOnly, scheduleAutoSave]);

  const handleRedo = useCallback(() => {
    if (effectiveReadOnly) return;
    const before = historyRef.current.present;
    const next = redoWhiteboard(historyRef.current);
    if (next === historyRef.current) return;
    historyRef.current = next;
    setHistory(next);
    localMutationSeqRef.current += 1;
    localDeletedIdsRef.current = reconcileLocalDeletedIds(
      localDeletedIdsRef.current,
      before,
      next.present,
    );
    localClearedRef.current = isWhiteboardEmpty(next.present);
    broadcast({
      type: 'wb:sync',
      strokes: next.present.strokes,
      texts: next.present.texts,
      version: versionRef.current,
    });
    scheduleAutoSave();
  }, [broadcast, effectiveReadOnly, scheduleAutoSave]);

  const handleClearBoard = useCallback(() => {
    if (effectiveReadOnly || isWhiteboardEmpty(historyRef.current.present)) return;
    const before = historyRef.current.present;
    const emptySnapshot: WhiteboardSnapshot = { strokes: [], texts: [] };
    const next = pushUndoSnapshot(historyRef.current, emptySnapshot);
    historyRef.current = next;
    setHistory(next);
    setPendingText(null);
    localMutationSeqRef.current += 1;
    localDeletedIdsRef.current = reconcileLocalDeletedIds(
      localDeletedIdsRef.current,
      before,
      emptySnapshot,
    );
    localClearedRef.current = true;
    broadcast({ type: 'wb:clear' });
    scheduleAutoSave();
  }, [broadcast, effectiveReadOnly, scheduleAutoSave]);

  useEffect(() => {
    if (variant !== 'live' || effectiveReadOnly || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveReadOnly, handleRedo, handleUndo, variant]);

  function getNormPointFromEvent(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    return clampNormPoint({
      x: (event.clientX - rect.left) / width,
      y: (event.clientY - rect.top) / height,
    });
  }

  function emitLaser(point: { x: number; y: number }, active: boolean) {
    const now = Date.now();
    if (active && now - lastLaserSentAtRef.current < LASER_THROTTLE_MS) return;
    lastLaserSentAtRef.current = now;
    broadcast({ type: 'wb:laser', x: point.x, y: point.y, active });
  }

  function applyEraseAt(point: { x: number; y: number }) {
    const hit = hitTestStrokeOrText(historyRef.current.present, point);
    if (!hit) return;
    const batch = eraseBatchRef.current;
    if (batch) {
      batch.ids.add(hit.id);
    }
    localMutationSeqRef.current += 1;
    localDeletedIdsRef.current.add(hit.id);
    const nextPresent: WhiteboardSnapshot =
      hit.kind === 'stroke'
        ? {
            strokes: historyRef.current.present.strokes.filter((item) => item.id !== hit.id),
            texts: historyRef.current.present.texts,
          }
        : {
            strokes: historyRef.current.present.strokes,
            texts: historyRef.current.present.texts.filter((item) => item.id !== hit.id),
          };
    const nextHistory = { ...historyRef.current, present: nextPresent };
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    broadcast({ type: 'wb:erase', ids: [hit.id] });
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (effectiveReadOnly) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const point = getNormPointFromEvent(event);

    if (activeTool === 'text') {
      event.preventDefault();
      setPendingText({ x: point.x, y: point.y, value: '' });
      return;
    }

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in automated tests may not have an active pointer capture id.
    }

    if (activeTool === 'laser') {
      laserActiveRef.current = true;
      setLocalLaser(point);
      emitLaser(point, true);
      return;
    }

    if (activeTool === 'eraser') {
      eraseBatchRef.current = {
        active: true,
        before: historyRef.current.present,
        ids: new Set(),
      };
      applyEraseAt(point);
      return;
    }

    if (isStrokeTool(activeTool)) {
      setPendingText(null);
      const strokeWidth =
        activeTool === 'highlighter' ? Math.min(24, activeWidth * 3) : activeWidth;
      const nextStroke: ClassroomWhiteboardStroke = {
        id: createElementId('st'),
        tool: activeTool,
        color: activeColor,
        width: strokeWidth,
        points: [point],
      };
      draftStrokeRef.current = nextStroke;
      setDraftStroke(nextStroke);
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (effectiveReadOnly) return;
    const point = getNormPointFromEvent(event);

    if (activeTool === 'laser' && laserActiveRef.current) {
      setLocalLaser(point);
      emitLaser(point, true);
      return;
    }

    if (activeTool === 'eraser' && eraseBatchRef.current?.active) {
      applyEraseAt(point);
      return;
    }

    const currentDraft = draftStrokeRef.current;
    if (!currentDraft) return;

    if (
      currentDraft.tool === 'line' ||
      currentDraft.tool === 'arrow' ||
      currentDraft.tool === 'rect'
    ) {
      const start = currentDraft.points[0] ?? point;
      const updated: ClassroomWhiteboardStroke = {
        ...currentDraft,
        points: [start, point],
      };
      draftStrokeRef.current = updated;
      setDraftStroke(updated);
      return;
    }

    const last = currentDraft.points[currentDraft.points.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 0.002) return;
    const updated: ClassroomWhiteboardStroke = {
      ...currentDraft,
      points: [...currentDraft.points, point],
    };
    draftStrokeRef.current = updated;
    setDraftStroke(updated);
  }

  function finishPointerInteraction(event: ReactPointerEvent<HTMLCanvasElement>) {
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore synthetic pointer capture release errors.
    }

    if (activeTool === 'laser' && laserActiveRef.current) {
      laserActiveRef.current = false;
      const lastPoint = localLaser ?? getNormPointFromEvent(event);
      setLocalLaser(null);
      emitLaser(lastPoint, false);
      return;
    }

    if (activeTool === 'eraser' && eraseBatchRef.current?.active) {
      const batch = eraseBatchRef.current;
      eraseBatchRef.current = null;
      if (batch.ids.size > 0) {
        const committed = pushUndoSnapshot(
          { ...historyRef.current, present: batch.before },
          historyRef.current.present,
        );
        historyRef.current = committed;
        setHistory(committed);
        scheduleAutoSave();
      }
      return;
    }

    const currentDraft = draftStrokeRef.current;
    if (!currentDraft) return;
    draftStrokeRef.current = null;
    setDraftStroke(null);

    const simplifiedPoints =
      currentDraft.tool === 'line' || currentDraft.tool === 'arrow' || currentDraft.tool === 'rect'
        ? currentDraft.points.length >= 2
          ? [
              clampNormPoint(currentDraft.points[0] as { x: number; y: number }),
              clampNormPoint(
                currentDraft.points[currentDraft.points.length - 1] as { x: number; y: number },
              ),
            ]
          : [clampNormPoint(currentDraft.points[0] as { x: number; y: number })]
        : simplifyStrokePoints(currentDraft.points);

    if (simplifiedPoints.length === 0) return;

    const committedStroke: ClassroomWhiteboardStroke = {
      ...currentDraft,
      points: simplifiedPoints,
    };

    const nextStrokes = [...historyRef.current.present.strokes, committedStroke];
    const boundedStrokes =
      nextStrokes.length > WHITEBOARD_MAX_STROKES
        ? nextStrokes.slice(nextStrokes.length - WHITEBOARD_MAX_STROKES)
        : nextStrokes;
    const nextHistory = pushUndoSnapshot(historyRef.current, {
      strokes: boundedStrokes,
      texts: historyRef.current.present.texts,
    });
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    localMutationSeqRef.current += 1;
    localDeletedIdsRef.current.delete(committedStroke.id);
    localClearedRef.current = false;
    broadcast({ type: 'wb:stroke-add', stroke: committedStroke });
    scheduleAutoSave();
  }

  function handleCommitPendingText() {
    if (!pendingText || effectiveReadOnly) {
      setPendingText(null);
      return;
    }
    const cleanText = pendingText.value.trim().slice(0, WHITEBOARD_MAX_TEXT_LENGTH);
    if (!cleanText) {
      setPendingText(null);
      return;
    }
    const fontSize = Math.min(48, Math.max(10, Math.round(14 + activeWidth * 1.5)));
    const textItem: ClassroomWhiteboardText = {
      id: createElementId('tx'),
      x: pendingText.x,
      y: pendingText.y,
      text: cleanText,
      color: activeColor,
      font_size: fontSize,
    };
    const nextTexts = [...historyRef.current.present.texts, textItem];
    const boundedTexts =
      nextTexts.length > WHITEBOARD_MAX_TEXTS
        ? nextTexts.slice(nextTexts.length - WHITEBOARD_MAX_TEXTS)
        : nextTexts;
    const nextHistory = pushUndoSnapshot(historyRef.current, {
      strokes: historyRef.current.present.strokes,
      texts: boundedTexts,
    });
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    setPendingText(null);
    localMutationSeqRef.current += 1;
    localDeletedIdsRef.current.delete(textItem.id);
    localClearedRef.current = false;
    broadcast({ type: 'wb:text-add', text: textItem });
    scheduleAutoSave();
  }

  if (variant === 'archive') {
    if (load.result.state === 'error' && initializedLesson !== lessonId) {
      return hideWhenEmpty ? null : <LoadState message={load.result.message} retry={load.reload} />;
    }
    if (initializedLesson !== lessonId) {
      return hideWhenEmpty ? null : <LoadState />;
    }
    const empty = isWhiteboardEmpty(history.present);
    if (hideWhenEmpty && empty) {
      return null;
    }
    return (
      <Card
        ref={setContainerEl}
        className={cn('my-3', className)}
        data-testid="lesson-whiteboard-archive"
      >
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <CardTitle className="text-sm">Bảng trắng trong buổi học</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            {updatedAt && (
              <Badge variant="secondary" className="tabular-nums">
                {calendarDate(updatedAt)} · {timeLabel(updatedAt)}
              </Badge>
            )}
            {!empty && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => exportSnapshotAsPng(history.present, lessonId)}
              >
                <IconDownload data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                <span>Tải ảnh PNG</span>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {empty ? (
            <p className="text-xs text-muted-foreground">Chưa có nội dung trên bảng trắng.</p>
          ) : (
            <div
              className={cn(
                'overflow-hidden rounded-xl border',
                isDarkSurface ? 'border-zinc-800 bg-zinc-950' : 'border-border bg-white',
              )}
            >
              <svg
                viewBox={`0 0 ${ARCHIVE_VIEWBOX_WIDTH} ${ARCHIVE_VIEWBOX_HEIGHT}`}
                role="img"
                aria-label="Bảng trắng trong buổi học"
                className="block h-auto w-full"
              >
                {history.present.strokes.map((stroke) =>
                  renderArchiveStroke(stroke, isDarkSurface),
                )}
                {history.present.texts.map((item) => {
                  const lines = item.text.split('\n');
                  const x = item.x * ARCHIVE_VIEWBOX_WIDTH;
                  const y = item.y * ARCHIVE_VIEWBOX_HEIGHT;
                  const lineHeight = Math.round(item.font_size * 1.3);
                  return (
                    <text
                      key={item.id}
                      x={x}
                      y={y}
                      fill={resolveWhiteboardDisplayColor(item.color, isDarkSurface)}
                      fontSize={item.font_size}
                      fontWeight={500}
                      fontFamily="'Be Vietnam Pro', system-ui, sans-serif"
                    >
                      {lines.map((line, idx) => (
                        <tspan key={idx} x={x} dy={idx === 0 ? 0 : lineHeight}>
                          {line}
                        </tspan>
                      ))}
                    </text>
                  );
                })}
              </svg>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  const boardEmpty = isWhiteboardEmpty(history.present);
  const activeCursorClass = effectiveReadOnly
    ? 'cursor-default'
    : activeTool === 'text'
      ? 'cursor-text'
      : activeTool === 'eraser'
        ? 'cursor-cell'
        : 'cursor-crosshair';

  return (
    <div
      ref={setContainerEl}
      data-testid="classroom-whiteboard"
      className={cn(
        'flex h-full min-h-[320px] w-full flex-col overflow-hidden rounded-2xl border',
        isDarkSurface
          ? 'border-zinc-800 bg-zinc-950 text-zinc-100'
          : 'border-border bg-white text-foreground',
        className,
      )}
    >
      {!readOnly && (
        <div
          role="toolbar"
          aria-label="Công cụ bảng trắng"
          data-testid="classroom-whiteboard-toolbar"
          className={cn(
            'flex flex-nowrap items-center gap-2 overflow-x-auto border-b px-2.5 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:justify-between',
            isDarkSurface
              ? 'border-zinc-800 bg-zinc-900 text-zinc-100'
              : 'border-border bg-card text-foreground',
          )}
        >
          <div className="flex shrink-0 items-center gap-1">
            {TOOL_BUTTONS.map((tool) => {
              const selected = activeTool === tool.id;
              return (
                <Button
                  key={tool.id}
                  type="button"
                  size="icon"
                  variant={selected ? 'default' : 'ghost'}
                  disabled={effectiveReadOnly}
                  aria-label={tool.label}
                  title={tool.label}
                  aria-pressed={selected}
                  data-testid={`wb-tool-${tool.id}`}
                  className={cn(
                    'min-h-11 min-w-11 shrink-0',
                    isDarkSurface &&
                      (selected
                        ? 'bg-zinc-100 text-zinc-950 hover:bg-zinc-200'
                        : 'text-zinc-200 hover:bg-zinc-800 hover:text-white'),
                  )}
                  onClick={() => {
                    setActiveTool(tool.id);
                    if (tool.id !== 'text') setPendingText(null);
                  }}
                >
                  {tool.renderIcon()}
                </Button>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              role="group"
              aria-label="Màu nét"
              className={cn(
                'flex shrink-0 items-center gap-1 border-l pl-2 lg:border-l-0 lg:pl-0',
                isDarkSurface ? 'border-zinc-800' : 'border-border',
              )}
            >
              {WHITEBOARD_COLORS.map((color) => {
                const selected = activeColor === color.hex;
                const isDefaultInk = color.key === 'ink';
                return (
                  <Button
                    key={color.key}
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={effectiveReadOnly}
                    aria-label={color.label}
                    title={color.label}
                    aria-pressed={selected}
                    data-testid={`wb-color-${color.key}`}
                    className={cn(
                      'min-h-11 min-w-11 shrink-0 rounded-full',
                      isDarkSurface && 'hover:bg-zinc-800',
                      selected &&
                        (isDarkSurface
                          ? 'ring-2 ring-zinc-100 ring-offset-2 ring-offset-zinc-900'
                          : 'ring-2 ring-primary ring-offset-2 ring-offset-card'),
                    )}
                    onClick={() => setActiveColor(color.hex)}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'size-5 rounded-full border',
                        isDarkSurface ? 'border-zinc-600' : 'border-border',
                        isDefaultInk && (isDarkSurface ? 'bg-zinc-100' : 'bg-zinc-900'),
                      )}
                      style={isDefaultInk ? undefined : { backgroundColor: color.hex }}
                    />
                  </Button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Độ dày nét"
              className={cn(
                'flex shrink-0 items-center gap-1 border-l pl-2',
                isDarkSurface ? 'border-zinc-800' : 'border-border',
              )}
            >
              {WHITEBOARD_WIDTHS.map((item) => {
                const selected = activeWidth === item.width;
                const dotClass =
                  item.key === 'thin'
                    ? 'size-1.5'
                    : item.key === 'medium'
                      ? 'size-2.5'
                      : 'size-3.5';
                return (
                  <Button
                    key={item.key}
                    type="button"
                    size="icon"
                    variant={selected ? 'secondary' : 'ghost'}
                    disabled={effectiveReadOnly}
                    aria-label={item.label}
                    title={item.label}
                    aria-pressed={selected}
                    data-testid={`wb-width-${item.key}`}
                    className={cn(
                      'min-h-11 min-w-11 shrink-0',
                      isDarkSurface &&
                        (selected
                          ? 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                          : 'text-zinc-200 hover:bg-zinc-800 hover:text-white'),
                    )}
                    onClick={() => setActiveWidth(item.width)}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'rounded-full',
                        isDarkSurface ? 'bg-zinc-100' : 'bg-foreground',
                        dotClass,
                      )}
                    />
                  </Button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Thao tác bảng trắng"
              className={cn(
                'flex shrink-0 items-center gap-1 border-l pl-2',
                isDarkSurface ? 'border-zinc-800' : 'border-border',
              )}
            >
              <Button
                type="button"
                size="icon"
                variant="ghost"
                disabled={effectiveReadOnly || history.past.length === 0}
                aria-label="Hoàn tác"
                title="Hoàn tác"
                data-testid="wb-undo-btn"
                className={cn(
                  'min-h-11 min-w-11 shrink-0',
                  isDarkSurface && 'text-zinc-200 hover:bg-zinc-800 hover:text-white',
                )}
                onClick={handleUndo}
              >
                <IconArrowBackUp stroke={1.75} aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                disabled={effectiveReadOnly || history.future.length === 0}
                aria-label="Làm lại"
                title="Làm lại"
                data-testid="wb-redo-btn"
                className={cn(
                  'min-h-11 min-w-11 shrink-0',
                  isDarkSurface && 'text-zinc-200 hover:bg-zinc-800 hover:text-white',
                )}
                onClick={handleRedo}
              >
                <IconArrowForwardUp stroke={1.75} aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                disabled={effectiveReadOnly || boardEmpty}
                aria-label="Xóa bảng"
                title="Xóa bảng"
                data-testid="wb-clear-btn"
                className={cn(
                  'min-h-11 min-w-11 shrink-0',
                  isDarkSurface && 'text-zinc-200 hover:bg-zinc-800 hover:text-white',
                )}
                onClick={handleClearBoard}
              >
                <IconTrash stroke={1.75} aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Tải ảnh PNG"
                title="Tải ảnh PNG"
                data-testid="wb-export-btn"
                className={cn(
                  'min-h-11 min-w-11 shrink-0',
                  isDarkSurface && 'text-zinc-200 hover:bg-zinc-800 hover:text-white',
                )}
                onClick={() => exportSnapshotAsPng(history.present, lessonId)}
              >
                <IconDownload stroke={1.75} aria-hidden="true" />
              </Button>
              {saving && (
                <span
                  role="status"
                  className={cn(
                    'shrink-0 whitespace-nowrap px-1.5 text-xs',
                    isDarkSurface ? 'text-zinc-400' : 'text-muted-foreground',
                  )}
                >
                  Đang lưu…
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {saveError && (
        <div
          className={cn(
            'border-b px-3 py-2',
            isDarkSurface ? 'border-zinc-800 bg-zinc-900' : 'border-border bg-card',
          )}
        >
          <Notice error>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{saveError}</span>
              {!lockedByLessonEnd && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void flushSave();
                  }}
                >
                  Thử lại
                </Button>
              )}
            </div>
          </Notice>
        </div>
      )}

      <div ref={stageRef} className="relative flex-1 min-h-0 w-full overflow-hidden">
        <canvas
          ref={canvasRef}
          data-testid="classroom-whiteboard-canvas"
          role="img"
          aria-label="Bảng trắng tương tác"
          className={cn('block h-full w-full touch-none select-none', activeCursorClass)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointerInteraction}
          onPointerCancel={finishPointerInteraction}
        />

        {localLaser && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-600 ring-4 ring-red-500/25"
            style={{ left: `${localLaser.x * 100}%`, top: `${localLaser.y * 100}%` }}
          />
        )}

        {remoteLaser && (
          <span
            aria-hidden="true"
            data-testid="wb-remote-laser"
            className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-orange-600 ring-4 ring-orange-500/25"
            style={{ left: `${remoteLaser.x * 100}%`, top: `${remoteLaser.y * 100}%` }}
          />
        )}

        {pendingText && !effectiveReadOnly && (
          <form
            className={cn(
              'absolute z-10 flex w-64 max-w-[calc(100%-1rem)] flex-col gap-2 rounded-xl border p-2.5 shadow-md',
              isDarkSurface
                ? 'border-zinc-700 bg-zinc-900 text-zinc-100'
                : 'border-border bg-card text-foreground',
            )}
            style={{
              left: `${Math.min(68, Math.max(2, pendingText.x * 100))}%`,
              top: `${Math.min(72, Math.max(4, pendingText.y * 100))}%`,
            }}
            onSubmit={(event) => {
              event.preventDefault();
              handleCommitPendingText();
            }}
          >
            <label
              htmlFor={textInputId}
              className={cn(
                'text-xs font-medium',
                isDarkSurface ? 'text-zinc-200' : 'text-foreground',
              )}
            >
              Nội dung chữ
            </label>
            <Input
              id={textInputId}
              data-testid="wb-text-input"
              autoFocus
              maxLength={WHITEBOARD_MAX_TEXT_LENGTH}
              className={cn(isDarkSurface && 'border-zinc-700 bg-zinc-950 text-zinc-100')}
              value={pendingText.value}
              onChange={(event) =>
                setPendingText((prev) => (prev ? { ...prev, value: event.target.value } : null))
              }
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setPendingText(null);
                }
              }}
            />
            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn(
                  isDarkSurface && 'border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800',
                )}
                onClick={() => setPendingText(null)}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                size="sm"
                data-testid="wb-text-commit"
                disabled={!pendingText.value.trim()}
                className={cn(isDarkSurface && 'bg-zinc-100 text-zinc-950 hover:bg-zinc-200')}
              >
                Lưu
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
