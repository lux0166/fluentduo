import {
  Bell,
  BookOpen,
  CalendarDays,
  Coins,
  GraduationCap,
  LayoutList,
  ListChecks,
  ReceiptText,
  UserRound,
  Users,
  ChartNoAxesColumnIncreasing,
} from 'lucide-react';
import type { SessionUser } from '@/lib/auth/session-user';
export function liveNavigation(user: SessionUser) {
  const admin = user.roles.includes('admin'),
    teacher = user.roles.includes('teacher'),
    student = user.roles.includes('student');
  const items = [
    ...(student || teacher
      ? [
          {
            to: teacher ? '/students' : '/learn',
            label: teacher ? 'Học viên phụ trách' : 'Việc học',
            icon: BookOpen,
          },
          { to: '/schedule', label: teacher ? 'Lịch dạy' : 'Lịch học', icon: CalendarDays },
        ]
      : []),
    ...(teacher
      ? [
          { to: '/availability', label: 'Khung giờ rảnh', icon: ListChecks },
          { to: '/quality', label: 'Chất lượng', icon: ChartNoAxesColumnIncreasing },
        ]
      : []),
    ...(student ? [{ to: '/credits', label: 'Số buổi', icon: Coins }] : []),
    ...(admin
      ? [
          { to: '/admin/enrollments', label: 'Đăng ký học', icon: GraduationCap },
          { to: '/students', label: 'Học viên', icon: BookOpen },
          { to: '/admin/users', label: 'Tài khoản', icon: Users },
          { to: '/admin/courses', label: 'Khóa học', icon: BookOpen },
          { to: '/admin/payments', label: 'Học phí', icon: Coins },
          { to: '/schedule', label: 'Lịch học', icon: CalendarDays },
          { to: '/credits', label: 'Số buổi', icon: LayoutList },
          { to: '/quality', label: 'Chất lượng', icon: ChartNoAxesColumnIncreasing },
          { to: '/admin/audit', label: 'Nhật ký', icon: ReceiptText },
        ]
      : []),
    { to: '/notifications', label: 'Thông báo', icon: Bell },
    { to: '/profile', label: 'Hồ sơ', icon: UserRound },
  ];
  return items.filter((item, index) => items.findIndex((entry) => entry.to === item.to) === index);
}
