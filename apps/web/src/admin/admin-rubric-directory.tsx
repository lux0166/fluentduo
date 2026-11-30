import { useState } from 'react';
import { IconArrowLeft, IconCheck, IconChevronDown } from '@tabler/icons-react';
import { Link } from 'react-router';
import { request, useAction } from '../api';
import { errorMessage } from '../copy';
import { AdminAcademicSubnav } from '../admin-academics';
import { assessmentSkills, skillNames } from '../assessment-data';
import { formatScaleSubtitle, taskDisplayLabel, useRubrics } from '../rubric-catalog';
import type { RubricDefinition } from '../rubric-catalog';
import { LoadState } from '../ui';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/admin/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/admin/ui/collapsible';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/admin/ui/empty';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { hasAdminPermission, useAdminUser } from './admin-permissions';
import { AdminSelect } from './admin-select';

const aggregationName: Record<RubricDefinition['aggregation_rule'], string> = {
  direct_skill: 'Chấm trực tiếp theo kỹ năng',
  mean_integer: 'Điểm trung bình làm tròn đến số nguyên',
  mean_half_band: 'Điểm trung bình làm tròn đến nửa band',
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

/** Admin Rubric Directory (/admin/thang-danh-gia) built with shadcn Card, AdminSelect, Collapsible, and Table. */
export function AdminRubricDirectory() {
  const [version, setVersion] = useState('');
  const [notice, setNotice] = useState('');
  const approveAction = useAction();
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

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <AdminAcademicSubnav />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Thang đánh giá</h1>
          <p className="text-sm text-muted-foreground">
            Tra cứu cách tính điểm và tiêu chí từng kỹ năng.
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="self-start sm:self-auto">
          <Link to="/admin/danh-gia">
            <IconArrowLeft data-icon="inline-start" />
            Về đánh giá
          </Link>
        </Button>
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
    </div>
  );
}
