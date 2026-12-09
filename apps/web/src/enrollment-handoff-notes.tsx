import { useState } from 'react';
import { IconClipboardList, IconPlus, IconRefresh } from '@tabler/icons-react';
import { useAction, useLoad } from './api';
import {
  createEnrollmentHandoffNote,
  listEnrollmentHandoffNotes,
  type EnrollmentHandoffNote,
  type HandoffNoteKind,
} from './classroom-booking-api';
import { errorMessage } from './copy';
import { calendarDate, timeLabel } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { Textarea } from './components/ui/textarea';
import { Field, LoadState, Notice } from './ui';

const HANDOFF_KIND_LABELS: Record<HandoffNoteKind, string> = {
  mentor_change: 'Đổi giáo viên phụ trách',
  substitute: 'Bàn giao dạy thay',
  general: 'Ghi chú bàn giao chung',
};

export function validateHandoffNoteInput(input: { summary: string }): string | null {
  const trimmed = input.summary.trim();
  if (!trimmed) {
    return 'Nhập tóm tắt bàn giao cho giáo viên tiếp theo.';
  }
  if (trimmed.length > 4000) {
    return 'Tóm tắt bàn giao tối đa 4.000 ký tự.';
  }
  return null;
}

function HandoffFieldRow({ label, value }: { label: string; value: string | null }) {
  if (!value || !value.trim()) return null;
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      <dt className="font-semibold text-muted-foreground">{label}</dt>
      <dd className="m-0 whitespace-pre-wrap text-foreground">{value}</dd>
    </div>
  );
}

export function EnrollmentHandoffNotesCard({
  enrollmentId,
  canCreate = false,
  defaultKind = 'general',
  fromTeacherId = null,
  toTeacherId = null,
}: {
  enrollmentId: string;
  canCreate?: boolean;
  defaultKind?: HandoffNoteKind;
  fromTeacherId?: string | null;
  toTeacherId?: string | null;
}) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [kind, setKind] = useState<HandoffNoteKind>(defaultKind);
  const [summary, setSummary] = useState('');
  const [learnerProfile, setLearnerProfile] = useState('');
  const [strengths, setStrengths] = useState('');
  const [recurringErrors, setRecurringErrors] = useState('');
  const [curriculumPosition, setCurriculumPosition] = useState('');
  const [nextRecommendations, setNextRecommendations] = useState('');
  const [preferredTopics, setPreferredTopics] = useState('');
  const [summaryError, setSummaryError] = useState('');
  const [notice, setNotice] = useState('');

  const action = useAction();

  const notesLoad = useLoad(
    `enrollment-handoff-notes:${enrollmentId}`,
    (signal) => listEnrollmentHandoffNotes(enrollmentId, { limit: 20 }, signal),
    { retainOnReload: true },
  );

  const items: readonly EnrollmentHandoffNote[] =
    notesLoad.result.state === 'ready' ? notesLoad.result.data.items : [];

  function resetForm() {
    setSummary('');
    setLearnerProfile('');
    setStrengths('');
    setRecurringErrors('');
    setCurriculumPosition('');
    setNextRecommendations('');
    setPreferredTopics('');
    setSummaryError('');
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const validation = validateHandoffNoteInput({ summary });
    if (validation) {
      setSummaryError(validation);
      return;
    }
    setSummaryError('');
    setNotice('');
    void action.run(
      async () => {
        await createEnrollmentHandoffNote(enrollmentId, {
          handoff_kind: kind,
          from_teacher_id: fromTeacherId,
          to_teacher_id: toTeacherId,
          summary: summary.trim(),
          learner_profile: learnerProfile.trim() || null,
          strengths: strengths.trim() || null,
          recurring_errors: recurringErrors.trim() || null,
          curriculum_position: curriculumPosition.trim() || null,
          next_lesson_recommendations: nextRecommendations.trim() || null,
          preferred_topics: preferredTopics.trim() || null,
        });
        resetForm();
        setComposerOpen(false);
        setNotice('Đã lưu ghi chú bàn giao cho hồ sơ học này.');
        notesLoad.reload();
      },
      (err) => errorMessage(err),
    );
  }

  return (
    <Card className="my-3" data-testid="enrollment-handoff-notes-card">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <IconClipboardList
              size={17}
              stroke={1.75}
              className="text-primary"
              aria-hidden="true"
            />
            <CardTitle className="text-sm">Ghi chú bàn giao giáo viên</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Thông tin trọng tâm về học viên, lỗi thường gặp và định hướng buổi tới khi dạy thay hoặc
            chuyển giáo viên phụ trách.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => notesLoad.reload()}
            disabled={notesLoad.result.state === 'loading'}
          >
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>Tải lại</span>
          </Button>
          {canCreate && (
            <Button
              type="button"
              size="sm"
              variant={composerOpen ? 'outline' : 'default'}
              onClick={() => {
                setComposerOpen((prev) => !prev);
                setSummaryError('');
                action.clearError();
              }}
            >
              <IconPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>{composerOpen ? 'Đóng biểu mẫu' : 'Thêm ghi chú bàn giao'}</span>
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {notice && <Notice>{notice}</Notice>}

        {canCreate && composerOpen && (
          <form
            noValidate
            onSubmit={handleSubmit}
            className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 p-4"
          >
            <Field id={`handoff-kind-${enrollmentId}`} label="Loại bàn giao">
              <NativeSelect
                id={`handoff-kind-${enrollmentId}`}
                value={kind}
                disabled={action.busy}
                onChange={(event) => setKind(event.target.value as HandoffNoteKind)}
              >
                <option value="substitute">{HANDOFF_KIND_LABELS.substitute}</option>
                <option value="mentor_change">{HANDOFF_KIND_LABELS.mentor_change}</option>
                <option value="general">{HANDOFF_KIND_LABELS.general}</option>
              </NativeSelect>
            </Field>

            <Field
              id={`handoff-summary-${enrollmentId}`}
              label="Tóm tắt bàn giao (bắt buộc)"
              error={summaryError}
            >
              <Textarea
                id={`handoff-summary-${enrollmentId}`}
                rows={3}
                maxLength={4000}
                value={summary}
                disabled={action.busy}
                aria-invalid={Boolean(summaryError)}
                placeholder="Tóm tắt trình độ hiện tại, nhịp độ học và lưu ý quan trọng cho giáo viên tiếp nhận."
                onChange={(event) => {
                  setSummary(event.target.value);
                  if (summaryError) setSummaryError('');
                }}
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field id={`handoff-position-${enrollmentId}`} label="Vị trí giáo trình hiện tại">
                <Input
                  id={`handoff-position-${enrollmentId}`}
                  maxLength={1000}
                  value={curriculumPosition}
                  disabled={action.busy}
                  placeholder="Ví dụ: Module 2 · Unit 4 — Thuyết trình công việc"
                  onChange={(event) => setCurriculumPosition(event.target.value)}
                />
              </Field>
              <Field id={`handoff-topics-${enrollmentId}`} label="Chủ đề học viên yêu thích">
                <Input
                  id={`handoff-topics-${enrollmentId}`}
                  maxLength={1000}
                  value={preferredTopics}
                  disabled={action.busy}
                  placeholder="Ví dụ: Sản phẩm công nghệ, du lịch, phỏng vấn"
                  onChange={(event) => setPreferredTopics(event.target.value)}
                />
              </Field>
              <Field id={`handoff-strengths-${enrollmentId}`} label="Điểm mạnh">
                <Textarea
                  id={`handoff-strengths-${enrollmentId}`}
                  rows={2}
                  maxLength={2000}
                  value={strengths}
                  disabled={action.busy}
                  placeholder="Phản xạ nghe tốt, tự tin trao đổi ý tưởng…"
                  onChange={(event) => setStrengths(event.target.value)}
                />
              </Field>
              <Field id={`handoff-errors-${enrollmentId}`} label="Lỗi thường gặp cần sửa">
                <Textarea
                  id={`handoff-errors-${enrollmentId}`}
                  rows={2}
                  maxLength={2000}
                  value={recurringErrors}
                  disabled={action.busy}
                  placeholder="Quên âm cuối -s/-ed, nhầm thì quá khứ đơn và hiện tại hoàn thành…"
                  onChange={(event) => setRecurringErrors(event.target.value)}
                />
              </Field>
            </div>

            <Field id={`handoff-profile-${enrollmentId}`} label="Phong cách học & tính cách">
              <Textarea
                id={`handoff-profile-${enrollmentId}`}
                rows={2}
                maxLength={2000}
                value={learnerProfile}
                disabled={action.busy}
                placeholder="Ưa luyện nói thực tế, thích sửa lỗi ngay cuối lượt nói…"
                onChange={(event) => setLearnerProfile(event.target.value)}
              />
            </Field>

            <Field id={`handoff-next-${enrollmentId}`} label="Đề xuất cho buổi học kế tiếp">
              <Textarea
                id={`handoff-next-${enrollmentId}`}
                rows={2}
                maxLength={2000}
                value={nextRecommendations}
                disabled={action.busy}
                placeholder="Ôn 10 phút mẫu câu phản biện rồi đóng vai cuộc họp ngắn."
                onChange={(event) => setNextRecommendations(event.target.value)}
              />
            </Field>

            {action.error && <Notice error>{action.error}</Notice>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={action.busy}
                onClick={() => setComposerOpen(false)}
              >
                Hủy
              </Button>
              <Button type="submit" size="sm" disabled={action.busy}>
                {action.busy ? 'Đang lưu…' : 'Lưu ghi chú bàn giao'}
              </Button>
            </div>
          </form>
        )}

        {notesLoad.result.state === 'loading' && items.length === 0 ? (
          <LoadState />
        ) : notesLoad.result.state === 'error' ? (
          <LoadState message={notesLoad.result.message} retry={notesLoad.reload} />
        ) : items.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Chưa có ghi chú bàn giao nào cho hồ sơ học này.
          </p>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {items.map((note) => (
              <li
                key={note.id}
                className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{HANDOFF_KIND_LABELS[note.handoff_kind]}</Badge>
                    <span className="text-xs font-medium text-foreground">
                      {note.author_name ?? 'Giáo viên / Quản trị'}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {calendarDate(note.created_at)} · {timeLabel(note.created_at)}
                  </span>
                </div>
                <p className="m-0 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                  {note.summary}
                </p>
                <dl className="m-0 grid gap-2 border-t border-border/70 pt-2 sm:grid-cols-2">
                  <HandoffFieldRow label="Vị trí giáo trình" value={note.curriculum_position} />
                  <HandoffFieldRow label="Chủ đề yêu thích" value={note.preferred_topics} />
                  <HandoffFieldRow label="Điểm mạnh" value={note.strengths} />
                  <HandoffFieldRow label="Lỗi thường gặp" value={note.recurring_errors} />
                  <HandoffFieldRow label="Hồ sơ học viên" value={note.learner_profile} />
                  <HandoffFieldRow
                    label="Đề xuất buổi tới"
                    value={note.next_lesson_recommendations}
                  />
                </dl>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
