import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildContextualPrompts,
  detectCoachRouteContext,
  generateCoachReply,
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

test('buildContextualPrompts adapts suggestions to current route', () => {
  const dashPrompts = buildContextualPrompts({ ...baseSnapshot, pathname: '/student' });
  const reviewPrompts = buildContextualPrompts({ ...baseSnapshot, pathname: '/student/on-tap' });
  const assignmentPrompts = buildContextualPrompts({
    ...baseSnapshot,
    pathname: '/student/bai-tap',
  });
  const practicePrompts = buildContextualPrompts({
    ...baseSnapshot,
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

test('generateCoachReply points FSRS queries directly to /student/on-tap', () => {
  const reply = generateCoachReply('Tôi có bao nhiêu thẻ FSRS đến hạn cần ôn tập?', baseSnapshot);
  assert.ok(reply.thoughtSummary.length > 0);
  assert.ok(reply.answer.includes('5 thẻ'));
  assert.ok(reply.actionCard);
  assert.ok(reply.actionCard.primaryTo.startsWith('/student/on-tap'));
  assert.ok(reply.actionCard.primaryTo.includes('ho-so=enr-42'));
  assert.ok(reply.actionCard.primaryTo.includes('den-han=1'));
});

test('generateCoachReply recommends weakest skill or top recommendation cleanly', () => {
  const reply = generateCoachReply('Hôm nay nên luyện kỹ năng yếu nào trước?', baseSnapshot);
  assert.ok(reply.actionCard);
  assert.ok(reply.actionCard.primaryTo.includes('/student/tu-luyen'));
  assert.ok(reply.actionCard.primaryTo.includes('ky-nang='));
  assert.ok(!reply.answer.includes('NaN'));
  assert.ok(!reply.answer.includes('undefined'));
});

test('generateCoachReply handles zero-data snapshots safely without NaN or undefined', () => {
  const emptySnapshot: CoachSnapshot = {
    pathname: '/student',
    dueReviewCount: 0,
    dailyUsed: 0,
    dailyLimit: 0,
    completedStages: 0,
    totalStages: 0,
    topRec: undefined,
    weakestSkill: undefined,
  };
  const prompts = buildContextualPrompts(emptySnapshot);
  assert.ok(prompts.length >= 2);

  const reply = generateCoachReply('Hôm nay tôi nên bắt đầu từ đâu?', emptySnapshot);
  assert.ok(reply.thoughtSummary.length > 0);
  assert.ok(reply.answer.length > 10);
  assert.ok(!reply.answer.includes('NaN'));
  assert.ok(!reply.answer.includes('undefined'));
  assert.ok(reply.actionCard);
});
