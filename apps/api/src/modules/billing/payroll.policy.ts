export type PayableLessonCategory = 'completed' | 'student_noshow' | 'late_cancel';

const FORMULA_PREFIX = /^[=+\-@\t\r]|^\s+[=+\-@]/;

export function classifyPayableLesson(
  status: string,
  cancellationPolicy: string | null | undefined,
): PayableLessonCategory | null {
  if (status === 'completed') return 'completed';
  if (status === 'no_show') return 'student_noshow';
  if (status === 'cancelled' && cancellationPolicy === 'late') return 'late_cancel';
  return null;
}

export function computeBasePayoutVnd(taughtHours: number, hourlyRateVnd: number): number {
  if (!Number.isFinite(taughtHours) || !Number.isFinite(hourlyRateVnd)) return 0;
  if (taughtHours <= 0 || hourlyRateVnd <= 0) return 0;
  return Math.round(taughtHours * hourlyRateVnd);
}

export function computeNoShowPayoutVnd(
  studentNoshowHours: number,
  lateCancelHours: number,
  hourlyRateVnd: number,
  noShowPayRatio: number,
  lateCancelPayRatio: number,
): number {
  if (!Number.isFinite(hourlyRateVnd) || hourlyRateVnd <= 0) return 0;
  const noshowPart =
    studentNoshowHours > 0 && noShowPayRatio > 0
      ? Math.round(studentNoshowHours * hourlyRateVnd * noShowPayRatio)
      : 0;
  const lateCancelPart =
    lateCancelHours > 0 && lateCancelPayRatio > 0
      ? Math.round(lateCancelHours * hourlyRateVnd * lateCancelPayRatio)
      : 0;
  return noshowPart + lateCancelPart;
}

export function computeFinalPayoutVnd(
  basePayoutVnd: number,
  noshowPayoutVnd: number,
  bonusVnd: number,
  deductionVnd: number,
): number {
  const gross = basePayoutVnd + noshowPayoutVnd + bonusVnd - deductionVnd;
  return Math.max(0, Math.round(gross));
}

export function computePayrollItemAmounts(input: {
  taughtHours: number;
  studentNoshowHours: number;
  lateCancelHours: number;
  hourlyRateSnapshotVnd: number;
  noShowPayRatio: number;
  lateCancelPayRatio: number;
  bonusVnd: number;
  deductionVnd: number;
}): {
  base_payout_vnd: number;
  noshow_payout_vnd: number;
  final_payout_vnd: number;
} {
  const base_payout_vnd = computeBasePayoutVnd(input.taughtHours, input.hourlyRateSnapshotVnd);
  const noshow_payout_vnd = computeNoShowPayoutVnd(
    input.studentNoshowHours,
    input.lateCancelHours,
    input.hourlyRateSnapshotVnd,
    input.noShowPayRatio,
    input.lateCancelPayRatio,
  );
  const final_payout_vnd = computeFinalPayoutVnd(
    base_payout_vnd,
    noshow_payout_vnd,
    input.bonusVnd,
    input.deductionVnd,
  );
  return { base_payout_vnd, noshow_payout_vnd, final_payout_vnd };
}

/** Escapes CSV cells while neutralizing spreadsheet formula-injection prefixes. */
export function sanitizeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let value = String(raw);
  if (FORMULA_PREFIX.test(value)) {
    value = `'${value}`;
  }
  if (/[",\n\r]/.test(value) || value.startsWith("'")) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export interface PayrollCsvRow {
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
  payout_status: string;
  payout_reference: string | null;
  bank_bin: string | null;
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_holder: string | null;
  paid_at: string | null;
}

export function buildPayrollCsv(periodMonth: string, rows: readonly PayrollCsvRow[]): string {
  const headers = [
    'period_month',
    'teacher_id',
    'teacher_display_name',
    'teacher_status',
    'completed_lessons',
    'student_noshow_lessons',
    'late_cancel_lessons',
    'taught_hours',
    'hourly_rate_snapshot_vnd',
    'base_payout_vnd',
    'noshow_payout_vnd',
    'bonus_vnd',
    'deduction_vnd',
    'adjustment_note',
    'final_payout_vnd',
    'payout_status',
    'payout_reference',
    'bank_bin',
    'bank_name',
    'bank_account_number',
    'bank_account_holder',
    'paid_at',
  ];
  const lines = [
    headers.map((header) => sanitizeCsvCell(header)).join(','),
    ...rows.map((row) =>
      [
        periodMonth,
        row.teacher_id,
        row.teacher_display_name,
        row.teacher_status,
        row.completed_lessons,
        row.student_noshow_lessons,
        row.late_cancel_lessons,
        row.taught_hours,
        row.hourly_rate_snapshot_vnd,
        row.base_payout_vnd,
        row.noshow_payout_vnd,
        row.bonus_vnd,
        row.deduction_vnd,
        row.adjustment_note,
        row.final_payout_vnd,
        row.payout_status,
        row.payout_reference,
        row.bank_bin,
        row.bank_name,
        row.bank_account_number,
        row.bank_account_holder,
        row.paid_at,
      ]
        .map((cell) => sanitizeCsvCell(cell))
        .join(','),
    ),
  ];
  return '\uFEFF' + lines.join('\r\n');
}
