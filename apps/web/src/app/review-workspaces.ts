import {
  BookOpen,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ClipboardList,
  Coins,
  GraduationCap,
  House,
  ListChecks,
  ReceiptText,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type ReviewWorkspaceKind = 'student' | 'teacher' | 'admin';

export interface ReviewWorkspace {
  root: string;
  label: string;
  context: string;
  user: { name: string; initials: string };
  navigation: { to: string; label: string; icon: LucideIcon }[];
}

// Review routes only. These values do not establish an authenticated role.
export const reviewWorkspaces: Record<ReviewWorkspaceKind, ReviewWorkspace> = {
  student: {
    root: '/preview/student',
    label: 'Học viên',
    context: 'Giao tiếp công việc',
    user: { name: 'Minh Anh', initials: 'MA' },
    navigation: [
      { to: '/preview/student', label: 'Việc học', icon: House },
      { to: '/preview/student/schedule', label: 'Lịch học', icon: CalendarDays },
      { to: '/preview/student/plan', label: 'Lộ trình', icon: BookOpen },
      { to: '/preview/student/assignments', label: 'Bài tập', icon: ClipboardList },
      { to: '/preview/student/progress', label: 'Tiến bộ', icon: ChartNoAxesColumnIncreasing },
      { to: '/preview/student/credits', label: 'Số buổi', icon: Coins },
    ],
  },
  teacher: {
    root: '/preview/teacher',
    label: 'Giáo viên',
    context: 'Giáo viên',
    user: { name: 'Ngọc Anh', initials: 'NA' },
    navigation: [
      { to: '/preview/teacher', label: 'Lịch dạy', icon: CalendarDays },
      { to: '/preview/teacher/students', label: 'Học viên', icon: Users },
      { to: '/preview/teacher/availability', label: 'Khung giờ rảnh', icon: ListChecks },
      { to: '/preview/teacher/quality', label: 'Chất lượng', icon: ChartNoAxesColumnIncreasing },
    ],
  },
  admin: {
    root: '/preview/admin',
    label: 'Quản trị',
    context: 'Quản trị',
    user: { name: 'Quản trị viên', initials: 'QT' },
    navigation: [
      { to: '/preview/admin', label: 'Học viên', icon: Users },
      { to: '/preview/admin/teachers', label: 'Giáo viên', icon: GraduationCap },
      { to: '/preview/admin/courses', label: 'Khóa học', icon: BookOpen },
      { to: '/preview/admin/payments', label: 'Học phí', icon: Coins },
      { to: '/preview/admin/audit', label: 'Nhật ký', icon: ReceiptText },
    ],
  },
};
