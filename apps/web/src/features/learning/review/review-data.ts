// Isolated UI review fixtures. Never used as a fallback for an API response.
export const reviewStudent = { name: 'Minh Anh', initials: 'MA' };
export const reviewCourse = 'Giao tiếp công việc';
export const reviewGoal = 'Trình bày dự án bằng tiếng Anh trong 3 phút';
export const reviewTeacher = { name: 'Ngọc Anh', initials: 'NA' };

export interface ReviewLesson {
  id: string;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'completed';
}

export const reviewLessons: ReviewLesson[] = [
  {
    id: 'lesson-27',
    startsAt: '2026-10-27T19:00:00+07:00',
    endsAt: '2026-10-27T20:00:00+07:00',
    status: 'scheduled',
  },
  {
    id: 'lesson-29',
    startsAt: '2026-10-29T19:00:00+07:00',
    endsAt: '2026-10-29T20:00:00+07:00',
    status: 'scheduled',
  },
  {
    id: 'lesson-31',
    startsAt: '2026-10-31T09:00:00+07:00',
    endsAt: '2026-10-31T10:00:00+07:00',
    status: 'scheduled',
  },
];

export interface ReviewAssignment {
  id: string;
  title: string;
  dueAt: string;
  instructions: string;
}

export const reviewAssignments: ReviewAssignment[] = [
  {
    id: 'gioi-thieu-du-an',
    title: 'Giới thiệu dự án',
    dueAt: '2026-10-28T22:00:00+07:00',
    instructions:
      'Viết phần giới thiệu dự án trong 120–150 từ. Nêu mục tiêu, vai trò của bạn và kết quả mong đợi. Dùng ít nhất ba cụm từ đã luyện trong buổi học.',
  },
  {
    id: 'cau-hoi-cuoc-hop',
    title: 'Đặt câu hỏi trong cuộc họp',
    dueAt: '2026-10-30T22:00:00+07:00',
    instructions:
      'Viết năm câu hỏi để làm rõ yêu cầu trong một cuộc họp. Với mỗi câu, thêm một câu trả lời mẫu ngắn.',
  },
  {
    id: 'tom-tat-cuoc-hop',
    title: 'Tóm tắt một buổi họp',
    dueAt: '2026-11-02T22:00:00+07:00',
    instructions:
      'Viết một email tóm tắt cuộc họp trong 100–120 từ. Gồm các quyết định đã thống nhất, người phụ trách và thời hạn.',
  },
];

// Explicit submission/detail fixtures, not inferred from the assignment list or deadlines.
export type ReviewSubmission =
  | { state: 'not_submitted' }
  | { state: 'submitted'; content: string }
  | { state: 'reviewed'; content: string; feedback: string };
export const reviewSubmissions: Partial<Record<string, ReviewSubmission>> = {
  'gioi-thieu-du-an': { state: 'not_submitted' },
  'cau-hoi-cuoc-hop': {
    state: 'submitted',
    content:
      'Could you clarify the deadline? What should we deliver first? Who will review the draft? Can we confirm the requirements? What is the next step?',
  },
  'tom-tat-cuoc-hop': {
    state: 'reviewed',
    content:
      'We agreed to prepare the project outline by Friday. I will write the introduction and share it with the team for review.',
    feedback: 'Các quyết định đã rõ. Bổ sung người phụ trách và thời hạn cho từng việc.',
  },
};

export interface ReviewStage {
  id: string;
  title: string;
  period: string;
  items: { title: string; complete: boolean; assignmentId?: string }[];
}

export const reviewStages: ReviewStage[] = [
  {
    id: 'foundation',
    title: 'Giới thiệu bản thân và công việc',
    period: 'Tuần 1–2',
    items: [
      { title: 'Giới thiệu vai trò trong nhóm', complete: true },
      { title: 'Mô tả công việc hằng ngày', complete: true },
      { title: 'Trình bày kinh nghiệm làm việc', complete: true },
      { title: 'Đặt câu hỏi làm quen', complete: true },
    ],
  },
  {
    id: 'meetings',
    title: 'Trao đổi trong cuộc họp',
    period: 'Tuần 3–4',
    items: [
      { title: 'Trình bày mục tiêu dự án', complete: false, assignmentId: 'gioi-thieu-du-an' },
      { title: 'Hỏi và làm rõ yêu cầu', complete: false, assignmentId: 'cau-hoi-cuoc-hop' },
      { title: 'Đưa ra ý kiến và phản hồi', complete: false },
      { title: 'Tóm tắt nội dung cuộc họp', complete: false, assignmentId: 'tom-tat-cuoc-hop' },
    ],
  },
  {
    id: 'presentation',
    title: 'Thuyết trình dự án',
    period: 'Tuần 5–6',
    items: [
      { title: 'Sắp xếp nội dung thuyết trình', complete: false },
      { title: 'Trình bày kết quả dự án', complete: false },
      { title: 'Trả lời câu hỏi sau thuyết trình', complete: false },
      { title: 'Thuyết trình trong 3 phút', complete: false },
    ],
  },
];

export const reviewScores = [
  { skill: 'Nghe', baseline: 4, latest: 5 },
  { skill: 'Nói', baseline: 3, latest: 4.5 },
  { skill: 'Đọc', baseline: 5, latest: 6 },
  { skill: 'Viết', baseline: 4, latest: null },
];

export const reviewCredits = { available: 8, reserved: 3, consumed: 5 };
export const reviewPastLessons: ReviewLesson[] = [
  {
    id: 'lesson-24',
    startsAt: '2026-10-24T19:00:00+07:00',
    endsAt: '2026-10-24T20:00:00+07:00',
    status: 'completed',
  },
  {
    id: 'lesson-22',
    startsAt: '2026-10-22T19:00:00+07:00',
    endsAt: '2026-10-22T20:00:00+07:00',
    status: 'completed',
  },
];
export const reviewBookingSlots = [
  { startsAt: '19:00', endsAt: '20:00', creditCost: 1 },
  { startsAt: '20:00', endsAt: '21:00', creditCost: 1 },
];
export const reviewMovements = [
  {
    lessonId: 'lesson-27',
    date: '2026-10-25T19:00:00+07:00',
    text: 'Đặt buổi học 27/10',
    available: -1,
    reserved: 1,
    consumed: 0,
  },
  {
    lessonId: 'lesson-24',
    date: '2026-10-24T20:00:00+07:00',
    text: 'Hoàn thành buổi học 24/10',
    available: 0,
    reserved: -1,
    consumed: 1,
  },
  {
    lessonId: 'lesson-22',
    date: '2026-10-22T20:00:00+07:00',
    text: 'Hoàn thành buổi học 22/10',
    available: 0,
    reserved: -1,
    consumed: 1,
  },
];

export function reviewDate(value: string, options: Intl.DateTimeFormatOptions = {}) {
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
    ...options,
  }).format(new Date(value));
}

export function reviewTime(value: string) {
  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}
