import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNeighbourMap,
  buildNodeActionLink,
  filterGraphNodes,
  GRAPH_HOME_CAMERA,
  projectNode3d,
} from '../src/components/knowledge-graph/knowledge-graph-utils';
import type { KnowledgeGraphNode } from '../src/components/knowledge-graph/knowledge-graph-utils';

function makeNode(overrides: Partial<KnowledgeGraphNode> = {}): KnowledgeGraphNode {
  return {
    id: 'n1',
    label: 'Grammatical Range',
    short_label: 'Grammar',
    kind: 'criterion',
    skill: 'writing',
    mastery_state: 'weak',
    mastery_score: 48,
    hub: false,
    x: 0.36,
    y: -0.28,
    z: 0.25,
    r: 6.5,
    category: 'grammar',
    detail: {
      subtitle: 'Tiêu chí Viết',
      original_text: null,
      corrected_text: null,
      explanation: null,
      score_display: '4.5/9 band',
      fsrs_retrievability: null,
      fsrs_stability_days: null,
      fsrs_state: null,
      fsrs_due: null,
      lapses: null,
      attainment: null,
      error_count: null,
    },
    action: {
      kind: 'practice_skill',
      label: 'Tự luyện Viết',
      skill: 'writing',
      goal_id: null,
      error_id: null,
      takeaway_id: null,
      topic_hint: 'Grammatical Range',
    },
    ...overrides,
  };
}

test('projectNode3d is flat and deterministic in 2D and shifts smoothly in 3D', () => {
  const sample = { x: 0.36, y: 0.28, z: 0.25 };
  const flatA = projectNode3d(sample, 0, GRAPH_HOME_CAMERA);
  const flatB = projectNode3d(sample, 0, GRAPH_HOME_CAMERA);
  assert.deepEqual(flatA, flatB);
  assert.equal(flatA.depth, 0);
  assert.equal(flatA.factor, 1);

  const lifted = projectNode3d(sample, 1, GRAPH_HOME_CAMERA);
  assert.notEqual(lifted.sx, flatA.sx);
  assert.notEqual(lifted.factor, 1);
});

test('filterGraphNodes filters by hidden skills, mastery states, and search query while keeping center', () => {
  const center = makeNode({ id: 'center', kind: 'center', skill: null, hub: true, label: 'IELTS' });
  const speakingWeak = makeNode({
    id: 'sp1',
    kind: 'fsrs_card',
    skill: 'speaking',
    mastery_state: 'weak',
    label: 'Pronunciation pause',
  });
  const writingOk = makeNode({
    id: 'wr1',
    kind: 'criterion',
    skill: 'writing',
    mastery_state: 'mastered',
    label: 'Coherence',
  });

  const result = filterGraphNodes([center, speakingWeak, writingOk], {
    hiddenSkills: new Set(['writing']),
    shownStates: new Set(['weak']),
    query: 'pronunciation',
  });

  assert.equal(result.visibleIds.has('center'), true);
  assert.equal(result.visibleIds.has('sp1'), true);
  assert.equal(result.visibleIds.has('wr1'), false);
  assert.equal(result.matchedIds.has('sp1'), true);
  assert.equal(result.matchedIds.has('wr1'), false);
});

test('buildNeighbourMap builds bidirectional adjacency', () => {
  const map = buildNeighbourMap([
    { source: 'center', target: 'skill:speaking', weight: 3, relation: 'hierarchy' },
  ]);
  assert.equal(map.get('center')?.has('skill:speaking'), true);
  assert.equal(map.get('skill:speaking')?.has('center'), true);
});

test('buildNodeActionLink maps 1-click links for student and hides actions for teacher', () => {
  const enrollmentId = '11111111-1111-4111-8111-111111111111';
  const speakNode = makeNode({
    skill: 'speaking',
    action: {
      kind: 'conversation_speaking',
      label: 'Nói 1-1 với AI',
      skill: 'speaking',
      goal_id: null,
      error_id: null,
      takeaway_id: null,
      topic_hint: 'Word stress',
    },
  });
  const fsrsNode = makeNode({
    skill: 'writing',
    action: {
      kind: 'review_fsrs',
      label: 'Ôn thẻ FSRS',
      skill: 'writing',
      goal_id: null,
      error_id: null,
      takeaway_id: null,
      topic_hint: null,
    },
  });

  const speakLink = buildNodeActionLink(speakNode, enrollmentId, 'student');
  assert.equal(
    speakLink?.to,
    '/student/tu-luyen?ho-so=11111111-1111-4111-8111-111111111111&che-do=tro-chuyen&chu-de=Word%20stress',
  );

  const fsrsLink = buildNodeActionLink(fsrsNode, enrollmentId, 'student');
  assert.equal(
    fsrsLink?.to,
    '/student/tu-luyen?ho-so=11111111-1111-4111-8111-111111111111&ky-nang=writing&on-the=1',
  );

  assert.equal(buildNodeActionLink(speakNode, enrollmentId, 'teacher'), null);
});
