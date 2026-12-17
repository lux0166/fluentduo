import { NavLink } from 'react-router';
import type { Enrollment, Role } from './api';
import { cn } from './lib/utils';

export function LearningLinks({ role, enrollment }: { role: Role; enrollment: Enrollment }) {
  const links =
    role === 'student'
      ? [
          ['/student/lo-trinh', 'Lộ trình'],
          ['/student/nang-luc', 'Năng lực'],
          ['/student/tien-bo', 'Tiến bộ'],
          ['/student/lich-su-hoc', 'Lịch sử buổi học'],
        ]
      : role === 'teacher'
        ? [
            ['/teacher/hoc-vien', 'Lộ trình và bài tập'],
            ['/teacher/danh-gia', 'Đánh giá'],
            ['/teacher/hoc-vien/tien-bo', 'Tiến bộ'],
            ['/teacher/hoc-vien/lich-su', 'Nhật ký thay đổi'],
          ]
        : [
            ['/admin/ho-so', 'Hồ sơ học'],
            ['/admin/danh-gia', 'Đánh giá'],
            ['/admin/lo-trinh', 'Lộ trình'],
            ['/admin/bai-tap', 'Bài tập'],
            ['/admin/tien-bo', 'Tiến bộ'],
            ['/admin/lich-su', 'Nhật ký thay đổi'],
          ];

  if (role === 'teacher' || role === 'student') {
    return (
      <nav
        className="learning-links mb-5 flex w-full flex-nowrap items-center gap-1 overflow-x-auto border-b border-border"
        aria-label="Nội dung hồ sơ học"
      >
        {links.map(([path, label]) => (
          <NavLink
            key={path}
            to={path + '?ho-so=' + enrollment.id}
            end
            className={({ isActive }) =>
              cn(
                'inline-flex min-h-11 items-center justify-center rounded-none border-0 border-b-2 bg-transparent px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                isActive
                  ? 'border-b-primary bg-transparent font-semibold text-foreground'
                  : 'border-b-transparent bg-transparent text-muted-foreground hover:text-foreground',
              )
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
    );
  }

  return (
    <nav
      className={cn(
        'learning-links mb-5 flex w-fit max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 sm:inline-flex sm:flex-wrap',
      )}
      aria-label="Nội dung hồ sơ học"
    >
      {links.map(([path, label]) => (
        <NavLink
          key={path}
          to={path + '?ho-so=' + enrollment.id}
          end
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-11 items-center justify-center rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              isActive
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
            )
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
