import type {
  ClassroomWhiteboardPoint,
  ClassroomWhiteboardResponse,
  ClassroomWhiteboardStroke,
  ClassroomWhiteboardStrokeTool,
  ClassroomWhiteboardText,
} from './classroom-booking-api';

export type {
  ClassroomWhiteboardPoint,
  ClassroomWhiteboardResponse,
  ClassroomWhiteboardStroke,
  ClassroomWhiteboardStrokeTool,
  ClassroomWhiteboardText,
};

export type WhiteboardStrokeTool = ClassroomWhiteboardStrokeTool;

export type WhiteboardTool = WhiteboardStrokeTool | 'text' | 'eraser' | 'laser';

export interface WhiteboardSnapshot {
  strokes: ClassroomWhiteboardStroke[];
  texts: ClassroomWhiteboardText[];
}

export interface WhiteboardHistoryState {
  past: WhiteboardSnapshot[];
  present: WhiteboardSnapshot;
  future: WhiteboardSnapshot[];
}

export interface WhiteboardHitTarget {
  kind: 'stroke' | 'text';
  id: string;
}

export type WhiteboardRealtimeMessage =
  | { type: 'wb:stroke-add'; stroke: ClassroomWhiteboardStroke }
  | { type: 'wb:text-add'; text: ClassroomWhiteboardText }
  | { type: 'wb:erase'; ids: string[] }
  | { type: 'wb:clear' }
  | {
      type: 'wb:sync';
      strokes: ClassroomWhiteboardStroke[];
      texts: ClassroomWhiteboardText[];
      version?: number;
    }
  | { type: 'wb:laser'; x: number; y: number; active?: boolean }
  | { type: 'wb:stage'; open: boolean };

export interface WhiteboardColorOption {
  key: 'ink' | 'brand' | 'blue' | 'green' | 'red';
  hex: string;
  label: string;
}

export interface WhiteboardWidthOption {
  key: 'thin' | 'medium' | 'bold';
  width: number;
  label: string;
}

export const WHITEBOARD_DEFAULT_COLOR = '#18181b';
export const WHITEBOARD_DARK_INK_DISPLAY = '#f4f4f5';
export const WHITEBOARD_MAX_STROKES = 500;
export const WHITEBOARD_MAX_TEXTS = 100;
export const WHITEBOARD_MAX_POINTS_PER_STROKE = 1000;
export const WHITEBOARD_MAX_TEXT_LENGTH = 500;
export const WHITEBOARD_MAX_ID_LENGTH = 64;
export const WHITEBOARD_MIN_WIDTH = 1;
export const WHITEBOARD_MAX_WIDTH = 24;
export const WHITEBOARD_MIN_FONT_SIZE = 10;
export const WHITEBOARD_MAX_FONT_SIZE = 48;
export const WHITEBOARD_MAX_HISTORY = 40;

const STROKE_TOOLS: ReadonlySet<string> = new Set<WhiteboardStrokeTool>([
  'pen',
  'highlighter',
  'line',
  'arrow',
  'rect',
]);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const WHITEBOARD_COLORS: readonly WhiteboardColorOption[] = [
  { key: 'ink', hex: WHITEBOARD_DEFAULT_COLOR, label: 'Mực mặc định' },
  { key: 'brand', hex: '#ea580c', label: 'Cam thương hiệu' },
  { key: 'blue', hex: '#2563eb', label: 'Xanh dương' },
  { key: 'green', hex: '#16a34a', label: 'Xanh lá' },
  { key: 'red', hex: '#dc2626', label: 'Đỏ' },
];

export const WHITEBOARD_WIDTHS: readonly WhiteboardWidthOption[] = [
  { key: 'thin', width: 2, label: 'Nét nhỏ' },
  { key: 'medium', width: 4, label: 'Nét vừa' },
  { key: 'bold', width: 8, label: 'Nét đậm' },
];

function roundNorm(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.min(1, Math.max(0, value));
  return Math.round(clamped * 10_000) / 10_000;
}

export function clampNormPoint(point: { x: number; y: number }): ClassroomWhiteboardPoint {
  return {
    x: roundNorm(point.x),
    y: roundNorm(point.y),
  };
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function sanitizeColor(raw: unknown, fallback = WHITEBOARD_DEFAULT_COLOR): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

function sanitizeId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, WHITEBOARD_MAX_ID_LENGTH);
}

export function resolveWhiteboardDisplayColor(color: string, darkSurface: boolean): string {
  const normalized = sanitizeColor(color);
  if (!darkSurface) return normalized;
  if (
    normalized === WHITEBOARD_DEFAULT_COLOR ||
    normalized === '#000000' ||
    normalized === '#111827'
  ) {
    return WHITEBOARD_DARK_INK_DISPLAY;
  }
  if (normalized === '#2563eb') {
    return '#60a5fa';
  }
  return normalized;
}

export function simplifyStrokePoints(
  points: readonly ClassroomWhiteboardPoint[],
  minDistance = 0.0025,
  maxPoints = WHITEBOARD_MAX_POINTS_PER_STROKE,
): ClassroomWhiteboardPoint[] {
  const safeMax = Math.max(1, Math.min(WHITEBOARD_MAX_POINTS_PER_STROKE, Math.floor(maxPoints)));
  const safeMinDist = Number.isFinite(minDistance) && minDistance > 0 ? minDistance : 0;
  if (points.length === 0) return [];
  const first = points[0];
  if (!first) return [];
  if (points.length === 1) return [clampNormPoint(first)];

  const minDistSq = safeMinDist * safeMinDist;
  const kept: ClassroomWhiteboardPoint[] = [clampNormPoint(first)];
  for (let i = 1; i < points.length - 1; i += 1) {
    const raw = points[i];
    const prev = kept[kept.length - 1];
    if (!raw || !prev) continue;
    const candidate = clampNormPoint(raw);
    const dx = candidate.x - prev.x;
    const dy = candidate.y - prev.y;
    if (dx * dx + dy * dy >= minDistSq) {
      kept.push(candidate);
    }
  }
  const lastRaw = points[points.length - 1];
  if (lastRaw) {
    const last = clampNormPoint(lastRaw);
    const prev = kept[kept.length - 1];
    if (!prev || prev.x !== last.x || prev.y !== last.y) {
      kept.push(last);
    }
  }

  if (kept.length <= safeMax) return kept;
  if (safeMax === 1) return [kept[0] ?? clampNormPoint(first)];

  // Uniformly downsample while preserving exact start and end points.
  const sampled: ClassroomWhiteboardPoint[] = [];
  const lastIndex = kept.length - 1;
  for (let i = 0; i < safeMax; i += 1) {
    const idx = i === safeMax - 1 ? lastIndex : Math.round((i * lastIndex) / (safeMax - 1));
    const pt = kept[idx];
    if (pt) sampled.push(pt);
  }
  return sampled;
}

export function distanceToSegment(
  point: ClassroomWhiteboardPoint,
  a: ClassroomWhiteboardPoint,
  b: ClassroomWhiteboardPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return Math.hypot(point.x - a.x, point.y - a.y);
  }
  const t = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(point.x - projX, point.y - projY);
}

export function hitTestStrokeOrText(
  snapshot: WhiteboardSnapshot,
  point: ClassroomWhiteboardPoint,
  radius = 0.022,
): WhiteboardHitTarget | null {
  const probe = clampNormPoint(point);
  const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 0.022;

  for (let i = snapshot.texts.length - 1; i >= 0; i -= 1) {
    const item = snapshot.texts[i];
    if (!item) continue;
    const lines = item.text.split('\n');
    const longestLine = lines.reduce((max, line) => Math.max(max, line.length), 1);
    const charWidthNorm = (item.font_size * 0.58) / 1000;
    const lineHeightNorm = (item.font_size * 1.3) / 600;
    const boxWidth = Math.max(0.04, Math.min(0.8, longestLine * charWidthNorm));
    const boxHeight = Math.max(0.035, Math.min(0.6, lines.length * lineHeightNorm));
    const minX = item.x - safeRadius;
    const maxX = item.x + boxWidth + safeRadius;
    const minY = item.y - boxHeight * 0.85 - safeRadius;
    const maxY = item.y + Math.max(0.015, (lines.length - 1) * lineHeightNorm) + safeRadius;
    if (probe.x >= minX && probe.x <= maxX && probe.y >= minY && probe.y <= maxY) {
      return { kind: 'text', id: item.id };
    }
  }

  for (let i = snapshot.strokes.length - 1; i >= 0; i -= 1) {
    const stroke = snapshot.strokes[i];
    if (!stroke || stroke.points.length === 0) continue;
    const strokeMargin = safeRadius + stroke.width / 1600;
    const p0 = stroke.points[0];
    const pLast = stroke.points[stroke.points.length - 1];
    if (!p0 || !pLast) continue;

    if (stroke.tool === 'rect' && stroke.points.length >= 2) {
      const left = Math.min(p0.x, pLast.x);
      const right = Math.max(p0.x, pLast.x);
      const top = Math.min(p0.y, pLast.y);
      const bottom = Math.max(p0.y, pLast.y);
      const corners: [
        ClassroomWhiteboardPoint,
        ClassroomWhiteboardPoint,
        ClassroomWhiteboardPoint,
        ClassroomWhiteboardPoint,
      ] = [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
      ];
      const edges: Array<[ClassroomWhiteboardPoint, ClassroomWhiteboardPoint]> = [
        [corners[0], corners[1]],
        [corners[1], corners[2]],
        [corners[2], corners[3]],
        [corners[3], corners[0]],
      ];
      if (edges.some(([a, b]) => distanceToSegment(probe, a, b) <= strokeMargin)) {
        return { kind: 'stroke', id: stroke.id };
      }
      continue;
    }

    if ((stroke.tool === 'line' || stroke.tool === 'arrow') && stroke.points.length >= 2) {
      if (distanceToSegment(probe, p0, pLast) <= strokeMargin) {
        return { kind: 'stroke', id: stroke.id };
      }
      continue;
    }

    if (stroke.points.length === 1) {
      if (Math.hypot(probe.x - p0.x, probe.y - p0.y) <= strokeMargin) {
        return { kind: 'stroke', id: stroke.id };
      }
      continue;
    }

    for (let pIdx = 0; pIdx < stroke.points.length - 1; pIdx += 1) {
      const a = stroke.points[pIdx];
      const b = stroke.points[pIdx + 1];
      if (!a || !b) continue;
      if (distanceToSegment(probe, a, b) <= strokeMargin) {
        return { kind: 'stroke', id: stroke.id };
      }
    }
  }

  return null;
}

export function cloneWhiteboardSnapshot(snapshot: WhiteboardSnapshot): WhiteboardSnapshot {
  return {
    strokes: snapshot.strokes.map((stroke) => ({
      ...stroke,
      points: stroke.points.map((pt) => ({ x: pt.x, y: pt.y })),
    })),
    texts: snapshot.texts.map((item) => ({ ...item })),
  };
}

export function createWhiteboardHistory(
  initial: WhiteboardSnapshot = { strokes: [], texts: [] },
): WhiteboardHistoryState {
  return {
    past: [],
    present: cloneWhiteboardSnapshot(initial),
    future: [],
  };
}

export function pushUndoSnapshot(
  history: WhiteboardHistoryState,
  next: WhiteboardSnapshot,
  maxHistory = WHITEBOARD_MAX_HISTORY,
): WhiteboardHistoryState {
  const safeLimit = Math.max(1, Math.floor(maxHistory));
  const nextPast = [...history.past, cloneWhiteboardSnapshot(history.present)];
  const trimmedPast =
    nextPast.length > safeLimit ? nextPast.slice(nextPast.length - safeLimit) : nextPast;
  return {
    past: trimmedPast,
    present: cloneWhiteboardSnapshot(sanitizeWhiteboardPayload(next)),
    future: [],
  };
}

export function undoWhiteboard(history: WhiteboardHistoryState): WhiteboardHistoryState {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: cloneWhiteboardSnapshot(previous),
    future: [cloneWhiteboardSnapshot(history.present), ...history.future],
  };
}

export function redoWhiteboard(history: WhiteboardHistoryState): WhiteboardHistoryState {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  if (!next) return history;
  return {
    past: [...history.past, cloneWhiteboardSnapshot(history.present)],
    present: cloneWhiteboardSnapshot(next),
    future: history.future.slice(1),
  };
}

export function sanitizeWhiteboardStroke(raw: unknown): ClassroomWhiteboardStroke | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const id = sanitizeId(rec.id);
  if (!id) return null;
  if (typeof rec.tool !== 'string' || !STROKE_TOOLS.has(rec.tool)) return null;
  if (!Array.isArray(rec.points) || rec.points.length === 0) return null;

  const points: ClassroomWhiteboardPoint[] = [];
  for (const pt of rec.points) {
    if (!pt || typeof pt !== 'object' || Array.isArray(pt)) continue;
    const pRec = pt as Record<string, unknown>;
    if (typeof pRec.x !== 'number' || typeof pRec.y !== 'number') continue;
    if (!Number.isFinite(pRec.x) || !Number.isFinite(pRec.y)) continue;
    points.push(clampNormPoint({ x: pRec.x, y: pRec.y }));
  }
  if (points.length === 0) return null;

  const tool = rec.tool as WhiteboardStrokeTool;
  const normalizedPoints =
    tool === 'line' || tool === 'arrow' || tool === 'rect'
      ? points.length >= 2
        ? [
            points[0] as ClassroomWhiteboardPoint,
            points[points.length - 1] as ClassroomWhiteboardPoint,
          ]
        : [points[0] as ClassroomWhiteboardPoint]
      : simplifyStrokePoints(points, 0, WHITEBOARD_MAX_POINTS_PER_STROKE);

  return {
    id,
    tool,
    color: sanitizeColor(rec.color),
    width:
      Math.round(
        clampNumber(
          typeof rec.width === 'number' ? rec.width : 4,
          WHITEBOARD_MIN_WIDTH,
          WHITEBOARD_MAX_WIDTH,
          4,
        ) * 100,
      ) / 100,
    points: normalizedPoints,
  };
}

export function sanitizeWhiteboardText(raw: unknown): ClassroomWhiteboardText | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const id = sanitizeId(rec.id);
  if (!id) return null;
  if (typeof rec.text !== 'string') return null;
  const text = rec.text.trim().slice(0, WHITEBOARD_MAX_TEXT_LENGTH);
  if (!text) return null;
  if (typeof rec.x !== 'number' || typeof rec.y !== 'number') return null;
  if (!Number.isFinite(rec.x) || !Number.isFinite(rec.y)) return null;
  const pos = clampNormPoint({ x: rec.x, y: rec.y });

  return {
    id,
    x: pos.x,
    y: pos.y,
    text,
    color: sanitizeColor(rec.color),
    font_size: Math.round(
      clampNumber(
        typeof rec.font_size === 'number' ? rec.font_size : 18,
        WHITEBOARD_MIN_FONT_SIZE,
        WHITEBOARD_MAX_FONT_SIZE,
        18,
      ),
    ),
  };
}

export function sanitizeWhiteboardPayload(raw: unknown): WhiteboardSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { strokes: [], texts: [] };
  }
  const rec = raw as Record<string, unknown>;

  const strokeById = new Map<string, ClassroomWhiteboardStroke>();
  if (Array.isArray(rec.strokes)) {
    for (const entry of rec.strokes) {
      const clean = sanitizeWhiteboardStroke(entry);
      if (!clean) continue;
      strokeById.delete(clean.id);
      strokeById.set(clean.id, clean);
    }
  }
  const allStrokes = [...strokeById.values()];
  const strokes =
    allStrokes.length > WHITEBOARD_MAX_STROKES
      ? allStrokes.slice(allStrokes.length - WHITEBOARD_MAX_STROKES)
      : allStrokes;

  const textById = new Map<string, ClassroomWhiteboardText>();
  if (Array.isArray(rec.texts)) {
    for (const entry of rec.texts) {
      const clean = sanitizeWhiteboardText(entry);
      if (!clean) continue;
      textById.delete(clean.id);
      textById.set(clean.id, clean);
    }
  }
  const allTexts = [...textById.values()];
  const texts =
    allTexts.length > WHITEBOARD_MAX_TEXTS
      ? allTexts.slice(allTexts.length - WHITEBOARD_MAX_TEXTS)
      : allTexts;

  return { strokes, texts };
}

export function isTruncatedWhiteboardEvent(payload: Record<string, unknown>): boolean {
  return (
    payload.truncated === true || !Array.isArray(payload.strokes) || !Array.isArray(payload.texts)
  );
}

export function parseWhiteboardResponse(raw: unknown): ClassroomWhiteboardResponse | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.truncated === true) return null;
  if (!Array.isArray(rec.strokes) || !Array.isArray(rec.texts)) return null;
  if (typeof rec.version !== 'number' || !Number.isFinite(rec.version)) return null;
  const sanitized = sanitizeWhiteboardPayload(rec);
  return {
    lesson_id: typeof rec.lesson_id === 'string' ? rec.lesson_id : '',
    strokes: sanitized.strokes,
    texts: sanitized.texts,
    version: Math.max(0, Math.floor(rec.version)),
    updated_by: typeof rec.updated_by === 'string' ? rec.updated_by : null,
    updated_at: typeof rec.updated_at === 'string' ? rec.updated_at : null,
  };
}

export function applyRemoteWhiteboardMessage(
  current: WhiteboardSnapshot,
  message: WhiteboardRealtimeMessage,
): WhiteboardSnapshot {
  switch (message.type) {
    case 'wb:stroke-add': {
      const clean = sanitizeWhiteboardStroke(message.stroke);
      if (!clean) return current;
      const filtered = current.strokes.filter((item) => item.id !== clean.id);
      const combined = [...filtered, clean];
      const strokes =
        combined.length > WHITEBOARD_MAX_STROKES
          ? combined.slice(combined.length - WHITEBOARD_MAX_STROKES)
          : combined;
      return { strokes, texts: current.texts };
    }
    case 'wb:text-add': {
      const clean = sanitizeWhiteboardText(message.text);
      if (!clean) return current;
      const filtered = current.texts.filter((item) => item.id !== clean.id);
      const combined = [...filtered, clean];
      const texts =
        combined.length > WHITEBOARD_MAX_TEXTS
          ? combined.slice(combined.length - WHITEBOARD_MAX_TEXTS)
          : combined;
      return { strokes: current.strokes, texts };
    }
    case 'wb:erase': {
      if (message.ids.length === 0) return current;
      const targetIds = new Set(message.ids);
      return {
        strokes: current.strokes.filter((item) => !targetIds.has(item.id)),
        texts: current.texts.filter((item) => !targetIds.has(item.id)),
      };
    }
    case 'wb:clear':
      return { strokes: [], texts: [] };
    case 'wb:sync':
      return sanitizeWhiteboardPayload({
        strokes: message.strokes,
        texts: message.texts,
      });
    case 'wb:laser':
    case 'wb:stage':
      return current;
  }
}

export function mergeWhiteboardSnapshots(
  remote: WhiteboardSnapshot,
  local: WhiteboardSnapshot,
  options?: { deletedIds?: ReadonlySet<string>; clearedLocally?: boolean },
): WhiteboardSnapshot {
  if (options?.clearedLocally) {
    return sanitizeWhiteboardPayload(local);
  }
  const deletedIds = options?.deletedIds;
  const strokeMap = new Map<string, ClassroomWhiteboardStroke>();
  for (const stroke of remote.strokes) {
    if (deletedIds?.has(stroke.id)) continue;
    strokeMap.set(stroke.id, stroke);
  }
  for (const stroke of local.strokes) {
    if (deletedIds?.has(stroke.id)) continue;
    strokeMap.set(stroke.id, stroke);
  }

  const textMap = new Map<string, ClassroomWhiteboardText>();
  for (const item of remote.texts) {
    if (deletedIds?.has(item.id)) continue;
    textMap.set(item.id, item);
  }
  for (const item of local.texts) {
    if (deletedIds?.has(item.id)) continue;
    textMap.set(item.id, item);
  }

  return sanitizeWhiteboardPayload({
    strokes: [...strokeMap.values()],
    texts: [...textMap.values()],
  });
}

export function reconcileLocalDeletedIds(
  prevDeleted: ReadonlySet<string>,
  before: WhiteboardSnapshot,
  after: WhiteboardSnapshot,
): Set<string> {
  const nextDeleted = new Set(prevDeleted);
  const afterIds = new Set<string>();
  for (const stroke of after.strokes) afterIds.add(stroke.id);
  for (const item of after.texts) afterIds.add(item.id);

  for (const id of afterIds) {
    nextDeleted.delete(id);
  }
  for (const stroke of before.strokes) {
    if (!afterIds.has(stroke.id)) nextDeleted.add(stroke.id);
  }
  for (const item of before.texts) {
    if (!afterIds.has(item.id)) nextDeleted.add(item.id);
  }
  return nextDeleted;
}

export function reconcileRetrySavedSnapshot(
  saved: WhiteboardSnapshot,
  currentPresent: WhiteboardSnapshot,
  options: {
    hasNewerLocalEdits: boolean;
    deletedIds?: ReadonlySet<string>;
    clearedLocally?: boolean;
  },
): WhiteboardSnapshot {
  const cleanSaved = sanitizeWhiteboardPayload(saved);
  if (!options.hasNewerLocalEdits) {
    return cleanSaved;
  }
  return mergeWhiteboardSnapshots(cleanSaved, currentPresent, {
    ...(options.deletedIds ? { deletedIds: options.deletedIds } : {}),
    ...(options.clearedLocally !== undefined ? { clearedLocally: options.clearedLocally } : {}),
  });
}

export function parseWhiteboardDataChannelMessage(raw: unknown): WhiteboardRealtimeMessage | null {
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try {
      candidate = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
  const rec = candidate as Record<string, unknown>;
  const type = rec.type;
  if (typeof type !== 'string') return null;

  switch (type) {
    case 'wb:stroke-add': {
      const stroke = sanitizeWhiteboardStroke(rec.stroke);
      return stroke ? { type: 'wb:stroke-add', stroke } : null;
    }
    case 'wb:text-add': {
      const text = sanitizeWhiteboardText(rec.text ?? rec.item);
      return text ? { type: 'wb:text-add', text } : null;
    }
    case 'wb:erase': {
      const rawIds = Array.isArray(rec.ids) ? rec.ids : typeof rec.id === 'string' ? [rec.id] : [];
      const ids = rawIds
        .map((id) => sanitizeId(id))
        .filter((id): id is string => id !== null)
        .slice(0, WHITEBOARD_MAX_STROKES + WHITEBOARD_MAX_TEXTS);
      return ids.length > 0 ? { type: 'wb:erase', ids } : null;
    }
    case 'wb:clear':
      return { type: 'wb:clear' };
    case 'wb:sync': {
      const sanitized = sanitizeWhiteboardPayload({
        strokes: rec.strokes,
        texts: rec.texts,
      });
      const version =
        typeof rec.version === 'number' && Number.isFinite(rec.version)
          ? Math.max(0, Math.floor(rec.version))
          : undefined;
      return {
        type: 'wb:sync',
        strokes: sanitized.strokes,
        texts: sanitized.texts,
        ...(version !== undefined ? { version } : {}),
      };
    }
    case 'wb:laser': {
      if (typeof rec.x !== 'number' || typeof rec.y !== 'number') return null;
      if (!Number.isFinite(rec.x) || !Number.isFinite(rec.y)) return null;
      const pos = clampNormPoint({ x: rec.x, y: rec.y });
      return {
        type: 'wb:laser',
        x: pos.x,
        y: pos.y,
        ...(typeof rec.active === 'boolean' ? { active: rec.active } : {}),
      };
    }
    case 'wb:stage': {
      if (typeof rec.open !== 'boolean') return null;
      return { type: 'wb:stage', open: rec.open };
    }
    default:
      return null;
  }
}

export function serializeWhiteboardDataChannelMessage(message: WhiteboardRealtimeMessage): string {
  return JSON.stringify(message);
}

export function computeArrowHead(
  from: ClassroomWhiteboardPoint,
  to: ClassroomWhiteboardPoint,
  headLength: number,
): { left: ClassroomWhiteboardPoint; right: ClassroomWhiteboardPoint } | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return null;
  const angle = Math.atan2(dy, dx);
  const spread = Math.PI / 6;
  const size = Math.min(headLength, dist * 0.45);
  return {
    left: {
      x: to.x - size * Math.cos(angle - spread),
      y: to.y - size * Math.sin(angle - spread),
    },
    right: {
      x: to.x - size * Math.cos(angle + spread),
      y: to.y - size * Math.sin(angle + spread),
    },
  };
}

export function isWhiteboardEmpty(snapshot: WhiteboardSnapshot): boolean {
  return snapshot.strokes.length === 0 && snapshot.texts.length === 0;
}
