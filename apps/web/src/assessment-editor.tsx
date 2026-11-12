import { useEffect, useState } from 'react';
import { ApiError, request, useAction } from './api';
import type { Input } from './api';
import { assessmentSkills, loadAssessments, skillNames } from './assessment-data';
import type { Assessment, Skill } from './assessment-data';
import { AssessmentResult } from './competency-profile';
import { errorCode } from './copy';
import { focusField, uncertainWrite } from './setup-forms';
import { Field, Notice } from './ui';

type Values = {
  scores: Record<Skill, { score: string; rationale: string }>;
  comment: string;
  reason: string;
};
function initialValues(row?: Assessment): Values {
  return {
    scores: Object.fromEntries(
      assessmentSkills.map((skill) => {
        const value = row?.scores.find((item) => item.skill === skill);
        return [skill, { score: value?.score.toString() ?? '', rationale: value?.rationale ?? '' }];
      }),
    ) as Values['scores'],
    comment: row?.comment ?? '',
    reason: '',
  };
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
  const [values, setValues] = useState(() => initialValues(initial));
  const [version, setVersion] = useState(initial?.version ?? 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false),
    [latest, setLatest] = useState<Assessment>();
  const [pending, setPending] = useState<{
    before: string[];
    scores: Assessment['scores'];
    comment: string;
    reason: string;
  }>();
  const [matches, setMatches] = useState<Assessment[]>([]);
  const [message, setMessage] = useState('');
  const action = useAction();
  const title = correction ? 'Điều chỉnh kết quả' : initial ? 'Sửa bản nháp' : 'Thêm đánh giá';
  const locked = action.busy || Boolean(pending);
  useEffect(() => {
    document.getElementById('assessment-score-listening')?.focus();
  }, []);

  async function compareLatest() {
    if (initial) setLatest(await request<Assessment>('/assessments/' + initial.id));
  }

  async function reconcile(attempt: NonNullable<typeof pending>) {
    const rows = await loadAssessments(enrollmentId, AbortSignal.timeout(10_000));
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
          row.rubric_version === (initial?.rubric_version ?? 'internal-v1') &&
          (!correction || row.correction_reason === attempt.reason) &&
          row.scores.length === attempt.scores.length &&
          attempt.scores.every((score) =>
            row.scores.some(
              (item) =>
                item.skill === score.skill &&
                item.score === score.score &&
                item.rationale === score.rationale,
            ),
          )
        );
      }),
    );
  }

  return (
    <section className="panel assessment-editor" aria-labelledby="assessment-editor-title">
      <h2 id="assessment-editor-title">{title}</h2>
      <p className="muted">
        {correction
          ? 'Học viên tiếp tục thấy bản đã công bố cho đến khi công bố bản điều chỉnh.'
          : 'Có thể lưu khi chưa đủ bốn kỹ năng. Để trống điểm nếu chưa đánh giá kỹ năng đó.'}
      </p>
      <form
        noValidate
        onFocusCapture={(event) => {
          const target = event.target;
          const header = document.querySelector('.shell-header')?.getBoundingClientRect();
          const dock = document.querySelector('.nav-dock')?.getBoundingClientRect();
          const viewport = window.visualViewport;
          const top = Math.max(header?.bottom ?? 0, viewport?.offsetTop ?? 0) + 12;
          const bottom =
            Math.min(
              viewport ? viewport.offsetTop + viewport.height : innerHeight,
              dock && dock.top > innerHeight / 2 ? dock.top : innerHeight,
            ) - 12;
          const bounds = target.getBoundingClientRect();
          if (bounds.top < top || bounds.bottom > bottom)
            target.scrollIntoView({ block: 'center', behavior: 'instant' });
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (pending || conflict) return;
          const invalid: Record<string, string> = {};
          const scores: Assessment['scores'] = [];
          for (const skill of assessmentSkills) {
            const value = values.scores[skill],
              score = Number(value.score.replace(',', '.'));
            if (value.score.trim()) {
              if (
                !/^\d+(?:[.,]\d{1,2})?$/.test(value.score.trim()) ||
                !Number.isFinite(score) ||
                score < 0 ||
                score > 100
              )
                invalid['score-' + skill] = 'Nhập điểm từ 0 đến 100, tối đa hai chữ số thập phân.';
              else scores.push({ skill, score, rationale: value.rationale.trim() });
            } else if (value.rationale.trim())
              invalid['score-' + skill] =
                'Nhập điểm cho nhận xét này hoặc để trống cả điểm và nhận xét.';
            if (value.rationale.trim().length > 2000)
              invalid['rationale-' + skill] = 'Rút gọn nhận xét còn tối đa 2.000 ký tự.';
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
          const body: Input<'/api/v1/assessments'> = {
            enrollment_id: enrollmentId,
            rubric_version: 'internal-v1',
            scores,
            comment,
          };
          const edit: Input<'/api/v1/assessments/{id}', 'patch'> = { scores, comment, version };
          const correctionBody: Input<'/api/v1/assessments/{id}/corrections'> = {
            reason,
            scores,
            comment,
          };
          let sent = false;
          let before: string[] = [];
          void action.run(async () => {
            try {
              if (!initial || correction)
                before = (await loadAssessments(enrollmentId, AbortSignal.timeout(10_000))).map(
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
                const attempt = { before, scores, comment, reason };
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
                          : 'Nhập điểm từ 0 đến 100, tối đa hai chữ số thập phân.';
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
        <p className="muted">Thang điểm nội bộ · 0–100</p>
        {assessmentSkills.map((skill) => {
          const value = values.scores[skill];
          return (
            <fieldset className="assessment-entry" key={skill} disabled={locked}>
              <legend>{skillNames[skill]}</legend>
              <Field
                id={'assessment-score-' + skill}
                label={'Điểm ' + skillNames[skill]}
                error={errors['score-' + skill]}
              >
                <input
                  id={'assessment-score-' + skill}
                  inputMode="decimal"
                  maxLength={7}
                  value={value.score}
                  aria-invalid={Boolean(errors['score-' + skill])}
                  aria-describedby={
                    errors['score-' + skill] ? 'assessment-score-' + skill + '-error' : undefined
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
                <textarea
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
        })}
        <Field id="assessment-comment" label="Nhận xét chung" error={errors.comment}>
          <textarea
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
            <textarea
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
                  <summary>Bản mới trên hệ thống</summary>
                  <AssessmentResult assessment={latest} />
                </details>
                {latest.status === 'draft' ? (
                  <div className="form-actions">
                    <button
                      className="button secondary"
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
                    </button>
                    <button
                      className="button secondary"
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
                    </button>
                  </div>
                ) : (
                  <p>Bản này đã được công bố. Về danh sách đánh giá để tạo bản điều chỉnh.</p>
                )}
              </>
            ) : (
              <button
                className="button secondary"
                type="button"
                disabled={action.busy}
                onClick={() => void action.run(compareLatest)}
              >
                Tải bản mới
              </button>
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
              <button
                className="button secondary"
                type="button"
                disabled={action.busy}
                onClick={() => {
                  const row = matches[0];
                  if (row) saved(row, 'Đã mở bản nháp tìm thấy trên hệ thống.');
                }}
              >
                Mở bản nháp tìm thấy
              </button>
            ) : (
              <button
                className="button secondary"
                type="button"
                disabled={action.busy}
                onClick={() => void action.run(() => reconcile(pending))}
              >
                Kiểm tra bản lưu
              </button>
            )}
          </div>
        )}
        <div className="form-actions">
          <button className="button secondary" type="button" disabled={action.busy} onClick={close}>
            Về danh sách đánh giá
          </button>
          <button className="button primary" disabled={locked || conflict}>
            {action.busy ? 'Đang lưu…' : correction ? 'Lưu bản điều chỉnh' : 'Lưu bản nháp'}
          </button>
        </div>
      </form>
    </section>
  );
}
