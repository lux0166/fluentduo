import { useEffect, useState } from 'react';
import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { collectPages, request, timeoutSignal, useAction } from './api';
import type { Input, Plan } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import { errorCode } from './copy';
import { PlanContent } from './learning';
import {
  newPlanItem,
  planFieldErrors,
  planValues,
  samePlanContent,
  validatePlan,
} from './plan-form';
import type { PlanContentInput, PlanItemValues } from './plan-form';
import { focusField, uncertainWrite } from './setup-forms';
import type { RequiredAttainment, RubricMetadata } from './rubric-catalog';
import { Field, Notice, useFormFocusVisibility } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import './plan-editor.css';
import './rubrics.css';

export function PlanEditor({
  enrollmentId,
  initial,
  base,
  edit,
  rubric,
  close,
  saved,
}: {
  enrollmentId: string;
  initial: Plan | null;
  base: Plan | null;
  edit: boolean;
  rubric?: RubricMetadata | undefined;
  close: () => void;
  saved: (row: Plan, message: string) => void;
}) {
  const [values, setValues] = useState(() => planValues(initial));
  const [basePlan, setBasePlan] = useState(base),
    [version, setVersion] = useState(initial?.version ?? 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false),
    [latest, setLatest] = useState<Plan>(),
    [loadedLatest, setLoadedLatest] = useState(false);
  const [pending, setPending] = useState<PlanContentInput>(),
    [matches, setMatches] = useState<Plan[]>([]);
  const [message, setMessage] = useState('');
  const [focusId, setFocusId] = useState<string>();
  const action = useAction();
  const formFocus = useFormFocusVisibility();
  const locked = action.busy || Boolean(pending);
  useEffect(() => {
    document.getElementById('plan-goal')?.focus();
  }, []);
  useEffect(() => {
    if (focusId) {
      document.getElementById(focusId)?.focus();
      setFocusId(undefined);
    }
  }, [focusId]);
  async function loadPlans() {
    return collectPages<Plan>(
      '/enrollments/' + enrollmentId + '/learning-plans',
      {},
      timeoutSignal(),
    );
  }
  async function compareLatest() {
    const rows = await loadPlans();
    setLatest(edit ? rows.find((row) => row.id === initial?.id) : rows[0]);
    setLoadedLatest(true);
  }
  async function reconcile(data: PlanContentInput) {
    const rows = await loadPlans();
    setMatches(
      rows.filter(
        (row) =>
          row.status === 'draft' &&
          samePlanContent(row, data) &&
          (edit
            ? row.id === initial?.id && row.version > version
            : row.revision === (basePlan?.revision ?? 0) + 1),
      ),
    );
  }
  function changeItem(key: string, patch: Partial<PlanItemValues>) {
    setValues({
      ...values,
      items: values.items.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    });
  }
  function move(index: number, offset: number) {
    const items = [...values.items],
      item = items[index];
    if (!item || index + offset < 0 || index + offset >= items.length) return;
    items.splice(index, 1);
    items.splice(index + offset, 0, item);
    setValues({ ...values, items });
    setFocusId('plan-item-' + item.key + '-skill');
  }
  return (
    <Card className="plan-editor" aria-labelledby="plan-editor-title">
      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
        <h2
          id="plan-editor-title"
          className="text-base font-semibold tracking-tight text-foreground"
        >
          {edit ? 'Sửa bản nháp lộ trình' : basePlan ? 'Soạn phiên bản mới' : 'Soạn lộ trình'}
        </h2>
        <p className="text-sm text-muted-foreground">
          {edit
            ? 'Thay đổi chỉ được học viên xem sau khi bạn công bố.'
            : 'Lưu bản nháp để kiểm tra mục tiêu và nội dung trước khi công bố cho học viên.'}
        </p>
        <form
          noValidate
          {...formFocus}
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || conflict) return;
            const validated = validatePlan(values, rubric);
            setErrors(validated.errors);
            focusField('plan-', validated.errors);
            if (Object.keys(validated.errors).length) return;
            const data = validated.data;
            const create: Input<'/api/v1/enrollments/{id}/learning-plans'> = {
              ...data,
              base_plan_id: basePlan?.id ?? null,
              base_version: basePlan?.version ?? 0,
            };
            const patch: Input<'/api/v1/learning-plans/{id}', 'patch'> = { ...data, version };
            void action.run(async () => {
              try {
                const row = await request<Plan>(
                  edit
                    ? '/learning-plans/' + initial?.id
                    : '/enrollments/' + enrollmentId + '/learning-plans',
                  {
                    method: edit ? 'PATCH' : 'POST',
                    body: edit ? patch : create,
                  },
                );
                saved(row, 'Đã lưu bản nháp lộ trình. Học viên chưa xem được bản này.');
              } catch (error) {
                if (uncertainWrite(error)) {
                  setPending(data);
                  await reconcile(data);
                  return;
                }
                if (['VERSION_CONFLICT', 'IMMUTABLE_PUBLISHED'].includes(errorCode(error))) {
                  setConflict(true);
                  await compareLatest();
                  return;
                }
                const fields = planFieldErrors(error, values, rubric);
                setErrors(fields);
                focusField('plan-', fields);
                if (Object.keys(fields).length) return;
                throw error;
              }
            });
          }}
        >
          <Field id="plan-goal" label="Mục tiêu lộ trình" error={errors.goal}>
            <Textarea
              id="plan-goal"
              rows={3}
              maxLength={5000}
              value={values.goal}
              disabled={locked}
              aria-invalid={Boolean(errors.goal)}
              aria-describedby={errors.goal ? 'plan-goal-error' : undefined}
              onChange={(event) => setValues({ ...values, goal: event.target.value })}
            />
          </Field>
          <div className="section-heading">
            <h3>Nội dung học</h3>
            <p className="muted">Sắp xếp theo thứ tự học dự kiến.</p>
          </div>
          {errors.items && (
            <p id="plan-items" className="field-error" role="alert" tabIndex={-1}>
              {errors.items}
            </p>
          )}
          {values.items.map((item, index) => {
            const prefix = 'item-' + item.key + '-';
            const fieldProps = (name: string) => ({
              'aria-invalid': Boolean(errors[prefix + name]),
              'aria-describedby': errors[prefix + name]
                ? 'plan-' + prefix + name + '-error'
                : undefined,
            });
            return (
              <fieldset className="plan-entry" key={item.key} disabled={locked}>
                <legend>Nội dung {index + 1}</legend>
                <div className="plan-entry-actions flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="icon"
                    type="button"
                    aria-label={'Đưa nội dung ' + (index + 1) + ' lên'}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <IconArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    type="button"
                    aria-label={'Đưa nội dung ' + (index + 1) + ' xuống'}
                    disabled={index === values.items.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <IconArrowDown aria-hidden="true" />
                  </Button>
                  <Button
                    variant="outline"
                    type="button"
                    disabled={values.items.length === 1}
                    aria-label={'Xóa nội dung ' + (index + 1)}
                    onClick={() => {
                      const next = values.items[index + 1] ?? values.items[index - 1];
                      setValues({
                        ...values,
                        items: values.items.filter((row) => row.key !== item.key),
                      });
                      if (next) setFocusId('plan-item-' + next.key + '-skill');
                    }}
                  >
                    <IconTrash data-icon="inline-start" aria-hidden="true" />
                    Xóa
                  </Button>
                </div>
                {item.source_item_id && (
                  <div className="stage-notice">
                    <p>
                      Tiếp nối mục tiêu từ phiên bản trước. Bằng chứng đã ghi sẽ được giữ trong lịch
                      sử mục tiêu.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={locked}
                      onClick={() => changeItem(item.key, { source_item_id: null })}
                    >
                      Tạo mục tiêu độc lập
                    </Button>
                  </div>
                )}
                <Field
                  id={'plan-' + prefix + 'skill'}
                  label="Kỹ năng"
                  error={errors[prefix + 'skill']}
                >
                  <NativeSelect
                    id={'plan-' + prefix + 'skill'}
                    value={item.skill}
                    {...fieldProps('skill')}
                    onChange={(event) =>
                      changeItem(item.key, {
                        skill: event.target.value as PlanItemValues['skill'],
                        source_item_id: null,
                      })
                    }
                  >
                    <option value="">Chọn kỹ năng</option>
                    {assessmentSkills.map((skill) => (
                      <option key={skill} value={skill}>
                        {skillNames[skill]}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field
                  id={'plan-' + prefix + 'objective'}
                  label="Mục tiêu nội dung"
                  error={errors[prefix + 'objective']}
                >
                  <Textarea
                    id={'plan-' + prefix + 'objective'}
                    rows={3}
                    maxLength={2000}
                    value={item.objective}
                    {...fieldProps('objective')}
                    onChange={(event) => changeItem(item.key, { objective: event.target.value })}
                  />
                </Field>
                <div className="plan-target-fields">
                  <Field
                    id={'plan-' + prefix + 'target_score'}
                    label="Điểm mục tiêu (không bắt buộc)"
                    error={errors[prefix + 'target_score']}
                  >
                    <TextInput
                      id={'plan-' + prefix + 'target_score'}
                      inputMode="decimal"
                      maxLength={7}
                      value={item.target_score}
                      {...fieldProps('target_score')}
                      onChange={(event) =>
                        changeItem(item.key, { target_score: event.target.value })
                      }
                    />
                  </Field>
                  <Field
                    id={'plan-' + prefix + 'target_date'}
                    label="Ngày dự kiến (không bắt buộc)"
                    error={errors[prefix + 'target_date']}
                  >
                    <TextInput
                      id={'plan-' + prefix + 'target_date'}
                      type="date"
                      value={item.target_date}
                      {...fieldProps('target_date')}
                      onChange={(event) =>
                        changeItem(item.key, { target_date: event.target.value })
                      }
                    />
                  </Field>
                </div>
                <div className="plan-requirement-fields">
                  <Field
                    id={'plan-' + prefix + 'min_evidence_count'}
                    label="Số bằng chứng tối thiểu (không bắt buộc)"
                    error={errors[prefix + 'min_evidence_count']}
                  >
                    <TextInput
                      id={'plan-' + prefix + 'min_evidence_count'}
                      inputMode="numeric"
                      maxLength={3}
                      value={item.min_evidence_count ?? ''}
                      {...fieldProps('min_evidence_count')}
                      onChange={(event) =>
                        changeItem(item.key, { min_evidence_count: event.target.value })
                      }
                    />
                  </Field>
                  <Field id={'plan-' + prefix + 'required_attainment'} label="Mức đạt yêu cầu">
                    <NativeSelect
                      id={'plan-' + prefix + 'required_attainment'}
                      value={item.required_attainment ?? 'independent'}
                      disabled={!(item.min_evidence_count ?? '').trim()}
                      onChange={(event) =>
                        changeItem(item.key, {
                          required_attainment: event.target.value as RequiredAttainment,
                        })
                      }
                    >
                      <option value="independent">Tự thực hiện</option>
                      <option value="with_support">Thực hiện khi có hỗ trợ</option>
                    </NativeSelect>
                  </Field>
                </div>
              </fieldset>
            );
          })}
          <Button
            variant="outline"
            className="plan-add-item"
            type="button"
            disabled={locked || values.items.length >= 100}
            onClick={() => {
              const item = newPlanItem();
              setValues({ ...values, items: [...values.items, item] });
              setFocusId('plan-item-' + item.key + '-skill');
            }}
          >
            <IconPlus data-icon="inline-start" aria-hidden="true" />
            Thêm nội dung
          </Button>
          {message && <Notice>{message}</Notice>}
          {action.error && <Notice error>{action.error}</Notice>}
          {conflict && (
            <div className="plan-conflict" role="alert">
              <p>
                Lộ trình đã thay đổi ở phiên khác. Nội dung đang soạn vẫn được giữ. So sánh bản mới
                trước khi lưu.
              </p>
              {latest ? (
                <>
                  <details open>
                    <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md font-medium text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                      Bản mới trên hệ thống
                    </summary>
                    <PlanContent plan={latest} rubric={rubric} />
                  </details>
                  {!edit || latest.status === 'draft' ? (
                    <div className="form-actions flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={action.busy}
                        onClick={() => {
                          setValues(planValues(latest));
                          setErrors({});
                          if (edit) setVersion(latest.version);
                          else setBasePlan(latest);
                          setConflict(false);
                          setMessage('Đã nạp nội dung bản mới trên hệ thống.');
                        }}
                      >
                        Nạp bản mới
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={action.busy}
                        onClick={() => {
                          if (edit) setVersion(latest.version);
                          else setBasePlan(latest);
                          setConflict(false);
                          setMessage(
                            edit
                              ? 'Đã giữ nội dung đang soạn. Lưu sẽ thay thế nội dung bản nháp vừa xem.'
                              : 'Đã giữ nội dung đang soạn. Lưu sẽ tạo bản nháp phiên bản ' +
                                  (latest.revision + 1) +
                                  '; bản hiện có được giữ nguyên.',
                          );
                        }}
                      >
                        Dùng nội dung đang soạn
                      </Button>
                    </div>
                  ) : (
                    <p>Bản này đã được công bố. Về lộ trình để tạo phiên bản mới.</p>
                  )}
                </>
              ) : loadedLatest ? (
                <p>Không tìm thấy bản lộ trình để đối chiếu. Về lộ trình để kiểm tra lại hồ sơ.</p>
              ) : (
                <Button
                  variant="outline"
                  type="button"
                  disabled={action.busy}
                  onClick={() => void action.run(compareLatest)}
                >
                  Tải bản mới
                </Button>
              )}
            </div>
          )}
          {pending && (
            <div className="plan-conflict" role="status">
              <p>
                {matches.length === 1
                  ? 'Đã tìm thấy bản nháp cùng nội dung. Mở bản nháp để kiểm tra trước khi lưu thêm.'
                  : 'Chưa xác nhận được kết quả lưu. Nội dung đang soạn vẫn được giữ. Kiểm tra bản lưu trước khi gửi thêm.'}
              </p>
              {matches.length === 1 ? (
                <Button
                  variant="outline"
                  type="button"
                  disabled={action.busy}
                  onClick={() => {
                    const row = matches[0];
                    if (row) saved(row, 'Đã mở bản nháp tìm thấy trên hệ thống.');
                  }}
                >
                  Mở bản nháp tìm thấy
                </Button>
              ) : (
                <Button
                  variant="outline"
                  type="button"
                  disabled={action.busy}
                  onClick={() => void action.run(() => reconcile(pending))}
                >
                  Kiểm tra bản lưu
                </Button>
              )}
            </div>
          )}
          <div className="form-actions flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
              Hủy
            </Button>
            <Button type="submit" disabled={locked || conflict}>
              {action.busy ? 'Đang lưu…' : 'Lưu bản nháp'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
