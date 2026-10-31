import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TextField, SelectField } from '@/components/live/action-form';
import { SKILL_OPTIONS } from './plan-model';
import type { PlanStage } from './plan-model';
import { useStructureInput } from './use-structure-input';

// Matches planInput.items in the transport contract.
const MAX_PLAN_STAGES = 100;
export interface StageRow {
  key: string;
  item: PlanStage | null;
}
export function useStageRows(items: PlanStage[]) {
  return useState<StageRow[]>(() =>
    items.length
      ? items.map((item) => ({ key: item.id, item }))
      : [{ key: crypto.randomUUID(), item: null }],
  );
}
export function StageFields({
  rows,
  onRowsChange,
}: {
  rows: StageRow[];
  onRowsChange: (rows: StageRow[]) => void;
}) {
  const signature = rows.map((row) => row.key).join('|');
  const structureInput = useStructureInput(signature);
  return (
    <>
      <input ref={structureInput} type="hidden" name="stage_structure" value={signature} />
      {rows.map(({ key, item }, index) => (
        <fieldset
          key={key}
          className="grid min-w-0 gap-4 rounded-lg border p-4 sm:grid-cols-2"
          data-plan-stage={index + 1}
        >
          <legend className="px-1 text-sm font-semibold">Chặng {index + 1}</legend>
          <div className="sm:col-span-2">
            <TextField
              name={`objective_${key}`}
              label="Nội dung chặng"
              value={item?.objective}
              maxLength={2000}
            />
          </div>
          <SelectField
            name={`skill_${key}`}
            label="Kỹ năng"
            defaultValue={item?.skill ?? 'speaking'}
          >
            {SKILL_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectField>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Mốc thời gian <span className="sr-only">chặng {index + 1}</span>
            <Input type="date" name={`date_${key}`} defaultValue={item?.targetDate ?? ''} />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Điểm mục tiêu (không bắt buộc)
            <Input
              type="number"
              min={0}
              max={100}
              step="0.01"
              name={`score_${key}`}
              defaultValue={item?.targetScore ?? ''}
            />
          </label>
          <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              disabled={index === 0}
              aria-label={`Đưa chặng ${index + 1} lên`}
              onClick={() => {
                const next = [...rows];
                const previous = next[index - 1];
                const current = next[index];
                if (previous && current) {
                  next[index - 1] = current;
                  next[index] = previous;
                  onRowsChange(next);
                }
              }}
            >
              Đưa lên
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={index === rows.length - 1}
              aria-label={`Đưa chặng ${index + 1} xuống`}
              onClick={() => {
                const next = [...rows];
                const after = next[index + 1];
                const current = next[index];
                if (after && current) {
                  next[index + 1] = current;
                  next[index] = after;
                  onRowsChange(next);
                }
              }}
            >
              Đưa xuống
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={rows.length <= 1}
              aria-label={`Xóa chặng ${index + 1}`}
              onClick={() => onRowsChange(rows.filter((row) => row.key !== key))}
            >
              Xóa chặng
            </Button>
          </div>
        </fieldset>
      ))}
      <Button
        className="self-start"
        type="button"
        variant="outline"
        disabled={rows.length >= MAX_PLAN_STAGES}
        onClick={() => onRowsChange([...rows, { key: crypto.randomUUID(), item: null }])}
      >
        Thêm chặng
      </Button>
    </>
  );
}
