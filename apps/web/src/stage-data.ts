import type { Output, Plan } from './api';
import { skillNames } from './assessment-data';
import {
  DEFAULT_NUMERIC_SCALE_RUBRIC,
  formatNumberVi,
  scoreValidationMessage,
  toHundredths,
  validateScoreText,
} from './rubric-catalog';
import type { RubricMetadata } from './rubric-catalog';

export type StageTargetRubric = Pick<
  RubricMetadata,
  'scale_min' | 'scale_max' | 'step' | 'unit_label'
>;
const DEFAULT_STAGE_RUBRIC: StageTargetRubric = DEFAULT_NUMERIC_SCALE_RUBRIC;

export function maxTargetBoostForRubric(rubric: StageTargetRubric = DEFAULT_STAGE_RUBRIC): number {
  return Math.min(20, Math.max(0, rubric.scale_max - rubric.scale_min));
}

function boostScoreOnScale(
  score: number,
  boost: number,
  rubric: StageTargetRubric = DEFAULT_STAGE_RUBRIC,
): number {
  const minH = toHundredths(rubric.scale_min);
  const maxH = toHundredths(rubric.scale_max);
  const stepH = toHundredths(rubric.step);
  const rawH = toHundredths(score + boost);
  if (minH === null || maxH === null || stepH === null || stepH <= 0 || rawH === null) {
    return Math.min(
      rubric.scale_max,
      Math.max(rubric.scale_min, Math.round((score + boost) * 100) / 100),
    );
  }
  const boundedH = Math.min(maxH, Math.max(minH, rawH));
  const maxSteps = Math.floor((maxH - minH) / stepH);
  const steps = Math.min(maxSteps, Math.max(0, Math.round((boundedH - minH) / stepH)));
  return (minH + steps * stepH) / 100;
}

export type StageReport = Output<'/api/v1/learning-plans/{id}/stage-progress'>;
export type StageItem = StageReport['items'][number];
export type AdaptationMode = 'pace_delay' | 'skill_gap' | 'accelerated';

export interface RemedialStepDraft {
  objective: string;
  target_score: string;
  target_date: string;
}

export const adaptationModeNames: Record<AdaptationMode, string> = {
  pace_delay: 'Gia hạn nhịp độ',
  skill_gap: 'Bù lỗ hổng kỹ năng',
  accelerated: 'Tăng tốc mục tiêu',
};

export const stageNames = {
  not_started: 'Chưa bắt đầu',
  in_progress: 'Đang học',
  completed: 'Đã hoàn thành',
};

const calendarFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'UTC',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export function stageDate(value: string) {
  return calendarFormat.format(new Date(value + 'T00:00:00Z'));
}

export function isCalendarDate(value: string) {
  const clean = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  const parsed = new Date(clean + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === clean;
}

export function shiftCalendar(value: string, days: number) {
  const date = new Date(value + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() > 9999)
    throw new RangeError('TARGET_DATE_OUT_OF_RANGE');
  return date.toISOString().slice(0, 10);
}

export function parseIntInRange(value: string, min: number, max: number) {
  const text = value.trim(),
    parsed = Number(text);
  return /^\d+$/.test(text) && Number.isInteger(parsed) && parsed >= min && parsed <= max
    ? parsed
    : null;
}

export function parseShiftDays(value: string) {
  return parseIntInRange(value, 1, 365);
}

function parseBoundedDecimal(value: string, max: number) {
  const clean = value.trim().replace(',', '.');
  if (!clean) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) return undefined;
  const num = Number(clean);
  return Number.isFinite(num) && num >= 0 && num <= max ? num : undefined;
}

function validateReason(reason: string, errors: Record<string, string>, message: string) {
  const clean = reason.trim();
  if (!clean || clean.length > 2000) errors.reason = message;
  return clean;
}

export function validateAdaptation(daysText: string, reason: string) {
  const days = parseShiftDays(daysText),
    errors: Record<string, string> = {};
  if (days === null) errors.shift_days = 'Nhập số ngày nguyên từ 1 đến 365.';
  const cleanReason = validateReason(reason, errors, 'Nhập lý do gia hạn từ 1 đến 2.000 ký tự.');
  return {
    errors,
    data:
      days !== null && !Object.keys(errors).length
        ? { shift_days: days, reason: cleanReason }
        : undefined,
  };
}

export function validatePaceDelayAdaptation(
  daysText: string,
  reason: string,
  anchorMissingFrom: string,
) {
  const base = validateAdaptation(daysText, reason);
  const anchor = anchorMissingFrom.trim();
  if (anchor && !isCalendarDate(anchor))
    base.errors.anchor_missing_dates_from = 'Chọn ngày hợp lệ theo định dạng YYYY-MM-DD.';
  if (!base.data || Object.keys(base.errors).length) return { errors: base.errors };
  return {
    errors: base.errors,
    data: {
      mode: 'pace_delay' as const,
      ...base.data,
      ...(anchor ? { anchor_missing_dates_from: anchor } : {}),
    },
  };
}

export function paceDelayPreview(report: StageReport, days: number, anchorMissingFrom?: string) {
  const anchor =
    anchorMissingFrom && isCalendarDate(anchorMissingFrom) ? anchorMissingFrom.trim() : '';
  let anchorIndex = 0;
  return report.items
    .filter((item) => item.status !== 'completed')
    .map((item) => {
      let nextDate: string | null = null;
      if (item.target_date) nextDate = shiftCalendar(item.target_date, days);
      else if (anchor) {
        nextDate = shiftCalendar(anchor, anchorIndex * 7);
        anchorIndex++;
      }
      return { ...item, next_date: nextDate };
    });
}

export function adaptationPreview(report: StageReport, days: number) {
  return paceDelayPreview(report, days);
}

export function validateSkillGapAdaptation(
  splitItemId: string,
  steps: readonly RemedialStepDraft[],
  laterShiftText: string,
  reason: string,
  rubric: StageTargetRubric = DEFAULT_STAGE_RUBRIC,
) {
  const errors: Record<string, string> = {};
  if (!splitItemId.trim()) errors.split_item_id = 'Chọn một mục tiêu chưa hoàn thành để chia nhỏ.';
  const laterShift = laterShiftText.trim() === '' ? 0 : parseIntInRange(laterShiftText, 0, 180);
  if (laterShift === null) errors.shift_days = 'Nhập số ngày nguyên từ 0 đến 180.';
  if (steps.length < 2 || steps.length > 3)
    errors.remedial_steps = 'Cần từ 2 đến 3 bước bù lỗ hổng kỹ năng.';
  const parsedSteps: {
    objective: string;
    target_score: number | null;
    target_date: string | null;
  }[] = [];
  steps.forEach((step, idx) => {
    const obj = step.objective.trim();
    if (!obj || obj.length > 2000)
      errors[`step_${idx}_objective`] = 'Nhập nội dung bước bù từ 1 đến 2.000 ký tự.';
    const rawScore = step.target_score.trim();
    let score: number | null | undefined = null;
    if (rawScore) {
      const checked = validateScoreText(rawScore, rubric);
      if (checked.value === null) {
        score = undefined;
        errors[`step_${idx}_target_score`] = scoreValidationMessage(rubric);
      } else {
        score = checked.value;
      }
    }
    const rawDate = step.target_date.trim();
    if (rawDate && !isCalendarDate(rawDate))
      errors[`step_${idx}_target_date`] = 'Chọn ngày dự kiến hợp lệ (YYYY-MM-DD).';
    if (obj && score !== undefined && (!rawDate || isCalendarDate(rawDate)))
      parsedSteps.push({
        objective: obj,
        target_score: score,
        target_date: rawDate || null,
      });
  });
  const cleanReason = validateReason(reason, errors, 'Nhập lý do điều chỉnh từ 1 đến 2.000 ký tự.');
  if (Object.keys(errors).length || laterShift === null) return { errors };
  return {
    errors,
    data: {
      mode: 'skill_gap' as const,
      split_item_id: splitItemId,
      remedial_steps: parsedSteps,
      ...(laterShift > 0 ? { shift_days: laterShift } : {}),
      reason: cleanReason,
    },
  };
}

export interface SkillGapPreviewRow {
  key: string;
  objective: string;
  subtitle: string;
  target_date: string | null;
  next_date: string | null;
  isRemedial: boolean;
}

export function skillGapPreview(
  report: StageReport,
  planItems: readonly Plan['items'][number][],
  splitItemId: string,
  steps: readonly RemedialStepDraft[],
  laterShift: number,
): SkillGapPreviewRow[] {
  const byId = new Map(planItems.map((item) => [item.id, item]));
  const targetStage = report.items.find(
    (item) => item.item_id === splitItemId && item.status !== 'completed',
  );
  const rows: SkillGapPreviewRow[] = [];
  for (const stage of report.items) {
    if (stage.status === 'completed') continue;
    const planItem = byId.get(stage.item_id);
    if (stage.item_id === targetStage?.item_id) {
      const skillText = planItem ? skillNames[planItem.skill] : '';
      steps.forEach((step, idx) => {
        const cleanDate = isCalendarDate(step.target_date) ? step.target_date.trim() : null;
        rows.push({
          key: `remedial-${idx}`,
          objective: step.objective.trim() || `Bước bù ${idx + 1}`,
          subtitle: `Bước bù ${idx + 1}${skillText ? ` · ${skillText}` : ''}`,
          target_date: null,
          next_date: cleanDate,
          isRemedial: true,
        });
      });
      continue;
    }
    const afterTarget = targetStage ? stage.sequence_no > targetStage.sequence_no : false;
    const nextDate =
      afterTarget && laterShift > 0 && stage.target_date
        ? shiftCalendar(stage.target_date, laterShift)
        : stage.target_date;
    rows.push({
      key: stage.item_id,
      objective: stage.objective,
      subtitle: `Trạng thái hiện tại: ${stageNames[stage.status]}`,
      target_date: stage.target_date,
      next_date: nextDate,
      isRemedial: false,
    });
  }
  return rows;
}

export function validateAcceleratedAdaptation(
  advanceDaysText: string,
  scoreBoostText: string,
  reason: string,
  rubric: StageTargetRubric = DEFAULT_STAGE_RUBRIC,
) {
  const errors: Record<string, string> = {};
  const advanceDays = parseIntInRange(advanceDaysText, 1, 180);
  if (advanceDays === null) errors.advance_days = 'Nhập số ngày nguyên từ 1 đến 180.';
  const maxBoost = maxTargetBoostForRubric(rubric);
  const boost = parseBoundedDecimal(scoreBoostText, maxBoost);
  if (boost === undefined)
    errors.target_score_boost = `Nhập mức tăng từ 0 đến ${formatNumberVi(maxBoost)} ${rubric.unit_label} (tối đa 2 chữ số thập phân).`;
  const cleanReason = validateReason(reason, errors, 'Nhập lý do điều chỉnh từ 1 đến 2.000 ký tự.');
  if (Object.keys(errors).length || advanceDays === null || boost === undefined) return { errors };
  return {
    errors,
    data: {
      mode: 'accelerated' as const,
      advance_days: advanceDays,
      ...(boost !== null && boost > 0 ? { target_score_boost: boost } : {}),
      reason: cleanReason,
    },
  };
}

export function acceleratedPreview(
  report: StageReport,
  planItems: readonly Plan['items'][number][],
  advanceDays: number,
  boost: number,
  rubric: StageTargetRubric = DEFAULT_STAGE_RUBRIC,
) {
  const byId = new Map(planItems.map((item) => [item.id, item]));
  return report.items
    .filter((item) => item.status !== 'completed')
    .map((item) => {
      let nextDate: string | null = null;
      if (item.target_date) {
        const shifted = shiftCalendar(item.target_date, -advanceDays);
        nextDate = shifted < report.as_of_date ? report.as_of_date : shifted;
      }
      const planItem = byId.get(item.item_id);
      const targetScore = planItem?.target_score ?? null;
      const nextScore = targetScore !== null ? boostScoreOnScale(targetScore, boost, rubric) : null;
      return { ...item, next_date: nextDate, target_score: targetScore, next_score: nextScore };
    });
}

export function stageSnapshot(report: StageReport) {
  return JSON.stringify(
    report.items.map((item) => [item.item_id, item.status, item.version, item.target_date]),
  );
}
