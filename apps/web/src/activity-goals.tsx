import { useEffect, useId, useRef, useState } from 'react';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Output } from './api';
import { errorCode } from './copy';
import { EvidenceContent, EvidenceForm } from './goal-evidence';
import { uncertainWrite } from './setup-forms';
import { Empty, keepFocusedControlVisible, LoadState, Modal, Notice } from './ui';

type Links = Output<'/api/v1/lessons/{id}/learning-goals'>;
type Goal = Links['available_items'][number];
const linkPath = (kind: 'lesson' | 'assignment', id: string) =>
  (kind === 'lesson' ? '/lessons/' : '/assignments/') + id + '/learning-goals';

export function ActivityGoals({
  kind,
  id,
  revision,
  onChanged,
}: {
  kind: 'lesson' | 'assignment';
  id: string;
  revision: number;
  onChanged?: () => void;
}) {
  const titleId = useId();
  const [editing, setEditing] = useState(false);
  const [recording, setRecording] = useState<Goal>();
  const [message, setMessage] = useState('');
  const returnFocus = useRef<string>('');
  const [writingBusy, setWritingBusy] = useState(false);
  const path = linkPath(kind, id);
  const { result, reload } = useLoad(kind + id + ':' + revision, (signal) =>
    request<Links>(path, { signal }),
  );
  useEffect(() => {
    if (!editing && !recording && result.state === 'ready' && returnFocus.current) {
      const target = document.getElementById(returnFocus.current);
      target?.focus();
      if (target) keepFocusedControlVisible(target);
      returnFocus.current = '';
    }
  }, [editing, recording, result.state]);
  function close() {
    setEditing(false);
    setRecording(undefined);
    setWritingBusy(false);
    reload();
  }
  return (
    <section className="panel section-gap activity-goals" aria-labelledby={titleId}>
      <div className="panel-heading">
        <h2 id={titleId}>{kind === 'lesson' ? 'Mục tiêu của buổi học' : 'Mục tiêu của bài tập'}</h2>
        {result.state === 'ready' && result.data.can_edit && (
          <button
            id={titleId + '-edit'}
            className="button secondary"
            onClick={(event) => {
              returnFocus.current = event.currentTarget.id;
              setMessage('');
              setEditing(true);
            }}
          >
            Chọn mục tiêu
          </button>
        )}
      </div>
      {message && <Notice>{message}</Notice>}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {result.data.items.length ? (
            <ul className="activity-goal-list">
              {result.data.items.map((item) => (
                <li key={item.id}>
                  <h3>{item.objective}</h3>
                  <p className="muted">Lộ trình · phiên bản {item.plan_revision}</p>
                  {item.evidence ? (
                    <EvidenceContent evidence={item.evidence} />
                  ) : (
                    result.data.source && (
                      <button
                        id={titleId + item.id}
                        aria-label={'Ghi bằng chứng · ' + item.objective}
                        className="button secondary"
                        onClick={(event) => {
                          returnFocus.current = event.currentTarget.id;
                          setMessage('');
                          setRecording(item);
                        }}
                      >
                        Ghi bằng chứng
                      </button>
                    )
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              {kind === 'lesson'
                ? 'Buổi học chưa gắn với mục tiêu nào.'
                : 'Bài tập chưa gắn với mục tiêu nào.'}
            </Empty>
          )}
          {editing && (
            <GoalPicker
              path={path}
              initial={result.data}
              close={close}
              saved={(confirmation) => {
                setMessage(confirmation);
                close();
                onChanged?.();
              }}
            />
          )}
          {recording && result.data.source && (
            <Modal title="Ghi bằng chứng học tập" close={close} busy={writingBusy}>
              <p className="stage-objective">{recording.objective}</p>
              <EvidenceForm
                busyChanged={setWritingBusy}
                itemId={recording.id}
                sources={[result.data.source]}
                refresh={async () => {
                  const latest = await request<Links>(path, { signal: timeoutSignal() });
                  return latest.source ? [latest.source] : [];
                }}
                saved={() => {
                  setMessage('Đã ghi bằng chứng học tập.');
                  close();
                }}
                cancel={close}
              />
            </Modal>
          )}
        </>
      )}
    </section>
  );
}

function GoalPicker({
  path,
  initial,
  close,
  saved,
}: {
  path: string;
  initial: Links;
  close: () => void;
  saved: (message: string) => void;
}) {
  const [selected, setSelected] = useState(initial.items.map((item) => item.id));
  const [version, setVersion] = useState(initial.version);
  const [latest, setLatest] = useState<Links>();
  const [blocked, setBlocked] = useState(false);
  const action = useAction();
  const id = useId();
  const current = latest ?? initial;
  const choices = [
    ...new Map(
      [
        ...initial.available_items,
        ...initial.items,
        ...current.available_items,
        ...current.items,
      ].map((item) => [item.id, item]),
    ).values(),
  ];
  const allowed = new Set([...current.available_items, ...current.items].map((item) => item.id));
  const invalid = selected.some((itemId) => !allowed.has(itemId));
  const matches =
    latest &&
    latest.version > version &&
    selected.length === latest.items.length &&
    latest.items.every((item) => selected.includes(item.id));
  async function compare() {
    setLatest(await request<Links>(path, { signal: timeoutSignal() }));
  }
  return (
    <Modal title="Chọn mục tiêu học tập" close={close} busy={action.busy}>
      <p className="muted">Chọn các mục tiêu trong lộ trình đã công bố.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (blocked || invalid) return;
          void action.run(async () => {
            try {
              await request<Links>(path, {
                method: 'PUT',
                body: { version, item_ids: selected },
                signal: timeoutSignal(),
              });
              saved('Đã cập nhật mục tiêu học tập.');
            } catch (error) {
              if (
                uncertainWrite(error) ||
                ['VERSION_CONFLICT', 'GOAL_NOT_CURRENT'].includes(errorCode(error))
              ) {
                setBlocked(true);
                await compare();
              }
              throw error;
            }
          });
        }}
      >
        <fieldset className="goal-checkboxes">
          <legend className="sr-only">Mục tiêu học tập</legend>
          {choices.length ? (
            choices.map((item) => (
              <label key={item.id} htmlFor={id + item.id}>
                <input
                  id={id + item.id}
                  type="checkbox"
                  checked={selected.includes(item.id)}
                  disabled={
                    action.busy || blocked || (!allowed.has(item.id) && !selected.includes(item.id))
                  }
                  onChange={(event) =>
                    setSelected(
                      event.target.checked
                        ? [...selected, item.id]
                        : selected.filter((value) => value !== item.id),
                    )
                  }
                />
                <span>
                  <strong>{item.objective}</strong>
                  <small>
                    Phiên bản {item.plan_revision}
                    {!allowed.has(item.id) ? ' · Không còn trong lộ trình hiện tại' : ''}
                  </small>
                </span>
              </label>
            ))
          ) : (
            <Empty>Chưa có mục tiêu trong lộ trình đã công bố.</Empty>
          )}
        </fieldset>
        {invalid && (
          <Notice error>Bỏ chọn mục tiêu không còn trong lộ trình hiện tại trước khi lưu.</Notice>
        )}
        {action.error && <Notice error>{action.error}</Notice>}
        {blocked && (
          <div className="goal-comparison">
            <p>Lựa chọn của bạn được giữ lại. Kiểm tra mục tiêu hiện tại trước khi tiếp tục.</p>
            {latest && (
              <>
                <h3>Mục tiêu hiện tại</h3>
                <ul>
                  {latest.items.map((item) => (
                    <li key={item.id}>{item.objective}</li>
                  ))}
                </ul>
                {!latest.items.length && <p>Chưa gắn mục tiêu.</p>}
              </>
            )}
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={action.busy}
                onClick={() => {
                  void action.run(compare);
                }}
              >
                Tải lại mục tiêu
              </button>
              {matches ? (
                <button
                  type="button"
                  className="button primary"
                  disabled={action.busy}
                  onClick={() => saved('Đã tải mục tiêu hiện tại.')}
                >
                  Dùng kết quả hiện tại
                </button>
              ) : (
                latest && (
                  <button
                    type="button"
                    className="button secondary"
                    disabled={action.busy}
                    onClick={() => {
                      setVersion(latest.version);
                      setBlocked(false);
                      action.clearError();
                    }}
                  >
                    Giữ lựa chọn và thử lại
                  </button>
                )
              )}
            </div>
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Quay lại
          </button>
          <button className="button primary" disabled={action.busy || blocked || invalid}>
            {action.busy ? 'Đang lưu…' : 'Lưu mục tiêu'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
