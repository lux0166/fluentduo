import { useState, type FormEvent } from 'react';
import {
  IconArchive,
  IconArrowLeft,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconEdit,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { request, useAction } from '../api';
import { errorMessage } from '../copy';
import { AdminAcademicSubnav } from '../admin-academics';
import { assessmentSkills, skillNames } from '../assessment-data';
import { formatScaleSubtitle, taskDisplayLabel, useRubrics } from '../rubric-catalog';
import type {
  AggregationRule,
  RubricDefinition,
  RubricProgram,
  RubricSkill,
} from '../rubric-catalog';
import { LoadState } from '../ui';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/admin/ui/alert-dialog';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/admin/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/admin/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/admin/ui/empty';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { Textarea } from '@/admin/ui/textarea';
import { hasAdminPermission, useAdminUser } from './admin-permissions';
import { AdminCatalogSubnav } from './admin-subnav';
import { AdminSelect } from './admin-select';

const aggregationName: Record<AggregationRule, string> = {
  direct_skill: 'Chấm trực tiếp theo kỹ năng',
  mean_integer: 'Điểm trung bình làm tròn đến số nguyên',
  mean_half_band: 'Điểm trung bình làm tròn đến nửa band',
};

const programName: Record<RubricProgram, string> = {
  legacy_internal: 'Nội bộ (Legacy)',
  general_communication: 'Giao tiếp tổng quát',
  ielts_academic: 'IELTS Academic',
};

const reviewName: Record<RubricDefinition['review_status'], string> = {
  legacy: 'Phiên bản cũ',
  pending_specialist_review: 'Chờ chuyên gia rà soát',
  approved: 'Đã duyệt',
};

const reviewVariant: Record<
  RubricDefinition['review_status'],
  'secondary' | 'warning' | 'success'
> = {
  legacy: 'secondary',
  pending_specialist_review: 'warning',
  approved: 'success',
};

type EditorMode = 'create' | 'clone' | 'edit';

type CriterionDraft = {
  key: string;
  skill: RubricSkill;
  task_code: string;
  criterion_code: string;
  title: string;
  description: string;
  display_order: string;
  weight: string;
};

type RubricEditorState = {
  mode: EditorMode;
  cloneFromVersion?: string;
  version: string;
  program: RubricProgram;
  title: string;
  scaleMin: string;
  scaleMax: string;
  step: string;
  unitLabel: string;
  aggregationRule: AggregationRule;
  sourceReference: string;
  criteria: CriterionDraft[];
};

const VERSION_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

function createEmptyEditor(): RubricEditorState {
  return {
    mode: 'create',
    version: '',
    program: 'general_communication',
    title: '',
    scaleMin: '0',
    scaleMax: '100',
    step: '1',
    unitLabel: 'điểm',
    aggregationRule: 'mean_integer',
    sourceReference: 'FluentDuo curriculum rubric',
    criteria: [],
  };
}

function createEditorFromRubric(
  rubric: RubricDefinition,
  mode: 'clone' | 'edit',
): RubricEditorState {
  return {
    mode,
    ...(mode === 'clone' ? { cloneFromVersion: rubric.version } : {}),
    version: mode === 'clone' ? `${rubric.version}-v2` : rubric.version,
    program: rubric.program,
    title: mode === 'clone' ? `${rubric.title} (Bản sao)` : rubric.title,
    scaleMin: String(rubric.scale_min),
    scaleMax: String(rubric.scale_max),
    step: String(rubric.step),
    unitLabel: rubric.unit_label,
    aggregationRule: rubric.aggregation_rule,
    sourceReference: rubric.source_reference,
    criteria: rubric.criteria.map((c, idx) => ({
      key: `${c.id}-${idx}`,
      skill: c.skill,
      task_code: c.task_code,
      criterion_code: c.criterion_code,
      title: c.title,
      description: c.description,
      display_order: String(c.display_order),
      weight: String(c.weight),
    })),
  };
}

/** Admin Rubric Directory (/admin/thang-danh-gia) with Create, Clone, Edit, Approve, and Archive flows. */
export function AdminRubricDirectory() {
  const [version, setVersion] = useState('');
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<RubricEditorState | null>(null);
  const [editorError, setEditorError] = useState('');
  const [savingEditor, setSavingEditor] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<RubricDefinition | null>(null);

  const approveAction = useAction();
  const archiveAction = useAction();
  const adminUser = useAdminUser();
  const canManageAcademics =
    adminUser === undefined || hasAdminPermission(adminUser, 'academics.manage');
  const { result, reload } = useRubrics(true);
  const rows = result.state === 'ready' ? result.data : [];
  const current =
    rows.find((row) => row.version === version) ?? rows.find((row) => row.active) ?? rows[0];

  function handleApprove(targetVersion: string) {
    setNotice('');
    void approveAction.run(
      async () => {
        await request(`/rubrics/${encodeURIComponent(targetVersion)}/approve`, { method: 'POST' });
        setNotice('Đã phê duyệt thang đánh giá.');
        reload();
      },
      (err) => errorMessage(err),
    );
  }

  function handleArchiveConfirm() {
    if (!archiveTarget) return;
    const targetVersion = archiveTarget.version;
    setNotice('');
    void archiveAction.run(
      async () => {
        await request(`/admin/rubrics/${encodeURIComponent(targetVersion)}/archive`, {
          method: 'POST',
        });
        setArchiveTarget(null);
        setNotice(`Đã ngừng áp dụng thang đánh giá "${targetVersion}".`);
        toast.success('Đã ngừng áp dụng thang đánh giá.');
        reload();
      },
      (err) => errorMessage(err),
    );
  }

  function addCriterionRow() {
    setEditor((prev) => {
      if (!prev) return prev;
      const nextOrder = prev.criteria.length + 1;
      return {
        ...prev,
        criteria: [
          ...prev.criteria,
          {
            key: `new-${Date.now()}-${nextOrder}`,
            skill: 'speaking',
            task_code: 'general_speaking',
            criterion_code: `criterion_${nextOrder}`,
            title: '',
            description: '',
            display_order: String(nextOrder),
            weight: '0.25',
          },
        ],
      };
    });
  }

  function updateCriterionRow(index: number, patch: Partial<CriterionDraft>) {
    setEditor((prev) => {
      if (!prev) return prev;
      const next = [...prev.criteria];
      const existing = next[index];
      if (!existing) return prev;
      next[index] = { ...existing, ...patch };
      return { ...prev, criteria: next };
    });
  }

  function removeCriterionRow(index: number) {
    setEditor((prev) => {
      if (!prev) return prev;
      return { ...prev, criteria: prev.criteria.filter((_, idx) => idx !== index) };
    });
  }

  async function handleSaveEditor(event: FormEvent) {
    event.preventDefault();
    if (!editor || savingEditor) return;
    setEditorError('');

    const trimmedVersion = editor.version.trim();
    const trimmedTitle = editor.title.trim();
    const trimmedUnit = editor.unitLabel.trim();
    const trimmedSource = editor.sourceReference.trim();
    const scaleMin = Number(editor.scaleMin);
    const scaleMax = Number(editor.scaleMax);
    const step = Number(editor.step);

    if (editor.mode !== 'edit' && !VERSION_SLUG_RE.test(trimmedVersion)) {
      setEditorError(
        'Mã phiên bản chỉ gồm chữ thường, số, dấu gạch ngang, gạch dưới hoặc dấu chấm (tối đa 64 ký tự).',
      );
      return;
    }
    if (!trimmedTitle || trimmedTitle.length > 120) {
      setEditorError('Tên thang đánh giá cần từ 1 đến 120 ký tự.');
      return;
    }
    if (!Number.isFinite(scaleMin) || !Number.isFinite(scaleMax) || scaleMax <= scaleMin) {
      setEditorError('Thang điểm tối đa phải lớn hơn thang điểm tối thiểu.');
      return;
    }
    if (!Number.isFinite(step) || step <= 0) {
      setEditorError('Bước điểm phải lớn hơn 0.');
      return;
    }
    if (!trimmedUnit || trimmedUnit.length > 32) {
      setEditorError('Đơn vị tính cần từ 1 đến 32 ký tự.');
      return;
    }
    if (!trimmedSource || trimmedSource.length > 300) {
      setEditorError('Nguồn tham chiếu cần từ 1 đến 300 ký tự.');
      return;
    }

    const parsedCriteria: Array<{
      skill: RubricSkill;
      task_code: string;
      criterion_code: string;
      title: string;
      description: string;
      display_order: number;
      weight: number;
    }> = [];

    for (let i = 0; i < editor.criteria.length; i += 1) {
      const c = editor.criteria[i];
      if (!c) continue;
      const taskCode = c.task_code.trim();
      const criterionCode = c.criterion_code.trim();
      const criterionTitle = c.title.trim();
      const displayOrder = Number(c.display_order);
      const weight = Number(c.weight);
      if (!taskCode || !criterionCode || !criterionTitle) {
        setEditorError(`Tiêu chí #${i + 1} cần đủ phần thi, mã tiêu chí và tên tiêu chí.`);
        return;
      }
      if (!Number.isInteger(displayOrder) || displayOrder < 1) {
        setEditorError(`Thứ tự hiển thị của tiêu chí #${i + 1} phải là số nguyên dương.`);
        return;
      }
      if (!Number.isFinite(weight) || weight <= 0 || weight > 1) {
        setEditorError(`Trọng số của tiêu chí #${i + 1} phải nằm trong khoảng (0, 1].`);
        return;
      }
      parsedCriteria.push({
        skill: c.skill,
        task_code: taskCode,
        criterion_code: criterionCode,
        title: criterionTitle,
        description: c.description.trim(),
        display_order: displayOrder,
        weight,
      });
    }

    setSavingEditor(true);
    try {
      if (editor.mode === 'edit') {
        const updated = await request<RubricDefinition>(
          `/admin/rubrics/${encodeURIComponent(trimmedVersion)}`,
          {
            method: 'PATCH',
            body: {
              title: trimmedTitle,
              scale_min: scaleMin,
              scale_max: scaleMax,
              step,
              unit_label: trimmedUnit,
              aggregation_rule: editor.aggregationRule,
              source_reference: trimmedSource,
              criteria: parsedCriteria,
            },
          },
        );
        setVersion(updated.version);
        setNotice(`Đã cập nhật thang đánh giá "${updated.title}".`);
        toast.success('Đã cập nhật thang đánh giá.');
      } else {
        const created = await request<RubricDefinition>('/admin/rubrics', {
          method: 'POST',
          body: {
            version: trimmedVersion,
            ...(editor.cloneFromVersion ? { clone_from_version: editor.cloneFromVersion } : {}),
            program: editor.program,
            title: trimmedTitle,
            scale_min: scaleMin,
            scale_max: scaleMax,
            step,
            unit_label: trimmedUnit,
            aggregation_rule: editor.aggregationRule,
            source_reference: trimmedSource,
            criteria: parsedCriteria,
          },
        });
        setVersion(created.version);
        setNotice(`Đã tạo thang đánh giá "${created.title}".`);
        toast.success('Đã tạo thang đánh giá mới.');
      }
      setEditor(null);
      reload();
    } catch (caught) {
      setEditorError(errorMessage(caught));
    } finally {
      setSavingEditor(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <AdminCatalogSubnav active="rubrics" />
      <AdminAcademicSubnav />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Thang đánh giá</h1>
          <p className="text-sm text-muted-foreground">
            Tra cứu, tạo mới, nhân bản, chỉnh sửa tiêu chí và ngừng áp dụng thang điểm.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {canManageAcademics && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditorError('');
                setEditor(createEmptyEditor());
              }}
            >
              <IconPlus data-icon="inline-start" />
              Tạo thang đánh giá
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/danh-gia">
              <IconArrowLeft data-icon="inline-start" />
              Về đánh giá
            </Link>
          </Button>
        </div>
      </div>

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !current ? (
        <Empty className="border border-dashed py-10 md:py-10">
          <EmptyHeader>
            <EmptyTitle className="text-base font-medium">Chưa có thang đánh giá</EmptyTitle>
            <EmptyDescription>Hệ thống chưa có thang đánh giá nào.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card className="gap-0 py-0" aria-label="Chi tiết thang đánh giá">
          <CardHeader className="flex flex-col gap-4 border-b px-4 py-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight">{current.title}</h2>
                <Badge variant="outline" className="font-mono text-xs">
                  {current.version}
                </Badge>
                <Badge variant={current.active ? 'success' : 'secondary'}>
                  {current.active ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                </Badge>
                <Badge variant={reviewVariant[current.review_status]}>
                  {reviewName[current.review_status]}
                </Badge>
                {canManageAcademics && current.review_status === 'pending_specialist_review' && (
                  <Button
                    type="button"
                    size="xs"
                    disabled={approveAction.busy}
                    onClick={() => handleApprove(current.version)}
                  >
                    <IconCheck data-icon="inline-start" />
                    {approveAction.busy ? 'Đang phê duyệt…' : 'Phê duyệt thang điểm'}
                  </Button>
                )}
              </div>

              {canManageAcademics && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setEditorError('');
                      setEditor(createEditorFromRubric(current, 'clone'));
                    }}
                  >
                    <IconCopy data-icon="inline-start" />
                    Nhân bản
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setEditorError('');
                      setEditor(createEditorFromRubric(current, 'edit'));
                    }}
                  >
                    <IconEdit data-icon="inline-start" />
                    Chỉnh sửa tiêu chí
                  </Button>
                  {current.active && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={archiveAction.busy}
                      onClick={() => setArchiveTarget(current)}
                    >
                      <IconArchive data-icon="inline-start" />
                      Ngừng áp dụng
                    </Button>
                  )}
                </div>
              )}

              {notice && (
                <Alert>
                  <AlertDescription>{notice}</AlertDescription>
                </Alert>
              )}
              {approveAction.error && (
                <Alert variant="destructive">
                  <AlertDescription>{approveAction.error}</AlertDescription>
                </Alert>
              )}
              {archiveAction.error && (
                <Alert variant="destructive">
                  <AlertDescription>{archiveAction.error}</AlertDescription>
                </Alert>
              )}
              <CardDescription>
                {formatScaleSubtitle(current)} · {aggregationName[current.aggregation_rule]}
              </CardDescription>
              {current.source_reference && (
                <p className="text-xs text-muted-foreground">
                  Nguồn tham chiếu: {current.source_reference}
                </p>
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-1.5 sm:w-72 lg:shrink-0">
              <Label
                htmlFor="rubric-directory-version"
                className="text-xs font-medium text-muted-foreground"
              >
                Thang đánh giá
              </Label>
              <AdminSelect
                id="rubric-directory-version"
                value={current.version}
                onChange={(event) => setVersion(event.target.value)}
              >
                {rows.map((rubric) => (
                  <option key={rubric.version} value={rubric.version}>
                    {rubric.title}
                    {rubric.active ? '' : ' · Đã ngừng dùng'}
                  </option>
                ))}
              </AdminSelect>
            </div>
          </CardHeader>

          <CardContent className="divide-y divide-border p-0">
            {current.criteria.length ? (
              assessmentSkills.map((skill) => {
                const criteria = current.criteria
                  .filter((item) => item.skill === skill)
                  .sort((a, b) => a.display_order - b.display_order);
                if (!criteria.length) return null;

                return (
                  <Collapsible key={skill} defaultOpen className="group/skill">
                    <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-foreground">
                          {skillNames[skill]}
                        </h3>
                        <Badge variant="secondary" className="tabular-nums">
                          {criteria.length} tiêu chí
                        </Badge>
                      </div>
                      <IconChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]/skill:rotate-180" />
                    </CollapsibleTrigger>

                    <CollapsibleContent>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="px-4">Tiêu chí</TableHead>
                            <TableHead>Phần thi</TableHead>
                            <TableHead className="px-4 text-right">Trọng số</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {criteria.map((criterion) => (
                            <TableRow key={criterion.id}>
                              <TableCell className="px-4 whitespace-normal">
                                <div className="flex flex-col gap-0.5">
                                  <span className="font-medium text-foreground">
                                    {criterion.title}
                                  </span>
                                  <span className="text-xs leading-relaxed text-muted-foreground">
                                    {criterion.description}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline">
                                  {taskDisplayLabel(criterion.task_code) || criterion.task_code}
                                </Badge>
                              </TableCell>
                              <TableCell className="px-4 text-right font-medium tabular-nums">
                                {criterion.weight}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CollapsibleContent>
                  </Collapsible>
                );
              })
            ) : (
              <div className="p-4">
                <Empty className="border border-dashed py-8 md:py-8">
                  <EmptyHeader>
                    <EmptyTitle className="text-base font-medium">
                      Chưa có tiêu chí chi tiết
                    </EmptyTitle>
                    <EmptyDescription>
                      Thang này chấm trực tiếp và chưa có tiêu chí chi tiết.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={editor !== null} onOpenChange={(open) => !open && setEditor(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {editor?.mode === 'create'
                ? 'Tạo thang đánh giá mới'
                : editor?.mode === 'clone'
                  ? `Nhân bản từ "${editor.cloneFromVersion}"`
                  : `Chỉnh sửa thang đánh giá "${editor?.version}"`}
            </DialogTitle>
            <DialogDescription>
              {editor?.mode === 'edit'
                ? 'Chỉ có thể sửa tiêu chí khi thang đánh giá chưa có đánh giá nào được công bố.'
                : 'Định nghĩa thang điểm và bộ tiêu chí chấm điểm cho từng kỹ năng.'}
            </DialogDescription>
          </DialogHeader>

          {editor && (
            <form onSubmit={handleSaveEditor} noValidate className="flex flex-col gap-4">
              {editorError && (
                <Alert variant="destructive">
                  <AlertDescription>{editorError}</AlertDescription>
                </Alert>
              )}

              <fieldset disabled={savingEditor} className="contents">
                <FieldGroup className="gap-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="rubric-edit-version">Mã phiên bản</FieldLabel>
                      <TextInput
                        id="rubric-edit-version"
                        value={editor.version}
                        disabled={editor.mode === 'edit'}
                        placeholder="custom-comm-v2"
                        onChange={(e) =>
                          setEditor((prev) => (prev ? { ...prev, version: e.target.value } : prev))
                        }
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="rubric-edit-program">Chương trình</FieldLabel>
                      <AdminSelect
                        id="rubric-edit-program"
                        value={editor.program}
                        disabled={editor.mode === 'edit'}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev ? { ...prev, program: e.target.value as RubricProgram } : prev,
                          )
                        }
                      >
                        {(Object.keys(programName) as RubricProgram[]).map((prog) => (
                          <option key={prog} value={prog}>
                            {programName[prog]}
                          </option>
                        ))}
                      </AdminSelect>
                    </Field>
                  </div>

                  <Field>
                    <FieldLabel htmlFor="rubric-edit-title">Tên hiển thị</FieldLabel>
                    <TextInput
                      id="rubric-edit-title"
                      value={editor.title}
                      placeholder="Giao tiếp tổng quát (mẫu mới)"
                      onChange={(e) =>
                        setEditor((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                      }
                    />
                  </Field>

                  <div className="grid gap-4 sm:grid-cols-4">
                    <Field>
                      <FieldLabel htmlFor="rubric-edit-min">Điểm tối thiểu</FieldLabel>
                      <TextInput
                        id="rubric-edit-min"
                        value={editor.scaleMin}
                        onChange={(e) =>
                          setEditor((prev) => (prev ? { ...prev, scaleMin: e.target.value } : prev))
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="rubric-edit-max">Điểm tối đa</FieldLabel>
                      <TextInput
                        id="rubric-edit-max"
                        value={editor.scaleMax}
                        onChange={(e) =>
                          setEditor((prev) => (prev ? { ...prev, scaleMax: e.target.value } : prev))
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="rubric-edit-step">Bước điểm</FieldLabel>
                      <TextInput
                        id="rubric-edit-step"
                        value={editor.step}
                        onChange={(e) =>
                          setEditor((prev) => (prev ? { ...prev, step: e.target.value } : prev))
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="rubric-edit-unit">Đơn vị</FieldLabel>
                      <TextInput
                        id="rubric-edit-unit"
                        value={editor.unitLabel}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev ? { ...prev, unitLabel: e.target.value } : prev,
                          )
                        }
                      />
                    </Field>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="rubric-edit-rule">Cách tổng hợp điểm</FieldLabel>
                      <AdminSelect
                        id="rubric-edit-rule"
                        value={editor.aggregationRule}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev
                              ? { ...prev, aggregationRule: e.target.value as AggregationRule }
                              : prev,
                          )
                        }
                      >
                        {(Object.keys(aggregationName) as AggregationRule[]).map((rule) => (
                          <option key={rule} value={rule}>
                            {aggregationName[rule]}
                          </option>
                        ))}
                      </AdminSelect>
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="rubric-edit-source">Nguồn tham chiếu</FieldLabel>
                      <TextInput
                        id="rubric-edit-source"
                        value={editor.sourceReference}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev ? { ...prev, sourceReference: e.target.value } : prev,
                          )
                        }
                      />
                    </Field>
                  </div>

                  {editor.aggregationRule !== 'direct_skill' && (
                    <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          Danh sách tiêu chí ({editor.criteria.length})
                        </span>
                        <Button type="button" variant="outline" size="xs" onClick={addCriterionRow}>
                          <IconPlus data-icon="inline-start" />
                          Thêm tiêu chí
                        </Button>
                      </div>

                      {editor.criteria.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          Chưa có tiêu chí nào. Bấm “Thêm tiêu chí” để định nghĩa các tiêu chí chấm
                          điểm.
                        </p>
                      ) : (
                        <div className="flex flex-col gap-3">
                          {editor.criteria.map((item, idx) => (
                            <div
                              key={item.key}
                              className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 p-3"
                            >
                              <div className="grid gap-2 sm:grid-cols-4">
                                <AdminSelect
                                  aria-label={`Kỹ năng tiêu chí ${idx + 1}`}
                                  value={item.skill}
                                  onChange={(e) =>
                                    updateCriterionRow(idx, {
                                      skill: e.target.value as RubricSkill,
                                    })
                                  }
                                >
                                  {assessmentSkills.map((skill) => (
                                    <option key={skill} value={skill}>
                                      {skillNames[skill]}
                                    </option>
                                  ))}
                                </AdminSelect>
                                <TextInput
                                  aria-label={`Phần thi tiêu chí ${idx + 1}`}
                                  placeholder="task_code"
                                  value={item.task_code}
                                  onChange={(e) =>
                                    updateCriterionRow(idx, { task_code: e.target.value })
                                  }
                                />
                                <TextInput
                                  aria-label={`Mã tiêu chí ${idx + 1}`}
                                  placeholder="criterion_code"
                                  value={item.criterion_code}
                                  onChange={(e) =>
                                    updateCriterionRow(idx, { criterion_code: e.target.value })
                                  }
                                />
                                <div className="flex items-center gap-2">
                                  <TextInput
                                    aria-label={`Thứ tự ${idx + 1}`}
                                    placeholder="Thứ tự"
                                    value={item.display_order}
                                    onChange={(e) =>
                                      updateCriterionRow(idx, { display_order: e.target.value })
                                    }
                                  />
                                  <TextInput
                                    aria-label={`Trọng số ${idx + 1}`}
                                    placeholder="Trọng số"
                                    value={item.weight}
                                    onChange={(e) =>
                                      updateCriterionRow(idx, { weight: e.target.value })
                                    }
                                  />
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label="Xóa tiêu chí"
                                    onClick={() => removeCriterionRow(idx)}
                                  >
                                    <IconTrash className="size-4 text-destructive" />
                                  </Button>
                                </div>
                              </div>
                              <div className="grid gap-2 sm:grid-cols-2">
                                <TextInput
                                  aria-label={`Tên tiêu chí ${idx + 1}`}
                                  placeholder="Tên tiêu chí"
                                  value={item.title}
                                  onChange={(e) =>
                                    updateCriterionRow(idx, { title: e.target.value })
                                  }
                                />
                                <Textarea
                                  aria-label={`Mô tả tiêu chí ${idx + 1}`}
                                  rows={1}
                                  placeholder="Mô tả tiêu chí"
                                  value={item.description}
                                  onChange={(e) =>
                                    updateCriterionRow(idx, { description: e.target.value })
                                  }
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {editor.aggregationRule === 'direct_skill' && (
                    <FieldError className="text-muted-foreground">
                      Chế độ chấm trực tiếp theo kỹ năng không sử dụng tiêu chí chi tiết.
                    </FieldError>
                  )}
                </FieldGroup>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setEditor(null)}>
                    Hủy
                  </Button>
                  <Button type="submit" disabled={savingEditor}>
                    {savingEditor
                      ? 'Đang lưu…'
                      : editor.mode === 'edit'
                        ? 'Lưu thay đổi'
                        : 'Tạo thang đánh giá'}
                  </Button>
                </DialogFooter>
              </fieldset>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ngừng áp dụng thang đánh giá?</AlertDialogTitle>
            <AlertDialogDescription>
              Thang “{archiveTarget?.title}” sẽ chuyển sang trạng thái ngừng áp dụng. Các đánh giá
              đã công bố vẫn được giữ nguyên, nhưng giáo viên không thể chọn thang này cho đánh giá
              mới.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction onClick={handleArchiveConfirm}>
              Xác nhận ngừng áp dụng
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
