import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { Link } from 'react-router';
import {
  IconArrowLeft,
  IconArrowUpRight,
  IconBox,
  IconMinus,
  IconPlus,
  IconRotate2,
  IconSearch,
  IconShare,
  IconX,
} from '@tabler/icons-react';
import { assessmentSkills, skillNames } from '@/assessment-data';
import type { Skill } from '@/assessment-data';
import { LEARNER_SKILL_META, renderSkillIcon } from '@/learner-skill-meta';
import { useMotion } from '@/motion';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  buildNeighbourMap,
  buildNodeActionLink,
  clampNumber,
  easeInOutCubic,
  filterGraphNodes,
  GRAPH_HOME_CAMERA,
  GRAPH_SCALE,
  GRAPH_VIEW_H,
  GRAPH_VIEW_W,
  lerpNumber,
  MASTERY_META,
  MASTERY_STATES_ORDER,
  NODE_KIND_LABELS,
  projectNode3d,
} from './knowledge-graph-utils';
import type {
  GraphCamera,
  KnowledgeGraphData,
  KnowledgeGraphNode,
  KnowledgeMasteryState,
} from './knowledge-graph-utils';

const MORPH_MS = 900;

export function LearnerKnowledgeGraph({
  data,
  enrollmentId,
  role,
  compact = false,
}: {
  data: KnowledgeGraphData;
  enrollmentId: string;
  role: 'student' | 'teacher';
  compact?: boolean;
}) {
  const { reduced } = useMotion();
  const [view, setView] = useState<'2d' | '3d'>('2d');
  const [morphT, setMorphT] = useState(0);
  const morphNowRef = useRef(0);
  const [camera, setCamera] = useState<GraphCamera>(GRAPH_HOME_CAMERA);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [hiddenSkills, setHiddenSkills] = useState<Set<Skill>>(new Set());
  const [shownStates, setShownStates] = useState<Set<KnowledgeMasteryState>>(
    () => new Set(MASTERY_STATES_ORDER),
  );
  const [query, setQuery] = useState('');
  const [narrow, setNarrow] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const dragRef = useRef<{
    moved: boolean;
    x: number;
    y: number;
    nodeId: string | null;
  } | null>(null);
  const titleId = useId();
  const searchId = useId();

  const { nodes, edges, summary } = data;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setNarrow(entry.contentRect.width < 520);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const target = view === '3d' ? 1 : 0;
    const apply = (val: number) => {
      morphNowRef.current = val;
      setMorphT(val);
    };
    if (reduced) {
      apply(target);
      return;
    }
    const from = morphNowRef.current;
    if (from === target) return;
    const duration = MORPH_MS * Math.abs(target - from);
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const k = clampNumber((now - start) / duration, 0, 1);
      apply(lerpNumber(from, target, easeInOutCubic(k)));
      if (k < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [view, reduced]);

  const nodeById = useMemo(() => {
    const map = new Map<string, KnowledgeGraphNode>();
    for (const node of nodes) map.set(node.id, node);
    return map;
  }, [nodes]);

  const neighbours = useMemo(() => buildNeighbourMap(edges), [edges]);

  const { visibleIds, matchedIds } = useMemo(
    () =>
      filterGraphNodes(nodes, {
        hiddenSkills,
        shownStates,
        query,
      }),
    [nodes, hiddenSkills, shownStates, query],
  );

  const selectedNode = selectedId ? (nodeById.get(selectedId) ?? null) : null;
  const focusId = selectedId ?? hoverId;
  const litIds = useMemo(() => {
    if (!focusId) return null;
    return new Set([focusId, ...(neighbours.get(focusId) ?? [])]);
  }, [focusId, neighbours]);

  const projected = useMemo(
    () => nodes.map((n) => projectNode3d(n, morphT, camera)),
    [nodes, morphT, camera],
  );
  const pointById = useMemo(() => {
    const map = new Map<string, (typeof projected)[number]>();
    nodes.forEach((n, idx) => {
      const pt = projected[idx];
      if (pt) map.set(n.id, pt);
    });
    return map;
  }, [nodes, projected]);

  const sortedNodes = useMemo(
    () =>
      [...nodes].sort(
        (a, b) => (pointById.get(b.id)?.depth ?? 0) - (pointById.get(a.id)?.depth ?? 0),
      ),
    [nodes, pointById],
  );

  const viewBox = narrow
    ? { x: (GRAPH_VIEW_W - 690) / 2, y: (GRAPH_VIEW_H - 690) / 2, w: 690, h: 690 }
    : { x: 0, y: 0, w: GRAPH_VIEW_W, h: GRAPH_VIEW_H };

  function pickNode(nodeId: string) {
    setSelectedId(nodeId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileSheetOpen(true);
    }
    const target = nodeById.get(nodeId);
    if (!target) return;
    if (morphT < 0.05) {
      const pt = projectNode3d(target, morphT, { ...camera, panX: 0, panY: 0 });
      const offsetX = GRAPH_VIEW_W / 2 - pt.sx;
      const offsetY = GRAPH_VIEW_H / 2 - pt.sy;
      setCamera((c) => ({ ...c, panX: offsetX, panY: offsetY }));
    }
  }

  function resetCamera() {
    setCamera(GRAPH_HOME_CAMERA);
  }

  function zoomBy(delta: number) {
    setCamera((c) => ({ ...c, zoom: clampNumber(c.zoom * delta, 0.55, 2.8) }));
  }

  function handlePointerDown(event: PointerEvent<SVGSVGElement>) {
    const targetEl = event.target as HTMLElement | null;
    const nodeTarget = targetEl?.closest('[data-node-id]')?.getAttribute('data-node-id') ?? null;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    dragRef.current = {
      moved: false,
      x: event.clientX,
      y: event.clientY,
      nodeId: nodeTarget,
    };
  }

  function handlePointerMove(event: PointerEvent<SVGSVGElement>) {
    const prev = pointersRef.current.get(event.pointerId);
    if (!prev || !dragRef.current) return;
    const dx = event.clientX - prev.x;
    const dy = event.clientY - prev.y;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (Math.hypot(event.clientX - dragRef.current.x, event.clientY - dragRef.current.y) > 4) {
      dragRef.current.moved = true;
    }
    if (!dragRef.current.moved) return;

    if (pointersRef.current.size === 2) {
      zoomBy(dx + dy > 0 ? 1.02 : 0.98);
      return;
    }

    const svgEl = event.currentTarget;
    const rect = svgEl.getBoundingClientRect();
    const scaleX = rect.width > 0 ? viewBox.w / rect.width : 1;
    const scaleY = rect.height > 0 ? viewBox.h / rect.height : 1;

    if (view === '3d') {
      setCamera((c) => ({
        ...c,
        yaw: c.yaw + dx * 0.006,
        pitch: clampNumber(c.pitch + dy * 0.006, -1.1, 1.1),
      }));
    } else {
      setCamera((c) => ({
        ...c,
        panX: clampNumber(c.panX + dx * scaleX, -GRAPH_SCALE * 1.4, GRAPH_SCALE * 1.4),
        panY: clampNumber(c.panY + dy * scaleY, -GRAPH_SCALE * 1.2, GRAPH_SCALE * 1.2),
      }));
    }
  }

  function handlePointerUp(event: PointerEvent<SVGSVGElement>) {
    pointersRef.current.delete(event.pointerId);
    if (dragRef.current && !dragRef.current.moved && dragRef.current.nodeId) {
      pickNode(dragRef.current.nodeId);
    }
    if (pointersRef.current.size === 0) {
      dragRef.current = null;
    }
  }

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const onWheel = (event: globalThis.WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setCamera((c) => ({
        ...c,
        zoom: clampNumber(c.zoom * (event.deltaY < 0 ? 1.08 : 0.92), 0.55, 2.8),
      }));
    };
    svgEl.addEventListener('wheel', onWheel, { passive: false });
    return () => svgEl.removeEventListener('wheel', onWheel);
  }, []);

  function handleNodeKeyDown(event: KeyboardEvent<SVGGElement>, nodeId: string) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      pickNode(nodeId);
    } else if (event.key === 'Escape') {
      setSelectedId(null);
      setMobileSheetOpen(false);
    }
  }

  function renderInspector(node: KnowledgeGraphNode) {
    const meta = MASTERY_META[node.mastery_state];
    const actionLink = buildNodeActionLink(node, enrollmentId, role);
    const connectedIds = [...(neighbours.get(node.id) ?? [])].filter((cid) => nodeById.has(cid));

    return (
      <div className="flex flex-col gap-3" data-testid="knowledge-graph-inspector">
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelectedId(null);
              setMobileSheetOpen(false);
            }}
          >
            <IconArrowLeft data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            Bộ lọc
          </Button>
          <span className="text-[11px] font-medium text-muted-foreground">
            {NODE_KIND_LABELS[node.kind]}
          </span>
        </div>

        <div className="flex flex-col gap-1.5 rounded-2xl border border-border bg-muted/25 p-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {node.skill && (
              <Badge
                variant="outline"
                className={LEARNER_SKILL_META[node.skill].chipClass}
                icon={renderSkillIcon(node.skill, 12)}
              >
                <span>{skillNames[node.skill]}</span>
              </Badge>
            )}
            <Badge variant={meta.badgeVariant}>{meta.label}</Badge>
          </div>
          <h3 className="mt-1 text-sm font-semibold leading-snug text-foreground">{node.label}</h3>
          <p className="text-xs text-muted-foreground">{node.detail.subtitle}</p>

          {node.detail.score_display && (
            <p className="mt-1 text-xs font-semibold text-foreground tabular-nums">
              {node.detail.score_display}
              {node.detail.fsrs_stability_days !== null &&
                ` · Ổn định ${node.detail.fsrs_stability_days} ngày`}
              {node.detail.fsrs_due && ' · Đến hạn ôn'}
            </p>
          )}
        </div>

        {(node.detail.original_text || node.detail.corrected_text || node.detail.explanation) && (
          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3.5 text-xs">
            {node.detail.original_text && (
              <div>
                <p className="font-semibold text-muted-foreground">Đã dùng</p>
                <p className="mt-0.5 text-foreground">{node.detail.original_text}</p>
              </div>
            )}
            {node.detail.corrected_text && (
              <div>
                <p className="font-semibold text-status-success-fg">Gợi ý sửa</p>
                <p className="mt-0.5 font-medium text-foreground">{node.detail.corrected_text}</p>
              </div>
            )}
            {node.detail.explanation && (
              <p className="leading-relaxed text-muted-foreground">{node.detail.explanation}</p>
            )}
          </div>
        )}

        {connectedIds.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-semibold text-muted-foreground">
              Liên quan ({connectedIds.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {connectedIds.slice(0, 6).map((cid) => {
                const target = nodeById.get(cid);
                if (!target) return null;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => pickNode(cid)}
                    className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: MASTERY_META[target.mastery_state].fillColor }}
                    />
                    <span className="truncate">{target.short_label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {actionLink && (
          <Button asChild className="w-full">
            <Link to={actionLink.to}>
              {actionLink.label}
              <IconArrowUpRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
            </Link>
          </Button>
        )}
      </div>
    );
  }

  function renderFilterPanel() {
    return (
      <div className="flex flex-col gap-4" data-testid="knowledge-graph-filters">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={searchId} className="text-xs font-semibold text-muted-foreground">
            Tìm kiếm
          </label>
          <div className="relative">
            <IconSearch
              size={15}
              stroke={1.75}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm chủ điểm…"
              className="pl-9 pr-11"
            />
            {query && (
              <button
                type="button"
                aria-label="Xóa từ khóa tìm kiếm"
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-0 inline-flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <IconX size={15} stroke={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 flex w-full items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Kỹ năng</span>
            {hiddenSkills.size > 0 && (
              <button
                type="button"
                onClick={() => setHiddenSkills(new Set())}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md px-2 text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
              >
                Hiện tất cả
              </button>
            )}
          </legend>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 lg:grid-cols-1">
            {assessmentSkills.map((sk) => {
              const checked = !hiddenSkills.has(sk);
              const count = summary.counts_by_skill[sk] ?? 0;
              const checkboxId = `kg-skill-filter-${sk}`;
              return (
                <label
                  key={sk}
                  htmlFor={checkboxId}
                  className="flex min-h-11 min-w-11 cursor-pointer items-center gap-2 text-xs font-medium"
                >
                  <Checkbox
                    id={checkboxId}
                    aria-label={`Hiển thị kỹ năng ${skillNames[sk]}`}
                    checked={checked}
                    onCheckedChange={(isChecked) =>
                      setHiddenSkills((prev) => {
                        const next = new Set(prev);
                        if (isChecked === true) next.delete(sk);
                        else next.add(sk);
                        return next;
                      })
                    }
                  />
                  <span
                    aria-hidden="true"
                    className={cn('size-2 rounded-full', LEARNER_SKILL_META[sk].dotClass)}
                  />
                  <span className={cn('flex-1', !checked && 'text-muted-foreground')}>
                    {skillNames[sk]}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {count}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-xs font-semibold text-muted-foreground">Mức độ</legend>
          {MASTERY_STATES_ORDER.map((stateKey) => {
            const on = shownStates.has(stateKey);
            const meta = MASTERY_META[stateKey];
            const count = summary.counts_by_state[stateKey] ?? 0;
            return (
              <button
                key={stateKey}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setShownStates((prev) => {
                    const next = new Set(prev);
                    if (on && next.size > 1) next.delete(stateKey);
                    else next.add(stateKey);
                    return next;
                  })
                }
                className={cn(
                  'flex min-h-11 min-w-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                  !on && 'text-muted-foreground',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-2.5 shrink-0 rounded-full transition-opacity',
                    !on && 'opacity-30',
                  )}
                  style={{ background: meta.fillColor }}
                />
                <span className="flex-1">{meta.shortLabel}</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {count}
                </span>
              </button>
            );
          })}
        </fieldset>

        {summary.top_weaknesses.length > 0 && (
          <div className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs">
            <p className="font-semibold text-foreground">Cần ưu tiên</p>
            <p className="mt-0.5 leading-relaxed text-muted-foreground">
              {summary.top_weaknesses.slice(0, 2).join(' · ')}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <Card
      className={cn(
        'overflow-hidden rounded-3xl border-border/80 bg-card shadow-xs',
        compact ? 'p-4' : 'p-5 sm:p-6',
      )}
      aria-labelledby={titleId}
      data-testid="learner-knowledge-graph"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 id={titleId} className="text-base font-semibold tracking-tight text-foreground">
            Bản đồ tri thức
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
            {summary.counts_by_state.mastered} vững · {summary.counts_by_state.in_progress} đang học
            · {summary.counts_by_state.weak} cần ôn
          </p>
        </div>

        <ToggleGroup
          type="single"
          value={view}
          onValueChange={(next) => {
            if (next === '2d' || next === '3d') setView(next);
          }}
          aria-label="Chế độ hiển thị bản đồ tri thức"
        >
          <ToggleGroupItem value="2d" aria-label="Bản đồ 2D">
            <IconShare size={15} stroke={1.75} aria-hidden="true" className="mr-1.5" />
            Bản đồ
          </ToggleGroupItem>
          <ToggleGroupItem value="3d" aria-label="Quỹ đạo 3D">
            <IconBox size={15} stroke={1.75} aria-hidden="true" className="mr-1.5" />
            3D
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start">
        <div
          ref={stageRef}
          className="relative min-w-0 flex-1 overflow-hidden rounded-2xl border border-border/80 bg-background/60"
        >
          <svg
            ref={svgRef}
            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
            role="region"
            aria-roledescription="bản đồ tri thức"
            aria-label={`Bản đồ tri thức ${data.course_title}`}
            className="block aspect-[10/7] w-full touch-none select-none"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <g>
              {edges.map((edge) => {
                if (!visibleIds.has(edge.source) || !visibleIds.has(edge.target)) return null;
                const pA = pointById.get(edge.source);
                const pB = pointById.get(edge.target);
                if (!pA || !pB) return null;

                const isCrossImpact = edge.relation === 'cross_impact';
                const isHierarchy = edge.relation === 'hierarchy';
                const isLit =
                  litIds === null || (litIds.has(edge.source) && litIds.has(edge.target));

                const stroke = isCrossImpact
                  ? 'var(--learner-dot-coral)'
                  : isHierarchy
                    ? 'var(--foreground)'
                    : 'var(--muted-foreground)';
                const baseWidth = isCrossImpact
                  ? 2.2
                  : isHierarchy
                    ? edge.weight === 3
                      ? 2.4
                      : 1.75
                    : 1.4;
                const strokeWidth = litIds !== null && isLit ? baseWidth + 0.4 : baseWidth;
                const opacity = isCrossImpact
                  ? litIds === null
                    ? 0.78
                    : isLit
                      ? 0.96
                      : 0.16
                  : isHierarchy
                    ? litIds === null
                      ? edge.weight === 3
                        ? 0.36
                        : 0.28
                      : isLit
                        ? 0.82
                        : 0.12
                    : litIds === null
                      ? 0.42
                      : isLit
                        ? 0.8
                        : 0.12;

                return (
                  <line
                    key={`${edge.source}-${edge.target}-${edge.relation}`}
                    x1={pA.sx}
                    y1={pA.sy}
                    x2={pB.sx}
                    y2={pB.sy}
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                    strokeOpacity={opacity}
                    strokeLinecap="round"
                  />
                );
              })}

              {sortedNodes.map((node) => {
                if (!visibleIds.has(node.id)) return null;
                const pt = pointById.get(node.id);
                if (!pt) return null;

                const isCenter = node.kind === 'center';
                const isSelected = selectedId === node.id;
                const isMatched = matchedIds.size > 0 && matchedIds.has(node.id);
                const dimmedBySearch = query.trim().length > 0 && !isMatched && !isCenter;
                const dimmedByFocus = litIds !== null && !litIds.has(node.id);
                const nodeOpacity = dimmedByFocus || dimmedBySearch ? 0.2 : 1;

                const meta = MASTERY_META[node.mastery_state];
                const fillColor = isCenter ? 'var(--primary)' : meta.fillColor;
                const radius = Math.max(3, node.r * pt.factor * (isSelected ? 1.25 : 1));
                const showPillLabel =
                  isCenter || node.hub || isSelected || hoverId === node.id || isMatched;

                return (
                  <g
                    key={node.id}
                    data-node-id={node.id}
                    tabIndex={0}
                    role="button"
                    aria-label={`${node.label}, ${meta.shortLabel}`}
                    onMouseEnter={() => setHoverId(node.id)}
                    onMouseLeave={() => setHoverId((cur) => (cur === node.id ? null : cur))}
                    onKeyDown={(e) => handleNodeKeyDown(e, node.id)}
                    style={{ opacity: nodeOpacity, cursor: 'pointer' }}
                    className="outline-none"
                  >
                    <circle
                      cx={pt.sx}
                      cy={pt.sy}
                      r={Math.max(20, radius + 12)}
                      fill="transparent"
                    />
                    {(isSelected || isMatched) && (
                      <circle
                        cx={pt.sx}
                        cy={pt.sy}
                        r={radius + 5}
                        fill="none"
                        stroke={isSelected ? 'var(--learner-coral)' : 'var(--foreground)'}
                        strokeWidth={2}
                      />
                    )}
                    <circle
                      cx={pt.sx}
                      cy={pt.sy}
                      r={radius}
                      fill={fillColor}
                      stroke="var(--card)"
                      strokeWidth={node.hub || isCenter ? 2.5 : 1.5}
                    />
                    {showPillLabel && (
                      <g transform={`translate(${pt.sx}, ${pt.sy + radius + 15})`}>
                        <rect
                          x={-Math.min(92, Math.max(34, node.short_label.length * 3.8 + 14))}
                          y={-11}
                          width={Math.min(184, Math.max(68, node.short_label.length * 7.6 + 28))}
                          height={21}
                          rx={10.5}
                          fill={isCenter ? 'var(--primary)' : 'var(--card)'}
                          stroke={isCenter ? 'var(--primary)' : 'var(--border)'}
                          strokeWidth={1}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          y={-0.5}
                          fill={isCenter ? 'var(--primary-foreground)' : 'var(--foreground)'}
                          fontSize={11}
                          fontWeight={isCenter || node.hub ? 600 : 500}
                        >
                          {node.short_label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          <div className="pointer-events-none absolute bottom-3 left-3 hidden flex-wrap items-center gap-3 rounded-xl border border-border/80 bg-card/90 px-3 py-1.5 text-[11px] text-muted-foreground shadow-2xs backdrop-blur-xs sm:flex">
            {MASTERY_STATES_ORDER.map((stateKey) => (
              <span key={stateKey} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full"
                  style={{ background: MASTERY_META[stateKey].fillColor }}
                />
                <span>{MASTERY_META[stateKey].shortLabel}</span>
              </span>
            ))}
          </div>

          <div className="absolute right-3 bottom-3 flex flex-col gap-1.5 rounded-2xl border border-border/80 bg-card/95 p-1 shadow-xs backdrop-blur-xs">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Phóng to bản đồ"
              onClick={() => zoomBy(1.18)}
            >
              <IconPlus stroke={1.75} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Thu nhỏ bản đồ"
              onClick={() => zoomBy(0.84)}
            >
              <IconMinus stroke={1.75} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Đặt lại góc nhìn"
              onClick={resetCamera}
            >
              <IconRotate2 stroke={1.75} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <aside className="w-full shrink-0 lg:w-[276px]">
          {selectedNode ? (
            <>
              <div className="hidden lg:block">{renderInspector(selectedNode)}</div>
              <div className="lg:hidden">{renderFilterPanel()}</div>
            </>
          ) : (
            renderFilterPanel()
          )}
        </aside>
      </div>

      <Sheet
        open={mobileSheetOpen && selectedNode !== null}
        onOpenChange={(open) => {
          setMobileSheetOpen(open);
          if (!open) setSelectedId(null);
        }}
      >
        <SheetContent
          side="right"
          workspaceShell={role === 'student' ? 'learner' : 'teacher'}
          className="overflow-y-auto p-5"
        >
          <SheetHeader className="px-0 pt-0">
            <SheetTitle>Chi tiết tri thức</SheetTitle>
          </SheetHeader>
          <div className="mt-4">{selectedNode && renderInspector(selectedNode)}</div>
        </SheetContent>
      </Sheet>

      <p aria-live="polite" className="sr-only">
        {selectedNode
          ? `Đã chọn ${selectedNode.label}, trạng thái ${MASTERY_META[selectedNode.mastery_state].label}, ${neighbours.get(selectedNode.id)?.size ?? 0} liên kết`
          : ''}
      </p>
    </Card>
  );
}
