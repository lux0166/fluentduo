import { useState } from 'react';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { parseTeachers, parseQuality, dateTime } from './admin-model';
import { DataStatus } from './admin-status';
export function TeachingQualityPage({ user }: { user: SessionUser }) {
  return user.roles.some((r) => r === 'admin' || r === 'teacher') ? (
    <Quality user={user} />
  ) : (
    <p role="alert">Tài khoản không có quyền xem báo cáo này.</p>
  );
}
function Quality({ user }: { user: SessionUser }) {
  const [revision, setRevision] = useState(0);
  const admin = user.roles.includes('admin'),
    teachers = useLiveData(admin ? '/teachers?limit=100' : null, parseTeachers, revision, true);
  const [selected, setSelected] = useState(admin ? '' : user.id),
    [from, setFrom] = useState(() =>
      new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10),
    ),
    [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [query, setQuery] = useState(''),
    [rangeError, setRangeError] = useState('');
  const report = useLiveData(
    query ? `/reports/teaching-quality?${query}` : null,
    parseQuality,
    revision,
  );
  return (
    <div className="flex max-w-4xl flex-col gap-7">
      <h1 tabIndex={-1}>Chất lượng giảng dạy</h1>
      <form
        className="flex flex-wrap items-end gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const start = new Date(`${from}T00:00:00+07:00`),
            end = new Date(`${to}T23:59:59+07:00`);
          if (end <= start || end.getTime() - start.getTime() > 90 * 86400000) {
            setRangeError('Chọn khoảng thời gian từ 1 đến 90 ngày.');
            return;
          }
          setRangeError('');
          setQuery(
            new URLSearchParams({
              teacher_id: admin ? selected : user.id,
              from: start.toISOString(),
              to: end.toISOString(),
            }).toString(),
          );
          setRevision((n) => n + 1);
        }}
      >
        {admin && (
          <label className="flex min-w-0 flex-col gap-2 text-sm">
            Giáo viên
            <select
              required
              className="min-h-11 max-w-full rounded-lg border border-input bg-card px-3"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">Chọn giáo viên</option>
              {teachers.data?.items.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-2 text-sm">
          Từ ngày
          <Input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-2 text-sm">
          Đến ngày
          <Input type="date" required value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <Button type="submit">Xem báo cáo</Button>
      </form>
      {rangeError && (
        <p role="alert" className="text-destructive">
          {rangeError}
        </p>
      )}
      <DataStatus
        loading={report.loading || teachers.loading}
        error={report.error || teachers.error}
        reload={() => setRevision((n) => n + 1)}
      />
      {report.data && (
        <>
          <dl className="report-summary">
            <div>
              <dt>Buổi hoàn thành</dt>
              <dd>{report.data.completed}</dd>
            </div>
            <div>
              <dt>Phản hồi</dt>
              <dd>{report.data.count}</dd>
            </div>
            <div>
              <dt>Học viên vắng</dt>
              <dd>{report.data.noShow}</dd>
            </div>
            <div>
              <dt>Buổi đã hủy</dt>
              <dd>{report.data.cancelled}</dd>
            </div>
          </dl>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Đánh giá tổng hợp</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {report.data.insufficient ? (
                <p>Cần ít nhất {report.data.minimum} phản hồi để hiển thị điểm trung bình.</p>
              ) : (
                <dl className="detail-list">
                  <div>
                    <dt>Mức hài lòng</dt>
                    <dd>
                      {report.data.satisfaction === null
                        ? 'Chưa có'
                        : new Intl.NumberFormat('vi-VN').format(report.data.satisfaction)}{' '}
                      / 5
                    </dd>
                  </div>
                  <div>
                    <dt>Nội dung phù hợp</dt>
                    <dd>
                      {report.data.contentFit === null
                        ? 'Chưa có'
                        : new Intl.NumberFormat('vi-VN').format(report.data.contentFit)}{' '}
                      / 5
                    </dd>
                  </div>
                </dl>
              )}
            </CardContent>
          </Card>
          <p className="text-sm text-muted-foreground">
            Dữ liệu tính đến {dateTime(report.data.asOf)} · Giờ Việt Nam
          </p>
        </>
      )}
    </div>
  );
}
