import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';

export function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing isolated fixture variable ${name}`);
  return value;
}
export function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Expected API object');
  return input as Record<string, unknown>;
}
export function text(input: unknown): string {
  if (typeof input !== 'string') throw new Error('Expected text');
  return input;
}
export async function apiLogin(api: APIRequestContext, email: string) {
  const initial = await api.get('/api/v1/auth/csrf');
  expect(initial.status()).toBe(200);
  const login = await api.post('/api/v1/auth/sessions', {
    headers: {
      Origin: required('LIVE_BASE_URL'),
      'X-CSRF-Token': text(object(await initial.json())['csrf_token']),
    },
    data: { email, password: required('LIVE_PASSWORD') },
  });
  expect(login.status()).toBe(201);
  return text(object(await login.json())['csrf_token']);
}
export async function improvementSetup(admin: APIRequestContext, mentor: APIRequestContext) {
  const adminCsrf = await apiLogin(admin, required('LIVE_IMPROVEMENT_ADMIN_EMAIL'));
  const mentorCsrf = await apiLogin(mentor, required('LIVE_IMPROVEMENT_MENTOR_EMAIL'));
  async function post(
    api: APIRequestContext,
    csrf: string,
    path: string,
    data: unknown,
    expected = 201,
    idempotent = false,
  ) {
    const result = await api.post(`/api/v1${path}`, {
      headers: {
        Origin: required('LIVE_BASE_URL'),
        'X-CSRF-Token': csrf,
        ...(idempotent ? { 'Idempotency-Key': randomUUID() } : {}),
      },
      data,
    });
    expect(result.status(), path).toBe(expected);
    return object(await result.json());
  }
  const course = await post(admin, adminCsrf, '/courses', {
    code: randomUUID(),
    title: 'Luyện và tái đánh giá 1–1',
    package_units: 12,
    price_vnd: 1200000,
  });
  const enrollment = await post(admin, adminCsrf, '/enrollments', {
    student_id: required('LIVE_IMPROVEMENT_STUDENT_ID'),
    mentor_id: required('LIVE_IMPROVEMENT_MENTOR_ID'),
    course_id: course['id'],
  });
  const enrollmentId = text(enrollment['id']),
    code = `improve_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const plan = await post(mentor, mentorCsrf, `/enrollments/${enrollmentId}/learning-plans`, {
    goal: 'Tự trình bày kết quả dự án',
    items: [{ skill: 'speaking', objective: 'Giải thích dự án không cần gợi ý' }],
    base_plan_id: null,
    base_version: 0,
  });
  const planId = text(plan['id']);
  const criteriaResponse = await mentor.put(`/api/v1/learning-plans/${planId}/criteria`, {
    headers: { Origin: required('LIVE_BASE_URL'), 'X-CSRF-Token': mentorCsrf },
    data: {
      version: plan['version'],
      criteria: [{ competency_code: code, skill: 'speaking', label: 'Trình bày dự án độc lập' }],
    },
  });
  expect(criteriaResponse.status()).toBe(200);
  const criteria = object(await criteriaResponse.json()),
    values = criteria['criteria'];
  if (!Array.isArray(values) || !values[0]) throw new Error('Criterion setup failed');
  const criterionId = text(object(values[0])['id']);
  await post(
    mentor,
    mentorCsrf,
    `/learning-plans/${planId}/publications`,
    { version: criteria['version'] },
    200,
    true,
  );
  const assessment = await post(mentor, mentorCsrf, '/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score: 45,
      rationale: 'Isolated improvement journey setup',
    })),
    comment: 'Technical browser fixture',
  });
  const published = await post(
    mentor,
    mentorCsrf,
    `/assessments/${text(assessment['id'])}/publications`,
    { version: assessment['version'] },
    200,
    true,
  );
  const before = await post(
    mentor,
    mentorCsrf,
    `/enrollments/${enrollmentId}/criterion-observations`,
    {
      criterion_id: criterionId,
      source_kind: 'assessment',
      source_id: assessment['id'],
      source_version: published['version'],
      outcome: 'with_support',
      reason: 'Cần gợi ý khi trình bày dự án ban đầu',
    },
  );
  async function content(level: string, title: string, prompt: string) {
    const draft = await post(mentor, mentorCsrf, '/learning-content', {
      competency_code: code,
      title,
      prompt,
      options: ['Describe the project with evidence.', 'Only name the project.'],
      correct_index: 0,
      explanation: 'Nêu vai trò, kết quả và bằng chứng.',
      support_level: level,
      estimated_minutes: 10,
    });
    await post(
      mentor,
      mentorCsrf,
      `/learning-content/${text(draft['id'])}/publications`,
      { version: draft['version'] },
      200,
      true,
    );
    return text(draft['id']);
  }
  const guidedId = await content(
    'guided',
    'Giới thiệu dự án có gợi ý',
    `Use the outline to introduce your project ${randomUUID()}.`,
  );
  const independentId = await content(
    'independent',
    'Giải thích một dự án mới',
    `Explain another project without the outline ${randomUUID()}.`,
  );
  return {
    enrollmentId,
    criterionId,
    beforeId: text(before['id']),
    guidedId,
    independentId,
    planId,
  };
}
