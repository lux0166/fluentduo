import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { IconBookmarkPlus, IconMessagePlus } from '@tabler/icons-react';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import type { Skill } from './assessment-data';
import { errorCode } from './copy';
import { fullDay, timeLabel } from './dates';
import { BUILT_IN_FEEDBACK_SNIPPETS } from './feedback-snippets-presets';
import { PracticeCardEditor } from './practice-card-editor';
import type { CardEditorInitial } from './practice-card-editor';
import {
  appendFeedbackSnippet,
  loadFeedbackSnippets,
  type FeedbackSnippetItem,
} from './progress-timeline-api';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import {
  Empty,
  Field,
  keepFocusedControlVisible,
  LoadState,
  Notice,
  useFormFocusVisibility,
} from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  ClickableTextWithLookup,
  SelectionTranslateWrapper,
} from '@/components/word-lookup-popover';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import './lesson-workbench.css';

export { preserveLessonFlags } from './lesson-flags';

export type LessonNote = Output<'/api/v1/lessons/{id}/notes'>;
type NoteBody = Input<'/api/v1/lessons/{id}/notes', 'put'>;
type ErrorItemValue = NonNullable<NoteBody['error_items']>[number];
type TakeawayValue = NonNullable<NoteBody['takeaways']>[number];
type TextValues = Pick<LessonNote, 'summary' | 'strengths' | 'improvements'>;

export const errorCategoryLabels: Record<ErrorItemValue['category'], string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
};
const labels = {
  summary: 'Tổng kết buổi học',
  strengths: 'Điểm làm tốt',
  improvements: 'Phần cần luyện thêm',
};
const fields = {
  summary: 'Nhập tổng kết từ 1 đến 5.000 ký tự.',
  strengths: 'Điểm làm tốt không được dài quá 5.000 ký tự.',
  improvements: 'Phần cần luyện thêm không được dài quá 5.000 ký tự.',
};
const valuesOf = (note?: LessonNote | null): TextValues => ({
  summary: note?.summary ?? '',
  strengths: note?.strengths ?? '',
  improvements: note?.improvements ?? '',
});
const errorItemsOf = (note?: LessonNote | null): ErrorItemValue[] =>
  (note?.error_items ?? []).map((item) => ({
    category: item.category,
    learner_expression: item.learner_expression,
    corrected_expression: item.corrected_expression,
    explanation: item.explanation,
  }));
const takeawaysOf = (note?: LessonNote | null): TakeawayValue[] =>
  (note?.takeaways ?? []).map((item) => ({
    phrase: item.phrase,
    usage_note: item.usage_note,
  }));

export function FeedbackSnippetPicker({
  focusSkill,
  disabled = false,
  onInsert,
  label = 'Chèn nhanh mẫu nhận xét',
}: {
  focusSkill?: Skill | null | undefined;
  disabled?: boolean | undefined;
  onInsert: (snippetBody: string) => void;
  label?: string | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'match'>(focusSkill ? 'match' : 'all');
  const snippetsLoad = useLoad(
    expanded ? 'feedback-snippet-picker:loaded' : 'feedback-snippet-picker:idle',
    async (signal) => {
      if (!expanded) return [] as FeedbackSnippetItem[];
      return loadFeedbackSnippets(signal)
        .then((res) => res.items)
        .catch(() => [] as FeedbackSnippetItem[]);
    },
    { retainOnReload: true },
  );

  const customItems = snippetsLoad.result.state === 'ready' ? snippetsLoad.result.data : [];
  const combined = [
    ...customItems.map((item) => ({
      id: item.id,
      title: item.title,
      body: item.body,
      skill: item.skill,
      category: item.category ?? 'Của tôi',
    })),
    ...BUILT_IN_FEEDBACK_SNIPPETS,
  ];
  const visible =
    filterMode === 'match' && focusSkill
      ? combined.filter((item) => !item.skill || item.skill === focusSkill)
      : combined;

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-border bg-muted/20 p-3"
      data-testid="feedback-snippet-picker"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <IconMessagePlus size={15} stroke={1.75} aria-hidden="true" />
          <span>{label}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {expanded && focusSkill && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => setFilterMode((m) => (m === 'match' ? 'all' : 'match'))}
            >
              {filterMode === 'match' ? 'Hiện tất cả mẫu' : 'Lọc theo kỹ năng'}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
          >
            {expanded ? 'Thu gọn mẫu' : 'Chọn mẫu nhận xét'}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {visible.map((item) => (
            <Button
              key={item.id}
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              title={item.body}
              onClick={() => onInsert(item.body)}
            >
              {item.title}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

export async function getLessonNote(id: string, signal?: AbortSignal) {
  try {
    return await request<LessonNote>('/lessons/' + id + '/notes', { ...(signal && { signal }) });
  } catch (error) {
    if (errorCode(error) === 'NOT_FOUND') return null;
    throw error;
  }
}

export function StructuredNoteDetails({
  note,
  studentEnrollmentId,
}: {
  note: Pick<LessonNote, 'error_items' | 'takeaways'>;
  studentEnrollmentId?: string | undefined;
}) {
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;
  const [saveCardInitial, setSaveCardInitial] = useState<CardEditorInitial | null>(null);
  const [savedNotice, setSavedNotice] = useState('');
  const firstError = note.error_items[0];
  const firstTakeaway = note.takeaways[0];
  const practiceHref =
    studentEnrollmentId && firstError
      ? `/student/tu-luyen?ho-so=${encodeURIComponent(studentEnrollmentId)}&loi-buoi-hoc=${encodeURIComponent(firstError.id)}&ky-nang=${
          firstError.category === 'pronunciation' || firstError.category === 'fluency'
            ? 'speaking'
            : 'writing'
        }`
      : studentEnrollmentId && firstTakeaway
        ? `/student/tu-luyen?ho-so=${encodeURIComponent(studentEnrollmentId)}&ghi-nho=${encodeURIComponent(firstTakeaway.id)}&ky-nang=speaking`
        : null;

  return (
    <>
      {savedNotice && <Notice>{savedNotice}</Notice>}
      {practiceHref && (
        <div className="form-actions" data-testid="lesson-detail-ai-practice-cta">
          <Button asChild variant="outline">
            <Link to={practiceHref} state={{ returnTo }}>
              Tự luyện lỗi buổi học với AI
            </Link>
          </Button>
        </div>
      )}
      {note.error_items.length > 0 && (
        <div>
          <h3>Lỗi cần sửa</h3>
          <ul className="lesson-structured-list">
            {note.error_items.map((item) => {
              const skill =
                item.category === 'pronunciation' || item.category === 'fluency'
                  ? 'speaking'
                  : 'writing';
              return (
                <li key={item.id}>
                  <div className="lesson-structured-head">
                    <Badge variant="outline">{errorCategoryLabels[item.category]}</Badge>
                    {studentEnrollmentId && (
                      <div className="practice-badge-row">
                        <Link
                          className="text-link"
                          to={`/student/tu-luyen?ho-so=${encodeURIComponent(studentEnrollmentId)}&loi-buoi-hoc=${encodeURIComponent(item.id)}&ky-nang=${skill}`}
                          state={{ returnTo }}
                        >
                          Luyện sửa lỗi này với AI
                        </Link>
                        <button
                          type="button"
                          className="button secondary"
                          onClick={() => {
                            setSavedNotice('');
                            setSaveCardInitial({
                              skill,
                              category: item.category,
                              prompt_front:
                                `Sửa lỗi (${errorCategoryLabels[item.category]}): "${item.learner_expression}"`.slice(
                                  0,
                                  500,
                                ),
                              answer_back:
                                `${item.corrected_expression}${item.explanation ? ` — ${item.explanation}` : ''}`.slice(
                                  0,
                                  1000,
                                ),
                              example_sentence: item.corrected_expression.slice(0, 500),
                            });
                          }}
                        >
                          <IconBookmarkPlus size={16} aria-hidden="true" />
                          <span>Lưu vào sổ từ</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <p>
                    <strong>Nói/viết chưa chuẩn:</strong>{' '}
                    {studentEnrollmentId ? (
                      <ClickableTextWithLookup
                        text={item.learner_expression}
                        enrollmentId={studentEnrollmentId}
                        skill={skill}
                        sourceLabel="Lỗi buổi học 1–1"
                        onWordSaved={() => setSavedNotice('Đã lưu từ vào sổ tay ôn tập.')}
                      />
                    ) : (
                      <span>{item.learner_expression}</span>
                    )}
                  </p>
                  <p>
                    <strong>Diễn đạt đúng:</strong>{' '}
                    {studentEnrollmentId ? (
                      <ClickableTextWithLookup
                        text={item.corrected_expression}
                        enrollmentId={studentEnrollmentId}
                        skill={skill}
                        sourceLabel="Diễn đạt chuẩn buổi 1–1"
                        onWordSaved={() => setSavedNotice('Đã lưu từ vào sổ tay ôn tập.')}
                      />
                    ) : (
                      <span>{item.corrected_expression}</span>
                    )}
                  </p>
                  {item.explanation && (
                    <p className="muted">
                      {studentEnrollmentId ? (
                        <ClickableTextWithLookup
                          text={item.explanation}
                          enrollmentId={studentEnrollmentId}
                          skill={skill}
                          sourceLabel="Nhận xét buổi học 1–1"
                          onWordSaved={() => setSavedNotice('Đã lưu từ vào sổ tay ôn tập.')}
                        />
                      ) : (
                        item.explanation
                      )}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {note.takeaways.length > 0 && (
        <div>
          <h3>Cụm từ cần ghi nhớ</h3>
          <ul className="lesson-structured-list">
            {note.takeaways.map((item) => (
              <li key={item.id}>
                <div className="lesson-structured-head">
                  <p style={{ margin: 0 }}>
                    <strong>
                      {studentEnrollmentId ? (
                        <ClickableTextWithLookup
                          text={item.phrase}
                          enrollmentId={studentEnrollmentId}
                          skill="speaking"
                          sourceLabel="Ghi nhớ buổi học 1–1"
                          onWordSaved={() => setSavedNotice('Đã lưu từ vào sổ tay ôn tập.')}
                        />
                      ) : (
                        item.phrase
                      )}
                    </strong>
                  </p>
                  {studentEnrollmentId && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        setSavedNotice('');
                        setSaveCardInitial({
                          skill: 'speaking',
                          category: 'vocabulary',
                          prompt_front: item.phrase.slice(0, 500),
                          answer_back: (item.usage_note || item.phrase).slice(0, 1000),
                          example_sentence: item.phrase.slice(0, 500),
                        });
                      }}
                    >
                      <IconBookmarkPlus size={16} aria-hidden="true" />
                      <span>Lưu vào sổ từ</span>
                    </button>
                  )}
                </div>
                {item.usage_note && (
                  <p className="muted">
                    {studentEnrollmentId ? (
                      <ClickableTextWithLookup
                        text={item.usage_note}
                        enrollmentId={studentEnrollmentId}
                        skill="speaking"
                        sourceLabel="Ghi nhớ buổi học 1–1"
                        onWordSaved={() => setSavedNotice('Đã lưu từ vào sổ tay ôn tập.')}
                      />
                    ) : (
                      item.usage_note
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {studentEnrollmentId && saveCardInitial && (
        <PracticeCardEditor
          enrollmentId={studentEnrollmentId}
          initial={saveCardInitial}
          onClose={() => setSaveCardInitial(null)}
          onSaved={() => {
            setSaveCardInitial(null);
            setSavedNotice('Đã lưu thẻ vào sổ từ ôn tập.');
          }}
        />
      )}
    </>
  );
}

function NoteContent({
  note,
  studentEnrollmentId,
}: {
  note: LessonNote;
  studentEnrollmentId?: string | undefined;
}) {
  return (
    <SelectionTranslateWrapper
      enabled={Boolean(studentEnrollmentId)}
      enrollmentId={studentEnrollmentId}
      sourceLabel="Nhận xét buổi học 1–1"
      skill="speaking"
    >
      <div className="lesson-note-content" data-testid="lesson-note-content">
        {(['summary', 'strengths', 'improvements'] as const).map(
          (name) =>
            note[name] && (
              <div key={name}>
                <h3>{labels[name]}</h3>
                <p>
                  {studentEnrollmentId ? (
                    <ClickableTextWithLookup
                      text={note[name]}
                      enrollmentId={studentEnrollmentId}
                      skill="speaking"
                      sourceLabel="Nhận xét buổi học 1–1"
                    />
                  ) : (
                    note[name]
                  )}
                </p>
              </div>
            ),
        )}
        <StructuredNoteDetails note={note} studentEnrollmentId={studentEnrollmentId} />
        <p className="muted lesson-note-time">
          Cập nhật {fullDay(note.updated_at)} · {timeLabel(note.updated_at)}
        </p>
      </div>
    </SelectionTranslateWrapper>
  );
}

export function LessonNotes({
  lessonId,
  canEdit,
  revision,
  studentEnrollmentId,
  hasNotes,
  onSaved,
}: {
  lessonId: string;
  canEdit: boolean;
  revision: number;
  studentEnrollmentId?: string | undefined;
  hasNotes?: boolean | undefined;
  onSaved?: () => void;
}) {
  const [created, setCreated] = useState(false);
  useEffect(() => {
    setCreated(false);
  }, [lessonId]);
  const shouldLoad = hasNotes !== false || created;
  const { result, reload } = useLoad(
    lessonId + ':' + revision + ':' + (shouldLoad ? '1' : '0'),
    (signal) => (shouldLoad ? getLessonNote(lessonId, signal) : Promise.resolve(null)),
  );
  const [editing, setEditing] = useState<{ note: LessonNote | null }>();
  const [message, setMessage] = useState('');
  const returnFocus = useRef(false);
  useEffect(() => {
    if (!editing && result.state === 'ready' && returnFocus.current) {
      const button = document.getElementById('lesson-note-edit');
      button?.focus();
      if (button) keepFocusedControlVisible(button);
      returnFocus.current = false;
    }
  }, [editing, result.state]);
  return (
    <Card className="section-gap" aria-labelledby="lesson-notes-title">
      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="panel-heading flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              id="lesson-notes-title"
              className="text-base font-semibold tracking-tight text-foreground"
            >
              Nhận xét buổi học
            </h2>
            {canEdit && (
              <p className="text-sm text-muted-foreground">
                Học viên xem được nhận xét ngay sau khi lưu.
              </p>
            )}
          </div>
          {canEdit && !editing && result.state === 'ready' && (
            <Button
              type="button"
              variant="outline"
              id="lesson-note-edit"
              onClick={() => {
                setMessage('');
                setEditing({ note: result.data });
              }}
            >
              {result.data ? 'Sửa nhận xét' : 'Viết nhận xét'}
            </Button>
          )}
        </div>
        {message && <Notice>{message}</Notice>}
        {editing ? (
          <NoteForm
            lessonId={lessonId}
            initial={editing.note}
            onConfirmed={() => {
              setCreated(true);
              onSaved?.();
            }}
            close={() => {
              returnFocus.current = true;
              setEditing(undefined);
              reload();
            }}
            saved={(confirmation) => {
              returnFocus.current = true;
              setCreated(true);
              onSaved?.();
              setMessage(confirmation);
              setEditing(undefined);
              reload();
            }}
          />
        ) : result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data ? (
          <NoteContent note={result.data} studentEnrollmentId={studentEnrollmentId} />
        ) : (
          <Empty>Giáo viên chưa ghi nhận xét cho buổi học này.</Empty>
        )}
      </CardContent>
    </Card>
  );
}

function sameStructured(
  row: LessonNote,
  errorItems: readonly ErrorItemValue[],
  takeaways: readonly TakeawayValue[],
) {
  return (
    JSON.stringify(errorItemsOf(row)) === JSON.stringify(errorItems) &&
    JSON.stringify(takeawaysOf(row)) === JSON.stringify(takeaways)
  );
}

function NoteForm({
  lessonId,
  initial,
  onConfirmed,
  close,
  saved,
}: {
  lessonId: string;
  initial: LessonNote | null;
  onConfirmed?: () => void;
  close: () => void;
  saved: (confirmation: string) => void;
}) {
  const [values, setValues] = useState(valuesOf(initial));
  const [errorItems, setErrorItems] = useState<ErrorItemValue[]>(errorItemsOf(initial));
  const [takeaways, setTakeaways] = useState<TakeawayValue[]>(takeawaysOf(initial));
  const [version, setVersion] = useState(initial?.version ?? 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState('');
  const [snippetTarget, setSnippetTarget] = useState<keyof TextValues>('improvements');
  const [conflict, setConflict] = useState(false),
    [latest, setLatest] = useState<LessonNote | null>();
  const [pending, setPending] = useState<NoteBody>(),
    [match, setMatch] = useState(false);
  const action = useAction();
  const focusVisibility = useFormFocusVisibility();
  const firstInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    firstInput.current?.focus();
    if (firstInput.current) keepFocusedControlVisible(firstInput.current);
  }, []);
  async function readLatest() {
    const row = await getLessonNote(lessonId, timeoutSignal());
    if (row) onConfirmed?.();
    setLatest(row);
    return row;
  }
  async function reconcile(body: NoteBody) {
    const row = await readLatest();
    setMatch(
      Boolean(
        row &&
        row.version > body.version &&
        row.summary === body.summary &&
        row.strengths === body.strengths &&
        row.improvements === body.improvements &&
        sameStructured(row, body.error_items ?? [], body.takeaways ?? []),
      ),
    );
  }
  return (
    <form
      noValidate
      {...focusVisibility}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || conflict) return;
        const next = Object.fromEntries(
          Object.entries(values).map(([name, value]) => [name, value.trim()]),
        ) as TextValues;
        const cleanErrors = errorItems.map((item) => ({
          category: item.category,
          learner_expression: item.learner_expression.trim(),
          corrected_expression: item.corrected_expression.trim(),
          explanation: (item.explanation ?? '').trim(),
        }));
        const cleanTakeaways = takeaways.map((item) => ({
          phrase: item.phrase.trim(),
          usage_note: (item.usage_note ?? '').trim(),
        }));
        const invalid: Record<string, string> = {};
        for (const name of ['summary', 'strengths', 'improvements'] as const)
          if (next[name].length > 5000 || (name === 'summary' && !next.summary))
            invalid[name] = fields[name];
        cleanErrors.forEach((item, index) => {
          if (!item.learner_expression || item.learner_expression.length > 1000)
            invalid[`error-${index}-learner`] = 'Nhập cách diễn đạt của học viên (1–1.000 ký tự).';
          if (!item.corrected_expression || item.corrected_expression.length > 1000)
            invalid[`error-${index}-corrected`] = 'Nhập cách diễn đạt đúng (1–1.000 ký tự).';
          if (item.explanation.length > 2000)
            invalid[`error-${index}-explanation`] = 'Giải thích tối đa 2.000 ký tự.';
        });
        cleanTakeaways.forEach((item, index) => {
          if (!item.phrase || item.phrase.length > 1000)
            invalid[`takeaway-${index}-phrase`] = 'Nhập cụm từ ghi nhớ (1–1.000 ký tự).';
          if (item.usage_note.length > 2000)
            invalid[`takeaway-${index}-usage`] = 'Ghi chú tối đa 2.000 ký tự.';
        });
        setErrors(invalid);
        focusField('lesson-note-', invalid);
        if (Object.keys(invalid).length) return;
        const body: NoteBody = {
          ...next,
          error_items: cleanErrors,
          takeaways: cleanTakeaways,
          version,
        };
        void action.run(async () => {
          try {
            await request<LessonNote>('/lessons/' + lessonId + '/notes', { method: 'PUT', body });
            saved('Đã lưu nhận xét buổi học.');
          } catch (error) {
            if (uncertainWrite(error)) {
              setPending(body);
              await reconcile(body);
              return;
            }
            if (errorCode(error) === 'VERSION_CONFLICT') {
              setConflict(true);
              await readLatest();
              return;
            }
            const invalidFields = serverFields(error, fields);
            setErrors(invalidFields);
            focusField('lesson-note-', invalidFields);
            if (!Object.keys(invalidFields).length) throw error;
          }
        });
      }}
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="lesson-note-snippet-target"
            className="text-xs font-medium text-muted-foreground"
          >
            Chèn mẫu nhận xét vào:
          </label>
          <NativeSelect
            id="lesson-note-snippet-target"
            value={snippetTarget}
            disabled={action.busy || Boolean(pending)}
            onChange={(event) => setSnippetTarget(event.target.value as keyof TextValues)}
            className="min-h-11 max-w-[220px]"
          >
            <option value="improvements">{labels.improvements}</option>
            <option value="strengths">{labels.strengths}</option>
            <option value="summary">{labels.summary}</option>
          </NativeSelect>
        </div>
        <FeedbackSnippetPicker
          disabled={action.busy || Boolean(pending)}
          onInsert={(body) =>
            setValues((prev) => ({
              ...prev,
              [snippetTarget]: appendFeedbackSnippet(prev[snippetTarget], body).slice(0, 5000),
            }))
          }
        />
      </div>
      {(['summary', 'strengths', 'improvements'] as const).map((name) => (
        <Field
          key={name}
          id={'lesson-note-' + name}
          label={labels[name]}
          help={
            name === 'summary'
              ? 'Bắt buộc. Tối đa 5.000 ký tự.'
              : 'Không bắt buộc. Tối đa 5.000 ký tự.'
          }
          error={errors[name]}
        >
          <Textarea
            id={'lesson-note-' + name}
            ref={name === 'summary' ? firstInput : undefined}
            rows={name === 'summary' ? 5 : 3}
            value={values[name]}
            maxLength={5000}
            disabled={action.busy || Boolean(pending)}
            aria-invalid={Boolean(errors[name])}
            aria-describedby={
              'lesson-note-' +
              name +
              '-help' +
              (errors[name] ? ' lesson-note-' + name + '-error' : '')
            }
            onChange={(event) => setValues({ ...values, [name]: event.target.value })}
          />
        </Field>
      ))}
      <section className="lesson-structured-editor" aria-label="Nhật ký lỗi cần sửa">
        <div className="panel-heading">
          <div>
            <h3>Lỗi cần sửa</h3>
            <p className="muted">
              Tối đa 20 mục. Nếu có mục lỗi hoặc cụm từ ghi nhớ, học viên sẽ nhận nhắc ôn tập sau 24
              giờ.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={action.busy || Boolean(pending) || errorItems.length >= 20}
            onClick={() =>
              setErrorItems([
                ...errorItems,
                {
                  category: 'grammar',
                  learner_expression: '',
                  corrected_expression: '',
                  explanation: '',
                },
              ])
            }
          >
            Thêm lỗi cần sửa
          </Button>
        </div>
        {errorItems.map((item, index) => (
          <fieldset className="lesson-fieldset-row" key={index}>
            <legend>Lỗi {index + 1}</legend>
            <Field id={`lesson-note-error-${index}-category`} label="Phân loại lỗi">
              <NativeSelect
                id={`lesson-note-error-${index}-category`}
                value={item.category}
                disabled={action.busy || Boolean(pending)}
                onChange={(event) =>
                  setErrorItems(
                    errorItems.map((row, idx) =>
                      idx === index
                        ? { ...row, category: event.target.value as ErrorItemValue['category'] }
                        : row,
                    ),
                  )
                }
              >
                {Object.entries(errorCategoryLabels).map(([value, title]) => (
                  <option key={value} value={value}>
                    {title}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field
              id={`lesson-note-error-${index}-learner`}
              label="Cách học viên nói/viết"
              error={errors[`error-${index}-learner`]}
            >
              <TextInput
                id={`lesson-note-error-${index}-learner`}
                value={item.learner_expression}
                maxLength={1000}
                disabled={action.busy || Boolean(pending)}
                aria-invalid={Boolean(errors[`error-${index}-learner`])}
                onChange={(event) =>
                  setErrorItems(
                    errorItems.map((row, idx) =>
                      idx === index ? { ...row, learner_expression: event.target.value } : row,
                    ),
                  )
                }
              />
            </Field>
            <Field
              id={`lesson-note-error-${index}-corrected`}
              label="Cách diễn đạt đúng"
              error={errors[`error-${index}-corrected`]}
            >
              <TextInput
                id={`lesson-note-error-${index}-corrected`}
                value={item.corrected_expression}
                maxLength={1000}
                disabled={action.busy || Boolean(pending)}
                aria-invalid={Boolean(errors[`error-${index}-corrected`])}
                onChange={(event) =>
                  setErrorItems(
                    errorItems.map((row, idx) =>
                      idx === index ? { ...row, corrected_expression: event.target.value } : row,
                    ),
                  )
                }
              />
            </Field>
            <Field
              id={`lesson-note-error-${index}-explanation`}
              label="Giải thích (không bắt buộc)"
              error={errors[`error-${index}-explanation`]}
            >
              <TextInput
                id={`lesson-note-error-${index}-explanation`}
                value={item.explanation ?? ''}
                maxLength={2000}
                disabled={action.busy || Boolean(pending)}
                aria-invalid={Boolean(errors[`error-${index}-explanation`])}
                onChange={(event) =>
                  setErrorItems(
                    errorItems.map((row, idx) =>
                      idx === index ? { ...row, explanation: event.target.value } : row,
                    ),
                  )
                }
              />
            </Field>
            <Button
              type="button"
              variant="outline"
              disabled={action.busy || Boolean(pending)}
              onClick={() => setErrorItems(errorItems.filter((_, idx) => idx !== index))}
            >
              Xóa lỗi {index + 1}
            </Button>
          </fieldset>
        ))}
      </section>
      <section className="lesson-structured-editor" aria-label="Cụm từ cần ghi nhớ">
        <div className="panel-heading">
          <div>
            <h3>Cụm từ cần ghi nhớ</h3>
            <p className="muted">Tối đa 20 mục.</p>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={action.busy || Boolean(pending) || takeaways.length >= 20}
            onClick={() => setTakeaways([...takeaways, { phrase: '', usage_note: '' }])}
          >
            Thêm cụm từ ghi nhớ
          </Button>
        </div>
        {takeaways.map((item, index) => (
          <fieldset className="lesson-fieldset-row" key={index}>
            <legend>Ghi nhớ {index + 1}</legend>
            <Field
              id={`lesson-note-takeaway-${index}-phrase`}
              label="Cụm từ / mẫu câu"
              error={errors[`takeaway-${index}-phrase`]}
            >
              <TextInput
                id={`lesson-note-takeaway-${index}-phrase`}
                value={item.phrase}
                maxLength={1000}
                disabled={action.busy || Boolean(pending)}
                aria-invalid={Boolean(errors[`takeaway-${index}-phrase`])}
                onChange={(event) =>
                  setTakeaways(
                    takeaways.map((row, idx) =>
                      idx === index ? { ...row, phrase: event.target.value } : row,
                    ),
                  )
                }
              />
            </Field>
            <Field
              id={`lesson-note-takeaway-${index}-usage`}
              label="Ghi chú cách dùng (không bắt buộc)"
              error={errors[`takeaway-${index}-usage`]}
            >
              <TextInput
                id={`lesson-note-takeaway-${index}-usage`}
                value={item.usage_note ?? ''}
                maxLength={2000}
                disabled={action.busy || Boolean(pending)}
                aria-invalid={Boolean(errors[`takeaway-${index}-usage`])}
                onChange={(event) =>
                  setTakeaways(
                    takeaways.map((row, idx) =>
                      idx === index ? { ...row, usage_note: event.target.value } : row,
                    ),
                  )
                }
              />
            </Field>
            <Button
              type="button"
              variant="outline"
              disabled={action.busy || Boolean(pending)}
              onClick={() => setTakeaways(takeaways.filter((_, idx) => idx !== index))}
            >
              Xóa ghi nhớ {index + 1}
            </Button>
          </fieldset>
        ))}
      </section>
      {action.error && <Notice error>{action.error}</Notice>}
      {choice && <Notice>{choice}</Notice>}
      {conflict && (
        <div className="lesson-comparison" role="alert">
          <p>
            Nhận xét đã thay đổi. Nội dung đang nhập vẫn được giữ. Kiểm tra bản mới trước khi lưu.
          </p>
          {latest ? (
            <div className="flex flex-wrap gap-2">
              <NoteContent note={latest} />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setVersion(latest.version);
                  setConflict(false);
                  setChoice('Đã giữ nội dung đang nhập. Lưu sẽ thay thế nhận xét vừa xem.');
                  action.clearError();
                }}
              >
                Giữ nội dung đang nhập
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setValues(valuesOf(latest));
                  setErrorItems(errorItemsOf(latest));
                  setTakeaways(takeawaysOf(latest));
                  setVersion(latest.version);
                  setConflict(false);
                  setErrors({});
                  setChoice('Đã nạp nhận xét hiện tại trên hệ thống.');
                  action.clearError();
                }}
              >
                Nạp nhận xét mới
              </Button>
            </div>
          ) : latest === null ? (
            <p>Chưa đọc được nhận xét hiện tại. Về buổi học để kiểm tra lại.</p>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  await readLatest();
                })
              }
            >
              Tải nhận xét mới
            </Button>
          )}
        </div>
      )}
      {pending && (
        <div className="lesson-comparison" role="status">
          <p>
            {match
              ? 'Đã tìm thấy nhận xét trùng nội dung trên hệ thống. Mở lại nhận xét để kiểm tra.'
              : 'Chưa xác nhận được kết quả lưu. Nội dung đang nhập vẫn được giữ. Hãy kiểm tra lại kết quả.'}
          </p>
          {match ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => saved('Đã tìm thấy nhận xét trùng nội dung trên hệ thống.')}
            >
              Xem nhận xét đã lưu
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => void action.run(() => reconcile(pending))}
            >
              Kiểm tra kết quả
            </Button>
          )}
        </div>
      )}
      <div className="form-actions flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
          Hủy
        </Button>
        <Button type="submit" disabled={action.busy || Boolean(pending) || conflict}>
          {action.busy ? 'Đang lưu…' : 'Lưu nhận xét'}
        </Button>
      </div>
    </form>
  );
}
