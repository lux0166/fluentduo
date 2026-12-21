import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { AiPlacementGeneratorService } from '../../apps/api/src/modules/first-conversation/ai-assessment.generator';
import {
  buildFixtureAiExam,
  extractSnapshotStems,
  pickFreshThemeSeed,
  presentAiExamForLearner,
} from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';
import type { AppConfig } from '../../apps/api/src/shared/config/app-config';

test('FD-01: NIM streams six bounded sections and retries only the rejected section', async () => {
  const studentId = randomUUID();
  const cfg = {
    env: {
      NODE_ENV: 'production',
      AI_ENABLED: true,
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
      AI_API_KEY: 'test-only',
      AI_MODEL: 'unit-model',
      AI_TIMEOUT_MS: 60000,
      AI_PLACEMENT_NIM_MODEL: 'nvidia/placement-only',
    },
  } as unknown as AppConfig;
  const otherRequests: string[] = [];
  const defaultProvider = new AiProviderRegistry(cfg, async (_url, init) => {
    const b = JSON.parse(String(init?.body));
    otherRequests.push(b.model);
    assert.ok(!b.stream);
    return Response.json({
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
    });
  });
  const other = await defaultProvider.generateStructuredJson({
    system: 'sys',
    user: 'usr',
    schemaName: 'other_exam',
    routingHint: 'exam_generation',
    jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    fixtureOutput: () => ({ ok: false }),
    validate: (raw) => ({ ok: true, data: raw as { ok: boolean } }),
  });
  assert.equal(other.data.ok, true);
  assert.deepEqual(otherRequests, ['unit-model']);
  const f = buildFixtureAiExam({
    themeSeed: pickFreshThemeSeed({ goal: 'work' }, [], () => 0),
    generationId: randomUUID(),
    generatedAt: new Date().toISOString(),
  });
  const parts: Record<string, unknown> = {
    grammar: {
      theme_label: 'Hội thảo kỹ thuật',
      facts_en: [
        'the designs meet current standards',
        'the coordinator can attend the meeting',
        'the shop has enough supplies',
        'the bags arrived on Tuesday',
        'the driver can meet the deadline',
        'the mechanic is back at work',
        'the supplier needs a revised order',
        'the machine needs an overhaul',
      ],
    },
    cloze: {
      messages: [
        {
          context_en:
            'Several large shipments of refrigerated fruit are waiting at the terminal, and a new delivery plan is needed before trucks can leave.',
          context_vi:
            'Một số lô trái cây đông lạnh đang chờ tại cảng và cần có kế hoạch giao hàng mới trước khi xe tải khởi hành.',
          action_en: 'update the shipping schedule',
          action_vi: 'cập nhật lịch vận chuyển',
        },
        {
          context_en:
            'Staff have been unable to access the employee directory or the central booking system since they arrived at work this morning.',
          context_vi:
            'Từ lúc đến văn phòng sáng nay, nhân viên không thể truy cập danh bạ nội bộ hoặc hệ thống đặt chỗ chung.',
          action_en: 'contact the support desk',
          action_vi: 'liên hệ bộ phận hỗ trợ',
        },
      ],
    },
    single_1: {
      heading_en: 'Shipping instruments to a distribution centre',
      context_en:
        'We have a shipment of medical instruments to prepare for the new distribution centre. Please follow the revised checklist.',
      context_vi:
        'Chúng ta cần chuẩn bị một lô thiết bị y tế cho trung tâm phân phối mới. Vui lòng làm theo danh sách mới.',
      tasks: [
        { action_en: 'check the delivery address', action_vi: 'kiểm tra địa chỉ giao hàng' },
        { action_en: 'print the shipping labels', action_vi: 'in nhãn vận chuyển' },
        { action_en: 'seal the boxes', action_vi: 'niêm phong các thùng' },
        { action_en: 'book the collection van', action_vi: 'đặt xe lấy hàng' },
      ],
    },
    single_2: {
      heading_en: 'Regional conference registration and catering',
      context_en:
        'Please use the new registration system for our regional conference. Each member of the team has a specific role.',
      context_vi:
        'Vui lòng dùng hệ thống đăng ký mới cho hội nghị khu vực. Mỗi thành viên trong nhóm có vai trò riêng.',
      tasks: [
        { action_en: 'update the list of guests', action_vi: 'cập nhật danh sách khách' },
        { action_en: 'confirm the speakers', action_vi: 'xác nhận diễn giả' },
        { action_en: 'arrange catering for the event', action_vi: 'đặt tiệc cho sự kiện' },
        { action_en: 'prepare the guest badges', action_vi: 'chuẩn bị thẻ đeo cho khách' },
      ],
    },
    double: {
      topic_en: 'packing requirements',
      topic_vi: 'quy cách đóng gói',
      agenda_en:
        'Our warehouse team will compare the latest sample crates and agree on a packing method for the next shipment.',
      agenda_vi:
        'Nhóm kho sẽ so sánh các thùng mẫu và thống nhất cách đóng gói cho lô hàng tiếp theo.',
      change_en:
        'The buyer needs to inspect the samples before our discussion, so we have adjusted the arrangements for the workshop.',
      change_vi:
        'Khách hàng cần kiểm tra hàng mẫu trước khi chúng ta thảo luận nên lịch hội thảo đã thay đổi.',
    },
    pragmatics_writing: {
      pragmatics_questions: f.questions.slice(26).map((q) => ({
        ...q,
        explanation_vi: q.explanation_vi.replace(/phương án A/gi, 'cách trả lời này'),
      })),
      writing_tasks: [...f.writing_tasks].reverse(),
      speaking_prompt: f.speaking_prompt,
    },
  };
  const calls: string[] = [];
  let releaseCloze!: () => void;
  const grammarStarted = new Promise<void>((resolve) => {
    releaseCloze = resolve;
  });
  let startedWhileWaiting = false;
  const providers = new AiProviderRegistry(cfg, async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const name = body.response_format.json_schema.name.replace('ai_placement_v2_chunk_', '');
    calls.push(name);
    if (name === 'grammar') releaseCloze();
    if (name === 'cloze' && calls.length === 1) {
      await Promise.race([
        grammarStarted,
        new Promise<void>((resolve) => setTimeout(resolve, 300)),
      ]);
      startedWhileWaiting = calls.includes('grammar');
    }
    assert.equal(body.stream, true);
    const patterns = new Set<string>();
    JSON.stringify(body.response_format, (key, value: unknown) => {
      if (key === 'pattern' && typeof value === 'string') patterns.add(value);
      return value;
    });
    assert.equal(patterns.size, 1);
    for (const pattern of patterns) {
      assert.doesNotMatch(pattern, /\[.*\[/);
      assert.match('Công việc – 9:00', new RegExp(pattern, 'u'));
      assert.doesNotMatch('Bài설关于', new RegExp(pattern, 'u'));
    }
    assert.doesNotMatch(JSON.stringify(body.messages), /previous learner item/);
    assert.equal(body.model, 'nvidia/placement-only');
    const data = structuredClone(parts[name]);
    if (!data) throw Error('Unexpected section ' + name);
    const first = calls.filter((x) => x === name).length === 1;
    if (first && name === 'double')
      throw Object.assign(Error('slow response'), { name: 'TimeoutError' });
    if (first && name === 'single_1')
      throw Object.assign(Error('socket timed out'), { code: 'ETIMEDOUT' });
    if (first && name === 'cloze') Object.assign(data as object, { messages: [] });
    if (name === 'grammar' && calls.filter((x) => x === name).length <= 2)
      Object.assign(data as object, { theme_label: 'Tiếng Hàn 설' });
    const event = JSON.stringify({
      choices: [{ delta: { content: JSON.stringify(data) }, finish_reason: 'stop' }],
    });
    return new Response('data: ' + event + '\n\ndata: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  const result = await new AiPlacementGeneratorService(providers, cfg).generateUniqueExam({
    studentId,
    recentStems: ['previous learner item retained only for server-side checks'],
    recentThemeKeys: [],
    answers: { goal: 'work' },
  });
  assert.equal(startedWhileWaiting, true);
  assert.deepEqual(calls.sort(), [
    'cloze',
    'cloze',
    'double',
    'double',
    'grammar',
    'grammar',
    'grammar',
    'pragmatics_writing',
    'single_1',
    'single_1',
    'single_2',
  ]);
  assert.deepEqual(
    result.passages.filter((p) => p.kind === 'single').map((p) => p.label),
    ['Bài đọc 1', 'Bài đọc 2'],
  );
  assert.equal(result.provenance, 'ai_live');
  assert.equal(result.model, 'nvidia/placement-only');
  assert.equal(result.questions.length, 30);
  assert.deepEqual(
    result.questions.slice(14, 22).map((q) => [q.id, q.passage_id]),
    Array.from({ length: 8 }, (_, i) => ['q' + (i + 15), i < 4 ? 'p_single_1' : 'p_single_2']),
  );
  assert.equal(result.writing_tasks[0]?.prompt_en, f.writing_tasks[0]?.prompt_en);
  assert.equal(result.writing_tasks.length, 2);
  assert.equal(result.passages.length, 6);
  for (const passage of result.passages.filter((p) => p.kind === 'cloze')) {
    assert.deepEqual(passage.body.match(/\[\d\]/g), ['[1]', '[2]', '[3]']);
  }
  for (const q of presentAiExamForLearner(result, studentId, false, {}).questions) {
    assert.equal(q.review, undefined);
    assert.equal('correct_answer' in q, false);
  }

  // Omitting old text from the prompt must not allow a repeated exam through.
  const repeat = new AiPlacementGeneratorService(providers, cfg);
  await assert.rejects(
    repeat.generateUniqueExam({
      studentId,
      recentThemeKeys: [],
      recentStems: extractSnapshotStems(result),
      answers: { goal: 'work' },
    }),
    { code: 'AI_ASSESSMENT_UNAVAILABLE' },
  );
});
