import { useState } from 'react';
import type { RefObject } from 'react';
import { ActionForm, SelectField, TextField, textValue } from '@/components/live/action-form';
import { Button } from '@/components/ui/button';
import { record } from '@/lib/http/response';
import type { Workspace } from '../live-model';
import { planSkill, SKILL_OPTIONS } from './plan-model';
import { useStructureInput } from './use-structure-input';

const MAX_PLAN_CRITERIA = 20;
export function CriteriaEditor({
  workspace,
  version,
  onChange,
  reload,
  draftScope,
}: {
  workspace: Workspace;
  version: number;
  onChange: () => void;
  reload: () => void;
  draftScope?: RefObject<HTMLElement | null>;
}) {
  const initial = workspace.criteria.map((criterion) => ({
    key: criterion.id,
    code: criterion.code,
    label: criterion.label,
    skill: planSkill(record(criterion)['skill']),
  }));
  const [rows, setRows] = useState(() =>
    initial.length
      ? initial
      : [{ key: crypto.randomUUID(), code: '', label: '', skill: 'speaking' as const }],
  );
  const signature = rows.map((row) => row.key).join('|');
  const input = useStructureInput(signature);
  const plan = workspace.plan;
  if (!plan) return null;
  return (
    <div onInputCapture={onChange}>
      <h3 className="mb-4 font-semibold">Tiêu chí mục tiêu</h3>
      <ActionForm
        {...(draftScope ? { draftScope } : {})}
        label="Lưu tiêu chí"
        onSuccess={reload}
        action={(form, send) => {
          const criteria = rows.map((row) => ({
            competency_code: textValue(form, `code_${row.key}`),
            skill: planSkill(textValue(form, `criterion_skill_${row.key}`)),
            label: textValue(form, `label_${row.key}`),
          }));
          if (
            criteria.some((criterion) => !/^[a-z][a-z0-9_]{1,63}$/.test(criterion.competency_code))
          )
            throw new Error(
              'Mã năng lực cần 2–64 ký tự, bắt đầu bằng chữ thường, chỉ gồm chữ thường, số và gạch dưới.',
            );
          if (
            new Set(criteria.map((criterion) => criterion.competency_code)).size !== criteria.length
          )
            throw new Error('Mỗi tiêu chí cần một mã năng lực khác nhau.');
          return send('PUT', `/learning-plans/${plan.id}/criteria`, {
            version,
            criteria,
          });
        }}
      >
        <input ref={input} type="hidden" name="criteria_structure" value={signature} />
        {rows.map((row, index) => (
          <fieldset
            key={row.key}
            className="grid min-w-0 gap-4 rounded-lg border p-4 sm:grid-cols-2"
          >
            <legend className="px-1 text-sm font-semibold">Tiêu chí {index + 1}</legend>
            <div className="sm:col-span-2">
              <TextField
                name={`label_${row.key}`}
                label="Việc học viên cần làm được"
                value={row.label}
                maxLength={1000}
              />
            </div>
            <TextField
              name={`code_${row.key}`}
              label="Mã năng lực"
              value={row.code}
              maxLength={64}
            />
            <SelectField
              name={`criterion_skill_${row.key}`}
              label="Kỹ năng"
              defaultValue={row.skill}
            >
              {SKILL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectField>
            <Button
              type="button"
              variant="ghost"
              className="justify-self-start"
              disabled={rows.length <= 1}
              aria-label={`Xóa tiêu chí ${index + 1}`}
              onClick={() => {
                onChange();
                setRows((values) => values.filter((value) => value.key !== row.key));
              }}
            >
              Xóa tiêu chí
            </Button>
          </fieldset>
        ))}
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={rows.length >= MAX_PLAN_CRITERIA}
          onClick={() => {
            onChange();
            setRows((values) => [
              ...values,
              { key: crypto.randomUUID(), code: '', label: '', skill: 'speaking' },
            ]);
          }}
        >
          Thêm tiêu chí
        </Button>
      </ActionForm>
    </div>
  );
}
