import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  deriveStudentProfileSyncFromOnboarding,
  syncStudentProfileFromOnboarding,
} from '../../apps/api/src/modules/first-conversation/profile-sync.policy';

test('V3-06: deriveStudentProfileSyncFromOnboarding maps onboarding answers and PCE signals cleanly', () => {
  const sync = deriveStudentProfileSyncFromOnboarding({
    answers: {
      goal: 'work',
      scenario_choice: 'work_interview',
      capacity: { mode: 'known', days: 5, minutes: 30 },
    },
    targetCefr: 'B2',
    focusSkills: ['speaking', 'listening', 'unknown_skill'],
    sessionsPerWeek: 4,
  });

  assert.equal(sync.targetDescription, 'Tiếng Anh công việc: Phỏng vấn công việc');
  assert.equal(sync.cefrTarget, 'B2');
  assert.equal(sync.weeklyStudyGoalDays, 5);
  assert.deepEqual(sync.preferredSkills, ['speaking', 'listening']);
});

test('V3-06: deriveStudentProfileSyncFromOnboarding maps IELTS band to CEFR and falls back to sessionsPerWeek when days is 0', () => {
  const sync = deriveStudentProfileSyncFromOnboarding({
    answers: {
      goal: 'ielts',
      target_band: 7.0,
      scenario: 'Thi IELTS Academic trong 3 tháng',
      capacity: { mode: 'known', days: 0, minutes: 30 },
    },
    sessionsPerWeek: 6,
  });

  assert.equal(sync.targetDescription, 'Luyện thi IELTS 7.0: Thi IELTS Academic trong 3 tháng');
  assert.equal(sync.cefrTarget, 'C1');
  assert.equal(sync.weeklyStudyGoalDays, 6);
  assert.deepEqual(sync.preferredSkills, ['speaking', 'listening', 'reading', 'writing']);
});

test('V3-06: deriveStudentProfileSyncFromOnboarding returns empty sync when no onboarding data exists', () => {
  const sync = deriveStudentProfileSyncFromOnboarding({});
  assert.equal(sync.targetDescription, null);
  assert.equal(sync.cefrTarget, null);
  assert.equal(sync.weeklyStudyGoalDays, null);
  assert.deepEqual(sync.preferredSkills, []);
});

test('V3-06 & UAT-14: syncStudentProfileFromOnboarding only fills NULL cefr_target / weekly_study_goal_days and never overwrites non-null values on version = 1', async () => {
  const queries: Array<{ text: string; params: readonly unknown[] }> = [];
  const fakeSql = {
    async query(text: string, params: readonly unknown[] = []) {
      queries.push({ text, params });
      return { rows: [], rowCount: 1 };
    },
  };

  await syncStudentProfileFromOnboarding(fakeSql, 'student-1', {
    targetDescription: null,
    cefrTarget: null,
    weeklyStudyGoalDays: null,
    preferredSkills: [],
  });
  assert.equal(queries.length, 0);

  await syncStudentProfileFromOnboarding(fakeSql, 'student-1', {
    targetDescription: 'Tiếng Anh công việc: Phỏng vấn công việc',
    cefrTarget: 'B2',
    weeklyStudyGoalDays: 5,
    preferredSkills: ['speaking', 'listening'],
  });
  assert.equal(queries.length, 2);
  const [insertQuery, updateQuery] = queries;
  assert.ok(insertQuery && updateQuery);
  assert.match(insertQuery.text, /INSERT INTO student_profiles/i);
  assert.match(updateQuery.text, /\(version = 1 OR BTRIM\(target_description\) = ''\)/i);
  assert.doesNotMatch(updateQuery.text, /version = 1 OR cefr_target IS NULL/i);
  assert.match(updateQuery.text, /WHEN cefr_target IS NULL AND \$3::text IS NOT NULL/i);
  assert.doesNotMatch(updateQuery.text, /WHEN version = 1 AND \$4::int IS NOT NULL/i);
  assert.match(updateQuery.text, /WHEN weekly_study_goal_days IS NULL AND \$4::int IS NOT NULL/i);
  assert.match(updateQuery.text, /\(version = 1 OR CARDINALITY\(preferred_skills\) = 0\)/i);
  assert.deepEqual(updateQuery.params, [
    'student-1',
    'Tiếng Anh công việc: Phỏng vấn công việc',
    'B2',
    5,
    ['speaking', 'listening'],
  ]);

  // Explicit interactive onboarding answers still refine version=1 defaults (e.g. Q3 days replacing Q1 default 4)
  queries.length = 0;
  await syncStudentProfileFromOnboarding(
    fakeSql,
    'student-1',
    {
      targetDescription: 'Tiếng Anh công việc: Viết email công việc',
      cefrTarget: null,
      weeklyStudyGoalDays: 3,
      preferredSkills: ['writing'],
    },
    { mode: 'onboarding_interview' },
  );
  assert.equal(queries.length, 2);
  const interviewUpdate = queries[1];
  assert.ok(interviewUpdate);
  assert.match(interviewUpdate.text, /WHEN \(version = 1 OR weekly_study_goal_days IS NULL\)/i);
  assert.match(interviewUpdate.text, /WHEN \(version = 1 OR cefr_target IS NULL\)/i);
});
