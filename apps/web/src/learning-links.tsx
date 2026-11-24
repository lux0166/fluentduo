import { NavLink } from 'react-router';
import type { Enrollment, Role } from './api';
import './learning-progress.css';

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
  return (
    <nav className="learning-links" aria-label="Nội dung hồ sơ học">
      {links.map(([path, label]) => (
        <NavLink key={path} to={path + '?ho-so=' + enrollment.id} end>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
