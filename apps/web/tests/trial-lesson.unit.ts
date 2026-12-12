import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isTrialTrackId,
  registrationGoalForTrack,
  TRIAL_LESSON_PATH,
  TRIAL_TRACK_LABELS,
  TRIAL_TRACK_ORDER,
} from '../src/trial-lesson-data';

test('trial track taxonomy validates track IDs and maps each to a Vietnamese label and registration goal', () => {
  assert.equal(TRIAL_LESSON_PATH, '/hoc-thu');
  assert.deepEqual(TRIAL_TRACK_ORDER, ['career', 'communication', 'exam']);
  for (const trackId of TRIAL_TRACK_ORDER) {
    assert.equal(isTrialTrackId(trackId), true);
    assert.ok(TRIAL_TRACK_LABELS[trackId].length > 0);
    assert.ok(registrationGoalForTrack(trackId).length > 0);
  }
  assert.equal(isTrialTrackId('unknown'), false);
  assert.equal(isTrialTrackId(null), false);
  assert.equal(isTrialTrackId(undefined), false);
});
