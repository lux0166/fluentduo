import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../shared/database/database';

export type PayrollRunStatus = 'draft' | 'approved' | 'paid';
export type PayrollPayoutStatus = 'pending' | 'paid';

export interface PayrollRunRow {
  id: string;
  period_month: string;
  status: PayrollRunStatus;
  no_show_pay_ratio: number;
  late_cancel_pay_ratio: number;
  total_payout_vnd: number;
  approved_by: string | null;
  approved_at: string | null;
  paid_at: string | null;
  version: number;
  created_at: string;
  item_count?: number;
  paid_item_count?: number;
}

export interface PayrollItemRow {
  id: string;
  run_id: string;
  teacher_id: string;
  teacher_display_name: string;
  teacher_status: string;
  completed_lessons: number;
  student_noshow_lessons: number;
  late_cancel_lessons: number;
  taught_hours: number;
  hourly_rate_snapshot_vnd: number;
  base_payout_vnd: number;
  noshow_payout_vnd: number;
  bonus_vnd: number;
  deduction_vnd: number;
  adjustment_note: string | null;
  final_payout_vnd: number;
  payout_status: PayrollPayoutStatus;
  payout_reference: string | null;
  paid_at: string | null;
  version: number;
  bank_bin: string | null;
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_holder: string | null;
  run_status?: PayrollRunStatus;
}

export interface AggregatedTeacherPayrollRow {
  teacher_id: string;
  completed_lessons: number;
  student_noshow_lessons: number;
  late_cancel_lessons: number;
  taught_hours: number;
  noshow_hours: number;
  late_cancel_hours: number;
  hourly_rate_vnd: number;
}

export interface TeacherPayslipSummaryRow {
  run_id: string;
  item_id: string;
  period_month: string;
  run_status: 'approved' | 'paid';
  no_show_pay_ratio: number;
  late_cancel_pay_ratio: number;
  completed_lessons: number;
  student_noshow_lessons: number;
  late_cancel_lessons: number;
  taught_hours: number;
  hourly_rate_snapshot_vnd: number;
  base_payout_vnd: number;
  noshow_payout_vnd: number;
  bonus_vnd: number;
  deduction_vnd: number;
  adjustment_note: string | null;
  final_payout_vnd: number;
  payout_status: PayrollPayoutStatus;
  payout_reference: string | null;
  paid_at: string | null;
  approved_at: string | null;
  bank_bin?: string | null;
  bank_name?: string | null;
  bank_account_number?: string | null;
  bank_account_holder?: string | null;
}

export interface TeacherPayslipLessonRow {
  lesson_id: string;
  enrollment_id: string;
  student_display_name: string;
  course_title: string;
  starts_at: string;
  ends_at: string;
  status: string;
  cancellation_policy: string | null;
  duration_hours: number;
}

const TS = (column: string, alias: string) =>
  `CASE WHEN ${column} IS NULL THEN NULL ELSE to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS ${alias}`;

const RUN_COLUMNS = `r.id, r.period_month, r.status,
  r.no_show_pay_ratio::float8 AS no_show_pay_ratio,
  r.late_cancel_pay_ratio::float8 AS late_cancel_pay_ratio,
  r.total_payout_vnd::bigint AS total_payout_vnd,
  r.approved_by,
  ${TS('r.approved_at', 'approved_at')},
  ${TS('r.paid_at', 'paid_at')},
  r.version,
  to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;

const ITEM_COLUMNS = `i.id, i.run_id, i.teacher_id,
  u.display_name AS teacher_display_name,
  u.status AS teacher_status,
  i.completed_lessons, i.student_noshow_lessons, i.late_cancel_lessons,
  i.taught_hours::float8 AS taught_hours,
  i.hourly_rate_snapshot_vnd::bigint AS hourly_rate_snapshot_vnd,
  i.base_payout_vnd::bigint AS base_payout_vnd,
  i.noshow_payout_vnd::bigint AS noshow_payout_vnd,
  i.bonus_vnd::bigint AS bonus_vnd,
  i.deduction_vnd::bigint AS deduction_vnd,
  i.adjustment_note,
  i.final_payout_vnd::bigint AS final_payout_vnd,
  i.payout_status, i.payout_reference,
  ${TS('i.paid_at', 'paid_at')},
  i.version,
  tp.bank_bin, tp.bank_name, tp.bank_account_number, tp.bank_account_holder`;

function normalizeRunRow(row: Record<string, unknown>): PayrollRunRow {
  return {
    id: String(row.id),
    period_month: String(row.period_month),
    status: row.status as PayrollRunStatus,
    no_show_pay_ratio: Number(row.no_show_pay_ratio),
    late_cancel_pay_ratio: Number(row.late_cancel_pay_ratio),
    total_payout_vnd: Number(row.total_payout_vnd),
    approved_by: row.approved_by ? String(row.approved_by) : null,
    approved_at: row.approved_at ? String(row.approved_at) : null,
    paid_at: row.paid_at ? String(row.paid_at) : null,
    version: Number(row.version),
    created_at: String(row.created_at),
    ...(row.item_count !== undefined && { item_count: Number(row.item_count) }),
    ...(row.paid_item_count !== undefined && { paid_item_count: Number(row.paid_item_count) }),
  };
}

function normalizeItemRow(row: Record<string, unknown>): PayrollItemRow {
  return {
    id: String(row.id),
    run_id: String(row.run_id),
    teacher_id: String(row.teacher_id),
    teacher_display_name: String(row.teacher_display_name),
    teacher_status: String(row.teacher_status),
    completed_lessons: Number(row.completed_lessons),
    student_noshow_lessons: Number(row.student_noshow_lessons),
    late_cancel_lessons: Number(row.late_cancel_lessons),
    taught_hours: Number(row.taught_hours),
    hourly_rate_snapshot_vnd: Number(row.hourly_rate_snapshot_vnd),
    base_payout_vnd: Number(row.base_payout_vnd),
    noshow_payout_vnd: Number(row.noshow_payout_vnd),
    bonus_vnd: Number(row.bonus_vnd),
    deduction_vnd: Number(row.deduction_vnd),
    adjustment_note: row.adjustment_note === null ? null : String(row.adjustment_note),
    final_payout_vnd: Number(row.final_payout_vnd),
    payout_status: row.payout_status as PayrollPayoutStatus,
    payout_reference: row.payout_reference === null ? null : String(row.payout_reference),
    paid_at: row.paid_at ? String(row.paid_at) : null,
    version: Number(row.version),
    bank_bin: row.bank_bin === null ? null : String(row.bank_bin),
    bank_name: row.bank_name === null ? null : String(row.bank_name),
    bank_account_number: row.bank_account_number === null ? null : String(row.bank_account_number),
    bank_account_holder: row.bank_account_holder === null ? null : String(row.bank_account_holder),
    ...(row.run_status !== undefined && { run_status: row.run_status as PayrollRunStatus }),
  };
}

function normalizePayslipSummary(row: Record<string, unknown>): TeacherPayslipSummaryRow {
  return {
    run_id: String(row.run_id),
    item_id: String(row.item_id),
    period_month: String(row.period_month),
    run_status: row.run_status as 'approved' | 'paid',
    no_show_pay_ratio: Number(row.no_show_pay_ratio),
    late_cancel_pay_ratio: Number(row.late_cancel_pay_ratio),
    completed_lessons: Number(row.completed_lessons),
    student_noshow_lessons: Number(row.student_noshow_lessons),
    late_cancel_lessons: Number(row.late_cancel_lessons),
    taught_hours: Number(row.taught_hours),
    hourly_rate_snapshot_vnd: Number(row.hourly_rate_snapshot_vnd),
    base_payout_vnd: Number(row.base_payout_vnd),
    noshow_payout_vnd: Number(row.noshow_payout_vnd),
    bonus_vnd: Number(row.bonus_vnd),
    deduction_vnd: Number(row.deduction_vnd),
    adjustment_note: row.adjustment_note === null ? null : String(row.adjustment_note),
    final_payout_vnd: Number(row.final_payout_vnd),
    payout_status: row.payout_status as PayrollPayoutStatus,
    payout_reference: row.payout_reference === null ? null : String(row.payout_reference),
    paid_at: row.paid_at ? String(row.paid_at) : null,
    approved_at: row.approved_at ? String(row.approved_at) : null,
    ...(row.bank_bin !== undefined && {
      bank_bin: row.bank_bin === null ? null : String(row.bank_bin),
      bank_name: row.bank_name === null ? null : String(row.bank_name),
      bank_account_number:
        row.bank_account_number === null ? null : String(row.bank_account_number),
      bank_account_holder:
        row.bank_account_holder === null ? null : String(row.bank_account_holder),
    }),
  };
}

@Injectable()
export class PayrollRepository {
  async findRunByMonth(
    sql: SqlClient,
    periodMonth: string,
    lock = false,
  ): Promise<PayrollRunRow | null> {
    const row = (
      await sql.query<Record<string, unknown>>(
        `SELECT ${RUN_COLUMNS} FROM payroll_runs r WHERE r.period_month=$1${lock ? ' FOR UPDATE OF r' : ''}`,
        [periodMonth],
      )
    ).rows[0];
    return row ? normalizeRunRow(row) : null;
  }

  async findRunById(sql: SqlClient, runId: string, lock = false): Promise<PayrollRunRow | null> {
    const row = (
      await sql.query<Record<string, unknown>>(
        `SELECT ${RUN_COLUMNS},
           (SELECT COUNT(*)::int FROM payroll_items pi WHERE pi.run_id = r.id) AS item_count,
           (SELECT COUNT(*)::int FROM payroll_items pi WHERE pi.run_id = r.id AND pi.payout_status = 'paid') AS paid_item_count
         FROM payroll_runs r
         WHERE r.id=$1${lock ? ' FOR UPDATE OF r' : ''}`,
        [runId],
      )
    ).rows[0];
    return row ? normalizeRunRow(row) : null;
  }

  async listRuns(
    sql: SqlClient,
    input: {
      status?: PayrollRunStatus | undefined;
      cursorCreatedAt: string | null;
      cursorId: string | null;
      limitPlusOne: number;
    },
  ): Promise<PayrollRunRow[]> {
    const rows = (
      await sql.query<Record<string, unknown>>(
        `SELECT ${RUN_COLUMNS},
           (SELECT COUNT(*)::int FROM payroll_items pi WHERE pi.run_id = r.id) AS item_count,
           (SELECT COUNT(*)::int FROM payroll_items pi WHERE pi.run_id = r.id AND pi.payout_status = 'paid') AS paid_item_count
         FROM payroll_runs r
         WHERE ($1::text IS NULL OR r.status = $1)
           AND ($2::timestamptz IS NULL OR (r.created_at, r.id) < ($2::timestamptz, $3::uuid))
         ORDER BY r.period_month DESC, r.created_at DESC, r.id DESC
         LIMIT $4`,
        [input.status ?? null, input.cursorCreatedAt, input.cursorId, input.limitPlusOne],
      )
    ).rows;
    return rows.map(normalizeRunRow);
  }

  async createDraftRun(
    tx: SqlClient,
    input: {
      periodMonth: string;
      noShowPayRatio: number;
      lateCancelPayRatio: number;
      now: Date;
    },
  ): Promise<PayrollRunRow> {
    const id = randomUUID();
    await tx.query(
      `INSERT INTO payroll_runs(id, period_month, status, no_show_pay_ratio, late_cancel_pay_ratio, created_at)
       VALUES($1, $2, 'draft', $3, $4, $5)`,
      [id, input.periodMonth, input.noShowPayRatio, input.lateCancelPayRatio, input.now],
    );
    const created = await this.findRunById(tx, id);
    if (!created) throw new Error('Failed to load created payroll_run');
    return created;
  }

  async updateDraftRunRatios(
    tx: SqlClient,
    runId: string,
    noShowPayRatio: number,
    lateCancelPayRatio: number,
  ): Promise<void> {
    await tx.query(
      `UPDATE payroll_runs
       SET no_show_pay_ratio = $2,
           late_cancel_pay_ratio = $3,
           version = version + 1
       WHERE id = $1`,
      [runId, noShowPayRatio, lateCancelPayRatio],
    );
  }

  async aggregateTeachersForMonth(
    sql: SqlClient,
    startIso: string,
    endIso: string,
  ): Promise<AggregatedTeacherPayrollRow[]> {
    // Compare explicitly against 'completed', 'no_show', and 'cancelled' so 'teacher_no_show'
    // and any other non-payable status are excluded independently of migration 0056.
    // Do NOT filter u.status = 'active' so blocked/inactive teachers with lessons are paid.
    const rows = (
      await sql.query<Record<string, unknown>>(
        `SELECT
           u.id AS teacher_id,
           COUNT(l.id) FILTER (WHERE l.status = 'completed')::int AS completed_lessons,
           COUNT(l.id) FILTER (WHERE l.status = 'no_show')::int AS student_noshow_lessons,
           COUNT(l.id) FILTER (WHERE l.status = 'cancelled' AND l.cancellation_policy = 'late')::int AS late_cancel_lessons,
           ROUND((COALESCE(SUM(EXTRACT(EPOCH FROM (l.ends_at - l.starts_at)) / 3600.0) FILTER (WHERE l.status = 'completed'), 0))::numeric, 1)::float8 AS taught_hours,
           COALESCE(SUM(EXTRACT(EPOCH FROM (l.ends_at - l.starts_at)) / 3600.0) FILTER (WHERE l.status = 'no_show'), 0)::float8 AS noshow_hours,
           COALESCE(SUM(EXTRACT(EPOCH FROM (l.ends_at - l.starts_at)) / 3600.0) FILTER (WHERE l.status = 'cancelled' AND l.cancellation_policy = 'late'), 0)::float8 AS late_cancel_hours,
           COALESCE(tp.hourly_rate_vnd, 0)::bigint AS hourly_rate_vnd
         FROM teacher_profiles tp
         JOIN users u ON u.id = tp.user_id
         LEFT JOIN lesson_details l
           ON l.teacher_id = u.id
          AND l.student_id <> u.id
          AND l.starts_at >= $1::timestamptz
          AND l.starts_at < $2::timestamptz
         WHERE EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'teacher')
         GROUP BY u.id, tp.hourly_rate_vnd
         HAVING COUNT(l.id) FILTER (
                  WHERE l.status = 'completed'
                     OR l.status = 'no_show'
                     OR (l.status = 'cancelled' AND l.cancellation_policy = 'late')
                ) > 0
         ORDER BY u.id ASC`,
        [startIso, endIso],
      )
    ).rows;
    return rows.map((row) => ({
      teacher_id: String(row.teacher_id),
      completed_lessons: Number(row.completed_lessons),
      student_noshow_lessons: Number(row.student_noshow_lessons),
      late_cancel_lessons: Number(row.late_cancel_lessons),
      taught_hours: Number(row.taught_hours),
      noshow_hours: Number(row.noshow_hours),
      late_cancel_hours: Number(row.late_cancel_hours),
      hourly_rate_vnd: Number(row.hourly_rate_vnd),
    }));
  }

  async existingRunItemsByTeacher(
    tx: SqlClient,
    runId: string,
  ): Promise<Map<string, { id: string; bonus_vnd: number; deduction_vnd: number }>> {
    const rows = (
      await tx.query<{
        id: string;
        teacher_id: string;
        bonus_vnd: string | number;
        deduction_vnd: string | number;
      }>(
        `SELECT id, teacher_id, bonus_vnd, deduction_vnd FROM payroll_items WHERE run_id=$1 FOR UPDATE`,
        [runId],
      )
    ).rows;
    return new Map(
      rows.map((r) => [
        r.teacher_id,
        { id: r.id, bonus_vnd: Number(r.bonus_vnd), deduction_vnd: Number(r.deduction_vnd) },
      ]),
    );
  }

  async upsertItem(
    tx: SqlClient,
    input: {
      runId: string;
      teacherId: string;
      completedLessons: number;
      studentNoshowLessons: number;
      lateCancelLessons: number;
      taughtHours: number;
      hourlyRateSnapshotVnd: number;
      basePayoutVnd: number;
      noshowPayoutVnd: number;
      finalPayoutVnd: number;
    },
  ): Promise<void> {
    await tx.query(
      `INSERT INTO payroll_items(
         id, run_id, teacher_id, completed_lessons, student_noshow_lessons, late_cancel_lessons,
         taught_hours, hourly_rate_snapshot_vnd, base_payout_vnd, noshow_payout_vnd,
         bonus_vnd, deduction_vnd, final_payout_vnd
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,0,$11)
       ON CONFLICT (run_id, teacher_id) DO UPDATE SET
         completed_lessons = EXCLUDED.completed_lessons,
         student_noshow_lessons = EXCLUDED.student_noshow_lessons,
         late_cancel_lessons = EXCLUDED.late_cancel_lessons,
         taught_hours = EXCLUDED.taught_hours,
         hourly_rate_snapshot_vnd = EXCLUDED.hourly_rate_snapshot_vnd,
         base_payout_vnd = EXCLUDED.base_payout_vnd,
         noshow_payout_vnd = EXCLUDED.noshow_payout_vnd,
         final_payout_vnd = GREATEST(0, EXCLUDED.base_payout_vnd + EXCLUDED.noshow_payout_vnd + payroll_items.bonus_vnd - payroll_items.deduction_vnd),
         version = payroll_items.version + 1`,
      [
        randomUUID(),
        input.runId,
        input.teacherId,
        input.completedLessons,
        input.studentNoshowLessons,
        input.lateCancelLessons,
        input.taughtHours,
        input.hourlyRateSnapshotVnd,
        input.basePayoutVnd,
        input.noshowPayoutVnd,
        input.finalPayoutVnd,
      ],
    );
  }

  async deleteStaleDraftItems(
    tx: SqlClient,
    runId: string,
    activeTeacherIds: readonly string[],
  ): Promise<void> {
    if (activeTeacherIds.length === 0) {
      await tx.query(`DELETE FROM payroll_items WHERE run_id = $1`, [runId]);
      return;
    }
    await tx.query(
      `DELETE FROM payroll_items WHERE run_id = $1 AND NOT (teacher_id = ANY($2::uuid[]))`,
      [runId, activeTeacherIds],
    );
  }

  async recomputeRunTotal(tx: SqlClient, runId: string): Promise<number> {
    const row = (
      await tx.query<{ total: string | number }>(
        `UPDATE payroll_runs r
         SET total_payout_vnd = COALESCE((SELECT SUM(pi.final_payout_vnd) FROM payroll_items pi WHERE pi.run_id = r.id), 0)
         WHERE r.id = $1
         RETURNING r.total_payout_vnd::bigint AS total`,
        [runId],
      )
    ).rows[0];
    return Number(row?.total ?? 0);
  }

  async listRunItems(sql: SqlClient, runId: string): Promise<PayrollItemRow[]> {
    const rows = (
      await sql.query<Record<string, unknown>>(
        `SELECT ${ITEM_COLUMNS}
         FROM payroll_items i
         JOIN users u ON u.id = i.teacher_id
         LEFT JOIN teacher_profiles tp ON tp.user_id = i.teacher_id
         WHERE i.run_id = $1
         ORDER BY u.display_name ASC, i.teacher_id ASC`,
        [runId],
      )
    ).rows;
    return rows.map(normalizeItemRow);
  }

  async findItemAndLockRun(
    tx: SqlClient,
    itemId: string,
  ): Promise<{ run: PayrollRunRow; item: PayrollItemRow } | null> {
    const runRef = (
      await tx.query<{ run_id: string }>(`SELECT run_id FROM payroll_items WHERE id = $1`, [itemId])
    ).rows[0];
    if (!runRef) return null;
    const run = await this.findRunById(tx, runRef.run_id, true);
    if (!run) return null;
    const itemRow = (
      await tx.query<Record<string, unknown>>(
        `SELECT ${ITEM_COLUMNS}
         FROM payroll_items i
         JOIN users u ON u.id = i.teacher_id
         LEFT JOIN teacher_profiles tp ON tp.user_id = i.teacher_id
         WHERE i.id = $1
         FOR UPDATE OF i`,
        [itemId],
      )
    ).rows[0];
    if (!itemRow) return null;
    return { run, item: normalizeItemRow(itemRow) };
  }

  async updateItemAdjustment(
    tx: SqlClient,
    input: {
      itemId: string;
      bonusVnd: number;
      deductionVnd: number;
      adjustmentNote: string | null;
      finalPayoutVnd: number;
    },
  ): Promise<PayrollItemRow> {
    await tx.query(
      `UPDATE payroll_items
       SET bonus_vnd = $2,
           deduction_vnd = $3,
           adjustment_note = $4,
           final_payout_vnd = $5,
           version = version + 1
       WHERE id = $1`,
      [
        input.itemId,
        input.bonusVnd,
        input.deductionVnd,
        input.adjustmentNote,
        input.finalPayoutVnd,
      ],
    );
    const updated = (
      await tx.query<Record<string, unknown>>(
        `SELECT ${ITEM_COLUMNS}
         FROM payroll_items i
         JOIN users u ON u.id = i.teacher_id
         LEFT JOIN teacher_profiles tp ON tp.user_id = i.teacher_id
         WHERE i.id = $1`,
        [input.itemId],
      )
    ).rows[0];
    if (!updated) throw new Error('Failed to load updated payroll_item');
    return normalizeItemRow(updated);
  }

  async markRunApproved(
    tx: SqlClient,
    runId: string,
    actorId: string,
    now: Date,
  ): Promise<PayrollRunRow> {
    await tx.query(
      `UPDATE payroll_runs
       SET status = 'approved',
           approved_by = $2,
           approved_at = $3,
           version = version + 1
       WHERE id = $1`,
      [runId, actorId, now],
    );
    const updated = await this.findRunById(tx, runId);
    if (!updated) throw new Error('Failed to load approved payroll_run');
    return updated;
  }

  async markItemSettled(
    tx: SqlClient,
    itemId: string,
    payoutReference: string,
    now: Date,
  ): Promise<{ item: PayrollItemRow; runStatus: PayrollRunStatus }> {
    const updatedRow = (
      await tx.query<{ run_id: string }>(
        `UPDATE payroll_items
         SET payout_status = 'paid',
             payout_reference = $2,
             paid_at = $3,
             version = version + 1
         WHERE id = $1
         RETURNING run_id`,
        [itemId, payoutReference, now],
      )
    ).rows[0];
    if (!updatedRow) throw new Error('Failed to settle payroll_item');

    const unpaid = (
      await tx.query<{ pending_count: number }>(
        `SELECT COUNT(*)::int AS pending_count
         FROM payroll_items
         WHERE run_id = $1 AND payout_status <> 'paid'`,
        [updatedRow.run_id],
      )
    ).rows[0];

    let runStatus: PayrollRunStatus = 'approved';
    if ((unpaid?.pending_count ?? 0) === 0) {
      await tx.query(
        `UPDATE payroll_runs
         SET status = 'paid',
             paid_at = $2,
             version = version + 1
         WHERE id = $1 AND status = 'approved'`,
        [updatedRow.run_id, now],
      );
      runStatus = 'paid';
    }

    const row = (
      await tx.query<Record<string, unknown>>(
        `SELECT ${ITEM_COLUMNS}, r.status AS run_status
         FROM payroll_items i
         JOIN payroll_runs r ON r.id = i.run_id
         JOIN users u ON u.id = i.teacher_id
         LEFT JOIN teacher_profiles tp ON tp.user_id = i.teacher_id
         WHERE i.id = $1`,
        [itemId],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to load settled payroll_item');
    return { item: normalizeItemRow(row), runStatus };
  }

  async listTeacherPayslips(
    sql: SqlClient,
    teacherId: string,
  ): Promise<TeacherPayslipSummaryRow[]> {
    const rows = (
      await sql.query<Record<string, unknown>>(
        `SELECT
           r.id AS run_id,
           i.id AS item_id,
           r.period_month,
           r.status AS run_status,
           r.no_show_pay_ratio::float8 AS no_show_pay_ratio,
           r.late_cancel_pay_ratio::float8 AS late_cancel_pay_ratio,
           i.completed_lessons,
           i.student_noshow_lessons,
           i.late_cancel_lessons,
           i.taught_hours::float8 AS taught_hours,
           i.hourly_rate_snapshot_vnd::bigint AS hourly_rate_snapshot_vnd,
           i.base_payout_vnd::bigint AS base_payout_vnd,
           i.noshow_payout_vnd::bigint AS noshow_payout_vnd,
           i.bonus_vnd::bigint AS bonus_vnd,
           i.deduction_vnd::bigint AS deduction_vnd,
           i.adjustment_note,
           i.final_payout_vnd::bigint AS final_payout_vnd,
           i.payout_status,
           i.payout_reference,
           ${TS('i.paid_at', 'paid_at')},
           ${TS('r.approved_at', 'approved_at')}
         FROM payroll_items i
         JOIN payroll_runs r ON r.id = i.run_id
         WHERE i.teacher_id = $1
           AND r.status IN ('approved', 'paid')
         ORDER BY r.period_month DESC, r.id DESC`,
        [teacherId],
      )
    ).rows;
    return rows.map(normalizePayslipSummary);
  }

  async findTeacherPayslip(
    sql: SqlClient,
    teacherId: string,
    runId: string,
  ): Promise<TeacherPayslipSummaryRow | null> {
    const row = (
      await sql.query<Record<string, unknown>>(
        `SELECT
           r.id AS run_id,
           i.id AS item_id,
           r.period_month,
           r.status AS run_status,
           r.no_show_pay_ratio::float8 AS no_show_pay_ratio,
           r.late_cancel_pay_ratio::float8 AS late_cancel_pay_ratio,
           i.completed_lessons,
           i.student_noshow_lessons,
           i.late_cancel_lessons,
           i.taught_hours::float8 AS taught_hours,
           i.hourly_rate_snapshot_vnd::bigint AS hourly_rate_snapshot_vnd,
           i.base_payout_vnd::bigint AS base_payout_vnd,
           i.noshow_payout_vnd::bigint AS noshow_payout_vnd,
           i.bonus_vnd::bigint AS bonus_vnd,
           i.deduction_vnd::bigint AS deduction_vnd,
           i.adjustment_note,
           i.final_payout_vnd::bigint AS final_payout_vnd,
           i.payout_status,
           i.payout_reference,
           ${TS('i.paid_at', 'paid_at')},
           ${TS('r.approved_at', 'approved_at')},
           tp.bank_bin,
           tp.bank_name,
           tp.bank_account_number,
           tp.bank_account_holder
         FROM payroll_items i
         JOIN payroll_runs r ON r.id = i.run_id
         LEFT JOIN teacher_profiles tp ON tp.user_id = i.teacher_id
         WHERE r.id = $1
           AND i.teacher_id = $2
           AND r.status IN ('approved', 'paid')`,
        [runId, teacherId],
      )
    ).rows[0];
    return row ? normalizePayslipSummary(row) : null;
  }

  async listPayableLessonsForTeacherMonth(
    sql: SqlClient,
    teacherId: string,
    startIso: string,
    endIso: string,
  ): Promise<TeacherPayslipLessonRow[]> {
    const rows = (
      await sql.query<Record<string, unknown>>(
        `SELECT
           l.id AS lesson_id,
           l.enrollment_id,
           s.display_name AS student_display_name,
           e.course_title_snapshot AS course_title,
           to_char(l.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS starts_at,
           to_char(l.ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ends_at,
           l.status,
           l.cancellation_policy,
           ROUND((EXTRACT(EPOCH FROM (l.ends_at - l.starts_at)) / 3600.0)::numeric, 2)::float8 AS duration_hours
         FROM lesson_details l
         JOIN enrollments e ON e.id = l.enrollment_id
         JOIN users s ON s.id = l.student_id
         WHERE l.teacher_id = $1
           AND l.student_id <> $1
           AND l.starts_at >= $2::timestamptz
           AND l.starts_at < $3::timestamptz
           AND (
             l.status = 'completed'
             OR l.status = 'no_show'
             OR (l.status = 'cancelled' AND l.cancellation_policy = 'late')
           )
         ORDER BY l.starts_at ASC, l.id ASC`,
        [teacherId, startIso, endIso],
      )
    ).rows;
    return rows.map((row) => ({
      lesson_id: String(row.lesson_id),
      enrollment_id: String(row.enrollment_id),
      student_display_name: String(row.student_display_name),
      course_title: String(row.course_title),
      starts_at: String(row.starts_at),
      ends_at: String(row.ends_at),
      status: String(row.status),
      cancellation_policy:
        row.cancellation_policy === null ? null : String(row.cancellation_policy),
      duration_hours: Number(row.duration_hours),
    }));
  }
}
