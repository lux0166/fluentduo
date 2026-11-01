import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider, Link } from 'react-router';
import { UnsavedChangesProvider } from '../../src/app/unsaved-changes-provider';
import { SessionContext } from '../../src/lib/auth/session-context';
import { parseUser } from '../../src/lib/auth/session-user';
import { useLiveData } from '../../src/lib/http/use-api-data';
import { ImprovementPanel } from '../../src/features/learning/live/improvement/public';
import { parseWorkspace, parseContent } from '../../src/features/learning/live/live-model';
import '../../src/app/styles.css';

const enrollmentId = '20000000-0000-4000-8000-000000000001';
function Fixture() {
  const [revision, setRevision] = useState(0);
  const session = useLiveData('/auth/me', parseUser);
  const mentor = session.data?.roles.includes('teacher') ?? false;
  const workspace = useLiveData(
    `/enrollments/${enrollmentId}/learning-workspace`,
    parseWorkspace,
    revision,
  );
  const content = useLiveData(mentor ? '/learning-content?limit=100' : null, parseContent);
  const reload = () => setRevision((value) => value + 1);
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-5 p-5">
      <p>Dữ liệu mẫu kiểm thử HTTP đợt cải thiện</p>
      <Link to="/elsewhere">Rời màn thử</Link>
      <button onClick={reload}>Tải lại dữ liệu mẫu</button>
      {session.data && workspace.data && (
        <SessionContext
          value={{ user: session.data, logout: async () => {}, refresh: async () => {} }}
        >
          <ImprovementPanel
            workspace={workspace.data}
            mentor={mentor}
            revision={revision}
            content={content}
            reload={reload}
          />
        </SessionContext>
      )}
      <div id="assignment-87000000-0000-4000-8000-000000000001">Bài luyện mẫu</div>
      <div id="assignment-87000000-0000-4000-8000-000000000002">Bài tái đánh giá mẫu</div>
    </main>
  );
}
const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <UnsavedChangesProvider>
        <Fixture />
      </UnsavedChangesProvider>
    ),
  },
]);
const root = document.getElementById('root');
if (!root) throw new Error('Missing fixture root');
createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
