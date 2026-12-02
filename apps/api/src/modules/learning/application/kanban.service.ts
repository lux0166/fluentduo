import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { isAdminWithAnyPermission, requireRole } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { enrollmentFor } from '../../academics/academics.public';
import { AiSettingsService } from '../../ai/application/ai-settings.service';
import { KnowledgeGraphService } from '../../ai/application/knowledge-graph.service';
import {
  buildRecommendationsList,
  computeWeakestSkills,
  resolveAnalyticRubricVersion,
  resolvePracticeAccess,
} from '../../ai/domain/practice-policy';
import { AiProviderRegistry } from '../../ai/infrastructure/ai-provider';
import { appendAudit } from '../../audit/audit.public';
import { vietnamDate } from '../domain/adaptive-plan-policy';
import {
  DEFAULT_IN_PROGRESS_WIP_LIMIT,
  MAX_ACTIVE_AI_CARDS,
  MAX_ACTIVE_PERSONAL_CARDS,
  MAX_SUBTASKS_PER_CARD,
  POSITION_GAP,
  allowedTargetColumns,
  assertLearnerMoveAllowed,
  buildFsrsSourceRefId,
  buildKanbanCtaPath,
  computeSparsePosition,
  matchAiCardSessionStatus,
  planAdaptationCarryover,
  resolveEffectiveColumn,
  shouldMaterializeRoadmapCards,
} from '../domain/kanban-policy';
import type {
  AiBlockReason,
  KanbanColumnStatus,
  KanbanPriority,
  KanbanSourceRefType,
} from '../domain/kanban-policy';
import type { Skill } from '../domain/learning-policy';
import { KanbanRepository } from '../infrastructure/kanban.repository';
import type {
  AiPracticeSessionSummaryRow,
  AssignmentCardMeta,
  KanbanCardRow,
  KanbanEnrollmentContextRow,
  KanbanSubtaskRow,
  RoadmapItemMeta,
} from '../infrastructure/kanban.repository';
import type {
  CreateKanbanCardInput,
  CreateKanbanSubtaskInput,
  KanbanBoardView,
  KanbanCardView,
  KanbanSubtaskView,
  MoveKanbanCardInput,
  MoveKanbanCardView,
  UpdateKanbanCardInput,
  UpdateKanbanSubtaskInput,
} from '../presentation/kanban.contract';

@Injectable()
export class KanbanService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(KanbanRepository) private readonly repo: KanbanRepository,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional() @Inject(AiProviderRegistry) private readonly providers?: AiProviderRegistry,
    @Optional()
    @Inject(KnowledgeGraphService)
    private readonly knowledgeGraph?: KnowledgeGraphService,
    @Optional()
    @Inject(AiSettingsService)
    private readonly settings?: AiSettingsService,
  ) {}

  private isAiEnabled(): boolean {
    if (this.settings) {
      const cfg = this.settings.getEffectiveSync();
      return cfg.ai_enabled && cfg.execution_mode !== 'disabled';
    }
    if (this.providers) return this.providers.isEnabled();
    if (this.config) {
      return this.config.env.AI_ENABLED && this.config.env.AI_EXECUTION_MODE !== 'disabled';
    }
    return false;
  }

  private aiConsentDefaultAllowed(): boolean {
    if (this.settings) {
      return this.settings.getEffectiveSync().consent_default === 'allowed';
    }
    return (this.config?.env.AI_CONSENT_DEFAULT ?? 'allowed') === 'allowed';
  }

  private async resolveAiRuntime(): Promise<{
    aiEnabled: boolean;
    consentDefaultAllowed: boolean;
  }> {
    if (this.settings) {
      const cfg = await this.settings.getEffective();
      return {
        aiEnabled: cfg.ai_enabled && cfg.execution_mode !== 'disabled',
        consentDefaultAllowed: cfg.consent_default === 'allowed',
      };
    }
    return {
      aiEnabled: this.isAiEnabled(),
      consentDefaultAllowed: this.aiConsentDefaultAllowed(),
    };
  }

  private resolveAiAvailability(
    enrollmentStatus: 'active' | 'paused' | 'closed',
    aiConsentAllowed: boolean,
    aiEnabled = this.isAiEnabled(),
  ): { ai_ready: boolean; ai_block_reason: AiBlockReason | null } {
    if (enrollmentStatus === 'closed') {
      return { ai_ready: false, ai_block_reason: 'enrollment_closed' };
    }
    if (enrollmentStatus === 'paused') {
      return { ai_ready: false, ai_block_reason: 'enrollment_paused' };
    }
    if (!aiEnabled) {
      return { ai_ready: false, ai_block_reason: 'ai_disabled' };
    }
    if (!aiConsentAllowed) {
      return { ai_ready: false, ai_block_reason: 'consent_required' };
    }
    return { ai_ready: true, ai_block_reason: null };
  }

  private async hydrateCards(
    sql: SqlClient,
    enrollment: KanbanEnrollmentContextRow,
    rows: readonly KanbanCardRow[],
    canEdit: boolean,
    now: Date,
  ): Promise<KanbanCardView[]> {
    if (!rows.length) return [];

    const cardIds = rows.map((row) => row.id);
    const roadmapItemIds = rows
      .filter((row) => row.origin === 'roadmap' && row.source_ref_id)
      .map((row) => row.source_ref_id)
      .filter((value): value is string => value !== null);
    const assignmentIds = rows
      .filter((row) => row.origin === 'teacher' && row.source_ref_id)
      .map((row) => row.source_ref_id)
      .filter((value): value is string => value !== null);
    const hasAiRecCards = rows.some(
      (row) => row.origin === 'ai' && row.source_ref_type === 'ai_recommendation',
    );
    const hasFsrsCard = rows.some(
      (row) => row.origin === 'ai' && row.source_ref_type === 'fsrs_due',
    );

    const [subtasksMap, roadmapMetaMap, assignmentMetaMap, aiSessions, dueReviewCount] =
      await Promise.all([
        this.repo.listSubtasksForCards(sql, cardIds),
        this.repo.loadRoadmapItemMeta(sql, roadmapItemIds),
        this.repo.loadAssignmentCardMeta(sql, assignmentIds, now),
        hasAiRecCards
          ? this.repo.listAiSessionsForEnrollment(sql, enrollment.id, now)
          : Promise.resolve<AiPracticeSessionSummaryRow[]>([]),
        hasFsrsCard
          ? this.repo.countDueReviewCards(sql, enrollment.id, enrollment.student_id, now)
          : Promise.resolve<number | null>(null),
      ]);

    return rows.map((row) =>
      this.buildCardView(row, enrollment, {
        subtasks: subtasksMap.get(row.id) ?? [],
        roadmapMeta:
          row.origin === 'roadmap' && row.source_ref_id
            ? (roadmapMetaMap.get(row.source_ref_id) ?? null)
            : null,
        assignmentMeta:
          row.origin === 'teacher' && row.source_ref_id
            ? (assignmentMetaMap.get(row.source_ref_id) ?? null)
            : null,
        aiSessions,
        dueReviewCount:
          row.origin === 'ai' && row.source_ref_type === 'fsrs_due' ? dueReviewCount : null,
        canEdit,
      }),
    );
  }

  private buildCardView(
    row: KanbanCardRow,
    enrollment: KanbanEnrollmentContextRow,
    deps: {
      subtasks: readonly KanbanSubtaskRow[];
      roadmapMeta: RoadmapItemMeta | null;
      assignmentMeta: AssignmentCardMeta | null;
      aiSessions: readonly AiPracticeSessionSummaryRow[];
      dueReviewCount: number | null;
      canEdit: boolean;
    },
  ): KanbanCardView {
    const stageStatus = deps.roadmapMeta?.stage_status ?? null;
    const submissionState = deps.assignmentMeta?.submission_state ?? null;
    const aiSessionStatus =
      row.origin === 'ai'
        ? matchAiCardSessionStatus(
            {
              sourceRefType: row.source_ref_type,
              sourceRefId: row.source_ref_id,
              skill: row.skill,
              createdAt: row.created_at,
            },
            deps.aiSessions,
          )
        : null;

    const effectiveColumn = resolveEffectiveColumn({
      origin: row.origin,
      storedColumn: row.column_status,
      stageStatus,
      submissionState,
      aiSessionStatus,
    });

    const allowedTargets =
      deps.canEdit && row.archived_at === null && row.dismissed_at === null
        ? allowedTargetColumns({
            enrollmentStatus: enrollment.status,
            origin: row.origin,
            stageStatus,
            submissionState,
          })
        : [];

    const subtasks: KanbanSubtaskView[] = deps.subtasks.map((st) => ({ ...st }));
    const doneCount = subtasks.filter((st) => st.is_done).length;

    return {
      id: row.id,
      enrollment_id: row.enrollment_id,
      student_id: row.student_id,
      origin: row.origin,
      source_ref_type: row.source_ref_type,
      source_ref_id: row.source_ref_id,
      column_status: effectiveColumn,
      stored_column_status: row.column_status,
      position: row.position,
      title: row.title,
      notes: row.notes,
      skill: row.skill,
      priority: row.priority,
      due_date: row.due_date,
      linked_plan_item_id: row.linked_plan_item_id,
      archived_at: row.archived_at,
      dismissed_at: row.dismissed_at,
      version: row.version,
      created_at: row.created_at,
      updated_at: row.updated_at,
      allowed_target_columns: allowedTargets,
      cta_path: buildKanbanCtaPath({
        enrollmentId: row.enrollment_id,
        origin: row.origin,
        sourceRefType: row.source_ref_type,
        sourceRefId: row.source_ref_id,
        skill: row.skill,
        title: row.title,
        linkedPlanItemId: row.linked_plan_item_id,
      }),
      stage_status: stageStatus,
      evidence_count: deps.roadmapMeta ? deps.roadmapMeta.evidence_count : null,
      min_evidence_count: deps.roadmapMeta?.min_evidence_count ?? null,
      submission_state: submissionState,
      assignment_score: deps.assignmentMeta?.score ?? null,
      ai_session_status: aiSessionStatus,
      due_review_count: deps.dueReviewCount,
      subtask_done_count: doneCount,
      subtask_total_count: subtasks.length,
      subtasks,
    };
  }

  private async loadBoardView(
    sql: SqlClient,
    actor: Actor,
    enrollmentId: string,
    includeArchived: boolean,
    aiRuntime?: { aiEnabled: boolean; consentDefaultAllowed: boolean },
  ): Promise<KanbanBoardView> {
    const runtime = aiRuntime ?? (await this.resolveAiRuntime());
    const enrollment = required(await this.repo.findEnrollmentContext(sql, enrollmentId));
    const isStudentOwner = actor.roles.includes('student') && actor.id === enrollment.student_id;
    const canEdit = isStudentOwner && enrollment.status !== 'closed';
    const now = this.clock.now();
    const consentDefaultAllowed = this.settings
      ? (await this.settings.resolveConsentDefault(sql)) === 'allowed'
      : runtime.consentDefaultAllowed;

    const [rows, archivedCount, planContext, aiConsentAllowed] = await Promise.all([
      this.repo.listCardsForEnrollment(sql, enrollmentId, includeArchived),
      this.repo.countArchivedCards(sql, enrollmentId),
      this.repo.findPublishedPlanContext(sql, enrollmentId),
      this.repo.findAiConsentAllowed(sql, enrollmentId, consentDefaultAllowed),
    ]);

    const cards = await this.hydrateCards(sql, enrollment, rows, canEdit, now);
    const activeCards = cards.filter((card) => card.archived_at === null);

    let todo = 0;
    let inProgress = 0;
    let inReview = 0;
    let done = 0;
    for (const card of activeCards) {
      if (card.column_status === 'todo') todo++;
      else if (card.column_status === 'in_progress') inProgress++;
      else if (card.column_status === 'in_review') inReview++;
      else done++;
    }

    const aiTimestamps = cards
      .filter((card) => card.origin === 'ai')
      .map((card) => card.updated_at)
      .sort((a, b) => Date.parse(b) - Date.parse(a));

    const roadmapReady = shouldMaterializeRoadmapCards({
      onboardingPolicy: enrollment.onboarding_policy_snapshot,
      onboardingStatus: enrollment.onboarding_status,
      hasPublishedPlan: Boolean(planContext),
    });

    const { ai_ready, ai_block_reason } = this.resolveAiAvailability(
      enrollment.status,
      aiConsentAllowed,
      runtime.aiEnabled,
    );

    return {
      enrollment_id: enrollment.id,
      enrollment_status: enrollment.status,
      onboarding_policy: enrollment.onboarding_policy_snapshot,
      onboarding_status: enrollment.onboarding_status,
      can_edit: canEdit,
      roadmap_ready: roadmapReady,
      ai_ready,
      ai_block_reason,
      wip_limit: DEFAULT_IN_PROGRESS_WIP_LIMIT,
      published_plan: planContext
        ? { id: planContext.id, revision: planContext.revision, goal: planContext.goal }
        : null,
      plan_items: planContext
        ? planContext.items.map((item) => ({
            id: item.id,
            sequence_no: item.sequence_no,
            skill: item.skill,
            objective: item.objective,
          }))
        : [],
      cards,
      summary: {
        total: activeCards.length,
        todo,
        in_progress: inProgress,
        in_review: inReview,
        done,
        archived: archivedCount,
      },
      last_ai_synced_at: aiTimestamps[0] ?? null,
    };
  }

  async getBoard(
    actor: Actor,
    enrollmentId: string,
    includeArchived = false,
  ): Promise<KanbanBoardView> {
    if (
      !isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') &&
      !actor.roles.includes('student') &&
      !actor.roles.includes('teacher')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const aiRuntime = await this.resolveAiRuntime();
    const initial = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const authEnrollment = await enrollmentFor(tx, actor, enrollmentId, 'academics_read', false);
      const isStudentOwner =
        actor.roles.includes('student') && authEnrollment.student_id === actor.id;
      if (isStudentOwner) {
        const [enrollment, planContext, existingRoadmapSourceIds, missingAssignmentIds] =
          await Promise.all([
            this.repo.findEnrollmentContext(tx, enrollmentId),
            this.repo.findPublishedPlanContext(tx, enrollmentId),
            this.repo.listRoadmapSourceIdsForEnrollment(tx, enrollmentId),
            this.repo.findMissingAssignmentIdsForBackfill(tx, enrollmentId),
          ]);
        const roadmapReady =
          enrollment !== null &&
          shouldMaterializeRoadmapCards({
            onboardingPolicy: enrollment.onboarding_policy_snapshot,
            onboardingStatus: enrollment.onboarding_status,
            hasPublishedPlan: Boolean(planContext),
          });
        const existingRoadmapSet = new Set(existingRoadmapSourceIds);
        const hasMissingRoadmap =
          roadmapReady &&
          Boolean(planContext?.items.some((item) => !existingRoadmapSet.has(item.id)));
        if (hasMissingRoadmap || missingAssignmentIds.length > 0) {
          return {
            needsBackfill: true as const,
            hasMissingRoadmap,
            missingAssignmentIds,
          };
        }
      }
      return {
        needsBackfill: false as const,
        board: await this.loadBoardView(tx, actor, enrollmentId, includeArchived, aiRuntime),
      };
    });

    if (!initial.needsBackfill) {
      return initial.board;
    }

    return this.db.transaction(async (tx) => {
      await enrollmentFor(tx, actor, enrollmentId, 'read', true);
      if (initial.hasMissingRoadmap) {
        await this.syncEnrollmentRoadmap(tx, enrollmentId);
      }
      for (const assignmentId of initial.missingAssignmentIds) {
        await this.syncEnrollmentAssignment(tx, enrollmentId, assignmentId);
      }
      return this.loadBoardView(tx, actor, enrollmentId, includeArchived, aiRuntime);
    });
  }

  async createCard(
    actor: Actor,
    enrollmentId: string,
    input: CreateKanbanCardInput,
    key: unknown,
  ): Promise<{ status: number; body: KanbanCardView }> {
    requireRole(actor, 'student');
    const result = await this.idem.execute(
      actor,
      `POST /enrollments/${enrollmentId}/kanban/cards`,
      key,
      input,
      async (tx) => {
        const authEnrollment = await enrollmentFor(tx, actor, enrollmentId, 'read', true);
        if (authEnrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const enrollment = required(await this.repo.findEnrollmentContext(tx, enrollmentId));
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }
        const activePersonal = await this.repo.countActiveCardsByOrigin(
          tx,
          enrollmentId,
          'personal',
        );
        if (activePersonal >= MAX_ACTIVE_PERSONAL_CARDS) {
          throw new AppError(409, 'KANBAN_LIMIT_REACHED');
        }
        if (input.linked_plan_item_id) {
          const validGoal = await this.repo.isPublishedPlanItemInEnrollment(
            tx,
            enrollmentId,
            input.linked_plan_item_id,
          );
          if (!validGoal) {
            throw new AppError(422, 'INVALID_GOAL_SOURCE');
          }
        }
        const maxPos = await this.repo.maxColumnPosition(tx, enrollmentId, input.column_status);
        const position = (maxPos ?? 0) + POSITION_GAP;
        const now = this.clock.now();
        const cardId = required(
          await this.repo.insertCard(tx, {
            enrollment_id: enrollmentId,
            student_id: enrollment.student_id,
            origin: 'personal',
            source_ref_type: null,
            source_ref_id: null,
            column_status: input.column_status,
            position,
            title: input.title,
            notes: input.notes,
            skill: input.skill,
            priority: input.priority,
            due_date: input.due_date,
            linked_plan_item_id: input.linked_plan_item_id,
            now,
          }),
        );
        await appendAudit(
          tx,
          actor,
          'learning_kanban_card.created',
          'learning_kanban_card',
          cardId,
          {
            source_kind: 'personal',
            status: input.column_status,
            version: 1,
          },
        );
        const created = required(await this.repo.findCard(tx, cardId));
        const [hydrated] = await this.hydrateCards(tx, enrollment, [created], true, now);
        return { status: 201, body: required(hydrated) };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const authEnrollment = await enrollmentFor(
          tx,
          actor,
          enrollmentId,
          'academics_read',
          false,
        );
        if (authEnrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
    return { status: result.status, body: result.body as KanbanCardView };
  }

  private async lockOwnedCard(
    sql: SqlClient,
    actor: Actor,
    cardId: string,
  ): Promise<{ card: KanbanCardRow; enrollment: KanbanEnrollmentContextRow }> {
    requireRole(actor, 'student');
    const prior = required(await this.repo.findCard(sql, cardId));
    const authEnrollment = await enrollmentFor(sql, actor, prior.enrollment_id, 'read', true);
    if (authEnrollment.student_id !== actor.id) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const enrollment = required(await this.repo.findEnrollmentContext(sql, prior.enrollment_id));
    const card = required(await this.repo.findCard(sql, cardId, true));
    if (enrollment.status === 'closed') {
      throw new AppError(409, 'ENROLLMENT_CLOSED');
    }
    return { card, enrollment };
  }

  async updateCard(
    actor: Actor,
    cardId: string,
    input: UpdateKanbanCardInput,
  ): Promise<KanbanCardView> {
    return this.db.transaction(async (tx) => {
      const { card, enrollment } = await this.lockOwnedCard(tx, actor, cardId);
      checkVersion(card.version, input.version);

      if (enrollment.status === 'paused' && card.origin !== 'personal') {
        throw new AppError(409, 'KANBAN_MOVE_RESTRICTED');
      }

      if (card.origin !== 'personal') {
        if (
          input.title !== undefined ||
          input.skill !== undefined ||
          input.due_date !== undefined ||
          input.linked_plan_item_id !== undefined
        ) {
          throw new AppError(409, 'KANBAN_ORIGIN_IMMUTABLE');
        }
      }

      if (input.dismissed !== undefined && card.origin !== 'ai') {
        throw new AppError(409, 'KANBAN_ORIGIN_IMMUTABLE');
      }

      if (input.linked_plan_item_id) {
        const validGoal = await this.repo.isPublishedPlanItemInEnrollment(
          tx,
          enrollment.id,
          input.linked_plan_item_id,
        );
        if (!validGoal) {
          throw new AppError(422, 'INVALID_GOAL_SOURCE');
        }
      }

      const now = this.clock.now();
      let nextDismissedAt: Date | null | undefined;
      if (input.dismissed === true) {
        nextDismissedAt = now;
      } else if (input.dismissed === false) {
        if (card.dismissed_at !== null && card.archived_at === null) {
          const activeAi = await this.repo.countActiveCardsByOrigin(tx, enrollment.id, 'ai');
          if (activeAi >= MAX_ACTIVE_AI_CARDS) {
            throw new AppError(409, 'KANBAN_LIMIT_REACHED');
          }
        }
        nextDismissedAt = null;
      }

      await this.repo.updateCardFields(tx, card.id, {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.skill !== undefined ? { skill: input.skill } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.due_date !== undefined ? { due_date: input.due_date } : {}),
        ...(input.linked_plan_item_id !== undefined
          ? { linked_plan_item_id: input.linked_plan_item_id }
          : {}),
        ...(nextDismissedAt !== undefined ? { dismissed_at: nextDismissedAt } : {}),
        now,
      });

      await appendAudit(
        tx,
        actor,
        'learning_kanban_card.updated',
        'learning_kanban_card',
        card.id,
        {
          source_kind: card.origin,
          previous_version: card.version,
          version: card.version + 1,
        },
      );

      const updated = required(await this.repo.findCard(tx, card.id));
      const [hydrated] = await this.hydrateCards(tx, enrollment, [updated], true, now);
      return required(hydrated);
    });
  }

  async moveCard(
    actor: Actor,
    cardId: string,
    input: MoveKanbanCardInput,
  ): Promise<MoveKanbanCardView> {
    return this.db.transaction(async (tx) => {
      const { card, enrollment } = await this.lockOwnedCard(tx, actor, cardId);
      checkVersion(card.version, input.version);

      if (card.archived_at !== null || card.dismissed_at !== null) {
        throw new AppError(409, 'KANBAN_MOVE_RESTRICTED');
      }

      const now = this.clock.now();
      const [roadmapMeta, assignmentMeta] = await Promise.all([
        card.origin === 'roadmap' && card.source_ref_id
          ? this.repo.loadRoadmapItemMeta(tx, [card.source_ref_id])
          : Promise.resolve(new Map<string, RoadmapItemMeta>()),
        card.origin === 'teacher' && card.source_ref_id
          ? this.repo.loadAssignmentCardMeta(tx, [card.source_ref_id], now)
          : Promise.resolve(new Map<string, AssignmentCardMeta>()),
      ]);

      const stageStatus =
        card.origin === 'roadmap' && card.source_ref_id
          ? (roadmapMeta.get(card.source_ref_id)?.stage_status ?? null)
          : null;
      const submissionState =
        card.origin === 'teacher' && card.source_ref_id
          ? (assignmentMeta.get(card.source_ref_id)?.submission_state ?? null)
          : null;

      assertLearnerMoveAllowed({
        enrollmentStatus: enrollment.status,
        origin: card.origin,
        targetColumn: input.column_status,
        stageStatus,
        submissionState,
      });

      const activeRows = await this.repo.listCardsForEnrollment(tx, enrollment.id, false);
      const otherActive = activeRows.filter((row) => row.id !== card.id);
      const hydratedOthers = await this.hydrateCards(tx, enrollment, otherActive, true, now);
      const columnPeers = hydratedOthers
        .filter((peer) => peer.column_status === input.column_status)
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));

      const prevIndex = input.prev_card_id
        ? columnPeers.findIndex((peer) => peer.id === input.prev_card_id)
        : -1;
      if (input.prev_card_id && prevIndex === -1) {
        throw new AppError(422, 'INVALID_DATA');
      }
      const nextIndex = input.next_card_id
        ? columnPeers.findIndex((peer) => peer.id === input.next_card_id)
        : -1;
      if (input.next_card_id && nextIndex === -1) {
        throw new AppError(422, 'INVALID_DATA');
      }
      if (prevIndex !== -1 && nextIndex !== -1 && prevIndex >= nextIndex) {
        throw new AppError(422, 'INVALID_DATA');
      }

      let prevPos: number | null = null;
      let nextPos: number | null = null;
      let targetIndex = columnPeers.length;

      if (prevIndex !== -1 && nextIndex !== -1) {
        prevPos = columnPeers[prevIndex]?.position ?? null;
        nextPos = columnPeers[nextIndex]?.position ?? null;
        targetIndex = nextIndex;
      } else if (prevIndex !== -1) {
        prevPos = columnPeers[prevIndex]?.position ?? null;
        nextPos = columnPeers[prevIndex + 1]?.position ?? null;
        targetIndex = prevIndex + 1;
      } else if (nextIndex !== -1) {
        prevPos = columnPeers[nextIndex - 1]?.position ?? null;
        nextPos = columnPeers[nextIndex]?.position ?? null;
        targetIndex = nextIndex;
      } else if (input.prev_card_id === null) {
        prevPos = null;
        nextPos = columnPeers[0]?.position ?? null;
        targetIndex = 0;
      } else {
        prevPos = columnPeers.at(-1)?.position ?? null;
        nextPos = null;
        targetIndex = columnPeers.length;
      }

      const { position, needsRebalance } = computeSparsePosition(prevPos, nextPos);
      const affectedPositions: Array<{ id: string; position: number }> = [];

      if (needsRebalance) {
        const orderedIds = columnPeers.map((peer) => peer.id);
        orderedIds.splice(targetIndex, 0, card.id);

        let movedPosition = POSITION_GAP;
        const peerUpdates: Array<{ id: string; position: number }> = [];
        for (const [idx, id] of orderedIds.entries()) {
          const newPos = (idx + 1) * POSITION_GAP;
          affectedPositions.push({ id, position: newPos });
          if (id === card.id) {
            movedPosition = newPos;
          } else {
            peerUpdates.push({ id, position: newPos });
          }
        }
        await this.repo.moveCard(tx, card.id, input.column_status, movedPosition, now);
        await this.repo.rebalanceCardPositions(tx, peerUpdates);
      } else {
        await this.repo.moveCard(tx, card.id, input.column_status, position, now);
        affectedPositions.push({ id: card.id, position });
      }

      await appendAudit(tx, actor, 'learning_kanban_card.moved', 'learning_kanban_card', card.id, {
        source_kind: card.origin,
        previous_version: card.version,
        version: card.version + 1,
        previous_status: card.column_status,
        status: input.column_status,
      });

      const updated = required(await this.repo.findCard(tx, card.id));
      const [hydrated] = await this.hydrateCards(tx, enrollment, [updated], true, now);
      return {
        card: required(hydrated),
        affected_positions: affectedPositions,
      };
    });
  }

  async archiveCard(
    actor: Actor,
    cardId: string,
    expectedVersion?: number,
  ): Promise<KanbanCardView> {
    return this.db.transaction(async (tx) => {
      const { card, enrollment } = await this.lockOwnedCard(tx, actor, cardId);
      if (expectedVersion !== undefined) {
        checkVersion(card.version, expectedVersion);
      }
      if (enrollment.status === 'paused' && card.origin !== 'personal') {
        throw new AppError(409, 'KANBAN_MOVE_RESTRICTED');
      }
      const now = this.clock.now();
      if (card.archived_at === null) {
        await this.repo.updateCardFields(tx, card.id, { archived_at: now, now });
        await appendAudit(
          tx,
          actor,
          'learning_kanban_card.archived',
          'learning_kanban_card',
          card.id,
          {
            source_kind: card.origin,
            previous_version: card.version,
            version: card.version + 1,
          },
        );
      }
      const updated = required(await this.repo.findCard(tx, card.id));
      const [hydrated] = await this.hydrateCards(tx, enrollment, [updated], true, now);
      return required(hydrated);
    });
  }

  async restoreCard(
    actor: Actor,
    cardId: string,
    expectedVersion?: number,
  ): Promise<KanbanCardView> {
    return this.db.transaction(async (tx) => {
      const { card, enrollment } = await this.lockOwnedCard(tx, actor, cardId);
      if (expectedVersion !== undefined) {
        checkVersion(card.version, expectedVersion);
      }
      if (enrollment.status === 'paused' && card.origin !== 'personal') {
        throw new AppError(409, 'KANBAN_MOVE_RESTRICTED');
      }
      const now = this.clock.now();
      if (card.archived_at !== null || card.dismissed_at !== null) {
        if (card.origin === 'personal') {
          const activeCount = await this.repo.countActiveCardsByOrigin(
            tx,
            enrollment.id,
            'personal',
          );
          if (activeCount >= MAX_ACTIVE_PERSONAL_CARDS) {
            throw new AppError(409, 'KANBAN_LIMIT_REACHED');
          }
        } else if (card.origin === 'ai') {
          const activeCount = await this.repo.countActiveCardsByOrigin(tx, enrollment.id, 'ai');
          if (activeCount >= MAX_ACTIVE_AI_CARDS) {
            throw new AppError(409, 'KANBAN_LIMIT_REACHED');
          }
        }

        await this.repo.updateCardFields(tx, card.id, {
          archived_at: null,
          dismissed_at: null,
          now,
        });
        await appendAudit(
          tx,
          actor,
          'learning_kanban_card.restored',
          'learning_kanban_card',
          card.id,
          {
            source_kind: card.origin,
            previous_version: card.version,
            version: card.version + 1,
          },
        );
      }
      const updated = required(await this.repo.findCard(tx, card.id));
      const [hydrated] = await this.hydrateCards(tx, enrollment, [updated], true, now);
      return required(hydrated);
    });
  }

  async deleteCard(actor: Actor, cardId: string): Promise<void> {
    return this.db.transaction(async (tx) => {
      const { card } = await this.lockOwnedCard(tx, actor, cardId);
      if (card.origin !== 'personal') {
        throw new AppError(409, 'KANBAN_ORIGIN_IMMUTABLE');
      }
      await this.repo.deleteCard(tx, card.id);
      await appendAudit(
        tx,
        actor,
        'learning_kanban_card.deleted',
        'learning_kanban_card',
        card.id,
        {
          source_kind: card.origin,
          previous_version: card.version,
        },
      );
    });
  }

  async createSubtask(
    actor: Actor,
    cardId: string,
    input: CreateKanbanSubtaskInput,
  ): Promise<KanbanSubtaskView> {
    return this.db.transaction(async (tx) => {
      const { card, enrollment } = await this.lockOwnedCard(tx, actor, cardId);
      if (enrollment.status === 'paused' && card.origin !== 'personal') {
        throw new AppError(409, 'KANBAN_MOVE_RESTRICTED');
      }
      const count = await this.repo.countSubtasksForCard(tx, card.id);
      if (count >= MAX_SUBTASKS_PER_CARD) {
        throw new AppError(409, 'KANBAN_LIMIT_REACHED');
      }
      const maxPos = await this.repo.maxSubtaskPosition(tx, card.id);
      const now = this.clock.now();
      const created = await this.repo.insertSubtask(tx, {
        card_id: card.id,
        title: input.title,
        position: (maxPos ?? 0) + POSITION_GAP,
        now,
      });
      await appendAudit(
        tx,
        actor,
        'learning_kanban_subtask.created',
        'learning_kanban_card',
        card.id,
        { item_id: created.id },
      );
      return created;
    });
  }

  async updateSubtask(
    actor: Actor,
    cardId: string,
    subtaskId: string,
    input: UpdateKanbanSubtaskInput,
  ): Promise<KanbanSubtaskView> {
    return this.db.transaction(async (tx) => {
      const { card, enrollment } = await this.lockOwnedCard(tx, actor, cardId);
      if (enrollment.status === 'paused' && card.origin !== 'personal') {
        throw new AppError(409, 'KANBAN_MOVE_RESTRICTED');
      }
      const existing = required(await this.repo.findSubtask(tx, card.id, subtaskId));
      const updated = required(
        await this.repo.updateSubtask(tx, card.id, existing.id, {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.is_done !== undefined ? { is_done: input.is_done } : {}),
          ...(input.position !== undefined ? { position: input.position } : {}),
        }),
      );
      await appendAudit(
        tx,
        actor,
        'learning_kanban_subtask.updated',
        'learning_kanban_card',
        card.id,
        { item_id: updated.id },
      );
      return updated;
    });
  }

  async deleteSubtask(actor: Actor, cardId: string, subtaskId: string): Promise<void> {
    return this.db.transaction(async (tx) => {
      const { card, enrollment } = await this.lockOwnedCard(tx, actor, cardId);
      if (enrollment.status === 'paused' && card.origin !== 'personal') {
        throw new AppError(409, 'KANBAN_MOVE_RESTRICTED');
      }
      const deleted = await this.repo.deleteSubtask(tx, card.id, subtaskId);
      if (!deleted) {
        throw new AppError(404, 'NOT_FOUND');
      }
      await appendAudit(
        tx,
        actor,
        'learning_kanban_subtask.deleted',
        'learning_kanban_card',
        card.id,
        { item_id: subtaskId },
      );
    });
  }

  async syncAi(actor: Actor, enrollmentId: string): Promise<KanbanBoardView> {
    requireRole(actor, 'student');
    const aiRuntime = await this.resolveAiRuntime();
    return this.db.transaction(async (tx) => {
      const authEnrollment = await enrollmentFor(tx, actor, enrollmentId, 'read', true);
      if (authEnrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const enrollment = required(await this.repo.findEnrollmentContext(tx, enrollmentId));
      if (enrollment.status === 'closed') {
        throw new AppError(409, 'ENROLLMENT_CLOSED');
      }
      if (enrollment.status !== 'active') {
        throw new AppError(409, 'INVALID_STATE');
      }
      if (!aiRuntime.aiEnabled) {
        throw new AppError(503, 'AI_DISABLED');
      }
      const consentDefaultAllowed = this.settings
        ? (await this.settings.resolveConsentDefault(tx)) === 'allowed'
        : aiRuntime.consentDefaultAllowed;
      const aiConsentAllowed = await this.repo.findAiConsentAllowed(
        tx,
        enrollmentId,
        consentDefaultAllowed,
      );
      if (!aiConsentAllowed) {
        throw new AppError(409, 'AI_CONSENT_REQUIRED');
      }

      const now = this.clock.now();
      const practiceAccess = resolvePracticeAccess(enrollment.status, enrollment.onboarding_status);
      const [signals, dueReviewCount, existingAiCards, aiSessions] = await Promise.all([
        this.repo.loadAiRecommendationSignals(tx, enrollmentId, enrollment.student_id),
        this.repo.countDueReviewCards(tx, enrollmentId, enrollment.student_id, now),
        this.repo.listAllCardsByOrigin(tx, enrollmentId, 'ai'),
        this.repo.listAiSessionsForEnrollment(tx, enrollmentId, now),
      ]);

      const graphSnapshot =
        practiceAccess === 'full'
          ? await this.knowledgeGraph?.loadAiSnapshot(tx, enrollmentId, now)
          : null;
      const atRiskFsrsCountBySkill: Partial<Record<Skill, number>> = {};
      const weakCriteriaBySkill: Partial<Record<Skill, string[]>> = {};
      if (graphSnapshot) {
        for (const item of graphSnapshot.skill_summary) {
          if (item.at_risk_cards > 0) {
            atRiskFsrsCountBySkill[item.skill] = item.at_risk_cards;
          }
        }
        for (const wc of graphSnapshot.weak_criteria) {
          const list = weakCriteriaBySkill[wc.skill] ?? [];
          list.push(wc.title);
          weakCriteriaBySkill[wc.skill] = list;
        }
      }

      const rubricVersion = resolveAnalyticRubricVersion({
        latestAssessmentRubric: signals.latestAssessmentRubric,
        courseTitle: enrollment.course_title_snapshot,
        courseCode: enrollment.course_code,
        targetDescription: enrollment.target_description,
        planGoal: signals.planGoal,
      });

      const weakestSkills = computeWeakestSkills({
        enrollmentStatus: enrollment.status,
        onboardingStatus: enrollment.onboarding_status,
        latestAssessmentScores: signals.assessmentScores,
        incompletePlanSkills: signals.incompleteGoals,
        lessonErrorCountBySkill: signals.errorCountBySkill,
        recentPracticeScores: signals.recentPracticeScores,
        atRiskFsrsCountBySkill,
        weakCriteriaBySkill,
      });

      const recommendations = buildRecommendationsList({
        aiEnabled: true,
        aiConsentAllowed: true,
        practiceAccess,
        rubricVersion,
        weakestSkills,
        incompleteGoals: signals.incompleteGoals,
        latestError: signals.latestError,
        latestTakeaway: signals.latestTakeaway,
      });

      // Sync completion state on active AI cards
      for (const card of existingAiCards) {
        if (card.archived_at !== null || card.dismissed_at !== null) continue;
        if (
          card.source_ref_type === 'fsrs_due' &&
          dueReviewCount === 0 &&
          card.column_status !== 'done'
        ) {
          await this.repo.updateCardFields(tx, card.id, { column_status: 'done', now });
          continue;
        }
        const matchedStatus = matchAiCardSessionStatus(
          {
            sourceRefType: card.source_ref_type,
            sourceRefId: card.source_ref_id,
            skill: card.skill,
            createdAt: card.created_at,
          },
          aiSessions,
        );
        if (matchedStatus === 'completed' && card.column_status !== 'done') {
          await this.repo.updateCardFields(tx, card.id, { column_status: 'done', now });
        }
      }

      const existingKeys = new Set(
        existingAiCards.map((c) => `${c.source_ref_type ?? ''}:${c.source_ref_id ?? ''}`),
      );
      let activeAiCount = existingAiCards.filter(
        (c) => c.archived_at === null && c.dismissed_at === null,
      ).length;
      let nextTodoPos =
        ((await this.repo.maxColumnPosition(tx, enrollmentId, 'todo')) ?? 0) + POSITION_GAP;

      interface AiCandidateSpec {
        source_ref_type: KanbanSourceRefType;
        source_ref_id: string;
        title: string;
        notes: string;
        skill: Skill | null;
        priority: KanbanPriority;
        due_date: string | null;
        linked_plan_item_id: string | null;
      }

      const candidates: AiCandidateSpec[] = [];
      if (dueReviewCount > 0) {
        candidates.push({
          source_ref_type: 'fsrs_due',
          source_ref_id: buildFsrsSourceRefId(now),
          title: `Ôn tập ${dueReviewCount} thẻ ghi nhớ FSRS đến hạn`,
          notes: 'Hoàn thành bộ thẻ ôn tập ngắt quãng để củng cố trí nhớ dài hạn.',
          skill: null,
          priority: 'high',
          due_date: vietnamDate(now),
          linked_plan_item_id: null,
        });
      }

      for (const rec of recommendations) {
        candidates.push({
          source_ref_type: 'ai_recommendation',
          source_ref_id: rec.recommendation_id,
          title: rec.topic_title.trim().slice(0, 200),
          notes: rec.rationale.trim().slice(0, 2000),
          skill: rec.skill,
          priority: rec.mode === 'error_drill' ? 'high' : 'normal',
          due_date: null,
          linked_plan_item_id: rec.focus_goal_id,
        });
      }

      let createdCount = 0;
      for (const candidate of candidates) {
        if (activeAiCount >= MAX_ACTIVE_AI_CARDS) break;
        const keyStr = `${candidate.source_ref_type}:${candidate.source_ref_id}`;
        if (existingKeys.has(keyStr)) continue;

        const insertedId = await this.repo.insertCard(tx, {
          enrollment_id: enrollmentId,
          student_id: enrollment.student_id,
          origin: 'ai',
          source_ref_type: candidate.source_ref_type,
          source_ref_id: candidate.source_ref_id,
          column_status: 'todo',
          position: nextTodoPos,
          title: candidate.title,
          notes: candidate.notes,
          skill: candidate.skill,
          priority: candidate.priority,
          due_date: candidate.due_date,
          linked_plan_item_id: candidate.linked_plan_item_id,
          now,
        });
        if (insertedId) {
          existingKeys.add(keyStr);
          activeAiCount++;
          createdCount++;
          nextTodoPos += POSITION_GAP;
        }
      }

      await appendAudit(tx, actor, 'learning_kanban.ai_synced', 'enrollment', enrollmentId, {
        version: createdCount,
      });

      return this.loadBoardView(tx, actor, enrollmentId, false, aiRuntime);
    });
  }

  /**
   * Materializes or carries over roadmap Kanban cards when a plan or assessment is published.
   */
  async syncEnrollmentRoadmap(tx: SqlClient, enrollmentId: string): Promise<void> {
    const enrollment = await this.repo.findEnrollmentContext(tx, enrollmentId);
    if (!enrollment) return;

    const planContext = await this.repo.findPublishedPlanContext(tx, enrollmentId);
    const ready = shouldMaterializeRoadmapCards({
      onboardingPolicy: enrollment.onboarding_policy_snapshot,
      onboardingStatus: enrollment.onboarding_status,
      hasPublishedPlan: Boolean(planContext),
    });
    if (!ready || !planContext) return;

    const now = this.clock.now();
    const existingCards = await this.repo.listAllCardsByOrigin(tx, enrollmentId, 'roadmap');
    const allRoadmapSourceIds = existingCards
      .map((card) => card.source_ref_id)
      .filter((id): id is string => id !== null);
    const currentItemIds = new Set(planContext.items.map((item) => item.id));
    const metaMap = await this.repo.loadRoadmapItemMeta(tx, [
      ...new Set([...allRoadmapSourceIds, ...planContext.items.map((item) => item.id)]),
    ]);

    const existingBySourceId = new Map<string, KanbanCardRow>();
    for (const card of existingCards) {
      if (card.source_ref_id) {
        existingBySourceId.set(card.source_ref_id, card);
      }
    }

    const oldCards = existingCards
      .filter((card): card is KanbanCardRow & { source_ref_id: string } => {
        if (!card.source_ref_id || currentItemIds.has(card.source_ref_id)) return false;
        const st = metaMap.get(card.source_ref_id)?.stage_status ?? 'not_started';
        return card.archived_at === null || st === 'completed';
      })
      .map((card) => ({
        id: card.id,
        source_ref_id: card.source_ref_id,
        column_status: card.column_status,
        notes: card.notes,
        archived_at: card.archived_at,
        stage_status: metaMap.get(card.source_ref_id)?.stage_status ?? ('not_started' as const),
      }));

    const missingNewItems = planContext.items.filter((item) => !existingBySourceId.has(item.id));
    const carryover = planAdaptationCarryover(oldCards, missingNewItems);

    for (const oldCardId of carryover.keepCompletedOldCardIds) {
      const card = existingCards.find((c) => c.id === oldCardId);
      if (card && card.column_status !== 'done') {
        await this.repo.updateCardFields(tx, card.id, { column_status: 'done', now });
      }
    }

    for (const oldCardId of carryover.archiveOldCardIds) {
      await this.repo.updateCardFields(tx, oldCardId, { archived_at: now, now });
    }

    // Ensure already-materialized cards in the current plan stay aligned if stage completed
    for (const item of planContext.items) {
      const existing = existingBySourceId.get(item.id);
      if (!existing) continue;
      const stageStatus = metaMap.get(item.id)?.stage_status ?? 'not_started';
      if (stageStatus === 'completed' && existing.column_status !== 'done') {
        await this.repo.updateCardFields(tx, existing.id, { column_status: 'done', now });
      }
    }

    const specByItemId = new Map(carryover.newCardSpecs.map((spec) => [spec.newItemId, spec]));
    const nextPosByColumn = new Map<KanbanColumnStatus, number>();

    for (const item of missingNewItems) {
      const spec = specByItemId.get(item.id);
      const stageStatus = metaMap.get(item.id)?.stage_status ?? 'not_started';
      const columnStatus: KanbanColumnStatus =
        stageStatus === 'completed' ? 'done' : (spec?.columnStatus ?? 'todo');

      let nextPos = nextPosByColumn.get(columnStatus);
      if (nextPos === undefined) {
        const currentMax = await this.repo.maxColumnPosition(tx, enrollmentId, columnStatus);
        nextPos = (currentMax ?? 0) + POSITION_GAP;
      }

      const newCardId = randomUUID();
      const insertedId = await this.repo.insertCard(tx, {
        id: newCardId,
        enrollment_id: enrollmentId,
        student_id: enrollment.student_id,
        origin: 'roadmap',
        source_ref_type: 'plan_item',
        source_ref_id: item.id,
        column_status: columnStatus,
        position: nextPos,
        title: item.objective.trim().slice(0, 200),
        notes: spec?.notes ?? '',
        skill: item.skill,
        priority: 'normal',
        due_date: item.target_date,
        linked_plan_item_id: item.id,
        now,
      });

      if (insertedId) {
        nextPosByColumn.set(columnStatus, nextPos + POSITION_GAP);
        if (spec?.moveSubtasks && spec.sourceOldCardId) {
          await this.repo.moveSubtasksToCard(tx, spec.sourceOldCardId, insertedId);
        }
      }
    }
  }

  /**
   * Materializes a teacher-assigned Kanban card when an assignment is created.
   */
  async syncEnrollmentAssignment(
    tx: SqlClient,
    enrollmentId: string,
    assignmentId: string,
  ): Promise<void> {
    const [enrollment, assignment] = await Promise.all([
      this.repo.findEnrollmentContext(tx, enrollmentId),
      this.repo.findAssignmentForSync(tx, assignmentId),
    ]);
    if (!enrollment || !assignment || assignment.enrollment_id !== enrollmentId) return;

    const now = this.clock.now();
    const maxPos = await this.repo.maxColumnPosition(tx, enrollmentId, 'todo');
    await this.repo.insertCard(tx, {
      enrollment_id: enrollmentId,
      student_id: enrollment.student_id,
      origin: 'teacher',
      source_ref_type: 'assignment',
      source_ref_id: assignment.id,
      column_status: 'todo',
      position: (maxPos ?? 0) + POSITION_GAP,
      title: assignment.title.trim().slice(0, 200),
      notes: '',
      skill: assignment.focus_skill,
      priority: 'normal',
      due_date: vietnamDate(assignment.due_at),
      linked_plan_item_id: null,
      now,
    });
  }

  async syncUpdatedAssignment(
    tx: SqlClient,
    enrollmentId: string,
    assignmentId: string,
  ): Promise<void> {
    const assignment = await this.repo.findAssignmentForSync(tx, assignmentId);
    if (!assignment || assignment.enrollment_id !== enrollmentId) return;
    await this.repo.syncAssignmentCardMeta(
      tx,
      enrollmentId,
      assignmentId,
      assignment.title.trim().slice(0, 200),
      assignment.focus_skill,
      vietnamDate(assignment.due_at),
      this.clock.now(),
    );
  }

  async deleteAssignmentCard(
    tx: SqlClient,
    enrollmentId: string,
    assignmentId: string,
  ): Promise<void> {
    await this.repo.deleteAssignmentCard(tx, enrollmentId, assignmentId);
  }
}
