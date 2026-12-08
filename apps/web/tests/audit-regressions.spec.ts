import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const id = (number: number) => '00000000-0000-4000-8000-' + String(number).padStart(12, '0');
const timestamp = '2026-11-21T01:00:00Z';
const student = {
  id: id(1),
  roles: ['student'],
  display_name: 'Minh',
  status: 'active',
  must_change_password: false,
  created_at: timestamp,
  version: 1,
};
const enrollment = {
  id: id(2),
  student_id: student.id,
  status: 'active',
  version: 1,
  course_title_snapshot: 'Tiếng Anh giao tiếp',
  student_display_name: 'Minh',
};
const rubric = {
  version: 'general-comm-v1',
  title: 'Giao tiếp',
  scale_min: 0,
  scale_max: 10,
  unit_label: 'điểm',
};
const empty = { items: [], next_cursor: null };
const practice = {
  status: 'ready',
  version: 1,
  mode: 'skill_practice',
  difficulty_band: 'core',
  resolved_rubric: rubric,
  created_at: timestamp,
  attempts: [],
};
const speaking = {
  ...practice,
  id: id(3),
  skill: 'speaking',
  topic_title: 'Speaking',
  prompt_payload: {
    skill: 'speaking',
    part_kind: 'part2_cue_card',
    speaking_seconds: 60,
    prep_seconds: 30,
    prompt_title: 'Speaking prompt',
    cue_points: [],
    follow_up_questions: [],
    model_outline: [],
  },
};
const listening = (number: number, label: string) => ({
  ...practice,
  id: id(number),
  skill: 'listening',
  topic_title: label,
  prompt_payload: {
    skill: 'listening',
    scenario_title: 'Listen ' + label,
    segments: [{ speaker_label: 'A', text: label }],
    questions: [],
  },
});

async function mockPractice(
  page: Page,
  sessions: { id: string }[],
  readSession: (id: string) => unknown,
  audioMode: 'browser_only' | 'provider_audio' = 'provider_audio',
) {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: student });
    if (path.endsWith('/enrollments'))
      return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path.endsWith('/enrollments/' + enrollment.id)) return route.fulfill({ json: enrollment });
    if (path.endsWith('/ai-consent'))
      return route.fulfill({ json: { allowed: true, can_update: true, version: 1 } });
    if (path.endsWith('/recommendations')) {
      return route.fulfill({
        json: {
          audio_mode: audioMode,
          ai_enabled: true,
          ai_consent_allowed: true,
          ai_consent_version: 1,
          practice_access: 'full',
          execution_mode: 'provider',
          resolved_rubric: rubric,
          daily_limit: 10,
          daily_used: 1,
          due_review_count: 0,
          recommendations: [],
          weakest_skills: [],
        },
      });
    }
    if (path.endsWith('/review-cards')) {
      return route.fulfill({
        json: {
          ...empty,
          summary: {
            due_count: 0,
            mastered_count: 0,
            box_counts: { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    }
    if (path.endsWith('/sessions')) return route.fulfill({ json: { ...empty, items: sessions } });
    const sessionId = path.split('/').at(-1);
    if (sessionId && sessions.some((session) => session.id === sessionId)) {
      const result = readSession(sessionId);
      if (result === undefined)
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      return route.fulfill({ json: result });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
}

async function installSpeechRecognitionFixture(page: Page) {
  await page.addInitScript(() => {
    const recognition = {
      onresult: null as ((event: { results: { transcript: string }[][] }) => void) | null,
      onend: null as (() => void) | null,
      stops: 0,
      start() {},
      stop() {
        this.stops++;
      },
    };
    Object.assign(window, {
      SpeechRecognition: class {
        constructor() {
          return recognition;
        }
      },
      speechFixture: {
        finish(transcript: string) {
          recognition.onresult?.({ results: [[{ transcript }]] });
          recognition.onend?.();
        },
        hasResultHandler: () => recognition.onresult !== null,
        stopCount: () => recognition.stops,
      },
    });
  });
}

test('browser speech preserves a final transcript emitted after Stop', async ({ page }) => {
  await mockPractice(page, [speaking], () => speaking, 'browser_only');
  await installSpeechRecognitionFixture(page);
  await page.goto('/student/tu-luyen?phien=' + speaking.id);
  const start = page.getByTestId('speaking-start-rec-btn');
  const transcript = page.getByLabel(/Nội dung bài nói/);
  const submit = page.getByTestId('speaking-submit-btn');
  await transcript.fill('Draft words.');
  await start.click();
  await page.getByTestId('speaking-stop-rec-btn').click();
  await expect(start).toBeDisabled();
  await expect(submit).toBeDisabled();
  expect(await page.evaluate(() => Reflect.get(window, 'speechFixture').stopCount())).toBe(1);
  await page.evaluate(() => Reflect.get(window, 'speechFixture').finish('The final words.'));
  await expect(transcript).toHaveValue('The final words.');
  await expect(start).toBeEnabled();
  await expect(submit).toBeEnabled();
  expect(await page.evaluate(() => Reflect.get(window, 'speechFixture').hasResultHandler())).toBe(
    false,
  );
});

test('switching speaking sessions detaches recognition during a pending Stop', async ({ page }) => {
  const next = {
    ...speaking,
    id: id(9),
    topic_title: 'Another speaking session',
    prompt_payload: { ...speaking.prompt_payload, prompt_title: 'Another speaking prompt' },
  };
  await mockPractice(
    page,
    [speaking, next],
    (id) => (id === speaking.id ? speaking : next),
    'browser_only',
  );
  await installSpeechRecognitionFixture(page);
  await page.goto('/student/tu-luyen?phien=' + speaking.id);
  await page.getByTestId('speaking-start-rec-btn').click();
  await page.getByTestId('speaking-stop-rec-btn').click();
  await page
    .locator('.practice-history-row')
    .filter({ hasText: next.topic_title })
    .getByRole('button', { name: 'Mở phiên' })
    .click();
  await expect(page.getByRole('heading', { name: 'Another speaking prompt' })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'speechFixture').hasResultHandler()))
    .toBe(false);
  await page.evaluate(() =>
    Reflect.get(window, 'speechFixture').finish('Words from the old session.'),
  );
  await expect(page.getByLabel(/Nội dung bài nói/)).toBeEmpty();
});

async function installMicrophoneFixture(page: Page) {
  await mockPractice(page, [speaking], () => speaking);
  await page.addInitScript(() => {
    type AudioFixture = { grant?: () => void; finish?: () => void; starts: number; stops: number };
    const fixture: AudioFixture = { starts: 0, stops: 0 };
    Object.assign(window, {
      audioFixture: fixture,
      SpeechRecognition: undefined,
      webkitSpeechRecognition: undefined,
    });
    navigator.mediaDevices.getUserMedia = () =>
      new Promise((resolve) => {
        fixture.grant = () =>
          resolve({ getTracks: () => [{ stop: () => fixture.stops++ }] } as unknown as MediaStream);
      });
    Object.assign(window, {
      MediaRecorder: class {
        state = 'inactive';
        ondataavailable?: (event: { data: Blob }) => void;
        onstop?: () => void;
        start() {
          fixture.starts++;
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          fixture.finish = () => {
            this.ondataavailable?.({ data: new Blob(['recording'], { type: 'audio/webm' }) });
            this.onstop?.();
          };
        }
      },
    });
  });
}

test('speaking waits for final recording data before sending an audio attempt', async ({
  page,
}) => {
  await installMicrophoneFixture(page);
  await page.route('**/auth/csrf', (route) => route.fulfill({ json: { csrf_token: 'test' } }));
  await page.route('**/attempts/audio', (route) =>
    route.fulfill({ status: 422, json: { code: 'VALIDATION_FAILED' } }),
  );
  await page.goto('/student/tu-luyen?phien=' + speaking.id);
  await page.getByLabel(/Nội dung bài nói/).fill('I am practising my spoken English.');
  const submit = page.getByTestId('speaking-submit-btn');
  await expect(submit).toBeEnabled();
  await page.getByTestId('speaking-start-rec-btn').click();
  await page.evaluate(() => Reflect.get(window, 'audioFixture').grant());
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'audioFixture').starts)).toBe(1);
  await expect(submit).toBeDisabled();
  await page.getByTestId('speaking-stop-rec-btn').click();
  await expect(page.getByText('Đang hoàn tất bản thu âm…')).toBeVisible();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => Reflect.get(window, 'audioFixture').finish());
  await expect(page.getByTestId('speaking-recorded-audio')).toBeVisible();
  const request = page.waitForRequest('**/attempts/audio');
  await submit.click();
  expect((await request).headers()['content-type']).toMatch(/^multipart\/form-data/);
});

for (const action of ['stop', 'leave'] as const) {
  test(`a late microphone grant releases the stream after ${action}`, async ({ page }) => {
    await installMicrophoneFixture(page);
    await page.goto('/student/tu-luyen?phien=' + speaking.id);
    await page.getByTestId('speaking-start-rec-btn').click();
    if (action === 'stop') {
      await page.getByTestId('speaking-stop-rec-btn').click();
      await expect(page.getByTestId('speaking-start-rec-btn')).toBeVisible();
    } else {
      await page.getByRole('link', { name: 'Thông báo', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Thông báo', exact: true })).toBeVisible();
    }
    await page.evaluate(() => Reflect.get(window, 'audioFixture').grant());
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'audioFixture').stops)).toBe(1);
    expect(await page.evaluate(() => Reflect.get(window, 'audioFixture').starts)).toBe(0);
  });
}

test('switching to Sổ từ stops active speaking capture while preserving draft', async ({
  page,
}) => {
  await installMicrophoneFixture(page);
  await page.goto('/student/tu-luyen?phien=' + speaking.id);
  const transcript = page.getByLabel(/Nội dung bài nói/);
  await transcript.fill('Speaking draft preserved.');
  await page.getByTestId('speaking-start-rec-btn').click();
  await page.evaluate(() => Reflect.get(window, 'audioFixture').grant());
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'audioFixture').starts)).toBe(1);
  await expect(page.getByTestId('speaking-stop-rec-btn')).toBeVisible();

  const focusTabs = page.getByRole('navigation', { name: 'Chọn khu vực tự luyện' });
  await focusTabs.getByRole('button', { name: 'Sổ từ' }).click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'audioFixture').stops)).toBe(1);
  await page.evaluate(() => Reflect.get(window, 'audioFixture').finish());

  await focusTabs.getByRole('button', { name: 'Luyện bài' }).click();
  await expect(page.getByTestId('speaking-start-rec-btn')).toBeVisible();
  await expect(page.getByTestId('speaking-start-rec-btn')).toBeEnabled();
  await expect(transcript).toHaveValue('Speaking draft preserved.');
});

test('practice checks an unchanged queued session across a transient error and refreshes the selected session', async ({
  page,
}) => {
  const queued = { ...speaking, status: 'queued', prompt_payload: null };
  let reads = 0;
  await mockPractice(page, [queued], () => {
    reads++;
    if (reads === 3) return undefined;
    return reads < 4 ? queued : { ...speaking, version: 2 };
  });
  await page.goto('/student/tu-luyen?phien=' + speaking.id);
  await expect(
    page.getByText('Hệ thống đang chuẩn bị nội dung bài tập cho phiên này…'),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Speaking prompt' })).toBeVisible();
  expect(reads).toBe(4);
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect.poll(() => reads).toBe(5);
});

test('practice detects scoring completion even when the session version is unchanged', async ({
  page,
}) => {
  const attempt = { id: id(8), attempt_number: 1, status: 'running' };
  const grading = { ...speaking, status: 'in_progress', attempts: [attempt] };
  let reads = 0;
  await mockPractice(page, [grading], () => {
    if (++reads <= 2) return grading;
    return { ...grading, attempts: [{ ...attempt, status: 'succeeded' }] };
  });
  await page.goto('/student/tu-luyen?phien=' + speaking.id);
  await expect(page.getByRole('tab', { name: /đang chấm/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hoàn thành phiên Nói' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Lượt 1', exact: true })).toBeVisible();
  expect(reads).toBe(3);
});

test('practice keeps polling when an old terminal response follows a newer pending snapshot', async ({
  page,
}) => {
  const attempt = { id: id(8), attempt_number: 1, status: 'running' };
  const grading = { ...speaking, status: 'in_progress', attempts: [attempt], version: 2 };
  await mockPractice(page, [grading], () => grading);
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reads = 0;
  await page.route('**/sessions/' + speaking.id, async (route) => {
    if (++reads === 1) {
      await pending;
      return route.fulfill({ json: speaking });
    }
    return route.fulfill({
      json: { ...grading, attempts: [{ ...attempt, status: 'succeeded' }], version: 3 },
    });
  });
  await page.goto('/student/tu-luyen?phien=' + speaking.id);
  await expect(page.getByRole('tab', { name: /đang chấm/ })).toBeVisible();
  release();
  await expect(page.getByRole('button', { name: 'Hoàn thành phiên Nói' })).toBeVisible();
  expect(reads).toBe(2);
});

test('selecting the open practice session reloads its details', async ({ page }) => {
  const queued = { ...speaking, status: 'queued', prompt_payload: null };
  let reads = 0;
  await mockPractice(page, [queued], () => ({
    ...speaking,
    version: 2,
    prompt_payload: { ...speaking.prompt_payload, prompt_title: 'Speaking prompt ' + ++reads },
  }));
  await page.goto('/student/tu-luyen?phien=' + speaking.id);
  await expect(page.getByRole('heading', { name: 'Speaking prompt 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Đang mở', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Speaking prompt 2' })).toBeVisible();
});

test('switching listening sessions discards audio arriving from the previous session', async ({
  page,
}) => {
  const alpha = listening(4, 'Alpha');
  const beta = listening(5, 'Beta');
  await mockPractice(page, [alpha, beta], (sessionId) => (sessionId === alpha.id ? alpha : beta));
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let finished = false;
  await page.route('**/sessions/' + alpha.id + '/audio', async (route) => {
    await pending;
    await route
      .fulfill({ json: { audio_base64: 'QUxQSEE=', mime_type: 'audio/wav', duration_seconds: 37 } })
      .catch(() => {});
    finished = true;
  });
  await page.route('**/sessions/' + beta.id + '/audio', (route) =>
    route.fulfill({
      json: { audio_base64: 'QkVUQQ==', mime_type: 'audio/wav', duration_seconds: 21 },
    }),
  );
  await page.goto('/student/tu-luyen?phien=' + alpha.id);
  const requested = page.waitForRequest('**/sessions/' + alpha.id + '/audio');
  await page.getByTestId('listening-play-btn').click();
  await requested;
  await page
    .locator('.practice-history-row')
    .filter({ hasText: 'Beta' })
    .getByRole('button', { name: 'Mở phiên' })
    .click();
  await expect(page.getByRole('heading', { name: 'Listen Beta' })).toBeVisible();
  release();
  await expect.poll(() => finished).toBe(true);
  await expect(page.getByTestId('listening-server-audio')).toHaveCount(0);
  await expect(page.getByText('Đã phát: 0 lần')).toBeVisible();
  await page.getByTestId('listening-play-btn').click();
  await expect(page.getByText('Thời lượng: 21s')).toBeVisible();
  const bytes = await page.getByTestId('listening-server-audio').evaluate(async (element) => {
    const audio = element as HTMLAudioElement;
    return (await fetch(audio.src)).text();
  });
  expect(bytes).toBe('BETA');
});

test('a stalled session check reaches the retry screen and then opens login', async ({ page }) => {
  await page.addInitScript(() => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    let stalled = false;
    AbortSignal.timeout = (milliseconds) =>
      timeout(!stalled && milliseconds === 10_000 ? 50 : milliseconds);
    const fetchOriginal = window.fetch;
    window.fetch = (input, options) => {
      if (input === '/api/v1/auth/me' && !stalled && options?.signal) {
        stalled = true;
        const signal = options.signal;
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      }
      return fetchOriginal(input, options);
    };
  });
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } }),
  );
  await page.goto('/dang-nhap');
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
});

test('login restores the original route after a required password change', async ({ page }) => {
  let actor: typeof student | null = null;
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me'))
      return actor
        ? route.fulfill({ json: actor })
        : route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/auth/sessions')) {
      actor = { ...student, must_change_password: true };
      return route.fulfill({ status: 201, json: { csrf_token: 'test', user: actor } });
    }
    if (path.endsWith('/auth/password-changes')) {
      actor = student;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
  const target = '/student/bai-tap/' + id(6) + '?ho-so=' + enrollment.id + '#main';
  await page.goto(target);
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await page.locator('#email').fill('fixture@example.invalid');
  await page.locator('#password').fill('temporary-fixture-password');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/doi-mat-khau$/);
  await page.locator('#password').fill('temporary-fixture-password');
  await page.locator('#new-password').fill('updated-fixture-password');
  await page.getByRole('button', { name: 'Lưu mật khẩu' }).click();
  await expect(page).toHaveURL(new URL(target, page.url()).href);
});

test('signing back in after session expiry restores the open assignment', async ({ page }) => {
  const assignment = {
    id: id(6),
    title: 'Bài tập cần mở lại',
    due_at: timestamp,
    instructions: 'Viết một câu',
    submission_state: 'not_submitted',
  };
  let expired = true;
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: student });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/auth/sessions')) {
      expired = false;
      return route.fulfill({ status: 201, json: { csrf_token: 'test', user: student } });
    }
    if (path.endsWith('/assignments/' + assignment.id)) {
      return expired
        ? route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } })
        : route.fulfill({ json: assignment });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
  const target = '/student/bai-tap/' + assignment.id + '?ho-so=' + enrollment.id + '#main';
  await page.goto(target);
  await expect(page.getByRole('alert')).toContainText('Phiên đăng nhập đã hết hạn');
  await page.locator('#email').fill('fixture@example.invalid');
  await page.locator('#password').fill('fixture-password');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(new URL(target, page.url()).href);
  await expect(page.getByRole('heading', { name: assignment.title })).toBeVisible();
});

test('admin opens an off-page enrollment and checks the student before recording payment', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const other = { ...enrollment, id: id(7), student_display_name: 'Lan' };
  const listQueries: (string | null)[] = [];
  let sentEnrollment: string | undefined;
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: { ...student, roles: ['admin'] } });
    if (path.endsWith('/enrollments')) {
      const query = url.searchParams.get('q');
      listQueries.push(query);
      return route.fulfill({
        json: query ? { ...empty, items: [enrollment] } : { items: [other], next_cursor: 'next' },
      });
    }
    if (path.endsWith('/enrollments/' + enrollment.id)) return route.fulfill({ json: enrollment });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/payment-records') && request.method() === 'POST') {
      sentEnrollment = request.postDataJSON().enrollment_id;
      return route.fulfill({ status: 201, json: {} });
    }
    return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
  });
  await page.goto('/admin/thanh-toan?ho-so=' + enrollment.id);
  const select = page.getByRole('combobox', { name: 'Hồ sơ học' });
  await expect(select.getByRole('option', { name: /^Lan · / })).toHaveCount(1);
  await expect(select.getByRole('option', { name: /^Minh · / })).toHaveCount(1);
  await expect(select).toHaveValue(enrollment.id);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
  expect(listQueries).toEqual([null]);
  await page.getByRole('searchbox').fill('Minh');
  await page.getByRole('button', { name: 'Tìm hồ sơ' }).click();
  await expect.poll(() => listQueries.at(-1)).toBe('Minh');
  await expect(select.getByRole('option', { name: /^Lan · / })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ghi nhận thanh toán', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Ghi nhận thanh toán' });
  await expect(dialog).toContainText('Minh');
  await expect(dialog).toContainText(enrollment.id);
  await dialog.getByLabel('Số tiền (VND)').fill('100000');
  await dialog.getByLabel('Số buổi').fill('1');
  await dialog.getByLabel('Mã tham chiếu').fill('Fixture payment');
  await dialog.getByRole('button', { name: 'Ghi nhận thanh toán' }).click();
  await expect.poll(() => sentEnrollment).toBe(enrollment.id);
});

for (const [path, submit] of [
  ['/dang-ky', 'Gửi đăng ký'],
  ['/tro-thanh-giao-vien', 'Gửi hồ sơ ứng tuyển'],
] as const) {
  test(`server validation restores field focus on ${path}`, async ({ page }) => {
    await page.route('**/api/v1/auth/csrf', (route) =>
      route.fulfill({ json: { csrf_token: 'test' } }),
    );
    await page.route('**/api/v1/admissions', (route) =>
      route.fulfill({
        status: 422,
        json: { code: 'VALIDATION_FAILED', errors: [{ path: ['email'], code: 'INVALID_FORMAT' }] },
      }),
    );
    await page.setViewportSize({ width: 390, height: 760 });
    await page.goto(path);
    await page.locator('#display_name').fill('Fixture Applicant');
    const email = page.locator('#email');
    await email.fill('fixture@example.invalid');
    if (path === '/tro-thanh-giao-vien') {
      await page.locator('#motivation').fill('Use English at work');
      await page.locator('#availability').fill('Tuesday evening');
      await page.locator('#specialties').fill('Business English');
      await page.locator('#experience_years').fill('3');
    } else {
      const candidatePassword = crypto.randomUUID();
      await page.locator('#password').fill(candidatePassword);
      await page.locator('#confirm_password').fill(candidatePassword);
    }
    await page.locator('#consent').check();
    await page.getByRole('button', { name: submit, exact: true }).click();
    await expect(email).toBeFocused();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toHaveValue('fixture@example.invalid');
  });
}

test('keyboard skip keeps the signup email verification token', async ({ page }) => {
  await page.goto('/xac-minh-email#token=fixture-invitation');
  const heading = page.getByRole('heading', { name: 'Xác minh email', exact: true });
  await expect(heading).toBeVisible();
  await page.getByRole('link', { name: 'Đến nội dung chính', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await expect(page).toHaveURL(/#token=fixture-invitation$/);
  await expect(heading).toBeVisible();
});

test('admin can reconcile a linked payment order outside the inbox list', async ({ page }) => {
  const linkedId = id(81);
  const eventId = id(82);
  const lessonId = id(83);
  const order = {
    id: linkedId,
    order_code: 'FDOLDFIXTURE',
    amount_vnd: 300000,
    credit_units: 1,
    expires_at: timestamp,
    created_at: timestamp,
  };
  let detailReads = 0;
  let submittedOrder: string | undefined;
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: { ...student, roles: ['admin'] } });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/enrollments'))
      return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path.endsWith('/enrollments/' + enrollment.id)) return route.fulfill({ json: enrollment });
    if (path.endsWith('/students/' + student.id)) return route.fulfill({ json: student });
    if (path.endsWith('/credit-ledger'))
      return route.fulfill({
        json: {
          ...empty,
          totals: { available: 0, reserved: 0, consumed: 0 },
          items: [
            {
              id: id(84),
              lesson_id: lessonId,
              kind: 'reserve',
              created_at: timestamp,
              available_delta: -1,
              reserved_delta: 1,
              consumed_delta: 0,
            },
          ],
        },
      });
    if (path.endsWith('/credit-lots')) return route.fulfill({ json: { lots: [] } });
    if (path.endsWith('/billing/webhook-events'))
      return route.fulfill({
        json: {
          ...empty,
          items: [
            {
              id: eventId,
              order_id: linkedId,
              provider_tx_id: 'Linked transfer',
              status: 'needs_review',
              amount_vnd: 300000,
              occurred_at: timestamp,
              version: 1,
            },
          ],
        },
      });
    if (path.endsWith('/payment-orders/' + linkedId)) {
      detailReads++;
      return route.fulfill({
        json: { ...order, status: 'expired', version: 1 },
      });
    }
    if (path.endsWith('/billing/webhook-events/' + eventId + '/resolutions')) {
      submittedOrder = request.postDataJSON().order_id;
      return route.fulfill({ status: 201, json: {} });
    }
    if (
      path.endsWith('/payment-orders') &&
      url.searchParams.get('enrollment_id') === enrollment.id
    ) {
      return route.fulfill({
        json: {
          ...empty,
          items: [
            {
              ...order,
              status: submittedOrder ? 'paid' : 'expired',
              version: submittedOrder ? 2 : 1,
            },
          ],
        },
      });
    }
    if (path.endsWith('/payment-records') || path.endsWith('/payment-orders'))
      return route.fulfill({ json: empty });
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/thanh-toan?ho-so=' + enrollment.id);
  const qrCard = page.getByTestId('vietqr-card');
  await expect(qrCard).toContainText('Hết hạn');
  await page.getByRole('button', { name: 'Đối soát với lệnh' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('combobox')).toHaveValue(linkedId);
  await expect(dialog.locator('option:checked')).toContainText('FDOLDFIXTURE');
  expect(detailReads).toBe(1);
  await dialog.getByLabel('Ghi chú đối soát').fill('Đã kiểm tra giao dịch');
  await dialog.getByRole('button', { name: 'Xác nhận đối soát' }).click();
  await expect.poll(() => submittedOrder).toBe(linkedId);
  await expect(qrCard).toContainText('Đã thanh toán');
  await page.getByText('Lịch sử biến động số buổi học', { exact: true }).click();
  const lessonLink = page.getByRole('link', { name: 'Xem buổi học' });
  await expect(lessonLink).toHaveAttribute(
    'href',
    '/admin/lich-su?ho-so=' + enrollment.id + '&loai=lesson&noi-dung=' + lessonId,
  );
  await lessonLink.click();
  await expect(page.getByRole('heading', { name: 'Nhật ký thay đổi' })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Nhật ký thay đổi' })).toBeVisible();
  await page.goto('/admin/tien-bo?ho-so=' + enrollment.id);
  await expect(page.getByRole('heading', { name: 'Tiến bộ học tập' })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Tiến bộ học tập' })).toBeVisible();
});

test('practice filters reset cursors while preserving the open session', async ({ page }) => {
  const first = listening(61, 'Luyện nghe trang một');
  const second = listening(62, 'Luyện nghe trang hai');
  const queries: { skill: string | null; status: string | null; cursor: string | null }[] = [];
  await mockPractice(page, [first, second], (id) => (id === first.id ? first : second));
  await page.route(/\/api\/v1\/ai-practice\/sessions\?/, (route) => {
    const params = new URL(route.request().url()).searchParams;
    const entry = {
      skill: params.get('skill'),
      status: params.get('status'),
      cursor: params.get('cursor'),
    };
    queries.push(entry);
    return route.fulfill({
      json: {
        items: entry.cursor ? [second] : [first],
        next_cursor: entry.cursor ? null : 'next-session',
      },
    });
  });
  const deckQueries: string[] = [];
  await page.route(/\/api\/v1\/ai-practice\/review-cards\?/, (route) => {
    const params = new URL(route.request().url()).searchParams;
    deckQueries.push(params.toString());
    return route.fulfill({
      json: {
        ...empty,
        summary: {
          due_count: 0,
          mastered_count: 0,
          box_counts: { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
        },
      },
    });
  });

  await page.goto('/student/tu-luyen?ho-so=' + enrollment.id + '&phien=' + first.id);
  const history = page.getByRole('region', { name: 'Lịch sử phiên tự luyện' });
  await history.getByRole('button', { name: 'Trang sau' }).click();
  await expect(history.getByText(new RegExp(second.topic_title))).toBeVisible();
  expect(queries.at(-1)?.cursor).toBe('next-session');
  await history.getByLabel('Kỹ năng của phiên').selectOption('listening');
  await history.getByLabel('Trạng thái phiên').selectOption('ready');
  await expect
    .poll(() => queries.at(-1))
    .toEqual({ skill: 'listening', status: 'ready', cursor: null });
  await expect(history.getByRole('button', { name: 'Đang mở' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Chọn khu vực tự luyện' })
    .getByRole('button', { name: 'Sổ từ' })
    .click();
  const deck = page.getByTestId('practice-review-deck');
  await deck.getByLabel('Kỹ năng của thẻ').selectOption('reading');
  await deck.getByLabel('Trạng thái thẻ').selectOption('mastered');
  await expect.poll(() => new URLSearchParams(deckQueries.at(-1)).get('status')).toBe('mastered');
  expect(new URLSearchParams(deckQueries.at(-1)).get('skill')).toBe('reading');
  await expect(deck.getByText('Không có thẻ khớp với bộ lọc.')).toBeVisible();
});

test('admin reconciliation inbox stays usable when payment-orders returns 503 and VietQR hides pending QR immediately on cancel', async ({
  page,
}) => {
  const eventId = id(91);
  const orderId = id(92);
  let ignored = false;
  let cancelled = false;
  let releasePoll: () => void = () => {};
  const pollGate = new Promise<void>((resolve) => {
    releasePoll = resolve;
  });
  let releaseSecondPoll = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: { ...student, roles: ['admin'] } });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/notifications'))
      return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path.endsWith('/enrollments'))
      return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path.endsWith('/enrollments/' + enrollment.id)) return route.fulfill({ json: enrollment });
    if (path.endsWith('/students/' + student.id)) return route.fulfill({ json: student });
    if (path.endsWith('/credit-ledger'))
      return route.fulfill({
        json: { ...empty, totals: { available: 2, reserved: 0, consumed: 0 } },
      });
    if (path.endsWith('/credit-lots'))
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 2, lesson_reserved: 0, refund_held: 0, consumed: 0, refunded: 0 },
          lots: [],
        },
      });
    if (path.endsWith('/payment-orders/' + enrollment.id)) return route.fulfill({ status: 404 });
    if (path.endsWith('/payment-order-quote')) {
      return route.fulfill({
        json: {
          available: true,
          credit_units: 2,
          min_credit_units: 1,
          max_credit_units: 10,
          amount_vnd: 500000,
          can_choose_credit_units: true,
        },
      });
    }
    if (path.endsWith('/refund-quote')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          requested_units: 1,
          max_refundable_units: 0,
          amount_vnd: 0,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 2, lesson_reserved: 0, refund_held: 0, consumed: 0, refunded: 0 },
          allocations: [],
        },
      });
    }
    if (path.endsWith('/billing/webhook-events')) {
      return route.fulfill({
        json: {
          ...empty,
          items: ignored
            ? []
            : [
                {
                  id: eventId,
                  provider: 'sepay',
                  account_number: '123456',
                  provider_tx_id: 'TX-503-OK',
                  amount_vnd: 500000,
                  transfer_content: 'FDPENDING01',
                  occurred_at: timestamp,
                  status: 'needs_review',
                  verification_mode: 'sandbox_fixture',
                  exception_code: null,
                  order_id: null,
                  payment_id: null,
                  reconciled_by: null,
                  reconciled_at: null,
                  reconciliation_note: null,
                  version: 1,
                  received_at: timestamp,
                },
              ],
        },
      });
    }
    if (path.endsWith(`/billing/webhook-events/${eventId}/resolutions`)) {
      ignored = true;
      return route.fulfill({ status: 201, json: {} });
    }
    if (path.endsWith('/payment-orders') && url.searchParams.has('status')) {
      return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
    }
    if (
      path.endsWith('/payment-orders') &&
      url.searchParams.get('enrollment_id') === enrollment.id
    ) {
      if (cancelled && !releaseSecondPoll) {
        await pollGate;
      }
      const orderPayload = {
        id: orderId,
        enrollment_id: enrollment.id,
        created_by: student.id,
        provider: 'vietqr_sandbox',
        order_code: 'FDPENDING01',
        bank_bin: '970436',
        account_number: '123456',
        account_name: 'FLUENTDUO',
        amount_vnd: 500000,
        credit_units: 2,
        status: cancelled ? 'cancelled' : 'pending',
        can_cancel: !cancelled,
        qr_payload: '000201010212',
        transfer_content: 'FDPENDING01',
        payment_id: null,
        expires_at: '2026-11-29T00:00:00Z',
        paid_at: null,
        cancelled_at: cancelled ? timestamp : null,
        version: cancelled ? 2 : 1,
        created_at: timestamp,
      };
      return route.fulfill({ json: { ...empty, items: [orderPayload] } });
    }
    if (path.endsWith(`/payment-orders/${orderId}/cancellations`)) {
      cancelled = true;
      return route.fulfill({
        status: 201,
        json: {
          id: orderId,
          enrollment_id: enrollment.id,
          created_by: student.id,
          provider: 'vietqr_sandbox',
          order_code: 'FDPENDING01',
          bank_bin: '970436',
          account_number: '123456',
          account_name: 'FLUENTDUO',
          amount_vnd: 500000,
          credit_units: 2,
          status: 'cancelled',
          can_cancel: false,
          qr_payload: '000201010212',
          transfer_content: 'FDPENDING01',
          payment_id: null,
          expires_at: '2026-11-29T00:00:00Z',
          paid_at: null,
          cancelled_at: timestamp,
          version: 2,
          created_at: timestamp,
        },
      });
    }
    if (path.endsWith('/payment-records') || path.endsWith('/refund-requests'))
      return route.fulfill({ json: empty });
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/thanh-toan?ho-so=' + enrollment.id);

  // Webhook event still renders and can be ignored despite /payment-orders?status=pending|expired returning 503
  await expect(page.getByText(/TX-503-OK/)).toBeVisible();
  await page.getByRole('button', { name: 'Bỏ qua' }).click();
  const ignoreDialog = page.getByRole('dialog');
  await ignoreDialog.getByLabel('Lý do bỏ qua').fill('Chuyển khoản nhầm');
  await ignoreDialog.getByRole('button', { name: 'Xác nhận bỏ qua' }).click();
  await expect(page.getByText('Chưa có giao dịch cần xử lý')).toBeVisible();

  // VietQR card hides QR and cancel button immediately when cancellation finishes, even before reload resolves
  const qrCard = page.getByTestId('vietqr-card');
  await expect(qrCard).toContainText('Chờ chuyển khoản');
  await qrCard.getByRole('button', { name: 'Hủy lệnh chuyển khoản' }).click();
  const cancelDialog = page.getByRole('dialog');
  await cancelDialog.getByLabel('Lý do hủy lệnh').fill('Khách đổi gói học');
  await cancelDialog.getByRole('button', { name: 'Xác nhận hủy lệnh' }).click();
  await expect(qrCard).toContainText('Đã hủy');
  await expect(qrCard.getByRole('button', { name: 'Hủy lệnh chuyển khoản' })).toHaveCount(0);
  await expect(qrCard.locator('svg')).toHaveCount(0);
  releaseSecondPoll = true;
  releasePoll();
});

test('admin account roles dialog updates non-admin workspace roles when /admin/roles returns 503 and recovers on retry', async ({
  page,
}) => {
  const actorUser = {
    ...student,
    id: id(93),
    email: 'admin@example.invalid',
    display_name: 'Admin',
    roles: ['admin'],
    admin_roles: [{ id: id(94), slug: 'super_admin', name: 'Quản trị tối cao' }],
    permissions: ['users.view', 'users.manage', 'rbac.view', 'rbac.manage'],
  };
  let staffUser = {
    ...student,
    id: id(95),
    email: 'lan@example.invalid',
    display_name: 'Cô Lan',
    roles: ['student'],
    admin_roles: [],
    permissions: [],
    version: 1,
    created_at: timestamp,
  };
  const financeRole = {
    id: id(96),
    slug: 'finance_admin',
    name: 'Tài chính',
    description: 'Quản lý thu chi',
    is_system: true,
    permissions: ['users.view'],
    assigned_user_count: 1,
    version: 1,
    created_at: timestamp,
    updated_at: timestamp,
  };
  let rolesFails = true;
  let putRolesBody: unknown = null;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const method = req.method();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: actorUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/users' && method === 'GET') {
      return route.fulfill({ json: { items: [actorUser, staffUser], next_cursor: null } });
    }
    if (path === '/admin/roles' && method === 'GET') {
      if (rolesFails) {
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      }
      return route.fulfill({ json: { items: [financeRole] } });
    }
    if (path === `/users/${staffUser.id}/roles` && method === 'PUT') {
      putRolesBody = req.postDataJSON();
      staffUser = { ...staffUser, roles: ['teacher'], version: 2 };
      return route.fulfill({ json: staffUser });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/tai-khoan');
  const staffRow = page.getByRole('article', { name: 'Tài khoản lan@example.invalid' });
  await expect(staffRow).toBeVisible();
  await staffRow.getByRole('button', { name: 'Phân quyền', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Phân vai trò tài khoản' });
  await expect(dialog).toBeVisible();
  const submitButton = dialog.getByRole('button', { name: 'Lưu phân quyền' });
  await expect(submitButton).toBeEnabled();

  await dialog.getByLabel('Quản trị').check();
  await expect(dialog.getByRole('button', { name: 'Thử lại' })).toBeVisible();
  await expect(submitButton).toBeDisabled();

  rolesFails = false;
  await dialog.getByRole('button', { name: 'Thử lại' }).click();
  await expect(dialog.getByLabel('Tài chính')).toBeVisible();
  await expect(submitButton).toBeEnabled();

  await dialog.getByLabel('Quản trị').uncheck();
  await dialog.getByLabel('Học viên').uncheck();
  await dialog.getByLabel('Giáo viên').check();
  await dialog.getByLabel('Lý do thay đổi').fill('Chuyển vai trò sang giáo viên');
  await submitButton.click();

  await expect(dialog).toHaveCount(0);
  expect(putRolesBody).toEqual({
    version: 1,
    roles: ['teacher'],
    reason: 'Chuyển vai trò sang giáo viên',
  });
});

test('academic_admin views enrollment balance without requesting credit-ledger', async ({
  page,
}) => {
  const academicAdmin = {
    ...student,
    id: id(97),
    email: 'academic@example.invalid',
    display_name: 'Học vụ',
    roles: ['admin'],
    admin_roles: [{ id: id(98), slug: 'academic_admin', name: 'Học vụ' }],
    permissions: ['academics.view', 'academics.manage'],
  };
  const academicEnrollment = {
    ...enrollment,
    credits_available: 6,
    mentor_id: id(99),
    mentor_display_name: 'Cô Hà',
    agreed_price_vnd: 2500000,
    package_units_snapshot: 10,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
  };
  let creditLedgerCalls = 0;

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: academicAdmin });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [academicEnrollment], next_cursor: null } });
    if (path === `/enrollments/${academicEnrollment.id}`)
      return route.fulfill({ json: academicEnrollment });
    if (path === `/enrollments/${academicEnrollment.id}/credit-ledger`) {
      creditLedgerCalls += 1;
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/enrollments/${academicEnrollment.id}/ai-consent`) {
      return route.fulfill({ json: { allowed: true, can_update: false, version: 1 } });
    }
    if (path === `/students/${student.id}`) {
      return route.fulfill({
        json: {
          user_id: student.id,
          display_name: 'Minh',
          contact: '0901234567',
          target_description: 'IELTS 7.0',
          weekly_study_goal_days: 4,
          version: 1,
        },
      });
    }
    if (path === '/courses') return route.fulfill({ json: empty });
    if (path === '/users') return route.fulfill({ json: empty });
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/ho-so?ho-so=' + academicEnrollment.id);
  const creditsRegion = page.getByRole('region', { name: 'Số buổi học' });
  await expect(creditsRegion).toBeVisible();
  await expect(creditsRegion.locator('.balance-main')).toContainText('6');
  await expect(creditsRegion.getByRole('link', { name: 'Xem thanh toán' })).toHaveCount(0);
  await expect(creditsRegion.getByRole('link', { name: 'Lịch học' })).toBeVisible();
  expect(creditLedgerCalls).toBe(0);
});

test('admin command palette searches users and admissions by display_name and email', async ({
  page,
}) => {
  const fullAdmin = {
    ...student,
    id: id(100),
    email: 'super@example.invalid',
    display_name: 'Quản trị',
    roles: ['admin'],
    admin_roles: [{ id: id(101), slug: 'super_admin', name: 'Quản trị tối cao' }],
    permissions: ['dashboard.view', 'users.view', 'academics.view', 'admissions.view'],
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: fullAdmin });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/admin/dashboard') {
      return route.fulfill({
        json: {
          period: { from: '2026-11-20', to: '2026-11-26', timezone: 'Asia/Ho_Chi_Minh' },
          previous_period: { from: '2026-11-13', to: '2026-11-19', timezone: 'Asia/Ho_Chi_Minh' },
          counts: {
            active_students: 1,
            active_teachers: 1,
            active_enrollments: 1,
            active_courses: 1,
          },
          revenue: { collected_vnd: 0, refunded_vnd: 0, net_vnd: 0, previous_net_vnd: 0 },
          lessons_summary: { completed: 0, cancelled: 0, upcoming: 0 },
          series: [],
          action_queues: {
            pending_admissions: [],
            needs_review_webhooks: [],
            pending_refunds: [],
            unverified_legacy_lots: [],
            low_credit_enrollments: [],
          },
        },
      });
    }
    if (path === '/users') {
      return route.fulfill({
        json: {
          items: [
            {
              id: id(102),
              display_name: 'Nguyễn Văn An',
              email: 'vanan@example.invalid',
              roles: ['student'],
              admin_roles: [],
              permissions: [],
              status: 'active',
              must_change_password: false,
              version: 1,
              created_at: timestamp,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/courses') return route.fulfill({ json: empty });
    if (path === '/admissions') {
      return route.fulfill({
        json: {
          items: [
            {
              id: id(103),
              kind: 'student',
              display_name: 'Trần Bảo An',
              email: 'baoan@example.invalid',
              motivation: 'Communication',
              availability: 'Evening',
              specialties: null,
              experience_years: null,
              profile_url: null,
              status: 'pending',
              review_note: null,
              user_id: null,
              version: 1,
              created_at: timestamp,
              reviewed_at: null,
            },
          ],
          next_cursor: null,
        },
      });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin');
  await page.getByRole('button', { name: 'Tìm kiếm nhanh' }).click();
  const palette = page.getByRole('dialog', { name: 'Tìm kiếm nhanh quản trị' });
  await palette.getByPlaceholder('Tìm màn hình, email, khóa học, ứng viên...').fill('an');

  await expect(palette.getByText('Nguyễn Văn An', { exact: true })).toBeVisible();
  await expect(palette.getByText('Trần Bảo An', { exact: true })).toBeVisible();
  await expect(palette.getByText('baoan@example.invalid', { exact: true })).toBeVisible();

  await palette.getByText('Trần Bảo An', { exact: true }).click();
  await expect(page).toHaveURL('/admin/dang-ky?q=baoan%40example.invalid');
});

test('F2.2: student sandbox demo card checkout settles pending VietQR order on /student/hoc-phi', async ({
  page,
}) => {
  const orderId = id(201);
  const pendingOrder = {
    id: orderId,
    enrollment_id: enrollment.id,
    created_by: student.id,
    provider: 'vietqr_sandbox',
    order_code: 'FDS2STUDENT01',
    bank_bin: '970422',
    account_number: '0000123456789',
    account_name: 'FLUENTDUO',
    amount_vnd: 600000,
    credit_units: 2,
    status: 'pending',
    can_cancel: true,
    sandbox_checkout_available: true,
    payment_id: null,
    qr_payload:
      '00020101021238570010A00000072701270006970422011300001234567890208QRIBFTTA530370454066000005802VN62170813FDS2STUDENT0163041A2B',
    transfer_content: 'FDS2STUDENT01',
    expires_at: '2027-01-01T00:00:00Z',
    paid_at: null,
    cancelled_at: null,
    version: 1,
    created_at: timestamp,
  };
  let paid = false;
  let submittedBody: Record<string, unknown> | undefined;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: student });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/enrollments'))
      return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path.endsWith('/enrollments/' + enrollment.id)) return route.fulfill({ json: enrollment });
    if (path.endsWith('/payment-order-quote')) {
      return route.fulfill({
        json: {
          available: true,
          can_choose_credit_units: true,
          blocked_code: null,
          amount_vnd: 600000,
          credit_units: 2,
          min_credit_units: 1,
          max_credit_units: 1000,
        },
      });
    }
    if (path.endsWith('/payment-orders/' + orderId + '/demo-checkout') && req.method() === 'POST') {
      submittedBody = req.postDataJSON();
      paid = true;
      return route.fulfill({
        status: 200,
        json: {
          order: {
            ...pendingOrder,
            status: 'paid',
            can_cancel: false,
            sandbox_checkout_available: false,
            payment_id: id(202),
            paid_at: timestamp,
            version: 2,
          },
          webhook_event: {
            id: id(203),
            status: 'matched',
            duplicate: false,
            order_id: orderId,
            payment_id: id(202),
            exception_code: null,
          },
          scenario: 'approved',
        },
      });
    }
    if (path.endsWith('/payment-orders')) {
      return route.fulfill({
        json: {
          ...empty,
          items: [
            paid
              ? {
                  ...pendingOrder,
                  status: 'paid',
                  can_cancel: false,
                  sandbox_checkout_available: false,
                  payment_id: id(202),
                  paid_at: timestamp,
                  version: 2,
                }
              : pendingOrder,
          ],
        },
      });
    }
    if (path.endsWith('/credit-ledger')) {
      return route.fulfill({
        json: {
          ...empty,
          totals: { available: paid ? 2 : 0, reserved: 0, consumed: 0 },
          detailed_totals: {
            available: paid ? 2 : 0,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
          },
        },
      });
    }
    if (path.endsWith('/credit-lots')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: {
            available: paid ? 2 : 0,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
          },
          lots: [],
        },
      });
    }
    if (path.endsWith('/refund-quote')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          requested_units: 0,
          max_refundable_units: 0,
          amount_vnd: 0,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: {
            available: paid ? 2 : 0,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
          },
          allocations: [],
        },
      });
    }
    if (path.endsWith('/payment-records') || path.endsWith('/refund-requests'))
      return route.fulfill({ json: empty });
    if (path.endsWith('/notifications/unread-count'))
      return route.fulfill({ json: { unread_count: 0 } });
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/student/hoc-phi?ho-so=' + enrollment.id);
  const demoPanel = page.getByTestId('demo-card-checkout');
  await expect(demoPanel).toBeVisible();
  await demoPanel.getByRole('button', { name: /Thẻ thành công/ }).click();
  await demoPanel.getByRole('button', { name: /Thanh toán thử/ }).click();

  await expect.poll(() => submittedBody?.card_number).toBe('4242 4242 4242 4242');
  await expect(
    page.getByText(/Thanh toán thẻ demo thành công cho lệnh FDS2STUDENT01/),
  ).toBeVisible();
  await expect(page.getByTestId('vietqr-card')).toContainText('Đã thanh toán');
});

test('F2.2: admin sandbox demo card checkout settles pending order on /admin/thanh-toan', async ({
  page,
}) => {
  const orderId = id(211);
  const pendingOrder = {
    id: orderId,
    enrollment_id: enrollment.id,
    created_by: student.id,
    provider: 'vietqr_sandbox',
    order_code: 'FDS2ADMIN001',
    bank_bin: '970422',
    account_number: '0000123456789',
    account_name: 'FLUENTDUO',
    amount_vnd: 600000,
    credit_units: 2,
    status: 'pending',
    can_cancel: true,
    sandbox_checkout_available: true,
    payment_id: null,
    qr_payload:
      '00020101021238570010A00000072701270006970422011300001234567890208QRIBFTTA530370454066000005802VN62160812FDS2ADMIN0016304ABCD',
    transfer_content: 'FDS2ADMIN001',
    expires_at: '2027-01-01T00:00:00Z',
    paid_at: null,
    cancelled_at: null,
    version: 1,
    created_at: timestamp,
  };
  let settled = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path.endsWith('/auth/me'))
      return route.fulfill({
        json: { ...student, roles: ['admin'], permissions: ['billing.manage', 'billing.view'] },
      });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/enrollments'))
      return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path.endsWith('/enrollments/' + enrollment.id)) return route.fulfill({ json: enrollment });
    if (path.endsWith('/students/' + student.id)) return route.fulfill({ json: student });
    if (path.endsWith('/payment-order-quote')) {
      return route.fulfill({
        json: {
          available: true,
          can_choose_credit_units: true,
          blocked_code: null,
          amount_vnd: 600000,
          credit_units: 2,
          min_credit_units: 1,
          max_credit_units: 1000,
        },
      });
    }
    if (path.endsWith('/payment-orders/' + orderId + '/demo-checkout') && req.method() === 'POST') {
      settled = true;
      return route.fulfill({
        status: 200,
        json: {
          order: {
            ...pendingOrder,
            status: 'paid',
            can_cancel: false,
            sandbox_checkout_available: false,
            payment_id: id(212),
            paid_at: timestamp,
            version: 2,
          },
          webhook_event: {
            id: id(213),
            status: 'matched',
            duplicate: false,
            order_id: orderId,
            payment_id: id(212),
            exception_code: null,
          },
          scenario: 'approved',
        },
      });
    }
    if (path.endsWith('/payment-orders')) {
      return route.fulfill({
        json: {
          ...empty,
          items: [
            settled
              ? {
                  ...pendingOrder,
                  status: 'paid',
                  can_cancel: false,
                  sandbox_checkout_available: false,
                  payment_id: id(212),
                  paid_at: timestamp,
                  version: 2,
                }
              : pendingOrder,
          ],
        },
      });
    }
    if (path.endsWith('/credit-ledger')) {
      return route.fulfill({
        json: { ...empty, totals: { available: 0, reserved: 0, consumed: 0 } },
      });
    }
    if (path.endsWith('/credit-lots')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: {
            available: settled ? 2 : 0,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
          },
          lots: [],
        },
      });
    }
    if (path.endsWith('/refund-quote')) {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          requested_units: 0,
          max_refundable_units: 0,
          amount_vnd: 0,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: {
            available: settled ? 2 : 0,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
          },
          allocations: [],
        },
      });
    }
    if (
      path.endsWith('/payment-records') ||
      path.endsWith('/billing/webhook-events') ||
      path.endsWith('/refund-requests')
    )
      return route.fulfill({ json: empty });
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/thanh-toan?ho-so=' + enrollment.id);
  const demoPanel = page.getByTestId('demo-card-checkout');
  await expect(demoPanel).toBeVisible();
  await demoPanel.getByRole('button', { name: /Thẻ thành công/ }).click();
  await demoPanel.getByRole('button', { name: /Thanh toán thử/ }).click();

  await expect(
    page.getByText(/Thanh toán thẻ demo thành công cho lệnh FDS2ADMIN001/),
  ).toBeVisible();
  await expect(page.getByTestId('vietqr-card')).toContainText('Đã thanh toán');
});

test('F2.3: admin schedule reads ?ho-so= into enrollment_id filter and lesson detail renders teacher_display_name with overdue completion', async ({
  page,
}) => {
  const lessonId = id(221);
  const teacherId = id(222);
  let capturedEnrollmentFilter: string | null = null;
  let completionPayload: Record<string, unknown> | undefined;
  let completed = false;

  const lessonDetail = () => ({
    id: lessonId,
    enrollment_id: enrollment.id,
    student_id: student.id,
    teacher_id: teacherId,
    availability_id: id(223),
    starts_at: '2026-01-10T08:00:00Z',
    ends_at: '2026-01-10T09:00:00Z',
    status: completed ? 'completed' : 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: completed ? timestamp : null,
    version: completed ? 2 : 1,
    created_at: timestamp,
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    has_notes: completed,
    has_feedback: false,
    course_title_snapshot: 'Tiếng Anh giao tiếp',
    student_display_name: 'Minh',
    teacher_display_name: 'Cô Lan Phương',
    actions: {
      cancellation: completed ? null : 'release',
      can_reschedule: !completed,
      reschedule_block: null,
      reschedule_limit: null,
      reschedule_notice_hours: null,
      reschedule_teacher_id: null,
      can_edit_meeting: !completed,
      reason_max_length: 1000,
      earliest_slot: timestamp,
      latest_slot: '2027-01-01T00:00:00Z',
    },
  });

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path.endsWith('/auth/me'))
      return route.fulfill({
        json: {
          ...student,
          roles: ['admin'],
          permissions: ['scheduling.view', 'scheduling.manage'],
        },
      });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/users')) return route.fulfill({ json: empty });
    if (path.endsWith('/lessons')) {
      capturedEnrollmentFilter = url.searchParams.get('enrollment_id');
      return route.fulfill({ json: { ...empty, items: [lessonDetail()] } });
    }
    if (path.endsWith('/lessons/' + lessonId)) return route.fulfill({ json: lessonDetail() });
    if (path.endsWith('/lessons/' + lessonId + '/completions') && req.method() === 'POST') {
      completionPayload = req.postDataJSON();
      completed = true;
      return route.fulfill({
        status: 200,
        json: { ...lessonDetail(), credits: { available: 1, reserved: 0, consumed: 1 } },
      });
    }
    if (path.endsWith('/lessons/' + lessonId + '/notes')) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          summary: String(completionPayload?.summary ?? ''),
          strengths: '',
          improvements: '',
          error_items: [],
          takeaways: [],
          version: 1,
          updated_at: timestamp,
        },
      });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/lich-hoc?ho-so=' + enrollment.id);
  await expect.poll(() => capturedEnrollmentFilter).toBe(enrollment.id);
  await expect(page.getByTestId('admin-schedule-enrollment-filter')).toContainText(enrollment.id);

  await page.goto('/admin/buoi-hoc/' + lessonId);
  await expect(page.getByText('Cô Lan Phương')).toBeVisible();
  await expect(page.getByText('Giáo viên phụ trách')).toHaveCount(0);

  await page.getByRole('button', { name: 'Ghi nhận kết thúc' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ghi nhận kết thúc buổi học' });
  await dialog.getByLabel('Tổng kết / ghi chú xác nhận').fill('Quản trị chốt buổi quá hạn');
  await dialog.getByRole('button', { name: 'Xác nhận kết thúc' }).click();
  await expect
    .poll(() => completionPayload)
    .toEqual({
      attendance: 'attended',
      summary: 'Quản trị chốt buổi quá hạn',
      version: 1,
    });
  await expect(page.getByText('Đã ghi nhận buổi học hoàn thành.')).toBeVisible();
});

test('BUG-03, BUG-05 & BUG-26: Alex AI drawer does not pin ghost thread_id after stream error, falls back on 200 text/html non-SSE, and wraps Markdown & long tokens at 390px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let streamCallCount = 0;
  const fallbackBodies: Array<Record<string, unknown>> = [];
  const ghostThreadId = id(250);
  const persistedThreadId = id(251);

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: student });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/notifications'))
      return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path.endsWith('/enrollments'))
      return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path.endsWith('/enrollments/' + enrollment.id)) return route.fulfill({ json: enrollment });
    if (path.endsWith('/first-conversation/session'))
      return route.fulfill({
        json: {
          has_session: true,
          onboarding_completed: true,
          completed_at: timestamp,
          answers: {},
        },
      });
    if (path.endsWith('/ai-practice/coach/threads')) {
      return route.fulfill({ json: { items: [] } });
    }
    if (path.endsWith('/ai-practice/coach-ask/stream') && req.method() === 'POST') {
      streamCallCount += 1;
      if (streamCallCount === 1) {
        // Turn 1: emits meta with unpersisted pendingThreadId, then fails with stream error
        return route.fulfill({
          status: 200,
          contentType: 'text/event-stream; charset=utf-8',
          body:
            `event: meta\ndata: ${JSON.stringify({ type: 'meta', thread_id: ghostThreadId, entity_label: null })}\n\n` +
            `event: error\ndata: ${JSON.stringify({ type: 'error', code: 'AI_PROVIDER_ERROR', message: 'Alex tạm thời gặp sự cố kết nối.' })}\n\n`,
        });
      }
      // Turn 2: simulates reverse-proxy / old server returning 200 text/html instead of SSE
      return route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><html><body>SPA fallback</body></html>',
      });
    }
    if (path.endsWith('/ai-practice/coach-ask') && req.method() === 'POST') {
      const payload = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      fallbackBodies.push(payload);
      return route.fulfill({
        status: 200,
        json: {
          id: id(252),
          thread_id: persistedThreadId,
          question: String(payload.question ?? ''),
          thought_summary: 'Phân tích ngữ pháp chi tiết cho trường hợp chuỗi dài không ngắt dòng',
          answer:
            'Hãy dùng **Present Perfect** với *lưu ý quan trọng* và mẫu `have_been_studying_super_long_unbreakable_identifier_1234567890`.\n- Ôn lại **thì hiện tại hoàn thành**\n- Tránh thẻ <script>alert(1)</script> thô',
          provider_name: 'deterministic_fixture',
          model_name: 'fluentduo-fixture-v1',
          action_card: null,
          tool_results: [],
        },
      });
    }
    if (path.endsWith('/exams/student-hub')) {
      return route.fulfill({
        json: {
          assigned_exams: [],
          ai_exams: [],
          practice_bank: [],
          recent_attempts: [],
          summary: {
            pending_assigned: 0,
            avg_percent: null,
            completed_count: 0,
            wrong_questions_total: 0,
          },
          kg_focus_topics: [],
        },
      });
    }
    return route.fulfill({ json: empty });
  });

  await page.goto('/student/de-thi?ho-so=' + enrollment.id);
  const fab = page.locator('button[aria-label="Mở Alex · Gia sư AI"]:visible').first();
  await fab.click();

  const input = page.locator('#learner-fleet-coach-input');
  await expect(input).toBeVisible();

  // Turn 1: fails after meta(ghostThreadId)
  const longQuestion =
    'Giai_thich_super_long_unbreakable_token_1234567890_abcdefghijklmnopqrstuvwxyz_9999';
  await input.fill(longQuestion);
  await input.press('Enter');
  await expect(page.getByTestId('learner-coach-error')).toContainText(
    'Alex tạm thời gặp sự cố kết nối.',
  );

  // Turn 2: retries; hits non-SSE 200 text/html -> falls back to /coach-ask WITHOUT ghost thread_id!
  await input.fill(longQuestion);
  await input.press('Enter');

  const replies = page.getByTestId('learner-coach-live-replies');
  await expect(replies.locator('strong', { hasText: 'Present Perfect' })).toBeVisible();
  await expect(replies.locator('em', { hasText: 'lưu ý quan trọng' })).toBeVisible();
  await expect(replies.locator('code')).toContainText('have_been_studying');
  await expect(replies.locator('ul li')).toHaveCount(2);
  await expect(replies.locator('script')).toHaveCount(0);

  // Critical BUG-26 assertion: fallback request MUST NOT contain the unpersisted ghost thread_id
  expect(fallbackBodies.length).toBe(1);
  expect(fallbackBodies[0]?.thread_id).toBeUndefined();

  // Critical BUG-05 assertion: no horizontal overflow at 390px viewport inside reply card
  const overflow = await replies.evaluate((el) => {
    const cards = Array.from(el.querySelectorAll('div'));
    return cards.some((c) => c.scrollWidth > c.clientWidth + 2);
  });
  expect(overflow).toBe(false);
});

test('BUG-24, BUG-27 & BUG-10: exam duration typing clamps on blur, ?cat=1 clears cleanly, and dark: utilities match learner/admin themes', async ({
  page,
}) => {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: student });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/notifications'))
      return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path.endsWith('/enrollments'))
      return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path.endsWith('/enrollments/' + enrollment.id)) return route.fulfill({ json: enrollment });
    if (path.endsWith('/first-conversation/session'))
      return route.fulfill({
        json: {
          has_session: true,
          onboarding_completed: true,
          completed_at: timestamp,
          answers: {},
        },
      });
    if (path.endsWith('/ai-practice/coach/threads')) return route.fulfill({ json: { items: [] } });
    if (path.endsWith('/exams/student-hub')) {
      return route.fulfill({
        json: {
          assigned_exams: [],
          ai_exams: [],
          practice_bank: [],
          recent_attempts: [],
          summary: {
            pending_assigned: 0,
            avg_percent: null,
            completed_count: 0,
            wrong_questions_total: 0,
          },
          kg_focus_topics: ['Grammar'],
        },
      });
    }
    return route.fulfill({ json: empty });
  });

  // BUG-27: ?cat=1 opens Adaptive dialog, strips cat=1 from URL, and tab switch never reopens it
  await page.goto('/student/de-thi?ho-so=' + enrollment.id + '&cat=1');
  const catDialog = page.getByRole('dialog', { name: 'Kiểm tra thích ứng' });
  await expect(catDialog).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.has('cat')).toBe(false);
  await catDialog.getByRole('button', { name: 'Hủy' }).click();
  await expect(catDialog).toBeHidden();
  await page.getByRole('tab', { name: /Lịch sử/i }).click();
  await expect(catDialog).toBeHidden();

  // BUG-24: Duration input allows typing intermediate digit "1" without snapping, clamps on blur
  await page.goto('/student/de-thi/tao-de?ho-so=' + enrollment.id);
  await page.getByRole('button', { name: /Tùy chọn nâng cao/i }).click();
  const durationInput = page.locator('#exam-gen-duration');
  await durationInput.fill('1');
  await expect(durationInput).toHaveValue('1');
  await durationInput.fill('15');
  await durationInput.blur();
  await expect(durationInput).toHaveValue('15');
  await durationInput.fill('999');
  await durationInput.blur();
  await expect(durationInput).toHaveValue('120');

  // BUG-10: Tailwind @custom-variant dark activates dark:text-emerald-400 under [data-learner-theme='dark'] and [data-admin-theme='dark']
  const darkProbeColors = await page.evaluate(() => {
    const testSelector = (attr: string) => {
      const host = document.createElement('div');
      host.setAttribute(attr, 'dark');
      const el = document.createElement('span');
      el.className = 'text-emerald-700 dark:text-emerald-400';
      host.appendChild(el);
      document.body.appendChild(host);
      const color = getComputedStyle(el).color;
      host.remove();
      return color;
    };
    const lightHost = document.createElement('div');
    const lightEl = document.createElement('span');
    lightEl.className = 'text-emerald-700 dark:text-emerald-400';
    lightHost.appendChild(lightEl);
    document.body.appendChild(lightHost);
    const lightColor = getComputedStyle(lightEl).color;
    lightHost.remove();
    return {
      light: lightColor,
      learnerDark: testSelector('data-learner-theme'),
      adminDark: testSelector('data-admin-theme'),
      teacherDark: testSelector('data-theme'),
    };
  });
  expect(darkProbeColors.learnerDark).not.toBe(darkProbeColors.light);
  expect(darkProbeColors.adminDark).toBe(darkProbeColors.learnerDark);
  expect(darkProbeColors.teacherDark).toBe(darkProbeColors.learnerDark);
});

test('Wave 3: mobile 390px skill switching on /student/tu-luyen, humanized FSRS /student/on-tap, and consolidated /student/de-thi', async ({
  page,
}) => {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: student });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'test' } });
    if (path.endsWith('/notifications'))
      return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path.endsWith('/enrollments'))
      return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path.endsWith('/enrollments/' + enrollment.id)) return route.fulfill({ json: enrollment });
    if (path.endsWith('/learning-plans')) return route.fulfill({ json: empty });
    if (path.endsWith('/ai-consent'))
      return route.fulfill({ json: { allowed: true, can_update: true, version: 1 } });
    if (path.endsWith('/ai-practice/recommendations')) {
      return route.fulfill({
        json: {
          audio_mode: 'browser_only',
          ai_enabled: true,
          ai_consent_allowed: true,
          ai_consent_version: 1,
          practice_access: 'full',
          execution_mode: 'live',
          resolved_rubric: rubric,
          daily_limit: 10,
          daily_used: 1,
          due_review_count: 1,
          recommendations: [],
          weakest_skills: [],
        },
      });
    }
    if (path.endsWith('/ai-practice/study-summary')) return route.fulfill({ json: {} });
    if (path.endsWith('/ai-practice/sessions')) return route.fulfill({ json: empty });
    if (path.endsWith('/ai-practice/review-cards')) {
      return route.fulfill({
        json: {
          items: [
            {
              id: id(301),
              enrollment_id: enrollment.id,
              skill: 'reading',
              category: 'vocabulary',
              source_type: 'learner_saved',
              prompt_front: 'What does "mitigate" mean?',
              answer_back: 'Giảm nhẹ tác động tiêu cực',
              example_sentence: 'Policies help mitigate climate risks.',
              leitner_box: 2,
              due_at: '2026-12-11T00:00:00Z',
              status: 'active',
              is_due: false,
              fsrs_state: 'review',
              fsrs_stability: 3.2,
              fsrs_retrievability: 0.94,
              version: 1,
            },
          ],
          next_cursor: null,
          summary: {
            due_count: 0,
            mastered_count: 0,
            box_counts: { box_1: 0, box_2: 1, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    }
    if (path.endsWith('/exams/student-hub')) {
      return route.fulfill({
        json: {
          assigned_exams: [],
          ai_exams: [],
          practice_bank: [],
          recent_attempts: [],
          summary: {
            pending_assigned: 0,
            avg_percent: null,
            completed_count: 0,
            wrong_questions_total: 0,
          },
          kg_focus_topics: ['Ngữ pháp thì quá khứ'],
        },
      });
    }
    return route.fulfill({ json: empty });
  });

  // 1. Desktop /student/tu-luyen folder tabs switch Tự luyện AI / Ôn tập / Thi & Luyện đề
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/tu-luyen?ho-so=' + enrollment.id);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Tự luyện AI', exact: true }),
  ).toBeVisible();
  const folderNav = page.getByRole('navigation', { name: 'Thẻ phân khu', exact: true });
  await expect(folderNav.getByRole('link')).toHaveText(['Tự luyện AI', 'Ôn tập', 'Thi & Luyện đề']);

  // 2. Mobile 390px: top TabsList + 4-skill selector switch all 4 skills with >= 44px hit areas and zero overflow
  await page.setViewportSize({ width: 390, height: 844 });
  const skillSelector = page.getByTestId('practice-skill-selector');
  await expect(skillSelector).toBeVisible();
  for (const [label, expectedHeading, expectedParam] of [
    ['Nghe', 'Luyện Nghe', 'listening'],
    ['Nói', 'Luyện Nói', 'speaking'],
    ['Viết', 'Luyện Viết', 'writing'],
    ['Đọc', 'Luyện Đọc', 'reading'],
  ] as const) {
    const btn = skillSelector.getByRole('button', { name: label, exact: true });
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: expectedHeading, exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('ky-nang')).toBe(expectedParam);
  }
  const mobileMetrics = await page.evaluate(() => {
    const tabsBox = document
      .querySelector('[aria-label="Chế độ Tự luyện AI"]')
      ?.getBoundingClientRect();
    const creatorBox = document
      .querySelector('[aria-label="Tự chọn cấu hình phiên luyện tập"]')
      ?.getBoundingClientRect();
    const yellowButtons = document.querySelectorAll('.learner-btn-yellow').length;
    const sub44 = Array.from(
      document.querySelectorAll(
        '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
      ),
    )
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
      })
      .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim());
    return {
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      tabsAboveCreator: Boolean(tabsBox && creatorBox && tabsBox.top < creatorBox.top),
      yellowButtons,
      sub44,
    };
  });
  expect(mobileMetrics.overflow).toBe(false);
  expect(mobileMetrics.tabsAboveCreator).toBe(true);
  expect(mobileMetrics.yellowButtons).toBe(0);
  expect(mobileMetrics.sub44).toEqual([]);

  // 3. /student/on-tap: visible <h1> and humanized Vietnamese FSRS recall label
  await page.goto('/student/on-tap?ho-so=' + enrollment.id);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Ôn tập FSRS', exact: true }),
  ).toBeVisible();
  const focusCard = page.getByTestId('fsrs-focus-card');
  await expect(focusCard).toContainText('Độ nhớ 94% · Ôn lại sau 3 ngày');
  await expect(focusCard).not.toContainText('S 3,2ng');

  // 4. /student/de-thi: 2 consolidated creation CTAs (no 'Tạo nhanh'), clean focus label (no 'Knowledge Graph')
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/de-thi?ho-so=' + enrollment.id);
  await expect(page.getByRole('link', { name: 'Tạo đề thi', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kiểm tra thích ứng', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tạo nhanh', exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: /AI ra đề/ }).click();
  await expect(page.getByText('Trọng tâm cần cải thiện:')).toBeVisible();
  await expect(page.getByText(/Knowledge Graph/)).toHaveCount(0);
});
