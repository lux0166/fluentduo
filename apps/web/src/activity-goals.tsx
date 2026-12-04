import { useEffect, useId, useRef, useState } from 'react';
import { registerSessionCacheClearer, request, timeoutSignal, useAction, useLoad } from './api';
import type { Output } from './api';
import { errorCode } from './copy';
import { EvidenceContent, EvidenceForm } from './goal-evidence';
import { uncertainWrite } from './setup-forms';
import { Empty, keepFocusedControlVisible, LoadState, Modal, Notice } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

type Links = Output<'/api/v1/lessons/{id}/learning-goals'>;
type Goal = Links['available_items'][number];
const linkPath = (kind: 'lesson' | 'assignment', id: string) =>
  (kind === 'lesson' ? '/lessons/' : '/assignments/') + encodeURIComponent(id) + '/learning-goals';

const GOALS_CACHE_TTL_MS = 2_000;
const MAX_GOALS_CACHE = 200;
const lessonGoalsCache = new Map<string, { value: Links; expiresAt: number }>();
const lessonGoalsInFlight = new Map<
  string,
  {
    promise: Promise<Links>;
    controller: AbortController;
    callers: number;
  }
>();
const lessonGoalsActiveControllers = new Set<AbortController>();
const lessonGoalsKeyGenerations = new Map<string, number>();
let lessonGoalsGlobalGeneration = 0;

function cacheLessonGoals(lessonId: string, value: Links) {
  lessonGoalsCache.delete(lessonId);
  lessonGoalsCache.set(lessonId, { value, expiresAt: Date.now() + GOALS_CACHE_TTL_MS });
  if (lessonGoalsCache.size > MAX_GOALS_CACHE) {
    const oldest = lessonGoalsCache.keys().next().value;
    if (oldest) lessonGoalsCache.delete(oldest);
  }
}

/** Clear cached/in-flight learning-goal links for one lesson or across the entire session. */
export function invalidateLessonLearningGoals(lessonId?: string) {
  if (lessonId === undefined) {
    lessonGoalsGlobalGeneration += 1;
    lessonGoalsKeyGenerations.clear();
    lessonGoalsCache.clear();
    for (const controller of lessonGoalsActiveControllers) controller.abort();
    lessonGoalsActiveControllers.clear();
    lessonGoalsInFlight.clear();
    return;
  }
  lessonGoalsKeyGenerations.set(lessonId, (lessonGoalsKeyGenerations.get(lessonId) ?? 0) + 1);
  lessonGoalsCache.delete(lessonId);
  // Drop in-flight tracking without aborting so mounted subscribers resolve safely;
  // generation counters prevent stale responses from repopulating the cache.
  lessonGoalsInFlight.delete(lessonId);
}

registerSessionCacheClearer(() => invalidateLessonLearningGoals());

/** Deduplicate and briefly cache GET /lessons/{id}/learning-goals across lesson subpanels. */
export function fetchLessonLearningGoals(
  lessonId: string,
  signal?: AbortSignal,
  options?: { force?: boolean },
): Promise<Links> {
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  if (!options?.force) {
    const cached = lessonGoalsCache.get(lessonId);
    if (cached && cached.expiresAt > Date.now()) {
      lessonGoalsCache.delete(lessonId);
      lessonGoalsCache.set(lessonId, cached);
      return Promise.resolve(cached.value);
    }
  } else {
    invalidateLessonLearningGoals(lessonId);
  }

  let entry = lessonGoalsInFlight.get(lessonId);
  if (!entry) {
    const globalGen = lessonGoalsGlobalGeneration;
    const keyGen = lessonGoalsKeyGenerations.get(lessonId) ?? 0;
    const controller = new AbortController();
    lessonGoalsActiveControllers.add(controller);
    const created = {
      controller,
      callers: 0,
      promise: Promise.resolve(undefined as unknown as Links),
    };
    created.promise = request<Links>(linkPath('lesson', lessonId), { signal: controller.signal })
      .then((value) => {
        if (
          lessonGoalsGlobalGeneration === globalGen &&
          (lessonGoalsKeyGenerations.get(lessonId) ?? 0) === keyGen
        ) {
          cacheLessonGoals(lessonId, value);
        }
        return value;
      })
      .finally(() => {
        lessonGoalsActiveControllers.delete(controller);
        if (lessonGoalsInFlight.get(lessonId) === created) lessonGoalsInFlight.delete(lessonId);
      });
    entry = created;
    lessonGoalsInFlight.set(lessonId, entry);
  }

  entry.callers += 1;
  const activeEntry = entry;
  if (!signal) return activeEntry.promise;
  return new Promise<Links>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeEntry.callers = Math.max(0, activeEntry.callers - 1);
      if (activeEntry.callers === 0) {
        activeEntry.controller.abort();
        if (lessonGoalsInFlight.get(lessonId) === activeEntry) lessonGoalsInFlight.delete(lessonId);
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    activeEntry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export function ActivityGoals({
  kind,
  id,
  revision,
  onChanged,
  readOnly = false,
}: {
  kind: 'lesson' | 'assignment';
  id: string;
  revision: number;
  onChanged?: () => void;
  readOnly?: boolean;
}) {
  const titleId = useId();
  const [editing, setEditing] = useState(false);
  const [recording, setRecording] = useState<Goal>();
  const [message, setMessage] = useState('');
  const returnFocus = useRef<string>('');
  const [writingBusy, setWritingBusy] = useState(false);
  const path = linkPath(kind, id);
  const { result, reload } = useLoad(kind + id + ':' + revision, (signal) =>
    kind === 'lesson' ? fetchLessonLearningGoals(id, signal) : request<Links>(path, { signal }),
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
    <Card className="section-gap" aria-labelledby={titleId}>
      <CardContent className="flex flex-col gap-4 activity-goals p-5 sm:p-6">
        <div className="panel-heading flex flex-wrap items-center justify-between gap-2">
          <h2 id={titleId} className="text-base font-semibold tracking-tight text-foreground">
            {kind === 'lesson' ? 'Mục tiêu của buổi học' : 'Mục tiêu của bài tập'}
          </h2>
          {!readOnly && result.state === 'ready' && result.data.can_edit && (
            <Button
              type="button"
              variant="outline"
              id={titleId + '-edit'}
              onClick={(event) => {
                returnFocus.current = event.currentTarget.id;
                setMessage('');
                setEditing(true);
              }}
            >
              Chọn mục tiêu
            </Button>
          )}
        </div>
        {message && <Notice>{message}</Notice>}
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            {result.data.items.length ? (
              <ul className="activity-goal-list">
                {result.data.items.map((item) => (
                  <li key={item.id}>
                    <h3>{item.objective}</h3>
                    <p className="muted">Lộ trình · phiên bản {item.plan_revision}</p>
                    {item.evidence && <EvidenceContent evidence={item.evidence} />}
                    {!readOnly && item.can_record && result.data.source && (
                      <Button
                        type="button"
                        variant="outline"
                        id={titleId + item.id}
                        aria-label={'Ghi bằng chứng · ' + item.objective}
                        onClick={(event) => {
                          returnFocus.current = event.currentTarget.id;
                          setMessage('');
                          setRecording(item);
                        }}
                      >
                        Ghi bằng chứng
                      </Button>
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
                kind={kind}
                id={id}
                path={path}
                initial={result.data}
                close={close}
                saved={(confirmation) => {
                  if (kind === 'lesson') invalidateLessonLearningGoals(id);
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
                    const latest =
                      kind === 'lesson'
                        ? await fetchLessonLearningGoals(id, timeoutSignal(), { force: true })
                        : await request<Links>(path, { signal: timeoutSignal() });
                    return latest.source ? [latest.source] : [];
                  }}
                  saved={() => {
                    if (kind === 'lesson') invalidateLessonLearningGoals(id);
                    setMessage('Đã ghi bằng chứng học tập.');
                    close();
                  }}
                  cancel={close}
                />
              </Modal>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function GoalPicker({
  kind,
  id: targetId,
  path,
  initial,
  close,
  saved,
}: {
  kind: 'lesson' | 'assignment';
  id: string;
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
    setLatest(
      kind === 'lesson'
        ? await fetchLessonLearningGoals(targetId, timeoutSignal(), { force: true })
        : await request<Links>(path, { signal: timeoutSignal() }),
    );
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
            <div className="form-actions flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() => {
                  void action.run(compare);
                }}
              >
                Tải lại mục tiêu
              </Button>
              {matches ? (
                <Button
                  type="button"
                  disabled={action.busy}
                  onClick={() => saved('Đã tải mục tiêu hiện tại.')}
                >
                  Dùng kết quả hiện tại
                </Button>
              ) : (
                latest && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={action.busy}
                    onClick={() => {
                      setVersion(latest.version);
                      setBlocked(false);
                      action.clearError();
                    }}
                  >
                    Giữ lựa chọn và thử lại
                  </Button>
                )
              )}
            </div>
          </div>
        )}
        <div className="form-actions flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
            Quay lại
          </Button>
          <Button type="submit" disabled={action.busy || blocked || invalid}>
            {action.busy ? 'Đang lưu…' : 'Lưu mục tiêu'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
