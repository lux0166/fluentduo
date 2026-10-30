import { useState } from 'react';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { list, record, string } from '@/lib/http/response';
import { TextField, instantValue } from '@/components/live/action-form';
import { ActionDialog } from '@/components/live/action-dialog';
import { DataStatus } from '@/components/live/data-state';
import { Input } from '@/components/ui/input';
import {
  parseAvailabilities,
  localDate,
  localInput,
  dateRange,
  dateTime,
} from './scheduling-model';
function parseTeachers(value: unknown) {
  return list(record(value)['items']).map((value) => {
    const r = record(value);
    return { id: string(r['id']), name: string(r['display_name']) };
  });
}
export function AvailabilityPage({ user }: { user: SessionUser }) {
  return user.roles.some((r) => r === 'teacher' || r === 'admin') ? (
    <Availability user={user} />
  ) : (
    <p role="alert">Tài khoản không có quyền quản lý khung giờ.</p>
  );
}
function Availability({ user }: { user: SessionUser }) {
  const [teacher, setTeacher] = useState(user.roles.includes('teacher') ? user.id : ''),
    [date, setDate] = useState(localDate),
    [revision, setRevision] = useState(0),
    reload = () => setRevision((n) => n + 1);
  const teachers = useLiveData(
      user.roles.includes('admin') ? '/teachers?limit=100' : null,
      parseTeachers,
      revision,
      true,
    ),
    range = dateRange(date);
  const data = useLiveData(
    teacher
      ? `/teacher-availabilities?${new URLSearchParams({ ...range, teacher_id: teacher, limit: '100' })}`
      : null,
    parseAvailabilities,
    revision,
    true,
  );
  return (
    <div className="flex flex-col gap-7">
      <h1 tabIndex={-1}>Khung giờ rảnh</h1>
      <div className="flex flex-wrap items-end gap-4">
        {user.roles.includes('admin') && (
          <label className="flex flex-col gap-2 text-sm">
            Giáo viên
            <select
              className="min-h-11 rounded-lg border border-input bg-card px-3"
              value={teacher}
              onChange={(e) => setTeacher(e.target.value)}
            >
              <option value="">Chọn giáo viên</option>
              {teachers.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-2 text-sm">
          Tuần từ ngày
          <Input
            type="date"
            value={date}
            required
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </label>
      </div>
      <p className="text-sm text-muted-foreground">
        Giờ Việt Nam. Khi sửa, giữ nguyên thời gian các buổi đã đặt. Không thể xóa khung đã có buổi
        học.
      </p>
      <DataStatus
        loading={data.loading || teachers.loading}
        error={data.error || teachers.error}
        reload={reload}
      />
      {teacher && (
        <ActionDialog
          title="Thêm khung giờ"
          description="Học viên có thể đặt các buổi 60 phút trong khung giờ này."
          onSuccess={reload}
          action={(form, send) => {
            const starts_at = instantValue(form, 'starts_at'),
              ends_at = instantValue(form, 'ends_at');
            if (ends_at <= starts_at) throw new Error('Giờ kết thúc phải sau giờ bắt đầu.');
            return send('POST', '/teacher-availabilities', {
              teacher_id: teacher,
              starts_at,
              ends_at,
            });
          }}
        >
          <TextField
            name="starts_at"
            label="Bắt đầu (giờ Việt Nam)"
            type="datetime-local"
            value={`${date}T19:00`}
          />
          <TextField
            name="ends_at"
            label="Kết thúc (giờ Việt Nam)"
            type="datetime-local"
            value={`${date}T20:00`}
          />
        </ActionDialog>
      )}
      <div className="availability-list">
        {data.data?.map((item) => (
          <article className="availability-row" key={item.id}>
            <p className="tabular-nums">
              {dateTime(item.startsAt)}–{dateTime(item.endsAt)}
            </p>
            <div className="flex flex-wrap gap-3">
              <ActionDialog
                key={`edit:${item.id}:${item.version}`}
                label={`Sửa khung giờ ${dateTime(item.startsAt)}`}
                title="Lưu khung giờ"
                description="Thời gian mới phải bao trọn các buổi học đã có trong khung giờ."
                onSuccess={reload}
                action={(form, send) => {
                  const starts_at = instantValue(form, 'starts_at'),
                    ends_at = instantValue(form, 'ends_at');
                  if (ends_at <= starts_at) throw new Error('Giờ kết thúc phải sau giờ bắt đầu.');
                  return send('PATCH', `/teacher-availabilities/${item.id}`, {
                    starts_at,
                    ends_at,
                    version: item.version,
                  });
                }}
              >
                <TextField
                  name="starts_at"
                  label="Bắt đầu (giờ Việt Nam)"
                  type="datetime-local"
                  value={localInput(item.startsAt)}
                />
                <TextField
                  name="ends_at"
                  label="Kết thúc (giờ Việt Nam)"
                  type="datetime-local"
                  value={localInput(item.endsAt)}
                />
              </ActionDialog>
              <ActionDialog
                title="Xóa khung giờ"
                label={`Xóa khung giờ ${dateTime(item.startsAt)}`}
                description="Khung giờ sẽ không còn cho học viên đặt. Không thể xóa khung giờ đã có buổi học."
                onSuccess={reload}
                action={(_, send) =>
                  send('DELETE', `/teacher-availabilities/${item.id}`, { version: item.version })
                }
              >
                <p>
                  {dateTime(item.startsAt)}–{dateTime(item.endsAt)}
                </p>
              </ActionDialog>
            </div>
          </article>
        ))}
      </div>
      {data.data?.length === 0 && <p>Chưa có khung giờ rảnh trong tuần này.</p>}
    </div>
  );
}
