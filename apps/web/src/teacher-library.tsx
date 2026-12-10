import { useMemo, useState } from 'react';
import { IconBook, IconEdit, IconPlus, IconSend, IconTrash } from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from './api';
import type { Assignment, Enrollment, Input, Output, User } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import {
  defaultFutureDueLocal,
  getUserTimezone,
  localDateTimeInTimezone,
  timezoneDisplayLabel,
} from './dates';
import { resolveStudentName } from './teacher-schedule-data';
import { useTeacherWorkspace } from './teacher-shell';
import { Empty, Field, Heading, LoadState, Modal, Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

export type TeachingResourcePage = Output<'/api/v1/teaching-resources'>;
export type TeachingResource = TeachingResourcePage['items'][number];

const KIND_LABELS: Record<TeachingResource['kind'], string> = {
  assignment_template: 'Mẫu bài tập',
  lesson_material: 'Tài liệu buổi học',
  worksheet: 'Phiếu bài tập',
};

const VISIBILITY_LABELS: Record<TeachingResource['visibility'], string> = {
  private: 'Cá nhân',
  shared_center: 'Dùng chung trung tâm',
};

const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

function readInstructions(resource: TeachingResource): string {
  const raw = resource.content_json?.instructions ?? resource.content_json?.description;
  return typeof raw === 'string' ? raw : '';
}

export function AssignFromTemplateModal({
  enrollments,
  studentNames,
  initialTemplate,
  initialEnrollmentId,
  close,
  assigned,
}: {
  enrollments: readonly Enrollment[];
  studentNames: ReadonlyMap<string, string>;
  initialTemplate?: TeachingResource | null | undefined;
  initialEnrollmentId?: string | undefined;
  close: () => void;
  assigned: (assignment: Assignment) => void;
}) {
  const action = useAction();
  const viewerTimezone = getUserTimezone();
  const [defaultDue] = useState(() => defaultFutureDueLocal(3, 21, viewerTimezone));
  const [selectedTemplateId, setSelectedTemplateId] = useState(initialTemplate?.id ?? '');
  const [enrollmentId, setEnrollmentId] = useState(initialEnrollmentId || enrollments[0]?.id || '');
  const [titleOverride, setTitleOverride] = useState<string | null>(
    initialTemplate ? initialTemplate.title : null,
  );
  const [instructionsOverride, setInstructionsOverride] = useState<string | null>(
    initialTemplate ? readInstructions(initialTemplate) : null,
  );
  const [dueError, setDueError] = useState('');

  const resourcesLoad = useLoad(
    initialTemplate ? '' : 'assign-from-template:resources',
    async (signal) => {
      if (initialTemplate) return null;
      return request<TeachingResourcePage>(listPath('/teaching-resources', { limit: '100' }), {
        signal,
      });
    },
  );

  const templates = useMemo(() => {
    if (initialTemplate) return [initialTemplate];
    if (resourcesLoad.result.state !== 'ready' || !resourcesLoad.result.data) return [];
    return resourcesLoad.result.data.items;
  }, [initialTemplate, resourcesLoad.result]);

  const activeTemplate = useMemo(
    () => templates.find((item) => item.id === selectedTemplateId) ?? templates[0] ?? null,
    [templates, selectedTemplateId],
  );

  const titleValue = titleOverride ?? activeTemplate?.title ?? '';
  const instructionsValue =
    instructionsOverride ?? (activeTemplate ? readInstructions(activeTemplate) : '');

  function selectTemplate(nextId: string) {
    setSelectedTemplateId(nextId);
    setTitleOverride(null);
    setInstructionsOverride(null);
  }

  return (
    <Modal title="Giao bài tập từ mẫu học liệu" close={close} busy={action.busy}>
      {!initialTemplate && resourcesLoad.result.state !== 'ready' ? (
        <LoadState
          {...(resourcesLoad.result.state === 'error' && {
            message: resourcesLoad.result.message,
            retry: resourcesLoad.reload,
          })}
        />
      ) : templates.length === 0 ? (
        <div className="flex flex-col gap-3">
          <Empty>Chưa có học liệu hoặc mẫu bài tập nào trong thư viện.</Empty>
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={close}>
              Đóng
            </Button>
          </div>
        </div>
      ) : enrollments.length === 0 ? (
        <div className="flex flex-col gap-3">
          <Empty>Chưa có hồ sơ học viên đang hoạt động để giao bài.</Empty>
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={close}>
              Đóng
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!activeTemplate || !enrollmentId) return;
            const fields = new FormData(event.currentTarget);
            const due = localDateTimeInTimezone(String(fields.get('due') ?? ''), viewerTimezone);
            if (!Number.isFinite(due) || due <= Date.now()) {
              setDueError('Hãy chọn hạn nộp sau thời điểm hiện tại.');
              document.getElementById('tpl-due')?.focus();
              return;
            }
            const trimmedTitle = titleValue.trim();
            const trimmedInstructions = instructionsValue.trim();
            const body: Input<'/api/v1/assignments/from-template/{templateId}'> = {
              enrollment_id: enrollmentId,
              due_at: new Date(due).toISOString(),
              ...(trimmedTitle && { title: trimmedTitle }),
              ...(trimmedInstructions && { instructions: trimmedInstructions }),
            };
            void action.run(async () => {
              const created = await action.send<Assignment>(
                `/assignments/from-template/${encodeURIComponent(activeTemplate.id)}`,
                { method: 'POST', body },
              );
              assigned(created);
            });
          }}
        >
          {!initialTemplate && (
            <Field id="tpl-picker" label="Chọn mẫu từ thư viện">
              <NativeSelect
                id="tpl-picker"
                value={activeTemplate?.id ?? ''}
                onChange={(event) => selectTemplate(event.target.value)}
              >
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.title} · {KIND_LABELS[tpl.kind]}
                    {tpl.skill ? ` · ${skillNames[tpl.skill]}` : ''}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <Field id="tpl-enrollment" label="Học viên / Hồ sơ">
            <NativeSelect
              id="tpl-enrollment"
              value={enrollmentId}
              onChange={(event) => setEnrollmentId(event.target.value)}
            >
              {enrollments.map((row) => (
                <option key={row.id} value={row.id}>
                  {resolveStudentName(row.student_id, studentNames, row.student_display_name)} ·{' '}
                  {row.course_title_snapshot}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="tpl-title" label="Tên bài tập">
            <TextInput
              id="tpl-title"
              value={titleValue}
              onChange={(event) => setTitleOverride(event.target.value)}
              maxLength={250}
              required
            />
          </Field>
          <Field id="tpl-instructions" label="Yêu cầu bài tập">
            <Textarea
              id="tpl-instructions"
              rows={4}
              value={instructionsValue}
              onChange={(event) => setInstructionsOverride(event.target.value)}
              maxLength={10000}
            />
          </Field>
          <Field
            id="tpl-due"
            label="Hạn nộp"
            help={timezoneDisplayLabel(viewerTimezone)}
            error={dueError}
          >
            <TextInput
              id="tpl-due"
              name="due"
              type="datetime-local"
              defaultValue={defaultDue}
              required
              aria-invalid={Boolean(dueError)}
              aria-describedby={dueError ? 'tpl-due-error' : 'tpl-due-help'}
              onChange={() => setDueError('')}
            />
          </Field>
          {action.error && <Notice error>{action.error}</Notice>}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={close} disabled={action.busy}>
              Hủy
            </Button>
            <Button type="submit" disabled={action.busy || !activeTemplate || !enrollmentId}>
              {action.busy ? 'Đang giao…' : 'Giao bài tập'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function ResourceFormModal({
  initial,
  close,
  saved,
}: {
  initial: TeachingResource | null;
  close: () => void;
  saved: () => void;
}) {
  const action = useAction();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [kind, setKind] = useState<TeachingResource['kind']>(
    initial?.kind ?? 'assignment_template',
  );
  const [visibility, setVisibility] = useState<TeachingResource['visibility']>(
    initial?.visibility ?? 'private',
  );
  const [skill, setSkill] = useState<'' | Skill>(initial?.skill ?? '');
  const [cefrLevel, setCefrLevel] = useState(initial?.cefr_level ?? '');
  const [instructions, setInstructions] = useState(initial ? readInstructions(initial) : '');

  return (
    <Modal
      title={initial ? 'Chỉnh sửa học liệu' : 'Thêm học liệu mới'}
      close={close}
      busy={action.busy}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmedTitle = title.trim();
          if (!trimmedTitle) return;
          const contentJson: Record<string, unknown> = {
            ...(initial?.content_json ?? {}),
            instructions: instructions.trim(),
          };
          void action.run(async () => {
            if (initial) {
              const body: Input<'/api/v1/teaching-resources/{id}', 'patch'> = {
                title: trimmedTitle,
                kind,
                visibility,
                skill: skill || null,
                cefr_level: cefrLevel.trim() || null,
                content_json: contentJson,
                version: initial.version,
              };
              await action.send<TeachingResource>(
                `/teaching-resources/${encodeURIComponent(initial.id)}`,
                { method: 'PATCH', body },
              );
            } else {
              const body: Input<'/api/v1/teaching-resources', 'post'> = {
                title: trimmedTitle,
                kind,
                visibility,
                skill: skill || null,
                cefr_level: cefrLevel.trim() || null,
                content_json: contentJson,
              };
              await action.send<TeachingResource>('/teaching-resources', {
                method: 'POST',
                body,
              });
            }
            saved();
          });
        }}
      >
        <Field id="res-title" label="Tiêu đề">
          <TextInput
            id="res-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            required
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="res-kind" label="Loại học liệu">
            <NativeSelect
              id="res-kind"
              value={kind}
              onChange={(event) => setKind(event.target.value as TeachingResource['kind'])}
            >
              <option value="assignment_template">Mẫu bài tập</option>
              <option value="lesson_material">Tài liệu buổi học</option>
              <option value="worksheet">Phiếu bài tập</option>
            </NativeSelect>
          </Field>
          <Field id="res-visibility" label="Phạm vi chia sẻ">
            <NativeSelect
              id="res-visibility"
              value={visibility}
              onChange={(event) =>
                setVisibility(event.target.value as TeachingResource['visibility'])
              }
            >
              <option value="private">Cá nhân (chỉ mình tôi)</option>
              <option value="shared_center">Dùng chung trung tâm</option>
            </NativeSelect>
          </Field>
          <Field id="res-skill" label="Kỹ năng (không bắt buộc)">
            <NativeSelect
              id="res-skill"
              value={skill}
              onChange={(event) => setSkill(event.target.value as '' | Skill)}
            >
              <option value="">Tổng hợp</option>
              {assessmentSkills.map((s) => (
                <option key={s} value={s}>
                  {skillNames[s]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="res-cefr" label="Trình độ CEFR (không bắt buộc)">
            <NativeSelect
              id="res-cefr"
              value={cefrLevel}
              onChange={(event) => setCefrLevel(event.target.value)}
            >
              <option value="">Tất cả trình độ</option>
              {CEFR_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <Field id="res-instructions" label="Nội dung / hướng dẫn đề bài">
          <Textarea
            id="res-instructions"
            rows={5}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
            maxLength={10000}
            placeholder="Nhập đề bài mẫu, ghi chú giảng dạy hoặc hướng dẫn sử dụng…"
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={close} disabled={action.busy}>
            Hủy
          </Button>
          <Button type="submit" disabled={action.busy || !title.trim()}>
            {action.busy ? 'Đang lưu…' : initial ? 'Lưu thay đổi' : 'Tạo học liệu'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function TeacherLibrary({ user }: { user: User }) {
  const workspace = useTeacherWorkspace();
  const action = useAction();
  const [kindFilter, setKindFilter] = useState<'' | TeachingResource['kind']>('');
  const [visibilityFilter, setVisibilityFilter] = useState<'' | TeachingResource['visibility']>('');
  const [skillFilter, setSkillFilter] = useState<'' | Skill>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [editing, setEditing] = useState<TeachingResource | null | undefined>(undefined);
  const [assigningFrom, setAssigningFrom] = useState<TeachingResource | null>(null);
  const [confirmation, setConfirmation] = useState('');

  const { result, reload } = useLoad(
    `teacher-library:${user.id}:${kindFilter}:${visibilityFilter}:${skillFilter}:${searchQuery.trim()}`,
    (signal) =>
      request<TeachingResourcePage>(
        listPath('/teaching-resources', {
          ...(kindFilter && { kind: kindFilter }),
          ...(visibilityFilter && { visibility: visibilityFilter }),
          ...(skillFilter && { skill: skillFilter }),
          ...(searchQuery.trim() && { q: searchQuery.trim() }),
          limit: '50',
        }),
        { signal },
      ),
    { retainOnReload: true },
  );

  const activeEnrollments = useMemo(
    () =>
      workspace.enrollments.filter(
        (row) => row.status !== 'closed' && row.student_id !== user.id && row.mentor_id === user.id,
      ),
    [workspace.enrollments, user.id],
  );

  return (
    <div className="teacher-library-page">
      <Heading
        title="Thư viện học liệu"
        description="Lưu trữ tài liệu buổi học, phiếu bài tập và mẫu bài tập dùng lại cho nhiều học viên."
        aside={
          <Button
            type="button"
            onClick={() => {
              setConfirmation('');
              setEditing(null);
            }}
          >
            <IconPlus data-icon="inline-start" aria-hidden="true" />
            <span>Thêm học liệu</span>
          </Button>
        }
      />

      {confirmation && <Notice>{confirmation}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}

      <section className="panel" aria-label="Bộ lọc học liệu">
        <div className="teacher-filter-bar teacher-filter-bar-compact">
          <Field id="lib-search" label="Tìm kiếm">
            <TextInput
              id="lib-search"
              type="search"
              placeholder="Tên học liệu hoặc mẫu bài…"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </Field>
          <Field id="lib-kind" label="Loại">
            <NativeSelect
              id="lib-kind"
              value={kindFilter}
              onChange={(event) =>
                setKindFilter(event.target.value as '' | TeachingResource['kind'])
              }
            >
              <option value="">Tất cả loại</option>
              <option value="assignment_template">Mẫu bài tập</option>
              <option value="lesson_material">Tài liệu buổi học</option>
              <option value="worksheet">Phiếu bài tập</option>
            </NativeSelect>
          </Field>
          <Field id="lib-visibility" label="Phạm vi">
            <NativeSelect
              id="lib-visibility"
              value={visibilityFilter}
              onChange={(event) =>
                setVisibilityFilter(event.target.value as '' | TeachingResource['visibility'])
              }
            >
              <option value="">Tất cả</option>
              <option value="private">Cá nhân</option>
              <option value="shared_center">Dùng chung trung tâm</option>
            </NativeSelect>
          </Field>
          <Field id="lib-skill" label="Kỹ năng">
            <NativeSelect
              id="lib-skill"
              value={skillFilter}
              onChange={(event) => setSkillFilter(event.target.value as '' | Skill)}
            >
              <option value="">Tất cả kỹ năng</option>
              {assessmentSkills.map((s) => (
                <option key={s} value={s}>
                  {skillNames[s]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      </section>

      <section className="panel section-gap" aria-label="Danh sách học liệu">
        <div className="panel-heading">
          <h2>Danh sách học liệu</h2>
          {result.state === 'ready' && <span className="pill">{result.data.items.length} mục</span>}
        </div>

        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.items.length === 0 ? (
          <Empty
            action={
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Tạo học liệu đầu tiên
              </Button>
            }
          >
            Chưa có học liệu nào phù hợp với bộ lọc hiện tại.
          </Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {result.data.items.map((item) => {
              const previewText = readInstructions(item);
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className="tile-icon mt-0.5">
                        <IconBook size={20} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline">{KIND_LABELS[item.kind]}</Badge>
                          <Badge
                            variant={item.visibility === 'shared_center' ? 'info' : 'secondary'}
                          >
                            {VISIBILITY_LABELS[item.visibility]}
                          </Badge>
                          {item.skill && <Badge variant="outline">{skillNames[item.skill]}</Badge>}
                          {item.cefr_level && <Badge variant="outline">{item.cefr_level}</Badge>}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeEnrollments.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setConfirmation('');
                            setAssigningFrom(item);
                          }}
                        >
                          <IconSend data-icon="inline-start" aria-hidden="true" />
                          <span>Giao từ mẫu</span>
                        </Button>
                      )}
                      {item.can_edit && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setConfirmation('');
                              setEditing(item);
                            }}
                          >
                            <IconEdit data-icon="inline-start" aria-hidden="true" />
                            <span>Sửa</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            disabled={action.busy}
                            onClick={() => {
                              setConfirmation('');
                              void action.run(async () => {
                                await request(
                                  `/teaching-resources/${encodeURIComponent(item.id)}`,
                                  { method: 'DELETE' },
                                );
                                setConfirmation(`Đã xóa "${item.title}".`);
                                reload();
                              });
                            }}
                          >
                            <IconTrash data-icon="inline-start" aria-hidden="true" />
                            <span>Xóa</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {previewText && (
                    <p className="line-clamp-3 whitespace-pre-wrap text-sm text-muted-foreground">
                      {previewText}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {editing !== undefined && (
        <ResourceFormModal
          initial={editing}
          close={() => setEditing(undefined)}
          saved={() => {
            setEditing(undefined);
            setConfirmation(editing ? 'Đã cập nhật học liệu.' : 'Đã thêm học liệu mới.');
            reload();
          }}
        />
      )}

      {assigningFrom && (
        <AssignFromTemplateModal
          enrollments={activeEnrollments}
          studentNames={workspace.studentNames}
          initialTemplate={assigningFrom}
          close={() => setAssigningFrom(null)}
          assigned={(created) => {
            setAssigningFrom(null);
            setConfirmation(`Đã giao bài tập "${created.title}" cho học viên.`);
          }}
        />
      )}
    </div>
  );
}
