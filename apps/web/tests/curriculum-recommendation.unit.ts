import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeStartingLesson,
  filterAndRankTrialCourses,
  isPlacementCefrLevel,
  recommendCoursesForPlacement,
  type RecommendableCourse,
} from '../src/curriculum-recommendation';

test('isPlacementCefrLevel validates supported placement levels strictly', () => {
  for (const valid of ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']) {
    assert.equal(isPlacementCefrLevel(valid), true);
  }
  for (const invalid of ['Pre-A1', 'C3', '', null, undefined, 123]) {
    assert.equal(isPlacementCefrLevel(invalid), false);
  }
});

test('computeStartingLesson chooses exact module and lesson offset from CEFR delta', () => {
  const empty = computeStartingLesson([], 'A1', 'B1');
  assert.equal(empty.startingModuleIndex, 0);
  assert.equal(empty.startingLessonNumber, 1);

  const syllabus = [
    { title: 'Chặng 1: Nền tảng phát âm', lessons_count: 4 },
    { title: 'Chặng 2: Phản xạ công việc', lessons_count: 6 },
    { title: 'Chặng 3: Trình bày & Phỏng vấn', lessons_count: 6 },
  ];

  const a1Start = computeStartingLesson(syllabus, 'A1', 'A1');
  assert.equal(a1Start.startingModuleIndex, 0);
  assert.equal(a1Start.startingLessonNumber, 1);
  assert.equal(a1Start.totalSyllabusLessons, 16);

  const a2Start = computeStartingLesson(syllabus, 'A1', 'A2');
  assert.equal(a2Start.startingModuleIndex, 1);
  assert.equal(a2Start.startingModuleTitle, 'Chặng 2: Phản xạ công việc');
  assert.equal(a2Start.startingLessonNumber, 5);

  const b1Start = computeStartingLesson(syllabus, 'A1', 'B1');
  assert.equal(b1Start.startingModuleIndex, 2);
  assert.equal(b1Start.startingModuleTitle, 'Chặng 3: Trình bày & Phỏng vấn');
  assert.equal(b1Start.startingLessonNumber, 11);
});

test('recommendCoursesForPlacement prioritizes CEFR match, track keyword, and trial eligibility', () => {
  const courses: RecommendableCourse[] = [
    {
      id: 'ielts',
      code: 'IELTS-80',
      title: 'IELTS Intensive',
      description: 'Luyện thi IELTS chuyên sâu',
      cefr_from: 'B2',
      cefr_to: 'C1',
      package_units: 12,
      price_vnd: 4800000,
      is_trial_eligible: false,
      syllabus_json: [{ title: 'IELTS Reading', lessons_count: 6 }],
    },
    {
      id: 'career',
      code: 'CAREER-12',
      title: 'Tiếng Anh Công Việc & Phỏng Vấn 1-1',
      description: 'Thực hành họp nhóm và trình bày dự án',
      cefr_from: 'A2',
      cefr_to: 'B2',
      package_units: 12,
      price_vnd: 3600000,
      is_trial_eligible: true,
      syllabus_json: [
        { title: 'Chặng 1: Giới thiệu vai trò', lessons_count: 4 },
        { title: 'Chặng 2: Báo cáo dự án', lessons_count: 4 },
      ],
    },
  ];

  const ranked = recommendCoursesForPlacement(courses, 'B1', 'career');
  assert.equal(ranked[0]?.courseId, 'career');
  assert.equal(ranked[0]?.startingLessonNumber, 5);
  assert.ok(ranked[0]?.matchReason.includes('B1'));
  assert.ok(ranked[0]?.matchReason.includes('học thử 1-1 miễn phí'));

  const rankedAfterTrial = recommendCoursesForPlacement(courses, 'B1', 'career', {
    includeTrialBonus: false,
  });
  assert.equal(rankedAfterTrial[0]?.courseId, 'career');
  assert.equal(rankedAfterTrial[0]?.matchReason.includes('học thử 1-1 miễn phí'), false);
  assert.equal(rankedAfterTrial[0]?.score, (ranked[0]?.score ?? 0) - 15);
});

test('filterAndRankTrialCourses filters strictly by goal without inventing an A2 placement level', () => {
  const courses: RecommendableCourse[] = [
    {
      id: 'career-a2',
      code: 'TRIAL-CAREER',
      title: 'Tiếng Anh Công Việc & Phỏng Vấn 1-1',
      description: 'Luyện báo cáo dự án và phỏng vấn 1 kèm 1.',
      cefr_from: 'A2',
      cefr_to: 'B2',
      package_units: 1,
      price_vnd: 0,
      is_trial_eligible: true,
    },
    {
      id: 'ielts-b2',
      code: 'IELTS-TRIAL',
      title: 'Luyện Thi IELTS Học Thuật 1-1',
      description: 'Ôn luyện 4 kỹ năng theo tiêu chí IELTS.',
      cefr_from: 'B2',
      cefr_to: 'C1',
      package_units: 12,
      price_vnd: 3_600_000,
      is_trial_eligible: true,
    },
    {
      id: 'starter-a1',
      code: 'STARTER-A1',
      title: 'Giao Tiếp Hằng Ngày Cơ Bản',
      description: 'Phát âm và hội thoại hằng ngày cho người mới.',
      cefr_from: 'A1',
      cefr_to: 'A1',
      package_units: 8,
      price_vnd: 1_800_000,
      is_trial_eligible: true,
    },
  ];

  // Unfiltered returns all courses with no synthetic matchReason
  const all = filterAndRankTrialCourses(courses, { goalFilter: '', cefrFilter: '' });
  assert.equal(all.length, 3);
  assert.ok(all.every((entry) => entry.matchReason === null));

  // Goal-only ('exam') excludes non-exam career/communication courses and never fabricates A2
  const examOnly = filterAndRankTrialCourses(courses, { goalFilter: 'exam', cefrFilter: '' });
  assert.deepEqual(
    examOnly.map((e) => e.course.id),
    ['ielts-b2'],
  );
  assert.equal(examOnly[0]?.matchReason, 'Đúng mục tiêu đã chọn');
  assert.doesNotMatch(examOnly[0]?.matchReason ?? '', /A2/);

  // Goal-only ('career') excludes IELTS course
  const careerOnly = filterAndRankTrialCourses(courses, { goalFilter: 'career', cefrFilter: '' });
  assert.deepEqual(
    careerOnly.map((e) => e.course.id),
    ['career-a2'],
  );

  // CEFR-only ('B2') excludes far-out-of-range A1-only course and uses real selected B2 level
  const b2Only = filterAndRankTrialCourses(courses, { goalFilter: '', cefrFilter: 'B2' });
  assert.equal(
    b2Only.some((e) => e.course.id === 'starter-a1'),
    false,
  );
  assert.equal(b2Only.length, 2);
  assert.ok(b2Only.every((e) => (e.matchReason ?? '').includes('B2')));
});
