import { useState } from 'react';
import { useParams } from 'react-router';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { usePageCursor } from './cursor-history';
import { calendarDate, timeLabel } from './dates';
import { Empty, Field, Heading, LoadState, PageControls, TextLink } from './ui';

type Jobs = Output<'/api/v1/ai-jobs'>;
type Job = Output<'/api/v1/ai-jobs/{id}'>;
const taskName: Record<Job['task_kind'], string> = {
  assignment_suggestion: 'Gợi ý bài tập',
  plan_adaptation_suggestion: 'Gợi ý điều chỉnh lộ trình',
  writing_review: 'Gợi ý chấm bài viết',
};
const statusName: Record<Job['status'], string> = {
  queued: 'Đang chờ',
  running: 'Đang xử lý',
  succeeded: 'Hoàn tất',
  failed: 'Thất bại',
  stale: 'Dữ liệu đã thay đổi',
  cancelled: 'Đã hủy',
};
const timestamp = (value: string | null) =>
  value ? calendarDate(value) + ' · ' + timeLabel(value) : 'Chưa có';

export function AdminAiJobs() {
  const [status, setStatus] = useState('');
  const [task, setTask] = useState('');
  const pages = usePageCursor();
  const path = listPath('/ai-jobs', {
    status: status || undefined,
    task_kind: task || undefined,
    limit: '25',
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path, (signal) => request<Jobs>(path, { signal }));
  const next = result.state === 'ready' ? result.data.next_cursor : null;
  return (
    <>
      <Heading
        title="Giám sát tác vụ AI"
        description="Theo dõi trạng thái xử lý, lỗi và lượt sử dụng của tài khoản."
        aside={
          <button type="button" className="button secondary" onClick={reload}>
            Làm mới
          </button>
        }
      />
      <section className="panel" aria-label="Danh sách tác vụ AI">
        <div className="form-grid">
          <Field id="ai-monitor-task" label="Loại tác vụ">
            <select
              id="ai-monitor-task"
              value={task}
              onChange={(event) => {
                setTask(event.target.value);
                pages.reset();
              }}
            >
              <option value="">Tất cả loại tác vụ</option>
              {Object.entries(taskName).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field id="ai-monitor-status" label="Trạng thái">
            <select
              id="ai-monitor-status"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                pages.reset();
              }}
            >
              <option value="">Tất cả trạng thái</option>
              {Object.entries(statusName).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            <p className="muted">
              AI {result.data.ai_enabled ? 'đang bật' : 'đang tắt'} · Lượt của tài khoản hôm nay{' '}
              {result.data.used_today}/{result.data.daily_limit}
            </p>
            {result.data.items.length ? (
              result.data.items.map((job) => (
                <div className="list-row payment-row" key={job.id}>
                  <div className="row-copy">
                    <strong>{taskName[job.task_kind]}</strong>
                    <span>
                      {timestamp(job.created_at)} · {job.provider} / {job.model}
                    </span>
                    {job.error_code && <span>{job.error_code}</span>}
                  </div>
                  <span className="pill">{statusName[job.status]}</span>
                  <TextLink to={'/admin/tac-vu-ai/' + job.id}>Chi tiết</TextLink>
                </div>
              ))
            ) : (
              <Empty>Không có tác vụ khớp với bộ lọc.</Empty>
            )}
          </>
        )}
        <PageControls
          label="Trang tác vụ AI"
          previous={pages.previous}
          next={next ? () => pages.next(next) : undefined}
        />
      </section>
    </>
  );
}

export function AdminAiJobDetail() {
  const { id } = useParams();
  const { result, reload } = useLoad('admin-ai-job:' + id, (signal) =>
    request<Job>('/ai-jobs/' + (id ?? ''), { signal }),
  );
  return (
    <>
      <TextLink to="/admin/tac-vu-ai">Về danh sách tác vụ AI</TextLink>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          <Heading
            title={taskName[result.data.task_kind]}
            description="Xem tiến độ xử lý và thông tin lỗi của tác vụ."
            aside={
              <button type="button" className="button secondary" onClick={reload}>
                Làm mới
              </button>
            }
          />
          <section className="panel" aria-label="Chi tiết tác vụ AI">
            <dl className="detail-list">
              <div>
                <dt>Trạng thái</dt>
                <dd>{statusName[result.data.status]}</dd>
              </div>
              <div>
                <dt>Nhà cung cấp và mô hình</dt>
                <dd>
                  {result.data.provider} / {result.data.model}
                </dd>
              </div>
              <div>
                <dt>Số lần thử</dt>
                <dd>{result.data.attempt_count}</dd>
              </div>
              <div>
                <dt>Thời điểm tạo</dt>
                <dd>{timestamp(result.data.created_at)}</dd>
              </div>
              <div>
                <dt>Bắt đầu</dt>
                <dd>{timestamp(result.data.started_at)}</dd>
              </div>
              <div>
                <dt>Kết thúc</dt>
                <dd>{timestamp(result.data.finished_at)}</dd>
              </div>
              {result.data.error_code && (
                <div>
                  <dt>Mã lỗi</dt>
                  <dd>{result.data.error_code}</dd>
                </div>
              )}
              {result.data.error_message && (
                <div>
                  <dt>Chi tiết lỗi</dt>
                  <dd className="prose">{result.data.error_message}</dd>
                </div>
              )}
              <div>
                <dt>Mã tác vụ</dt>
                <dd className="audit-identifier">{result.data.id}</dd>
              </div>
            </dl>
            <TextLink to={'/admin/ho-so?ho-so=' + result.data.enrollment_id}>
              Xem hồ sơ học
            </TextLink>
          </section>
        </>
      )}
    </>
  );
}
