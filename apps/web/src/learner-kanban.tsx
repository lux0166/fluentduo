import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { IconArrowRight, IconInfoCircle } from '@tabler/icons-react';
import { ApiError, request, useAction, useLoad } from './api';
import type { Enrollment } from './api';
import { useMotion } from './motion';
import { Alert, AlertDescription, AlertTitle } from './components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './components/ui/alert-dialog';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Skeleton } from './components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs';
import { KanbanCardItem, type KanbanCardActions } from './components/kanban/kanban-card';
import { KanbanCardDialog } from './components/kanban/kanban-card-dialog';
import { KanbanCardSheet } from './components/kanban/kanban-card-sheet';
import { KanbanColumn } from './components/kanban/kanban-column';
import { KanbanSwimlanes } from './components/kanban/kanban-swimlanes';
import { KanbanToolbar } from './components/kanban/kanban-toolbar';
import type {
  CreateKanbanCardPayload,
  KanbanBoardData,
  KanbanCard,
  KanbanSubtask,
  MoveKanbanCardResponse,
  UpdateKanbanCardPayload,
} from './components/kanban/kanban-types';
import {
  COLUMN_META,
  KANBAN_COLUMNS,
  KANBAN_ORIGINS,
  filterAndSortKanbanCards,
  groupCardsByColumn,
  groupCardsByOrigin,
  readKanbanPrefs,
  soloOriginVisibility,
  toggleOriginVisibility,
  writeKanbanPrefs,
  type KanbanColumnStatus,
  type KanbanOrigin,
  type KanbanPrefs,
  type KanbanSkill,
  type KanbanSortMode,
  type KanbanViewMode,
} from './components/kanban/kanban-utils';
import { Empty, LoadState, Notice } from './ui';

const DESKTOP_QUERY = '(min-width: 768px)';

function useIsDesktop() {
  const [desktop, setDesktop] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia(DESKTOP_QUERY).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    const sync = () => setDesktop(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  return desktop;
}

function summarizeBoard(cards: readonly KanbanCard[]): KanbanBoardData['summary'] {
  let todo = 0;
  let in_progress = 0;
  let in_review = 0;
  let done = 0;
  let archived = 0;
  for (const card of cards) {
    if (card.archived_at) {
      archived += 1;
      continue;
    }
    if (card.column_status === 'todo') todo += 1;
    else if (card.column_status === 'in_progress') in_progress += 1;
    else if (card.column_status === 'in_review') in_review += 1;
    else if (card.column_status === 'done') done += 1;
  }
  return {
    total: todo + in_progress + in_review + done,
    todo,
    in_progress,
    in_review,
    done,
    archived,
  };
}

function applyAffectedPositions(
  cards: readonly KanbanCard[],
  updatedCard: KanbanCard,
  affectedPositions: readonly { id: string; position: number }[],
): KanbanCard[] {
  const posMap = new Map(affectedPositions.map((entry) => [entry.id, entry.position]));
  return cards.map((card) => {
    if (card.id === updatedCard.id) return updatedCard;
    const nextPos = posMap.get(card.id);
    return nextPos !== undefined ? { ...card, position: nextPos } : card;
  });
}

function KanbanLoadingSkeleton() {
  return (
    <div className="flex flex-col gap-3" role="status" aria-label="Đang tải bảng học">
      <Skeleton className="h-16 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {KANBAN_COLUMNS.map((col) => (
          <div key={col} className="flex flex-col gap-2.5 rounded-xl bg-muted/45 p-2.5">
            <Skeleton className="h-6 w-28" />
            <Skeleton className="h-28 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function LearnerKanban({ enrollment }: { enrollment: Enrollment }) {
  const [params, setParams] = useSearchParams();
  const isDesktop = useIsDesktop();
  const { reduced } = useMotion();
  const action = useAction();

  const [prefs, setPrefs] = useState<KanbanPrefs>(() => readKanbanPrefs(enrollment.id));
  const [query, setQuery] = useState('');
  const [skill, setSkill] = useState<KanbanSkill | 'all'>('all');
  const [sort, setSort] = useState<KanbanSortMode>('position');
  const [showArchived, setShowArchived] = useState(false);
  const [mobileColumn, setMobileColumn] = useState<KanbanColumnStatus>('todo');

  const [boardOverride, setBoardOverride] = useState<{
    enrollmentId: string;
    data: KanbanBoardData;
  }>();
  const [announcement, setAnnouncement] = useState('');
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [overColumn, setOverColumn] = useState<KanbanColumnStatus | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<KanbanCard | undefined>(undefined);
  const [createInitialColumn, setCreateInitialColumn] = useState<KanbanColumnStatus>('todo');
  const [pendingDeleteCard, setPendingDeleteCard] = useState<KanbanCard | null>(null);

  useEffect(() => {
    setPrefs(readKanbanPrefs(enrollment.id));
  }, [enrollment.id]);

  const boardLoad = useLoad(
    JSON.stringify(['student:kanban', enrollment.id, showArchived]),
    (signal) =>
      request<KanbanBoardData>(
        '/enrollments/' +
          encodeURIComponent(enrollment.id) +
          '/kanban?include_archived=' +
          (showArchived ? 'true' : 'false'),
        { signal },
      ),
    { retainOnReload: true },
  );

  useEffect(() => {
    if (boardLoad.result.state === 'ready') {
      setBoardOverride({ enrollmentId: enrollment.id, data: boardLoad.result.data });
    }
  }, [enrollment.id, boardLoad.result]);

  const board =
    boardOverride?.enrollmentId === enrollment.id
      ? boardOverride.data
      : boardLoad.result.state === 'ready'
        ? boardLoad.result.data
        : undefined;

  const selectedCardId = params.get('the') ?? undefined;
  const selectedCard = useMemo(
    () => (selectedCardId ? board?.cards.find((card) => card.id === selectedCardId) : undefined),
    [board, selectedCardId],
  );
  const detailSheetOpen = Boolean(selectedCardId && selectedCard);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function updatePrefs(updater: (prev: KanbanPrefs) => KanbanPrefs) {
    setPrefs((prev) => {
      const next = updater(prev);
      writeKanbanPrefs(enrollment.id, next);
      return next;
    });
  }

  function setSelectedCardParam(cardId?: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (cardId) next.set('the', cardId);
        else next.delete('the');
        return next;
      },
      { replace: true },
    );
  }

  function updateBoardCards(updater: (cards: readonly KanbanCard[]) => KanbanCard[]) {
    setBoardOverride((prev) => {
      const base =
        prev?.enrollmentId === enrollment.id
          ? prev.data
          : boardLoad.result.state === 'ready'
            ? boardLoad.result.data
            : undefined;
      if (!base) return prev;
      const nextCards = updater(base.cards);
      return {
        enrollmentId: enrollment.id,
        data: {
          ...base,
          cards: nextCards,
          summary: summarizeBoard(nextCards),
        },
      };
    });
  }

  async function handleMoveCard(
    card: KanbanCard,
    targetColumn: KanbanColumnStatus,
    prevCardId?: string | null,
    nextCardId?: string | null,
  ) {
    if (!board || !board.can_edit || card.archived_at) return;
    if (!card.allowed_target_columns.includes(targetColumn)) {
      await action.run(async () => {
        throw new ApiError('KANBAN_MOVE_RESTRICTED', 409);
      });
      return;
    }

    const snapshot = board;
    const targetSiblings = filterAndSortKanbanCards(board.cards, {
      includeArchived: false,
      sort: 'position',
    }).filter((item) => item.column_status === targetColumn && item.id !== card.id);
    const resolvedPrevId =
      prevCardId !== undefined
        ? prevCardId
        : (targetSiblings[targetSiblings.length - 1]?.id ?? null);
    const resolvedNextId = nextCardId !== undefined ? nextCardId : null;

    const optimisticPosition = (() => {
      const prevPos = resolvedPrevId
        ? (targetSiblings.find((item) => item.id === resolvedPrevId)?.position ?? 0)
        : 0;
      const nextPos = resolvedNextId
        ? targetSiblings.find((item) => item.id === resolvedNextId)?.position
        : undefined;
      if (nextPos !== undefined) return Math.floor((prevPos + nextPos) / 2);
      return resolvedPrevId ? prevPos + 1024 : 1024;
    })();

    updateBoardCards((cards) =>
      cards.map((item) =>
        item.id === card.id
          ? { ...item, column_status: targetColumn, position: optimisticPosition }
          : item,
      ),
    );
    setAnnouncement(`Đã chuyển "${card.title}" sang ${COLUMN_META[targetColumn].label}.`);

    await action.run(async () => {
      try {
        const res = await action.send<MoveKanbanCardResponse>(
          `/kanban/cards/${encodeURIComponent(card.id)}/move`,
          {
            method: 'POST',
            body: {
              column_status: targetColumn,
              prev_card_id: resolvedPrevId,
              next_card_id: resolvedNextId,
              version: card.version,
            },
          },
        );
        updateBoardCards((cards) =>
          applyAffectedPositions(cards, res.card, res.affected_positions),
        );
      } catch (err) {
        setBoardOverride({ enrollmentId: enrollment.id, data: snapshot });
        setAnnouncement(`Không thể chuyển "${card.title}". Đã hoàn tác.`);
        throw err;
      }
    });
  }

  async function handleCreateCard(payload: CreateKanbanCardPayload) {
    await action.run(async () => {
      const created = await action.send<KanbanCard>(
        `/enrollments/${encodeURIComponent(enrollment.id)}/kanban/cards`,
        { method: 'POST', body: payload },
        true,
      );
      updateBoardCards((cards) => [...cards, created]);
      setDialogOpen(false);
      setEditingCard(undefined);
      setAnnouncement(`Đã thêm thẻ "${created.title}".`);
    });
  }

  async function handleUpdateCard(
    card: KanbanCard,
    payload: Omit<UpdateKanbanCardPayload, 'version'>,
  ) {
    await action.run(async () => {
      const updated = await action.send<KanbanCard>(
        `/kanban/cards/${encodeURIComponent(card.id)}`,
        {
          method: 'PATCH',
          body: { ...payload, version: card.version },
        },
      );
      updateBoardCards((cards) => cards.map((item) => (item.id === updated.id ? updated : item)));
      setDialogOpen(false);
      setEditingCard(undefined);
    });
  }

  async function handleDismissAiCard(card: KanbanCard) {
    await action.run(async () => {
      await action.send<KanbanCard>(`/kanban/cards/${encodeURIComponent(card.id)}`, {
        method: 'PATCH',
        body: { dismissed: true, version: card.version },
      });
      updateBoardCards((cards) => cards.filter((item) => item.id !== card.id));
      if (selectedCardId === card.id) setSelectedCardParam(undefined);
      setAnnouncement(`Đã ẩn gợi ý "${card.title}".`);
    });
  }

  async function handleArchiveCard(card: KanbanCard) {
    await action.run(async () => {
      const updated = await action.send<KanbanCard>(
        `/kanban/cards/${encodeURIComponent(card.id)}/archive`,
        { method: 'POST', body: { version: card.version } },
      );
      updateBoardCards((cards) =>
        showArchived
          ? cards.map((item) => (item.id === updated.id ? updated : item))
          : cards.filter((item) => item.id !== card.id),
      );
      if (!showArchived && selectedCardId === card.id) setSelectedCardParam(undefined);
      setAnnouncement(`Đã lưu trữ "${card.title}".`);
    });
  }

  async function handleRestoreCard(card: KanbanCard) {
    await action.run(async () => {
      const updated = await action.send<KanbanCard>(
        `/kanban/cards/${encodeURIComponent(card.id)}/restore`,
        { method: 'POST', body: { version: card.version } },
      );
      updateBoardCards((cards) => cards.map((item) => (item.id === updated.id ? updated : item)));
      setAnnouncement(`Đã khôi phục "${card.title}".`);
    });
  }

  async function handleDeleteCard(card: KanbanCard) {
    await action.run(async () => {
      await action.send<void>(`/kanban/cards/${encodeURIComponent(card.id)}`, {
        method: 'DELETE',
      });
      updateBoardCards((cards) => cards.filter((item) => item.id !== card.id));
      if (selectedCardId === card.id) setSelectedCardParam(undefined);
      setPendingDeleteCard(null);
      setAnnouncement(`Đã xóa thẻ "${card.title}".`);
    });
  }

  async function handleCreateSubtask(card: KanbanCard, title: string) {
    await action.run(async () => {
      const created = await action.send<KanbanSubtask>(
        `/kanban/cards/${encodeURIComponent(card.id)}/subtasks`,
        { method: 'POST', body: { title } },
      );
      updateBoardCards((cards) =>
        cards.map((item) => {
          if (item.id !== card.id) return item;
          const nextSubtasks = [...item.subtasks, created];
          return {
            ...item,
            subtasks: nextSubtasks,
            subtask_total_count: nextSubtasks.length,
            subtask_done_count: nextSubtasks.filter((s) => s.is_done).length,
          };
        }),
      );
    });
  }

  async function handleToggleSubtask(card: KanbanCard, subtask: KanbanSubtask, nextDone: boolean) {
    await action.run(async () => {
      const updated = await action.send<KanbanSubtask>(
        `/kanban/cards/${encodeURIComponent(card.id)}/subtasks/${encodeURIComponent(subtask.id)}`,
        { method: 'PATCH', body: { is_done: nextDone } },
      );
      updateBoardCards((cards) =>
        cards.map((item) => {
          if (item.id !== card.id) return item;
          const nextSubtasks = item.subtasks.map((s) => (s.id === updated.id ? updated : s));
          return {
            ...item,
            subtasks: nextSubtasks,
            subtask_total_count: nextSubtasks.length,
            subtask_done_count: nextSubtasks.filter((s) => s.is_done).length,
          };
        }),
      );
    });
  }

  async function handleDeleteSubtask(card: KanbanCard, subtask: KanbanSubtask) {
    await action.run(async () => {
      await action.send<void>(
        `/kanban/cards/${encodeURIComponent(card.id)}/subtasks/${encodeURIComponent(subtask.id)}`,
        { method: 'DELETE' },
      );
      updateBoardCards((cards) =>
        cards.map((item) => {
          if (item.id !== card.id) return item;
          const nextSubtasks = item.subtasks.filter((s) => s.id !== subtask.id);
          return {
            ...item,
            subtasks: nextSubtasks,
            subtask_total_count: nextSubtasks.length,
            subtask_done_count: nextSubtasks.filter((s) => s.is_done).length,
          };
        }),
      );
    });
  }

  async function handleSyncAi() {
    await action.run(async () => {
      const nextBoard = await action.send<KanbanBoardData>(
        `/enrollments/${encodeURIComponent(enrollment.id)}/kanban/sync-ai`,
        { method: 'POST' },
      );
      setBoardOverride({ enrollmentId: enrollment.id, data: nextBoard });
      setAnnouncement('Đã đồng bộ gợi ý AI vào bảng học.');
    });
  }

  function resolveColumnFromOverId(
    overId: string,
    cards: readonly KanbanCard[],
  ): KanbanColumnStatus | null {
    if (overId.startsWith('col:')) {
      const candidate = overId.slice(4);
      if ((KANBAN_COLUMNS as readonly string[]).includes(candidate)) {
        return candidate as KanbanColumnStatus;
      }
    }
    const overCard = cards.find((c) => c.id === overId);
    return overCard ? overCard.column_status : null;
  }

  function handleDragStart(event: DragStartEvent) {
    const id = String(event.active.id);
    setActiveCardId(id);
    const card = board?.cards.find((c) => c.id === id);
    setOverColumn(card?.column_status ?? null);
  }

  function handleDragOver(event: DragOverEvent) {
    if (!event.over || !board) {
      setOverColumn(null);
      return;
    }
    setOverColumn(resolveColumnFromOverId(String(event.over.id), board.cards));
  }

  function handleDragEnd(event: DragEndEvent) {
    const draggedId = String(event.active.id);
    const overId = event.over ? String(event.over.id) : null;
    setActiveCardId(null);
    setOverColumn(null);
    if (!overId || !board) return;

    const draggedCard = board.cards.find((c) => c.id === draggedId);
    if (!draggedCard) return;

    const targetColumn = resolveColumnFromOverId(overId, board.cards);
    if (!targetColumn) return;

    const columnCards = filterAndSortKanbanCards(board.cards, {
      includeArchived: false,
      sort: 'position',
    }).filter((c) => c.column_status === targetColumn && c.id !== draggedCard.id);

    let prevId: string | null = null;
    let nextId: string | null = null;
    if (overId.startsWith('col:')) {
      prevId = columnCards[columnCards.length - 1]?.id ?? null;
    } else {
      const overIdx = columnCards.findIndex((c) => c.id === overId);
      if (overIdx >= 0) {
        prevId = overIdx > 0 ? (columnCards[overIdx - 1]?.id ?? null) : null;
        nextId = columnCards[overIdx]?.id ?? null;
      } else {
        prevId = columnCards[columnCards.length - 1]?.id ?? null;
      }
    }

    const sameColumnUnmoved = draggedCard.column_status === targetColumn && draggedId === overId;
    if (sameColumnUnmoved) return;

    void handleMoveCard(draggedCard, targetColumn, prevId, nextId);
  }

  if (boardLoad.result.state === 'loading' && !board) {
    return <KanbanLoadingSkeleton />;
  }

  if (boardLoad.result.state === 'error' && !board) {
    return (
      <LoadState
        message={'Không tải được bảng học. ' + boardLoad.result.message}
        retry={boardLoad.reload}
      />
    );
  }

  if (!board) {
    return <KanbanLoadingSkeleton />;
  }

  const activeScopeCards = board.cards.filter((card) =>
    showArchived ? Boolean(card.archived_at) : !card.archived_at,
  );
  const originCountsMap = groupCardsByOrigin(activeScopeCards);
  const originCounts: Record<KanbanOrigin, number> = {
    roadmap: originCountsMap.roadmap.length,
    teacher: originCountsMap.teacher.length,
    ai: originCountsMap.ai.length,
    personal: originCountsMap.personal.length,
  };

  const visibleCards = filterAndSortKanbanCards(board.cards, {
    query,
    hiddenOrigins: prefs.hiddenOrigins,
    skill,
    archivedOnly: showArchived,
    sort,
  });

  const byColumn = groupCardsByColumn(visibleCards);
  const allHidden = prefs.hiddenOrigins.length === KANBAN_ORIGINS.length;
  const activeDragCard = activeCardId ? board.cards.find((c) => c.id === activeCardId) : undefined;

  const cardActions: KanbanCardActions = {
    canEdit: board.can_edit,
    onOpenDetail: (card) => setSelectedCardParam(card.id),
    onMoveCard: (card, targetColumn) => void handleMoveCard(card, targetColumn),
    onEditCard: (card) => {
      setEditingCard(card);
      setDialogOpen(true);
    },
    onDismissAiCard: (card) => void handleDismissAiCard(card),
    onArchiveCard: (card) => void handleArchiveCard(card),
    onRestoreCard: (card) => void handleRestoreCard(card),
    onRequestDeleteCard: (card) => setPendingDeleteCard(card),
    onToggleSubtask: (card, subtask, nextDone) => void handleToggleSubtask(card, subtask, nextDone),
  };

  const onboardingHref =
    board.onboarding_status === 'awaiting_diagnostic'
      ? `/student/lich-hoc?ho-so=${encodeURIComponent(enrollment.id)}`
      : `/student/lo-trinh?ho-so=${encodeURIComponent(enrollment.id)}`;

  return (
    <div className="flex flex-col gap-4">
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {action.error && <Notice error>{action.error}</Notice>}

      {!board.can_edit && (
        <Alert variant="info">
          <IconInfoCircle stroke={1.75} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <AlertTitle>Chế độ chỉ xem</AlertTitle>
            <AlertDescription>
              Bảng học này đang ở trạng thái chỉ đọc cho hồ sơ hiện tại.
            </AlertDescription>
          </div>
        </Alert>
      )}

      {!board.roadmap_ready && (
        <Alert variant="info">
          <IconInfoCircle stroke={1.75} aria-hidden="true" />
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
            <div>
              <AlertTitle>Chưa có thẻ Lộ trình</AlertTitle>
              <AlertDescription>
                {board.onboarding_status === 'awaiting_diagnostic'
                  ? 'Đặt và hoàn thành buổi đánh giá đầu vào để mở lộ trình tự động.'
                  : 'Khi giáo viên công bố lộ trình, các mục tiêu sẽ tự động xuất hiện tại đây.'}
              </AlertDescription>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link to={onboardingHref}>
                <span>
                  {board.onboarding_status === 'awaiting_diagnostic'
                    ? 'Đặt buổi đầu vào'
                    : 'Xem lộ trình'}
                </span>
                <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </Alert>
      )}

      <KanbanToolbar
        query={query}
        onQueryChange={setQuery}
        hiddenOrigins={prefs.hiddenOrigins}
        onToggleOrigin={(origin) =>
          updatePrefs((prev) => ({
            ...prev,
            hiddenOrigins: toggleOriginVisibility(prev.hiddenOrigins, origin),
          }))
        }
        onSoloOrigin={(origin) =>
          updatePrefs((prev) => ({
            ...prev,
            hiddenOrigins: soloOriginVisibility(origin),
          }))
        }
        onShowAllOrigins={() =>
          updatePrefs((prev) => ({
            ...prev,
            hiddenOrigins: [],
          }))
        }
        originCounts={originCounts}
        skill={skill}
        onSkillChange={setSkill}
        sort={sort}
        onSortChange={setSort}
        view={prefs.view}
        onViewChange={(view: KanbanViewMode) => updatePrefs((prev) => ({ ...prev, view }))}
        showArchived={showArchived}
        archivedCount={board.summary.archived}
        onToggleArchived={() => setShowArchived((prev) => !prev)}
        aiReady={board.ai_ready}
        aiSyncBusy={action.busy}
        onSyncAi={() => void handleSyncAi()}
        canEdit={board.can_edit}
        onCreateClick={() => {
          setEditingCard(undefined);
          setCreateInitialColumn('todo');
          setDialogOpen(true);
        }}
      />

      {allHidden ? (
        <Empty
          action={
            <Button
              type="button"
              variant="outline"
              onClick={() => updatePrefs((prev) => ({ ...prev, hiddenOrigins: [] }))}
            >
              Hiện tất cả nguồn thẻ
            </Button>
          }
        >
          Tất cả nguồn thẻ đang được ẩn. Bật lại ít nhất một nguồn để tiếp tục theo dõi.
        </Empty>
      ) : prefs.view === 'swimlanes' ? (
        <KanbanSwimlanes
          cards={visibleCards}
          hiddenOrigins={prefs.hiddenOrigins}
          selectedCardId={selectedCardId}
          actions={cardActions}
          onHideOrigin={(origin) =>
            updatePrefs((prev) => ({
              ...prev,
              hiddenOrigins: toggleOriginVisibility(prev.hiddenOrigins, origin),
            }))
          }
        />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={() => {
            setActiveCardId(null);
            setOverColumn(null);
          }}
        >
          {isDesktop ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {KANBAN_COLUMNS.map((col) => (
                <KanbanColumn
                  key={col}
                  column={col}
                  cards={byColumn[col]}
                  wipLimit={board.wip_limit}
                  canEdit={board.can_edit && !showArchived}
                  selectedCardId={selectedCardId}
                  isDropTarget={overColumn === col}
                  actions={cardActions}
                  onQuickAdd={(targetCol) => {
                    setEditingCard(undefined);
                    setCreateInitialColumn(targetCol);
                    setDialogOpen(true);
                  }}
                />
              ))}
            </div>
          ) : (
            <Tabs
              value={mobileColumn}
              onValueChange={(value) => setMobileColumn(value as KanbanColumnStatus)}
              className="flex flex-col gap-3"
            >
              <TabsList
                className="h-auto w-full flex-wrap justify-start rounded-2xl p-1"
                aria-label="Cột bảng học"
              >
                {KANBAN_COLUMNS.map((col) => (
                  <TabsTrigger key={col} value={col} className="flex-1">
                    <span>{COLUMN_META[col].label}</span>
                    <Badge variant="secondary" className="tabular-nums">
                      {byColumn[col].length}
                    </Badge>
                  </TabsTrigger>
                ))}
              </TabsList>
              {KANBAN_COLUMNS.map((col) => (
                <TabsContent key={col} value={col}>
                  <KanbanColumn
                    column={col}
                    cards={byColumn[col]}
                    wipLimit={board.wip_limit}
                    canEdit={board.can_edit && !showArchived}
                    selectedCardId={selectedCardId}
                    isDropTarget={overColumn === col}
                    actions={cardActions}
                    onQuickAdd={(targetCol) => {
                      setEditingCard(undefined);
                      setCreateInitialColumn(targetCol);
                      setDialogOpen(true);
                    }}
                  />
                </TabsContent>
              ))}
            </Tabs>
          )}

          <DragOverlay dropAnimation={reduced ? null : undefined}>
            {activeDragCard ? (
              <div className="w-72 max-w-[85vw]">
                <KanbanCardItem card={activeDragCard} actions={cardActions} isOverlay />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <KanbanCardDialog
        open={dialogOpen}
        onOpenChange={(nextOpen) => {
          setDialogOpen(nextOpen);
          if (!nextOpen) setEditingCard(undefined);
        }}
        editingCard={editingCard}
        initialColumn={createInitialColumn}
        planItems={board.plan_items}
        busy={action.busy}
        error={action.error}
        onCreate={handleCreateCard}
        onUpdate={handleUpdateCard}
      />

      <KanbanCardSheet
        card={selectedCard}
        open={detailSheetOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSelectedCardParam(undefined);
        }}
        canEdit={board.can_edit}
        planItems={board.plan_items}
        busy={action.busy}
        error={action.error}
        onMoveCard={async (card, targetCol) => handleMoveCard(card, targetCol)}
        onEditCard={(card) => {
          setEditingCard(card);
          setDialogOpen(true);
        }}
        onDismissAiCard={handleDismissAiCard}
        onArchiveCard={handleArchiveCard}
        onRestoreCard={handleRestoreCard}
        onDeleteCard={handleDeleteCard}
        onCreateSubtask={handleCreateSubtask}
        onToggleSubtask={handleToggleSubtask}
        onDeleteSubtask={handleDeleteSubtask}
      />

      <AlertDialog
        open={Boolean(pendingDeleteCard)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPendingDeleteCard(null);
        }}
      >
        <AlertDialogContent workspaceShell="learner">
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa thẻ học tập?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteCard
                ? `Thẻ “${pendingDeleteCard.title}” và toàn bộ việc nhỏ bên trong sẽ bị xóa vĩnh viễn.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pendingDeleteCard) void handleDeleteCard(pendingDeleteCard);
              }}
            >
              Xóa thẻ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
