import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPersonalizedCurriculum,
  computeStartingLesson,
  estimatePlacementLevel,
  PLACEMENT_STORAGE_KEY,
  readPlacementSnapshot,
  recommendCoursesForPlacement,
  writePlacementSnapshot,
  type RecommendableCourse,
} from '../src/curriculum-recommendation';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

test('estimatePlacementLevel maps 4-skill quick-check scores cleanly into A1..B2 bands', () => {
  assert.equal(
    estimatePlacementLevel({
      listeningCorrect: 0,
      listeningTotal: 2,
      readingCorrect: 0,
      readingTotal: 2,
      writingStatus: 'incomplete',
    }).level,
    'A1',
  );
  assert.equal(
    estimatePlacementLevel({
      listeningCorrect: 1,
      listeningTotal: 2,
      readingCorrect: 1,
      readingTotal: 2,
      writingStatus: 'needs_revision',
    }).level,
    'A2',
  );
  assert.equal(
    estimatePlacementLevel({
      listeningCorrect: 2,
      listeningTotal: 2,
      readingCorrect: 1,
      readingTotal: 2,
      writingStatus: 'needs_revision',
    }).level,
    'B1',
  );
  assert.equal(
    estimatePlacementLevel({
      listeningCorrect: 2,
      listeningTotal: 2,
      readingCorrect: 2,
      readingTotal: 2,
      writingStatus: 'strong',
    }).level,
    'B2',
  );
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
});

test('placement snapshot storage roundtrips safely and discards malformed data', () => {
  const storage = createMemoryStorage();
  assert.equal(readPlacementSnapshot(storage), null);

  storage.setItem(PLACEMENT_STORAGE_KEY, '{bad-json');
  assert.equal(readPlacementSnapshot(storage), null);

  writePlacementSnapshot(
    {
      trackId: 'career',
      level: 'B1',
      listeningCorrect: 2,
      listeningTotal: 2,
      readingCorrect: 1,
      readingTotal: 2,
      writingStatus: 'strong',
      speakingCheckedCount: 2,
      savedAt: '2026-12-03T10:00:00.000Z',
    },
    storage,
  );
  const restored = readPlacementSnapshot(storage);
  assert.equal(restored?.trackId, 'career');
  assert.equal(restored?.level, 'B1');
  assert.equal(restored?.listeningCorrect, 2);
  assert.equal(restored?.speakingCheckedCount, 2);
});

test('buildPersonalizedCurriculum adapts priority skills and 3 phases to weak vs strong diagnostics', () => {
  const weakCurriculum = buildPersonalizedCurriculum({
    trackId: 'career',
    level: 'A2',
    listeningCorrect: 0,
    listeningTotal: 2,
    readingCorrect: 2,
    readingTotal: 2,
    writingStatus: 'needs_revision',
    speakingCheckedCount: 1,
  });

  assert.equal(weakCurriculum.targetLevel, 'B1');
  assert.equal(weakCurriculum.phases.length, 3);
  assert.deepEqual(weakCurriculum.prioritySkills, ['Nghe hiểu', 'Viết câu', 'Phản xạ Nói']);
  assert.match(weakCurriculum.firstTrialLessonTitle, /Nghe hiểu/);
  assert.equal(weakCurriculum.phases[0]?.focusSkill, 'Nghe hiểu');

  const strongCurriculum = buildPersonalizedCurriculum({
    trackId: 'exam',
    level: 'B2',
    listeningCorrect: 2,
    listeningTotal: 2,
    readingCorrect: 2,
    readingTotal: 2,
    writingStatus: 'strong',
    speakingCheckedCount: 3,
  });

  assert.equal(strongCurriculum.targetLevel, 'C1');
  assert.ok(strongCurriculum.skillDiagnoses.every((d) => d.status === 'solid'));
  assert.equal(strongCurriculum.estimatedWeeks, 8);
  assert.match(strongCurriculum.phases[2]?.lessonRange ?? '', /Buổi \d+ – 16/);
});
