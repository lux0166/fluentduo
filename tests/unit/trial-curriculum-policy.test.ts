import assert from 'node:assert/strict';
import test from 'node:test';
import {
  complimentaryTrialUnitsForCourse,
  isCourseTrialEligible,
} from '../../apps/api/src/modules/academics/enrollment-requests.service';

test('complimentaryTrialUnitsForCourse grants 1 free trial credit for paid courses and preserves free package units', () => {
  assert.equal(complimentaryTrialUnitsForCourse({ package_units: 1, price_vnd: 0 }), 1);
  assert.equal(complimentaryTrialUnitsForCourse({ package_units: 2, price_vnd: 0 }), 2);
  assert.equal(complimentaryTrialUnitsForCourse({ package_units: 12, price_vnd: 4800000 }), 1);
  assert.equal(complimentaryTrialUnitsForCourse({ package_units: 20, price_vnd: 6000000 }), 1);
});

test('isCourseTrialEligible honors explicit flag, small starter packages, and TRIAL prefix', () => {
  assert.equal(
    isCourseTrialEligible({ is_trial_eligible: true, package_units: 12, code: 'IELTS-80' }),
    true,
  );
  assert.equal(
    isCourseTrialEligible({ is_trial_eligible: false, package_units: 1, code: 'STARTER' }),
    true,
  );
  assert.equal(
    isCourseTrialEligible({ is_trial_eligible: false, package_units: 10, code: 'trial-comm' }),
    true,
  );
  assert.equal(
    isCourseTrialEligible({ is_trial_eligible: false, package_units: 12, code: 'BUS-12' }),
    false,
  );
});
