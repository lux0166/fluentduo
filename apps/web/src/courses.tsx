import { useState } from 'react';
import { IconPlus } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { focusField, serverFields, uncertainWrite, vnd } from './setup-forms';
import { Empty, Field, Heading, LoadState, Modal, Notice } from './ui';
import './setup.css';

export type Course = Output<'/api/v1/courses'>['items'][number];
const fieldCopy = {
  code: 'Nhập mã khóa học từ 1 đến 40 ký tự.',
  title: 'Nhập tên khóa học từ 1 đến 200 ký tự.',
  package_units: 'Nhập số buổi từ 1 đến 1.000, không nhập số lẻ.',
  price_vnd: 'Nhập học phí từ 0 đồng, không nhập phần thập phân.',
};

function CourseForm({ close, saved }: { close: () => void; saved: () => void }) {
  const [values, setValues] = useState({ code: '', title: '', package_units: '', price_vnd: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const action = useAction();
  return (
    <Modal title="Thêm khóa học" close={close} busy={action.busy} initialFocusId="course-code">
      <p className="muted">Số buổi và học phí này được lưu vào hồ sơ học khi chọn khóa học.</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const invalid: Record<string, string> = {};
          if (!values.code.trim() || values.code.trim().length > 40) invalid.code = fieldCopy.code;
          if (!values.title.trim() || values.title.trim().length > 200)
            invalid.title = fieldCopy.title;
          const units = Number(values.package_units),
            price = Number(values.price_vnd);
          if (!values.package_units.trim() || !Number.isInteger(units) || units < 1 || units > 1000)
            invalid.package_units = fieldCopy.package_units;
          if (!values.price_vnd.trim() || !Number.isSafeInteger(price) || price < 0)
            invalid.price_vnd = fieldCopy.price_vnd;
          setErrors(invalid);
          focusField('course-', invalid);
          if (Object.keys(invalid).length) return;
          const body: Input<'/api/v1/courses'> = {
            code: values.code.trim(),
            title: values.title.trim(),
            package_units: units,
            price_vnd: price,
          };
          void action.run(
            async () => {
              try {
                await request('/courses', { method: 'POST', body });
                saved();
              } catch (error) {
                const fields =
                  errorCode(error) === 'CODE_EXISTS'
                    ? {
                        code: 'Mã khóa học này đã được dùng. Hãy kiểm tra khóa học hiện có hoặc chọn mã khác.',
                      }
                    : serverFields(error, fieldCopy);
                setErrors(fields);
                focusField('course-', fields);
                throw error;
              }
            },
            (error) =>
              errorCode(error) === 'CODE_EXISTS' ||
              (errorCode(error) === 'VALIDATION_FAILED' &&
                Object.keys(serverFields(error, fieldCopy)).length)
                ? ''
                : uncertainWrite(error)
                  ? 'Chưa xác nhận được kết quả tạo khóa học. Thông tin đã nhập vẫn được giữ. Kiểm tra danh sách khóa học trước khi gửi lại.'
                  : errorMessage(error),
          );
        }}
      >
        {(Object.keys(fieldCopy) as (keyof typeof fieldCopy)[]).map((name) => (
          <Field
            key={name}
            id={'course-' + name}
            label={
              {
                code: 'Mã khóa học',
                title: 'Tên khóa học',
                package_units: 'Số buổi',
                price_vnd: 'Học phí (VND)',
              }[name]
            }
            error={errors[name]}
            help={
              name === 'package_units'
                ? 'Từ 1 đến 1.000 buổi.'
                : name === 'price_vnd'
                  ? 'Nhập số tiền bằng đồng, không dùng dấu phân cách.'
                  : undefined
            }
          >
            <input
              id={'course-' + name}
              value={values[name]}
              onChange={(event) => setValues({ ...values, [name]: event.target.value })}
              inputMode={name === 'package_units' || name === 'price_vnd' ? 'numeric' : undefined}
              maxLength={name === 'code' ? 40 : name === 'title' ? 200 : 16}
              aria-invalid={Boolean(errors[name])}
              aria-describedby={
                errors[name]
                  ? 'course-' + name + '-error'
                  : name === 'package_units' || name === 'price_vnd'
                    ? 'course-' + name + '-help'
                    : undefined
              }
              disabled={action.busy}
            />
          </Field>
        ))}
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Quay lại
          </button>
          <button className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang tạo…' : 'Tạo khóa học'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function Courses() {
  const [status, setStatus] = useState('active');
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const [creating, setCreating] = useState(false),
    [message, setMessage] = useState('');
  const { result, reload } = useLoad(`courses:${status}:${cursor ?? ''}`, (signal) => {
    const query = new URLSearchParams({ limit: '20' });
    if (status) query.set('status', status);
    if (cursor) query.set('cursor', cursor);
    return request<Output<'/api/v1/courses'>>('/courses?' + query.toString(), { signal });
  });
  return (
    <>
      <Heading
        title="Khóa học"
        description="Quản lý số buổi và học phí dùng khi tạo hồ sơ học."
        aside={
          <button className="button primary" onClick={() => setCreating(true)}>
            <IconPlus size={19} aria-hidden="true" />
            Thêm khóa học
          </button>
        }
      />
      {message && <Notice>{message}</Notice>}
      <section className="panel" aria-labelledby="course-list-title">
        <div className="panel-heading setup-list-heading">
          <h2 id="course-list-title">Danh sách khóa học</h2>
          <Field id="course-status" label="Trạng thái khóa học">
            <select
              id="course-status"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setCursors([undefined]);
              }}
            >
              <option value="active">Đang áp dụng</option>
              <option value="inactive">Ngừng áp dụng</option>
              <option value="">Tất cả trạng thái</option>
            </select>
          </Field>
        </div>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            {!result.data.items.length ? (
              <Empty>
                {status === 'inactive'
                  ? 'Chưa có khóa học ngừng áp dụng.'
                  : 'Chưa có khóa học theo bộ lọc này.'}
              </Empty>
            ) : (
              result.data.items.map((course) => (
                <article
                  key={course.id}
                  className="course-row"
                  aria-label={'Khóa học ' + course.title}
                >
                  <div>
                    <p className="eyebrow">{course.code}</p>
                    <h3>{course.title}</h3>
                  </div>
                  <dl className="course-facts">
                    <div>
                      <dt>Số buổi</dt>
                      <dd>{course.package_units} buổi</dd>
                    </div>
                    <div>
                      <dt>Học phí</dt>
                      <dd>{vnd.format(course.price_vnd)}</dd>
                    </div>
                    <div>
                      <dt>Trạng thái</dt>
                      <dd>
                        <span className={'pill' + (course.active ? ' positive' : '')}>
                          {course.active ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                        </span>
                      </dd>
                    </div>
                  </dl>
                </article>
              ))
            )}
            <nav className="setup-pagination" aria-label="Phân trang khóa học">
              <button
                className="button secondary"
                disabled={cursors.length === 1}
                onClick={() => setCursors(cursors.slice(0, -1))}
              >
                Trang trước
              </button>
              <span>Trang {cursors.length}</span>
              <button
                className="button secondary"
                disabled={!result.data.next_cursor}
                onClick={() => setCursors([...cursors, result.data.next_cursor ?? undefined])}
              >
                Trang sau
              </button>
            </nav>
          </>
        )}
      </section>
      {creating && (
        <CourseForm
          close={() => setCreating(false)}
          saved={() => {
            setCreating(false);
            setStatus('active');
            setCursors([undefined]);
            setMessage('Đã tạo khóa học. Bạn có thể chọn khóa học này khi tạo hồ sơ học.');
            reload();
          }}
        />
      )}
    </>
  );
}
