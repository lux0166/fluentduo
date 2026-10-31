import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { LearningReviewPanel } from '../../src/features/learning/live/learning-review-panel';
import '../../src/app/styles.css';

const ENROLLMENTS = [
  '20000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000002',
];
function Fixture() {
  const [selected, setSelected] = useState(0);
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
      <p>Dữ liệu mẫu kiểm thử HTTP</p>
      <button onClick={() => setSelected((value) => (value === 0 ? 1 : 0))}>
        Đổi đăng ký học mẫu
      </button>
      <LearningReviewPanel
        enrollmentId={ENROLLMENTS[selected] ?? ''}
        mentor={new URLSearchParams(location.search).get('mentor') === '1'}
        {...(new URLSearchParams(location.search).has('different_plan')
          ? { displayedPlanId: '81000000-0000-4000-8000-000000000099' }
          : {})}
      />
    </main>
  );
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing HTTP fixture root');
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <Fixture />
    </BrowserRouter>
  </StrictMode>,
);
