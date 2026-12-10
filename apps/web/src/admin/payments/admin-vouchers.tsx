import { useState, type FormEvent } from 'react';
import { IconPlus, IconPower, IconRefresh, IconTicket } from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from '../../api';
import type { Output } from '../../api';
import { billingErrorMessage, formatVnd } from '../../billing-types';
import type { PromoVoucher } from '../../billing-types';
import { errorCode, errorMessage } from '../../copy';
import { calendarDate } from '../../dates';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/admin/ui/tabs';
import { LoadState } from '../../ui';
import { hasAdminPermission, useAdminUser } from '../admin-permissions';
import { AdminSelect } from '../admin-select';

type VoucherPage = Output<'/api/v1/admin/vouchers'>;

/** Admin Promo Vouchers management card (list, create, toggle active status). */
export function AdminVouchersCard() {
  const adminUser = useAdminUser();
  const canManage = adminUser === undefined || hasAdminPermission(adminUser, 'billing.manage');
  const [filter, setFilter] = useState<'all' | 'true' | 'false'>('all');
  const [searchText, setSearchText] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [notice, setNotice] = useState('');

  // Create form fields
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'fixed_vnd'>('percent');
  const [discountValue, setDiscountValue] = useState('20');
  const [maxDiscountVnd, setMaxDiscountVnd] = useState('');
  const [minOrderVnd, setMinOrderVnd] = useState('0');
  const [maxUses, setMaxUses] = useState('');
  const [validUntil, setValidUntil] = useState('');

  const createAction = useAction();
  const toggleAction = useAction();

  const path = listPath('/admin/vouchers', {
    active: filter === 'all' ? undefined : filter,
    q: searchText.trim() || undefined,
    limit: '30',
  });
  const { result, reload } = useLoad(`admin-vouchers:${path}`, (signal) =>
    request<VoucherPage>(path, { signal }),
  );

  function resetCreateForm() {
    setCode('');
    setDiscountType('percent');
    setDiscountValue('20');
    setMaxDiscountVnd('');
    setMinOrderVnd('0');
    setMaxUses('');
    setValidUntil('');
    createAction.clearError();
  }

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedCode = code.trim().toUpperCase();
    const numericDiscount = Number(discountValue);
    if (!normalizedCode || !Number.isInteger(numericDiscount) || numericDiscount <= 0) return;

    const payload: Record<string, unknown> = {
      code: normalizedCode,
      discount_type: discountType,
      discount_value: numericDiscount,
      min_order_vnd: Number(minOrderVnd) || 0,
      active: true,
    };
    if (maxDiscountVnd.trim()) payload.max_discount_vnd = Number(maxDiscountVnd);
    if (maxUses.trim()) payload.max_uses = Number(maxUses);
    if (validUntil.trim()) payload.valid_until = new Date(validUntil).toISOString();

    void createAction.run(
      async () => {
        await createAction.send('/admin/vouchers', { method: 'POST', body: payload }, true);
        setCreateOpen(false);
        resetCreateForm();
        setNotice(`Đã tạo mã giảm giá ${normalizedCode}.`);
        reload();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function handleToggleActive(voucher: PromoVoucher) {
    setNotice('');
    void toggleAction.run(
      async () => {
        await toggleAction.send(`/admin/vouchers/${encodeURIComponent(voucher.id)}`, {
          method: 'PATCH',
          body: { version: voucher.version, active: !voucher.active },
        });
        setNotice(
          voucher.active ? `Đã tắt mã ${voucher.code}.` : `Đã kích hoạt lại mã ${voucher.code}.`,
        );
        reload();
      },
      (caught) => {
        if (errorCode(caught) === 'VERSION_CONFLICT') reload();
        return billingErrorMessage(caught, errorMessage);
      },
    );
  }

  const vouchers = result.state === 'ready' ? result.data.items : [];

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="flex flex-col gap-3 px-4 pb-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-base font-semibold">Mã giảm giá &amp; Khuyến mãi</CardTitle>
          <CardDescription className="text-xs">
            Tạo và quản lý mã voucher giảm theo phần trăm hoặc số tiền cố định.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={reload}>
            <IconRefresh data-icon="inline-start" />
            Làm mới
          </Button>
          {canManage && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
            >
              <IconPlus data-icon="inline-start" />
              Tạo mã giảm giá
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3 px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs value={filter} onValueChange={(val) => setFilter(val as 'all' | 'true' | 'false')}>
            <TabsList>
              <TabsTrigger value="all">Tất cả</TabsTrigger>
              <TabsTrigger value="true">Đang bật</TabsTrigger>
              <TabsTrigger value="false">Đã tắt</TabsTrigger>
            </TabsList>
          </Tabs>

          <TextInput
            type="search"
            value={searchText}
            maxLength={40}
            placeholder="Tìm theo mã voucher…"
            aria-label="Tìm theo mã voucher"
            className="w-full sm:w-56"
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>

        {notice && (
          <Alert>
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}
        {toggleAction.error && (
          <Alert variant="destructive">
            <AlertDescription>{toggleAction.error}</AlertDescription>
          </Alert>
        )}

        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : vouchers.length === 0 ? (
          <Empty className="border border-dashed p-6 md:p-6">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <IconTicket />
              </EmptyMedia>
              <EmptyTitle className="text-sm font-medium">Chưa có mã giảm giá</EmptyTitle>
              <EmptyDescription className="text-xs">
                Tạo mã khuyến mãi đầu tiên để học viên áp dụng khi thanh toán.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mã</TableHead>
                  <TableHead>Mức giảm</TableHead>
                  <TableHead>Lượt dùng</TableHead>
                  <TableHead>Hiệu lực</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  {canManage && <TableHead className="text-right">Thao tác</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {vouchers.map((voucher) => (
                  <TableRow key={voucher.id}>
                    <TableCell className="font-mono text-xs font-semibold">
                      <div>{voucher.code}</div>
                      {voucher.min_order_vnd > 0 && (
                        <div className="font-sans text-xs font-normal text-muted-foreground">
                          Đơn tối thiểu {formatVnd(voucher.min_order_vnd)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums text-sm">
                      {voucher.discount_type === 'percent'
                        ? `${voucher.discount_value}%${
                            voucher.max_discount_vnd
                              ? ` (tối đa ${formatVnd(voucher.max_discount_vnd)})`
                              : ''
                          }`
                        : formatVnd(voucher.discount_value)}
                    </TableCell>
                    <TableCell className="tabular-nums text-sm">
                      {voucher.used_count} / {voucher.max_uses ?? '∞'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                      {voucher.valid_until
                        ? `Đến ${calendarDate(voucher.valid_until)}`
                        : 'Không giới hạn'}
                    </TableCell>
                    <TableCell>
                      <Badge variant={voucher.active ? 'success' : 'secondary'}>
                        {voucher.active ? 'Đang bật' : 'Đã tắt'}
                      </Badge>
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={toggleAction.busy}
                          onClick={() => handleToggleActive(voucher)}
                        >
                          <IconPower data-icon="inline-start" />
                          {voucher.active ? 'Tắt mã' : 'Bật mã'}
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <Dialog
        open={createOpen}
        onOpenChange={(next) => !next && !createAction.busy && setCreateOpen(false)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Tạo mã giảm giá mới</DialogTitle>
            <DialogDescription>
              Mã sẽ áp dụng trực tiếp khi học viên tạo lệnh thanh toán.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSubmit}>
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="voucher-create-code">Mã voucher</FieldLabel>
                <TextInput
                  id="voucher-create-code"
                  value={code}
                  placeholder="WELCOME20"
                  maxLength={40}
                  required
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="voucher-create-type">Loại giảm giá</FieldLabel>
                  <AdminSelect
                    id="voucher-create-type"
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed_vnd')}
                  >
                    <option value="percent">Phần trăm (%)</option>
                    <option value="fixed_vnd">Số tiền cố định (VND)</option>
                  </AdminSelect>
                </Field>
                <Field>
                  <FieldLabel htmlFor="voucher-create-value">
                    {discountType === 'percent' ? 'Phần trăm (1-100)' : 'Số tiền giảm (VND)'}
                  </FieldLabel>
                  <TextInput
                    id="voucher-create-value"
                    type="number"
                    min={1}
                    max={discountType === 'percent' ? 100 : 100_000_000}
                    step={1}
                    value={discountValue}
                    required
                    onChange={(e) => setDiscountValue(e.target.value)}
                  />
                </Field>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="voucher-create-min">Đơn tối thiểu (VND)</FieldLabel>
                  <TextInput
                    id="voucher-create-min"
                    type="number"
                    min={0}
                    step={1000}
                    value={minOrderVnd}
                    onChange={(e) => setMinOrderVnd(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="voucher-create-max-disc">
                    Giảm tối đa (VND, tùy chọn)
                  </FieldLabel>
                  <TextInput
                    id="voucher-create-max-disc"
                    type="number"
                    min={1000}
                    step={1000}
                    placeholder="Không giới hạn"
                    value={maxDiscountVnd}
                    onChange={(e) => setMaxDiscountVnd(e.target.value)}
                  />
                </Field>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="voucher-create-uses">
                    Giới hạn lượt dùng (tùy chọn)
                  </FieldLabel>
                  <TextInput
                    id="voucher-create-uses"
                    type="number"
                    min={1}
                    step={1}
                    placeholder="Không giới hạn"
                    value={maxUses}
                    onChange={(e) => setMaxUses(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="voucher-create-until">
                    Hết hạn vào ngày (tùy chọn)
                  </FieldLabel>
                  <TextInput
                    id="voucher-create-until"
                    type="datetime-local"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                  />
                </Field>
              </div>

              {createAction.error && (
                <Alert variant="destructive">
                  <AlertDescription>{createAction.error}</AlertDescription>
                </Alert>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                  disabled={createAction.busy}
                >
                  Hủy
                </Button>
                <Button type="submit" disabled={createAction.busy || !code.trim()}>
                  {createAction.busy ? 'Đang lưu…' : 'Tạo voucher'}
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
