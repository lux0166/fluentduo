import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import {
  requireAnyPermission,
  requirePermission,
  requireRole,
} from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { appendAudit } from '../audit/audit.public';
import { vietnamMonthWindow } from '../learning/presentation/teacher-dashboard.contract';
import { deliverNotificationAndEmail } from '../notifications/notifications.public';
import type {
  payrollItemAdjustmentInput,
  payrollItemSettleInput,
  payrollRunApproveInput,
  payrollRunCreateInput,
  payrollRunQuery,
} from './billing.dto';
import {
  buildPayrollCsv,
  classifyPayableLesson,
  computeBasePayoutVnd,
  computeFinalPayoutVnd,
  computeNoShowPayoutVnd,
  computePayrollItemAmounts,
} from './payroll.policy';
import { PayrollRepository } from './payroll.repository';

function formatVndLabel(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(amount)} VND`;
}

@Injectable()
export class PayrollService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PayrollRepository) private readonly repo: PayrollRepository,
  ) {}

  createOrRecalculateRun(actor: Actor, input: z.infer<typeof payrollRunCreateInput>, key: unknown) {
    requirePermission(actor, 'payroll.manage');
    return this.idem.execute(
      actor,
      'POST /admin/payroll/runs',
      key,
      input,
      async (tx) => {
        const now = this.clock.now();
        const existing = await this.repo.findRunByMonth(tx, input.period_month, true);
        if (existing && existing.status !== 'draft') {
          throw new AppError(409, 'INVALID_STATE');
        }

        const isNew = !existing;
        const run = existing
          ? existing
          : await this.repo.createDraftRun(tx, {
              periodMonth: input.period_month,
              noShowPayRatio: input.no_show_pay_ratio,
              lateCancelPayRatio: input.late_cancel_pay_ratio,
              now,
            });

        if (!isNew) {
          await this.repo.updateDraftRunRatios(
            tx,
            run.id,
            input.no_show_pay_ratio,
            input.late_cancel_pay_ratio,
          );
        }

        const window = vietnamMonthWindow(input.period_month, now);
        const existingItems = await this.repo.existingRunItemsByTeacher(tx, run.id);
        const aggregated = await this.repo.aggregateTeachersForMonth(
          tx,
          window.startIso,
          window.endIso,
        );

        const activeTeacherIds: string[] = [];
        for (const row of aggregated) {
          activeTeacherIds.push(row.teacher_id);
          const prev = existingItems.get(row.teacher_id);
          const amounts = computePayrollItemAmounts({
            taughtHours: row.taught_hours,
            studentNoshowHours: row.noshow_hours,
            lateCancelHours: row.late_cancel_hours,
            hourlyRateSnapshotVnd: row.hourly_rate_vnd,
            noShowPayRatio: input.no_show_pay_ratio,
            lateCancelPayRatio: input.late_cancel_pay_ratio,
            bonusVnd: prev?.bonus_vnd ?? 0,
            deductionVnd: prev?.deduction_vnd ?? 0,
          });
          await this.repo.upsertItem(tx, {
            runId: run.id,
            teacherId: row.teacher_id,
            completedLessons: row.completed_lessons,
            studentNoshowLessons: row.student_noshow_lessons,
            lateCancelLessons: row.late_cancel_lessons,
            taughtHours: row.taught_hours,
            hourlyRateSnapshotVnd: row.hourly_rate_vnd,
            basePayoutVnd: amounts.base_payout_vnd,
            noshowPayoutVnd: amounts.noshow_payout_vnd,
            finalPayoutVnd: amounts.final_payout_vnd,
          });
        }

        await this.repo.deleteStaleDraftItems(tx, run.id, activeTeacherIds);
        await this.repo.recomputeRunTotal(tx, run.id);

        const finalRun = required(await this.repo.findRunById(tx, run.id));
        const items = await this.repo.listRunItems(tx, run.id);

        await appendAudit(
          tx,
          actor,
          isNew ? 'payroll_run.created' : 'payroll_run.recalculated',
          'payroll_run',
          run.id,
          {
            period_month: finalRun.period_month,
            no_show_pay_ratio: finalRun.no_show_pay_ratio,
            late_cancel_pay_ratio: finalRun.late_cancel_pay_ratio,
            teacher_count: items.length,
            total_payout_vnd: finalRun.total_payout_vnd,
          },
        );

        return {
          status: isNew ? 201 : 200,
          body: { ...finalRun, items },
        };
      },
      () => requirePermission(actor, 'payroll.manage'),
    );
  }

  async listRuns(actor: Actor, input: z.infer<typeof payrollRunQuery>) {
    requireAnyPermission(actor, 'payroll.manage', 'billing.view', 'billing.manage');
    const scope = `payroll_runs:${input.status ?? ''}`;
    const cursor = this.pages.read(input.cursor, scope);
    const rows = await this.repo.listRuns(this.db, {
      status: input.status,
      cursorCreatedAt: cursor?.created_at ?? null,
      cursorId: cursor?.id ?? null,
      limitPlusOne: input.limit + 1,
    });
    return this.pages.page(rows, input.limit, scope);
  }

  async getRunDetail(actor: Actor, runId: string) {
    requireAnyPermission(actor, 'payroll.manage', 'billing.view', 'billing.manage');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const run = required(await this.repo.findRunById(tx, runId));
      const items = await this.repo.listRunItems(tx, runId);
      return { ...run, items };
    });
  }

  async adjustItem(
    actor: Actor,
    itemId: string,
    input: z.infer<typeof payrollItemAdjustmentInput>,
  ) {
    requirePermission(actor, 'payroll.manage');
    return this.db.transaction(async (tx) => {
      const found = required(await this.repo.findItemAndLockRun(tx, itemId));
      if (found.run.status !== 'draft') {
        throw new AppError(409, 'INVALID_STATE');
      }
      if (input.version !== undefined) {
        checkVersion(found.item.version, input.version);
      }

      const bonusVnd = input.bonus_vnd ?? found.item.bonus_vnd;
      const deductionVnd = input.deduction_vnd ?? found.item.deduction_vnd;
      const adjustmentNote = Object.hasOwn(input, 'adjustment_note')
        ? (input.adjustment_note ?? null)
        : found.item.adjustment_note;
      const finalPayoutVnd = computeFinalPayoutVnd(
        found.item.base_payout_vnd,
        found.item.noshow_payout_vnd,
        bonusVnd,
        deductionVnd,
      );

      const updated = await this.repo.updateItemAdjustment(tx, {
        itemId: found.item.id,
        bonusVnd,
        deductionVnd,
        adjustmentNote,
        finalPayoutVnd,
      });
      await this.repo.recomputeRunTotal(tx, found.run.id);

      await appendAudit(tx, actor, 'payroll_item.adjusted', 'payroll_item', found.item.id, {
        run_id: found.run.id,
        teacher_id: found.item.teacher_id,
        bonus_vnd: bonusVnd,
        deduction_vnd: deductionVnd,
        final_payout_vnd: finalPayoutVnd,
        version: updated.version,
      });

      return { ...updated, run_status: found.run.status };
    });
  }

  approveRun(
    actor: Actor,
    runId: string,
    input: z.infer<typeof payrollRunApproveInput>,
    key: unknown,
  ) {
    requirePermission(actor, 'payroll.manage');
    return this.idem.execute(
      actor,
      `POST /admin/payroll/runs/${runId}/approve`,
      key,
      input,
      async (tx) => {
        const run = required(await this.repo.findRunById(tx, runId, true));
        if (input.version !== undefined) {
          checkVersion(run.version, input.version);
        }
        if (run.status !== 'draft') {
          throw new AppError(409, 'INVALID_STATE');
        }
        const now = this.clock.now();
        const approved = await this.repo.markRunApproved(tx, run.id, actor.id, now);
        const items = await this.repo.listRunItems(tx, run.id);

        for (const item of items) {
          await deliverNotificationAndEmail(tx, {
            userId: item.teacher_id,
            dedupeKey: `payroll:${run.id}:approved:${item.teacher_id}`,
            title: `Đã chốt bảng lương tháng ${run.period_month}`,
            body: `Phiếu lương kỳ ${run.period_month} của bạn đã được phê duyệt với tổng thù lao ${formatVndLabel(item.final_payout_vnd)}.`,
            templateKey: 'payroll.approved',
            category: 'billing',
            actionUrl: '/teacher/thu-nhap',
            payload: {
              run_id: run.id,
              item_id: item.id,
              period_month: run.period_month,
              final_payout_vnd: item.final_payout_vnd,
            },
            now,
          });
        }

        await appendAudit(tx, actor, 'payroll_run.approved', 'payroll_run', run.id, {
          period_month: approved.period_month,
          total_payout_vnd: approved.total_payout_vnd,
          note: input.note ?? null,
          version: approved.version,
        });

        return {
          status: 200,
          body: { ...approved, items },
        };
      },
      () => requirePermission(actor, 'payroll.manage'),
    );
  }

  settleItem(
    actor: Actor,
    itemId: string,
    input: z.infer<typeof payrollItemSettleInput>,
    key: unknown,
  ) {
    requirePermission(actor, 'payroll.manage');
    return this.idem.execute(
      actor,
      `POST /admin/payroll/items/${itemId}/settle`,
      key,
      input,
      async (tx) => {
        const found = required(await this.repo.findItemAndLockRun(tx, itemId));
        if (found.run.status === 'draft') {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (found.item.payout_status === 'paid') {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (input.version !== undefined) {
          checkVersion(found.item.version, input.version);
        }

        const now = this.clock.now();
        const settled = await this.repo.markItemSettled(
          tx,
          found.item.id,
          input.payout_reference,
          now,
        );

        await deliverNotificationAndEmail(tx, {
          userId: settled.item.teacher_id,
          dedupeKey: `payroll_item:${settled.item.id}:paid:${settled.item.teacher_id}`,
          title: `Đã chi trả thù lao tháng ${found.run.period_month}`,
          body: `Thù lao kỳ ${found.run.period_month} (${formatVndLabel(settled.item.final_payout_vnd)}) đã được chuyển khoản. Mã tham chiếu: ${input.payout_reference}.`,
          templateKey: 'payroll.paid',
          category: 'billing',
          actionUrl: '/teacher/thu-nhap',
          payload: {
            run_id: found.run.id,
            item_id: settled.item.id,
            period_month: found.run.period_month,
            final_payout_vnd: settled.item.final_payout_vnd,
            payout_reference: input.payout_reference,
          },
          now,
        });

        await appendAudit(tx, actor, 'payroll_item.settled', 'payroll_item', settled.item.id, {
          run_id: found.run.id,
          teacher_id: settled.item.teacher_id,
          payout_reference: input.payout_reference,
          final_payout_vnd: settled.item.final_payout_vnd,
          run_status: settled.runStatus,
          version: settled.item.version,
        });

        return {
          status: 200,
          body: settled.item,
        };
      },
      () => requirePermission(actor, 'payroll.manage'),
    );
  }

  async exportRunCsv(actor: Actor, runId: string): Promise<{ filename: string; body: string }> {
    requireAnyPermission(actor, 'payroll.manage', 'billing.view', 'billing.manage');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const run = required(await this.repo.findRunById(tx, runId));
      const items = await this.repo.listRunItems(tx, runId);
      return {
        filename: `payroll-${run.period_month}.csv`,
        body: buildPayrollCsv(run.period_month, items),
      };
    });
  }

  async listTeacherPayslips(actor: Actor) {
    requireRole(actor, 'teacher');
    const items = await this.repo.listTeacherPayslips(this.db, actor.id);
    return { items };
  }

  async getTeacherPayslipDetail(actor: Actor, runId: string) {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const payslip = required(await this.repo.findTeacherPayslip(tx, actor.id, runId));
      const window = vietnamMonthWindow(payslip.period_month);
      const rawLessons = await this.repo.listPayableLessonsForTeacherMonth(
        tx,
        actor.id,
        window.startIso,
        window.endIso,
      );
      const lessons = rawLessons.flatMap((lesson) => {
        const category = classifyPayableLesson(lesson.status, lesson.cancellation_policy);
        if (!category) return [];
        const payoutVnd =
          category === 'completed'
            ? computeBasePayoutVnd(lesson.duration_hours, payslip.hourly_rate_snapshot_vnd)
            : category === 'student_noshow'
              ? computeNoShowPayoutVnd(
                  lesson.duration_hours,
                  0,
                  payslip.hourly_rate_snapshot_vnd,
                  payslip.no_show_pay_ratio,
                  payslip.late_cancel_pay_ratio,
                )
              : computeNoShowPayoutVnd(
                  0,
                  lesson.duration_hours,
                  payslip.hourly_rate_snapshot_vnd,
                  payslip.no_show_pay_ratio,
                  payslip.late_cancel_pay_ratio,
                );
        return [
          {
            lesson_id: lesson.lesson_id,
            enrollment_id: lesson.enrollment_id,
            student_display_name: lesson.student_display_name,
            course_title: lesson.course_title,
            starts_at: lesson.starts_at,
            ends_at: lesson.ends_at,
            status: lesson.status,
            cancellation_policy: lesson.cancellation_policy,
            duration_hours: lesson.duration_hours,
            payout_category: category,
            payout_vnd: payoutVnd,
          },
        ];
      });

      return {
        ...payslip,
        bank_bin: payslip.bank_bin ?? null,
        bank_name: payslip.bank_name ?? null,
        bank_account_number: payslip.bank_account_number ?? null,
        bank_account_holder: payslip.bank_account_holder ?? null,
        lessons,
      };
    });
  }
}
