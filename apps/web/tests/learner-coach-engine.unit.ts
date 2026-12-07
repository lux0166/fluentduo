import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildContextualPrompts,
  createSseFrameParser,
  detectCoachEntityFromLocation,
  detectCoachRouteContext,
  formatCoachEngineBadge,
  listCoachThreads,
  mapCoachAskResponse,
  mapCoachMessagesToReplies,
  parseCoachInlineTokens,
  parseCoachMarkdownBlocks,
  streamLearnerCoach,
  type CoachSnapshot,
} from '../src/components/shell/learner-coach-engine';
import { ApiError } from '../src/api';

const baseSnapshot: CoachSnapshot = {
  pathname: '/student',
  enrollmentId: 'enr-42',
  dueReviewCount: 5,
  dailyUsed: 2,
  dailyLimit: 10,
  completedStages: 3,
  totalStages: 6,
  topRec: {
    skill: 'speaking',
    topicTitle: 'Phỏng vấn IT 2 phút',
    rationale: 'Độ trôi chảy cần thêm luyện tập',
  },
  weakestSkill: {
    skill: 'writing',
    latestScore: 5.5,
    scaleMax: 9,
  },
};

test('detectCoachRouteContext maps student sub-routes accurately', () => {
  assert.equal(detectCoachRouteContext('/student'), 'dashboard');
  assert.equal(detectCoachRouteContext('/student/lich-hoc'), 'schedule');
  assert.equal(detectCoachRouteContext('/student/lich-hoc/les-1'), 'schedule');
  assert.equal(detectCoachRouteContext('/student/lo-trinh'), 'roadmap');
  assert.equal(detectCoachRouteContext('/student/bang-hoc'), 'roadmap');
  assert.equal(detectCoachRouteContext('/student/bai-tap'), 'assignments');
  assert.equal(detectCoachRouteContext('/student/bai-tap/asg-1'), 'assignments');
  assert.equal(detectCoachRouteContext('/student/nang-luc'), 'competency');
  assert.equal(detectCoachRouteContext('/student/on-tap'), 'review');
  assert.equal(detectCoachRouteContext('/student/tu-luyen'), 'practice');
  assert.equal(detectCoachRouteContext('/student/ho-so'), 'other');
});

test('buildContextualPrompts adapts suggestions to current route and handles null dailyLimit', () => {
  const dashPrompts = buildContextualPrompts({ ...baseSnapshot, pathname: '/student' });
  const reviewPrompts = buildContextualPrompts({ ...baseSnapshot, pathname: '/student/on-tap' });
  const assignmentPrompts = buildContextualPrompts({
    ...baseSnapshot,
    pathname: '/student/bai-tap',
  });
  const practicePrompts = buildContextualPrompts({
    ...baseSnapshot,
    dailyLimit: null,
    pathname: '/student/tu-luyen',
  });

  assert.ok(dashPrompts.length >= 2);
  assert.ok(reviewPrompts.length >= 2);
  assert.ok(assignmentPrompts.length >= 2);
  assert.ok(practicePrompts.length >= 2);

  assert.notEqual(dashPrompts[0]?.label, reviewPrompts[0]?.label);
  assert.notEqual(reviewPrompts[0]?.label, assignmentPrompts[0]?.label);
  assert.notEqual(assignmentPrompts[0]?.label, practicePrompts[0]?.label);
});

test('mapCoachAskResponse maps backend coach-ask output to CoachReply with optional actionCard', () => {
  const mappedWithCard = mapCoachAskResponse({
    id: 'coach-1',
    question: 'Ôn FSRS hôm nay thế nào?',
    thought_summary: 'Đã đối chiếu hàng đợi FSRS từ máy chủ',
    answer: 'Bạn đang có 5 thẻ đến hạn cần ôn trong hôm nay.',
    provider_name: 'gemini_rest',
    model_name: 'gemini-2.5-flash',
    action_card: {
      title: 'Ôn 5 thẻ đến hạn',
      badge: '5 thẻ',
      detail: 'Mở Sổ từ FSRS.',
      primary_label: 'Áp dụng',
      primary_to: '/student/on-tap?den-han=1&ho-so=enr-42',
      secondary_label: 'Nói 1-1',
      secondary_to: '/student/tu-luyen?ho-so=enr-42&che-do=tro-chuyen',
    },
  });
  assert.equal(mappedWithCard.id, 'coach-1');
  assert.equal(mappedWithCard.thoughtSummary, 'Đã đối chiếu hàng đợi FSRS từ máy chủ');
  assert.equal(mappedWithCard.actionCard?.primaryTo, '/student/on-tap?den-han=1&ho-so=enr-42');
  assert.equal(
    mappedWithCard.actionCard?.secondaryTo,
    '/student/tu-luyen?ho-so=enr-42&che-do=tro-chuyen',
  );

  const mappedNoCard = mapCoachAskResponse({
    id: 'coach-2',
    question: 'Nên bắt đầu từ đâu?',
    thought_summary: 'Đã đọc lộ trình hiện tại',
    answer: 'Hãy hoàn thành chặng Nghe tiếp theo.',
    provider_name: 'deterministic_fixture',
    model_name: 'fixture-v1',
    action_card: null,
  });
  assert.equal(mappedNoCard.actionCard, undefined);

  const mappedWithTools = mapCoachAskResponse({
    id: 'coach-3',
    thread_id: '22222222-2222-4222-8222-222222222222',
    question: 'Tạo đề IELTS B2',
    thought_summary: 'Đã tạo đề thi mới',
    answer: 'Đề thi mới đã sẵn sàng.',
    provider_name: 'deterministic_fixture',
    model_name: 'fixture-v1',
    action_card: null,
    tool_results: [
      {
        tool_name: 'generate_exam',
        status: 'ok',
        title: 'Đề IELTS B2 Mock',
        summary: '6 câu hỏi',
        action_label: 'Vào phòng thi ngay',
        action_to: '/student/de-thi/lam-bai/44444444-4444-4444-8444-444444444444',
      },
    ],
  });
  assert.equal(mappedWithTools.threadId, '22222222-2222-4222-8222-222222222222');
  assert.equal(mappedWithTools.toolResults?.length, 1);
  assert.equal(mappedWithTools.toolResults?.[0]?.action_label, 'Vào phòng thi ngay');
});

test('detectCoachEntityFromLocation extracts UUID entities from student routes safely', () => {
  const attemptUuid = '44444444-4444-4444-8444-444444444444';
  const asgUuid = '11111111-1111-4111-8111-111111111111';
  const lessonUuid = '22222222-2222-4222-8222-222222222222';

  assert.deepEqual(detectCoachEntityFromLocation(`/student/de-thi/lam-bai/${attemptUuid}`), {
    entityType: 'exam_attempt',
    entityId: attemptUuid,
    label: 'Bài thi hiện tại',
  });
  assert.deepEqual(detectCoachEntityFromLocation(`/student/bai-tap/${asgUuid}`), {
    entityType: 'assignment',
    entityId: asgUuid,
    label: 'Bài tập hiện tại',
  });
  assert.deepEqual(detectCoachEntityFromLocation(`/student/lich-hoc/${lessonUuid}`), {
    entityType: 'lesson',
    entityId: lessonUuid,
    label: 'Buổi học 1-1',
  });
  assert.equal(detectCoachEntityFromLocation('/student'), null);
  assert.equal(detectCoachEntityFromLocation('/student/de-thi/lam-bai/not-a-uuid'), null);
});

test('createSseFrameParser reassembles SSE frames split across arbitrary chunks', () => {
  const raw = [
    'event: meta\ndata: {"type":"meta","thread_id":"t-1","entity_label":"Đề IELTS"}\n\n',
    'event: thought\ndata: {"type":"thought","text":"Đang phân tích"}\n\n',
    'event: delta\ndata: {"type":"delta","text":"Xin chào "}\n\n',
    'event: delta\ndata: {"type":"delta","text":"bạn!"}\n\n',
    'event: done\ndata: {"type":"done","id":"m-1","thread_id":"t-1","answer":"Xin chào bạn!"}\n\n',
  ].join('');

  const parser = createSseFrameParser();
  const frames: Array<{ event: string; data: string }> = [];
  for (let i = 0; i < raw.length; i += 11) {
    frames.push(...parser.push(raw.slice(i, i + 11)));
  }
  frames.push(...parser.flush());

  assert.equal(frames.length, 5);
  assert.equal(frames[0]?.event, 'meta');
  assert.equal(frames[2]?.event, 'delta');
  assert.deepEqual(JSON.parse(frames[4]?.data ?? '{}').answer, 'Xin chào bạn!');
});

test('formatCoachEngineBadge distinguishes local Qwen, internal engine, and cloud models', () => {
  assert.deepEqual(formatCoachEngineBadge('qwen2.5-1.5b-instruct', 'openai_compatible'), {
    label: 'qwen2.5-1.5b-instruct · Local',
    isLocalOrInternal: true,
  });
  assert.deepEqual(formatCoachEngineBadge('fluentduo-fixture-v1', 'deterministic_fixture'), {
    label: 'Thuật toán nội bộ · 0đ API',
    isLocalOrInternal: true,
  });
  assert.deepEqual(formatCoachEngineBadge('nvidia/nemotron-3.5-super', 'openai_compatible'), {
    label: 'nemotron-3.5-super',
    isLocalOrInternal: false,
  });
  assert.equal(formatCoachEngineBadge('', undefined), null);
});

test('buildContextualPrompts keeps core 1-1 study prompts without exam-generator clutter', () => {
  const routes = ['/student', '/student/tu-luyen', '/student/lich-hoc', '/student/lo-trinh'];
  for (const pathname of routes) {
    const prompts = buildContextualPrompts({ ...baseSnapshot, pathname });
    assert.ok(prompts.length >= 2);
    for (const prompt of prompts) {
      assert.equal(
        /tạo đề thi/i.test(prompt.label) || /tạo đề thi/i.test(prompt.query),
        false,
        `Unexpected exam-generator prompt on ${pathname}: ${prompt.label}`,
      );
    }
  }
});

test('BUG-05 & BUG-14: parseCoachMarkdownBlocks renders safe tokens and mapCoachMessagesToReplies preserves providerName/modelName', () => {
  const blocks = parseCoachMarkdownBlocks(
    'Chào **bạn**, dùng `present perfect` và *nhấn mạnh*.\n- Mục **một**\n- Mục <script>alert(1)</script>',
  );
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0]?.type, 'paragraph');
  assert.equal(blocks[1]?.type, 'list');
  if (blocks[0]?.type === 'paragraph') {
    const firstLine = blocks[0].lines[0] ?? [];
    assert.ok(firstLine.some((t) => t.type === 'bold' && t.text === 'bạn'));
    assert.ok(firstLine.some((t) => t.type === 'code' && t.text === 'present perfect'));
    assert.ok(firstLine.some((t) => t.type === 'italic' && t.text === 'nhấn mạnh'));
  }
  if (blocks[1]?.type === 'list') {
    assert.equal(blocks[1].items.length, 2);
    const scriptText = (blocks[1].items[1] ?? []).map((t) => t.text).join('');
    assert.equal(scriptText, 'Mục <script>alert(1)</script>');
  }
  // Unclosed markers degrade safely to text
  assert.deepEqual(parseCoachInlineTokens('**unclosed bold'), [
    { type: 'text', text: '**unclosed bold' },
  ]);

  const replies = mapCoachMessagesToReplies({
    thread: {
      id: 't1',
      enrollment_id: 'e1',
      title: 'Hội thoại',
      route_context: 'dashboard',
      entity_type: null,
      entity_id: null,
      message_count: 2,
      last_message_at: '2026-12-06T00:00:00.000Z',
      created_at: '2026-12-06T00:00:00.000Z',
    },
    items: [
      {
        id: 'm1',
        thread_id: 't1',
        role: 'user',
        content: 'Hỏi Alex',
        thought_summary: null,
        action_card: null,
        tool_results: null,
        provider_name: null,
        model_name: null,
        created_at: '2026-12-06T00:00:00.000Z',
      },
      {
        id: 'm2',
        thread_id: 't1',
        role: 'assistant',
        content: 'Trả lời Alex',
        thought_summary: 'Đã phân tích',
        action_card: null,
        tool_results: null,
        provider_name: 'openai_compatible',
        model_name: 'qwen2.5-1.5b-instruct',
        created_at: '2026-12-06T00:00:01.000Z',
      },
    ],
  });
  assert.equal(replies[0]?.providerName, 'openai_compatible');
  assert.equal(replies[0]?.modelName, 'qwen2.5-1.5b-instruct');
});

test('BUG-03: listCoachThreads guards missing items and streamLearnerCoach falls back on non-SSE/404 with 422 retry and throws on dropped SSE', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // 1. listCoachThreads returns [] on partial {} JSON payload
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;
    const threads = await listCoachThreads('enr-1');
    assert.deepEqual(threads, []);

    // 2. streamLearnerCoach gets 200 application/json from /stream -> falls back to /coach-ask,
    // preserves thread_id, retries minimal body on 422
    const seenBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ csrf_token: 'tok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/coach-ask/stream')) {
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/coach-ask')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        seenBodies.push(body);
        if ('thread_id' in body) {
          return new Response(JSON.stringify({ code: 'VALIDATION_FAILED' }), {
            status: 422,
            headers: { 'content-type': 'application/problem+json' },
          });
        }
        return new Response(
          JSON.stringify({
            id: 'reply-fallback',
            question: body.question,
            thought_summary: 'Fallback OK',
            answer: 'Phản hồi dự phòng',
            provider_name: 'deterministic_fixture',
            model_name: 'fixture-v1',
            action_card: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const fallbackReply = await streamLearnerCoach({
      enrollmentId: 'enr-1',
      question: 'Hỏi thử',
      pathname: '/student',
      threadId: '22222222-2222-4222-8222-222222222222',
      onEvent: () => undefined,
    });
    assert.equal(fallbackReply?.answer, 'Phản hồi dự phòng');
    assert.equal(seenBodies.length, 2);
    assert.ok('thread_id' in (seenBodies[0] ?? {}));
    assert.ok(!('thread_id' in (seenBodies[1] ?? {})));

    // 3. SSE stream that ends cleanly without done or error throws AI_STREAM_INTERRUPTED
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ csrf_token: 'tok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('event: delta\ndata: {"type":"delta","text":"Nửa chừng"}\n\n', {
        status: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
      });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        streamLearnerCoach({
          enrollmentId: 'enr-1',
          question: 'Ngắt giữa chừng',
          pathname: '/student',
          onEvent: () => undefined,
        }),
      (err: unknown) => err instanceof ApiError && err.code === 'AI_STREAM_INTERRUPTED',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
