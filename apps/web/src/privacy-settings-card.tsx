import { useState } from 'react';
import { useNavigate } from 'react-router';
import { IconDownload, IconShieldLock, IconTrash } from '@tabler/icons-react';
import { ApiError, clearSessionToken, request, useAction, useLoad } from './api';
import type { Output } from './api';
import { fullDay, timeLabel } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { LoadState, Modal, Notice } from './ui';

type PrivacyRequestList = Output<'/api/v1/privacy/requests'>;
type PrivacyRequestItem = PrivacyRequestList['items'][number];

export function PrivacySettingsCard({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const action = useAction();
  const [notice, setNotice] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [confirmChecked, setConfirmChecked] = useState(false);

  const requestsLoad = useLoad(`privacy-requests:${userId}`, async (signal) => {
    try {
      const data = await request<unknown>('/privacy/requests', { signal });
      if (
        typeof data === 'object' &&
        data !== null &&
        'items' in data &&
        Array.isArray((data as { items: unknown }).items)
      ) {
        return (data as PrivacyRequestList).items;
      }
      return [] as PrivacyRequestItem[];
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return [] as PrivacyRequestItem[];
      throw error;
    }
  });

  const exportsList =
    requestsLoad.result.state === 'ready'
      ? requestsLoad.result.data.filter((item) => item.kind === 'export')
      : [];

  async function handleExport() {
    setNotice('');
    await action.run(async () => {
      await request<Output<'/api/v1/privacy/exports', 'post', 201>>('/privacy/exports', {
        method: 'POST',
        body: {},
      });
      setNotice('Đã tạo gói xuất dữ liệu cá nhân (hiệu lực tải trong 7 ngày).');
      requestsLoad.reload();
    });
  }

  async function handleDownloadExport(exportId: string) {
    setNotice('');
    await action.run(async () => {
      const response = await fetch(
        `/api/v1/privacy/exports/${encodeURIComponent(exportId)}/download`,
        {
          credentials: 'same-origin',
        },
      );
      if (!response.ok) {
        throw new Error('Không thể tải xuống gói dữ liệu.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `fluentduo-data-export-${exportId}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    });
  }

  async function handleConfirmDeletion() {
    if (!confirmChecked) return;
    await action.run(async () => {
      await request<Output<'/api/v1/privacy/deletion-requests', 'post', 201>>(
        '/privacy/deletion-requests',
        {
          method: 'POST',
          body: deleteReason.trim() ? { reason: deleteReason.trim() } : {},
        },
      );
      clearSessionToken();
      setConfirmDeleteOpen(false);
      navigate('/dang-nhap', { replace: true });
    });
  }

  return (
    <Card data-testid="privacy-settings-card">
      <CardHeader>
        <div className="flex items-center gap-2">
          <IconShieldLock size={18} stroke={1.75} aria-hidden="true" />
          <CardTitle>Quyền dữ liệu cá nhân (PDPD / GDPR)</CardTitle>
        </div>
        <CardDescription>
          Tải xuống toàn bộ dữ liệu cá nhân của bạn hoặc yêu cầu ẩn danh hóa và đóng tài khoản.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {notice && <Notice>{notice}</Notice>}
        {action.error && <Notice error>{action.error}</Notice>}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/25 p-3.5">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold text-foreground">
              Xuất dữ liệu cá nhân (JSON)
            </span>
            <span className="text-xs text-muted-foreground">
              Bao gồm hồ sơ, lịch sử buổi học, bài nộp, chứng chỉ và biên lai thanh toán. Liên kết
              tải có hiệu lực 7 ngày.
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={action.busy}
            onClick={() => void handleExport()}
            data-testid="privacy-export-button"
          >
            <IconDownload data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            {action.busy ? 'Đang tạo…' : 'Tạo bản xuất dữ liệu'}
          </Button>
        </div>

        {requestsLoad.result.state === 'loading' ? (
          <LoadState />
        ) : requestsLoad.result.state === 'error' ? (
          <LoadState message={requestsLoad.result.message} retry={requestsLoad.reload} />
        ) : (
          exportsList.length > 0 && (
            <ul className="flex flex-col gap-2" aria-label="Lịch sử xuất dữ liệu">
              {exportsList.slice(0, 5).map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-sm"
                >
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">Gói dữ liệu cá nhân</span>
                      <Badge variant="success">Sẵn sàng</Badge>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      Tạo lúc {fullDay(item.created_at)} · {timeLabel(item.created_at)}
                      {item.expires_at ? ` · Hết hạn ${fullDay(item.expires_at)}` : ''}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={action.busy}
                    onClick={() => void handleDownloadExport(item.id)}
                  >
                    <IconDownload data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    Tải JSON
                  </Button>
                </li>
              ))}
            </ul>
          )
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3.5">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold text-foreground">
              Xóa &amp; ẩn danh hóa tài khoản
            </span>
            <span className="text-xs text-muted-foreground">
              Xóa thông tin liên hệ cá nhân, thu hồi toàn bộ phiên đăng nhập. Dữ liệu sổ cái thanh
              toán hợp pháp vẫn được lưu trữ ẩn danh theo quy định.
            </span>
          </div>
          <Button
            type="button"
            variant="destructive"
            disabled={action.busy}
            onClick={() => {
              setConfirmChecked(false);
              setDeleteReason('');
              setConfirmDeleteOpen(true);
            }}
            data-testid="privacy-delete-open"
          >
            <IconTrash data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            Yêu cầu xóa dữ liệu
          </Button>
        </div>

        {confirmDeleteOpen && (
          <Modal
            title="Xác nhận xóa & ẩn danh hóa tài khoản"
            busy={action.busy}
            close={() => setConfirmDeleteOpen(false)}
          >
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                Thao tác này không thể hoàn tác. Tài khoản sẽ bị khóa ngay lập tức, toàn bộ thông
                tin định danh cá nhân (email, tên hiển thị, liên hệ) sẽ bị ẩn danh và mọi phiên đăng
                nhập sẽ bị đăng xuất.
              </p>
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-foreground">Lý do (không bắt buộc)</span>
                <textarea
                  className="min-h-20 rounded-xl border border-border bg-background p-2.5 text-sm"
                  maxLength={500}
                  value={deleteReason}
                  disabled={action.busy}
                  onChange={(e) => setDeleteReason(e.target.value)}
                />
              </label>
              <label className="flex items-start gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  disabled={action.busy}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                />
                <span>
                  Tôi xác nhận muốn ẩn danh hóa dữ liệu cá nhân và đóng vĩnh viễn tài khoản này.
                </span>
              </label>
              {action.error && <Notice error>{action.error}</Notice>}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => setConfirmDeleteOpen(false)}
                >
                  Hủy
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={action.busy || !confirmChecked}
                  onClick={() => void handleConfirmDeletion()}
                  data-testid="privacy-delete-confirm"
                >
                  {action.busy ? 'Đang xử lý…' : 'Xác nhận ẩn danh hóa'}
                </Button>
              </div>
            </div>
          </Modal>
        )}
      </CardContent>
    </Card>
  );
}
