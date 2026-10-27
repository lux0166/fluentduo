// View-model fixtures for staff UI review. No API fallback or authorization.
export const staffStudents = [
  {
    id: 'minh-anh',
    name: 'Minh Anh',
    email: 'minh-anh@example.test',
    course: 'Giao tiếp công việc',
    mentor: 'Ngọc Anh',
    enrolledAt: '05/10/2026',
    status: 'Đang học',
  },
  {
    id: 'duy-khang',
    name: 'Duy Khang',
    email: 'duy-khang@example.test',
    course: 'Giao tiếp hằng ngày',
    mentor: 'Ngọc Anh',
    enrolledAt: '12/10/2026',
    status: 'Đang học',
  },
  {
    id: 'ha-linh',
    name: 'Hà Linh',
    email: 'ha-linh@example.test',
    course: 'Giao tiếp công việc',
    mentor: 'Quang Huy',
    enrolledAt: '19/10/2026',
    status: 'Đang học',
  },
];

export const staffTeachers = [
  {
    id: 'ngoc-anh',
    name: 'Ngọc Anh',
    initials: 'NA',
    bio: 'Tiếng Anh giao tiếp trong công việc.',
    timezone: 'Asia/Ho_Chi_Minh',
  },
  {
    id: 'quang-huy',
    name: 'Quang Huy',
    initials: 'QH',
    bio: 'Giao tiếp hằng ngày và luyện thuyết trình.',
    timezone: 'Asia/Ho_Chi_Minh',
  },
];

export const staffCourses = [
  { id: 'work', title: 'Giao tiếp công việc', units: 16, priceVnd: 4_800_000 },
  { id: 'daily', title: 'Giao tiếp hằng ngày', units: 12, priceVnd: 3_600_000 },
];

export const staffPayments = [
  {
    id: 'payment-ma',
    student: 'Minh Anh',
    course: 'Giao tiếp công việc',
    amountVnd: 4_800_000,
    units: 16,
    reference: 'FD-MA-202610',
    status: 'confirmed',
  },
  {
    id: 'payment-dk',
    student: 'Duy Khang',
    course: 'Giao tiếp hằng ngày',
    amountVnd: 3_600_000,
    units: 12,
    reference: 'FD-DK-202610',
    status: 'pending',
  },
];

export const teacherLessons = [
  { id: 'ma-27', student: 'Minh Anh', day: '27/10', time: '19:00–20:00', state: 'scheduled' },
  { id: 'dk-27', student: 'Duy Khang', day: '27/10', time: '20:00–21:00', state: 'scheduled' },
  { id: 'ma-24', student: 'Minh Anh', day: '24/10', time: '19:00–20:00', state: 'completed' },
];

export function formatVnd(amount: number) {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

export const reviewQualityReports = {
  month: {
    completed: 8,
    feedbackCount: 4,
    minimumFeedbackCount: 3,
    insufficientData: false,
    averageSatisfaction: 4.5,
    averageContentFit: 4.25,
  },
  week: {
    completed: 3,
    feedbackCount: 2,
    minimumFeedbackCount: 3,
    insufficientData: true,
    averageSatisfaction: null,
    averageContentFit: null,
  },
};
