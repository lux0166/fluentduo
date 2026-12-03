import { useEffect, useState } from 'react';
import { ApiError, request, timeoutSignal, useAction } from './api';
import { assessmentSkills, loadAssessments, skillNames } from './assessment-data';
import type { Assessment, Skill } from './assessment-data';
import { AssessmentResult } from './competency-profile';
import { errorCode } from './copy';
import {
  aggregateCriterionScoresClient,
  computeAssessmentOverallSummaryClient,
  computeWeightedIeltsWritingBandClient,
  FALLBACK_RUBRICS,
  formatNumberVi,
  formatScaleSubtitle,
  formatScoreWithUnit,
  localizeRubricCriterionDescription,
  localizeRubricCriterionTitle,
  parseScoreText,
  resolveRubricMetadata,
  scoreValidationMessage,
  taskCodesForSkill,
  taskDisplayLabel,
  useRubrics,
  validateScoreText,
} from './rubric-catalog';
import type { CriterionScorePayload, RubricDefinition } from './rubric-catalog';
import { focusField, uncertainWrite } from './setup-forms';
import { Field, Notice, useFormFocusVisibility } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import './rubrics.css';

type Values = {
  scores: Record<Skill, { score: string; rationale: string }>;
  criteria: Record<string, { score: string; rationale: string }>;
  tasks: Partial<Record<Skill, string>>;
  comment: string;
  reason: string;
};

function initialValues(row?: Assessment): Values {
  const criteria: Values['criteria'] = {};
  const tasks: Values['tasks'] = {};
  for (const item of row?.criterion_scores ?? []) {
    criteria[item.criterion_id] = {
      score: item.score.toString(),
      rationale: item.rationale,
    };
    if (!tasks[item.skill]) tasks[item.skill] = item.task_code;
  }
  return {
    scores: Object.fromEntries(
      assessmentSkills.map((skill) => {
        const value = row?.scores.find((item) => item.skill === skill);
        return [skill, { score: value?.score.toString() ?? '', rationale: value?.rationale ?? '' }];
      }),
    ) as Values['scores'],
    criteria,
    tasks,
    comment: row?.comment ?? '',
    reason: '',
  };
}

function sameCriterionScores(
  actual: Assessment['criterion_scores'] | undefined,
  expected: readonly CriterionScorePayload[],
): boolean {
  const rows = actual ?? [];
  if (rows.length !== expected.length) return false;
  return expected.every((item) =>
    rows.some(
      (row) =>
        row.criterion_id === item.criterion_id &&
        row.score === item.score &&
        row.rationale === item.rationale,
    ),
  );
}

export function AssessmentEditor({
  enrollmentId,
  initial,
  correction = false,
  close,
  saved,
}: {
  enrollmentId: string;
  initial?: Assessment | undefined;
  correction?: boolean;
  close: () => void;
  saved: (row: Assessment, message: string) => void;
}) {
  const rubricsState = useRubrics(Boolean(initial));
  const [rubricVersion, setRubricVersion] = useState(initial?.rubric_version ?? 'internal-v1');
  const [values, setValues] = useState(() => initialValues(initial));
  const [version, setVersion] = useState(initial?.version ?? 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false),
    [latest, setLatest] = useState<Assessment>();
  const [pending, setPending] = useState<{
    before: string[];
    rubricVersion: string;
    scores: Assessment['scores'];
    criterionScores: CriterionScorePayload[];
    comment: string;
    reason: string;
  }>();
  const [matches, setMatches] = useState<Assessment[]>([]);
  const [message, setMessage] = useState('');
  const [task1RefInput, setTask1RefInput] = useState('');
  const [task2RefInput, setTask2RefInput] = useState('');
  const action = useAction();
  const formFocus = useFormFocusVisibility();
  const title = correction ? 'Điều chỉnh kết quả' : initial ? 'Sửa bản nháp' : 'Thêm đánh giá';
  const locked = action.busy || Boolean(pending);

  const catalog = rubricsState.result.state === 'ready' ? rubricsState.result.data : [];
  const activeRubrics = catalog.filter((item) => item.active);
  const rubricDefinition: RubricDefinition | undefined = catalog.find(
    (item) => item.version === rubricVersion,
  );
  const rubricMeta = resolveRubricMetadata(rubricVersion, catalog, initial?.rubric);
  const isAnalytic =
    rubricMeta.aggregation_rule !== 'direct_skill' && Boolean(rubricDefinition?.criteria.length);

  useEffect(() => {
    document.getElementById('assessment-score-listening')?.focus();
  }, []);

  function resolvedTaskFor(skill: Skill): string | undefined {
    if (!rubricDefinition) return undefined;
    const options = taskCodesForSkill(rubricDefinition.criteria, skill);
    if (!options.length) return undefined;
    const chosen = values.tasks[skill];
    return chosen && options.includes(chosen) ? chosen : options[0];
  }

  async function compareLatest() {
    if (initial) setLatest(await request<Assessment>('/assessments/' + initial.id));
  }

  async function reconcile(attempt: NonNullable<typeof pending>) {
    const rows = await loadAssessments(enrollmentId, timeoutSignal());
    setMatches(
      rows.filter((row) => {
        const candidate =
          initial && !correction
            ? row.id === initial.id && row.version > version
            : !attempt.before.includes(row.id);
        return (
          candidate &&
          row.status === 'draft' &&
          row.comment === attempt.comment &&
          row.supersedes_id === (correction ? initial?.id : (initial?.supersedes_id ?? null)) &&
          row.rubric_version === attempt.rubricVersion &&
          (!correction || row.correction_reason === attempt.reason) &&
          row.scores.length === attempt.scores.length &&
          attempt.scores.every((score) =>
            row.scores.some(
              (item) =>
                item.skill === score.skill &&
                item.score === score.score &&
                item.rationale === score.rationale,
            ),
          ) &&
          sameCriterionScores(row.criterion_scores, attempt.criterionScores)
        );
      }),
    );
  }

  return (
    <Card className="assessment-editor" aria-labelledby="assessment-editor-title">
      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
        <h2
          id="assessment-editor-title"
          className="text-base font-semibold tracking-tight text-foreground"
        >
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">
          {correction
            ? 'Học viên tiếp tục thấy bản đã công bố cho đến khi công bố bản điều chỉnh.'
            : 'Có thể lưu khi chưa đủ bốn kỹ năng. Để trống điểm nếu chưa đánh giá kỹ năng đó.'}
        </p>
        <form
          noValidate
          {...formFocus}
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || conflict) return;
            const invalid: Record<string, string> = {};
            const scores: Assessment['scores'] = [];
            const criterionScores: CriterionScorePayload[] = [];

            if (isAnalytic && rubricDefinition) {
              for (const skill of assessmentSkills) {
                const skillValue = values.scores[skill];
                const taskCode = resolvedTaskFor(skill);
                const taskCriteria = rubricDefinition.criteria.filter(
                  (item) => item.skill === skill && item.task_code === taskCode,
                );
                const enteredNums: number[] = [];
                let anyEntered = false;

                for (const criterion of taskCriteria) {
                  const entry = values.criteria[criterion.id] ?? { score: '', rationale: '' };
                  if (entry.score.trim() || entry.rationale.trim()) anyEntered = true;
                  if (entry.score.trim()) {
                    const checked = validateScoreText(entry.score, rubricMeta);
                    if (checked.value === null) {
                      invalid['criterion-score-' + criterion.id] =
                        checked.error ?? scoreValidationMessage(rubricMeta);
                    } else {
                      enteredNums.push(checked.value);
                      criterionScores.push({
                        criterion_id: criterion.id,
                        score: checked.value,
                        rationale: entry.rationale.trim(),
                      });
                    }
                  } else if (entry.rationale.trim()) {
                    invalid['criterion-score-' + criterion.id] =
                      'Nhập điểm cho tiêu chí này hoặc để trống cả điểm và ghi chú.';
                  }
                  if (entry.rationale.trim().length > 2000) {
                    invalid['criterion-rationale-' + criterion.id] =
                      'Rút gọn ghi chú tiêu chí còn tối đa 2.000 ký tự.';
                  }
                }

                if (
                  (anyEntered || skillValue.rationale.trim()) &&
                  enteredNums.length < taskCriteria.length
                ) {
                  for (const criterion of taskCriteria) {
                    const entry = values.criteria[criterion.id];
                    if (!entry?.score.trim() && !invalid['criterion-score-' + criterion.id]) {
                      invalid['criterion-score-' + criterion.id] =
                        'Nhập đủ tất cả tiêu chí cho kỹ năng ' +
                        skillNames[skill] +
                        ' hoặc để trống cả kỹ năng.';
                    }
                  }
                } else if (enteredNums.length === taskCriteria.length && taskCriteria.length > 0) {
                  const computed = aggregateCriterionScoresClient(
                    enteredNums,
                    rubricMeta.aggregation_rule,
                  );
                  if (computed !== null) {
                    scores.push({
                      skill,
                      score: computed,
                      rationale: skillValue.rationale.trim(),
                    });
                  }
                }

                if (skillValue.rationale.trim().length > 2000) {
                  invalid['rationale-' + skill] = 'Rút gọn nhận xét còn tối đa 2.000 ký tự.';
                }
              }
            } else {
              for (const skill of assessmentSkills) {
                const value = values.scores[skill];
                if (value.score.trim()) {
                  const checked = validateScoreText(value.score, rubricMeta);
                  if (checked.value === null) {
                    invalid['score-' + skill] = checked.error ?? scoreValidationMessage(rubricMeta);
                  } else {
                    scores.push({ skill, score: checked.value, rationale: value.rationale.trim() });
                  }
                } else if (value.rationale.trim()) {
                  invalid['score-' + skill] =
                    'Nhập điểm cho nhận xét này hoặc để trống cả điểm và nhận xét.';
                }
                if (value.rationale.trim().length > 2000) {
                  invalid['rationale-' + skill] = 'Rút gọn nhận xét còn tối đa 2.000 ký tự.';
                }
              }
            }

            if (values.comment.trim().length > 5000)
              invalid.comment = 'Rút gọn nhận xét chung còn tối đa 5.000 ký tự.';
            if (correction && (!values.reason.trim() || values.reason.trim().length > 2000))
              invalid.reason = 'Nhập lý do điều chỉnh, tối đa 2.000 ký tự.';
            setErrors(invalid);
            focusField('assessment-', invalid);
            if (Object.keys(invalid).length) return;

            const comment = values.comment.trim(),
              reason = values.reason.trim();
            const body = {
              enrollment_id: enrollmentId,
              rubric_version: rubricVersion,
              scores,
              ...(isAnalytic ? { criterion_scores: criterionScores } : {}),
              comment,
            };
            const edit = {
              scores,
              ...(isAnalytic ? { criterion_scores: criterionScores } : {}),
              comment,
              version,
            };
            const correctionBody = {
              reason,
              scores,
              ...(isAnalytic ? { criterion_scores: criterionScores } : {}),
              comment,
            };
            let sent = false;
            let before: string[] = [];
            void action.run(async () => {
              try {
                if (!initial || correction)
                  before = (await loadAssessments(enrollmentId, timeoutSignal())).map(
                    (row) => row.id,
                  );
                sent = true;
                const row = await request<Assessment>(
                  initial
                    ? '/assessments/' + initial.id + (correction ? '/corrections' : '')
                    : '/assessments',
                  {
                    method: initial && !correction ? 'PATCH' : 'POST',
                    body: initial ? (correction ? correctionBody : edit) : body,
                  },
                );
                saved(
                  row,
                  correction
                    ? 'Đã lưu bản điều chỉnh. Học viên chưa thấy bản này cho đến khi bạn công bố.'
                    : 'Đã lưu bản nháp. Học viên chưa xem được bản này.',
                );
              } catch (error) {
                if (sent && uncertainWrite(error)) {
                  const attempt = {
                    before,
                    rubricVersion,
                    scores,
                    criterionScores,
                    comment,
                    reason,
                  };
                  setPending(attempt);
                  await reconcile(attempt);
                  return;
                }
                if (
                  errorCode(error) === 'VERSION_CONFLICT' ||
                  errorCode(error) === 'IMMUTABLE_PUBLISHED'
                ) {
                  setConflict(true);
                  await compareLatest();
                  return;
                }
                if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
                  const fields: Record<string, string> = {};
                  for (const issue of error.errors) {
                    const [name, index, property] = issue.path;
                    if (name === 'scores' && typeof index === 'number') {
                      const score = scores[index];
                      if (score)
                        fields[(property === 'rationale' ? 'rationale-' : 'score-') + score.skill] =
                          property === 'rationale'
                            ? 'Rút gọn nhận xét còn tối đa 2.000 ký tự.'
                            : scoreValidationMessage(rubricMeta);
                    } else if (name === 'criterion_scores' && typeof index === 'number') {
                      const item = criterionScores[index];
                      if (item) {
                        fields[
                          (property === 'rationale' ? 'criterion-rationale-' : 'criterion-score-') +
                            item.criterion_id
                        ] =
                          property === 'rationale'
                            ? 'Rút gọn ghi chú tiêu chí còn tối đa 2.000 ký tự.'
                            : scoreValidationMessage(rubricMeta);
                      }
                    } else if (name === 'reason')
                      fields.reason = 'Nhập lý do điều chỉnh, tối đa 2.000 ký tự.';
                    else if (name === 'comment')
                      fields.comment = 'Rút gọn nhận xét chung còn tối đa 5.000 ký tự.';
                  }
                  setErrors(fields);
                  focusField('assessment-', fields);
                  if (Object.keys(fields).length) return;
                }
                throw error;
              }
            });
          }}
        >
          {!initial && (
            <div className="rubric-selector-card">
              <Field id="assessment-rubric" label="Bộ tiêu chí đánh giá">
                <NativeSelect
                  id="assessment-rubric"
                  disabled={locked}
                  value={rubricVersion}
                  onChange={(event) => {
                    const nextVersion = event.target.value;
                    setRubricVersion(nextVersion);
                    setErrors({});
                    setValues((prev) => ({
                      ...initialValues(),
                      comment: prev.comment,
                      reason: prev.reason,
                    }));
                  }}
                >
                  {(activeRubrics.length
                    ? activeRubrics
                    : Object.values(FALLBACK_RUBRICS).filter(
                        (r) => r.version !== 'historical-demo-v0',
                      )
                  ).map((item) => (
                    <option key={item.version} value={item.version}>
                      {formatScaleSubtitle(item)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              {rubricMeta.review_status === 'pending_specialist_review' && (
                <Notice variant="warning">
                  Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính
                  thức.
                </Notice>
              )}
            </div>
          )}
          <p className="muted">{formatScaleSubtitle(rubricMeta)}</p>
          {initial && rubricMeta.review_status === 'pending_specialist_review' && (
            <Notice variant="warning">
              Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính thức.
            </Notice>
          )}
          {assessmentSkills.map((skill) => {
            const value = values.scores[skill];
            const taskOptions = rubricDefinition
              ? taskCodesForSkill(rubricDefinition.criteria, skill)
              : [];
            const chosenTask = resolvedTaskFor(skill);
            const taskCriteria =
              isAnalytic && rubricDefinition && chosenTask
                ? rubricDefinition.criteria.filter(
                    (item) => item.skill === skill && item.task_code === chosenTask,
                  )
                : [];

            if (!isAnalytic || !taskCriteria.length) {
              return (
                <fieldset className="assessment-entry" key={skill} disabled={locked}>
                  <legend>{skillNames[skill]}</legend>
                  <Field
                    id={'assessment-score-' + skill}
                    label={'Điểm ' + skillNames[skill]}
                    error={errors['score-' + skill]}
                  >
                    <TextInput
                      id={'assessment-score-' + skill}
                      inputMode="decimal"
                      maxLength={7}
                      value={value.score}
                      aria-invalid={Boolean(errors['score-' + skill])}
                      aria-describedby={
                        errors['score-' + skill]
                          ? 'assessment-score-' + skill + '-error'
                          : undefined
                      }
                      onChange={(event) =>
                        setValues({
                          ...values,
                          scores: {
                            ...values.scores,
                            [skill]: { ...value, score: event.target.value },
                          },
                        })
                      }
                    />
                  </Field>
                  <Field
                    id={'assessment-rationale-' + skill}
                    label={'Nhận xét ' + skillNames[skill]}
                    error={errors['rationale-' + skill]}
                  >
                    <Textarea
                      id={'assessment-rationale-' + skill}
                      rows={3}
                      maxLength={2000}
                      value={value.rationale}
                      aria-invalid={Boolean(errors['rationale-' + skill])}
                      aria-describedby={
                        errors['rationale-' + skill]
                          ? 'assessment-rationale-' + skill + '-error'
                          : undefined
                      }
                      onChange={(event) =>
                        setValues({
                          ...values,
                          scores: {
                            ...values.scores,
                            [skill]: { ...value, rationale: event.target.value },
                          },
                        })
                      }
                    />
                  </Field>
                </fieldset>
              );
            }

            const parsedCriterionNums = taskCriteria
              .map(
                (criterion) =>
                  validateScoreText(values.criteria[criterion.id]?.score ?? '', rubricMeta).value,
              )
              .filter((item): item is number => item !== null);
            const computedSkillScore =
              parsedCriterionNums.length === taskCriteria.length
                ? aggregateCriterionScoresClient(parsedCriterionNums, rubricMeta.aggregation_rule)
                : null;

            return (
              <fieldset className="assessment-entry" key={skill} disabled={locked}>
                <legend>{skillNames[skill]}</legend>
                <div>
                  <p className="muted">
                    {chosenTask ? taskDisplayLabel(chosenTask) : skillNames[skill]}
                  </p>
                  <div className="rubric-computed-score">
                    <span>Điểm {skillNames[skill]}</span>
                    <span>
                      {computedSkillScore !== null
                        ? formatScoreWithUnit(computedSkillScore, rubricMeta)
                        : 'Chưa đủ tiêu chí'}
                    </span>
                  </div>
                </div>
                <div>
                  {taskOptions.length > 1 && chosenTask && (
                    <Field id={'assessment-task-' + skill} label={'Dạng bài ' + skillNames[skill]}>
                      <NativeSelect
                        id={'assessment-task-' + skill}
                        value={chosenTask}
                        onChange={(event) => {
                          const nextTask = event.target.value;
                          const oldIds = new Set(
                            rubricDefinition?.criteria
                              .filter((item) => item.skill === skill && item.task_code !== nextTask)
                              .map((item) => item.id) ?? [],
                          );
                          setValues((prev) => {
                            const nextCriteria = { ...prev.criteria };
                            for (const oldId of oldIds) delete nextCriteria[oldId];
                            return {
                              ...prev,
                              tasks: { ...prev.tasks, [skill]: nextTask },
                              criteria: nextCriteria,
                            };
                          });
                        }}
                      >
                        {taskOptions.map((option) => (
                          <option key={option} value={option}>
                            {taskDisplayLabel(option)}
                          </option>
                        ))}
                      </NativeSelect>
                    </Field>
                  )}
                  <div className="rubric-criteria-grid">
                    {taskCriteria.map((criterion) => {
                      const entry = values.criteria[criterion.id] ?? { score: '', rationale: '' };
                      const scoreErr = errors['criterion-score-' + criterion.id];
                      const rationaleErr = errors['criterion-rationale-' + criterion.id];
                      const criterionTitle = localizeRubricCriterionTitle(
                        criterion.criterion_code,
                        criterion.title,
                        rubricVersion,
                      );
                      const criterionDescription = localizeRubricCriterionDescription(
                        criterion.criterion_code,
                        criterion.description,
                        rubricVersion,
                      );
                      return (
                        <div className="rubric-criterion-row" key={criterion.id}>
                          <Field
                            id={'assessment-criterion-score-' + criterion.id}
                            label={criterionTitle}
                            help={criterionDescription}
                            error={scoreErr}
                          >
                            <TextInput
                              id={'assessment-criterion-score-' + criterion.id}
                              inputMode="decimal"
                              maxLength={7}
                              value={entry.score}
                              aria-invalid={Boolean(scoreErr)}
                              aria-describedby={
                                scoreErr
                                  ? 'assessment-criterion-score-' + criterion.id + '-error'
                                  : undefined
                              }
                              onChange={(event) =>
                                setValues({
                                  ...values,
                                  criteria: {
                                    ...values.criteria,
                                    [criterion.id]: { ...entry, score: event.target.value },
                                  },
                                })
                              }
                            />
                          </Field>
                          <Field
                            id={'assessment-criterion-rationale-' + criterion.id}
                            label={'Ghi chú · ' + criterionTitle}
                            error={rationaleErr}
                          >
                            <Textarea
                              id={'assessment-criterion-rationale-' + criterion.id}
                              rows={2}
                              maxLength={2000}
                              value={entry.rationale}
                              aria-invalid={Boolean(rationaleErr)}
                              aria-describedby={
                                rationaleErr
                                  ? 'assessment-criterion-rationale-' + criterion.id + '-error'
                                  : undefined
                              }
                              onChange={(event) =>
                                setValues({
                                  ...values,
                                  criteria: {
                                    ...values.criteria,
                                    [criterion.id]: { ...entry, rationale: event.target.value },
                                  },
                                })
                              }
                            />
                          </Field>
                        </div>
                      );
                    })}
                  </div>
                  <Field
                    id={'assessment-rationale-' + skill}
                    label={'Nhận xét ' + skillNames[skill]}
                    error={errors['rationale-' + skill]}
                  >
                    <Textarea
                      id={'assessment-rationale-' + skill}
                      rows={3}
                      maxLength={2000}
                      value={value.rationale}
                      aria-invalid={Boolean(errors['rationale-' + skill])}
                      aria-describedby={
                        errors['rationale-' + skill]
                          ? 'assessment-rationale-' + skill + '-error'
                          : undefined
                      }
                      onChange={(event) =>
                        setValues({
                          ...values,
                          scores: {
                            ...values.scores,
                            [skill]: { ...value, rationale: event.target.value },
                          },
                        })
                      }
                    />
                  </Field>
                </div>
              </fieldset>
            );
          })}
          {(() => {
            const previewScores: { skill: Skill; score: number }[] = [];
            for (const skill of assessmentSkills) {
              if (isAnalytic && rubricDefinition) {
                const taskCode = resolvedTaskFor(skill);
                const taskCriteria = rubricDefinition.criteria.filter(
                  (item) => item.skill === skill && item.task_code === taskCode,
                );
                const nums: number[] = [];
                for (const criterion of taskCriteria) {
                  const raw = values.criteria[criterion.id]?.score ?? '';
                  const checked = raw.trim() ? validateScoreText(raw, rubricMeta) : { value: null };
                  if (checked.value !== null) nums.push(checked.value);
                }
                if (taskCriteria.length > 0 && nums.length === taskCriteria.length) {
                  const agg = aggregateCriterionScoresClient(nums, rubricMeta.aggregation_rule);
                  if (agg !== null) previewScores.push({ skill, score: agg });
                }
              } else {
                const raw = values.scores[skill].score;
                const checked = raw.trim() ? validateScoreText(raw, rubricMeta) : { value: null };
                if (checked.value !== null) previewScores.push({ skill, score: checked.value });
              }
            }
            const previewOverall = computeAssessmentOverallSummaryClient(rubricMeta, previewScores);
            const t1Num = parseScoreText(task1RefInput);
            const t2Num = parseScoreText(task2RefInput);
            const weightedWriting =
              t1Num !== null && t2Num !== null
                ? computeWeightedIeltsWritingBandClient(t1Num, t2Num)
                : null;
            return (
              <>
                {previewOverall && (
                  <div
                    className="rubric-computed-score"
                    data-testid="assessment-editor-overall-preview"
                    style={{ marginBottom: '1rem' }}
                  >
                    <span>
                      {rubricMeta.program === 'ielts_academic'
                        ? 'Dự kiến Overall Band (4 kỹ năng)'
                        : 'Dự kiến trung bình 4 kỹ năng'}
                    </span>
                    <span>
                      {formatScoreWithUnit(previewOverall.overall_score, rubricMeta)} · CEFR{' '}
                      {previewOverall.cefr_level}
                    </span>
                  </div>
                )}
                {rubricMeta.program === 'ielts_academic' && (
                  <details
                    className="rounded-xl border border-border bg-muted/20 p-4"
                    style={{ marginBottom: '1rem' }}
                    data-testid="ielts-writing-weighted-helper"
                  >
                    <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md font-medium text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                      Công cụ quy đổi tham khảo IELTS Writing (Task 1 × 1/3 + Task 2 × 2/3)
                    </summary>
                    <p className="muted" style={{ marginTop: '0.5rem' }}>
                      Mỗi lần đánh giá lưu 1 dạng bài Viết (Task 1 hoặc Task 2) theo tiêu chí chi
                      tiết. Giáo viên có thể nhập band hai bài để quy đổi điểm tổng Writing chuẩn
                      IELTS ghi vào nhận xét.
                    </p>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                        gap: '0.75rem',
                      }}
                    >
                      <Field id="ielts-ref-task1" label="Band Task 1 (1/3)">
                        <TextInput
                          id="ielts-ref-task1"
                          inputMode="decimal"
                          maxLength={4}
                          placeholder="6.0"
                          value={task1RefInput}
                          onChange={(e) => setTask1RefInput(e.target.value)}
                        />
                      </Field>
                      <Field id="ielts-ref-task2" label="Band Task 2 (2/3)">
                        <TextInput
                          id="ielts-ref-task2"
                          inputMode="decimal"
                          maxLength={4}
                          placeholder="7.0"
                          value={task2RefInput}
                          onChange={(e) => setTask2RefInput(e.target.value)}
                        />
                      </Field>
                    </div>
                    {weightedWriting !== null && (
                      <p style={{ marginTop: '0.5rem', marginBottom: 0 }}>
                        <strong>Band Writing tổng hợp (chuẩn IELTS):</strong> Band{' '}
                        {formatNumberVi(weightedWriting)}/9
                      </p>
                    )}
                  </details>
                )}
              </>
            );
          })()}
          <Field id="assessment-comment" label="Nhận xét chung" error={errors.comment}>
            <Textarea
              id="assessment-comment"
              rows={4}
              maxLength={5000}
              disabled={locked}
              value={values.comment}
              aria-invalid={Boolean(errors.comment)}
              aria-describedby={errors.comment ? 'assessment-comment-error' : undefined}
              onChange={(event) => setValues({ ...values, comment: event.target.value })}
            />
          </Field>
          {correction && (
            <Field id="assessment-reason" label="Lý do điều chỉnh" error={errors.reason}>
              <Textarea
                id="assessment-reason"
                rows={2}
                maxLength={2000}
                disabled={locked}
                value={values.reason}
                aria-invalid={Boolean(errors.reason)}
                aria-describedby={errors.reason ? 'assessment-reason-error' : undefined}
                onChange={(event) => setValues({ ...values, reason: event.target.value })}
              />
            </Field>
          )}
          {message && <Notice>{message}</Notice>}
          {action.error && <Notice error>{action.error}</Notice>}
          {conflict && (
            <div className="assessment-conflict" role="alert">
              <p>
                Bản nháp đã thay đổi ở phiên khác. Nội dung đang nhập vẫn được giữ. So sánh bản mới
                trước khi lưu.
              </p>
              {latest ? (
                <>
                  <details open>
                    <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md font-medium text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                      Bản mới trên hệ thống
                    </summary>
                    <AssessmentResult assessment={latest} />
                  </details>
                  {latest.status === 'draft' ? (
                    <div className="form-actions flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        type="button"
                        disabled={action.busy}
                        onClick={() => {
                          setValues(initialValues(latest));
                          setVersion(latest.version);
                          setErrors({});
                          setConflict(false);
                          setMessage('Đã nạp bản nháp mới trên hệ thống.');
                        }}
                      >
                        Nạp bản mới
                      </Button>
                      <Button
                        variant="outline"
                        type="button"
                        disabled={action.busy}
                        onClick={() => {
                          setVersion(latest.version);
                          setConflict(false);
                          setMessage(
                            'Đã giữ nội dung đang nhập. Lưu bản nháp sẽ thay thế nội dung bản mới vừa xem.',
                          );
                        }}
                      >
                        Dùng nội dung đang nhập
                      </Button>
                    </div>
                  ) : (
                    <p>Bản này đã được công bố. Về danh sách đánh giá để tạo bản điều chỉnh.</p>
                  )}
                </>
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
            <div className="assessment-conflict" role="status">
              <p>
                {matches.length === 1
                  ? 'Đã tìm thấy bản nháp cùng nội dung. Mở bản nháp để kiểm tra trước khi lưu thêm.'
                  : 'Chưa xác nhận được kết quả lưu. Nội dung đang nhập vẫn được giữ. Kiểm tra bản lưu trước khi gửi thêm.'}
              </p>
              {matches.length === 1 && matches[0] ? (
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
            <Button variant="outline" type="button" disabled={action.busy} onClick={close}>
              Hủy
            </Button>
            <Button type="submit" disabled={locked || conflict}>
              {action.busy ? 'Đang lưu…' : correction ? 'Lưu bản điều chỉnh' : 'Lưu bản nháp'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
