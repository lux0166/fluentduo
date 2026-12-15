import type { Output } from '@/api';
import type { Skill } from '@/assessment-data';

export type KnowledgeGraphData = Output<'/api/v1/enrollments/{id}/knowledge-graph'>;
export type KnowledgeGraphNode = KnowledgeGraphData['nodes'][number];
export type KnowledgeGraphEdge = KnowledgeGraphData['edges'][number];
export type KnowledgeMasteryState = KnowledgeGraphNode['mastery_state'];
export type KnowledgeNodeKind = KnowledgeGraphNode['kind'];

export const GRAPH_VIEW_W = 1000;
export const GRAPH_VIEW_H = 680;
export const GRAPH_SCALE = 330;
export const GRAPH_BASE_POSE = { yaw: 0.62, pitch: -0.42 } as const;

export interface GraphCamera {
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
}

export const GRAPH_HOME_CAMERA: GraphCamera = {
  yaw: 0,
  pitch: 0,
  zoom: 1,
  panX: 0,
  panY: 0,
};

export const MASTERY_STATES_ORDER: readonly KnowledgeMasteryState[] = [
  'weak',
  'in_progress',
  'mastered',
  'unassessed',
] as const;

export const MASTERY_META: Record<
  KnowledgeMasteryState,
  {
    label: string;
    shortLabel: string;
    fillColor: string;
    badgeVariant: 'success' | 'warning' | 'destructive' | 'secondary' | 'outline';
  }
> = {
  mastered: {
    label: 'Vững',
    shortLabel: 'Vững',
    fillColor: 'var(--status-success-fg)',
    badgeVariant: 'success',
  },
  in_progress: {
    label: 'Đang học',
    shortLabel: 'Đang học',
    fillColor: 'var(--primary)',
    badgeVariant: 'secondary',
  },
  weak: {
    label: 'Cần ôn',
    shortLabel: 'Cần ôn',
    fillColor: 'var(--learner-dot-coral)',
    badgeVariant: 'destructive',
  },
  unassessed: {
    label: 'Chưa học',
    shortLabel: 'Chưa học',
    fillColor: 'var(--learner-dot-muted)',
    badgeVariant: 'outline',
  },
};

export const NODE_KIND_LABELS: Record<KnowledgeNodeKind, string> = {
  center: 'Khóa học',
  skill: 'Kỹ năng',
  criterion: 'Tiêu chí',
  goal: 'Mục tiêu',
  fsrs_card: 'Thẻ ôn tập',
  lesson_error: 'Lỗi buổi học',
  takeaway: 'Ghi chú',
};

export function clampNumber(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function lerpNumber(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Projects unit-space 3D node into 2D SVG viewBox coordinates rounded to 0.01 for determinism. */
export function projectNode3d(
  node: Pick<KnowledgeGraphNode, 'x' | 'y' | 'z'>,
  morphT: number,
  camera: GraphCamera,
): { sx: number; sy: number; depth: number; factor: number } {
  const yaw = morphT * (GRAPH_BASE_POSE.yaw + camera.yaw);
  const pitch = morphT * (GRAPH_BASE_POSE.pitch + camera.pitch);
  const z = node.z * morphT;

  const x1 = node.x * Math.cos(yaw) - z * Math.sin(yaw);
  const z1 = node.x * Math.sin(yaw) + z * Math.cos(yaw);
  const y2 = node.y * Math.cos(pitch) - z1 * Math.sin(pitch);
  const z2 = node.y * Math.sin(pitch) + z1 * Math.cos(pitch);
  const factor = 1 / (1 + (z2 / 3.2) * morphT);

  const round2 = (v: number) => Math.round(v * 100) / 100;
  return {
    sx: round2(GRAPH_VIEW_W / 2 + x1 * factor * GRAPH_SCALE * camera.zoom + camera.panX),
    sy: round2(GRAPH_VIEW_H / 2 + y2 * factor * GRAPH_SCALE * camera.zoom + camera.panY),
    depth: z2,
    factor,
  };
}

export function buildNeighbourMap(edges: readonly KnowledgeGraphEdge[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const edge of edges) {
    let fromSet = map.get(edge.source);
    if (!fromSet) {
      fromSet = new Set();
      map.set(edge.source, fromSet);
    }
    fromSet.add(edge.target);

    let toSet = map.get(edge.target);
    if (!toSet) {
      toSet = new Set();
      map.set(edge.target, toSet);
    }
    toSet.add(edge.source);
  }
  return map;
}

export function isNodeVisible(
  node: KnowledgeGraphNode,
  hiddenSkills: ReadonlySet<Skill>,
  shownStates: ReadonlySet<KnowledgeMasteryState>,
): boolean {
  if (node.kind === 'center') return true;
  if (node.skill && hiddenSkills.has(node.skill)) return false;
  if (node.kind === 'skill') return true;
  return shownStates.has(node.mastery_state);
}

export function filterGraphNodes(
  nodes: readonly KnowledgeGraphNode[],
  options: {
    hiddenSkills: ReadonlySet<Skill>;
    shownStates: ReadonlySet<KnowledgeMasteryState>;
    query: string;
  },
): {
  visibleIds: Set<string>;
  matchedIds: Set<string>;
} {
  const q = options.query.trim().toLowerCase();
  const visibleIds = new Set<string>();
  const matchedIds = new Set<string>();

  for (const node of nodes) {
    if (isNodeVisible(node, options.hiddenSkills, options.shownStates)) {
      visibleIds.add(node.id);
    }
    if (q) {
      const hay =
        `${node.label} ${node.detail.subtitle} ${node.detail.corrected_text ?? ''}`.toLowerCase();
      if (hay.includes(q)) {
        matchedIds.add(node.id);
      }
    }
  }

  return { visibleIds, matchedIds };
}

export function buildNodeActionLink(
  node: KnowledgeGraphNode,
  enrollmentId: string,
  role: 'student' | 'teacher',
): { to: string; label: string } | null {
  if (role !== 'student' || !node.action || node.action.kind === 'none') {
    return null;
  }

  const base = `/student/tu-luyen?ho-so=${encodeURIComponent(enrollmentId)}`;
  const action = node.action;
  const skill = action.skill ?? node.skill ?? 'speaking';

  switch (action.kind) {
    case 'review_fsrs':
      return {
        to: `${base}&ky-nang=${encodeURIComponent(skill)}&on-the=1`,
        label: action.label,
      };
    case 'conversation_speaking': {
      const topic = action.topic_hint ? `&chu-de=${encodeURIComponent(action.topic_hint)}` : '';
      return {
        to: `/student/luyen-noi?ho-so=${encodeURIComponent(enrollmentId)}${topic}`,
        label: action.label,
      };
    }
    case 'practice_error': {
      const errParam = action.error_id ? `&loi=${encodeURIComponent(action.error_id)}` : '';
      return {
        to: `${base}&ky-nang=${encodeURIComponent(skill)}${errParam}`,
        label: action.label,
      };
    }
    case 'practice_goal': {
      const goalParam = action.goal_id ? `&muc-tieu=${encodeURIComponent(action.goal_id)}` : '';
      return {
        to: `${base}&ky-nang=${encodeURIComponent(skill)}${goalParam}`,
        label: action.label,
      };
    }
    case 'practice_skill': {
      const topic = action.topic_hint ? `&chu-de=${encodeURIComponent(action.topic_hint)}` : '';
      return {
        to: `${base}&ky-nang=${encodeURIComponent(skill)}${topic}`,
        label: action.label,
      };
    }
    case 'view_plan':
      return {
        to: `/student/lo-trinh?ho-so=${encodeURIComponent(enrollmentId)}`,
        label: action.label,
      };
    default:
      return null;
  }
}
