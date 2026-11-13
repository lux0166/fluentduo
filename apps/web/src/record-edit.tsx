import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useAction } from './api';
import { errorCode, errorMessage } from './copy';
import { uncertainWrite } from './setup-forms';
import './record-edit.css';

// These PATCH endpoints use optimistic versions, not Idempotency-Key.
// A read may unlock a deliberate retry; it must never replay the write.
export function useRecordEdit<Row extends { version: number }, Body extends { version: number }>({
  read,
  write,
  matches,
  saved,
  current,
}: {
  read: () => Promise<Row>;
  write: (body: Body) => Promise<Row>;
  matches: (row: Row, body: Body) => boolean;
  saved: (row: Row) => void;
  current: (row: Row) => void;
}) {
  const action = useAction();
  const [mode, setMode] = useState<'ready' | 'conflict' | 'uncertain'>('ready');
  const [pending, setPending] = useState<Body>();
  const [latest, setLatest] = useState<Row>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function readLatest(body: Body, uncertain: boolean) {
    const row = await read();
    if (!mounted.current) return;
    setLatest(row);
    current(row);
    if (uncertain && row.version > body.version && matches(row, body)) saved(row);
  }
  return {
    ...action,
    mode,
    latest,
    canChoose: Boolean(latest && pending && latest.version >= pending.version),
    submit: (body: Body, onError = errorMessage) =>
      action.run(async () => {
        if (mode !== 'ready') return;
        try {
          const row = await write(body);
          if (mounted.current) saved(row);
        } catch (error) {
          if (!mounted.current) return;
          if (errorCode(error) === 'VERSION_CONFLICT') {
            setMode('conflict');
            setPending(body);
            setLatest(undefined);
            await readLatest(body, false);
          } else if (uncertainWrite(error)) {
            setMode('uncertain');
            setPending(body);
            setLatest(undefined);
          } else throw error;
        }
      }, onError),
    check: () =>
      action.run(async () => {
        if (pending) await readLatest(pending, mode === 'uncertain');
      }),
    resolve: () => {
      setMode('ready');
      setPending(undefined);
      setLatest(undefined);
      action.clearError();
    },
  };
}
export function RecordComparison({
  mode,
  latest,
  canChoose,
  busy,
  check,
  keep,
  load,
  children,
}: {
  mode: 'ready' | 'conflict' | 'uncertain';
  latest: boolean;
  canChoose: boolean;
  busy: boolean;
  check: () => void;
  keep: () => void;
  load: () => void;
  children: ReactNode;
}) {
  if (mode === 'ready') return null;
  return (
    <section className="record-comparison" aria-label="Đối chiếu thông tin">
      <p role="status">
        {mode === 'conflict'
          ? 'Thông tin này vừa được cập nhật. Nội dung đang nhập vẫn được giữ. Xem bản hiện tại trước khi lưu lại.'
          : 'Chưa xác định được thay đổi đã lưu hay chưa. Kiểm tra kết quả trước khi gửi lại.'}
      </p>
      {latest && (
        <>
          <h3>Thông tin hiện tại trên hệ thống</h3>
          {children}
          {!canChoose && (
            <p role="alert">Chưa đọc được thông tin mới nhất. Hãy kiểm tra kết quả một lần nữa.</p>
          )}
          <p>Chọn Giữ nội dung đang nhập để tiếp tục sửa. Bạn cần chọn nút lưu để gửi thay đổi.</p>
          <div className="form-actions">
            <button
              className="button secondary"
              type="button"
              disabled={busy || !canChoose}
              onClick={keep}
            >
              Giữ nội dung đang nhập
            </button>
            <button
              className="button secondary"
              type="button"
              disabled={busy || !canChoose}
              onClick={load}
            >
              Dùng thông tin đã lưu
            </button>
          </div>
        </>
      )}
      <button className="button secondary" type="button" disabled={busy} onClick={check}>
        {busy ? 'Đang kiểm tra…' : 'Kiểm tra kết quả'}
      </button>
    </section>
  );
}
