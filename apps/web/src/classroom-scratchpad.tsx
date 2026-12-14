import { useEffect, useRef, useState } from 'react';
import { IconCheck, IconNotes, IconPlus, IconRefresh, IconTrash } from '@tabler/icons-react';
import { useAction, useLoad } from './api';
import {
  getClassroomScratchpad,
  putClassroomScratchpad,
  type ClassroomScratchpadResponse,
} from './classroom-booking-api';
import { errorCode, errorMessage } from './copy';
import { calendarDate, timeLabel } from './dates';
import { useRealtimeStream } from './realtime';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field, LoadState, Notice } from './ui';

export interface ScratchpadVocabItem {
  term: string;
  meaning?: string;
  example?: string;
  note?: string;
}

export interface ScratchpadState {
  shared_notes: string;
  vocab_items: ScratchpadVocabItem[];
  version: number;
  dirty: boolean;
}

export function validateScratchpadVocabItem(item: ScratchpadVocabItem): string | null {
  const term = item.term.trim();
  if (!term) return 'Nhập từ hoặc cụm từ cần ghi nhớ.';
  if (term.length > 200) return 'Từ hoặc cụm từ tối đa 200 ký tự.';
  if (item.meaning && item.meaning.trim().length > 500) return 'Nghĩa tối đa 500 ký tự.';
  if (item.example && item.example.trim().length > 1000) return 'Ví dụ tối đa 1.000 ký tự.';
  if (item.note && item.note.trim().length > 500) return 'Ghi chú tối đa 500 ký tự.';
  return null;
}

export function mergeScratchpadRemoteUpdate(
  current: ScratchpadState,
  remote: {
    shared_notes?: string;
    vocab_items?: readonly ScratchpadVocabItem[];
    version?: number;
  },
): { state: ScratchpadState; conflict: boolean } {
  const remoteVersion =
    typeof remote.version === 'number' && Number.isFinite(remote.version) ? remote.version : 0;
  if (remoteVersion <= current.version) {
    return { state: current, conflict: false };
  }
  if (current.dirty) {
    return { state: current, conflict: true };
  }
  return {
    conflict: false,
    state: {
      shared_notes: typeof remote.shared_notes === 'string' ? remote.shared_notes : '',
      vocab_items: Array.isArray(remote.vocab_items)
        ? remote.vocab_items.map((item) => ({ ...item }))
        : [],
      version: remoteVersion,
      dirty: false,
    },
  };
}

export function reconcileScratchpadLoad(
  current: ScratchpadState,
  loaded: ClassroomScratchpadResponse,
  options: { lessonChanged: boolean; forceReload: boolean },
): {
  state: ScratchpadState;
  conflict: ClassroomScratchpadResponse | null;
  adopted: boolean;
} {
  const safeNotes = typeof loaded.shared_notes === 'string' ? loaded.shared_notes : '';
  const safeVocab = Array.isArray(loaded.vocab_items)
    ? loaded.vocab_items.map((item) => ({ ...item }))
    : [];
  const safeVersion =
    typeof loaded.version === 'number' && Number.isFinite(loaded.version) ? loaded.version : 0;
  const normalizedLoaded: ClassroomScratchpadResponse = {
    ...loaded,
    shared_notes: safeNotes,
    vocab_items: safeVocab,
    version: safeVersion,
  };
  if (options.lessonChanged || options.forceReload) {
    return {
      state: {
        shared_notes: safeNotes,
        vocab_items: safeVocab,
        version: safeVersion,
        dirty: false,
      },
      conflict: null,
      adopted: true,
    };
  }
  const merged = mergeScratchpadRemoteUpdate(current, normalizedLoaded);
  if (merged.conflict) {
    return {
      state: merged.state,
      conflict: normalizedLoaded,
      adopted: false,
    };
  }
  if (safeVersion > current.version) {
    return {
      state: merged.state,
      conflict: null,
      adopted: true,
    };
  }
  return {
    state: current,
    conflict: null,
    adopted: false,
  };
}

export function parseScratchpadResponse(raw: unknown): ClassroomScratchpadResponse | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.shared_notes !== 'string' ||
    !Array.isArray(rec.vocab_items) ||
    typeof rec.version !== 'number' ||
    !Number.isFinite(rec.version)
  ) {
    return null;
  }
  return {
    lesson_id: typeof rec.lesson_id === 'string' ? rec.lesson_id : '',
    shared_notes: rec.shared_notes,
    vocab_items: normalizeRemoteVocab(rec.vocab_items),
    version: rec.version,
    updated_by: typeof rec.updated_by === 'string' ? rec.updated_by : null,
    updated_at: typeof rec.updated_at === 'string' ? rec.updated_at : null,
  };
}

function normalizeRemoteVocab(raw: unknown): ScratchpadVocabItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ScratchpadVocabItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.term !== 'string' || !rec.term.trim()) continue;
    items.push({
      term: rec.term.trim(),
      ...(typeof rec.meaning === 'string' && rec.meaning.trim()
        ? { meaning: rec.meaning.trim() }
        : {}),
      ...(typeof rec.example === 'string' && rec.example.trim()
        ? { example: rec.example.trim() }
        : {}),
      ...(typeof rec.note === 'string' && rec.note.trim() ? { note: rec.note.trim() } : {}),
    });
  }
  return items;
}

export function ClassroomScratchpad({
  lessonId,
  userId,
  readOnly = false,
  variant = 'live',
  hideWhenEmpty = false,
}: {
  lessonId: string;
  userId: string;
  readOnly?: boolean;
  variant?: 'live' | 'archive';
  hideWhenEmpty?: boolean;
}) {
  const load = useLoad(
    `classroom-scratchpad:${lessonId}`,
    async (signal) => {
      try {
        const res = await getClassroomScratchpad(lessonId, signal);
        return parseScratchpadResponse(res);
      } catch (caught) {
        if (signal.aborted) throw caught;
        if (variant === 'archive' && hideWhenEmpty) return null;
        throw caught;
      }
    },
    { retainOnReload: true },
  );

  const [state, setState] = useState<ScratchpadState>({
    shared_notes: '',
    vocab_items: [],
    version: 0,
    dirty: false,
  });
  const [initializedLesson, setInitializedLesson] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [remoteConflict, setRemoteConflict] = useState<ClassroomScratchpadResponse | null>(null);
  const [savedNotice, setSavedNotice] = useState('');
  const stateRef = useRef(state);
  stateRef.current = state;
  const appliedLoadDataRef = useRef<ClassroomScratchpadResponse | null>(null);
  const forceReloadRef = useRef(false);

  const [newTerm, setNewTerm] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newExample, setNewExample] = useState('');
  const [vocabError, setVocabError] = useState('');

  const saveAction = useAction();

  useEffect(() => {
    appliedLoadDataRef.current = null;
    forceReloadRef.current = false;
  }, [lessonId]);

  useEffect(() => {
    if (load.result.state === 'error') {
      forceReloadRef.current = false;
      return;
    }
    if (load.result.state !== 'ready') return;
    const data = load.result.data;
    const lessonChanged = initializedLesson !== lessonId;
    if (!data) {
      forceReloadRef.current = false;
      if (lessonChanged) {
        const emptyState: ScratchpadState = {
          shared_notes: '',
          vocab_items: [],
          version: 0,
          dirty: false,
        };
        stateRef.current = emptyState;
        setState(emptyState);
        setUpdatedAt(null);
        setRemoteConflict(null);
        setInitializedLesson(lessonId);
      }
      return;
    }
    if (!lessonChanged && appliedLoadDataRef.current === data) return;
    appliedLoadDataRef.current = data;
    const forceReload = forceReloadRef.current;
    forceReloadRef.current = false;

    const reconciled = reconcileScratchpadLoad(stateRef.current, data, {
      lessonChanged,
      forceReload,
    });
    if (lessonChanged) {
      setInitializedLesson(lessonId);
    }
    if (reconciled.adopted) {
      stateRef.current = reconciled.state;
      setState(reconciled.state);
      setUpdatedAt(data.updated_at);
      setRemoteConflict(null);
    } else if (reconciled.conflict) {
      setRemoteConflict(reconciled.conflict);
    }
  }, [load.result, lessonId, initializedLesson]);

  useRealtimeStream(
    {
      'classroom.scratchpad': (payload) => {
        if (payload.lesson_id !== lessonId) return;
        const version = typeof payload.version === 'number' ? payload.version : 0;
        const sharedNotes = typeof payload.shared_notes === 'string' ? payload.shared_notes : '';
        const vocabItems = normalizeRemoteVocab(payload.vocab_items);
        const remoteUpdatedAt = typeof payload.updated_at === 'string' ? payload.updated_at : null;
        const updatedBy = typeof payload.updated_by === 'string' ? payload.updated_by : null;

        const current = stateRef.current;
        const merged = mergeScratchpadRemoteUpdate(current, {
          shared_notes: sharedNotes,
          vocab_items: vocabItems,
          version,
        });
        if (merged.conflict) {
          setRemoteConflict({
            lesson_id: lessonId,
            shared_notes: sharedNotes,
            vocab_items: vocabItems,
            version,
            updated_by: updatedBy,
            updated_at: remoteUpdatedAt,
          });
          return;
        }
        if (version > current.version) {
          stateRef.current = merged.state;
          setState(merged.state);
          setUpdatedAt(remoteUpdatedAt);
          setRemoteConflict(null);
        }
      },
    },
    { enabled: !readOnly, userId },
  );

  function handleAddVocab(event: React.FormEvent) {
    event.preventDefault();
    if (readOnly) return;
    const candidate: ScratchpadVocabItem = {
      term: newTerm.trim(),
      ...(newMeaning.trim() ? { meaning: newMeaning.trim() } : {}),
      ...(newExample.trim() ? { example: newExample.trim() } : {}),
    };
    const invalid = validateScratchpadVocabItem(candidate);
    if (invalid) {
      setVocabError(invalid);
      return;
    }
    if (state.vocab_items.length >= 200) {
      setVocabError('Bảng từ vựng đã đạt tối đa 200 mục.');
      return;
    }
    forceReloadRef.current = false;
    setVocabError('');
    setSavedNotice('');
    setState((prev) => ({
      ...prev,
      vocab_items: [...prev.vocab_items, candidate],
      dirty: true,
    }));
    setNewTerm('');
    setNewMeaning('');
    setNewExample('');
  }

  function handleRemoveVocab(index: number) {
    if (readOnly) return;
    forceReloadRef.current = false;
    setSavedNotice('');
    setState((prev) => ({
      ...prev,
      vocab_items: prev.vocab_items.filter((_, idx) => idx !== index),
      dirty: true,
    }));
  }

  function handleSave() {
    if (readOnly || saveAction.busy) return;
    forceReloadRef.current = false;
    setSavedNotice('');
    void saveAction.run(
      async () => {
        const saved = await putClassroomScratchpad(lessonId, {
          shared_notes: state.shared_notes,
          vocab_items: state.vocab_items.map((item) => ({
            term: item.term.trim(),
            ...(item.meaning?.trim() ? { meaning: item.meaning.trim() } : {}),
            ...(item.example?.trim() ? { example: item.example.trim() } : {}),
            ...(item.note?.trim() ? { note: item.note.trim() } : {}),
          })),
          version: state.version,
        });
        const nextState: ScratchpadState = {
          shared_notes: saved.shared_notes,
          vocab_items: saved.vocab_items.map((item) => ({ ...item })),
          version: saved.version,
          dirty: false,
        };
        stateRef.current = nextState;
        setState(nextState);
        setUpdatedAt(saved.updated_at);
        setRemoteConflict(null);
        setSavedNotice('Đã lưu và đồng bộ bảng chung.');
      },
      (caught) => {
        if (errorCode(caught) === 'VERSION_CONFLICT') {
          load.reload();
          return 'Bảng chung vừa được người kia cập nhật. Nhấn Tải bản mới để đồng bộ rồi lưu lại.';
        }
        return errorMessage(caught);
      },
    );
  }

  if (variant === 'archive') {
    if (load.result.state === 'error' && initializedLesson !== lessonId) {
      return hideWhenEmpty ? null : <LoadState message={load.result.message} retry={load.reload} />;
    }
    if (initializedLesson !== lessonId) {
      return hideWhenEmpty ? null : <LoadState />;
    }
    const trimmedNotes = state.shared_notes.trim();
    const hasContent = trimmedNotes.length > 0 || state.vocab_items.length > 0;
    if (hideWhenEmpty && !hasContent) {
      return null;
    }
    return (
      <Card className="my-3" data-testid="lesson-scratchpad-archive">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <IconNotes size={17} stroke={1.75} className="text-primary" aria-hidden="true" />
              <CardTitle className="text-sm">Bảng ghi chú chung trong buổi học</CardTitle>
            </div>
            <CardDescription className="text-xs">
              Nội dung ghi chú và từ vựng đã lưu trong phòng học.
            </CardDescription>
          </div>
          {updatedAt && (
            <Badge variant="secondary" className="tabular-nums">
              {calendarDate(updatedAt)} · {timeLabel(updatedAt)}
            </Badge>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {!hasContent ? (
            <p className="text-xs text-muted-foreground">
              Chưa có ghi chú hoặc từ vựng nào được lưu trên bảng chung của buổi học này.
            </p>
          ) : (
            <>
              {trimmedNotes && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Ghi chú buổi học
                  </span>
                  <div className="rounded-lg border border-border bg-muted/35 p-3 text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground">
                    {trimmedNotes}
                  </div>
                </div>
              )}
              {state.vocab_items.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Từ vựng ghi nhanh ({state.vocab_items.length})
                  </span>
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {state.vocab_items.map((item, idx) => (
                      <li
                        key={`${item.term}-${idx}`}
                        className="rounded-lg border border-border bg-muted/35 p-2.5 text-xs"
                      >
                        <p className="font-semibold break-words text-foreground">{item.term}</p>
                        {item.meaning && (
                          <p className="mt-0.5 break-words text-muted-foreground">{item.meaning}</p>
                        )}
                        {item.example && (
                          <p className="mt-0.5 italic break-words text-muted-foreground">
                            “{item.example}”
                          </p>
                        )}
                        {item.note && (
                          <p className="mt-0.5 break-words text-muted-foreground">{item.note}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    );
  }

  if (load.result.state === 'loading' && initializedLesson !== lessonId) {
    return <LoadState />;
  }
  if (load.result.state === 'error' && initializedLesson !== lessonId) {
    return <LoadState message={load.result.message} retry={load.reload} />;
  }

  return (
    <div className="flex flex-col gap-4" data-testid="classroom-scratchpad">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-foreground">Ghi chú &amp; từ vựng chung</h3>
          <Badge variant={state.dirty ? 'warning' : 'secondary'} className="tabular-nums">
            {state.dirty ? 'Chưa lưu' : `Phiên bản ${state.version}`}
          </Badge>
        </div>
        {updatedAt && (
          <span className="text-xs text-muted-foreground tabular-nums">
            Cập nhật lúc {timeLabel(updatedAt)}
          </span>
        )}
      </div>

      {remoteConflict && (
        <Notice tone="warning">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Người tham gia kia vừa cập nhật bảng chung (phiên bản {remoteConflict.version}).
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                forceReloadRef.current = false;
                const nextState: ScratchpadState = {
                  shared_notes: remoteConflict.shared_notes,
                  vocab_items: remoteConflict.vocab_items.map((item) => ({ ...item })),
                  version: remoteConflict.version,
                  dirty: false,
                };
                stateRef.current = nextState;
                setState(nextState);
                setUpdatedAt(remoteConflict.updated_at);
                setRemoteConflict(null);
                saveAction.clearError();
              }}
            >
              <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Tải bản mới</span>
            </Button>
          </div>
        </Notice>
      )}

      <Field id="classroom-shared-notes" label="Ghi chú trực tiếp trong buổi học">
        <Textarea
          id="classroom-shared-notes"
          rows={4}
          maxLength={20000}
          disabled={readOnly || saveAction.busy}
          placeholder="Ghi mẫu câu, sửa phát âm hoặc dàn ý luyện nói trong buổi học..."
          value={state.shared_notes}
          onChange={(event) => {
            forceReloadRef.current = false;
            setSavedNotice('');
            setState((prev) => ({ ...prev, shared_notes: event.target.value, dirty: true }));
          }}
        />
      </Field>

      <div className="flex flex-col gap-2.5 border-t border-border pt-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Từ vựng ghi nhanh ({state.vocab_items.length})
          </h4>
        </div>

        {state.vocab_items.length === 0 ? (
          <p className="text-xs text-muted-foreground">Chưa có từ vựng nào được ghi lại.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {state.vocab_items.map((item, idx) => (
              <li
                key={`${item.term}-${idx}`}
                className="flex items-start justify-between gap-2 rounded-lg border border-border bg-muted/35 p-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground">{item.term}</p>
                  {item.meaning && <p className="mt-0.5 text-muted-foreground">{item.meaning}</p>}
                  {item.example && (
                    <p className="mt-0.5 italic text-muted-foreground">“{item.example}”</p>
                  )}
                </div>
                {!readOnly && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={saveAction.busy}
                    aria-label={`Xóa từ ${item.term}`}
                    onClick={() => handleRemoveVocab(idx)}
                  >
                    <IconTrash stroke={1.75} aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {!readOnly && (
          <form
            className="flex flex-col gap-2 rounded-xl border border-border bg-muted/20 p-3"
            onSubmit={handleAddVocab}
          >
            <div className="grid grid-cols-1 gap-2">
              <Input
                aria-label="Từ hoặc cụm từ mới"
                placeholder="Từ / cụm từ (vd: follow up)"
                maxLength={200}
                value={newTerm}
                disabled={saveAction.busy}
                onChange={(event) => {
                  setVocabError('');
                  setNewTerm(event.target.value);
                }}
              />
              <Input
                aria-label="Nghĩa tiếng Việt"
                placeholder="Nghĩa (không bắt buộc)"
                maxLength={500}
                value={newMeaning}
                disabled={saveAction.busy}
                onChange={(event) => setNewMeaning(event.target.value)}
              />
              <Input
                aria-label="Câu ví dụ"
                placeholder="Câu ví dụ ngắn (không bắt buộc)"
                maxLength={1000}
                value={newExample}
                disabled={saveAction.busy}
                onChange={(event) => setNewExample(event.target.value)}
              />
            </div>
            <div className="flex items-center justify-end">
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={saveAction.busy || !newTerm.trim()}
              >
                <IconPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                <span>Thêm</span>
              </Button>
            </div>
            {vocabError && <Notice error>{vocabError}</Notice>}
          </form>
        )}
      </div>

      {savedNotice && <Notice>{savedNotice}</Notice>}
      {saveAction.error && <Notice error>{saveAction.error}</Notice>}
      {load.result.state === 'error' && initializedLesson === lessonId && !saveAction.error && (
        <Notice error>{load.result.message}</Notice>
      )}

      {!readOnly && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saveAction.busy}
            onClick={() => {
              forceReloadRef.current = true;
              setSavedNotice('');
              saveAction.clearError();
              load.reload();
            }}
          >
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>Tải lại</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={saveAction.busy || !state.dirty}
            onClick={handleSave}
          >
            <IconCheck data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>{saveAction.busy ? 'Đang lưu…' : 'Lưu bảng chung'}</span>
          </Button>
        </div>
      )}
    </div>
  );
}
