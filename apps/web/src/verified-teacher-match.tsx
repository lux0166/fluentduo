import { useState } from 'react';
import { collectPages, useLoad, type Output } from './api';
import { rankTeachersByFocus } from './trial-offer';
import { Button } from './components/ui/button';
import type { TeacherPlacement } from './pce/pce-data';

type Teacher = Output<'/api/v1/teachers'>['items'][number];
type Focus = 'reading' | 'speaking';
function Candidates({ skill }: { skill: Focus }) {
  const { result, reload } = useLoad('verified-teachers:' + skill, async (signal) => {
    const teachers = await collectPages<Teacher>('/teachers', { first_purchase: 'true' }, signal);
    return rankTeachersByFocus(teachers, 'career', { skill })
      .filter((row) => row.matched)
      .slice(0, 3);
  });
  if (result.state === 'loading') return <p role="status">Đang kiểm tra lịch…</p>;
  if (result.state === 'error')
    return (
      <Button type="button" variant="outline" onClick={reload}>
        Tải lại danh sách giáo viên
      </Button>
    );
  if (!result.data.length) return <p>Chưa có giáo viên đúng chuyên môn còn lịch trống.</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {result.data.map(({ teacher, reason }) => (
        <li key={teacher.id} className="flex flex-col gap-1">
          <strong>{teacher.display_name}</strong>
          <span className="text-muted-foreground">{reason}</span>
          {teacher.next_slot_at && (
            <span>
              Lịch gần nhất ·{' '}
              {new Date(teacher.next_slot_at).toLocaleString('vi-VN', {
                timeZone: 'Asia/Ho_Chi_Minh',
                dateStyle: 'short',
                timeStyle: 'short',
              })}{' '}
              (giờ Việt Nam)
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
export function VerifiedTeacherMatch({ profile }: { profile: TeacherPlacement['skill_profile'] }) {
  const [open, setOpen] = useState(false);
  const r = profile.reading;
  if (r?.independent?.completed == null || profile.speaking?.independent?.completed == null)
    return null;
  const skill =
    r.independent.completed === false || r.transfer?.completed === false ? 'reading' : 'speaking';
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3 text-sm">
      <Button variant="outline" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Ẩn gợi ý' : 'Tìm giáo viên luyện ' + (skill === 'reading' ? 'Đọc hiểu' : 'Nói')}
      </Button>
      {open && (
        <>
          <Candidates skill={skill} />
          <p className="m-0 text-muted-foreground">
            Giáo viên phụ trách và lịch đã đặt vẫn giữ nguyên.
          </p>
        </>
      )}
    </div>
  );
}
