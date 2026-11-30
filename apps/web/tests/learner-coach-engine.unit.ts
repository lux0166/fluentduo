import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildContextualPrompts,
  detectCoachRouteContext,
  mapCoachAskResponse,
  type CoachSnapshot,
} from '../src/components/shell/learner-coach-engine';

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
});
