import { useState } from 'react';
import { IconCircleCheck, IconClock, IconHistory } from '@tabler/icons-react';
import { assessmentSkills, skillNames } from './assessment-data';
import { formatScaleSubtitle, taskDisplayLabel, useRubrics } from './rubric-catalog';
import type { RubricDefinition } from './rubric-catalog';
import { Badge } from './components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { NativeSelect } from './components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './components/ui/table';
import { Empty, Field, Heading, LoadState, TextLink } from './ui';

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

export function RubricDirectory({ role }: { role: 'admin' | 'teacher' }) {
  const [version, setVersion] = useState('');
  const { result, reload } = useRubrics(true);
  const rows = result.state === 'ready' ? result.data : [];
  const current =
    rows.find((row) => row.version === version) ?? rows.find((row) => row.active) ?? rows[0];

  return (
    <>
      <Heading
        title="Thang đánh giá"
        aside={<TextLink to={'/' + role + '/danh-gia'}>Về đánh giá</TextLink>}
      />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !current ? (
        <Empty>Chưa có thang đánh giá.</Empty>
      ) : (
        <Card aria-label="Chi tiết thang đánh giá">
          <CardHeader className="flex-col items-stretch gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-lg">{current.title}</CardTitle>
                <Badge
                  variant={
                    current.review_status === 'approved'
                      ? 'success'
                      : current.review_status === 'pending_specialist_review'
                        ? 'warning'
                        : 'secondary'
                  }
                  icon={
                    current.review_status === 'approved' ? (
                      <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
                    ) : current.review_status === 'pending_specialist_review' ? (
                      <IconClock size={13} stroke={2} aria-hidden="true" />
                    ) : (
                      <IconHistory size={13} stroke={2} aria-hidden="true" />
                    )
                  }
                >
                  {reviewName[current.review_status]}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {formatScaleSubtitle(current)} · {aggregationName[current.aggregation_rule]}
                {current.source_reference && ' · ' + current.source_reference}
              </p>
            </div>
            <div className="w-full sm:w-72">
              <Field id="rubric-directory-version" label="Thang đánh giá">
                <NativeSelect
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
                </NativeSelect>
              </Field>
            </div>
          </CardHeader>

          <CardContent className="flex flex-col gap-5">
            {current.criteria.length ? (
              assessmentSkills.map((skill) => {
                const criteria = current.criteria
                  .filter((item) => item.skill === skill)
                  .sort((a, b) => a.display_order - b.display_order);
                if (!criteria.length) return null;
                return (
                  <section key={skill} className="overflow-hidden rounded-xl border border-border">
                    <div className="border-b border-border bg-muted/50 px-4 py-2.5">
                      <h3 className="text-sm font-semibold text-foreground">{skillNames[skill]}</h3>
                    </div>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Tiêu chí</TableHead>
                          <TableHead>Dạng bài</TableHead>
                          <TableHead className="text-right">Trọng số</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {criteria.map((criterion) => (
                          <TableRow key={criterion.id}>
                            <TableCell>
                              <div className="font-medium text-foreground">{criterion.title}</div>
                              <p className="mt-0.5 whitespace-pre-wrap text-xs text-muted-foreground">
                                {criterion.description}
                              </p>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                              {taskDisplayLabel(criterion.task_code) || criterion.task_code}
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              {criterion.weight}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </section>
                );
              })
            ) : (
              <p className="text-sm text-muted-foreground">
                Thang này chấm trực tiếp và chưa có tiêu chí chi tiết.
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
