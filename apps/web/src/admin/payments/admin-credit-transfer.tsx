import { useState, type FormEvent } from 'react';
import { IconArrowsExchange } from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from '../../api';
import type { Enrollment, Output } from '../../api';
import { billingErrorMessage, formatVnd } from '../../billing-types';
import type { CreditTransfer } from '../../billing-types';
import { errorMessage } from '../../copy';
import { fullDay } from '../../dates';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Textarea } from '@/admin/ui/textarea';
import { LoadState } from '../../ui';
import { hasAdminPermission, useAdminUser } from '../admin-permissions';
import { AdminSelect } from '../admin-select';

type EnrollmentPage = Output<'/api/v1/enrollments'>;
type TransferPage = Output<'/api/v1/admin/credits/transfers'>;

/** Admin card for transferring unused credit units between two enrollments of the same student. */
export function AdminCreditTransferCard({
  enrollment,
  onTransferred,
}: {
  enrollment?: Enrollment | undefined;
  onTransferred?: (() => void) | undefined;
}) {
  const adminUser = useAdminUser();
  const canManage = adminUser === undefined || hasAdminPermission(adminUser, 'billing.manage');
  const [targetEnrollmentId, setTargetEnrollmentId] = useState('');
  const [unitsText, setUnitsText] = useState('1');
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const action = useAction();

  const studentEnrollmentsPath = enrollment
    ? listPath('/enrollments', { student_id: enrollment.student_id, limit: '50' })
    : '';
  const enrollmentsLoad = useLoad(
    enrollment ? `transfer-targets:${enrollment.student_id}` : 'transfer-targets:none',
    (signal) =>
      enrollment
        ? request<EnrollmentPage>(studentEnrollmentsPath, { signal })
        : Promise.resolve(null),
  );

  const transfersPath = listPath('/admin/credits/transfers', {
    ...(enrollment ? { student_id: enrollment.student_id } : {}),
    limit: '20',
  });
  const transfersLoad = useLoad(`credit-transfers:${transfersPath}`, (signal) =>
    request<TransferPage>(transfersPath, { signal }),
  );

  const otherEnrollments =
    enrollment && enrollmentsLoad.result.state === 'ready' && enrollmentsLoad.result.data
      ? enrollmentsLoad.result.data.items.filter(
          (item) => item.id !== enrollment.id && item.status !== 'closed',
        )
      : [];

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enrollment || !targetEnrollmentId || !reason.trim()) return;
    const units = Number(unitsText);
    if (!Number.isInteger(units) || units < 1) return;
    setNotice('');
    void action.run(
      async () => {
        const res = await action.send<CreditTransfer>(
          '/admin/credits/transfers',
          {
            method: 'POST',
            body: {
              from_enrollment_id: enrollment.id,
              to_enrollment_id: targetEnrollmentId,
              units,
              reason: reason.trim(),
            },
          },
          true,
        );
        setReason('');
        setUnitsText('1');
        setNotice(`Đã chuyển ${res.units} buổi (${formatVnd(res.amount_vnd)}) sang hồ sơ mới.`);
        transfersLoad.reload();
        onTransferred?.();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4 pb-0">
        <CardTitle className="text-base font-semibold">Chuyển buổi giữa hồ sơ</CardTitle>
        <CardDescription className="text-xs">
          Chuyển các buổi học chưa sử dụng giữa hai hồ sơ của cùng một học viên.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 px-4">
        {notice && (
          <Alert>
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}

        {enrollment && canManage && (
          <>
            {enrollmentsLoad.result.state === 'loading' ? (
              <LoadState />
            ) : otherEnrollments.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Học viên này chưa có hồ sơ mở khác để nhận chuyển buổi.
              </p>
            ) : (
              <form onSubmit={handleSubmit}>
                <FieldGroup className="gap-3">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
                    <Field>
                      <FieldLabel htmlFor="transfer-target-enrollment">Hồ sơ nhận</FieldLabel>
                      <AdminSelect
                        id="transfer-target-enrollment"
                        value={targetEnrollmentId}
                        required
                        onChange={(e) => setTargetEnrollmentId(e.target.value)}
                      >
                        <option value="" disabled>
                          Chọn hồ sơ đích…
                        </option>
                        {otherEnrollments.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.course_title_snapshot} ({item.id.slice(0, 8)}…)
                          </option>
                        ))}
                      </AdminSelect>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="transfer-units">Số buổi chuyển</FieldLabel>
                      <TextInput
                        id="transfer-units"
                        type="number"
                        min={1}
                        max={1000}
                        step={1}
                        value={unitsText}
                        required
                        onChange={(e) => setUnitsText(e.target.value)}
                      />
                    </Field>
                  </div>

                  <Field>
                    <FieldLabel htmlFor="transfer-reason">Lý do chuyển buổi</FieldLabel>
                    <Textarea
                      id="transfer-reason"
                      rows={2}
                      maxLength={1000}
                      placeholder="Ví dụ: Học viên chuyển sang khóa IELTS 1-1 nâng cao."
                      value={reason}
                      required
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </Field>

                  {action.error && (
                    <Alert variant="destructive">
                      <AlertDescription>{action.error}</AlertDescription>
                    </Alert>
                  )}

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={action.busy || !targetEnrollmentId || !reason.trim()}
                    >
                      <IconArrowsExchange data-icon="inline-start" />
                      {action.busy ? 'Đang chuyển…' : 'Xác nhận chuyển buổi'}
                    </Button>
                  </div>
                </FieldGroup>
              </form>
            )}
          </>
        )}

        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <span className="text-xs font-semibold text-muted-foreground">Lịch sử chuyển buổi</span>
          {transfersLoad.result.state !== 'ready' ? (
            <LoadState
              {...(transfersLoad.result.state === 'error' && {
                message: transfersLoad.result.message,
                retry: transfersLoad.reload,
              })}
            />
          ) : transfersLoad.result.data.items.length === 0 ? (
            <Empty className="border border-dashed p-5 md:p-5">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconArrowsExchange />
                </EmptyMedia>
                <EmptyTitle className="text-sm font-medium">Chưa có lượt chuyển buổi</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Chưa có giao dịch chuyển buổi nào được ghi nhận.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="divide-y divide-border border-t border-border">
              {transfersLoad.result.data.items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-foreground">
                      {item.units} buổi · {formatVnd(item.amount_vnd)}
                    </div>
                    <div className="text-muted-foreground">
                      {item.from_enrollment_id.slice(0, 8)}… → {item.to_enrollment_id.slice(0, 8)}…
                      {' · '}
                      {item.reason}
                    </div>
                  </div>
                  <Badge variant="outline" className="tabular-nums">
                    {fullDay(item.created_at)}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
