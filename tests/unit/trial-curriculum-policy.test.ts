import assert from 'node:assert/strict';
import test from 'node:test';
import { courseInput, coursePatch } from '../../apps/api/src/modules/academics/academics.dto';
import {
  complimentaryTrialUnitsForCourse,
  isCourseTrialEligible,
} from '../../apps/api/src/modules/academics/enrollment-requests.service';

test('complimentaryTrialUnitsForCourse hard-caps free trial grants to exactly 1 session regardless of course package_units or price_vnd', () => {
  assert.equal(complimentaryTrialUnitsForCourse({ package_units: 1, price_vnd: 0 }), 1);
  assert.equal(complimentaryTrialUnitsForCourse({ package_units: 2, price_vnd: 0 }), 1);
  assert.equal(complimentaryTrialUnitsForCourse({ package_units: 8, price_vnd: 0 }), 1);
  assert.equal(complimentaryTrialUnitsForCourse({ package_units: 12, price_vnd: 4_800_000 }), 1);
  assert.equal(complimentaryTrialUnitsForCourse({ package_units: 20, price_vnd: 6_000_000 }), 1);
});

test('isCourseTrialEligible only honors explicit is_trial_eligible flag or 0 VND price (no package_units or code prefix heuristic)', () => {
  assert.equal(isCourseTrialEligible({ is_trial_eligible: true, price_vnd: 4_800_000 }), true);
  assert.equal(isCourseTrialEligible({ is_trial_eligible: false, price_vnd: 0 }), true);
  assert.equal(isCourseTrialEligible({ is_trial_eligible: null, price_vnd: 0 }), true);
  assert.equal(isCourseTrialEligible({ is_trial_eligible: false, price_vnd: 99_000 }), false);
  assert.equal(isCourseTrialEligible({ is_trial_eligible: false, price_vnd: 3_600_000 }), false);
  assert.equal(isCourseTrialEligible({ price_vnd: 149_000 }), false);
});

test('Admin courseInput and coursePatch reject free courses (price_vnd === 0) with package_units !== 1', () => {
  const invalidFreeCreate = courseInput.safeParse({
    code: 'FREE-8',
    title: 'Free 8-session bug course',
    package_units: 8,
    price_vnd: 0,
    is_trial_eligible: true,
  });
  assert.equal(invalidFreeCreate.success, false);

  const validFreeCreate = courseInput.safeParse({
    code: 'FREE-1',
    title: 'Học thử 1 buổi miễn phí',
    package_units: 1,
    price_vnd: 0,
    is_trial_eligible: true,
  });
  assert.equal(validFreeCreate.success, true);

  const validPaidCreate = courseInput.safeParse({
    code: 'PAID-12',
    title: 'Giao tiếp công việc 12 buổi',
    package_units: 12,
    price_vnd: 3_600_000,
    is_trial_eligible: true,
  });
  assert.equal(validPaidCreate.success, true);

  const invalidFreePatch = coursePatch.safeParse({
    price_vnd: 0,
    package_units: 8,
    version: 1,
    reason: 'Attempt invalid free 8-unit course',
  });
  assert.equal(invalidFreePatch.success, false);

  const validFreePatch = coursePatch.safeParse({
    price_vnd: 0,
    package_units: 1,
    version: 1,
    reason: 'Valid 1-session free trial course',
  });
  assert.equal(validFreePatch.success, true);
});
