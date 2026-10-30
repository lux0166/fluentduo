import { useState } from 'react';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { PageControls } from '@/components/live/page-controls';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { SelectField, TextField, textValue, intValue } from '@/components/live/action-form';
import { ActionDialog } from '@/components/live/action-dialog';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  parsePayments,
  parseEnrollments,
  parseUsers,
  paymentLabels,
  money,
  dateTime,
} from './admin-model';
import { AdminDenied, DataStatus } from './admin-status';
export function AdminPaymentsPage({ user }: { user: SessionUser }) {
  return user.roles.includes('admin') ? <Payments /> : <AdminDenied />;
}
function Payments() {
  const page = usePageCursor();
  const [catalogRevision, setCatalogRevision] = useState(0);
  const retry = () => {
    reload();
    setCatalogRevision((n) => n + 1);
  };
  const [revision, setRevision] = useState(0),
    [status, setStatus] = useState('all'),
    reload = () => {
      page.reset();
      setRevision((n) => n + 1);
    };
  const payments = useLiveData(`/payment-records?limit=100${page.query}`, parsePayments, revision),
    enrollments = useLiveData('/enrollments?limit=100', parseEnrollments, catalogRevision, true),
    students = useLiveData('/users?role=student&limit=100', parseUsers, catalogRevision, true);
  const label = (id: string) => {
    const e = enrollments.data?.items.find((i) => i.id === id);
    return e
      ? `${students.data?.items.find((s) => s.id === e.studentId)?.name ?? e.studentId} · ${e.title}`
      : id;
  };
  const items = payments.data?.items.filter((p) => status === 'all' || p.status === status);
  return (
    <div className="flex flex-col gap-7">
      <h1 tabIndex={-1}>Học phí</h1>
      <label className="flex max-w-xs flex-col gap-2 text-sm">
        Trạng thái khoản thu (trang hiện tại)
        <select
          className="min-h-11 rounded-lg border border-input bg-card px-3"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">Tất cả</option>
          <option value="pending">Chờ xác nhận</option>
          <option value="confirmed">Đã xác nhận</option>
          <option value="voided">Đã hủy</option>
        </select>
      </label>
      <DataStatus
        loading={payments.loading || enrollments.loading || students.loading}
        error={payments.error || enrollments.error || students.error}
        reload={retry}
      />
      {enrollments.data && (
        <ActionDialog
          title="Tạo khoản thu"
          description="Khoản thu chờ xác nhận chưa cấp số buổi cho học viên."
          onSuccess={reload}
          action={(form, send) =>
            send(
              'POST',
              '/payment-records',
              {
                enrollment_id: textValue(form, 'enrollment_id'),
                amount_vnd: intValue(form, 'amount_vnd', 1, Number.MAX_SAFE_INTEGER),
                credit_units: intValue(form, 'credit_units', 1, 1000),
                method: textValue(form, 'method'),
                reference: textValue(form, 'reference'),
              },
              true,
            )
          }
        >
          <SelectField name="enrollment_id" label="Đăng ký học">
            <option value="">Chọn đăng ký học</option>
            {enrollments.data.items.map((e) => (
              <option key={e.id} value={e.id}>
                {label(e.id)}
              </option>
            ))}
          </SelectField>
          <TextField name="amount_vnd" label="Số tiền (VND)" type="number" />
          <TextField name="credit_units" label="Số buổi cấp" type="number" />
          <SelectField name="method" label="Hình thức">
            <option value="bank_transfer">Chuyển khoản</option>
            <option value="cash">Tiền mặt</option>
          </SelectField>
          <TextField name="reference" label="Mã tham chiếu" maxLength={200} />
        </ActionDialog>
      )}
      <Table aria-label="Danh sách khoản thu">
        <TableHeader>
          <TableRow>
            <TableHead>Đăng ký học</TableHead>
            <TableHead className="text-right">Số tiền / Số buổi</TableHead>
            <TableHead>Tham chiếu</TableHead>
            <TableHead>Trạng thái</TableHead>
            <TableHead>Thao tác</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items?.map((p) => (
            <TableRow key={p.id}>
              <TableCell>
                <p>{label(p.enrollmentId)}</p>
                <time className="text-xs text-muted-foreground">{dateTime(p.createdAt)}</time>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {money(p.amount)}
                <br />
                {p.units} buổi
              </TableCell>
              <TableCell className="whitespace-normal break-words">{p.reference}</TableCell>
              <TableCell>
                <Badge variant="secondary">{paymentLabels[p.status]}</Badge>
              </TableCell>
              <TableCell>
                {p.status === 'pending' ? (
                  <div className="flex flex-wrap gap-3">
                    <ActionDialog
                      key={`confirm:${p.id}:${p.version}`}
                      label={`Xác nhận ${p.reference}`}
                      title="Xác nhận khoản thu"
                      description={`Xác nhận ${money(p.amount)} và cấp ${p.units} buổi cho ${label(p.enrollmentId)}. Khoản đã xác nhận không thể sửa.`}
                      onSuccess={reload}
                      action={(form, send) =>
                        send(
                          'POST',
                          `/payment-records/${p.id}/confirmations`,
                          { version: p.version, reason: textValue(form, 'reason') },
                          true,
                        )
                      }
                    >
                      <TextField name="reason" label="Nội dung xác nhận" maxLength={1000} />
                    </ActionDialog>
                    <ActionDialog
                      key={`void:${p.id}:${p.version}`}
                      label={`Hủy ${p.reference}`}
                      title="Hủy khoản thu"
                      description="Khoản thu sẽ chuyển sang đã hủy và không cấp số buổi."
                      onSuccess={reload}
                      action={(form, send) =>
                        send('POST', `/payment-records/${p.id}/voids`, {
                          version: p.version,
                          reason: textValue(form, 'reason'),
                        })
                      }
                    >
                      <TextField name="reason" label="Lý do hủy" maxLength={1000} />
                    </ActionDialog>
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">Chỉ đọc</span>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <PageControls page={page} nextCursor={payments.data?.nextCursor} loading={payments.loading} />
      {items?.length === 0 && <p>Chưa có khoản thu phù hợp.</p>}
    </div>
  );
}
