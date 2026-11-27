import type { Input, Output } from '@/api';

export type KanbanBoardData = Output<'/api/v1/enrollments/{id}/kanban'>;
export type KanbanCard = KanbanBoardData['cards'][number];
export type KanbanSubtask = KanbanCard['subtasks'][number];
export type KanbanPlanOption = KanbanBoardData['plan_items'][number];

export type CreateKanbanCardPayload = Input<'/api/v1/enrollments/{id}/kanban/cards'>;
export type UpdateKanbanCardPayload = Input<'/api/v1/kanban/cards/{cardId}', 'patch'>;
export type MoveKanbanCardPayload = Input<'/api/v1/kanban/cards/{cardId}/move'>;
export type MoveKanbanCardResponse = Output<'/api/v1/kanban/cards/{cardId}/move', 'post'>;
