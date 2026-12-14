import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { clearSessionToken } from '../src/api';
import {
  getClassroomWhiteboard,
  putClassroomWhiteboard,
  type ClassroomWhiteboardStroke,
  type ClassroomWhiteboardText,
} from '../src/classroom-booking-api';
import {
  applyRemoteWhiteboardMessage,
  clampNormPoint,
  computeArrowHead,
  createWhiteboardHistory,
  hitTestStrokeOrText,
  isTruncatedWhiteboardEvent,
  mergeWhiteboardSnapshots,
  parseWhiteboardDataChannelMessage,
  parseWhiteboardResponse,
  pushUndoSnapshot,
  reconcileLocalDeletedIds,
  reconcileRetrySavedSnapshot,
  redoWhiteboard,
  resolveWhiteboardDisplayColor,
  sanitizeWhiteboardPayload,
  serializeWhiteboardDataChannelMessage,
  simplifyStrokePoints,
  undoWhiteboard,
  WHITEBOARD_DEFAULT_COLOR,
  WHITEBOARD_MAX_POINTS_PER_STROKE,
  WHITEBOARD_MAX_STROKES,
  WHITEBOARD_MAX_TEXTS,
  type WhiteboardSnapshot,
} from '../src/classroom-whiteboard-model';
import { ClassroomWhiteboard } from '../src/classroom-whiteboard';
import { ClassroomAssignmentsPanel } from '../src/classroom-assignments-panel';

function resolveWebSrcDir(): string {
  const fromRoot = path.join(process.cwd(), 'apps', 'web', 'src');
  return existsSync(fromRoot) ? fromRoot : path.join(process.cwd(), 'src');
}

function makeStroke(overrides: Partial<ClassroomWhiteboardStroke> = {}): ClassroomWhiteboardStroke {
  return {
    id: 'st-1',
    tool: 'pen',
    color: '#ea580c',
    width: 4,
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.3, y: 0.2 },
    ],
    ...overrides,
  };
}

function makeText(overrides: Partial<ClassroomWhiteboardText> = {}): ClassroomWhiteboardText {
  return {
    id: 'tx-1',
    x: 0.4,
    y: 0.5,
    text: 'Present Perfect',
    color: '#18181b',
    font_size: 20,
    ...overrides,
  };
}

test('clampNormPoint clamps out-of-range and non-finite coordinates cleanly to 0..1', () => {
  assert.deepEqual(clampNormPoint({ x: -0.5, y: 1.75 }), { x: 0, y: 1 });
  assert.deepEqual(clampNormPoint({ x: Number.NaN, y: Number.POSITIVE_INFINITY }), { x: 0, y: 0 });
  assert.deepEqual(clampNormPoint({ x: 0.123456, y: 0.987654 }), { x: 0.1235, y: 0.9877 });
});

test('simplifyStrokePoints filters jitter and enforces maxPoints while preserving endpoints', () => {
  const dense = Array.from({ length: 1500 }, (_, i) => ({
    x: i / 1499,
    y: 0.5 + Math.sin(i / 20) * 0.1,
  }));
  const simplified = simplifyStrokePoints(dense, 0.0001, WHITEBOARD_MAX_POINTS_PER_STROKE);
  assert.ok(simplified.length <= WHITEBOARD_MAX_POINTS_PER_STROKE);
  assert.deepEqual(simplified[0], { x: 0, y: 0.5 });
  assert.equal(simplified[simplified.length - 1]?.x, 1);

  const jitter = [
    { x: 0.1, y: 0.1 },
    { x: 0.1001, y: 0.1001 },
    { x: 0.1002, y: 0.1002 },
    { x: 0.4, y: 0.4 },
  ];
  const deduped = simplifyStrokePoints(jitter, 0.01);
  assert.deepEqual(deduped, [
    { x: 0.1, y: 0.1 },
    { x: 0.4, y: 0.4 },
  ]);
});

test('hitTestStrokeOrText detects pen, line, arrow, rect edges, and texts in topmost order', () => {
  const snapshot: WhiteboardSnapshot = {
    strokes: [
      makeStroke({
        id: 'st-line',
        tool: 'line',
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.3, y: 0.1 },
        ],
      }),
      makeStroke({
        id: 'st-rect',
        tool: 'rect',
        points: [
          { x: 0.5, y: 0.2 },
          { x: 0.8, y: 0.5 },
        ],
      }),
      makeStroke({
        id: 'st-dot',
        tool: 'pen',
        points: [{ x: 0.2, y: 0.8 }],
      }),
    ],
    texts: [makeText({ id: 'tx-top', x: 0.15, y: 0.12, text: 'Grammar' })],
  };

  // Text overlaps near line and wins as topmost element
  assert.deepEqual(hitTestStrokeOrText(snapshot, { x: 0.17, y: 0.1 }), {
    kind: 'text',
    id: 'tx-top',
  });
  // Line segment outside text box
  assert.deepEqual(hitTestStrokeOrText(snapshot, { x: 0.28, y: 0.1 }), {
    kind: 'stroke',
    id: 'st-line',
  });
  // Rectangle edge hit vs hollow interior miss
  assert.deepEqual(hitTestStrokeOrText(snapshot, { x: 0.5, y: 0.35 }), {
    kind: 'stroke',
    id: 'st-rect',
  });
  assert.equal(hitTestStrokeOrText(snapshot, { x: 0.65, y: 0.35 }), null);
  // Single-point dot hit
  assert.deepEqual(hitTestStrokeOrText(snapshot, { x: 0.205, y: 0.8 }), {
    kind: 'stroke',
    id: 'st-dot',
  });
  // Empty region miss
  assert.equal(hitTestStrokeOrText(snapshot, { x: 0.95, y: 0.95 }), null);
});

test('undoWhiteboard and redoWhiteboard manage immutable history stacks and cap past size', () => {
  let history = createWhiteboardHistory();
  assert.equal(undoWhiteboard(history), history);
  assert.equal(redoWhiteboard(history), history);

  const s1 = makeStroke({ id: 'st-1' });
  const s2 = makeStroke({ id: 'st-2' });
  const t1 = makeText({ id: 'tx-1' });

  history = pushUndoSnapshot(history, { strokes: [s1], texts: [] }, 2);
  history = pushUndoSnapshot(history, { strokes: [s1, s2], texts: [] }, 2);
  history = pushUndoSnapshot(history, { strokes: [s1, s2], texts: [t1] }, 2);
  assert.equal(history.past.length, 2);
  assert.equal(history.present.texts.length, 1);

  history = undoWhiteboard(history);
  assert.equal(history.present.strokes.length, 2);
  assert.equal(history.present.texts.length, 0);
  assert.equal(history.future.length, 1);

  history = undoWhiteboard(history);
  assert.equal(history.present.strokes.length, 1);
  assert.equal(history.future.length, 2);

  history = redoWhiteboard(history);
  assert.equal(history.present.strokes.length, 2);
  assert.equal(history.future.length, 1);

  // Pushing a new change clears future redo stack
  history = pushUndoSnapshot(history, { strokes: [], texts: [] }, 2);
  assert.equal(history.future.length, 0);
  assert.equal(history.present.strokes.length, 0);
});

test('sanitizeWhiteboardPayload enforces backend bounds, color format, deduplication, and limits', () => {
  const oversizedStrokes = Array.from({ length: WHITEBOARD_MAX_STROKES + 25 }, (_, i) => ({
    id: `st-${i}`,
    tool: 'pen',
    color: '#2563EB',
    width: 99,
    points: [{ x: 2.5, y: -1 }],
  }));
  const oversizedTexts = Array.from({ length: WHITEBOARD_MAX_TEXTS + 10 }, (_, i) => ({
    id: `tx-${i}`,
    x: 0.5,
    y: 0.5,
    text: 'A'.repeat(600),
    color: 'not-a-color',
    font_size: 4,
  }));

  const cleaned = sanitizeWhiteboardPayload({
    strokes: [
      { id: '', tool: 'pen', color: '#000000', width: 2, points: [{ x: 0, y: 0 }] },
      { id: 'bad-tool', tool: 'spray', color: '#000000', width: 2, points: [{ x: 0, y: 0 }] },
      ...oversizedStrokes,
    ],
    texts: [
      { id: 'empty-text', x: 0.2, y: 0.2, text: '   ', color: '#000000', font_size: 16 },
      ...oversizedTexts,
    ],
  });

  assert.equal(cleaned.strokes.length, WHITEBOARD_MAX_STROKES);
  assert.equal(cleaned.strokes[0]?.width, 24);
  assert.equal(cleaned.strokes[0]?.color, '#2563eb');
  assert.deepEqual(cleaned.strokes[0]?.points[0], { x: 1, y: 0 });

  assert.equal(cleaned.texts.length, WHITEBOARD_MAX_TEXTS);
  assert.equal(cleaned.texts[0]?.text.length, 500);
  assert.equal(cleaned.texts[0]?.color, WHITEBOARD_DEFAULT_COLOR);
  assert.equal(cleaned.texts[0]?.font_size, 10);

  const parsedResponse = parseWhiteboardResponse({
    lesson_id: 'les-1',
    strokes: cleaned.strokes.slice(0, 1),
    texts: cleaned.texts.slice(0, 1),
    version: 3,
    updated_by: 'u-1',
    updated_at: '2026-12-14T10:00:00.000Z',
  });
  assert.ok(parsedResponse);
  assert.equal(parsedResponse.version, 3);
  assert.equal(parseWhiteboardResponse({ bad: true }), null);

  // Truncated PG NOTIFY payload (>7.5KB) must trigger reload, never overwrite with empty board
  const truncatedPayload = {
    truncated: true,
    lesson_id: 'les-1',
    version: 4,
    updated_by: 'u-1',
    updated_at: '2026-12-14T10:01:00.000Z',
  };
  assert.equal(isTruncatedWhiteboardEvent(truncatedPayload), true);
  assert.equal(parseWhiteboardResponse(truncatedPayload), null);
  assert.equal(
    isTruncatedWhiteboardEvent({ lesson_id: 'les-1', strokes: [], texts: [], version: 4 }),
    false,
  );
});

test('applyRemoteWhiteboardMessage and mergeWhiteboardSnapshots synchronize edits accurately', () => {
  const s1 = makeStroke({ id: 'st-1' });
  const s2 = makeStroke({ id: 'st-2', tool: 'arrow' });
  const t1 = makeText({ id: 'tx-1' });

  let state: WhiteboardSnapshot = { strokes: [], texts: [] };
  state = applyRemoteWhiteboardMessage(state, { type: 'wb:stroke-add', stroke: s1 });
  state = applyRemoteWhiteboardMessage(state, { type: 'wb:text-add', text: t1 });
  assert.equal(state.strokes.length, 1);
  assert.equal(state.texts.length, 1);

  // Ephemeral laser & stage do not alter drawing snapshot
  assert.equal(applyRemoteWhiteboardMessage(state, { type: 'wb:laser', x: 0.5, y: 0.5 }), state);
  assert.equal(applyRemoteWhiteboardMessage(state, { type: 'wb:stage', open: true }), state);

  // Erase removes matching ids across strokes and texts
  state = applyRemoteWhiteboardMessage(state, { type: 'wb:erase', ids: ['st-1', 'tx-1'] });
  assert.equal(state.strokes.length, 0);
  assert.equal(state.texts.length, 0);

  // Full sync replaces state
  state = applyRemoteWhiteboardMessage(state, {
    type: 'wb:sync',
    strokes: [s1, s2],
    texts: [t1],
    version: 5,
  });
  assert.equal(state.strokes.length, 2);
  assert.equal(state.texts.length, 1);

  // Conflict merge keeps remote & local additions while honoring local deletions
  const merged = mergeWhiteboardSnapshots(
    { strokes: [s1], texts: [t1] },
    { strokes: [s2], texts: [] },
    { deletedIds: new Set(['tx-1']) },
  );
  assert.deepEqual(
    merged.strokes.map((item) => item.id),
    ['st-1', 'st-2'],
  );
  assert.equal(merged.texts.length, 0);

  // Clear empties board
  state = applyRemoteWhiteboardMessage(state, { type: 'wb:clear' });
  assert.deepEqual(state, { strokes: [], texts: [] });

  // Clear followed by drawing a new stroke must NOT resurrect cleared items during merge
  const beforeClear: WhiteboardSnapshot = { strokes: [s1], texts: [t1] };
  const afterClear: WhiteboardSnapshot = { strokes: [], texts: [] };
  const deletedAfterClear = reconcileLocalDeletedIds(new Set(), beforeClear, afterClear);
  assert.equal(deletedAfterClear.has('st-1'), true);
  assert.equal(deletedAfterClear.has('tx-1'), true);
  const afterNewDraw: WhiteboardSnapshot = { strokes: [s2], texts: [] };
  const mergedAfterClearDraw = mergeWhiteboardSnapshots(beforeClear, afterNewDraw, {
    deletedIds: deletedAfterClear,
    clearedLocally: false,
  });
  assert.deepEqual(
    mergedAfterClearDraw.strokes.map((item) => item.id),
    ['st-2'],
  );
  assert.equal(mergedAfterClearDraw.texts.length, 0);

  // Undo restoring a previously deleted item clears it from deletedIds
  const deletedAfterUndo = reconcileLocalDeletedIds(deletedAfterClear, afterClear, beforeClear);
  assert.equal(deletedAfterUndo.has('st-1'), false);
  assert.equal(deletedAfterUndo.has('tx-1'), false);

  // In-flight local stroke drawn during 409 retry must be preserved, not clobbered by retried response
  const s3 = makeStroke({ id: 'st-3' });
  const preservedAfterRetry = reconcileRetrySavedSnapshot(
    { strokes: [s1], texts: [] },
    { strokes: [s1, s3], texts: [] },
    { hasNewerLocalEdits: true, deletedIds: new Set(), clearedLocally: false },
  );
  assert.deepEqual(
    preservedAfterRetry.strokes.map((item) => item.id),
    ['st-1', 'st-3'],
  );
});

test('parseWhiteboardDataChannelMessage validates all message types and rejects malformed frames', () => {
  const strokeMsg = parseWhiteboardDataChannelMessage(
    serializeWhiteboardDataChannelMessage({ type: 'wb:stroke-add', stroke: makeStroke() }),
  );
  assert.equal(strokeMsg?.type, 'wb:stroke-add');

  const textMsg = parseWhiteboardDataChannelMessage(
    serializeWhiteboardDataChannelMessage({ type: 'wb:text-add', text: makeText() }),
  );
  assert.equal(textMsg?.type, 'wb:text-add');

  const eraseMsg = parseWhiteboardDataChannelMessage(
    JSON.stringify({ type: 'wb:erase', ids: ['st-1', ''] }),
  );
  assert.deepEqual(eraseMsg, { type: 'wb:erase', ids: ['st-1'] });

  assert.deepEqual(parseWhiteboardDataChannelMessage('{"type":"wb:clear"}'), { type: 'wb:clear' });

  const syncMsg = parseWhiteboardDataChannelMessage({
    type: 'wb:sync',
    strokes: [makeStroke()],
    texts: [makeText()],
    version: 4,
  });
  assert.equal(syncMsg?.type, 'wb:sync');

  const laserMsg = parseWhiteboardDataChannelMessage({
    type: 'wb:laser',
    x: 1.4,
    y: -0.2,
    active: true,
  });
  assert.deepEqual(laserMsg, { type: 'wb:laser', x: 1, y: 0, active: true });

  assert.deepEqual(parseWhiteboardDataChannelMessage({ type: 'wb:stage', open: true }), {
    type: 'wb:stage',
    open: true,
  });

  // Invalid frames return null
  for (const invalid of [
    '',
    'not-json',
    null,
    42,
    { type: 'wb:unknown' },
    { type: 'wb:stage', open: 'yes' },
    { type: 'wb:laser', x: 'bad', y: 0.5 },
    { type: 'wb:erase', ids: [] },
  ]) {
    assert.equal(parseWhiteboardDataChannelMessage(invalid), null);
  }
});

test('resolveWhiteboardDisplayColor adapts ink for dark surfaces and computeArrowHead computes valid wings', () => {
  assert.equal(resolveWhiteboardDisplayColor('#18181b', false), '#18181b');
  assert.equal(resolveWhiteboardDisplayColor('#18181b', true), '#f4f4f5');
  assert.equal(resolveWhiteboardDisplayColor('#ea580c', true), '#ea580c');

  const head = computeArrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 16);
  assert.ok(head);
  assert.ok(head.left.x < 100 && head.right.x < 100);
  assert.equal(computeArrowHead({ x: 10, y: 10 }, { x: 10, y: 10 }, 16), null);
});

test('getClassroomWhiteboard and putClassroomWhiteboard hit exact classroom whiteboard endpoints', async (t) => {
  clearSessionToken();
  const calls: Array<{ url: string; method: string }> = [];

  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url: String(input), method });
    if (String(input) === '/api/v1/auth/csrf') {
      return new Response(JSON.stringify({ csrf_token: 'csrf-wb' }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        lesson_id: 'les-wb-1',
        strokes: [],
        texts: [],
        version: 1,
        updated_by: 'u-1',
        updated_at: '2026-12-14T10:00:00.000Z',
      }),
      { status: 200 },
    );
  });

  try {
    const loaded = await getClassroomWhiteboard('les-wb-1');
    assert.equal(loaded.lesson_id, 'les-wb-1');
    const saved = await putClassroomWhiteboard('les-wb-1', {
      strokes: [makeStroke()],
      texts: [makeText()],
      version: 0,
    });
    assert.equal(saved.version, 1);

    const apiCalls = calls.filter((c) => c.url !== '/api/v1/auth/csrf');
    assert.deepEqual(apiCalls, [
      { url: '/api/v1/lessons/les-wb-1/classroom/whiteboard', method: 'GET' },
      { url: '/api/v1/lessons/les-wb-1/classroom/whiteboard', method: 'PUT' },
    ]);
  } finally {
    clearSessionToken();
  }
});

test('ClassroomWhiteboard and ClassroomAssignmentsPanel render cleanly in SSR', () => {
  const liveHtml = renderToStaticMarkup(
    createElement(ClassroomWhiteboard, {
      lessonId: 'les-ssr-1',
      userId: 'u-ssr-1',
      variant: 'live',
    }),
  );
  assert.match(liveHtml, /data-testid="classroom-whiteboard"/);
  assert.match(liveHtml, /data-testid="classroom-whiteboard-toolbar"/);
  assert.match(liveHtml, /flex-nowrap[^"]*overflow-x-auto/);
  assert.match(liveHtml, /data-testid="classroom-whiteboard-canvas"/);
  assert.match(liveHtml, /aria-label="Bút vẽ"/);

  const archiveHiddenHtml = renderToStaticMarkup(
    createElement(ClassroomWhiteboard, {
      lessonId: 'les-ssr-1',
      userId: 'u-ssr-1',
      readOnly: true,
      variant: 'archive',
      hideWhenEmpty: true,
    }),
  );
  assert.equal(archiveHiddenHtml, '');

  const panelHtml = renderToStaticMarkup(
    createElement(ClassroomAssignmentsPanel, {
      lessonId: 'les-ssr-1',
      enrollmentId: 'enr-ssr-1',
      role: 'teacher',
      canTeach: true,
      enrollmentClosed: false,
      lessonCancelled: false,
    }),
  );
  assert.match(panelHtml, /data-testid="classroom-assignments-panel"/);
  assert.match(panelHtml, /Giao bài tập/);
});

test('classroom-whiteboard.tsx and classroom-assignments-panel.tsx enforce anti-slop, jargon-free copy, and accessibility rules', () => {
  const srcDir = resolveWebSrcDir();
  const files = ['classroom-whiteboard.tsx', 'classroom-assignments-panel.tsx'];
  const forbiddenTerms = [
    /\bWebRTC\b/i,
    /\bDataChannel\b/i,
    /\bSSE\b/,
    /\bFSRS\b/,
    /\bPCE\b/,
    /\bJSON\b/,
    /\bP2P\b/i,
    /AI tự sinh/i,
    /độc nhất/i,
    /Oops/i,
    /[\u{1F300}-\u{1FAFF}]/u,
  ];

  for (const rel of files) {
    const content = readFileSync(path.join(srcDir, rel), 'utf8');
    // Check JSX text & user-facing string attributes (strip comments/imports/types)
    const visibleStrings: string[] = [];
    for (const match of content.matchAll(/>([^<>{}]+)</g)) {
      const text = match[1]?.trim();
      if (text) visibleStrings.push(text);
    }
    for (const match of content.matchAll(/\b(?:aria-label|title|placeholder|label)="([^"]+)"/g)) {
      const text = match[1]?.trim();
      if (text) visibleStrings.push(text);
    }

    for (const text of visibleStrings) {
      for (const pattern of forbiddenTerms) {
        assert.equal(
          pattern.test(text),
          false,
          `${rel}: forbidden jargon/slop matched ${pattern} in "${text}"`,
        );
      }
      assert.equal(text.includes('!'), false, `${rel}: exclamation mark in UI copy "${text}"`);
    }

    assert.equal(/\bspace-[xy]-/.test(content), false, `${rel}: must not use space-x/space-y`);
    assert.equal(
      content.includes('(mở trong tab mới)'),
      false,
      `${rel}: must use aria-describedby instead of inline new-tab text`,
    );
  }

  // Verify whiteboard dark surface & single-row mobile toolbar rules
  const whiteboardSource = readFileSync(path.join(srcDir, 'classroom-whiteboard.tsx'), 'utf8');
  assert.ok(
    whiteboardSource.includes('border-zinc-800 bg-zinc-950 text-zinc-100'),
    'classroom-whiteboard.tsx outer container must apply explicit dark mode surface via isDarkSurface',
  );
  assert.ok(
    whiteboardSource.includes('border-zinc-800 bg-zinc-900 text-zinc-100'),
    'classroom-whiteboard.tsx toolbar must apply explicit dark mode surface via isDarkSurface',
  );
  assert.ok(
    whiteboardSource.includes('flex-nowrap items-center gap-2 overflow-x-auto'),
    'classroom-whiteboard.tsx toolbar must be a single horizontal scrollable strip on mobile',
  );

  // Verify classroom-assignments-panel keeps useLoad key stable across SSE refreshToken bumps
  const assignmentsSource = readFileSync(
    path.join(srcDir, 'classroom-assignments-panel.tsx'),
    'utf8',
  );
  assert.equal(
    assignmentsSource.includes('`${lessonId}:${enrollmentId}:${refreshToken}`') ||
      assignmentsSource.includes(
        'classroom-assignments:${lessonId}:${enrollmentId}:${refreshToken}',
      ),
    false,
    'classroom-assignments-panel.tsx must not put refreshToken in useLoad key (would defeat retainOnReload)',
  );

  // Verify realtime.ts registers all 4 new classroom SSE events
  const realtimeSource = readFileSync(path.join(srcDir, 'realtime.ts'), 'utf8');
  for (const eventName of [
    'classroom.whiteboard',
    'classroom.agenda',
    'classroom.notes',
    'classroom.assignment',
  ]) {
    assert.ok(
      realtimeSource.includes(`'${eventName}'`),
      `realtime.ts must register SSE event ${eventName}`,
    );
  }
});
