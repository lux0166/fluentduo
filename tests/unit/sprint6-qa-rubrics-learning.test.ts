import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildStarterPlanDraft } from '../../apps/api/src/modules/learning/domain/starter-plan-policy';
import { computeTeacherCompletionRate } from '../../apps/api/src/modules/learning/application/quality.service';
import { RubricsService } from '../../apps/api/src/modules/learning/application/rubrics.service';
import { sanitizeCsvCell } from '../../apps/web/src/admin/quality-csv';

test('F6.1 RubricsService.approve enforces academics.manage and only approves pending_specialist_review rubrics', async () => {
  let approvedVersion = '';
  const service = new RubricsService(
    {
      query: async () => ({ rows: [], rowCount: 0 }),
      transaction: async <T>(work: (tx: unknown) => Promise<T>) =>
        work({ query: async () => ({ rows: [], rowCount: 0 }) }),
    } as never,
    {
      find: async (_tx: unknown, version: string) =>
        version === 'general-comm-v1'
          ? {
              version: 'general-comm-v1',
              program: 'general_communication',
              title: 'General Comm',
              scale_min: 0,
              scale_max: 100,
              step: 1,
              unit_label: 'điểm',
              aggregation_rule: 'mean_integer',
              review_status: 'pending_specialist_review',
              source_reference: 'CEFR',
              active: true,
              criteria: [],
            }
          : version === 'internal-v1'
            ? {
                version: 'internal-v1',
                program: 'legacy_internal',
                title: 'Legacy',
                scale_min: 0,
                scale_max: 100,
                step: 1,
                unit_label: 'điểm',
                aggregation_rule: 'direct_skill',
                review_status: 'legacy',
                source_reference: '',
                active: true,
                criteria: [],
              }
            : null,
      approve: async (_tx: unknown, version: string) => {
        approvedVersion = version;
        return {
          version,
          program: 'general_communication',
          title: 'General Comm',
          scale_min: 0,
          scale_max: 100,
          step: 1,
          unit_label: 'điểm',
          aggregation_rule: 'mean_integer',
          review_status: 'approved',
          source_reference: 'CEFR',
          active: true,
          criteria: [],
        };
      },
    } as never,
  );

  const teacherActor = {
    id: '00000000-0000-4000-8000-000000000001',
    roles: ['teacher' as const],
    permissions: [],
    display_name: 'Teacher',
    email: 't@example.com',
    must_change_password: false,
    session_id: 's1',
    csrf_token_hash: 'h1',
  };
  await assert.rejects(() => service.approve(teacherActor, 'general-comm-v1'), /FORBIDDEN/);

  const adminActor = {
    ...teacherActor,
    roles: ['admin' as const],
    permissions: ['academics.manage' as const],
  };
  await assert.rejects(() => service.approve(adminActor, 'internal-v1'), /INVALID_STATE/);

  const approved = await service.approve(adminActor, 'general-comm-v1');
  assert.equal(approvedVersion, 'general-comm-v1');
  assert.equal(approved.review_status, 'approved');
});

test('F6.2 computeTeacherCompletionRate excludes student cancellations and sanitizeCsvCell neutralizes spreadsheet formulas', () => {
  assert.equal(
    computeTeacherCompletionRate({
      completed: 3,
      no_show: 1,
      cancelled: 2,
      student_cancelled: 2,
    }),
    0.75,
  );
  assert.equal(
    computeTeacherCompletionRate({
      completed: 3,
      no_show: 1,
      cancelled: 2,
      student_cancelled: 1,
    }),
    0.6,
  );
  assert.equal(
    computeTeacherCompletionRate({
      completed: 0,
      no_show: 0,
      cancelled: 3,
      student_cancelled: 3,
    }),
    null,
  );

  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), `"'+SUM(A1:A2)"`);
  assert.equal(sanitizeCsvCell('Normal text, ok'), `"Normal text, ok"`);
  assert.equal(sanitizeCsvCell('Plain'), 'Plain');
});

test('F6.3 buildStarterPlanDraft builds bounded step-aligned targets prioritized by weakest assessment scores', () => {
  const draft = buildStarterPlanDraft({
    rubricVersion: 'ielts-academic-v1',
    scaleMin: 0,
    scaleMax: 9,
    step: 0.5,
    scores: [
      { skill: 'speaking', score: 5.5, rationale: 'Fluency pauses' },
      { skill: 'listening', score: 7.0, rationale: 'Good detail' },
      { skill: 'writing', score: 5.0, rationale: 'Task coherence' },
    ],
    comment: 'Tập trung viết và nói học thuật.',
    now: new Date('2026-11-01T00:00:00Z'),
  });

  assert.ok(draft.goal.length > 10);
  assert.equal(draft.items.length, 3);
  assert.equal(draft.items[0]?.skill, 'writing');
  assert.equal(draft.items[0]?.target_score, 6);
  assert.equal(draft.items[1]?.skill, 'speaking');
  assert.equal(draft.items[1]?.target_score, 6.5);
  assert.ok((draft.items[2]?.target_score ?? 0) <= 9);
  for (const item of draft.items) {
    assert.ok(item.target_date >= '2026-11-15');
    assert.ok(item.objective.length >= 10);
  }
});
