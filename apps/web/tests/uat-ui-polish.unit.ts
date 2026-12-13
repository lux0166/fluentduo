import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import type { User } from '../src/api';
import { AdminProfilePage } from '../src/admin/admin-profile';
import { isHeatmapTickFullyVisible } from '../src/learner-heatmap-utils';
import {
  extractValidationAxes,
  normalizeProvenanceBadge,
  type PceReviewQueueItem,
} from '../src/pce/pce-data';
import { LessonPcePanelContent } from '../src/pce/lesson-pce-panel';
import { TeacherReviewCard } from '../src/pce/teacher-review-queue';
import { formatRubricTitle, formatScaleSubtitle, type RubricMetadata } from '../src/rubric-catalog';
import {
  buildTeacherAvatarUrl,
  formatTeachingLanguagesDisplay,
  parseTeachingLanguagesInput,
  StaffProfile,
} from '../src/staff-profile';
import { TeacherStudentInsightsContent } from '../src/teacher-student-insights';
import { AccountAvatar } from '../src/ui';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', source: '', shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const WEB_SRC_DIR = path.resolve(import.meta.dirname, '../src');

const TEACHER_USER: User = {
  id: '00000000-0000-4000-8000-000000000101',
  email: 'teacher@example.invalid',
  display_name: 'Cô Bùi Thanh Hà',
  roles: ['teacher'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: '2026-01-01T00:00:00Z',
};

const ADMIN_USER: User = {
  ...TEACHER_USER,
  id: '00000000-0000-4000-8000-000000000102',
  email: 'admin@example.invalid',
  display_name: 'Quản trị viên',
  roles: ['admin'],
};

test('UAT-10: fetchPublicCertificate drains response body on 404 and 500 so HTTP/2 streams never leak', async () => {
  const { fetchPublicCertificate } = await import('../src/public-certificate');

  let notFoundRead = false;
  const notFoundRes = new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  const origNotFoundText = notFoundRes.text.bind(notFoundRes);
  notFoundRes.text = async () => {
    notFoundRead = true;
    return origNotFoundText();
  };

  const notFoundResult = await fetchPublicCertificate(
    'INVALID-TEST-999',
    undefined,
    async () => notFoundRes,
  );
  assert.deepEqual(notFoundResult, { status: 'not_found' });
  assert.equal(notFoundRead, true, '404 response body must be drained before returning');
  assert.equal(notFoundRes.bodyUsed, true);

  let serverErrRead = false;
  const serverErrRes = new Response(JSON.stringify({ code: 'INTERNAL_ERROR' }), { status: 500 });
  const origErrText = serverErrRes.text.bind(serverErrRes);
  serverErrRes.text = async () => {
    serverErrRead = true;
    return origErrText();
  };

  const errResult = await fetchPublicCertificate('CERT-ERR', undefined, async () => serverErrRes);
  assert.deepEqual(errResult, { status: 'error' });
  assert.equal(serverErrRead, true, 'non-OK response body must be drained before returning');
  assert.equal(serverErrRes.bodyUsed, true);

  const okPayload = {
    certificate_code: 'FD-2026-0001',
    valid: true,
    student_name_snapshot: 'Nguyễn An',
    course_title_snapshot: 'Giao tiếp 1–1',
    cefr_achieved: 'B1',
    issued_at: '2026-12-01T00:00:00Z',
  };
  const okResult = await fetchPublicCertificate(
    'FD-2026-0001',
    undefined,
    async () => new Response(JSON.stringify(okPayload), { status: 200 }),
  );
  assert.equal(okResult.status, 'ready');
  if (okResult.status === 'ready') {
    assert.equal(okResult.data.certificate_code, 'FD-2026-0001');
  }
});

test('UAT-09: staff-profile and admin-profile format timezone cleanly, localize languages, and wrap file input', () => {
  assert.equal(formatTeachingLanguagesDisplay(['vi', 'en']), 'Tiếng Việt, Tiếng Anh');
  assert.equal(formatTeachingLanguagesDisplay(['vi', 'ja']), 'Tiếng Việt, Tiếng Nhật');
  assert.deepEqual(parseTeachingLanguagesInput('Tiếng Việt, Tiếng Anh'), ['vi', 'en']);
  assert.deepEqual(parseTeachingLanguagesInput('vi, en, Tiếng Nhật'), ['vi', 'en', 'ja']);

  const staffHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StaffProfile, { user: TEACHER_USER, role: 'teacher' }),
    ),
  );
  assert.ok(staffHtml.includes('Giờ Việt Nam (GMT+7)'));
  assert.equal(staffHtml.includes('Asia/Ho_Chi_Minh'), false);

  const adminHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(AdminProfilePage, { user: ADMIN_USER, role: 'admin' }),
    ),
  );
  assert.ok(adminHtml.includes('Giờ Việt Nam (GMT+7)'));
  assert.equal(adminHtml.includes('Asia/Ho_Chi_Minh'), false);

  const staffSrc = readFileSync(path.join(WEB_SRC_DIR, 'staff-profile.tsx'), 'utf8');
  assert.equal(staffSrc.includes('Múi giờ giảng dạy (IANA)'), false);
  assert.ok(staffSrc.includes('Múi giờ giảng dạy'));
  assert.ok(staffSrc.includes('sr-only'), 'native file input must be visually hidden with sr-only');
  assert.ok(staffSrc.includes('Chưa chọn tệp'));
});

test('UAT-09: teacher-student-insights removes internal PCE and Stage 6 jargon', () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherStudentInsightsContent, {
        activeTab: 'placement',
        onSelectTab: () => undefined,
      }),
    ),
  );
  assert.ok(html.includes('Đánh giá đầu vào, lộ trình cá nhân &amp; tự học AI'));
  assert.ok(html.includes('Lộ trình cá nhân'));
  assert.ok(html.includes('Báo cáo năng lực tổng hợp'));
  assert.equal(html.includes('Lộ trình PCE'), false);
  assert.equal(html.includes('Báo cáo Stage 6'), false);
  assert.equal(html.includes('lộ trình PCE'), false);

  const reportTabHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherStudentInsightsContent, {
        activeTab: 'competency_report',
        onSelectTab: () => undefined,
        competency: null,
      }),
    ),
  );
  assert.equal(reportTabHtml.includes('Stage 6'), false);
  assert.equal(reportTabHtml.includes('PCE'), false);
});

test('UAT-09: rubric-catalog and AI writing review localize General Communication v1 while preserving slug', () => {
  const generalRubric: RubricMetadata = {
    version: 'general-comm-v1',
    program: 'general_communication',
    title: 'General Communication v1',
    scale_min: 0,
    scale_max: 100,
    step: 1,
    unit_label: 'điểm',
    aggregation_rule: 'mean_integer',
    review_status: 'approved',
  };
  assert.equal(formatRubricTitle(generalRubric), 'Giao tiếp tổng quát v1');
  assert.equal(formatScaleSubtitle(generalRubric), 'Giao tiếp tổng quát v1 · 0–100 điểm');
  assert.equal(
    formatRubricTitle({ version: 'ielts-academic-v1', title: 'IELTS Academic v1' }),
    'IELTS Academic v1',
  );

  const aiAssistantSrc = readFileSync(path.join(WEB_SRC_DIR, 'ai-assistant.tsx'), 'utf8');
  assert.ok(aiAssistantSrc.includes('value="general-comm-v1"'));
  assert.equal(aiAssistantSrc.includes('>General Communication v1'), false);
  assert.equal(aiAssistantSrc.includes('General Communication v1 (0–100 điểm)'), false);
});

test('UAT-16: PCE review queue and lesson panel remove R2, Module, and Rubric jargon', () => {
  assert.equal(normalizeProvenanceBadge('bank_only')?.label, 'Kho học liệu chuẩn');
  assert.equal(normalizeProvenanceBadge('hybrid')?.label, 'Kho học liệu + AI');

  const axes = extractValidationAxes({
    passed: true,
    difficulty_ok: true,
    accuracy_ok: true,
    copyright_ok: true,
    rubric_ok: true,
  });
  assert.deepEqual(
    axes.map((a) => a.label),
    ['Độ khó', 'Chính xác', 'Bản quyền', 'Thang chấm điểm'],
  );

  const sampleItem: PceReviewQueueItem = {
    module: {
      id: 'mod-1',
      framework_id: 'fw-1',
      module_index: 1,
      title: 'Nghe hiểu cuộc họp',
      target_cefr: 'B1',
      learning_objectives: ['Nghe ý chính'],
      topics: ['meetings'],
      status: 'pending_review',
      synced_plan_id: null,
      approved_by: null,
      approved_at: null,
      version: 1,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      lessons: [],
    },
    enrollment_id: 'enr-1',
    student_id: 'stu-1',
    student_name: 'Đỗ Minh Châu',
    course_title: 'Tiếng Anh 1–1',
    entry_cefr: 'A2',
    target_cefr: 'B1',
    assessment_mode: 'full',
    provenance: 'bank_only',
    validation_report: {
      passed: true,
      validated_at: '2026-12-01T00:00:00Z',
      axes: {
        difficulty: { passed: true, score: 100, notes: [], issues: [] },
        accuracy: { passed: true, score: 100, notes: [], issues: [] },
        copyright: { passed: true, score: 100, notes: [], issues: [] },
        rubric: { passed: true, score: 100, notes: [], issues: [] },
      },
      issues: [],
    },
    retrieved_citations: [
      {
        content_index_id: 'c-1',
        source_kind: 'r2_asset',
        title: 'Nghe hiểu tình huống đời sống',
        cefr_level: 'B1',
        license: 'CC-BY-4.0',
        mime_type: 'application/pdf',
        r2_key: 'k',
        stream_url: '/api/v1/pce/content-assets/c-1/stream',
      },
    ],
    packages: [],
  };

  const reviewHtml = renderToStaticMarkup(
    createElement(TeacherReviewCard, { item: sampleItem, busy: false, onReview: () => undefined }),
  );
  assert.ok(reviewHtml.includes('Kho học liệu chuẩn'));
  assert.ok(reviewHtml.includes('Học liệu đính kèm'));
  assert.ok(reviewHtml.includes('Thang chấm điểm'));
  assert.ok(reviewHtml.includes('Tên chặng học'));
  assert.equal(reviewHtml.includes('Kho R2'), false);
  assert.equal(reviewHtml.includes('Học liệu R2'), false);
  assert.equal(reviewHtml.includes('>Rubric<'), false);

  const queueSrc = readFileSync(path.join(WEB_SRC_DIR, 'pce', 'teacher-review-queue.tsx'), 'utf8');
  assert.ok(queueSrc.includes("label: 'Chặng học'"));
  assert.equal(queueSrc.includes("label: 'Module'"), false);

  const lessonPceHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(LessonPcePanelContent, {
        role: 'teacher',
        canManage: true,
        data: {
          lesson_id: 'l-1',
          enrollment_id: 'enr-1',
          auto_release_remedial: false,
          stage3_package: {
            id: 'p-1',
            student_id: 'stu-1',
            enrollment_id: 'enr-1',
            framework_id: 'fw-1',
            module_id: 'mod-1',
            lesson_id: null,
            booked_lesson_id: 'l-1',
            synced_assignment_id: null,
            stage: 'stage_3_pre_lesson',
            package_type: 'lesson_plan',
            title: 'Giáo án 1–1',
            content: {
              duration_minutes: 60,
              target_cefr: 'B1',
              focus_skills: ['listening'],
              objectives: ['Nghe ý chính'],
              warm_up: { minutes: 10, focus: 'Từ khóa', prompt: 'Khởi động' },
              core_tasks: [],
              wrap_up: { minutes: 10, takeaway_check: 'Tổng kết' },
              student_prep: 'Chuẩn bị',
              practice_drills: [],
            },
            provenance: 'bank_only',
            validation_report: sampleItem.validation_report,
            review_status: 'pending_review',
            reviewed_by: null,
            review_note: null,
            reviewed_at: null,
            version: 1,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z',
            items: [
              {
                id: 'i-1',
                content_index_id: 'c-1',
                item_order: 0,
                item_kind: 'reading',
                source_origin: 'retrieved',
                title: 'Tài liệu B1',
                source_kind: 'r2_asset',
                mime_type: 'application/pdf',
                cefr_level: 'B1',
                license: 'CC-BY-4.0',
                stream_url: '/api/v1/pce/content-assets/c-1/stream',
                payload: {},
              },
            ],
          },
          stage4_package: null,
          packages: [],
        },
      }),
    ),
  );
  assert.ok(lessonPceHtml.includes('Học liệu đính kèm'));
  assert.ok(lessonPceHtml.includes('Kho học liệu chuẩn'));
  assert.equal(lessonPceHtml.includes('Học liệu R2'), false);
  assert.equal(lessonPceHtml.includes('Kho R2'), false);
});

test('UAT-16: teaching-quality removes raw UTC terminology from teacher-facing view', async () => {
  const { TeachingQuality } = await import('../src/teaching-quality');
  const teacherHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/teacher/chat-luong?thang=2026-10'] },
      createElement(TeachingQuality, { user: TEACHER_USER, role: 'teacher' }),
    ),
  );
  assert.ok(teacherHtml.includes('theo tháng đã chốt'));
  assert.equal(teacherHtml.includes('UTC'), false);

  const src = readFileSync(path.join(WEB_SRC_DIR, 'teaching-quality.tsx'), 'utf8');
  assert.ok(src.includes('Tháng thống kê'));
  assert.equal(src.includes('Tháng (UTC)'), false);
  assert.equal(src.includes('theo tháng dương lịch UTC'), false);
  assert.equal(src.includes('(giờ UTC)'), false);
  assert.equal(src.includes('· UTC'), false);
});

test('UAT-16: lesson-vocab-push replaces Active Recall and Mức nhớ FSRS copy with clear Vietnamese', async () => {
  const { LessonVocabPushPanel, StudentLessonVocabList } = await import('../src/lesson-vocab-push');
  const teacherHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(LessonVocabPushPanel, {
        lessonId: 'l-1',
        enrollmentId: 'e-1',
        revision: 1,
        canTeach: true,
        enrollmentClosed: false,
        lessonCancelled: false,
      }),
    ),
  );
  assert.ok(teacherHtml.includes('Sổ từ vựng buổi học'));
  assert.ok(teacherHtml.includes('Lưu vào Sổ ôn tập của học viên'));
  assert.equal(teacherHtml.includes('Active Recall'), false);
  assert.equal(teacherHtml.includes('Mức nhớ FSRS'), false);

  const studentHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentLessonVocabList, {
        lessonId: 'l-1',
        enrollmentId: 'e-1',
        revision: 1,
      }),
    ),
  );
  assert.equal(studentHtml.includes('Active Recall'), false);

  const src = readFileSync(path.join(WEB_SRC_DIR, 'lesson-vocab-push.tsx'), 'utf8');
  assert.equal(src.includes('Active Recall'), false);
  assert.equal(src.includes('Mức nhớ FSRS'), false);
  assert.ok(src.includes('Mức ghi nhớ {card.leitner_box}/5'));
});

test('UAT-16: teacher avatar URL helper and AccountMenu render live uploaded avatar image cleanly', () => {
  assert.equal(buildTeacherAvatarUrl(null, 1), null);
  assert.equal(buildTeacherAvatarUrl('', 1), null);
  assert.equal(
    buildTeacherAvatarUrl('avatars/t1.png', 2, 1734000000000),
    '/api/v1/teachers/me/avatar?v=2&t=1734000000000',
  );
  assert.equal(buildTeacherAvatarUrl('avatars/t1.png', 2), '/api/v1/teachers/me/avatar?v=2');

  const avatarWithImg = renderToStaticMarkup(
    createElement(AccountAvatar, {
      name: 'Cô Bùi Thanh Hà',
      avatarUrl: '/api/v1/teachers/me/avatar?v=2&t=123',
    }),
  );
  assert.ok(avatarWithImg.includes('/api/v1/teachers/me/avatar?v=2&amp;t=123'));
  assert.ok(avatarWithImg.includes('<img'));

  const avatarFallback = renderToStaticMarkup(
    createElement(AccountAvatar, {
      name: 'Cô Bùi Thanh Hà',
      avatarUrl: null,
      fallback: 'GV',
    }),
  );
  assert.equal(avatarFallback.includes('<img'), false);
  assert.ok(avatarFallback.includes('>CH<'));

  const shellSrc = readFileSync(path.join(WEB_SRC_DIR, 'teacher-shell.tsx'), 'utf8');
  assert.ok(shellSrc.includes('avatarUrl={avatarUrl}'));
  assert.ok(shellSrc.includes('setAvatarUrl'));
});

test('UAT-11 #3: isHeatmapTickFullyVisible hides partially clipped leftmost/rightmost ticks on mobile scroll', () => {
  // Simulates 390px mobile scrolled to latest end: tick at 240..270 crosses scrollLeft=252 (would clip "27/07" -> "07")
  assert.equal(
    isHeatmapTickFullyVisible({
      tickLeft: 240,
      tickWidth: 30,
      scrollLeft: 252,
      clientWidth: 310,
    }),
    false,
  );
  // Fully inside visible scroll viewport
  assert.equal(
    isHeatmapTickFullyVisible({
      tickLeft: 290,
      tickWidth: 30,
      scrollLeft: 252,
      clientWidth: 310,
    }),
    true,
  );
  // Clipped past right edge (252 + 310 = 562)
  assert.equal(
    isHeatmapTickFullyVisible({
      tickLeft: 540,
      tickWidth: 30,
      scrollLeft: 252,
      clientWidth: 310,
    }),
    false,
  );
});

test('UAT-11 #4: FSRS filter bar isolates full-width search row so Tìm button never wraps orphaned at 1280px', () => {
  const deckSrc = readFileSync(path.join(WEB_SRC_DIR, 'practice-review-deck.tsx'), 'utf8');
  const cssSrc = readFileSync(path.join(WEB_SRC_DIR, 'ai-practice.css'), 'utf8');
  assert.ok(deckSrc.includes('deck-filter-search'));
  assert.ok(deckSrc.includes('deck-search-row'));
  assert.ok(cssSrc.includes('.deck-filter-search'));
  assert.ok(cssSrc.includes('grid-column: 1 / -1'));
  assert.ok(cssSrc.includes('.deck-search-row'));
});

test('UAT-11 #5: renderNoWrapOneOnOne prevents 1–1 line split and isFreeTrialCourse removes duplicate CTA on 0 VND trial cards', async () => {
  const { isFreeTrialCourse, renderNoWrapOneOnOne } = await import('../src/public-catalog');

  const renderedEnDash = renderToStaticMarkup(
    createElement('h2', null, renderNoWrapOneOnOne('Tiếng Anh Giao Tiếp 1–1 (Speakout · 12 buổi)')),
  );
  assert.ok(renderedEnDash.includes('<span class="whitespace-nowrap">1–1</span>'));

  const renderedHyphen = renderToStaticMarkup(
    createElement('h2', null, renderNoWrapOneOnOne('IELTS Speaking Intensive 1-1')),
  );
  assert.ok(renderedHyphen.includes('<span class="whitespace-nowrap">1-1</span>'));

  assert.equal(
    isFreeTrialCourse({ code: 'TRIAL-1V1', price_vnd: 0, is_trial_eligible: true }),
    true,
  );
  assert.equal(
    isFreeTrialCourse({ code: 'COMM-1V1-12', price_vnd: 3600000, is_trial_eligible: true }),
    false,
  );
  assert.equal(
    isFreeTrialCourse({ code: 'IELTS-80', price_vnd: 4800000, is_trial_eligible: false }),
    false,
  );
});
